# Rezepte, auch eigene Rezeptarten
für: fabric neoforge forge paper datapack
wörter: rezept recipe craften werkbank ofen schmelzen kochen schmieden steinsäge rezeptart serializer crafting
Rezepte sind Dateien in `data/<id>/recipe/<name>.json`. Ohne Code, in jeder Version ab 1.12.

Geformt: `{"type":"minecraft:crafting_shaped","category":"equipment","pattern":["X","X","#"],"key":{"X":"<id>:rubin","#":"minecraft:stick"},"result":{"id":"<id>:rubin_schwert"}}`
Formlos: `{"type":"minecraft:crafting_shapeless","category":"misc","ingredients":["<id>:rubin_block"],"result":{"id":"<id>:rubin","count":9}}`
Ofen: `{"type":"minecraft:smelting","category":"misc","ingredient":"<id>:roher_rubin","result":{"id":"<id>:rubin"},"experience":0.7,"cookingtime":200}`, Schmelzofen `blasting` mit 100, Räucherofen `smoking`, Lagerfeuer `campfire_cooking`.
Steinsäge: `{"type":"minecraft:stonecutting","ingredient":"minecraft:stone","result":{"id":"<id>:platte","count":2}}`
Schmiedetisch: `{"type":"minecraft:smithing_transform","template":"minecraft:netherite_upgrade_smithing_template","base":"<id>:rubin_schwert","addition":"minecraft:netherite_ingot","result":{"id":"<id>:netherit_rubin_schwert"}}`

Eine Zutat ist eine ID, ein Tag mit Raute (`"#minecraft:planks"`) oder eine Liste. `category` ist bei der Werkbank `building`, `redstone`, `equipment` oder `misc`, im Ofen `food`, `blocks` oder `misc`. Das Ergebnis kann `components` tragen. Damit es im Rezeptbuch aufgeht, braucht es einen Fortschritt mit `"rewards":{"recipes":["<id>:name"]}`, zum Bauen ist das nicht nötig.

**Eigene Rezeptart** (für eine eigene Maschine): Rezeptklasse, `RecipeType`, `RecipeSerializer`. Die Maschine fragt dann den `RecipeManager`.

```java beide/PressRezept.java
/** Eine Zutat rein, ein Ergebnis raus, mit Dauer. Datei: {"type":"beispiel:pressen","ingredient":"minecraft:coal","result":{"id":"minecraft:diamond"},"time":100} */
public record PressRezept(Ingredient zutat, ItemStackTemplate ergebnis, int dauer) implements Recipe<SingleRecipeInput> {
	public static final MapCodec<PressRezept> CODEC = RecordCodecBuilder.mapCodec(i -> i.group(
			Ingredient.CODEC.fieldOf("ingredient").forGetter(PressRezept::zutat),
			ItemStackTemplate.CODEC.fieldOf("result").forGetter(PressRezept::ergebnis),
			Codec.INT.optionalFieldOf("time", 100).forGetter(PressRezept::dauer)
	).apply(i, PressRezept::new));
	public static final StreamCodec<RegistryFriendlyByteBuf, PressRezept> STREAM_CODEC = StreamCodec.composite(
			Ingredient.CONTENTS_STREAM_CODEC, PressRezept::zutat,
			ItemStackTemplate.STREAM_CODEC, PressRezept::ergebnis,
			ByteBufCodecs.VAR_INT, PressRezept::dauer,
			PressRezept::new);

	@Override public boolean matches(SingleRecipeInput input, Level level) { return zutat.test(input.item()); }
	@Override public ItemStack assemble(SingleRecipeInput input) { return ergebnis.create(); }
	@Override public boolean showNotification() { return false; }
	@Override public String group() { return ""; }
	@Override public boolean isSpecial() { return true; } // nicht ins Rezeptbuch
	@Override public RecipeSerializer<PressRezept> getSerializer() { return ModRezepte.PRESSEN_SERIALIZER; }
	@Override public RecipeType<PressRezept> getType() { return ModRezepte.PRESSEN; }
	@Override public PlacementInfo placementInfo() { return PlacementInfo.create(zutat); }
	@Override public RecipeBookCategory recipeBookCategory() { return RecipeBookCategories.CRAFTING_MISC; }
}
```

