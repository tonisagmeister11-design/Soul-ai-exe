# Spieler, Gegner und Welt beeinflussen: Feuer, Blitz, Heilen, Teleportieren, Fliegen
für: fabric neoforge
wörter: brand feuer anzünden brennen blitz lightning einschlagen heilen heal sättigen teleportieren teleport beamen fliegen flug fly reiten einfrieren frost kälte leuchten glühen umriss titel nachricht beschwören erscheinen spawnen blockieren abbauen blick anvisieren zielen fähigkeit magie stab kraft feuerball fire burn strike summon teleportiert unsichtbar
Alles hier läuft auf dem Server (`level instanceof ServerLevel`). Aufrufen kann man es aus `Item.use`, `Item.useOn`, `Item.hurtEnemy`, einem Ereignis, einem Befehl oder einem Paket vom Tastendruck. Eine Abklingzeit verhindert Dauerfeuer: `player.getCooldowns().addCooldown(stack, 20)`.

```java beide/Tricks.java
public final class Tricks {
	/** Was der Spieler ansieht, auch Wesen. null: nichts in Reichweite. */
	public static LivingEntity ziel(Player spieler, double weite) {
		Vec3 von = spieler.getEyePosition(), bis = von.add(spieler.getLookAngle().scale(weite));
		BlockHitResult wand = spieler.level().clip(new ClipContext(von, bis, ClipContext.Block.COLLIDER, ClipContext.Fluid.NONE, spieler)); if (wand.getType() != HitResult.Type.MISS) bis = wand.getLocation();
		EntityHitResult t = ProjectileUtil.getEntityHitResult(spieler, von, bis, spieler.getBoundingBox().expandTowards(bis.subtract(von)).inflate(1), e -> e instanceof LivingEntity && e.isPickable(), weite * weite);
		return t == null ? null : (LivingEntity) t.getEntity();
	}
	public static void anzuenden(Entity wen, float sekunden) { wen.igniteForSeconds(sekunden); }
	public static void einfrieren(LivingEntity wen) { wen.setTicksFrozen(300); wen.addEffect(new MobEffectInstance(MobEffects.SLOWNESS, 100, 3)); }
	public static void heilen(Player wen) { wen.heal(wen.getMaxHealth()); wen.getFoodData().eat(20, 1); wen.clearFire(); }
	public static void blitz(ServerLevel welt, Vec3 wo, boolean nurSchau) {
		LightningBolt b = EntityTypes.LIGHTNING_BOLT.create(welt, EntitySpawnReason.TRIGGERED); if (b == null) return;
		b.snapTo(wo); b.setVisualOnly(nurSchau); welt.addFreshEntity(b);
	}
	/** Springt dorthin, wohin der Spieler schaut, und bleibt vor der Wand stehen. */
	public static boolean blinzeln(ServerPlayer wer, double weite) {
		HitResult t = wer.pick(weite, 1, false); Vec3 wo = t.getLocation().subtract(wer.getLookAngle().scale(0.6)); ServerLevel welt = wer.level();
		for (int i = 0; i < 3; i++, wo = wo.add(0, 1, 0)) if (welt.noCollision(wer, wer.getDimensions(wer.getPose()).makeBoundingBox(wo))) { wer.teleportTo(wo.x, wo.y, wo.z); wer.resetFallDistance(); return true; }
		return false;
	}
	/** Fliegen wie im Kreativmodus. Wieder ausschalten nicht vergessen. */
	public static void fliegen(ServerPlayer wer, boolean an) { Abilities a = wer.getAbilities(); a.mayfly = an || wer.isCreative() || wer.isSpectator(); if (!a.mayfly) a.flying = false; wer.onUpdateAbilities(); }
	public static void feuerball(ServerLevel welt, LivingEntity wer, int staerke) { LargeFireball f = new LargeFireball(welt, wer, wer.getLookAngle(), staerke); f.setPos(wer.getEyePosition().add(wer.getLookAngle())); welt.addFreshEntity(f); }
	/** Schaden und Rückstoß im Umkreis, mit einem Ring aus Partikeln. */
	public static void druckwelle(ServerLevel welt, LivingEntity wer, double umkreis, float schaden) {
		for (LivingEntity e : welt.getEntitiesOfClass(LivingEntity.class, wer.getBoundingBox().inflate(umkreis), e -> e != wer && e.distanceTo(wer) <= umkreis)) {
			e.hurtServer(welt, welt.damageSources().indirectMagic(wer, wer), schaden); Vec3 weg = e.position().subtract(wer.position()).normalize(); e.setDeltaMovement(weg.x * 1.2, 0.5, weg.z * 1.2); e.syncVelocity = true;
		}
		for (int i = 0; i < 48; i++) { double w = Math.PI * 2 * i / 48; welt.sendParticles(ParticleTypes.END_ROD, wer.getX() + Math.cos(w) * umkreis, wer.getY() + 0.2, wer.getZ() + Math.sin(w) * umkreis, 1, 0, 0, 0, 0); }
	}
	public static void helfer(ServerLevel welt, BlockPos wo, Player fuer) { Wolf w = EntityTypes.WOLF.spawn(welt, wo, EntitySpawnReason.MOB_SUMMONED); if (w != null) { w.tame(fuer); w.setCustomName(Component.literal("Helfer")); } }
	public static void reiten(Player wer, Entity worauf) { wer.startRiding(worauf); } // absteigen: wer.stopRiding()
	public static void umriss(Entity wen, boolean an) { wen.setGlowingTag(an); }
	public static void titel(ServerPlayer wer, Component gross, Component klein) { wer.connection.send(new ClientboundSetTitlesAnimationPacket(10, 60, 20)); wer.connection.send(new ClientboundSetSubtitleTextPacket(klein)); wer.connection.send(new ClientboundSetTitleTextPacket(gross)); }
	public static void hinweis(ServerPlayer wer, String text) { wer.sendSystemMessage(Component.literal(text).withStyle(ChatFormatting.GOLD), true); } // true: über der Leiste statt im Chat
	/** Löcher graben, als hätte der Spieler es getan: mit Beute und Ton. */
	public static void sprengen(ServerLevel welt, BlockPos mitte, int r, Player wer) { for (BlockPos p : BlockPos.betweenClosed(mitte.offset(-r, -r, -r), mitte.offset(r, r, r))) { float h = welt.getBlockState(p).getDestroySpeed(welt, p); if (h >= 0 && p.closerThan(mitte, r + 0.5)) welt.destroyBlock(p, true, wer); } } // h < 0: unzerstörbar wie Grundgestein
}
```

Ein Schwert, das Treffer in Brand setzt, braucht nur eine eigene Klasse mit `hurtEnemy`, siehe Kapitel Schwerter: `ziel.igniteForSeconds(4)`. Setzt der Treffer Wesen nur mit Feuerschutz nicht in Brand, ist das richtig so.

Stab mit Rechtsklick: `use` bekommt `Level`, `Player` und die Hand. Auf dem Client nur `InteractionResult.SUCCESS` zurückgeben, auf dem Server handeln: `if (level instanceof ServerLevel welt) { Tricks.blitz(welt, spieler.pick(40, 1, false).getLocation(), false); }`.
