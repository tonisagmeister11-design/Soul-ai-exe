# Bewegung, Schaden und Werte
für: fabric neoforge
wörter: bewegung geschwindigkeit schwerkraft springen sprung rückstoß knockback wegschleudern dash attribute attribut reichweite krit explosion fallschaden riese größe schrumpfen
Ein Herz sind 2 Lebenspunkte. Geschwindigkeit (`getDeltaMovement`) ist Blöcke je Tick, mal 20 also je Sekunde.

**So rechnet das Spiel jeden Tick:** Schwerkraft zieht 0.08 ab, danach wird die senkrechte Bewegung mal 0.98 genommen, die waagerechte in der Luft mal 0.91 (am Boden zusätzlich mal Reibung des Blocks, normal 0.6, Eis 0.98). Ein Sprung setzt die senkrechte Bewegung auf 0.42, das reicht für etwa 1,25 Blöcke. Sprinten gibt +30 % Tempo.

**Schaden in dieser Reihenfolge:** Grundwert der Waffe + Spieler (1), mal Aufladung des Schlags, mal 1.5 bei kritischem Treffer (im Fallen, nicht beim Sprinten), dann Rüstung, Verzauberungen, Absorption. Jeder Rüstungspunkt hält etwa 4 % ab, höchstens 80 %, starke Treffer drücken das. Nach einem Treffer lässt ein Wesen 10 Ticks lang nur stärkeren Schaden durch. Für viele schnelle Treffer braucht der Schadenstyp den Tag `minecraft:bypasses_cooldown`.

**Werte (Attribute), die du ändern kannst:** `MAX_HEALTH` 20, `MOVEMENT_SPEED` 0.1 (Spieler), `ATTACK_DAMAGE` 1, `ATTACK_SPEED` 4, `ATTACK_KNOCKBACK` 0, `KNOCKBACK_RESISTANCE` 0 bis 1, `ARMOR` bis 30, `ARMOR_TOUGHNESS` bis 20, `JUMP_STRENGTH` 0.42, `GRAVITY` 0.08, `SAFE_FALL_DISTANCE` 3, `FALL_DAMAGE_MULTIPLIER` 1, `SCALE` 0.0625 bis 16, `STEP_HEIGHT` 0.6, `BLOCK_INTERACTION_RANGE` 4.5, `ENTITY_INTERACTION_RANGE` 3, `FOLLOW_RANGE`, `LUCK`. Ändere sie mit einem Modifikator unter eigener Kennung, nie mit `setBaseValue` am Spieler, sonst bleibt der Wert für immer.

```java beide/Kraft.java
import net.minecraft.world.entity.ai.attributes.AttributeModifier;

public class Kraft {
	private static final Identifier RIESE = Identifier.fromNamespaceAndPath("beispiel", "riese");

	/** Groß, schnell und zäh, solange an. Mehrfach aufrufen schadet nicht. */
	static void riese(LivingEntity wesen, boolean an) {
		setze(wesen, Attributes.SCALE, 1, an); // ADD_MULTIPLIED_BASE: 1 heißt +100 %
		setze(wesen, Attributes.MOVEMENT_SPEED, 0.3, an);
		setze(wesen, Attributes.KNOCKBACK_RESISTANCE, 1, an);
	}
	private static void setze(LivingEntity wesen, Holder<Attribute> was, double wert, boolean an) {
		AttributeInstance a = wesen.getAttribute(was);
		if (a == null) return; // nicht jedes Wesen hat jeden Wert
		if (an) a.addOrUpdateTransientModifier(new AttributeModifier(RIESE, wert, was.is(Attributes.KNOCKBACK_RESISTANCE) ? AttributeModifier.Operation.ADD_VALUE : AttributeModifier.Operation.ADD_MULTIPLIED_BASE));
		else a.removeModifier(RIESE);
	}

	/** Alle im Umkreis wegschleudern und verletzen. */
	static void druckwelle(ServerLevel level, LivingEntity von, double radius, float schaden) {
		for (LivingEntity ziel : level.getEntitiesOfClass(LivingEntity.class, von.getBoundingBox().inflate(radius), z -> z != von && z.isAlive())) {
			ziel.hurtServer(level, level.damageSources().mobAttack(von), schaden);
			Vec3 weg = ziel.position().subtract(von.position()).normalize();
			schieben(ziel, new Vec3(weg.x, 0.4, weg.z));
		}
	}
	/** Spieler bewegen sich selbst: Ohne syncVelocity erfährt ihr Client nichts von der neuen Bewegung und nichts passiert. */
	static void schieben(Entity wer, Vec3 kraft) { wer.push(kraft); wer.syncVelocity = true; }
	/** Sprung in Blickrichtung (Dash). */
	static void dash(ServerPlayer p) { Vec3 blick = p.getLookAngle(); schieben(p, new Vec3(blick.x * 1.5, 0.3, blick.z * 1.5)); p.resetFallDistance(); }

	static void knall(ServerLevel level, Entity von, Vec3 wo, boolean bloecke) { level.explode(von, wo.x, wo.y, wo.z, 3, false, bloecke ? Level.ExplosionInteraction.MOB : Level.ExplosionInteraction.NONE); } // Creeper 3, TNT 4
}
```

**Worauf schaut der Spieler:** `player.pick(20, 0, false)` liefert den Block, Wesen findet `ProjectileUtil.getHitResultOnViewVector(player, filter, 20)`.

ältere:
- 1.21.11: `hurtMarked` statt `syncVelocity`
- 1.21.1: im Code gleich, aber in Befehlen und Dateien tragen die Werte noch einen Vorsatz (`generic.scale`, `player.block_interaction_range`); `wesen.hurt(quelle, schaden)` statt `hurtServer`, `ResourceLocation` statt `Identifier`
- 1.20.4: `SCALE`, `GRAVITY`, `STEP_HEIGHT` gibt es noch nicht; Modifikatoren brauchen eine feste `UUID` und einen Namen, `Operation.ADDITION`, `MULTIPLY_BASE`, `MULTIPLY_TOTAL`
