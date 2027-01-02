package soul.spieler;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;

/** The line to Soul: only on this computer, and only for whoever can read the key file in the game folder. */
final class Link {
	interface Listener {
		void ask(JsonObject request, Answer answer);

		void gone();
	}

	interface Answer {
		void say(String type, boolean ok, String text);
	}

	private final Path file;
	private final String token;
	private final Listener listener;
	private volatile Socket current;

	Link(Path folder, String version, Listener listener) throws IOException {
		byte[] b = new byte[24];
		new SecureRandom().nextBytes(b);
		token = HexFormat.of().formatHex(b);
		this.listener = listener;
		ServerSocket server = new ServerSocket(0, 2, InetAddress.getByAddress(new byte[] {127, 0, 0, 1}));
		file = folder.resolve("soul-spieler.json");
		JsonObject o = new JsonObject();
		o.addProperty("port", server.getLocalPort());
		o.addProperty("token", token);
		o.addProperty("pid", ProcessHandle.current().pid());
		o.addProperty("minecraft", version);
		Files.writeString(file, o.toString());
		file.toFile().deleteOnExit();
		Thread t = new Thread(() -> {
			while (true) {
				try {
					Socket s = server.accept();
					Thread c = new Thread(() -> talk(s), "Soul Leitung");
					c.setDaemon(true);
					c.start();
				} catch (IOException e) {
					return;
				}
			}
		}, "Soul wartet");
		t.setDaemon(true);
		t.start();
	}

	private void talk(Socket s) {
		try (s; BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8)); PrintWriter out = new PrintWriter(s.getOutputStream(), false, StandardCharsets.UTF_8)) {
			s.setSoTimeout(5000);
			String hello = in.readLine();
			if (hello == null || hello.length() > 200 || !MessageDigest.isEqual(hello.trim().getBytes(StandardCharsets.UTF_8), token.getBytes(StandardCharsets.UTF_8))) return;
			s.setSoTimeout(0);
			Socket old = current;
			current = s;
			if (old != null) old.close();
			for (String line; (line = in.readLine()) != null; ) {
				JsonObject q;
				try {
					q = JsonParser.parseString(line).getAsJsonObject();
				} catch (RuntimeException e) {
					continue;
				}
				String id = q.has("id") ? q.get("id").getAsString() : "";
				listener.ask(q, (type, ok, text) -> {
					JsonObject a = new JsonObject();
					a.addProperty("id", id);
					a.addProperty("type", type);
					a.addProperty("ok", ok);
					a.addProperty("text", text);
					synchronized (out) {
						out.println(a);
						out.flush();
					}
				});
			}
		} catch (IOException e) {
			// Soul was closed
		} finally {
			if (current == s) {
				current = null;
				listener.gone();
			}
		}
	}
}
