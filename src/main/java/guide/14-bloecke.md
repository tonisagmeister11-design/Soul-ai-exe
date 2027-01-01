# Blöcke anlegen
für: fabric neoforge
wörter: block blöcke erz ore stein registrieren härte strength licht beute drop abbauen mineable treppe stufe zaun tür modell blockstate leuchtet leuchtend lampe
`Block` ist wie `Item` ein einziges Objekt. In der Welt steht ein `BlockState` (Block plus Zustand). Zum Platzieren braucht ein Block zusätzlich ein `BlockItem` mit derselben ID.

```java fabric/ModBlocks.java
public class ModBlocks {
	public static final Block RUBIN_BLOCK = register("rubin_block", Block::new, BlockBehaviour.Properties.of().mapColor(MapColor.COLOR_RED).strength(5.0F, 6.0F).sound(BlockSoundSets.METAL).requiresCorrectToolForDrops());
	public static final Block RUBIN_ERZ = register("rubin_erz", props -> new DropExperienceBlock(UniformInt.of(3, 7), props), BlockBehaviour.Properties.ofFullCopy(Blocks.DIAMOND_ORE));
	public static final Block RUBIN_TREPPE = register("rubin_treppe", props -> new StairBlock(RUBIN_BLOCK.defaultBlockState(), props), BlockBehaviour.Properties.ofFullCopy(Blocks.STONE_STAIRS));
	public static final Block LAMPE = register("lampe", LampenBlock::new, BlockBehaviour.Properties.of().strength(0.3F).sound(BlockSoundSets.GLASS).lightLevel(state -> state.getValue(LampenBlock.AN) ? 15 : 0));

	static <T extends Block> T register(String name, Function<BlockBehaviour.Properties, T> factory, BlockBehaviour.Properties props) {
		Identifier id = Beispiel.id(name);
		T block = Registry.register(BuiltInRegistries.BLOCK, id, factory.apply(props.setId(ResourceKey.create(Registries.BLOCK, id))));
		ResourceKey<Item> item = ResourceKey.create(Registries.ITEM, id);
		Registry.register(BuiltInRegistries.ITEM, item, new BlockItem(block, new Item.Properties().useBlockDescriptionPrefix().setId(item))); // Name aus block.<id>.<name>
		return block;
	}

	public static void init() {
		CreativeModeTabEvents.modifyOutputEvent(CreativeModeTabs.BUILDING_BLOCKS).register(out -> { out.accept(RUBIN_BLOCK); out.accept(LAMPE); });
	}
}
```

```java neoforge/ModBlocks.java
public class ModBlocks {
	public static final DeferredRegister.Blocks BLOCKS = DeferredRegister.createBlocks(Beispiel.MOD_ID);

	public static final DeferredBlock<Block> RUBIN_BLOCK = mitItem(BLOCKS.registerSimpleBlock("rubin_block", p -> p.mapColor(MapColor.COLOR_RED).strength(5.0F, 6.0F).sound(BlockSoundSets.METAL).requiresCorrectToolForDrops()));
	public static final DeferredBlock<DropExperienceBlock> RUBIN_ERZ = mitItem(BLOCKS.registerBlock("rubin_erz", p -> new DropExperienceBlock(UniformInt.of(3, 7), p), () -> BlockBehaviour.Properties.ofFullCopy(Blocks.DIAMOND_ORE)));
	public static final DeferredBlock<StairBlock> RUBIN_TREPPE = mitItem(BLOCKS.registerBlock("rubin_treppe", p -> new StairBlock(RUBIN_BLOCK.get().defaultBlockState(), p), () -> BlockBehaviour.Properties.ofFullCopy(Blocks.STONE_STAIRS)));
	public static final DeferredBlock<LampenBlock> LAMPE = mitItem(BLOCKS.registerBlock("lampe", LampenBlock::new, p -> p.strength(0.3F).sound(BlockSoundSets.GLASS).lightLevel(state -> state.getValue(LampenBlock.AN) ? 15 : 0)));

	static <T extends Block> DeferredBlock<T> mitItem(DeferredBlock<T> block) { ModItems.ITEMS.registerSimpleBlockItem(block); return block; }
}
```

`strength(Härte, Sprengfestigkeit)`: Erde 0.5, Holz 2/3, Stein 1.5/6, Erz 3, Eisenblock 5/6, Obsidian 50/1200, unzerstörbar -1/3600000. Weitere: `noCollision`, `noOcclusion` (bei allem, was kein voller Würfel ist, sonst fehlen die Nachbarflächen), `instabreak`, `randomTicks`, `friction`, `pushReaction`, `ignitedByLava`.

Diese Dateien gehören dazu:
- `assets/<id>/blockstates/rubin_block.json`: `{"variants":{"":{"model":"<id>:block/rubin_block"}}}`
- `assets/<id>/models/block/rubin_block.json`: `{"parent":"minecraft:block/cube_all","textures":{"all":"<id>:block/rubin_block"}}`
- `assets/<id>/items/rubin_block.json`: `{"model":{"type":"minecraft:model","model":"<id>:block/rubin_block"}}`
- `assets/<id>/textures/block/rubin_block.png`, Sprache `block.<id>.rubin_block`
- `data/<id>/loot_table/blocks/rubin_block.json`, ohne die lässt der Block nichts fallen:
`{"type":"minecraft:block","pools":[{"rolls":1,"entries":[{"type":"minecraft:item","name":"<id>:rubin_block"}],"condition":{"type":"minecraft:survives_explosion"}}]}`
- `data/minecraft/tags/block/mineable/pickaxe.json` und bei `requiresCorrectToolForDrops` zusätzlich `needs_stone_tool.json`, `needs_iron_tool.json` oder `needs_diamond_tool.json`: `{"values":["<id>:rubin_block"]}`. Fehlt der Tag, bekommt man auch mit der besten Spitzhacke nichts.

ältere:
- 1.21.1: kein `setId`, kein `useBlockDescriptionPrefix`; Klang mit `SoundType.METAL`; `BlockBehaviour.Properties.ofFullCopy` gibt es schon
- 1.20.1: `BlockBehaviour.Properties.copy` statt `ofFullCopy`; Ordner heißen `loot_tables/blocks` und `tags/blocks` (Mehrzahl bis 1.20.6)
- 1.19.2: `BlockBehaviour.Properties.of(Material)`, `Material` entfiel mit 1.20
- 1.12.2: `Block(Material)`, `Block.setHardness`, `Block.setResistance`, `Block.setHarvestLevel`, `Block.setSoundType`, Beute über `Block.getItemDropped`, Blockitem ist `ItemBlock`
