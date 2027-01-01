# Einen eigenen Client bauen
für: fabric neoforge
wörter: client eigener clients zoom fps anzeige koordinaten cps tastenanzeige keystrokes einstellungen baustein module hud verschieben fullbright helligkeit ping titelbild hauptmenü
Ein „Client“ ist eine Mod, die nur auf der Seite des Spielers läuft: Anzeigen, Zoom, Einstellungen, eigenes Menü. Er meldet keine Blöcke oder Gegenstände an und geht deshalb auf jedem Server. In `fabric.mod.json` `"environment": "client"` setzen, bei NeoForge `@Mod(value = ID, dist = Dist.CLIENT)`.

Aufbau, der mitwächst: jede Funktion ist ein Baustein mit Name, Schalter und eigener Anzeige. Ein Verzeichnis kennt alle Bausteine, daraus entstehen HUD, Einstellungsbildschirm und gespeicherte Datei von selbst. Eine neue Funktion ist dann nur eine neue Klasse.

```java beide/Baustein.java
public abstract class Baustein {
	public final String id;
	public boolean an = true;
	public int x = 4, y = 4;

	protected Baustein(String id) { this.id = id; }

	/** Text für die Anzeige oder null, wenn es nichts zu zeigen gibt. */
	protected String text(Minecraft client) { return null; }
	/** Zwanzigmal pro Sekunde. */
	public void tick(Minecraft client) {}

	public final void zeichne(GuiGraphicsExtractor g, Minecraft client) {
		String t = an && client.player != null ? text(client) : null;
		if (t == null) return;
		int b = client.font.width(t) + 8;
		int px = Math.clamp(x, 0, Math.max(0, g.guiWidth() - b)), py = Math.clamp(y, 0, Math.max(0, g.guiHeight() - 14)); // bleibt nach Größenänderung im Bild
		g.fill(px, py, px + b, py + 14, 0x90101018);
		g.text(client.font, t, px + 4, py + 3, 0xFFFFFFFF);
	}
}
```

```java beide/Bausteine.java
public final class Bausteine {
	public static final List<Baustein> ALLE = new ArrayList<>();

	static void init() {
		ALLE.add(new Baustein("bilder") {
			@Override protected String text(Minecraft c) { return c.getFps() + " FPS"; }
		});
		ALLE.add(new Baustein("ort") {
			@Override protected String text(Minecraft c) { BlockPos p = c.player.blockPosition(); return p.getX() + " " + p.getY() + " " + p.getZ(); }
		});
		ALLE.add(new Baustein("ping") {
			@Override protected String text(Minecraft c) {
				if (c.getConnection() == null || c.hasSingleplayerServer()) return null;
				PlayerInfo i = c.getConnection().getPlayerInfo(c.player.getUUID());
				return i == null ? null : i.getLatency() + " ms";
			}
		});
		for (int i = 0; i < ALLE.size(); i++) ALLE.get(i).y = 4 + i * 16;
	}

	static void zeichne(GuiGraphicsExtractor g) { Minecraft c = Minecraft.getInstance(); for (Baustein b : ALLE) b.zeichne(g, c); }
	static void tick() { Minecraft c = Minecraft.getInstance(); for (Baustein b : ALLE) if (b.an) b.tick(c); }
}
```
`zeichne` und `tick` anmelden wie im Kapitel „Tasten, Anzeige im Bild (HUD)“, speichern wie bei den Einstellungen (Gson, eine Datei, Eintrag je `id` mit an, x, y).

Zoom: das Sichtfeld rechnet `Camera.calculateFov` aus. Der Rückgabewert wird verkleinert, solange die Taste gehalten wird.

```java beide/mixin/ZoomMixin.java
import com.llamalad7.mixinextras.injector.ModifyReturnValue;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;

@Mixin(Camera.class)
public class ZoomMixin {
	@ModifyReturnValue(method = "calculateFov", at = @At("RETURN"))
	private float beispiel$zoom(float fov) { return fov / Zoom.faktor(); }
}
```