```java fabric/ModRezepte.java
public class ModRezepte {
	public static final RecipeType<PressRezept> PRESSEN = Registry.register(BuiltInRegistries.RECIPE_TYPE, Beispiel.id("pressen"), new RecipeType<PressRezept>() {});
	public static final RecipeSerializer<PressRezept> PRESSEN_SERIALIZER = Registry.register(BuiltInRegistries.RECIPE_SERIALIZER, Beispiel.id("pressen"), new RecipeSerializer<>(PressRezept.CODEC, PressRezept.STREAM_CODEC));

	/** Aus onInitialize(). Der Client kennt Rezepte sonst nicht: nur nötig, wenn er sie anzeigen soll. */
	public static void init() { RecipeSynchronization.synchronizeRecipeSerializer(PRESSEN_SERIALIZER); }

	/** In der Maschine, nur auf dem Server. */
	public static Optional<PressRezept> suche(ServerLevel level, ItemStack eingabe) {
		return level.recipeAccess().getRecipeFor(PRESSEN, new SingleRecipeInput(eingabe), level).map(RecipeHolder::value);
	}
}
```

```java neoforge/ModRezepte.java
public class ModRezepte {
	private static final DeferredRegister<RecipeType<?>> ARTEN = DeferredRegister.create(Registries.RECIPE_TYPE, Beispiel.MOD_ID);
	private static final DeferredRegister<RecipeSerializer<?>> SERIALIZER = DeferredRegister.create(Registries.RECIPE_SERIALIZER, Beispiel.MOD_ID);
	public static final DeferredHolder<RecipeType<?>, RecipeType<PressRezept>> PRESSEN = ARTEN.register("pressen", () -> new RecipeType<PressRezept>() {});
	public static final DeferredHolder<RecipeSerializer<?>, RecipeSerializer<PressRezept>> PRESSEN_SERIALIZER = SERIALIZER.register("pressen", () -> new RecipeSerializer<>(PressRezept.CODEC, PressRezept.STREAM_CODEC));

	public static void init(IEventBus modBus) { ARTEN.register(modBus); SERIALIZER.register(modBus); }

	/** In der Maschine, nur auf dem Server. */
	public static Optional<PressRezept> suche(ServerLevel level, ItemStack eingabe) {
		return level.recipeAccess().getRecipeFor(PRESSEN.get(), new SingleRecipeInput(eingabe), level).map(RecipeHolder::value);
	}
}
```

ältere:
- 26.3: `Recipe.DIRECT_CODEC` und die Tränke als Rezepte (`RecipeType.BREWING`) kamen mit 26.4
- 1.21.1: Ordner schon `recipe`, aber Zutaten als Objekt: `{"item":"minecraft:stick"}` oder `{"tag":"minecraft:planks"}`; `RecipeSerializer` ist eine Schnittstelle mit `codec` und `streamCodec`; `Level.getRecipeManager` statt `recipeAccess`; `Recipe.assemble` bekommt die Register dazu, außerdem `getResultItem` und `canCraftInDimensions`
- 1.20.4: Ordner heißt `recipes`, Ergebnis `{"item":"…","count":2}` statt `id`
- 1.20.1: `Recipe` arbeitet mit `Container` statt `RecipeInput` und kennt seine ID (`Recipe.getId`); `RecipeSerializer` hat `fromJson`, `fromNetwork`, `toNetwork`; Schmieden mit `smithing_transform` ab 1.19.4
- 1.16.5: Schmiedetisch ohne Vorlage (`smithing`)
- 1.12.2: Dateien in `assets/<id>/recipes/`, Ofen nur im Code mit `GameRegistry.addSmelting`; `{"item":"minecraft:dye","data":4}` für Metadaten
- 1.11.2: keine Dateien, alles im Code: `GameRegistry.addRecipe`, `GameRegistry.addShapelessRecipe`
