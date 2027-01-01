# Eigene Daten an Spielern, Wesen und Welten speichern; Einstellungen
für: fabric neoforge
wörter: speichern persistent attachment capability daten spieler welt config einstellung mana punkte geld konto saveddata nbt datei
Wohin mit den Daten? Zum Gegenstand: Komponente. Zu einem Block: Block-Entity. Zu Spieler, Wesen, Chunk: Attachment. Zur ganzen Welt: `SavedData`. Einstellungen des Nutzers: Datei im Ordner `config`. Nie in statische Felder, die überleben den Neustart nicht und gelten für alle Welten.

```java fabric/ModDaten.java
public class ModDaten {
	/** Mana am Spieler: wird gespeichert, zum eigenen Client geschickt und bleibt nach dem Tod. */
	public static final AttachmentType<Integer> MANA = AttachmentRegistry.create(Beispiel.id("mana"), b -> b.initializer(() -> 20).persistent(Codec.INT).syncWith(ByteBufCodecs.VAR_INT.cast(), AttachmentSyncPredicate.targetOnly()).copyOnDeath());

	static boolean verbrauchen(ServerPlayer player, int menge) {
		int jetzt = player.getAttachedOrCreate(MANA);
		if (jetzt < menge) return false;
		player.setAttached(MANA, jetzt - menge); // neuen Wert setzen, nie am alten Objekt ändern
		return true;
	}
}
```

```java neoforge/ModDaten.java
public class ModDaten {
	public static final DeferredRegister<AttachmentType<?>> ATTACHMENTS = DeferredRegister.create(NeoForgeRegistries.Keys.ATTACHMENT_TYPES, Beispiel.MOD_ID);
	/** Mana am Spieler: wird gespeichert, zum eigenen Client geschickt und bleibt nach dem Tod. */
	public static final DeferredHolder<AttachmentType<?>, AttachmentType<Integer>> MANA = ATTACHMENTS.register("mana", () -> AttachmentType.builder(() -> 20).serialize(Codec.INT.fieldOf("wert")).sync((wesen, an) -> wesen == an, ByteBufCodecs.VAR_INT).copyOnDeath().build());

	static boolean verbrauchen(ServerPlayer player, int menge) {
		int jetzt = player.getData(MANA);
		if (jetzt < menge) return false;
		player.setData(MANA, jetzt - menge); // neuen Wert setzen, nie am alten Objekt ändern
		return true;
	}
}
```

```java beide/Konten.java
/** Eine Liste für die ganze Welt, liegt unter <welt>/data. */
public class Konten extends SavedData {
	private static final Codec<Konten> CODEC = Codec.unboundedMap(UUIDUtil.STRING_CODEC, Codec.LONG).xmap(Konten::new, k -> k.geld);
	private static final SavedDataType<Konten> TYPE = new SavedDataType<>(Beispiel.id("konten"), () -> new Konten(Map.of()), CODEC, null);
	private final Map<UUID, Long> geld;

	private Konten(Map<UUID, Long> geld) { this.geld = new HashMap<>(geld); } // der Codec liefert unveränderliche Maps

	public static Konten von(MinecraftServer server) { return server.getDataStorage().computeIfAbsent(TYPE); }
	public long stand(UUID spieler) { return geld.getOrDefault(spieler, 0L); }
	public void geben(UUID spieler, long menge) { geld.merge(spieler, menge, Long::sum); setDirty(); } // ohne setDirty wird nicht gespeichert
}
```

```java fabric/Einstellungen.java
import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonSyntaxException;
import net.fabricmc.loader.api.FabricLoader;

/** config/beispiel.json, fehlt sie, wird sie mit den Grundwerten angelegt. */
public class Einstellungen {
	private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
	private static final Path DATEI = FabricLoader.getInstance().getConfigDir().resolve("beispiel.json");
	public int reichweite = 16;
	public boolean partikel = true;

	public static Einstellungen laden() {
		try {
			if (Files.exists(DATEI)) { Einstellungen e = GSON.fromJson(Files.readString(DATEI), Einstellungen.class); if (e != null) return e; }
			Einstellungen neu = new Einstellungen();
			Files.writeString(DATEI, GSON.toJson(neu));
			return neu;
		} catch (IOException | JsonSyntaxException e) { Beispiel.LOGGER.error("Einstellungen nicht lesbar, nehme Grundwerte", e); return new Einstellungen(); }
	}
}
```

```java neoforge/Einstellungen.java
/** NeoForge legt config/beispiel-local.toml selbst an, prüft die Werte und lädt Änderungen nach. */
public class Einstellungen {
	private static final ModConfigSpec.Builder B = new ModConfigSpec.Builder();
	public static final ModConfigSpec.IntValue REICHWEITE = B.comment("Reichweite in Blöcken").defineInRange("reichweite", 16, 1, 64);
	public static final ModConfigSpec.BooleanValue PARTIKEL = B.comment("Funken anzeigen").define("partikel", true);
	static final ModConfigSpec SPEC = B.build();
	// Lesen im Spiel: Einstellungen.REICHWEITE.get()
}
```

Attachments muss man einmal anfassen, damit sie angemeldet sind (Klasse in `onInitialize` laden). Codecs baut man mit `RecordCodecBuilder`, Listen mit `.listOf()`, Maps mit `Codec.unboundedMap`, Register-Einträge mit `BuiltInRegistries.ITEM.byNameCodec()`.

ältere:
- 1.21.1: `SavedData.Factory` und `SavedData.save(CompoundTag, HolderLookup.Provider)`, geladen über `DimensionDataStorage.computeIfAbsent`
- 1.20.1: `SavedData.save(CompoundTag)`, `DimensionDataStorage.computeIfAbsent`; Spielerdaten über Mixin oder Cardinal Components, bei Forge über `Capability`
- 1.12.2: `WorldSavedData.writeToNBT`, `WorldSavedData.readFromNBT`, `MapStorage.getOrLoadData`, Einstellungen mit `Configuration` oder der Annotation `Config`