```java beide/Zoom.java
public final class Zoom {
	public static boolean gehalten; // im Tick: gehalten = TASTE.isDown();
	private static float jetzt = 1;
	private static long zuletzt = Util.getMillis();

	/** Läuft einmal je Bild und gleitet, unabhängig von der Bildrate. */
	public static float faktor() {
		long t = Util.getMillis();
		float ziel = gehalten ? 4 : 1, weg = 1 - (float) Math.exp(-(t - zuletzt) / 60.0);
		zuletzt = t;
		jetzt += (ziel - jetzt) * weg;
		return jetzt;
	}
}
```

Anzeigen verschieben: eigener `Screen`, der die Bausteine zeichnet. In `mouseClicked` den getroffenen merken, in `mouseDragged` `x` und `y` ändern, in `onClose` speichern.

```java beide/BausteinScreen.java
public class BausteinScreen extends Screen {
	private final Screen vorher;
	private Baustein griff;

	public BausteinScreen(Screen vorher) { super(Component.translatable("screen.beispiel.bausteine")); this.vorher = vorher; }

	@Override
	protected void init() {
		int y = height / 2 - Bausteine.ALLE.size() * 12;
		for (Baustein b : Bausteine.ALLE) {
			addRenderableWidget(Button.builder(name(b), k -> { b.an = !b.an; k.setMessage(name(b)); }).bounds(width / 2 - 75, y, 150, 20).build());
			y += 24;
		}
	}
	private static Component name(Baustein b) { return Component.translatable("baustein.beispiel." + b.id).append(": ").append(b.an ? CommonComponents.OPTION_ON : CommonComponents.OPTION_OFF); }

	@Override
	public boolean mouseClicked(MouseButtonEvent e, boolean doppelt) {
		if (super.mouseClicked(e, doppelt)) return true; // zuerst die Knöpfe
		for (Baustein b : Bausteine.ALLE) if (b.an && e.x() >= b.x && e.x() < b.x + 80 && e.y() >= b.y && e.y() < b.y + 14) griff = b;
		return griff != null;
	}
	@Override
	public boolean mouseDragged(MouseButtonEvent e, double dx, double dy) {
		if (griff == null) return super.mouseDragged(e, dx, dy);
		griff.x = (int) e.x() - 10; griff.y = (int) e.y() - 7;
		return true;
	}
	@Override public boolean mouseReleased(MouseButtonEvent e) { griff = null; return super.mouseReleased(e); }

	@Override public void onClose() { minecraft.gui.setScreen(vorher); }
	@Override public boolean isPauseScreen() { return false; }
}
```

Weitere Ideen und wo man ansetzt: Tastenanzeige (`client.options.keyUp.isDown()`), Klicks pro Sekunde (Zeiten der Klicks merken, ältere als 1000 ms verwerfen), Helligkeit (`options.gamma().set(1.0)`, darüber nur mit Mixin), eigenes Hauptmenü (Ereignis beim Öffnen von `TitleScreen`, Knöpfe ergänzen), Rüstung und Effekte anzeigen (`player.getItemBySlot`, `player.getActiveEffects()`).
Mehr Bilder pro Sekunde nicht selbst nachbauen: Sodium und Lithium dazunehmen und die eigene Mod damit testen. Beide ändern das Rendern der Welt, das HUD bleibt davon frei.
Was Servern schadet oder andere Spieler benachteiligt (durch Wände sehen, automatisch zielen), führt zur Sperre.

ältere:
- 26.3: `Camera.calculateFov` mit `java_api` prüfen, der Name des Ziels wandert oft
- 1.21.11: das Sichtfeld steht in `GameRenderer.getFov`; `GuiGraphics.drawString` statt `GuiGraphicsExtractor.text`; `Minecraft.setScreen`
- 1.21.8: `Screen.mouseClicked(double, double, int)` statt `MouseButtonEvent`
- 1.12.2: `EntityRenderer.getFOVModifier` über das Ereignis `EntityViewRenderEvent.FOVModifier`, Anzeige über `RenderGameOverlayEvent.Text`
