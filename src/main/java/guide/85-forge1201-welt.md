# Forge 1.20.1: Wesen, Ereignisse, Befehle, Erze
für: forge
version: 1.20.1 (1.18 bis 1.20.4)
wörter: wesen mob entity monster ereignis event befehl command erz weltgenerierung config einstellung taste key hud beute spawnen gegner boss ki tier kreatur erzader

```java forge/Waechter.java
public class Waechter extends Monster {
	public Waechter(EntityType<? extends Waechter> t, Level l) { super(t, l); }
	static AttributeSupplier.Builder werte() { return Monster.createMonsterAttributes().add(Attributes.MAX_HEALTH, 40).add(Attributes.MOVEMENT_SPEED, 0.27).add(Attributes.ATTACK_DAMAGE, 6); }

	@Override protected void registerGoals() {
		goalSelector.addGoal(0, new FloatGoal(this));
		goalSelector.addGoal(2, new MeleeAttackGoal(this, 1, false));
		goalSelector.addGoal(5, new WaterAvoidingRandomStrollGoal(this, 0.8));
		goalSelector.addGoal(6, new LookAtPlayerGoal(this, Player.class, 8));
		targetSelector.addGoal(1, new HurtByTargetGoal(this));
		targetSelector.addGoal(2, new NearestAttackableTargetGoal<>(this, Player.class, true));
	}
}
```

```java forge/WaechterRenderer.java
public class WaechterRenderer extends HumanoidMobRenderer<Waechter, HumanoidModel<Waechter>> {
	private static final ResourceLocation BILD = new ResourceLocation(Beispiel.MOD_ID, "textures/entity/waechter.png");
	public WaechterRenderer(EntityRendererProvider.Context c) { super(c, new HumanoidModel<>(c.bakeLayer(ModelLayers.ZOMBIE)), 0.5f); }
	@Override public ResourceLocation getTextureLocation(Waechter w) { return BILD; }
}
```

```java forge/Aufbau.java
@Mod.EventBusSubscriber(modid = Beispiel.MOD_ID, bus = Mod.EventBusSubscriber.Bus.MOD)
public class Aufbau {
	@SubscribeEvent public static void werte(EntityAttributeCreationEvent e) { e.put(ModTypen.WAECHTER.get(), Waechter.werte().build()); } // fehlt das, stürzt das Spiel beim Erscheinen ab
	@SubscribeEvent public static void spawn(SpawnPlacementRegisterEvent e) { e.register(ModTypen.WAECHTER.get(), SpawnPlacements.Type.ON_GROUND, Heightmap.Types.MOTION_BLOCKING_NO_LEAVES, Monster::checkMonsterSpawnRules, SpawnPlacementRegisterEvent.Operation.REPLACE); }
}
```

```java forge/Ereignisse.java
@Mod.EventBusSubscriber(modid = Beispiel.MOD_ID)
public class Ereignisse {
	@SubscribeEvent public static void schaden(LivingHurtEvent e) { if (e.getSource().is(DamageTypeTags.IS_FALL) && e.getEntity() instanceof Player) e.setAmount(e.getAmount() / 2); }
	@SubscribeEvent public static void beute(LivingDropsEvent e) { if (e.getEntity() instanceof Zombie z && z.getRandom().nextInt(20) == 0) e.getDrops().add(new ItemEntity(z.level(), z.getX(), z.getY(), z.getZ(), new ItemStack(ModItems.RUBIN.get()))); }
	@SubscribeEvent public static void tick(TickEvent.PlayerTickEvent e) { if (e.phase == TickEvent.Phase.END && !e.player.level().isClientSide && e.player.tickCount % 100 == 0 && e.player.getMainHandItem().is(ModItems.RUBIN.get())) e.player.heal(1); }
	@SubscribeEvent public static void befehle(RegisterCommandsEvent e) {
		e.getDispatcher().register(Commands.literal("heilen").requires(s -> s.hasPermission(2)).then(Commands.argument("wer", EntityArgument.players()).executes(c -> {
			for (ServerPlayer p : EntityArgument.getPlayers(c, "wer")) p.setHealth(p.getMaxHealth());
			c.getSource().sendSuccess(() -> Component.literal("Geheilt"), true);
			return 1;
		})));
	}
}
```

