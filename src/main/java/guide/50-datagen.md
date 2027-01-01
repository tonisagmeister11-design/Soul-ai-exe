# Dateien erzeugen lassen (Datagen)
für: fabric neoforge forge
wörter: datagen datengenerator generieren automatisch provider modelle erzeugen viele blöcke dateien rundatagen
Lohnt sich ab etwa zehn Blöcken oder Gegenständen. Bei weniger sind Dateien von Hand schneller. Fabric: im `build.gradle` `fabricApi { configureDataGeneration { client = true } }`, in `fabric.mod.json` `"fabric-datagen":["<paket>.BeispielData"]`, dann `java_build` mit dem Gradle-Befehl `runDatagen`. Ergebnis in `src/main/generated`, das kommt mit in die JAR.

```java fabric/BeispielData.java
import net.fabricmc.fabric.api.client.datagen.v1.provider.FabricModelProvider;
import net.minecraft.client.data.models.BlockModelGenerators;
import net.minecraft.client.data.models.ItemModelGenerators;
import net.minecraft.client.data.models.model.ModelTemplates;

public class BeispielData implements DataGeneratorEntrypoint {
	@Override
	public void onInitializeDataGenerator(FabricDataGenerator gen) {
		FabricDataGenerator.Pack pack = gen.createPack();
		pack.addProvider(Modelle::new);
		pack.addProvider(Deutsch::new);
		pack.addProvider(Gegenstandstags::new);
	}

	static class Modelle extends FabricModelProvider {
		Modelle(FabricPackOutput out) { super(out); }
		@Override public void generateBlockStateModels(BlockModelGenerators g) { g.createTrivialCube(ModBlocks.RUBIN_BLOCK); g.createTrivialCube(ModBlocks.RUBIN_ERZ); }
		@Override public void generateItemModels(ItemModelGenerators g) { g.generateFlatItem(ModItems.RUBIN, ModelTemplates.FLAT_ITEM); g.generateFlatItem(ModTools.SCHWERT, ModelTemplates.FLAT_HANDHELD_ITEM); }
	}

	static class Deutsch extends FabricLanguageProvider {
		Deutsch(FabricPackOutput out, CompletableFuture<HolderLookup.Provider> reg) { super(out, "de_de", reg); }
		@Override public void generateTranslations(HolderLookup.Provider reg, TranslationBuilder t) { t.add(ModItems.RUBIN, "Rubin"); t.add(ModBlocks.RUBIN_BLOCK, "Rubinblock"); }
	}

	static class Gegenstandstags extends FabricTagsProvider.ItemTagsProvider {
		Gegenstandstags(FabricPackOutput out, CompletableFuture<HolderLookup.Provider> reg) { super(out, reg); }
		@Override protected void addTags(HolderLookup.Provider reg) { builder(ModTags.RUBINE).add(ResourceKey.create(Registries.ITEM, Beispiel.id("rubin"))).add(ItemIds.EMERALD); }
	}
}
```

NeoForge: Ereignis `GatherDataEvent.Client` auf dem modBus, `event.createProvider(MeinProvider::new)`, Lauf `runClientData`.

ältere:
- 1.21.1: `FabricDataOutput` statt `FabricPackOutput`, `getOrCreateTagBuilder` statt `builder`; NeoForge: ein einziges `GatherDataEvent` mit `ExistingFileHelper`
- 1.20.1: bei Forge `BlockStateProvider` und `ItemModelProvider`
- 1.12.2: gibt es nicht, Dateien von Hand oder mit einem eigenen kleinen Programm
