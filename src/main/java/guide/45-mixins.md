# Mixins: Code des Spiels ändern
für: fabric neoforge forge
wörter: mixin inject injection accessor invoker redirect wrapoperation modifyreturnvalue classtweaker accesswidener accesstransformer privat spielcode ändern verhalten coremod asm
Erst prüfen, ob es ein Ereignis der Lader-API gibt (Kapitel „Ereignisse“). Ein Mixin ist der Weg, wenn nicht. Es fügt Code in Klassen des Spiels ein, ohne sie zu ersetzen.

Datei `src/main/resources/<id>.mixins.json`:
`{"required":true,"package":"<paket>.mixin","compatibilityLevel":"JAVA_25","mixins":["SprungMixin","MobZugriff"],"client":[],"injectors":{"defaultRequire":1}}`
Eintragen bei Fabric in `fabric.mod.json`: `"mixins":["<id>.mixins.json"]`, bei NeoForge in `neoforge.mods.toml`: `[[mixins]]` und darunter `config="<id>.mixins.json"`. Klassen, die nur der Client hat, gehören in `"client"`. Im Mixin-Paket dürfen nur Mixins liegen, andere Klassen dort stürzen ab.

Den genauen Namen und die Parameter vorher mit `java_api` nachsehen, am besten mit Quelltext. Ein falscher Name fällt erst beim Start auf, nicht beim Bauen.

```java beide/mixin/SprungMixin.java
import com.llamalad7.mixinextras.injector.ModifyReturnValue;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** abstract und von der Oberklasse abgeleitet, damit deren Methoden benutzbar sind. */
@Mixin(LivingEntity.class)
public abstract class SprungMixin extends Entity {
	@Unique private int beispiel$spruenge; // eigene Felder immer mit Mod-Namen davor

	protected SprungMixin(EntityType<?> type, Level level) { super(type, level); } // wird nie aufgerufen

	/** Zusätzlich etwas tun: am Ende der Methode. HEAD wäre der Anfang. */
	@Inject(method = "jumpFromGround", at = @At("TAIL"))
	private void beispiel$nachSprung(CallbackInfo ci) { beispiel$spruenge++; }

	/** Methode ganz verhindern: cancellable, dann cancel() oder setReturnValue(...). */
	@Inject(method = "canBreatheUnderwater", at = @At("HEAD"), cancellable = true)
	private void beispiel$atmen(CallbackInfoReturnable<Boolean> cir) { if (((LivingEntity) (Object) this).hasEffect(MobEffects.LUCK)) cir.setReturnValue(true); }

	/** Ergebnis verändern, verträgt sich mit anderen Mods. */
	@ModifyReturnValue(method = "getJumpPower()F", at = @At("RETURN"))
	private float beispiel$hoeher(float kraft) { return isSprinting() ? kraft * 1.2f : kraft; }

	/** Einen einzelnen Aufruf darin umhüllen. */
	@WrapOperation(method = "jumpFromGround", at = @At(value = "INVOKE", target = "Lnet/minecraft/world/entity/LivingEntity;getJumpPower()F"))
	private float beispiel$umhuellt(LivingEntity wesen, Operation<Float> original) { return original.call(wesen); }
}
```

An private Felder und Methoden kommen:

```java beide/mixin/MobZugriff.java
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Accessor;
import org.spongepowered.asm.mixin.gen.Invoker;

@Mixin(Mob.class)
public interface MobZugriff {
	@Accessor("goalSelector") GoalSelector beispiel$ziele();
	@Invoker("getAmbientSound") SoundEvent beispiel$laut();
}
```

Benutzen: `((MobZugriff) mob).beispiel$ziele().addGoal(1, ziel)`.

**Ziele in `target`**: `Lpaket/Klasse;methode(Parameter)Rückgabe`. `I` int, `F` float, `D` double, `Z` boolean, `V` nichts, `Lnet/minecraft/…/Level;` für Klassen, `[` davor für Felder. Gibt es eine Methode mehrfach, die Parameter in `method` mit angeben, wie oben bei `getJumpPower()F`.

**Regeln**: `@Overwrite` und `@Redirect` vermeiden, sie vertragen sich nicht mit anderen Mods. In `@Inject` dieselben Parameter wie das Original in derselben Reihenfolge, danach `CallbackInfo`. Statische Ziele brauchen statische Methoden. Läuft das Mixin nicht, steht die Ursache in der ersten Meldung mit `Mixin apply failed`.

**Nur den Zugriff öffnen**, ohne Mixin: Fabric `src/main/resources/<id>.classtweaker` mit erster Zeile `classTweaker v2 official`, dann `accessible field net/minecraft/world/entity/Mob goalSelector Lnet/minecraft/world/entity/ai/goal/GoalSelector;`, eingetragen als `"accessWidener":"<id>.classtweaker"` in `fabric.mod.json` und `loom { accessWidenerPath = file('src/main/resources/<id>.classtweaker') }`. NeoForge und Forge `META-INF/accesstransformer.cfg` mit `public net.minecraft.world.entity.Mob goalSelector`.

ältere:
- 1.21.11: Fabric nennt die Datei `<id>.accesswidener` mit `accessWidener v2 named`; das Spiel ist verschleiert, Loom übersetzt die Namen beim Bauen (`refmap`), bei NeoForge laufen seit 1.20.2 die echten Namen
- 1.20.1: Forge braucht im Access Transformer SRG-Namen (`f_21345_`), Java 17 statt 25 im `compatibilityLevel`
- 1.12.2: Mixins nur mit Zusatz (MixinBooter), sonst Coremod mit ASM (`IFMLLoadingPlugin`, `IClassTransformer`) oder Forges `ReflectionHelper`
