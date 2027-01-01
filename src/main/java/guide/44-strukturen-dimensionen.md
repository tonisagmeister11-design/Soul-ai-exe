# Strukturen, Biome und eigene Dimensionen
für: fabric neoforge forge datapack
wörter: struktur structure gebäude haus dorf turm ruine dungeon jigsaw dimension welt portal biom biome himmel template pool nbt
Alles hier sind Dateien im Datenpaket-Teil der Mod, Code ist nur für Portale und Besonderes nötig.

**Struktur** (ein Gebäude, das in der Welt auftaucht):
1. Im Spiel bauen, mit dem Strukturblock speichern (`/give @s structure_block`), die Datei aus `saves/<Welt>/generated/<id>/structures/turm.nbt` nach `data/<id>/structure/turm.nbt` kopieren. Größer als 48 Blöcke: in Teile zerlegen und mit Verbundblöcken (jigsaw) verbinden.
2. `data/<id>/worldgen/template_pool/turm.json`: `{"fallback":"minecraft:empty","elements":[{"weight":1,"element":{"element_type":"minecraft:single_pool_element","location":"<id>:turm","processors":"minecraft:empty","projection":"rigid"}}]}`
3. `data/<id>/worldgen/structure/turm.json`: `{"type":"minecraft:jigsaw","biomes":"#minecraft:is_forest","step":"surface_structures","spawn_overrides":{},"terrain_adaptation":"beard_thin","start_pool":"<id>:turm","size":1,"start_height":{"absolute":0},"project_start_to_heightmap":"WORLD_SURFACE_WG","max_distance_from_center":80,"use_expansion_hack":false}`
4. `data/<id>/worldgen/structure_set/tuerme.json`: `{"structures":[{"structure":"<id>:turm","weight":1}],"placement":{"type":"minecraft:random_spread","spacing":24,"separation":8,"salt":91823746}}` (`spacing` ist der mittlere Abstand in Chunks, `separation` der kleinste, `salt` eine eigene Zahl)
Testen: `/place structure <id>:turm` und `/locate structure <id>:turm`. Truhen darin bekommen ihre Beute über das Feld `LootTable`.

Ein Gebäude per Code setzen:

```java beide/Bauwerk.java
public class Bauwerk {
	public static boolean setze(ServerLevel level, BlockPos pos, Identifier name) {
		Optional<StructureTemplate> t = level.getStructureTemplateManager().get(name);
		if (t.isEmpty()) return false;
		StructurePlaceSettings wie = new StructurePlaceSettings().setRotation(Rotation.getRandom(level.getRandom()));
		return t.get().placeInWorld(level, pos, pos, wie, level.getRandom(), 2);
	}
}
```

**Biom**: `data/<id>/worldgen/biome/mondwald.json`, am besten ein vorhandenes mit `minecraft_lookup` ansehen („worldgen/biome/plains“) und ändern: `has_precipitation`, `temperature`, `downfall`, Farben, `carvers`, `features` (elf Listen, eine je Schritt; die Reihenfolge der Features muss in allen Biomen gleich sein). In die Oberwelt kommt ein Biom nur mit einer Bibliothek wie TerraBlender oder Biolith, in eine eigene Dimension ohne.

**Dimension**: zwei Dateien. `data/<id>/dimension_type/mond.json` (Höhe, Licht, `coordinate_scale`; ein vorhandenes als Vorlage nehmen) und `data/<id>/dimension/mond.json`:
`{"type":"<id>:mond","generator":{"type":"minecraft:noise","settings":"minecraft:overworld","biome_source":{"type":"minecraft:fixed","biome":"<id>:mondwald"}}}`
Flach statt Gelände: `{"type":"minecraft:flat","settings":{"biome":"minecraft:the_void","layers":[{"block":"minecraft:bedrock","height":1},{"block":"minecraft:end_stone","height":60}]}}`. Neue Dimensionen entstehen erst nach Neustart der Welt. Hinkommen: `/execute in <id>:mond run tp @s 0 100 0` oder per Code:

```java beide/Reise.java
public class Reise {
	public static final ResourceKey<Level> MOND = ResourceKey.create(Registries.DIMENSION, Beispiel.id("mond"));

	public static void zumMond(ServerPlayer player) {
		ServerLevel ziel = player.level().getServer().getLevel(MOND);
		if (ziel == null) return; // Datei fehlt oder Welt nicht neu gestartet
		BlockPos oben = ziel.getHeightmapPos(Heightmap.Types.MOTION_BLOCKING_NO_LEAVES, player.blockPosition());
		player.teleport(new TeleportTransition(ziel, Vec3.atBottomCenterOf(oben), Vec3.ZERO, player.getYRot(), player.getXRot(), TeleportTransition.DO_NOTHING));
	}
}
```

ältere:
- 1.21.1: Dimensionstyp mit einzelnen Feldern (`ultrawarm`, `natural`, `bed_works`, `effects`) statt `attributes`; `DimensionTransition` statt `TeleportTransition`, `Entity.changeDimension` statt `teleport`
- 1.20.6: Bauwerke liegen in `data/<id>/structures/` (Mehrzahl)
- 1.20.1: `ServerPlayer.teleportTo(level, x, y, z, yaw, pitch)`
- 1.18.2: erste Version mit Strukturen und Dimensionen als Dateien in dieser Form, `structure_set` kam hier dazu
- 1.16.5: Strukturen im Code mit `StructureFeature` und `StructurePoolElement`
- 1.12.2: `WorldProvider` und `DimensionManager.registerDimension`, Biome als Klasse `Biome` mit `BiomeManager.addBiome`, Bauwerke mit `Template` oder Block für Block
