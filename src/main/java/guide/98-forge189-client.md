# Forge 1.8.9: eigener Client (Anzeigen, Tasten, Einstellungen)
für: forge
version: 1.8.9 (1.8 bis 1.8.9)
wörter: client eigener pvp hud anzeige fps cps tastenanzeige keystrokes zoom sprint fullbright taste einstellungen menü bildschirm gui knopf konfiguration
Ein Client für 1.8.9 ist eine Forge-Mod, die nur beim Spieler läuft: `clientSideOnly = true`, dann kommt man damit auf jeden Server. Jede Funktion ist ein Baustein mit Schalter und Platz. Anzeigen, Einstellungsbildschirm und Datei entstehen aus der Liste, eine neue Funktion ist nur eine neue Klasse. Unfaire Funktionen (mehr Reichweite, automatisches Klicken) erkennen viele Server und sperren dafür das Konto.

```java forge/client/ClientMod.java
import org.lwjgl.input.Keyboard;

@Mod(modid = ClientMod.ID, name = "Mein Client", version = "1.0.0", clientSideOnly = true, acceptedMinecraftVersions = "[1.8.9]")
public class ClientMod {
	public static final String ID = "meinclient";
	static final KeyBinding MENUE = new KeyBinding("Einstellungen", Keyboard.KEY_RSHIFT, "Mein Client"), ZOOM = new KeyBinding("Zoom", Keyboard.KEY_C, "Mein Client");
	public static final List<Baustein> ALLE = new ArrayList<Baustein>();
	static Configuration datei;
	private boolean zoomt; private float vorher;

	@Mod.EventHandler public void preInit(FMLPreInitializationEvent e) {
		ALLE.add(new Fps()); ALLE.add(new Klicks()); ALLE.add(new Ort());
		datei = new Configuration(e.getSuggestedConfigurationFile()); for (Baustein b : ALLE) b.lade(datei); if (datei.hasChanged()) datei.save();
	}
	@Mod.EventHandler public void init(FMLInitializationEvent e) { ClientRegistry.registerKeyBinding(MENUE); ClientRegistry.registerKeyBinding(ZOOM); MinecraftForge.EVENT_BUS.register(this); }

	@SubscribeEvent public void male(RenderGameOverlayEvent.Post e) { // ALL kommt genau einmal je Bild
		Minecraft mc = Minecraft.getMinecraft(); if (e.type != RenderGameOverlayEvent.ElementType.ALL || mc.gameSettings.showDebugInfo || mc.currentScreen instanceof Einstellungen) return; for (Baustein b : ALLE) if (b.an) b.male(mc);
	}
	@SubscribeEvent public void maus(MouseEvent e) { if (e.buttonstate) for (Baustein b : ALLE) b.klick(e.button); } // button -1 ist nur Bewegung
	@SubscribeEvent public void tick(TickEvent.ClientTickEvent e) {
		Minecraft mc = Minecraft.getMinecraft(); if (e.phase != TickEvent.Phase.END || mc.thePlayer == null) return;
		if (MENUE.isPressed()) mc.displayGuiScreen(new Einstellungen());
		if (ZOOM.isKeyDown() != zoomt) { zoomt = !zoomt; if (zoomt) { vorher = mc.gameSettings.fovSetting; mc.gameSettings.fovSetting = 20; } else mc.gameSettings.fovSetting = vorher; mc.gameSettings.smoothCamera = zoomt; }
	}
	static void speichere() { for (Baustein b : ALLE) b.merke(datei); datei.save(); }
}
```

```java forge/client/Baustein.java
public abstract class Baustein {
	public final String name; public boolean an = true; public int x, y;
	protected Baustein(String name, int x, int y) { this.name = name; this.x = x; this.y = y; }
	/** Was angezeigt wird. null: gerade nichts. */
	protected abstract String text(Minecraft mc);
	public void klick(int knopf) {}
	public int breite(Minecraft mc) { String t = text(mc); return mc.fontRendererObj.getStringWidth(t == null ? name : t) + 6; }
	public void male(Minecraft mc) { String t = text(mc); if (t == null) return; Gui.drawRect(x, y, x + breite(mc), y + 13, 0x80000000); mc.fontRendererObj.drawStringWithShadow(t, x + 3, y + 3, 0xFFFFFF); }
	void lade(Configuration c) { an = c.get(name, "an", an).getBoolean(); x = c.get(name, "x", x).getInt(); y = c.get(name, "y", y).getInt(); }
	void merke(Configuration c) { c.get(name, "an", an).set(an); c.get(name, "x", x).set(x); c.get(name, "y", y).set(y); }
}
```

