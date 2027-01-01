# Tags und Fortschritte
für: fabric neoforge forge paper datapack
wörter: tag tags fortschritt advancement erfolg achievement gruppe mineable werkzeugstufe trigger kriterium
**Tags** sind benannte Listen in `data/<namensraum>/tags/<art>/<name>.json`, zum Beispiel `data/minecraft/tags/block/mineable/pickaxe.json`: `{"values":["<id>:rubin_erz","#<id>:rubin_bloecke"]}`. Listen mehrerer Mods werden zusammengelegt, `"replace":true` nur mit gutem Grund. Art ist der Name des Registers: `block`, `item`, `entity_type`, `fluid`, `damage_type`, `enchantment`, `worldgen/biome`.

Wichtige Tags: `minecraft:mineable/pickaxe|axe|shovel|hoe`, `needs_stone_tool`, `needs_iron_tool`, `needs_diamond_tool`, `item/swords`, `item/trimmable_armor`, `item/planks`, `block/logs`, `block/climbable`, `block/dragon_immune`. Gemeinsame Tags aller Mods liegen unter `c:` (`c:ores/ruby`, `c:gems/ruby`), damit Rezepte mit fremden Mods funktionieren.

```java beide/ModTags.java
public class ModTags {
	public static final TagKey<Item> RUBINE = TagKey.create(Registries.ITEM, Beispiel.id("rubine"));
	public static final TagKey<Block> MAGISCH = TagKey.create(Registries.BLOCK, Beispiel.id("magisch"));

	public static boolean istRubin(ItemStack stack) { return stack.is(RUBINE); }
	public static boolean istMagisch(BlockState state) { return state.is(MAGISCH); }
}
```

**Fortschritte** liegen in `data/<id>/advancement/<name>.json`:
`{"parent":"<id>:wurzel","display":{"icon":{"id":"<id>:rubin"},"title":{"translate":"advancement.<id>.rubin"},"description":{"translate":"advancement.<id>.rubin.text"},"frame":"task"},"criteria":{"hat_rubin":{"trigger":"minecraft:inventory_changed","conditions":{"items":[{"items":"<id>:rubin"}]}}},"rewards":{"experience":50}}`

Der erste einer Seite hat keinen `parent`, dafür in `display` ein `"background":"minecraft:gui/advancements/backgrounds/stone"`. `frame` ist `task`, `goal` oder `challenge`. Häufige Auslöser: `inventory_changed`, `player_killed_entity`, `placed_block`, `consume_item`, `location`, `changed_dimension`, `tick`, `impossible` (nur per Code). Mehrere Bedingungen: `"requirements":[["a","b"],["c"]]` heißt (a oder b) und c.

Aus dem Code vergeben (Auslöser `minecraft:impossible`):

```java beide/Fortschritte.java
public class Fortschritte {
	public static void vergib(ServerPlayer player, String name) {
		AdvancementHolder a = player.level().getServer().getAdvancements().get(Beispiel.id(name));
		if (a == null) return;
		AdvancementProgress stand = player.getAdvancements().getOrStartProgress(a);
		for (String k : stand.getRemainingCriteria()) player.getAdvancements().award(a, k);
	}
}
```

ältere:
- 1.20.6: Ordner in der Mehrzahl: `tags/blocks`, `tags/items`, `advancements`; gemeinsame Tags bei Forge und NeoForge unter `forge:` statt `c:`
- 1.20.1: `Advancement` statt `AdvancementHolder`; Symbol mit `{"item":"…"}` statt `id`
- 1.18.1: Tags im Code mit Forges `BlockTags.createOptional` oder Fabrics `TagFactory.BLOCK.create`; `TagKey` gibt es noch nicht
- 1.16.5: Werkzeugstufe im Code mit `harvestLevel` und `harvestTool` statt Tags `mineable/…`
- 1.12.2: keine Tags, sondern Forges `OreDictionary.registerOre`; Fortschritte in `assets/<id>/advancements/`
- 1.11.2: `Achievement` und `AchievementPage` statt Fortschritten
