# Effekte, Tränke, Verzauberungen und Schaden
für: fabric neoforge
wörter: effekt effect trank potion brauen verzauberung enchantment zauber fluch schaden damage damagetype attribut attribute modifier gift stärke heilung unsterblich rüstungsschutz
Ein Effekt ist eine Klasse im Register, Dauer und Stufe stehen in der `MobEffectInstance`. Überall wird ein `Holder<MobEffect>` erwartet, deshalb mit `registerForHolder` anmelden.

```java beide/FrostEffekt.java
import net.minecraft.world.entity.ai.attributes.AttributeModifier;

public class FrostEffekt extends MobEffect {
	public FrostEffekt() {
		super(MobEffectCategory.HARMFUL, 0x9FD8FF); // Farbe der Teilchen
		addAttributeModifier(Attributes.MOVEMENT_SPEED, Beispiel.id("frost"), -0.15, AttributeModifier.Operation.ADD_MULTIPLIED_TOTAL); // je Stufe 15 % langsamer
	}

	@Override public boolean shouldApplyEffectTickThisTick(int dauer, int stufe) { return dauer % 40 == 0; } // alle 2 Sekunden

	@Override
	public boolean applyEffectTick(ServerLevel level, LivingEntity wesen, int stufe) {
		wesen.hurtServer(level, level.damageSources().freeze(), 1 + stufe);
		return true; // false beendet den Effekt
	}
}
```

```java fabric/ModEffects.java
import net.minecraft.world.item.alchemy.Potion;

public class ModEffects {
	public static final Holder<MobEffect> FROST = Registry.registerForHolder(BuiltInRegistries.MOB_EFFECT, Beispiel.id("frost"), new FrostEffekt());
	public static final Holder<Potion> FROST_TRANK = Registry.registerForHolder(BuiltInRegistries.POTION, Beispiel.id("frost"), new Potion("frost", new MobEffectInstance(FROST, 900)));

	// Verzauberungen und Schadensarten sind reine Daten (JSON), im Code steht nur ihr Schlüssel
	public static final ResourceKey<Enchantment> BLITZ = ResourceKey.create(Registries.ENCHANTMENT, Beispiel.id("blitz"));
	public static final ResourceKey<DamageType> MAHLWERK = ResourceKey.create(Registries.DAMAGE_TYPE, Beispiel.id("mahlwerk"));

	/** Wie stark ein Gegenstand verzaubert ist. */
	public static int stufe(Level level, ItemStack stack, ResourceKey<Enchantment> key) { return EnchantmentHelper.getItemEnchantmentLevel(level.registryAccess().lookupOrThrow(Registries.ENCHANTMENT).getOrThrow(key), stack); }

	public static void mahlen(ServerLevel level, Entity opfer) { opfer.hurtServer(level, level.damageSources().source(MAHLWERK), 3); }

	public static void init() {}
}
```

```java neoforge/ModEffects.java
import net.minecraft.world.item.alchemy.Potion;

public class ModEffects {
	private static final DeferredRegister<MobEffect> EFFEKTE = DeferredRegister.create(Registries.MOB_EFFECT, Beispiel.MOD_ID);
	private static final DeferredRegister<Potion> TRAENKE = DeferredRegister.create(Registries.POTION, Beispiel.MOD_ID);
	public static final DeferredHolder<MobEffect, FrostEffekt> FROST = EFFEKTE.register("frost", FrostEffekt::new); // ein DeferredHolder ist selbst ein Holder<MobEffect>
	public static final DeferredHolder<Potion, Potion> FROST_TRANK = TRAENKE.register("frost", () -> new Potion("frost", new MobEffectInstance(FROST, 900)));

	// Verzauberungen und Schadensarten sind reine Daten (JSON), im Code steht nur ihr Schlüssel
	public static final ResourceKey<Enchantment> BLITZ = ResourceKey.create(Registries.ENCHANTMENT, Beispiel.id("blitz"));
	public static final ResourceKey<DamageType> MAHLWERK = ResourceKey.create(Registries.DAMAGE_TYPE, Beispiel.id("mahlwerk"));

	public static int stufe(Level level, ItemStack stack, ResourceKey<Enchantment> key) { return EnchantmentHelper.getItemEnchantmentLevel(level.registryAccess().lookupOrThrow(Registries.ENCHANTMENT).getOrThrow(key), stack); }

	public static void mahlen(ServerLevel level, Entity opfer) { opfer.hurtServer(level, level.damageSources().source(MAHLWERK), 3); }

	public static void init(IEventBus modBus) { EFFEKTE.register(modBus); TRAENKE.register(modBus); }
}
```

Bild des Effekts: `assets/<id>/textures/mob_effect/frost.png` (18x18), Name `effect.<id>.frost`, Tränke `item.minecraft.potion.effect.frost`.
Schadensart `data/<id>/damage_type/mahlwerk.json`: `{"message_id":"mahlwerk","exhaustion":0.1,"scaling":"when_caused_by_living_non_player"}`, Todesmeldung `death.attack.mahlwerk`: `%1$s wurde gemahlen`.

Verzauberung `data/<id>/enchantment/blitz.json`, hier Gift beim Treffer:
```json
{"description":{"translate":"enchantment.beispiel.gift"},"supported_items":"#minecraft:enchantable/melee_weapon","weight":5,"max_level":3,"min_cost":{"base":10,"per_level_above_first":8},"max_cost":{"base":40,"per_level_above_first":8},"anvil_cost":2,"slots":["mainhand"],
"effects":{"minecraft:post_attack":[{"enchanted":"attacker","affected":"victim","effect":{"type":"minecraft:apply_mob_effect","to_apply":"minecraft:poison","min_duration":2,"max_duration":{"type":"minecraft:linear","base":3,"per_level_above_first":2},"min_amplifier":0,"max_amplifier":1}}]}}
```
Damit sie im Zaubertisch vorkommt, in den Tag `data/minecraft/tags/enchantment/in_enchanting_table.json`. Weitere Wirkungen: `minecraft:damage`, `minecraft:attributes`, `minecraft:block_experience`, `minecraft:tick`, `minecraft:location_changed`; Typen: `ignite`, `summon_entity`, `explode`, `spawn_particles`, `run_function`, `replace_block`, `all_of`.
Attribute eines Gegenstands: `Item.Properties().attributes(ItemAttributeModifiers.builder().add(Attributes.ARMOR, new AttributeModifier(id, 2, AttributeModifier.Operation.ADD_VALUE), EquipmentSlotGroup.MAINHAND).build())`.

ältere:
- 1.21.1: `MobEffect.applyEffectTick(LivingEntity, int)` ohne Level; Verzauberungen sind seit 1.21 JSON
- 1.20.6: `MobEffect.addAttributeModifier` mit Text-UUID, Verzauberungen sind Klassen: `Enchantment` mit `Enchantment.getMaxLevel`, `Enchantment.doPostAttack`
- 1.20.1: `new MobEffectInstance(MobEffect, int)` ohne Holder, `MobEffect.isDurationEffectTick`, Schadensarten sind seit 1.19.4 JSON
- 1.12.2: `Potion` ist der Effekt, `PotionType` der Trank, `PotionEffect` die Instanz, `Enchantment.Rarity`, `DamageSource.setDamageBypassesArmor`
