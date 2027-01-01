# Forge 1.12.2: Netzwerk, eigene Pakete
für: forge
version: 1.12.2 (1.9 bis 1.12.2)
wörter: paket netzwerk packet payload senden empfangen server client

Eigene Pakete: `SimpleNetworkWrapper`. Die Nachricht kommt im Netzwerk-Thread an, deshalb die Arbeit mit `addScheduledTask` in den Spiel-Thread geben und alles prüfen, was vom Client kommt.

```java forge/Netz.java
public class Netz {
	public static final SimpleNetworkWrapper KANAL = NetworkRegistry.INSTANCE.newSimpleChannel(Beispiel.MOD_ID);
	static void init() { KANAL.registerMessage(Empfang.class, Sprung.class, 0, Side.SERVER); } // KANAL.sendToServer(new Sprung(1));

	public static class Sprung implements IMessage {
		int kraft;
		public Sprung() {} // wird gebraucht
		public Sprung(int kraft) { this.kraft = kraft; }
		@Override public void toBytes(ByteBuf b) { b.writeInt(kraft); }
		@Override public void fromBytes(ByteBuf b) { kraft = b.readInt(); }
	}
	public static class Empfang implements IMessageHandler<Sprung, IMessage> {
		@Override public IMessage onMessage(Sprung m, MessageContext ctx) {
			EntityPlayerMP p = ctx.getServerHandler().player;
			p.getServerWorld().addScheduledTask(() -> { p.motionY = Math.max(0, Math.min(1, m.kraft)); p.velocityChanged = true; });
			return null;
		}
	}
}
```
