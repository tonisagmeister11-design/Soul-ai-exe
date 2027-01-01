# Forge 1.20.1: Maschine, Menü
für: forge
version: 1.20.1 (1.18 bis 1.20.4)
wörter: blockentity inventar menü menu gui screen oberfläche maschine ofen kiste slot energie capability truhe behälter fenster strom

```java forge/ModTypen.java
public class ModTypen {
	public static final DeferredRegister<BlockEntityType<?>> TILES = DeferredRegister.create(ForgeRegistries.BLOCK_ENTITY_TYPES, Beispiel.MOD_ID);
	public static final DeferredRegister<MenuType<?>> MENUS = DeferredRegister.create(ForgeRegistries.MENU_TYPES, Beispiel.MOD_ID);
	public static final DeferredRegister<EntityType<?>> WESEN = DeferredRegister.create(ForgeRegistries.ENTITY_TYPES, Beispiel.MOD_ID);

	public static final RegistryObject<BlockEntityType<SchmelzerTile>> SCHMELZER = TILES.register("schmelzer", () -> BlockEntityType.Builder.of(SchmelzerTile::new, ModItems.SCHMELZER.get()).build(null));
	public static final RegistryObject<MenuType<SchmelzerMenu>> SCHMELZER_MENU = MENUS.register("schmelzer", () -> IForgeMenuType.create((id, inv, buf) -> new SchmelzerMenu(id, inv, (SchmelzerTile) inv.player.level().getBlockEntity(buf.readBlockPos()), new SimpleContainerData(1))));
	public static final RegistryObject<EntityType<Waechter>> WAECHTER = WESEN.register("waechter", () -> EntityType.Builder.of(Waechter::new, MobCategory.MONSTER).sized(0.6f, 1.95f).build("waechter"));
}
```

```java forge/SchmelzerBlock.java
public class SchmelzerBlock extends BaseEntityBlock {
	public static final DirectionProperty RICHTUNG = BlockStateProperties.HORIZONTAL_FACING;
	public SchmelzerBlock(Properties p) { super(p); registerDefaultState(stateDefinition.any().setValue(RICHTUNG, Direction.NORTH)); }

	@Override protected void createBlockStateDefinition(StateDefinition.Builder<Block, BlockState> b) { b.add(RICHTUNG); }
	@Override public BlockState getStateForPlacement(BlockPlaceContext c) { return defaultBlockState().setValue(RICHTUNG, c.getHorizontalDirection().getOpposite()); }
	@Override public RenderShape getRenderShape(BlockState s) { return RenderShape.MODEL; } // sonst unsichtbar
	@Override public BlockEntity newBlockEntity(BlockPos p, BlockState s) { return new SchmelzerTile(p, s); }
	@Override public <T extends BlockEntity> BlockEntityTicker<T> getTicker(Level l, BlockState s, BlockEntityType<T> t) { return l.isClientSide ? null : createTickerHelper(t, ModTypen.SCHMELZER.get(), SchmelzerTile::tick); }

	@Override public InteractionResult use(BlockState s, Level l, BlockPos p, Player wer, InteractionHand h, BlockHitResult hit) {
		if (!l.isClientSide && l.getBlockEntity(p) instanceof SchmelzerTile t) NetworkHooks.openScreen((ServerPlayer) wer, t, p); // p landet im buf des Menüs
		return InteractionResult.sidedSuccess(l.isClientSide);
	}
	@Override public void onRemove(BlockState s, Level l, BlockPos p, BlockState neu, boolean m) {
		if (!s.is(neu.getBlock()) && l.getBlockEntity(p) instanceof SchmelzerTile t) for (int i = 0; i < 2; i++) Containers.dropItemStack(l, p.getX(), p.getY(), p.getZ(), t.lager.getStackInSlot(i));
		super.onRemove(s, l, p, neu, m);
	}
}
```

