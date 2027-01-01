# Beute: was Blöcke, Wesen und Truhen hergeben
für: fabric neoforge forge paper datapack
wörter: beute loot drop droppen fallen lassen truhe chest loottable tabelle glück fortune behutsamkeit ausbeute
Beute sind Dateien in `data/<id>/loot_table/`: `blocks/<block>.json`, `entities/<wesen>.json`, `chests/<name>.json`. Ein Block ohne Datei lässt nichts fallen.

Block lässt sich selbst fallen: `{"type":"minecraft:block","pools":[{"rolls":1,"entries":[{"type":"minecraft:item","name":"<id>:rubin_block"}],"condition":{"type":"minecraft:survives_explosion"}}]}`

Erz mit Glück und Behutsamkeit (so macht es das Spiel selbst):
`{"type":"minecraft:block","pools":[{"rolls":1,"entries":[{"type":"minecraft:alternatives","children":[{"type":"minecraft:item","name":"<id>:rubin_erz","condition":"minecraft:tool/can_silk_touch"},{"type":"minecraft:item","name":"<id>:rubin","modifier":[{"type":"minecraft:apply_bonus","enchantment":"minecraft:fortune","formula":"minecraft:ore_drops"},{"type":"minecraft:explosion_decay"}]}]}]}]}`

Wesen, 0 bis 2 Stück und mehr mit Plünderung:
`{"type":"minecraft:entity","pools":[{"rolls":1,"entries":[{"type":"minecraft:item","name":"<id>:rubin","modifier":[{"type":"minecraft:set_count","count":{"type":"minecraft:uniform","min":0,"max":2}},{"type":"minecraft:enchanted_count_increase","enchantment":"minecraft:looting","count":{"type":"minecraft:uniform","min":0,"max":1}}]}]}]}`

Achtung: `"condition":"minecraft:tool/can_silk_touch"` als Text verweist auf eine Datei in `data/…/predicate/`. Eine eingebaute Bedingung ist immer ein Objekt: `"condition":{"type":"minecraft:killed_by_player"}`, mehrere mit `{"type":"minecraft:all_of","terms":[…]}`.

Aufbau: Jeder `pool` wird `rolls`-mal gezogen, unter den `entries` entscheidet `weight`. Häufige Bedingungen: `killed_by_player`, `random_chance` mit `chance`, `survives_explosion`, `match_tool`, `entity_properties`. Häufige Änderungen: `set_count`, `enchant_randomly`, `enchant_with_levels`, `set_components`, `furnace_smelt`.

Der Block braucht außerdem das richtige Werkzeug: Tag `data/minecraft/tags/block/mineable/pickaxe.json` und `needs_iron_tool.json`, dazu `requiresCorrectToolForDrops()` in den Properties.

**Vorhandene Tabellen erweitern**, ohne sie zu überschreiben (Überschreiben verträgt sich nicht mit anderen Mods):

```java fabric/ModBeute.java
public class ModBeute {
	public static void init() {
		LootTableEvents.MODIFY.register((key, table, source, registries) -> {
			if (!source.isBuiltin()) return; // Datenpakete des Nutzers in Ruhe lassen
			if (key.equals(BuiltInLootTables.SIMPLE_DUNGEON)) {
				table.withPool(LootPool.lootPool().setRolls(ContextIntProviders.exactly(1))
						.when(LootItemRandomChanceCondition.randomChance(0.25f))
						.add(LootItem.lootTableItem(ModItems.RUBIN).apply(SetItemCountFunction.setCount(ContextIntProviders.between(1, 3)))));
			}
		});
	}
}
```

NeoForge macht das mit Dateien: `data/<id>/loot_modifiers/` und einer `IGlobalLootModifier`-Klasse. Beute im Code auswürfeln: `level.getServer().reloadableRegistries().getLootTable(key).getRandomItems(params)`.

ältere:
- 26.2: andere Feldnamen in den Dateien: `"conditions":[{"condition":"…"}]` statt `"condition"`, `"functions":[{"function":"…"}]` statt `"modifier"`, und `match_tool` statt `minecraft:tool/can_silk_touch`; im Code `ConstantValue.exactly` und `UniformGenerator.between`
- 1.20.4: Ordner heißt `loot_tables`, `looting_enchant` statt `enchanted_count_increase`; Verzauberung in `match_tool` als `"enchantments":[{"enchantment":"minecraft:silk_touch"}]`
- 1.16.5: wie 1.20.4, `bonus_rolls` ohne Angabe
- 1.13.2: Blöcke haben keine Beute-Dateien, sondern `Block.getItemDropped` und `Block.quantityDropped`
- 1.12.2: Tabellen nur für Wesen und Truhen in `assets/<id>/loot_tables/`, anmelden mit `LootTableList.register`
- 1.8.9: gar keine Tabellen: `EntityLivingBase.dropFewItems` und `ChestGenHooks`
