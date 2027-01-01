# Block-Entity: Blöcke, die Daten und Inventar speichern
für: fabric neoforge
wörter: blockentity tileentity block entity inventar speichern kiste maschine ofen ticker daten synchronisieren container trichter hopper truhe energie strom fass
Ein `BlockState` kann nur wenige feste Werte. Alles andere (Inventar, Fortschritt, Text) liegt in einer `BlockEntity`, die zu genau einer Position gehört. Nach jeder Änderung `setChanged()` aufrufen, sonst wird sie nicht gespeichert.

```java beide/MuehleEntity.java
/** Eine Maschine mit Eingabe und Ausgabe, die 100 Ticks je Gegenstand arbeitet. */
public class MuehleEntity extends BlockEntity implements WorldlyContainer, MenuProvider {
	static final int DAUER = 100;
	private final NonNullList<ItemStack> items = NonNullList.withSize(2, ItemStack.EMPTY);
	private int fortschritt;
	/** Zahlen, die das offene Menü laufend zum Client schickt. */
	final ContainerData daten = new ContainerData() {
		@Override public int get(int i) { return i == 0 ? fortschritt : DAUER; }
		@Override public void set(int i, int wert) { if (i == 0) fortschritt = wert; }
		@Override public int getCount() { return 2; }
	};

	public MuehleEntity(BlockPos pos, BlockState state) { super(ModBlockEntities.MUEHLE, pos, state); }

	/** Jeden Tick auf dem Server, angemeldet in getTicker des Blocks. */
	static void tick(Level level, BlockPos pos, BlockState state, MuehleEntity be) {
		ItemStack in = be.items.get(0), out = be.items.get(1);
		boolean geht = in.is(Items.BONE) && (out.isEmpty() || out.is(Items.BONE_MEAL) && out.getCount() + 4 <= out.getMaxStackSize());
		if (!geht) { if (be.fortschritt != 0) { be.fortschritt = 0; be.setChanged(); } return; }
		if (++be.fortschritt >= DAUER) {
			be.fortschritt = 0;
			in.shrink(1);
			if (out.isEmpty()) be.items.set(1, new ItemStack(Items.BONE_MEAL, 4)); else out.grow(4);
		}
		be.setChanged();
	}

	// Speichern und laden
	@Override protected void saveAdditional(ValueOutput out) { super.saveAdditional(out); ContainerHelper.saveAllItems(out, items); out.putInt("fortschritt", fortschritt); }
	@Override protected void loadAdditional(ValueInput in) { super.loadAdditional(in); items.clear(); ContainerHelper.loadAllItems(in, items); fortschritt = in.getIntOr("fortschritt", 0); }

	// Menü
	@Override public Component getDisplayName() { return Component.translatable("block.beispiel.muehle"); }
	@Override public AbstractContainerMenu createMenu(int id, Inventory inventar, Player player) { return new MuehleMenu(id, inventar, this, daten); }

	// Inventar
	@Override public int getContainerSize() { return items.size(); }
	@Override public boolean isEmpty() { return items.stream().allMatch(ItemStack::isEmpty); }
	@Override public ItemStack getItem(int slot) { return items.get(slot); }
	@Override public ItemStack removeItem(int slot, int count) { ItemStack s = ContainerHelper.removeItem(items, slot, count); setChanged(); return s; }
	@Override public ItemStack removeItemNoUpdate(int slot) { return ContainerHelper.takeItem(items, slot); }
	@Override public void setItem(int slot, ItemStack stack) { items.set(slot, stack); setChanged(); }
	@Override public boolean stillValid(Player player) { return Container.stillValidBlockEntity(this, player); }
	@Override public void clearContent() { items.clear(); }

	// Was Trichter dürfen: von unten herausnehmen, sonst hineinlegen
	@Override public int[] getSlotsForFace(Direction side) { return side == Direction.DOWN ? new int[] { 1 } : new int[] { 0 }; }
	@Override public boolean canPlaceItemThroughFace(int slot, ItemStack stack, Direction side) { return slot == 0; }
	@Override public boolean canTakeItemThroughFace(int slot, ItemStack stack, Direction side) { return slot == 1; }
}
```

