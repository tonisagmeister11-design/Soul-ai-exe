package soul.spieler;

import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;
import net.fabricmc.api.ClientModInitializer;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.DeathScreen;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.core.Direction;

/** Lets Soul play in this game. It only does something while Soul has given it a job, and whoever presses a key to walk takes over at once. */
public final class Spieler implements ClientModInitializer {
	private static final Turn TURN = new Turn();
	private static final ConcurrentLinkedQueue<Runnable> WAITING = new ConcurrentLinkedQueue<>();
	private static final List<String> CHAT = new ArrayList<>();
	private static int heard;
	private static Link link;
	private static String job = "";
	private static Boolean pausing;
	private static int shown, held, waiting;
	private static Link.Answer now;

	@Override
	public void onInitializeClient() {
	}

	public static boolean busy() {
		return TURN.busy();
	}

	public static synchronized void chat(String line) {
		heard++;
		CHAT.add(line.length() > 300 ? line.substring(0, 300) : line);
		if (CHAT.size() > 12) CHAT.remove(0);
	}

	static synchronized List<String> heard() {
		return List.copyOf(CHAT);
	}

	static synchronized int count() {
		return heard;
	}

	static synchronized List<String> since(int n) {
		return List.copyOf(CHAT.subList(Math.max(0, CHAT.size() - Math.min(CHAT.size(), heard - n)), CHAT.size()));
	}

	/** Once in every tick of the game, in the game's own thread. */
	public static void tick() {
		Minecraft mc = Minecraft.getInstance();
		try {
			if (link == null) link = new Link(mc.gameDirectory.toPath(), Api.version(), new Link.Listener() {
				@Override
				public void ask(JsonObject q, Link.Answer answer) {
					WAITING.add(() -> begin(q, answer));
				}

				@Override
				public void gone() {
					TURN.stop("Soul ist nicht mehr da.");
				}
			});
		} catch (java.io.IOException e) {
			return;
		}
		for (Runnable r; (r = WAITING.poll()) != null; ) r.run();
		if (!TURN.busy()) {
			if (pausing != null) {
				mc.options.pauseOnLostFocus = pausing;
				pausing = null;
			}
			return;
		}
		if (pausing == null) {
			pausing = mc.options.pauseOnLostFocus;
			mc.options.pauseOnLostFocus = false;
		}
		if (mc.player != null && mc.level != null) {
			var o = mc.options;
			boolean own = mc.isWindowActive() && Api.screen(mc) == null && (Api.pressed(mc, o.keyUp) || Api.pressed(mc, o.keyDown) || Api.pressed(mc, o.keyLeft) || Api.pressed(mc, o.keyRight));
			held = own ? held + 1 : 0;
			if (held > 3) TURN.stop("Der Nutzer hat eine Lauftaste gedrückt und spielt selbst weiter.");
			if (++shown % 20 == 0) Api.overlay(mc.player, "Soul spielt: " + job + "  (Lauftaste drücken: selbst weiterspielen)");
			if (mc.isPaused() && held == 0 && Api.screen(mc) instanceof PauseScreen) { // the user pressed Escape: everything waits
				if (++waiting == 40 && now != null) now.say("progress", true, "Das Spiel ist angehalten (Esc). Weiter geht es mit „Zurück zum Spiel“.");
				return;
			}
			waiting = 0;
		}
		TURN.tick();
	}

	private static void begin(JsonObject q, Link.Answer answer) {
		String what = q.has("do") ? q.get("do").getAsString() : "";
		JsonObject args = q.has("args") && q.get("args").isJsonObject() ? q.getAsJsonObject("args") : new JsonObject();
		if (what.equals("stop")) {
			TURN.stop("Abgebrochen.");
			answer.say("done", true, "Angehalten.");
			return;
		}
		Minecraft mc = Minecraft.getInstance();
		if (what.equals("hello")) {
			answer.say("done", true, hello(mc));
			return;
		}
		if (TURN.busy()) {
			answer.say("done", false, "Die Figur ist noch beschäftigt: " + job + ". Mit stop hört sie auf.");
			return;
		}
		if (mc.level != null && Api.screen(mc) instanceof PauseScreen) Api.screen(mc, null);
		if (mc.level != null && Api.screen(mc) instanceof DeathScreen && !what.equals("respawn")) {
			answer.say("done", false, "Die Figur ist gestorben. Mit respawn geht es am Startpunkt weiter.");
			return;
		}
		job = (q.has("label") ? q.get("label").getAsString() : what);
		Game g = new Game(TURN);
		now = answer;
		TURN.start(() -> {
			try {
				answer.say("done", true, new Jobs(g, args, t -> {
					job = t;
					answer.say("progress", true, t);
				}).run(what));
			} catch (Game.Trouble | Turn.Stopped e) {
				answer.say("done", false, e.getMessage());
			} catch (RuntimeException e) {
				answer.say("done", false, mc.level == null ? "Die Welt wurde verlassen." : "Im Spiel ging etwas schief: " + e);
			} finally {
				g.free();
			}
		});
	}

	/** One line about what is open, as JSON, so that Soul can ask the user before playing on somebody's server. */
	private static String hello(Minecraft mc) {
		JsonObject o = new JsonObject();
		o.addProperty("mod", 1);
		o.addProperty("minecraft", Api.version());
		o.addProperty("world", mc.level != null);
		boolean alone = mc.hasSingleplayerServer();
		o.addProperty("alone", alone);
		if (!alone && mc.getCurrentServer() != null) o.addProperty("server", mc.getCurrentServer().ip);
		if (mc.level != null && mc.player != null) {
			o.addProperty("name", mc.player.getName().getString());
			o.addProperty("x", mc.player.getBlockX());
			o.addProperty("y", mc.player.getBlockY());
			o.addProperty("z", mc.player.getBlockZ());
			o.addProperty("facing", Direction.fromYRot(mc.player.getYRot()).getName());
			o.addProperty("creative", mc.gameMode.getPlayerMode().isCreative());
		}
		return o.toString();
	}
}
