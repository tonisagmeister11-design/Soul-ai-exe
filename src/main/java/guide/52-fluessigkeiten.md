# Eigene Flüssigkeiten
für: fabric neoforge
wörter: flüssigkeit fluid eimer bucket wasser lava säure öl fließen tank
Eine Flüssigkeit besteht aus drei Teilen: dem `Fluid`, einem `LiquidBlock` in der Welt und einem Eimer.

```java fabric/ModFluids.java
public class ModFluids {
	static final ResourceKey<Item> EIMER_ID = ResourceKey.create(Registries.ITEM, Beispiel.id("saeure_eimer"));
	public static final FlowingFluid SAEURE = Registry.register(BuiltInRegistries.FLUID, Beispiel.id("saeure"), new Saeure(Fluid.Properties.of().bucketItem(EIMER_ID)));
	public static final Block SAEURE_BLOCK = ModBlocks.register("saeure", p -> new LiquidBlock(SAEURE, p), BlockBehaviour.Properties.ofFullCopy(Blocks.WATER));
	public static final Item EIMER = ModItems.register("saeure_eimer", p -> new BucketItem(SAEURE, p), new Item.Properties().craftRemainder(Items.BUCKET).stacksTo(1));

	public static void init() {}
}
```

```java neoforge/ModFluids.java
public class ModFluids {
	static final ResourceKey<Item> EIMER_ID = ResourceKey.create(Registries.ITEM, Beispiel.id("saeure_eimer"));
	private static final DeferredRegister<Fluid> FLUIDS = DeferredRegister.create(Registries.FLUID, Beispiel.MOD_ID);
	private static final DeferredRegister.Blocks BLOCKS = DeferredRegister.createBlocks(Beispiel.MOD_ID);
	private static final DeferredRegister.Items ITEMS = DeferredRegister.createItems(Beispiel.MOD_ID);

	public static final DeferredHolder<Fluid, Saeure> SAEURE = FLUIDS.register("saeure", () -> new Saeure(Fluid.Properties.of().bucketItem(EIMER_ID)));
	public static final DeferredBlock<LiquidBlock> SAEURE_BLOCK = BLOCKS.registerBlock("saeure", p -> new LiquidBlock(SAEURE.get(), p), () -> BlockBehaviour.Properties.ofFullCopy(Blocks.WATER));
	public static final DeferredItem<BucketItem> EIMER = ITEMS.registerItem("saeure_eimer", p -> new BucketItem(SAEURE.get(), p.craftRemainder(Items.BUCKET).stacksTo(1)));

	public static void init(IEventBus modBus) { FLUIDS.register(modBus); BLOCKS.register(modBus); ITEMS.register(modBus); }
}
```

```java beide/Saeure.java
public class Saeure extends FlowingFluid {
	public Saeure(Properties props) { super(props); }

	@Override protected boolean canConvertToSource(ServerLevel level) { return false; } // keine unendliche Quelle
	@Override protected void beforeDestroyingBlock(LevelAccessor level, BlockPos pos, BlockState state) { Block.dropResources(state, level, pos, state.hasBlockEntity() ? level.getBlockEntity(pos) : null); }
	@Override protected int getSlopeFindDistance(LevelReader level) { return 3; }
	@Override public int getDropOff(LevelReader level) { return 2; } // kleiner heißt weiter: Wasser 1, Lava 2
	@Override public int getTickDelay(LevelReader level) { return 10; } // Wasser 5, Lava 30
	@Override protected BlockState createLegacyBlock(FluidState state) { return ModFluids.SAEURE_BLOCK.defaultBlockState().setValue(LiquidBlock.LEVEL, getLegacyLevel(state)); }
	@Override protected boolean canBeReplacedWith(FluidState state, BlockGetter level, BlockPos pos, FluidState andere, Direction dir) { return dir == Direction.DOWN && !andere.is(this); }

	@Override
	protected void entityInside(Level level, BlockPos pos, Entity wesen, InsideBlockEffectApplier effekte) {
		if (level instanceof ServerLevel server && wesen instanceof LivingEntity && level.getGameTime() % 20 == 0) wesen.hurtServer(server, level.damageSources().magic(), 2);
	}
}
```

Aussehen im Client-Teil: Fabric `FluidRenderingRegistry.register(ModFluids.SAEURE, new FluidModel.Unbaked(…))`, NeoForge Ereignis `RegisterFluidModelsEvent` auf dem modBus mit `event.register(ModFluids.SAEURE, new FluidModel.Unbaked(…))`. Texturen `block/saeure_still.png` und `block/saeure_flow.png` (animiert, 16x512 und 32x1024). Damit Wesen schwimmen, die Flüssigkeit in die Tags `data/minecraft/tags/fluid/swimmable.json` und `entity_floatable.json` aufnehmen.

Tanks und Rohre: Fabric Transfer API (`FluidStorage`, `SingleVariantStorage<FluidVariant>`, ein Eimer sind 81000 Einheiten), NeoForge `Capabilities.Fluid` mit `ResourceHandler<FluidResource>` (ein Eimer sind 1000).

ältere:
- 26.3: je Flüssigkeit zwei Objekte, `Source` und `Flowing`, mit `getSource`, `getFlowing` und `getBucket`; Tag `minecraft:water` statt `swimmable`; NeoForge braucht zusätzlich einen `FluidType` und nutzt `BaseFlowingFluid.Source` und `BaseFlowingFluid.Flowing`
- 1.12.2: Forge `Fluid`, `FluidRegistry.registerFluid`, `BlockFluidClassic`, `FluidRegistry.addBucketForFluid`