```java beide/MuehleBlock.java
public class MuehleBlock extends BaseEntityBlock {
	public MuehleBlock(Properties props) { super(props); }

	@Override public BlockEntity newBlockEntity(BlockPos pos, BlockState state) { return new MuehleEntity(pos, state); }
	@Override public <T extends BlockEntity> BlockEntityTicker<T> getTicker(Level level, BlockState state, BlockEntityType<T> type) { return level.isClientSide() ? null : createTickerHelper(type, ModBlockEntities.MUEHLE, MuehleEntity::tick); }

	@Override
	protected InteractionResult useWithoutItem(BlockState state, Level level, BlockPos pos, Player player, BlockHitResult hit) {
		if (!level.isClientSide() && level.getBlockEntity(pos) instanceof MuehleEntity be) player.openMenu(be);
		return InteractionResult.SUCCESS;
	}
}
```

```java fabric/ModBlockEntities.java
public class ModBlockEntities {
	public static final Block MUEHLE_BLOCK = ModBlocks.register("muehle", MuehleBlock::new, BlockBehaviour.Properties.ofFullCopy(Blocks.STONE).strength(3.5f));
	public static final BlockEntityType<MuehleEntity> MUEHLE = Registry.register(BuiltInRegistries.BLOCK_ENTITY_TYPE, Beispiel.id("muehle"), FabricBlockEntityTypeBuilder.create(MuehleEntity::new, MUEHLE_BLOCK).build());

	public static void init() {}
}
```

```java neoforge/ModBlockEntities.java
public class ModBlockEntities {
	private static final DeferredRegister<BlockEntityType<?>> TYPEN = DeferredRegister.create(Registries.BLOCK_ENTITY_TYPE, Beispiel.MOD_ID);
	public static final DeferredBlock<MuehleBlock> MUEHLE_BLOCK = ModBlocks.mitItem(ModBlocks.BLOCKS.registerBlock("muehle", MuehleBlock::new, p -> p.strength(3.5f)));
	public static final DeferredHolder<BlockEntityType<?>, BlockEntityType<MuehleEntity>> MUEHLE = TYPEN.register("muehle", () -> new BlockEntityType<>(MuehleEntity::new, MUEHLE_BLOCK.get()));

	public static void init(IEventBus modBus) { TYPEN.register(modBus); }
}
```

Ist die `BlockEntity` ein `Container`, fällt der Inhalt beim Abbauen von selbst heraus und Trichter funktionieren ohne weiteren Code.
Sollen Clients Daten sehen, ohne dass ein Menü offen ist (Text, schwebender Gegenstand): `getUpdatePacket()` gibt `ClientboundBlockEntityDataPacket.create(this)` zurück, `getUpdateTag(registries)` gibt `saveWithoutMetadata(registries)` zurück, und nach jeder Änderung `level.sendBlockUpdated(pos, state, state, Block.UPDATE_ALL)`.

ältere:
- 1.21.11: `BaseEntityBlock` verlangt `codec()`; speichern mit `ValueOutput` wie heute
- 1.21.1: `BlockEntity.saveAdditional(CompoundTag, HolderLookup.Provider)` und `BlockEntity.loadAdditional(CompoundTag, HolderLookup.Provider)`; Inhalt fallen lassen in `Block.onRemove` mit `Containers.dropContents`; `BaseEntityBlock.getRenderShape` muss `RenderShape.MODEL` zurückgeben, sonst ist der Block unsichtbar
- 1.20.1: `BlockEntity.saveAdditional(CompoundTag)`, `BlockEntity.load(CompoundTag)`
- 1.16.5: `TickableBlockEntity.tick` an der Block-Entity selbst, `BlockEntity.save`
- 1.12.2: `TileEntity`, `ITickable.update`, `TileEntity.writeToNBT`, `TileEntity.readFromNBT`, `TileEntity.markDirty`, anmelden mit `GameRegistry.registerTileEntity`
