# Fabric 1.20.1: Maschine und Menü
für: fabric
version: 1.20.1 (1.18 bis 1.20.4)
wörter: blockentity inventar menü menu gui screen oberfläche maschine ofen kiste slot truhe behälter fenster strom

```java fabric/SchmelzerBlock.java
public class SchmelzerBlock extends BaseEntityBlock {
	public SchmelzerBlock(Properties p) { super(p); }
	@Override public RenderShape getRenderShape(BlockState s) { return RenderShape.MODEL; } // sonst unsichtbar
	@Override public BlockEntity newBlockEntity(BlockPos p, BlockState s) { return new SchmelzerTile(p, s); }
	@Override public <T extends BlockEntity> BlockEntityTicker<T> getTicker(Level l, BlockState s, BlockEntityType<T> t) { return l.isClientSide ? null : createTickerHelper(t, ModItems.SCHMELZER_TILE, SchmelzerTile::tick); }
	@Override public InteractionResult use(BlockState s, Level l, BlockPos p, Player wer, InteractionHand h, BlockHitResult hit) {
		if (!l.isClientSide && l.getBlockEntity(p) instanceof SchmelzerTile t) wer.openMenu(t);
		return InteractionResult.sidedSuccess(l.isClientSide);
	}
	@Override public void onRemove(BlockState s, Level l, BlockPos p, BlockState neu, boolean m) {
		if (!s.is(neu.getBlock()) && l.getBlockEntity(p) instanceof SchmelzerTile t) Containers.dropContents(l, p, t.lager);
		super.onRemove(s, l, p, neu, m);
	}
}
```

```java fabric/SchmelzerTile.java
public class SchmelzerTile extends BlockEntity implements MenuProvider {
	public static final int DAUER = 100;
	int fortschritt;
	final SimpleContainer lager = new SimpleContainer(2) { @Override public void setChanged() { super.setChanged(); SchmelzerTile.this.setChanged(); } };
	final ContainerData daten = new ContainerData() {
		@Override public int get(int i) { return fortschritt; }
		@Override public void set(int i, int v) { fortschritt = v; }
		@Override public int getCount() { return 1; }
	};
	public SchmelzerTile(BlockPos p, BlockState s) { super(ModItems.SCHMELZER_TILE, p, s); }

	static void tick(Level l, BlockPos p, BlockState s, SchmelzerTile t) {
		SimpleContainer rein = new SimpleContainer(t.lager.getItem(0));
		ItemStack raus = l.getRecipeManager().getRecipeFor(RecipeType.SMELTING, rein, l).map(r -> r.assemble(rein, l.registryAccess())).orElse(ItemStack.EMPTY), da = t.lager.getItem(1);
		if (raus.isEmpty() || !da.isEmpty() && (!ItemStack.isSameItemSameTags(da, raus) || da.getCount() + raus.getCount() > da.getMaxStackSize())) { t.fortschritt = 0; return; }
		if (++t.fortschritt < DAUER) return;
		t.fortschritt = 0; t.lager.removeItem(0, 1);
		if (da.isEmpty()) t.lager.setItem(1, raus); else { da.grow(raus.getCount()); t.lager.setChanged(); }
	}
	@Override protected void saveAdditional(CompoundTag n) { super.saveAdditional(n); n.put("lager", lager.createTag()); n.putInt("fortschritt", fortschritt); }
	@Override public void load(CompoundTag n) { super.load(n); lager.fromTag(n.getList("lager", Tag.TAG_COMPOUND)); fortschritt = n.getInt("fortschritt"); }

	@Override public Component getDisplayName() { return Component.translatable("block.beispiel.schmelzer"); }
	@Override public AbstractContainerMenu createMenu(int id, Inventory inv, Player p) { return new SchmelzerMenu(id, inv, lager, daten); }
}
```

```java fabric/SchmelzerMenu.java
public class SchmelzerMenu extends AbstractContainerMenu {
	private final Container lager;
	private final ContainerData daten;
	public SchmelzerMenu(int id, Inventory inv) { this(id, inv, new SimpleContainer(2), new SimpleContainerData(1)); } // so im Client
	public SchmelzerMenu(int id, Inventory inv, Container lager, ContainerData daten) {
		super(ModItems.SCHMELZER_MENU, id);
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
		if (s.isEmpty()) slot.set(ItemStack.EMPTY); else slot.setChanged();
		return alt;
	}
}
```

```java fabric/SchmelzerScreen.java
public class SchmelzerScreen extends AbstractContainerScreen<SchmelzerMenu> {
	private static final ResourceLocation BILD = new ResourceLocation("textures/gui/container/furnace.png");
	public SchmelzerScreen(SchmelzerMenu m, Inventory inv, Component titel) { super(m, inv, titel); }
	@Override public void render(GuiGraphics g, int mx, int my, float teil) { renderBackground(g); super.render(g, mx, my, teil); renderTooltip(g, mx, my); }
	@Override protected void renderBg(GuiGraphics g, float teil, int mx, int my) { g.blit(BILD, leftPos, topPos, 0, 0, imageWidth, imageHeight); g.blit(BILD, leftPos + 79, topPos + 34, 176, 14, menu.pfeil(), 17); }
}
```
