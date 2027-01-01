# Essen, Trinken und Benutzen
für: fabric neoforge
wörter: essen food nahrung trank trinken apfel sättigung hunger consumable brennstoff kompost
Essen besteht seit 1.21.2 aus zwei Komponenten: `FoodProperties` (Hunger, Sättigung) und `Consumable` (Dauer, Geräusch, Animation, Wirkungen). Ein Hungerpunkt ist eine halbe Keule. Sättigung = Hunger × Faktor × 2.

```java fabric/ModFood.java
public class ModFood {
	static final FoodProperties WERTE = new FoodProperties.Builder().nutrition(6).saturationModifier(0.8F).alwaysEdible().build();
	static final Consumable WIRKUNG = Consumables.defaultFood().consumeSeconds(1.2F).onConsume(new ApplyStatusEffectsConsumeEffect(new MobEffectInstance(MobEffects.REGENERATION, 200, 1), 1.0F)).build(); // 1.0F = 100 %
	public static final Item BEERE = ModItems.register("zauberbeere", Item::new, new Item.Properties().food(WERTE, WIRKUNG));
	public static final Item KOHLE = ModItems.register("glutkohle", Item::new, new Item.Properties().cookingFuel(ContextIntProviders.COOKING_TIME_COAL).compostable(ContextIntProviders.COMPOSTABLE_ALWAYS_ADD_ONE));

	public static void init() {}
}
```

```java neoforge/ModFood.java
public class ModFood {
	static final FoodProperties WERTE = new FoodProperties.Builder().nutrition(6).saturationModifier(0.8F).alwaysEdible().build();
	static final Consumable WIRKUNG = Consumables.defaultFood().consumeSeconds(1.2F).onConsume(new ApplyStatusEffectsConsumeEffect(new MobEffectInstance(MobEffects.REGENERATION, 200, 1), 1.0F)).build(); // 1.0F = 100 %
	public static final DeferredItem<Item> BEERE = ModItems.ITEMS.registerSimpleItem("zauberbeere", p -> p.food(WERTE, WIRKUNG));
	public static final DeferredItem<Item> KOHLE = ModItems.ITEMS.registerSimpleItem("glutkohle", p -> p.cookingFuel(ContextIntProviders.COOKING_TIME_COAL).compostable(ContextIntProviders.COMPOSTABLE_ALWAYS_ADD_ONE));

	public static void init() {}
}
```

Etwas aufladen wie einen Bogen: in `use` `player.startUsingItem(hand)` und `InteractionResult.CONSUME`, dazu `getUseDuration`, `getUseAnimation` und `releaseUsing` überschreiben.

ältere:
- 1.21.1: `FoodProperties.Builder.effect`, Wirkungen stecken in den Nahrungswerten; Brennstoff über `FuelRegistry` der Fabric API
- 1.20.1: `FoodProperties.Builder.saturationMod`, `FoodProperties.Builder.alwaysEat`, `FoodProperties.Builder.meat`
- 1.12.2: `ItemFood(int, float, boolean)` mit `ItemFood.setPotionEffect`, `ItemFood.onFoodEaten`
