# Blockzustände, Form und Verhalten
für: fabric neoforge
wörter: blockstate zustand property richtung facing drehen form shape kollision rechtsklick redstone signal nachbar tick wachsen pflanze wasserlogged platzieren draufsteht betreten schalter knopf hebel
Ein Zustand ist eine feste Kombination aus Properties (`BooleanProperty`, `IntegerProperty`, `EnumProperty`). Alle Kombinationen werden beim Start erzeugt, deshalb nur wenige Werte nehmen; für Zahlen, Text oder Inventar gibt es Block-Entities.

```java beide/LampenBlock.java
public class LampenBlock extends HorizontalDirectionalBlock {
	public static final BooleanProperty AN = BlockStateProperties.LIT;
	private static final VoxelShape FORM = Block.box(4, 0, 4, 12, 14, 12); // in Pixeln, 16 = ein Block

	public LampenBlock(Properties props) {
		super(props);
		registerDefaultState(defaultBlockState().setValue(FACING, Direction.NORTH).setValue(AN, false));
	}

	@Override protected void createBlockStateDefinition(StateDefinition.Builder<Block, BlockState> builder) { builder.add(FACING, AN); }
	@Override public BlockState getStateForPlacement(BlockPlaceContext ctx) { return defaultBlockState().setValue(FACING, ctx.getHorizontalDirection().getOpposite()).setValue(AN, ctx.getLevel().hasNeighborSignal(ctx.getClickedPos())); }
	@Override protected VoxelShape getShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext ctx) { return FORM; }

	@Override
	protected InteractionResult useWithoutItem(BlockState state, Level level, BlockPos pos, Player player, BlockHitResult hit) {
		if (!level.isClientSide()) {
			level.setBlock(pos, state.cycle(AN), Block.UPDATE_ALL); // der Zustand ist unveränderlich: neuen setzen
			level.playSound(null, pos, SoundEvents.LEVER_CLICK, SoundSource.BLOCKS, 0.5F, 1.0F);
		}
		return InteractionResult.SUCCESS;
	}

	@Override
	protected void neighborChanged(BlockState state, Level level, BlockPos pos, Block block, Orientation orientation, boolean moved) { // Redstone in der Nähe
		if (!level.isClientSide() && level.hasNeighborSignal(pos) != state.getValue(AN)) level.scheduleTick(pos, this, 2); // in 2 Ticks tick() aufrufen
	}

	@Override
	protected void tick(BlockState state, ServerLevel level, BlockPos pos, RandomSource random) { level.setBlock(pos, state.setValue(AN, level.hasNeighborSignal(pos)), Block.UPDATE_ALL); }

	@Override protected boolean isSignalSource(BlockState state) { return true; }
	@Override protected int getSignal(BlockState state, BlockGetter level, BlockPos pos, Direction side) { return state.getValue(AN) ? 7 : 0; }
}
```

Weitere Methoden aus `BlockBehaviour`: `useItemOn` (mit Gegenstand in der Hand, sonst `TRY_WITH_EMPTY_HAND` zurückgeben), `randomTick` (Wachstum; braucht `randomTicks()` in den Properties), `onPlace`, `affectNeighborsAfterRemoval`, `entityInside`, `stepOn` und `fallOn` (aus `Block`), `updateShape`, `canSurvive`, `getCollisionShape`, `getAnalogOutputSignal`.
Flags von `setBlock`: 1 Nachbarn benachrichtigen, 2 an Clients schicken, 3 beides (`UPDATE_ALL`).
Modell je Zustand in `blockstates/lampe.json`: `{"variants":{"facing=north,lit=false":{"model":"<id>:block/lampe"},"facing=east,lit=false":{"model":"<id>:block/lampe","y":90}}}`, es müssen alle Kombinationen vorkommen. Zäune und Mauern nutzen `multipart`.

ältere:
- 1.21.11: jeder Block mit eigener Klasse braucht `codec()` mit `BlockBehaviour.simpleCodec`, das entfiel später
- 1.21.1: `BlockBehaviour.neighborChanged` bekommt eine `BlockPos` statt `Orientation`
- 1.20.4: eine einzige Methode `BlockBehaviour.use` statt `useWithoutItem` und `useItemOn` (getrennt seit 1.20.5)
- 1.20.1: Methoden sind `public`, `codec()` gibt es nicht
- 1.12.2: `BlockStateContainer`, `Block.createBlockState`, `Block.getMetaFromState`, `Block.getStateFromMeta` (nur 16 Zustände), Rechtsklick `Block.onBlockActivated`, Form `Block.getBoundingBox`
