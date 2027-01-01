# Auf Ereignisse reagieren (Fabric)
für: fabric
wörter: event ereignis callback listener reagieren abbauen angreifen tod join tick beute loot verändern chat
Ereignisse sind der saubere Weg, in den Ablauf des Spiels einzugreifen. Erst wenn es keins gibt, ein Mixin nehmen. Rückgabe `InteractionResult.PASS` heißt: weiter wie normal, `SUCCESS` und `FAIL` brechen ab.

```java fabric/Ereignisse.java
public class Ereignisse {
	public static void init() {
		// Rechtsklick auf Block, läuft auf beiden Seiten
		UseBlockCallback.EVENT.register((player, level, hand, hit) -> {
			if (!level.isClientSide() && player.getItemInHand(hand).is(Items.STICK) && level.getBlockState(hit.getBlockPos()).is(Blocks.DIRT)) {
				level.setBlockAndUpdate(hit.getBlockPos(), Blocks.GRASS_BLOCK.defaultBlockState());
				return InteractionResult.SUCCESS;
			}
			return InteractionResult.PASS;
		});
		PlayerBlockBreakEvents.BEFORE.register((level, player, pos, state, blockEntity) -> !state.is(Blocks.SPAWNER)); // false verbietet das Abbauen
		PlayerBlockBreakEvents.AFTER.register((level, player, pos, state, blockEntity) -> { if (state.is(BlockTags.LOGS)) player.giveExperiencePoints(1); });
		ServerLivingEntityEvents.ALLOW_DAMAGE.register((wesen, quelle, menge) -> !(wesen instanceof Player && quelle.is(DamageTypes.FALL) && wesen.getItemBySlot(EquipmentSlot.FEET).is(Items.GOLDEN_BOOTS)));
		ServerLivingEntityEvents.AFTER_DEATH.register((wesen, quelle) -> { if (wesen instanceof Zombie && quelle.getEntity() instanceof ServerPlayer p) p.sendSystemMessage(Component.literal("Zombie besiegt")); });
		ServerPlayerEvents.JOIN.register(player -> player.sendSystemMessage(Component.literal("Willkommen, ").append(player.getDisplayName()).withStyle(ChatFormatting.GREEN)));
		ServerTickEvents.END_SERVER_TICK.register(server -> { if (server.getTickCount() % 1200 == 0) Beispiel.LOGGER.info("Eine Minute vergangen"); });
		// vorhandene Beute ergänzen: Diamant mit 5 % aus Eichenlaub
		LootTableEvents.MODIFY.register((key, tabelle, quelle, registries) -> {
			if (quelle.isBuiltin() && Blocks.OAK_LEAVES.getLootTable().equals(Optional.of(key))) tabelle.withPool(LootPool.lootPool().add(LootItem.lootTableItem(Items.DIAMOND)).when(LootItemRandomChanceCondition.randomChance(0.05F)));
		});
	}
}
```

Weitere: `AttackEntityCallback`, `AttackBlockCallback`, `UseEntityCallback`, `UseItemCallback`, `ServerLifecycleEvents`, `ServerEntityEvents`, `ServerPlayConnectionEvents`, `ServerMessageEvents`, `EntitySleepEvents`, `ServerMobEffectEvents`; auf dem Client `ClientTickEvents`, `ItemTooltipCallback`, `ScreenEvents`, `LevelRenderEvents`. Welche es in deiner Version gibt, zeigt `java_api` mit dem Namen.
Eigenes Ereignis: `EventFactory.createArrayBacked(MeinCallback.class, listeners -> (...) -> {...})`.

ältere:
- 1.21.11: `ServerTickEvents.END_WORLD_TICK` statt `END_LEVEL_TICK`
- 1.20.1: dieselben Ereignisse, Beute mit `LootTableEvents.MODIFY` aus `loot.v2`
