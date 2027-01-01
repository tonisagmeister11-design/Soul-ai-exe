# Eigene Wesen (Mobs, Gegner) und ihre KI
für: fabric neoforge
wörter: wesen mob monster tier entity kreatur boss ki ai goal ziel angreifen folgen zähmen attribut leben spawnen spawn ei natürlich gegner monster feind tier reittier haustier hund katze pferd kuh auto fahrzeug einsteigen begleiter kämpft kämpfen npc dorfbewohner
Ein Wesen braucht: Klasse, `EntityType` im Register, Attribute (ohne sie stürzt das Spiel beim Spawnen ab), auf dem Client einen Renderer und eine Textur, dazu Beute, Name `entity.<id>.<name>` und meist ein Spawn-Ei.

Die passende Basisklasse wählen: `Monster` (feindlich), `Animal` (Zucht), `TamableAnimal` (zähmbar), `PathfinderMob` (sonstige), fliegende mit `FlyingMoveControl`. Oder eine fertige Klasse wie `Zombie` erweitern.

```java beide/Waechter.java
public class Waechter extends Monster {
	/** Wird automatisch zu allen Clients geschickt, nur für Dinge, die man sieht. */
	private static final EntityDataAccessor<Boolean> WUETEND = SynchedEntityData.defineId(Waechter.class, EntityDataSerializers.BOOLEAN);
	private int ruhe;

	public Waechter(EntityType<? extends Waechter> type, Level level) { super(type, level); xpReward = 10; }

	public static AttributeSupplier.Builder attribute() {
		return Monster.createMonsterAttributes().add(Attributes.MAX_HEALTH, 40).add(Attributes.MOVEMENT_SPEED, 0.28).add(Attributes.ATTACK_DAMAGE, 6).add(Attributes.FOLLOW_RANGE, 32).add(Attributes.ARMOR, 4).add(Attributes.KNOCKBACK_RESISTANCE, 0.5);
	}

	@Override
	protected void registerGoals() { // kleinere Zahl = wichtiger
		goalSelector.addGoal(0, new FloatGoal(this));
		goalSelector.addGoal(2, new MeleeAttackGoal(this, 1.1, false));
		goalSelector.addGoal(5, new WaterAvoidingRandomStrollGoal(this, 0.8));
		goalSelector.addGoal(6, new LookAtPlayerGoal(this, Player.class, 8));
		goalSelector.addGoal(7, new RandomLookAroundGoal(this));
		targetSelector.addGoal(1, new HurtByTargetGoal(this).setAlertOthers());
		targetSelector.addGoal(2, new NearestAttackableTargetGoal<>(this, Player.class, true));
	}

	@Override protected void defineSynchedData(SynchedEntityData.Builder builder) { super.defineSynchedData(builder); builder.define(WUETEND, false); }
	public boolean wuetend() { return entityData.get(WUETEND); }

	@Override
	public void aiStep() { // jeden Tick
		super.aiStep();
		if (level().isClientSide()) { if (wuetend()) level().addParticle(ParticleTypes.ANGRY_VILLAGER, getRandomX(0.5), getEyeY(), getRandomZ(0.5), 0, 0, 0); return; }
		if (getTarget() != null) ruhe = 100; else if (ruhe > 0) ruhe--;
		entityData.set(WUETEND, ruhe > 0);
	}

	@Override
	public boolean doHurtTarget(ServerLevel level, Entity target) { // nach einem Treffer
		boolean getroffen = super.doHurtTarget(level, target);
		if (getroffen && target instanceof LivingEntity living) living.addEffect(new MobEffectInstance(MobEffects.SLOWNESS, 60), this);
		return getroffen;
	}

	@Override public boolean hurtServer(ServerLevel level, DamageSource source, float amount) { return !source.is(DamageTypeTags.IS_FIRE) && super.hurtServer(level, source, amount); }
	@Override protected SoundEvent getAmbientSound() { return SoundEvents.IRON_GOLEM_REPAIR; }
	@Override protected void addAdditionalSaveData(ValueOutput out) { super.addAdditionalSaveData(out); out.putInt("ruhe", ruhe); }
	@Override protected void readAdditionalSaveData(ValueInput in) { super.readAdditionalSaveData(in); ruhe = in.getIntOr("ruhe", 0); }
}
```

