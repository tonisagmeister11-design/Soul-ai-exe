# Wie Minecraft aufgebaut ist: Client, Server, Ticks, Register
für: fabric neoforge forge paper
wörter: aufbau funktioniert minecraft engine client server tick register registry holder codec daten architektur seite logisch integriert thread grundwissen erklären
Zwei Programme in einem: Der **Server** rechnet die Welt, der **Client** zeigt sie und nimmt Eingaben an. Auch im Einzelspieler laufen beide, als zwei Threads („Server thread“ und „Render thread“) in einem Programm, und reden nur über Pakete. Darum gibt es jeden Spieler doppelt (`ServerPlayer` und `LocalPlayer`) und jede Welt doppelt (`ServerLevel` und `ClientLevel`). Nie über statische Felder vom einen in den anderen greifen: im Einzelspieler geht es scheinbar, auf einem echten Server stürzt es ab.

**Ablauf eines Server-Ticks** (50 ms, `MinecraftServer.tickServer`): Befehle und Funktionen, dann je Dimension (`ServerLevel.tick`): Wetter und Zeit, geplante Block-Ticks (`scheduleTick`), Flüssigkeiten, Raids, Chunks (Spawnen, Zufalls-Ticks: 3 Blöcke je 16er-Würfel und Tick, Blitz, Schnee), Block-Ereignisse (Kolben), Wesen, Block-Entities. Danach Verbindungen und Pakete. Dauert das länger als 50 ms, sinken die TPS unter 20.

**Ablauf beim Client**: 20 Ticks je Sekunde für Logik, dazwischen beliebig viele Bilder. Ein Bild liegt zwischen zwei Ticks, darum wird mit `partialTick` (0 bis 1) zwischen alter und neuer Position gemittelt.

**Register**: `BuiltInRegistries` (Item, Block, EntityType, SoundEvent …) werden beim Start gefüllt und dann gesperrt. Dynamische Register (Biome, Verzauberungen, Schadensarten, Dimensionen, Features, Gemälde, Wolfsarten …) kommen aus Datenpaketen und gehören zur Welt: man holt sie mit `level.registryAccess().lookupOrThrow(Registries.ENCHANTMENT)`. Ein `ResourceKey` ist der Name eines Eintrags, ein `Holder` der Eintrag samt Name und Tags, ein `HolderSet` oft ein Tag.

**Codecs**: Ein `Codec<T>` beschreibt, wie ein Objekt gelesen und geschrieben wird (JSON, NBT), ein `StreamCodec<B, T>` dasselbe als Bytes fürs Netz. Ein Codec ersetzt allen Lese- und Schreibcode:

```java beide/Zauber.java
public record Zauber(String name, int kosten, Identifier symbol, List<String> worte) {
	public static final Codec<Zauber> CODEC = RecordCodecBuilder.create(i -> i.group(
			Codec.STRING.fieldOf("name").forGetter(Zauber::name),
			Codec.intRange(0, 100).optionalFieldOf("kosten", 10).forGetter(Zauber::kosten),
			Identifier.CODEC.fieldOf("symbol").forGetter(Zauber::symbol),
			Codec.STRING.listOf().optionalFieldOf("worte", List.of()).forGetter(Zauber::worte)
	).apply(i, Zauber::new));

	public static final StreamCodec<RegistryFriendlyByteBuf, Zauber> STREAM_CODEC = StreamCodec.composite(
			ByteBufCodecs.STRING_UTF8, Zauber::name,
			ByteBufCodecs.VAR_INT, Zauber::kosten,
			Identifier.STREAM_CODEC, Zauber::symbol,
			ByteBufCodecs.STRING_UTF8.apply(ByteBufCodecs.list()), Zauber::worte,
			Zauber::new);
}
```

**Welt**: Eine Dimension (`Level`) besteht aus Chunks (16x16 Blöcke), jeder aus Würfeln zu 16x16x16 (`LevelChunkSection`) mit Palette. Oberwelt von y = -64 bis 319. Blöcke sind `BlockState`-Objekte aus einer festen Liste, sie brauchen keinen Speicher pro Block. Nur Blöcke mit `BlockEntity` tragen eigene Daten. Licht gibt es zweimal, Himmel und Blöcke, je 0 bis 15.

**Was nach einer Änderung passiert**: `setBlock(pos, state, flags)` mit 1 = Nachbarn benachrichtigen, 2 = an Clients schicken, 3 = beides (das meint `setBlockAndUpdate`). Nachbarn erfahren es über `neighborChanged` (Redstone) und `updateShape` (Form, zum Beispiel Zäune).

**Koordinaten**: x nach Osten, y nach oben, z nach Süden. `BlockPos` ist ein Block, `Vec3` ein genauer Punkt. Block eines Wesens: `entity.blockPosition()`, Mitte eines Blocks: `Vec3.atCenterOf(pos)`. Yaw 0 schaut nach Süden, 90 nach Westen.

ältere:
- 1.21.11: `Identifier` hieß bis 1.21.10 `ResourceLocation`
- 1.20.1: `StreamCodec` gibt es noch nicht, Pakete schreibt man von Hand in `FriendlyByteBuf`; Dimensionen heißen `ServerLevel` wie heute
- 1.16.5: Welt von y = 0 bis 255, Höhe 384 kam mit 1.18
- 1.12.2: andere Namen: `World`, `WorldServer`, `EntityPlayer`, `EntityPlayerMP`, `IBlockState`, `TileEntity`, `NBTTagCompound`, `World.isRemote` statt `isClientSide`; Blöcke mit Zahlen-Metadaten 0 bis 15
- 1.7.10: noch keine `IBlockState` und kein `BlockPos`, Methoden nehmen `int x, int y, int z` und Metadaten; Modelle im Code statt als JSON
