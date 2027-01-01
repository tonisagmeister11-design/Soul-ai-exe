# Netzwerk: Pakete zwischen Client und Server
für: fabric neoforge
wörter: netzwerk paket packet payload senden empfangen client server synchronisieren taste c2s s2c networking
Im Einzelspieler laufen Client und Server im selben Programm, aber in getrennten Threads mit getrennten Welten. Was der Spieler drückt, weiß nur der Client; was in der Welt wirklich passiert, entscheidet nur der Server. Dazwischen gehen Pakete.

```java beide/SprungPaket.java
/** Client an Server: Spieler hat die Sprungtaste der Mod gedrückt. */
public record SprungPaket(int staerke) implements CustomPacketPayload {
	public static final CustomPacketPayload.Type<SprungPaket> TYPE = new CustomPacketPayload.Type<>(Beispiel.id("sprung"));
	public static final StreamCodec<RegistryFriendlyByteBuf, SprungPaket> CODEC = StreamCodec.composite(ByteBufCodecs.VAR_INT, SprungPaket::staerke, SprungPaket::new);

	@Override public Type<SprungPaket> type() { return TYPE; }

	/** Auf dem Server. Nie glauben, was der Client schickt: Werte begrenzen, Abstand und Besitz prüfen. */
	static void ausfuehren(SprungPaket paket, ServerPlayer player) {
		int s = Math.clamp(paket.staerke(), 1, 3);
		if (!player.onGround()) return;
		player.setDeltaMovement(player.getDeltaMovement().add(0, 0.4 * s, 0));
		player.syncVelocity = true; // Bewegung an den Client schicken
	}
}
```

```java beide/ManaPaket.java
/** Server an Client: neuer Stand für die Anzeige. */
public record ManaPaket(int wert) implements CustomPacketPayload {
	public static final CustomPacketPayload.Type<ManaPaket> TYPE = new CustomPacketPayload.Type<>(Beispiel.id("mana"));
	public static final StreamCodec<RegistryFriendlyByteBuf, ManaPaket> CODEC = StreamCodec.composite(ByteBufCodecs.VAR_INT, ManaPaket::wert, ManaPaket::new);

	@Override public Type<ManaPaket> type() { return TYPE; }
}
```

```java fabric/Netzwerk.java
public class Netzwerk {
	public static void init() { // in onInitialize, also auf beiden Seiten
		PayloadTypeRegistry.serverboundPlay().register(SprungPaket.TYPE, SprungPaket.CODEC);
		PayloadTypeRegistry.clientboundPlay().register(ManaPaket.TYPE, ManaPaket.CODEC);
		ServerPlayNetworking.registerGlobalReceiver(SprungPaket.TYPE, (paket, ctx) -> SprungPaket.ausfuehren(paket, ctx.player())); // läuft schon im Server-Thread
	}

	public static void mana(ServerPlayer player, int wert) { ServerPlayNetworking.send(player, new ManaPaket(wert)); }
	/** An alle, die das Wesen gerade sehen. */
	public static void anZuschauer(Entity wesen, int wert) { for (ServerPlayer p : PlayerLookup.tracking(wesen)) mana(p, wert); }
}
```

```java neoforge/Netzwerk.java
public class Netzwerk {
	/** Auf dem modBus, läuft auf beiden Seiten. */
	public static void anmelden(RegisterPayloadHandlersEvent e) {
		PayloadRegistrar r = e.registrar("1"); // Version des Protokolls
		r.playToServer(SprungPaket.TYPE, SprungPaket.CODEC, (paket, ctx) -> SprungPaket.ausfuehren(paket, (ServerPlayer) ctx.player()));
		r.playToClient(ManaPaket.TYPE, ManaPaket.CODEC); // was der Client damit tut, steht in NetzwerkClient
	}

	public static void mana(ServerPlayer player, int wert) { PacketDistributor.sendToPlayer(player, new ManaPaket(wert)); }
	/** An alle, die das Wesen gerade sehen. */
	public static void anZuschauer(Entity wesen, int wert) { PacketDistributor.sendToPlayersTrackingEntity(wesen, new ManaPaket(wert)); }
}
```

```java fabric/NetzwerkClient.java
public class NetzwerkClient {
	static int mana;

	static void init() { ClientPlayNetworking.registerGlobalReceiver(ManaPaket.TYPE, (paket, ctx) -> mana = paket.wert()); }
	static void springen() { ClientPlayNetworking.send(new SprungPaket(2)); }
}
```

```java neoforge/NetzwerkClient.java
public class NetzwerkClient {
	static int mana;

	static void init(IEventBus modBus) { modBus.addListener((RegisterClientPayloadHandlersEvent e) -> e.register(ManaPaket.TYPE, (paket, ctx) -> mana = paket.wert())); }
	static void springen() { ClientPacketDistributor.sendToServer(new SprungPaket(2)); }
}
```

Oft braucht es gar kein eigenes Paket: Blockzustände, `SynchedEntityData` von Wesen, `ContainerData` in Menüs, `getUpdatePacket` bei Block-Entities und synchronisierte Attachments gleicht das Spiel selbst ab.
`StreamCodec.composite` nimmt abwechselnd Codec und Getter, am Ende den Konstruktor. Fertige Codecs: `ByteBufCodecs.BOOL`, `VAR_INT`, `FLOAT`, `STRING_UTF8`, `BlockPos.STREAM_CODEC`, `ItemStack.STREAM_CODEC`, `ComponentSerialization.STREAM_CODEC`, Listen mit `.apply(ByteBufCodecs.list())`.

ältere:
- 1.21.11: `Mth.clamp` statt `Math.clamp`, `Entity.hurtMarked` statt `syncVelocity`
- 1.21.1: `CustomPacketPayload` und `StreamCodec.composite` wie heute; Fabric meldet mit `PayloadTypeRegistry.playC2S()` und `playS2C()` an
- 1.20.1: rohe Puffer: `FriendlyByteBuf.writeInt`, `FriendlyByteBuf.readInt`, Kanal über eine `ResourceLocation`; Inhalt auslesen und dann mit `server.execute` in den Server-Thread. Forge: `SimpleChannel`
- 1.12.2: `SimpleNetworkWrapper.registerMessage`, `IMessage.fromBytes`, `IMessage.toBytes`, `IMessageHandler.onMessage`
