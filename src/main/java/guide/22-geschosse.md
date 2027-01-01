# Geschosse und Wurfgegenstände
für: fabric neoforge
wörter: geschoss projektil projectile werfen schneeball pfeil rakete kugel schießen waffe pistole gewehr gun feuerball wurf feuerbälle schießt granate bogen
`ThrowableItemProjectile` ist der einfachste Weg: Flugbahn, Treffer und Aussehen kommen vom Spiel. Für Pfeile `AbstractArrow`, für gerade fliegende Kugeln `AbstractHurtingProjectile`.

```java beide/EisKugel.java
public class EisKugel extends ThrowableItemProjectile {
	public EisKugel(EntityType<? extends EisKugel> type, Level level) { super(type, level); }
	public EisKugel(Level level, LivingEntity werfer, ItemStack stack) { super(ModEntities.EISKUGEL, werfer, level, stack); }

	@Override protected Item getDefaultItem() { return ModEntities.EISKUGEL_ITEM; }
	@Override protected double getDefaultGravity() { return 0.02; } // Schneeball 0.03, 0 fliegt gerade

	@Override
	protected void onHitEntity(EntityHitResult hit) {
		super.onHitEntity(hit);
		if (level() instanceof ServerLevel server) {
			hit.getEntity().hurtServer(server, damageSources().thrown(this, getOwner()), 4);
			hit.getEntity().setTicksFrozen(200);
		}
	}

	@Override
	protected void onHit(HitResult hit) { // jeder Treffer, auch an Blöcken
		super.onHit(hit);
		if (level() instanceof ServerLevel server) {
			server.sendParticles(ParticleTypes.SNOWFLAKE, getX(), getY(), getZ(), 12, 0.2, 0.2, 0.2, 0.05);
			discard();
		}
	}
}
```

```java beide/EisKugelItem.java
public class EisKugelItem extends Item {
	public EisKugelItem(Properties props) { super(props); }

	@Override
	public InteractionResult use(Level level, Player player, InteractionHand hand) {
		ItemStack stack = player.getItemInHand(hand);
		level.playSound(null, player.getX(), player.getY(), player.getZ(), SoundEvents.SNOWBALL_THROW, SoundSource.PLAYERS, 0.5F, 0.8F);
		if (level instanceof ServerLevel server) Projectile.spawnProjectileFromRotation(EisKugel::new, server, stack, player, 0, 1.5F, 1); // Neigung, Tempo, Streuung
		player.awardStat(Stats.ITEM_USED.get(this));
		stack.consume(1, player); // zieht im Kreativmodus nichts ab
		return InteractionResult.SUCCESS;
	}
}
```

Der Typ braucht einen Renderer (`ThrownItemRenderer::new`) und steht im Kapitel „Eigene Wesen“ bei den `EntityType`. Sofort treffende Waffen ohne Geschoss: `player.pick(reichweite, 0, false)` für Blöcke und `ProjectileUtil.getEntityHitResult` für Wesen, auf dem Server ausgeführt.

ältere:
- 1.21.1: Paket `net.minecraft.world.entity.projectile`, `Projectile.shootFromRotation` und dann `Level.addFreshEntity`
- 1.20.1: `ThrowableItemProjectile.setItem`, Schwerkraft über `ThrowableProjectile.getGravity`
- 1.12.2: `EntityThrowable.onImpact`, `EntityThrowable.shoot`, Renderer `RenderSnowball`
