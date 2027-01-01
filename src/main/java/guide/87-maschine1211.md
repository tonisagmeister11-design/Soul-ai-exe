# Minecraft 1.21.1: Maschine, Menü (Fabric und NeoForge)
für: fabric neoforge
version: 1.21.1 (1.20.5 bis 1.21.1)
wörter: blockentity inventar menü menu gui screen oberfläche maschine ofen kiste slot taste hud client truhe behälter fenster strom

```java beide/SchmelzerBlock.java
public class SchmelzerBlock extends BaseEntityBlock {
	public static final MapCodec<SchmelzerBlock> CODEC = simpleCodec(SchmelzerBlock::new);
	public SchmelzerBlock(Properties p) { super(p); }
	@Override protected MapCodec<? extends BaseEntityBlock> codec() { return CODEC; }
	@Override protected RenderShape getRenderShape(BlockState s) { return RenderShape.MODEL; } // sonst unsichtbar
	@Override public BlockEntity newBlockEntity(BlockPos p, BlockState s) { return new SchmelzerTile(p, s); }
	@Override public <T extends BlockEntity> BlockEntityTicker<T> getTicker(Level l, BlockState s, BlockEntityType<T> t) { return l.isClientSide ? null : createTickerHelper(t, ModBlockEntities.SCHMELZER, SchmelzerTile::tick); }
	@Override protected InteractionResult useWithoutItem(BlockState s, Level l, BlockPos p, Player wer, BlockHitResult hit) {
		if (!l.isClientSide && l.getBlockEntity(p) instanceof SchmelzerTile t) wer.openMenu(t);
		return InteractionResult.sidedSuccess(l.isClientSide);
	}
	@Override protected void onRemove(BlockState s, Level l, BlockPos p, BlockState neu, boolean m) {
		if (!s.is(neu.getBlock()) && l.getBlockEntity(p) instanceof SchmelzerTile t) Containers.dropContents(l, p, t.lager);
		super.onRemove(s, l, p, neu, m);
	}
}
```

```java beide/SchmelzerTile.java
public class SchmelzerTile extends BlockEntity implements MenuProvider {
	public static final int DAUER = 100;
	int fortschritt;
	final SimpleContainer lager = new SimpleContainer(2) { @Override public void setChanged() { super.setChanged(); SchmelzerTile.this.setChanged(); } };
	final ContainerData daten = new ContainerData() {
		@Override public int get(int i) { return fortschritt; }
		@Override public void set(int i, int v) { fortschritt = v; }
		@Override public int getCount() { return 1; }
	};
	public SchmelzerTile(BlockPos p, BlockState s) { super(ModBlockEntities.SCHMELZER, p, s); }

	static void tick(Level l, BlockPos p, BlockState s, SchmelzerTile t) {
		SingleRecipeInput rein = new SingleRecipeInput(t.lager.getItem(0));
		ItemStack raus = l.getRecipeManager().getRecipeFor(RecipeType.SMELTING, rein, l).map(r -> r.value().assemble(rein, l.registryAccess())).orElse(ItemStack.EMPTY), da = t.lager.getItem(1);
		if (raus.isEmpty() || !da.isEmpty() && (!ItemStack.isSameItemSameComponents(da, raus) || da.getCount() + raus.getCount() > da.getMaxStackSize())) { t.fortschritt = 0; return; }
		if (++t.fortschritt < DAUER) return;
		t.fortschritt = 0; t.lager.removeItem(0, 1);
		if (da.isEmpty()) t.lager.setItem(1, raus); else { da.grow(raus.getCount()); t.lager.setChanged(); }
	}
	@Override protected void saveAdditional(CompoundTag n, HolderLookup.Provider r) { super.saveAdditional(n, r); ContainerHelper.saveAllItems(n, lager.getItems(), r); n.putInt("fortschritt", fortschritt); }
	@Override protected void loadAdditional(CompoundTag n, HolderLookup.Provider r) { super.loadAdditional(n, r); lager.clearContent(); ContainerHelper.loadAllItems(n, lager.getItems(), r); fortschritt = n.getInt("fortschritt"); }

	@Override public Component getDisplayName() { return Component.translatable("block.beispiel.schmelzer"); }
	@Override public AbstractContainerMenu createMenu(int id, Inventory inv, Player p) { return new SchmelzerMenu(id, inv, lager, daten); }
}
```

```java beide/SchmelzerMenu.java
public class SchmelzerMenu extends AbstractContainerMenu {
	private final Container lager;
	private final ContainerData daten;
	/** So wird es im Client gebaut: mit leeren Platzhaltern, die der Server füllt. */
	public SchmelzerMenu(int id, Inventory inv) { this(id, inv, new SimpleContainer(2), new SimpleContainerData(1)); }
	public SchmelzerMenu(int id, Inventory inv, Container lager, ContainerData daten) {
		super(ModBlockEntities.SCHMELZER_MENU, id);
		this.lager = lager; this.daten = daten;
		addSlot(new Slot(lager, 0, 56, 35));
		addSlot(new Slot(lager, 1, 116, 35) { @Override public boolean mayPlace(ItemStack s) { return false; } });
		for (int z = 0; z < 3; z++) for (int s = 0; s < 9; s++) addSlot(new Slot(inv, s + z * 9 + 9, 8 + s * 18, 84 + z * 18));
		for (int s = 0; s < 9; s++) addSlot(new Slot(inv, s, 8 + s * 18, 142));
		addDataSlots(daten);
	}
	int pfeil() { return daten.get(0) * 24 / SchmelzerTile.DAUER; }
	@Override public boolean stillValid(Player p) { return lager.stillValid(p); }
	@Override public ItemStack quickMoveStack(Player p, int i) {
		Slot slot = slots.get(i);
		if (!slot.hasItem()) return ItemStack.EMPTY;
		ItemStack s = slot.getItem(), alt = s.copy();
		if (i < 2 ? !moveItemStackTo(s, 2, 38, true) : !moveItemStackTo(s, 0, 1, false)) return ItemStack.EMPTY;
		if (s.isEmpty()) slot.setByPlayer(ItemStack.EMPTY); else slot.setChanged();
		return alt;
	}
}
```

