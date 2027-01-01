# Menüs mit Slots und ihr Bildschirm
für: fabric neoforge
wörter: menü menu gui screen bildschirm slot inventar container fenster oberfläche handler fortschritt balken shift klick quickmovestack truhe rucksack tasche öffnen doppelkiste doppeltruhe
Ein Menü hat zwei Hälften: `AbstractContainerMenu` läuft auf Server und Client und kennt Slots und Regeln, `AbstractContainerScreen` zeichnet nur und gibt es nur auf dem Client. Slots gleicht das Spiel selbst ab, Zahlen laufen über `ContainerData`.

```java beide/MuehleMenu.java
public class MuehleMenu extends AbstractContainerMenu {
	private final Container container;
	private final ContainerData daten;

	/** Client: leere Platzhalter, der Server schickt den Inhalt. */
	public MuehleMenu(int id, Inventory inventar) { this(id, inventar, new SimpleContainer(2), new SimpleContainerData(2)); }

	/** Server: echte Block-Entity. */
	public MuehleMenu(int id, Inventory inventar, Container container, ContainerData daten) {
		super(ModMenus.MUEHLE, id);
		checkContainerSize(container, 2);
		this.container = container;
		this.daten = daten;
		addSlot(new Slot(container, 0, 56, 35, Slot.Section.INPUT) { @Override public boolean mayPlace(ItemStack stack) { return stack.is(Items.BONE); } });
		addSlot(new Slot(container, 1, 116, 35, Slot.Section.RESULT) { @Override public boolean mayPlace(ItemStack stack) { return false; } });
		addStandardInventorySlots(inventar, 8, 84); // 27 Inventar + 9 Schnellleiste
		addDataSlots(daten);
	}

	/** 0 bis 1 für den Balken. */
	public float fortschritt() { return daten.get(1) == 0 ? 0 : (float) daten.get(0) / daten.get(1); }

	/** Umschalt-Klick. Muss am Ende leer oder verändert sein, sonst hängt das Spiel in einer Endlosschleife. */
	@Override
	public ItemStack quickMoveStack(Player player, int index) {
		Slot slot = slots.get(index);
		if (!slot.hasItem()) return ItemStack.EMPTY;
		ItemStack stack = slot.getItem(), vorher = stack.copy();
		if (index < 2 ? !moveItemStackTo(stack, 2, slots.size(), true) : !moveItemStackTo(stack, 0, 1, false)) return ItemStack.EMPTY;
		if (stack.isEmpty()) slot.setByPlayer(ItemStack.EMPTY); else slot.setChanged();
		if (stack.getCount() == vorher.getCount()) return ItemStack.EMPTY;
		slot.onTake(player, stack);
		return vorher;
	}

	@Override public boolean stillValid(Player player) { return container.stillValid(player); }
}
```

```java beide/MuehleScreen.java
/** Nur auf dem Client. Bild 256x256 Pixel, das Fenster oben links darin mit 176x166. */
public class MuehleScreen extends AbstractContainerScreen<MuehleMenu> {
	private static final Identifier BILD = Beispiel.id("textures/gui/container/muehle.png");

	public MuehleScreen(MuehleMenu menu, Inventory inventar, Component titel) { super(menu, inventar, titel); }

	@Override
	public void extractBackground(GuiGraphicsExtractor g) {
		super.extractBackground(g);
		g.blit(GuiPipeline.TEXTURED, BILD, leftPos, topPos, 0, 0, imageWidth, imageHeight, 256, 256);
		g.blit(GuiPipeline.TEXTURED, BILD, leftPos + 79, topPos + 34, 176, 0, Math.round(24 * menu.fortschritt()), 17, 256, 256); // Pfeil liegt im Bild bei 176,0
	}
}
```

```java fabric/ModMenus.java
public class ModMenus {
	public static final MenuType<MuehleMenu> MUEHLE = Registry.register(BuiltInRegistries.MENU, Beispiel.id("muehle"), new MenuType<>(MuehleMenu::new, FeatureFlags.VANILLA_SET));

	public static void init() {}
}
```

```java neoforge/ModMenus.java
public class ModMenus {
	public static final DeferredRegister<MenuType<?>> MENUS = DeferredRegister.create(Registries.MENU, Beispiel.MOD_ID);
	public static final DeferredHolder<MenuType<?>, MenuType<MuehleMenu>> MUEHLE = MENUS.register("muehle", () -> new MenuType<>(MuehleMenu::new, FeatureFlags.VANILLA_SET));
}
```

```java fabric/BeispielClient.java
public class BeispielClient implements ClientModInitializer {
	@Override
	@SuppressWarnings("unchecked")
	public void onInitializeClient() {
		MenuScreens.register((WritableRegistry<MenuScreens.ScreenConstructor<?, ?>>) BuiltInClientRegistries.MENU_SCREEN, ModMenus.MUEHLE, MuehleScreen::new);
		WesenClient.init();
		TastenUndHud.init();
		NetzwerkClient.init();
	}
}
```

```java neoforge/BeispielClient.java
/** Eigene Startklasse nur für den Client. */
@Mod(value = Beispiel.MOD_ID, dist = Dist.CLIENT)
public class BeispielClient {
	private static final DependentDeferredRegister.MenuScreen SCREENS = DependentDeferredRegister.createMenuScreens(Beispiel.MOD_ID);

	public BeispielClient(IEventBus modBus) {
		SCREENS.registerScreen(ModMenus.MUEHLE, MuehleScreen::new);
		SCREENS.register(modBus);
		WesenClient.init(modBus);
		PartikelClient.init(modBus);
		TastenUndHud.init(modBus);
		NetzwerkClient.init(modBus);
	}
}
```

Öffnen immer auf dem Server: `player.openMenu(menuProvider)`. Braucht der Client beim Öffnen zusätzliche Daten, nimm bei Fabric `ExtendedMenuType` und `ExtendedMenuProvider`. Ohne Bild geht es auch mit `g.fill(...)` und `g.text(...)`.

ältere:
- 1.21.11: `MenuScreens.register(MenuType, ScreenConstructor)`, bei NeoForge im Ereignis `RegisterMenuScreensEvent`, gezeichnet wird in `AbstractContainerScreen.renderBg` mit `GuiGraphics.blit`
- 1.20.1: `AbstractContainerScreen.renderBg`, dazu `Screen.renderBackground` und `AbstractContainerScreen.renderTooltip` selbst in `render` aufrufen
- 1.19.4: statt `GuiGraphics` ein `PoseStack` und `RenderSystem.setShaderTexture`
- 1.12.2: `Container` und `GuiContainer`, geöffnet über `IGuiHandler` mit `EntityPlayer.openGui`
