# Töne und Partikel
für: fabric neoforge
wörter: ton sound geräusch musik sounds.json schallplatte partikel particle funken rauch effekt glitzer ogg
**Vorhandenes benutzen**: `level.playSound(null, pos, SoundEvents.ANVIL_LAND, SoundSource.BLOCKS, 1f, 1f)` auf dem Server hören alle in der Nähe. Der erste Wert ist ein Wesen, das es nicht hören soll (der Spieler, dessen Client den Ton schon selbst spielt). Lautstärke über 1 heißt weiter hörbar, Tonhöhe 0.5 bis 2. Partikel vom Server: `ServerLevel.sendParticles(typ, x, y, z, anzahl, streuungX, streuungY, streuungZ, tempo)`. Auf dem Client: `level.addParticle(typ, x, y, z, vx, vy, vz)`.

**Eigener Ton**: Datei `assets/<id>/sounds/gong.ogg` (OGG Vorbis, mono, sonst kommt er nicht aus einer Richtung), dazu `assets/<id>/sounds.json`:
`{"gong":{"subtitle":"subtitles.<id>.gong","sounds":["<id>:gong"]}}`

```java fabric/ModSounds.java
public class ModSounds {
	public static final SoundEvent GONG = sound("gong");
	public static final SimpleParticleType GLITZER = Registry.register(BuiltInRegistries.PARTICLE_TYPE, Beispiel.id("glitzer"), FabricParticleTypes.simple());

	static SoundEvent sound(String name) {
		Identifier id = Beispiel.id(name);
		return Registry.register(BuiltInRegistries.SOUND_EVENT, id, SoundEvent.createVariableRangeEvent(id));
	}

	public static void init() {}
}
```

```java neoforge/ModSounds.java
public class ModSounds {
	private static final DeferredRegister<SoundEvent> TOENE = DeferredRegister.create(Registries.SOUND_EVENT, Beispiel.MOD_ID);
	private static final DeferredRegister<ParticleType<?>> PARTIKEL = DeferredRegister.create(Registries.PARTICLE_TYPE, Beispiel.MOD_ID);
	public static final DeferredHolder<SoundEvent, SoundEvent> GONG = TOENE.register("gong", id -> SoundEvent.createVariableRangeEvent(id));
	public static final DeferredHolder<ParticleType<?>, SimpleParticleType> GLITZER = PARTIKEL.register("glitzer", () -> new SimpleParticleType(false));

	public static void init(IEventBus modBus) { TOENE.register(modBus); PARTIKEL.register(modBus); }
}
```

**Eigener Partikel**: Typ anmelden (oben), Bilder nennen in `assets/<id>/particles/glitzer.json`: `{"textures":["<id>:glitzer_0","<id>:glitzer_1"]}`, die Bilder liegen in `assets/<id>/textures/particle/`. Dann im Client-Teil Klasse und Anbieter:

```java beide/GlitzerPartikel.java
public class GlitzerPartikel extends SingleQuadParticle {
	private final SpriteSet sprites;

	GlitzerPartikel(ClientLevel level, double x, double y, double z, double vx, double vy, double vz, SpriteSet sprites) {
		super(level, x, y, z, vx, vy, vz, sprites.first());
		this.sprites = sprites;
		this.lifetime = 20 + random.nextInt(10); // Ticks
		this.gravity = 0.05f;
		this.quadSize *= 1.5f;
		setColor(1f, 0.8f, 0.3f);
	}

	@Override public void tick() { super.tick(); setSpriteFromAge(sprites); setAlpha(1f - (float) age / lifetime); }
	@Override protected SingleQuadParticle.Layer getLayer() { return SingleQuadParticle.Layer.TRANSLUCENT; }

	public record Anbieter(SpriteSet sprites) implements ParticleProvider<SimpleParticleType> {
		@Override
		public Particle createParticle(SimpleParticleType type, ClientLevel level, double x, double y, double z, double vx, double vy, double vz, RandomSource random) {
			return new GlitzerPartikel(level, x, y, z, vx, vy, vz, sprites);
		}
	}
}
```

```java fabric/PartikelClient.java
public class PartikelClient {
	/** Aus onInitializeClient() aufrufen. */
	public static void init() {
		ParticleProviderRegistry.getInstance().register(ModSounds.GLITZER, GlitzerPartikel.Anbieter::new);
	}
}
```

```java neoforge/PartikelClient.java
public class PartikelClient {
	private static final DependentDeferredRegister.ParticleProviders ANBIETER = DependentDeferredRegister.createParticleProviders(Beispiel.MOD_ID);

	static void init(IEventBus modBus) {
		ANBIETER.registerSpriteRegistration(ModSounds.GLITZER, GlitzerPartikel.Anbieter::new);
		ANBIETER.register(modBus);
	}
}
```

Farbiger Staub ohne eigenen Typ: `new DustParticleOptions(0xFF3355, 1.5f)`. Schallplatte: Eintrag in `data/<id>/jukebox_song/`, am Gegenstand `Properties.jukeboxPlayable(key)`.

ältere:
- 1.21.1: `TextureSheetParticle` statt `SingleQuadParticle`, `ParticleRenderType` statt `Layer`; Fabric: `ParticleFactoryRegistry`; `DustParticleOptions` nimmt einen Vektor
- 1.19.2: Register heißen `Registry.SOUND_EVENT` und `Registry.PARTICLE_TYPE`, Ton mit `new SoundEvent(id)`
- 1.12.2: `SoundEvent` mit `setRegistryName`, `World.playSound`, Partikel mit `World.spawnParticle` und `EnumParticleTypes`
