# Welt: Erze, Bäume, Pflanzen und Seen entstehen lassen
für: fabric neoforge forge datapack
wörter: erz ore welt generieren weltgenerierung worldgen ader baum tree pflanze blume feature placed configured spawnen untergrund höhe häufigkeit biom
Ein Chunk entsteht in Stufen: Strukturen planen, Biome, Gelände aus Rauschen (`noise`), Oberfläche, Höhlen (`carvers`), dann **Features** (Erze, Bäume, Gras, Seen), Licht, Wesen. Eigene Dinge hängt man bei den Features ein. Es braucht zwei Dateien und eine Zuordnung zu Biomen:

1. Was: `data/<id>/worldgen/feature/rubinerz.json`
`{"type":"minecraft:ore","size":6,"discard_chance_on_air_exposure":0,"targets":[{"target":{"predicate_type":"minecraft:tag_match","tag":"minecraft:stone_ore_replaceables"},"state":"<id>:rubin_erz"},{"target":{"predicate_type":"minecraft:tag_match","tag":"minecraft:deepslate_ore_replaceables"},"state":"<id>:tiefenschiefer_rubin_erz"}]}`
2. Wo und wie oft: `data/<id>/worldgen/placed_feature/rubinerz.json`
`{"feature":"<id>:rubinerz","placement":[{"type":"minecraft:count","count":8},{"type":"minecraft:in_square"},{"type":"minecraft:height_range","height":{"type":"minecraft:trapezoid","min_inclusive":{"absolute":-64},"max_inclusive":{"absolute":32}}},{"type":"minecraft:biome"}]}`
3. In welchen Biomen: bei Fabric mit Code, bei NeoForge mit einer Datei.

```java fabric/ModWelt.java
public class ModWelt {
	public static final ResourceKey<PlacedFeature> RUBINERZ = ResourceKey.create(Registries.PLACED_FEATURE, Beispiel.id("rubinerz"));

	public static void init() {
		BiomeModifications.addFeature(BiomeSelectors.foundInOverworld(), GenerationStep.Decoration.UNDERGROUND_ORES, RUBINERZ);
	}
}
```

NeoForge: `data/<id>/neoforge/biome_modifier/rubinerz.json`: `{"type":"neoforge:add_features","biomes":"#minecraft:is_overworld","features":"<id>:rubinerz","step":"underground_ores"}`

**Werte einschätzen**: `size` ist die Aderngröße (Diamant klein 4, Kohle 17), `count` Adern je Chunk (Diamant 7, Kohle 30 und 20), `trapezoid` heißt in der Mitte am häufigsten, `uniform` überall gleich. Selten: statt `count` ein `{"type":"minecraft:rarity_filter","chance":10}` (jeder zehnte Chunk).

**Auf dem Boden** (Blumen, Bäume): statt `height_range` ein `{"type":"minecraft:heightmap","heightmap":"MOTION_BLOCKING"}`, Schritt `vegetal_decoration`. Blume: `{"type":"minecraft:simple_block","to_place":{"id":"<id>:mondblume"}}`. Baum wie die Eiche:
`{"type":"minecraft:tree","trunk_provider":{"id":"<id>:mondstamm","properties":{"axis":"y"}},"foliage_provider":{"id":"<id>:mondlaub","properties":{"distance":"7","persistent":"false","waterlogged":"false"}},"trunk_placer":{"type":"minecraft:straight_trunk_placer","base_height":5,"height_rand_a":2,"height_rand_b":0},"foliage_placer":{"type":"minecraft:blob_foliage_placer","radius":2,"offset":0,"height":3},"minimum_size":{"type":"minecraft:two_layers_feature_size"},"below_trunk_provider":"minecraft:soil_beneath_tree","decorators":[],"ignore_vines":true}`
Platzierung mit `{"type":"minecraft:block_predicate_filter","predicate":{"type":"minecraft:would_survive","state":"<id>:mondsetzling"}}`, sonst wachsen Bäume auf Wasser. Setzling: `SaplingBlock` mit einem `TreeGrower`, der die Feature-ID nennt.

**Eigenes Feature im Code**, wenn keines der vorhandenen passt: Klasse mit `codec()` und `place(level, generator, random, pos)`, angemeldet in `BuiltInRegistries.FEATURE_TYPE`. Darin nur Blöcke im Umkreis von einem Chunk ändern.

**Testen**: Neue Welt anlegen (alte Chunks ändern sich nicht), `/place feature <id>:rubinerz`, `/locate biome`, im Zuschauermodus nachsehen. Jeder Fehler in den Dateien verhindert das Laden der Welt, die Meldung nennt Datei und Feld.

ältere:
- 26.2: das „Was“ liegt in `worldgen/configured_feature/` und hat die Form `{"type":"minecraft:ore","config":{…}}`, im Code `ConfiguredFeature` und `Registries.CONFIGURED_FEATURE`; Blockzustände als `{"Name":"…","Properties":{…}}`
- 1.20.1: wie 26.2, bei Forge `data/<id>/forge/biome_modifier/` mit `forge:add_features`
- 1.18.2: Features werden im Code angemeldet (`FeatureUtils.register`, `PlacementUtils.register`), bei Forge im `BiomeLoadingEvent`
- 1.17.1: Erze mit `OreConfiguration` und `RangeDecorator`, ohne PlacedFeature
- 1.16.5: nur bis y = 0, `OreConfiguration` mit `OreConfiguration.Predicates.NATURAL_STONE`
- 1.12.2: `IWorldGenerator`, angemeldet mit `GameRegistry.registerWorldGenerator`, darin `new WorldGenMinable(state, größe).generate(world, random, pos)`
