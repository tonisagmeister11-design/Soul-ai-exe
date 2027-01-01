# Aufbau eines Mod-Projekts und alle Dateipfade
für: fabric neoforge
wörter: projekt aufbau struktur ordner pfad datei fabric.mod.json neoforge.mods.toml entrypoint einstieg start gradle modid namespace mehrzahl einzahl sprachdatei übersetzung json
Ein Mod hat genau eine ID (klein, `a-z0-9_`). Alles Eigene heißt `<id>:<name>`. Die Startklasse meldet alles an, bevor die Register schließen.

```java fabric/Beispiel.java
public class Beispiel implements ModInitializer {
	public static final String MOD_ID = "beispiel";
	public static final Logger LOGGER = LoggerFactory.getLogger(MOD_ID);

	public static Identifier id(String name) { return Identifier.fromNamespaceAndPath(MOD_ID, name); }

	@Override
	public void onInitialize() { // läuft auf Client und Server, einmal beim Start
		ModComponents.init(); // zuerst, was andere brauchen
		ModBlocks.init();
		ModItems.init();
		ModTools.init();
		ModFood.init();
		ModBlockEntities.init();
		ModMenus.init();
		ModEntities.init();
		ModEffects.init();
		Netzwerk.init();
		Ereignisse.init();
		Befehle.init();
	}
}
```

```java neoforge/Beispiel.java
import com.mojang.logging.LogUtils;
import net.neoforged.fml.config.ModConfig;

@Mod(Beispiel.MOD_ID)
public class Beispiel {
	public static final String MOD_ID = "beispiel";
	public static final Logger LOGGER = LogUtils.getLogger();

	public static Identifier id(String name) { return Identifier.fromNamespaceAndPath(MOD_ID, name); }

	/** modBus: Anmelden und Start. NeoForge.EVENT_BUS: alles, was im laufenden Spiel passiert. */
	public Beispiel(IEventBus modBus, ModContainer container) {
		ModComponents.init(modBus);
		ModBlocks.BLOCKS.register(modBus);
		ModItems.ITEMS.register(modBus);
		ModItems.TABS.register(modBus);
		ModTools.init();
		ModFood.init();
		ModBlockEntities.init(modBus);
		ModMenus.MENUS.register(modBus);
		ModEntities.init(modBus);
		ModEffects.init(modBus);
		ModSounds.init(modBus);
		ModRezepte.init(modBus);
		ModDaten.ATTACHMENTS.register(modBus);
		modBus.addListener(Netzwerk::anmelden);
		Ereignisse.init();
		Befehle.init();
		container.registerConfig(ModConfig.Type.LOCAL, Einstellungen.SPEC);
	}
}
```

Fabric trägt Startklassen in `src/main/resources/fabric.mod.json` ein: `"entrypoints":{"main":["paket.Beispiel"],"client":["paket.BeispielClient"],"fabric-datagen":["paket.BeispielData"]}`, Mixins unter `"mixins":["beispiel.mixins.json"]`. Alles, was Bildschirm, Rendern, Tasten oder Klassen aus `net.minecraft.client` benutzt, gehört in die Client-Startklasse (`ClientModInitializer`). Sonst stürzt ein Server mit `ClassNotFoundException` oder „invalid dist“ ab.

Pfade unter `src/main/resources`, heute alle in der Einzahl:
- `assets/<id>/`: `items`, `models/item`, `models/block`, `blockstates`, `textures/item`, `textures/block`, `textures/entity`, `textures/gui/sprites`, `textures/mob_effect`, `equipment`, `lang/en_us.json`, `sounds.json`, `sounds/*.ogg`, `particles`, `atlases`, `shaders`
- `data/<id>/`: `recipe`, `loot_table/blocks`, `loot_table/entities`, `loot_table/chests`, `advancement`, `tags/item`, `tags/block`, `tags/entity_type`, `enchantment`, `damage_type`, `structure`, `worldgen/...`, `dimension`, `dimension_type`, `function`, `predicate`
- Tags des Spiels erweitern: dieselbe Datei unter `data/minecraft/tags/...` anlegen, die Werte werden zusammengeführt. Gemeinsame Tags aller Mods: `data/c/tags/item/ingots/rubin.json`

Den genauen Inhalt einer Spieldatei zeigt `minecraft_lookup`, zum Beispiel `{"query":"recipe/diamond_sword"}`.
Bauen: `java_build` mit build, server (echter Testserver), client (Spiel öffnen). Das fertige JAR liegt in `build/libs` und kommt in den Ordner `mods`, bei Fabric zusammen mit der Fabric API.

ältere:
- 1.21.10: `Identifier` heißt `ResourceLocation`
- 1.20.6: Ordner in der Mehrzahl: `recipes`, `loot_tables`, `advancements`, `tags/items`, `tags/blocks`, `structures`, `functions`. Ab 1.21 in der Einzahl
- 1.20.1: Forge liest `META-INF/mods.toml` statt `neoforge.mods.toml`
- 1.12.2: `mcmod.info`, Sprache als `en_us.lang`, Rezepte unter `assets/<id>/recipes`; vor 1.12 Rezepte nur im Code mit `GameRegistry`