```java forge/Einstellungen.java
public class Einstellungen {
	private static final ForgeConfigSpec.Builder B = new ForgeConfigSpec.Builder();
	public static final ForgeConfigSpec.IntValue ERTRAG = B.comment("Wie viele Rubine ein Erz ergibt").defineInRange("ertrag", 2, 1, 8);
	public static final ForgeConfigSpec.BooleanValue FUNKEN = B.define("funken", true);
	static final ForgeConfigSpec SPEC = B.build(); // config/beispiel-common.toml, gelesen mit ERTRAG.get()
}
```

```java forge/Tasten.java
import org.lwjgl.glfw.GLFW;

@Mod.EventBusSubscriber(modid = Beispiel.MOD_ID, value = Dist.CLIENT)
public class Tasten {
	static final KeyMapping SPRUNG = new KeyMapping("key.beispiel.sprung", GLFW.GLFW_KEY_G, "key.categories.beispiel");

	@Mod.EventBusSubscriber(modid = Beispiel.MOD_ID, bus = Mod.EventBusSubscriber.Bus.MOD, value = Dist.CLIENT)
	static class Anmelden {
		@SubscribeEvent static void tasten(RegisterKeyMappingsEvent e) { e.register(SPRUNG); }
		@SubscribeEvent static void hud(RegisterGuiOverlaysEvent e) { e.registerAboveAll("info", (gui, g, teil, w, h) -> { Minecraft mc = Minecraft.getInstance(); if (mc.player != null && !mc.options.hideGui) g.drawString(mc.font, "Y " + mc.player.getBlockY(), 4, 4, 0xFFFFFF); }); }
	}
	@SubscribeEvent public static void tick(TickEvent.ClientTickEvent e) { if (e.phase == TickEvent.Phase.END) while (SPRUNG.consumeClick()) Netz.KANAL.sendToServer(new Netz.Sprung(1)); }
}
```

Erz in der Welt, drei Dateien:
- `data/beispiel/worldgen/configured_feature/rubinerz.json`: `{"type":"minecraft:ore","config":{"size":6,"discard_chance_on_air_exposure":0,"targets":[{"target":{"predicate_type":"minecraft:tag_match","tag":"minecraft:stone_ore_replaceables"},"state":{"Name":"beispiel:rubinerz"}}]}}`
- `data/beispiel/worldgen/placed_feature/rubinerz.json`: `{"feature":"beispiel:rubinerz","placement":[{"type":"minecraft:count","count":6},{"type":"minecraft:in_square"},{"type":"minecraft:height_range","height":{"type":"minecraft:uniform","min_inclusive":{"above_bottom":0},"max_inclusive":{"absolute":16}}},{"type":"minecraft:biome"}]}`
- `data/beispiel/forge/biome_modifier/rubinerz.json`: `{"type":"forge:add_features","biomes":"#minecraft:is_overworld","features":"beispiel:rubinerz","step":"underground_ores"}`; Wesen erscheinen lassen mit `{"type":"forge:add_spawns","biomes":"#minecraft:is_overworld","spawners":{"type":"beispiel:waechter","weight":20,"minCount":1,"maxCount":3}}`

ältere:
- 1.19.3: `e.getSource().is(DamageTypeTags.IS_FALL)` gibt es ab 1.19.4, davor `e.getSource() == DamageSource.FALL`; `player.level()` ist bis 1.19.4 das Feld `player.level`
- 1.18.2: `RegisterKeyMappingsEvent` gibt es noch nicht, Tasten mit `ClientRegistry.registerKeyBinding` in `FMLClientSetupEvent`; Erze über `BiomeLoadingEvent`; `e.getEntityLiving()` statt `e.getEntity()`