```java forge/SchmelzerTile.java
import org.jetbrains.annotations.Nullable;

public class SchmelzerTile extends BlockEntity implements MenuProvider {
	public static final int DAUER = 100;
	int fortschritt;
	final ItemStackHandler lager = new ItemStackHandler(2) { @Override protected void onContentsChanged(int slot) { setChanged(); } };
	private final LazyOptional<IItemHandler> zugang = LazyOptional.of(() -> lager);
	final ContainerData daten = new ContainerData() {
		@Override public int get(int i) { return fortschritt; }
		@Override public void set(int i, int v) { fortschritt = v; }
		@Override public int getCount() { return 1; }
	};

	public SchmelzerTile(BlockPos p, BlockState s) { super(ModTypen.SCHMELZER.get(), p, s); }

	static void tick(Level l, BlockPos p, BlockState s, SchmelzerTile t) {
		ItemStack rein = t.lager.getStackInSlot(0);
		ItemStack raus = rein.isEmpty() ? ItemStack.EMPTY : l.getRecipeManager().getRecipeFor(RecipeType.SMELTING, new SimpleContainer(rein), l).map(r -> r.getResultItem(l.registryAccess()).copy()).orElse(ItemStack.EMPTY);
		if (raus.isEmpty() || !t.lager.insertItem(1, raus, true).isEmpty()) { t.fortschritt = 0; return; }
		if (++t.fortschritt < DAUER) return;
		t.fortschritt = 0; t.lager.extractItem(0, 1, false); t.lager.insertItem(1, raus, false);
	}

	@Override protected void saveAdditional(CompoundTag n) { super.saveAdditional(n); n.put("lager", lager.serializeNBT()); n.putInt("fortschritt", fortschritt); }
	@Override public void load(CompoundTag n) { super.load(n); lager.deserializeNBT(n.getCompound("lager")); fortschritt = n.getInt("fortschritt"); }

	/** Trichter und Rohre anderer Mods fragen danach. */
	@Override public <T> LazyOptional<T> getCapability(Capability<T> c, @Nullable Direction seite) { return c == ForgeCapabilities.ITEM_HANDLER ? zugang.cast() : super.getCapability(c, seite); }
	@Override public void invalidateCaps() { super.invalidateCaps(); zugang.invalidate(); }

	@Override public Component getDisplayName() { return Component.translatable("block.beispiel.schmelzer"); }
	@Override public AbstractContainerMenu createMenu(int id, Inventory inv, Player p) { return new SchmelzerMenu(id, inv, this, daten); }
}
```

```java forge/SchmelzerMenu.java
public class SchmelzerMenu extends AbstractContainerMenu {
	private final SchmelzerTile tile;
	private final ContainerData daten;

	public SchmelzerMenu(int id, Inventory inv, SchmelzerTile tile, ContainerData daten) {
		super(ModTypen.SCHMELZER_MENU.get(), id);
		this.tile = tile; this.daten = daten;
		addSlot(new SlotItemHandler(tile.lager, 0, 56, 35));
		addSlot(new SlotItemHandler(tile.lager, 1, 116, 35) { @Override public boolean mayPlace(ItemStack s) { return false; } });
		for (int z = 0; z < 3; z++) for (int s = 0; s < 9; s++) addSlot(new Slot(inv, s + z * 9 + 9, 8 + s * 18, 84 + z * 18));
		for (int s = 0; s < 9; s++) addSlot(new Slot(inv, s, 8 + s * 18, 142));
		addDataSlots(daten); // hält den Fortschritt im Client aktuell
	}
	int pfeil() { return daten.get(0) * 24 / SchmelzerTile.DAUER; }

	@Override public boolean stillValid(Player p) { return stillValid(ContainerLevelAccess.create(tile.getLevel(), tile.getBlockPos()), p, ModItems.SCHMELZER.get()); }
	@Override public ItemStack quickMoveStack(Player p, int i) {
		Slot slot = slots.get(i);
		if (!slot.hasItem()) return ItemStack.EMPTY;
		ItemStack s = slot.getItem(), alt = s.copy();
		if (i < 2 ? !moveItemStackTo(s, 2, 38, true) : !moveItemStackTo(s, 0, 1, false)) return ItemStack.EMPTY;
		if (s.isEmpty()) slot.set(ItemStack.EMPTY); else slot.setChanged();
		return alt;
	}
}
```

```java forge/SchmelzerScreen.java
public class SchmelzerScreen extends AbstractContainerScreen<SchmelzerMenu> {
	private static final ResourceLocation BILD = new ResourceLocation("textures/gui/container/furnace.png");
	public SchmelzerScreen(SchmelzerMenu m, Inventory inv, Component titel) { super(m, inv, titel); }

	@Override public void render(GuiGraphics g, int mx, int my, float teil) { renderBackground(g); super.render(g, mx, my, teil); renderTooltip(g, mx, my); }
	@Override protected void renderBg(GuiGraphics g, float teil, int mx, int my) {
		g.blit(BILD, leftPos, topPos, 0, 0, imageWidth, imageHeight);
		g.blit(BILD, leftPos + 79, topPos + 34, 176, 14, menu.pfeil(), 17);
	}
}
```

```java forge/ClientAufbau.java
@Mod.EventBusSubscriber(modid = Beispiel.MOD_ID, bus = Mod.EventBusSubscriber.Bus.MOD, value = Dist.CLIENT)
public class ClientAufbau {
	@SubscribeEvent public static void start(FMLClientSetupEvent e) { e.enqueueWork(() -> MenuScreens.register(ModTypen.SCHMELZER_MENU.get(), SchmelzerScreen::new)); }
	@SubscribeEvent public static void wesen(EntityRenderersEvent.RegisterRenderers e) { e.registerEntityRenderer(ModTypen.WAECHTER.get(), WaechterRenderer::new); }
}
```

ältere:
- 1.19.2: `ForgeCapabilities.ITEM_HANDLER` heißt bis 1.18.2 `CapabilityItemHandler.ITEM_HANDLER_CAPABILITY`, `NetworkHooks.openScreen` heißt `openGui`