```java forge/client/Fps.java
public class Fps extends Baustein { public Fps() { super("FPS", 4, 4); } @Override protected String text(Minecraft mc) { return Minecraft.getDebugFPS() + " FPS"; } }
```

```java forge/client/Klicks.java
import java.util.ArrayDeque;
import java.util.Deque;

public class Klicks extends Baustein {
	private final Deque<Long> zeiten = new ArrayDeque<Long>();
	public Klicks() { super("CPS", 4, 20); }
	@Override public void klick(int knopf) { if (knopf == 0) zeiten.add(Minecraft.getSystemTime()); }
	@Override protected String text(Minecraft mc) { while (!zeiten.isEmpty() && Minecraft.getSystemTime() - zeiten.peek() > 1000) zeiten.poll(); return zeiten.size() + " CPS"; }
}
```

```java forge/client/Ort.java
public class Ort extends Baustein {
	public Ort() { super("Koordinaten", 4, 36); }
	@Override protected String text(Minecraft mc) { BlockPos p = mc.thePlayer.getPosition(); return p.getX() + " " + p.getY() + " " + p.getZ() + " " + mc.thePlayer.getHorizontalFacing().getName(); }
}
```

```java forge/client/Einstellungen.java
public class Einstellungen extends GuiScreen { // Knöpfe schalten, Anzeigen lassen sich mit der Maus verschieben
	private Baustein zieht; private int dx, dy;
	@Override public void initGui() { buttonList.clear(); for (int i = 0; i < ClientMod.ALLE.size(); i++) buttonList.add(new GuiButton(i, width / 2 - 75, height / 2 - 40 + i * 24, 150, 20, titel(ClientMod.ALLE.get(i)))); }
	private static String titel(Baustein b) { return b.name + ": " + (b.an ? EnumChatFormatting.GREEN + "an" : EnumChatFormatting.RED + "aus"); }
	@Override protected void actionPerformed(GuiButton k) { Baustein b = ClientMod.ALLE.get(k.id); b.an = !b.an; k.displayString = titel(b); }
	@Override public void drawScreen(int mx, int my, float teil) { drawDefaultBackground(); drawCenteredString(fontRendererObj, "Mein Client", width / 2, height / 2 - 62, 0xFFFFFF); for (Baustein b : ClientMod.ALLE) if (b.an) b.male(mc); super.drawScreen(mx, my, teil); }
	@Override protected void mouseClicked(int mx, int my, int knopf) throws IOException { super.mouseClicked(mx, my, knopf); for (Baustein b : ClientMod.ALLE) if (b.an && mx >= b.x && mx < b.x + b.breite(mc) && my >= b.y && my < b.y + 13) { zieht = b; dx = mx - b.x; dy = my - b.y; } }
	@Override protected void mouseClickMove(int mx, int my, int knopf, long zeit) { if (zieht != null) { zieht.x = MathHelper.clamp_int(mx - dx, 0, width - zieht.breite(mc)); zieht.y = MathHelper.clamp_int(my - dy, 0, height - 13); } }
	@Override protected void mouseReleased(int mx, int my, int zustand) { super.mouseReleased(mx, my, zustand); zieht = null; }
	@Override public void onGuiClosed() { ClientMod.speichere(); }
	@Override public boolean doesGuiPauseGame() { return false; }
}
```

Mehr Bausteine nach demselben Muster: Tastenanzeige mit `mc.gameSettings.keyBindForward.isKeyDown()`, Tränke mit `mc.thePlayer.getActivePotionEffects()`, Rüstung mit `mc.thePlayer.inventory.armorInventory` (Plätze können `null` sein) und `mc.getRenderItem().renderItemAndEffectIntoGUI(stack, x, y)` zwischen `RenderHelper.enableGUIStandardItemLighting()` und `disableStandardItemLighting()`, Ping mit `mc.getNetHandler().getPlayerInfo(mc.thePlayer.getUniqueID()).getResponseTime()`, Dauersprint mit `KeyBinding.setKeyBindState(mc.gameSettings.keyBindSprint.getKeyCode(), true)`, hell mit `mc.gameSettings.gammaSetting = 100`. Eigenes Titelbild: in `GuiOpenEvent` `event.gui` austauschen, wenn es ein `GuiMainMenu` ist. Nach eigenem Zeichnen mit `GlStateManager` die Farbe zurücksetzen: `GlStateManager.color(1, 1, 1, 1)`.
