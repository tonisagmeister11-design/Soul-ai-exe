# Forge 1.20.1: Netzwerk, eigene Pakete
für: forge
version: 1.20.1 (1.18 bis 1.20.4)
wörter: paket netzwerk packet payload senden empfangen server client

```java forge/Netz.java
public class Netz {
	private static final String VERSION = "1";
	public static final SimpleChannel KANAL = NetworkRegistry.newSimpleChannel(new ResourceLocation(Beispiel.MOD_ID, "main"), () -> VERSION, VERSION::equals, VERSION::equals);

	public record Sprung(float kraft) {}

	static void init() {
		KANAL.messageBuilder(Sprung.class, 0, NetworkDirection.PLAY_TO_SERVER).encoder((m, b) -> b.writeFloat(m.kraft())).decoder(b -> new Sprung(b.readFloat())).consumerMainThread((m, ctx) -> {
			ServerPlayer p = ctx.get().getSender(); // dem Client nie blind glauben: Werte begrenzen
			if (p != null) { p.setDeltaMovement(p.getDeltaMovement().x, Mth.clamp(m.kraft(), 0, 1), p.getDeltaMovement().z); p.hurtMarked = true; }
		}).add();
	}
	// Client: KANAL.sendToServer(new Sprung(1)) · Server: KANAL.send(PacketDistributor.PLAYER.with(() -> player), nachricht)
}
```