```java fabric/ModEntities.java
public class ModEntities {
	public static final EntityType<Waechter> WAECHTER = register("waechter", EntityType.Builder.of(Waechter::new, MobCategory.MONSTER).sized(0.8F, 2.2F).eyeHeight(2.0F).clientTrackingRange(8));
	public static final EntityType<EisKugel> EISKUGEL = register("eiskugel", EntityType.Builder.<EisKugel>of(EisKugel::new, MobCategory.MISC).sized(0.25F, 0.25F).clientTrackingRange(4).updateInterval(10));
	public static final Item WAECHTER_EI = ModItems.register("waechter_spawn_egg", SpawnEggItem::new, new Item.Properties().spawns(WAECHTER));
	public static final Item EISKUGEL_ITEM = ModItems.register("eiskugel", EisKugelItem::new, new Item.Properties().stacksTo(16));

	private static <T extends Entity> EntityType<T> register(String name, EntityType.Builder<T> builder) {
		ResourceKey<EntityType<?>> key = ResourceKey.create(Registries.ENTITY_TYPE, Beispiel.id(name));
		return Registry.register(BuiltInRegistries.ENTITY_TYPE, key, builder.build(key));
	}

	public static void init() {
		FabricDefaultAttributeRegistry.register(WAECHTER, Waechter.attribute());
		// natürliches Erscheinen: Ort und Bedingung, dann Biome, Gewicht und Gruppengröße
		SpawnPlacements.register(WAECHTER, SpawnPlacementTypes.ON_GROUND, Heightmap.Types.MOTION_BLOCKING_NO_LEAVES, Monster::checkMonsterSpawnRules);
		BiomeModifications.addSpawn(BiomeSelectors.foundInOverworld(), MobCategory.MONSTER, WAECHTER, 30, 1, 2); // Zombie hat Gewicht 95
	}
}
```

```java neoforge/ModEntities.java
public class ModEntities {
	private static final DeferredRegister.Entities TYPEN = DeferredRegister.createEntities(Beispiel.MOD_ID);
	public static final DeferredHolder<EntityType<?>, EntityType<Waechter>> WAECHTER = TYPEN.registerEntityType("waechter", Waechter::new, MobCategory.MONSTER, b -> b.sized(0.8F, 2.2F).eyeHeight(2.0F).clientTrackingRange(8));
	public static final DeferredHolder<EntityType<?>, EntityType<EisKugel>> EISKUGEL = TYPEN.registerEntityType("eiskugel", EisKugel::new, MobCategory.MISC, b -> b.sized(0.25F, 0.25F).clientTrackingRange(4).updateInterval(10));
	public static final DeferredItem<SpawnEggItem> WAECHTER_EI = ModItems.ITEMS.registerItem("waechter_spawn_egg", p -> new SpawnEggItem(p.spawns(WAECHTER.get())));
	public static final DeferredItem<EisKugelItem> EISKUGEL_ITEM = ModItems.ITEMS.registerItem("eiskugel", EisKugelItem::new, p -> p.stacksTo(16));

	public static void init(IEventBus modBus) {
		TYPEN.register(modBus);
		modBus.addListener((EntityAttributeCreationEvent e) -> e.put(WAECHTER.get(), Waechter.attribute().build()));
		modBus.addListener((RegisterSpawnPlacementsEvent e) -> e.register(WAECHTER.get(), SpawnPlacementTypes.ON_GROUND, Heightmap.Types.MOTION_BLOCKING_NO_LEAVES, Monster::checkMonsterSpawnRules, RegisterSpawnPlacementsEvent.Operation.REPLACE));
		// In welchen Biomen: data/<id>/neoforge/biome_modifier/waechter.json mit "type":"neoforge:add_spawns"
	}
}
```

Ein eigenes Ziel erbt von `Goal`: `canUse()` (soll es starten), `canContinueToUse()`, `start()`, `tick()`, `stop()` und im Konstruktor `setFlags(EnumSet.of(Goal.Flag.MOVE, Goal.Flag.LOOK))`. Zwei Ziele mit demselben Flag laufen nie gleichzeitig. Gelaufen wird mit `mob.getNavigation().moveTo(x, y, z, tempo)`.
Boss: `ServerBossEvent` als Feld, in `startSeenByPlayer` `addPlayer`, in `stopSeenByPlayer` `removePlayer`, in `customServerAiStep` `setProgress(getHealth() / getMaxHealth())`.
Testen ohne Spieler: `/summon <id>:waechter 0 -60 0` und `/data get entity @e[type=<id>:waechter,limit=1]`.

ältere:
- 1.21.1: `Mob.doHurtTarget(Entity)`, `LivingEntity.hurt(DamageSource, float)` statt `hurtServer`; speichern mit `CompoundTag`; Effekt heißt `MobEffects.MOVEMENT_SLOWDOWN`
- 1.20.1: `Entity.defineSynchedData` ohne Builder mit `SynchedEntityData.define`; `EntityType.Builder.build(String)`
- 1.16.5: `Monster.createMonsterAttributes` gibt es schon, Klassen in anderen Paketen; die KI ist dieselbe
- 1.12.2: `EntityMob`, `EntityAIBase`, `EntityLiving.tasks`, `EntityLiving.initEntityAI`, `EntityLivingBase.applyEntityAttributes`, anmelden mit `EntityRegistry.registerModEntity`
