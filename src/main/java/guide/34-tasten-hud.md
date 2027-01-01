# Tasten, Anzeige im Bild (HUD) und eigene Bildschirme
für: fabric neoforge
wörter: taste keybind keymapping tastatur hud overlay anzeige balken bildschirm screen knopf button textfeld client zeichnen gui
Alles hier läuft nur auf dem Client. Tasten lösen höchstens ein Paket an den Server aus.

```java fabric/TastenUndHud.java
public class TastenUndHud {
	private static final KeyMapping.Category GRUPPE = KeyMapping.Category.register(Beispiel.id("tasten"));
	private static final KeyMapping SPRUNG = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.beispiel.sprung", InputConstants.Type.KEYBOARD, InputConstants.KEY_G, GRUPPE));
	private static final KeyMapping MENUE = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.beispiel.menue", InputConstants.Type.KEYBOARD, InputConstants.KEY_K, GRUPPE));

	static void init() {
		ClientTickEvents.END_CLIENT_TICK.register(client -> {
			while (SPRUNG.consumeClick()) if (client.player != null) NetzwerkClient.springen();
			while (MENUE.consumeClick()) client.gui.setScreen(new InfoScreen(client.gui.screen()));
		});
		HudElementRegistry.attachElementAfter(VanillaHudElements.HOTBAR, Beispiel.id("mana"), TastenUndHud::mana);
	}

	private static void mana(GuiGraphicsExtractor g) {
		Minecraft client = Minecraft.getInstance();
		if (client.player == null || client.player.isSpectator()) return;
		int breite = 80, x = (g.guiWidth() - breite) / 2, y = g.guiHeight() - 60;
		g.fill(x - 1, y - 1, x + breite + 1, y + 6, 0xC0101018); // Farbe ist ARGB, die ersten zwei Stellen sind die Deckkraft
		g.fill(x, y, x + breite * NetzwerkClient.mana / 20, y + 5, 0xFF4090FF);
		g.centeredText(client.font, Component.translatable("hud.beispiel.mana", NetzwerkClient.mana), g.guiWidth() / 2, y - 10, 0xFFFFFFFF);
	}
}
```

```java neoforge/TastenUndHud.java
public class TastenUndHud {
	private static final KeyMapping.Category GRUPPE = new KeyMapping.Category(Beispiel.id("tasten"));
	private static final KeyMapping SPRUNG = new KeyMapping("key.beispiel.sprung", InputConstants.Type.KEYBOARD, InputConstants.KEY_G, GRUPPE);
	private static final KeyMapping MENUE = new KeyMapping("key.beispiel.menue", InputConstants.Type.KEYBOARD, InputConstants.KEY_K, GRUPPE);

	static void init(IEventBus modBus) {
		modBus.addListener((RegisterKeyMappingsEvent e) -> { e.registerCategory(GRUPPE); e.register(SPRUNG); e.register(MENUE); });
		modBus.addListener((RegisterHudLayersEvent e) -> e.registerAbove(VanillaHudLayers.HOTBAR, Beispiel.id("mana"), TastenUndHud::mana));
		NeoForge.EVENT_BUS.addListener((ClientTickEvent.Post e) -> {
			Minecraft client = Minecraft.getInstance();
			while (SPRUNG.consumeClick()) if (client.player != null) NetzwerkClient.springen();
			while (MENUE.consumeClick()) client.gui.setScreen(new InfoScreen(client.gui.screen()));
		});
	}

	private static void mana(GuiGraphicsExtractor g) {
		Minecraft client = Minecraft.getInstance();
		if (client.player == null || client.player.isSpectator()) return;
		int breite = 80, x = (g.guiWidth() - breite) / 2, y = g.guiHeight() - 60;
		g.fill(x - 1, y - 1, x + breite + 1, y + 6, 0xC0101018); // Farbe ist ARGB, die ersten zwei Stellen sind die Deckkraft
		g.fill(x, y, x + breite * NetzwerkClient.mana / 20, y + 5, 0xFF4090FF);
		g.centeredText(client.font, Component.translatable("hud.beispiel.mana", NetzwerkClient.mana), g.guiWidth() / 2, y - 10, 0xFFFFFFFF);
	}
}
```

```java beide/InfoScreen.java
public class InfoScreen extends Screen {
	private final Screen vorher;
	private EditBox name;

	public InfoScreen(Screen vorher) { super(Component.translatable("screen.beispiel.info")); this.vorher = vorher; }

	@Override
	protected void init() { // läuft auch bei jeder Größenänderung, deshalb Werte retten
		String alt = name == null ? "" : name.getValue();
		name = addRenderableWidget(new EditBox(font, width / 2 - 100, height / 2 - 30, 200, 20, Component.literal("Name")));
		name.setValue(alt);
		addRenderableWidget(Button.builder(Component.literal("Fertig"), b -> onClose()).bounds(width / 2 - 50, height / 2 + 10, 100, 20).build());
	}

	@Override
	public void extractRenderState(GuiGraphicsExtractor g) {
		super.extractRenderState(g);
		g.centeredText(font, title, width / 2, 20, 0xFFFFFFFF);
	}

	@Override public void onClose() { minecraft.gui.setScreen(vorher); }
	@Override public boolean isPauseScreen() { return false; }
}
```

Namen: `key.category.<id>.tasten`, `key.beispiel.sprung`. Größen sind GUI-Pixel, `guiWidth()` ändert sich mit der GUI-Skalierung, also immer relativ zur Mitte oder zum Rand rechnen. Eigene Bilder als Sprite unter `assets/<id>/textures/gui/sprites/`, gezeichnet mit `g.blitSprite(GuiPipeline.TEXTURED, id, x, y, w, h)`.

ältere:
- 1.21.11: `GuiGraphics` und `Screen.render`; `KeyBindingHelper` statt `KeyMappingHelper`; `Minecraft.setScreen`
- 1.21.1: `new KeyMapping(String, int, String)` mit Text als Gruppe, HUD über `HudRenderCallback`, `GuiGraphics.drawString`
- 1.19.4: `PoseStack` statt `GuiGraphics`, `Font.draw`
- 1.12.2: `KeyBinding.isPressed`, `ClientRegistry.registerKeyBinding`, `RenderGameOverlayEvent`, `GuiScreen.initGui`, `GuiScreen.drawScreen`, `GuiButton`, `GuiScreen.actionPerformed`