```java beide/SchmelzerScreen.java
public class SchmelzerScreen extends AbstractContainerScreen<SchmelzerMenu> {
	private static final ResourceLocation BILD = Beispiel.id("textures/gui/schmelzer.png"); // 256x256, das Fenster oben links 176x166
	public SchmelzerScreen(SchmelzerMenu m, Inventory inv, Component titel) { super(m, inv, titel); }
	@Override public void render(GuiGraphics g, int mx, int my, float teil) { super.render(g, mx, my, teil); renderTooltip(g, mx, my); }
	@Override protected void renderBg(GuiGraphics g, float teil, int mx, int my) {
		g.blit(BILD, leftPos, topPos, 0, 0, imageWidth, imageHeight);
		g.blit(BILD, leftPos + 79, topPos + 34, 176, 14, menu.pfeil(), 17);
	}
}
```

```java fabric/ModBlockEntities.java
public class ModBlockEntities {
	public static final BlockEntityType<SchmelzerTile> SCHMELZER = Registry.register(BuiltInRegistries.BLOCK_ENTITY_TYPE, Beispiel.id("schmelzer"), BlockEntityType.Builder.of(SchmelzerTile::new, ModItems.SCHMELZER).build(null));
	public static final MenuType<SchmelzerMenu> SCHMELZER_MENU = Registry.register(BuiltInRegistries.MENU, Beispiel.id("schmelzer"), new MenuType<>(SchmelzerMenu::new, FeatureFlags.VANILLA_SET));
	static void init() { ItemStorage.SIDED.registerForBlockEntity((t, seite) -> InventoryStorage.of(t.lager, seite), SCHMELZER); } // für Rohre anderer Mods
}
```

```java neoforge/ModBlockEntities.java
public class ModBlockEntities {
	public static final DeferredRegister<BlockEntityType<?>> TYPEN = DeferredRegister.create(Registries.BLOCK_ENTITY_TYPE, Beispiel.MOD_ID);
	public static final DeferredRegister<MenuType<?>> MENUS = DeferredRegister.create(Registries.MENU, Beispiel.MOD_ID);
	public static final Supplier<BlockEntityType<SchmelzerTile>> SCHMELZER = TYPEN.register("schmelzer", () -> BlockEntityType.Builder.of(SchmelzerTile::new, ModItems.SCHMELZER.get()).build(null));
	public static final Supplier<MenuType<SchmelzerMenu>> SCHMELZER_MENU = MENUS.register("schmelzer", () -> new MenuType<>(SchmelzerMenu::new, FeatureFlags.VANILLA_SET));
}
```

```java fabric/BeispielClient.java
import net.fabricmc.fabric.api.client.rendering.v1.EntityRendererRegistry;
import org.lwjgl.glfw.GLFW;

public class BeispielClient implements ClientModInitializer { // in fabric.mod.json unter entrypoints.client eintragen
	static final KeyMapping SPRUNG = KeyBindingHelper.registerKeyBinding(new KeyMapping("key.beispiel.sprung", GLFW.GLFW_KEY_G, "key.categories.beispiel"));
	@Override public void onInitializeClient() {
		MenuScreens.register(ModBlockEntities.SCHMELZER_MENU, SchmelzerScreen::new);
		EntityRendererRegistry.register(ModEntities.WAECHTER, WaechterRenderer::new);
		ClientTickEvents.END_CLIENT_TICK.register(mc -> { while (SPRUNG.consumeClick()) ClientPlayNetworking.send(new Sprung(1)); });
		HudRenderCallback.EVENT.register((g, zeit) -> { Minecraft mc = Minecraft.getInstance(); if (mc.player != null && !mc.options.hideGui) g.drawString(mc.font, "Y " + mc.player.getBlockY(), 4, 4, 0xFFFFFF); });
	}
}
```

```java neoforge/BeispielClient.java
import org.lwjgl.glfw.GLFW;

@Mod(value = Beispiel.MOD_ID, dist = Dist.CLIENT)
public class BeispielClient {
	static final KeyMapping SPRUNG = new KeyMapping("key.beispiel.sprung", GLFW.GLFW_KEY_G, "key.categories.beispiel");
	public BeispielClient(IEventBus modBus) {
		modBus.addListener((RegisterMenuScreensEvent e) -> e.register(ModBlockEntities.SCHMELZER_MENU.get(), SchmelzerScreen::new));
		modBus.addListener((EntityRenderersEvent.RegisterRenderers e) -> e.registerEntityRenderer(ModEntities.WAECHTER.get(), WaechterRenderer::new));
		modBus.addListener((RegisterKeyMappingsEvent e) -> e.register(SPRUNG));
		modBus.addListener((RegisterGuiLayersEvent e) -> e.registerAboveAll(Beispiel.id("hoehe"), (g, zeit) -> { Minecraft mc = Minecraft.getInstance(); if (mc.player != null && !mc.options.hideGui) g.drawString(mc.font, "Y " + mc.player.getBlockY(), 4, 4, 0xFFFFFF); }));
		NeoForge.EVENT_BUS.addListener((ClientTickEvent.Post e) -> { while (SPRUNG.consumeClick()) PacketDistributor.sendToServer(new Sprung(1)); });
	}
}
```
