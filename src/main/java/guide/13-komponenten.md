# Eigene Daten in Gegenständen (Komponenten) und Beschreibungstexte
für: fabric neoforge
wörter: komponente component daten data nbt tag speichern stapel tooltip beschreibung lore zähler codec streamcodec
Seit 1.20.5 speichern Stapel keine freien NBT-Daten mehr, sondern typisierte Komponenten. `persistent` sagt, wie sie auf die Platte kommen (Codec), `networkSynchronized`, wie zum Client (StreamCodec). Werte müssen unveränderlich sein, also `record` mit `equals`. Ändern heißt: neuen Wert setzen.

```java beide/Ladung.java
/** Menge und Besitzer, als Beispiel für einen eigenen Typ. */
public record Ladung(int menge, String besitzer) implements TooltipProvider {
	public static final Codec<Ladung> CODEC = RecordCodecBuilder.create(i -> i.group(
		Codec.INT.fieldOf("menge").forGetter(Ladung::menge),
		Codec.STRING.optionalFieldOf("besitzer", "").forGetter(Ladung::besitzer)).apply(i, Ladung::new));
	public static final StreamCodec<ByteBuf, Ladung> STREAM = StreamCodec.composite(ByteBufCodecs.VAR_INT, Ladung::menge, ByteBufCodecs.STRING_UTF8, Ladung::besitzer, Ladung::new);

	@Override
	public void addToTooltip(Item.TooltipContext ctx, Consumer<Component> out, TooltipFlag flag, DataComponentGetter components) {
		out.accept(Component.translatable("tooltip.beispiel.ladung", menge).withStyle(ChatFormatting.GOLD));
	}
}
```

```java fabric/ModComponents.java
public class ModComponents {
	public static final DataComponentType<Ladung> LADUNG = Registry.register(BuiltInRegistries.DATA_COMPONENT_TYPE, Beispiel.id("ladung"), DataComponentType.<Ladung>builder().persistent(Ladung.CODEC).networkSynchronized(Ladung.STREAM).build());

	public static void init() {
		ItemComponentTooltipProviderRegistry.addLast(LADUNG); // zeigt addToTooltip ohne eigene Item-Klasse an
	}
}
```

```java neoforge/ModComponents.java
public class ModComponents {
	private static final DeferredRegister.DataComponents TYPEN = DeferredRegister.createDataComponents(Registries.DATA_COMPONENT_TYPE, Beispiel.MOD_ID);
	public static final DeferredHolder<DataComponentType<?>, DataComponentType<Ladung>> LADUNG = TYPEN.registerComponentType("ladung", b -> b.persistent(Ladung.CODEC).networkSynchronized(Ladung.STREAM));

	public static void init(IEventBus modBus) { TYPEN.register(modBus); }
}
```

Benutzen: `stack.get(TYP)` (kann null sein), `stack.getOrDefault(TYP, wert)`, `stack.set(TYP, neu)`, `stack.update(TYP, wert, alt -> neu)`, `stack.remove(TYP)`, `stack.has(TYP)`. Grundwert für alle Stapel: `new Item.Properties().component(TYP, wert)`. Eingebaut sind unter anderem `DataComponents.CUSTOM_NAME`, `LORE`, `ENCHANTMENTS`, `ATTRIBUTE_MODIFIERS`, `CUSTOM_MODEL_DATA`, `CUSTOM_DATA` (freies NBT), `CONTAINER`, `DAMAGE`, `MAX_STACK_SIZE`, `UNBREAKABLE`, `TOOL`, `WEAPON`, `EQUIPPABLE`, `CONSUMABLE`.
Im Befehl: `/give @s stick[custom_name="Stab",unbreakable={}]`.

ältere:
- 1.21.1: Komponenten wie heute, `Item.appendHoverText` bekommt eine `List` statt eines `Consumer`
- 1.20.1: `ItemStack.getTag`, `ItemStack.getOrCreateTag`, `CompoundTag.putInt`, `CompoundTag.getInt`
- 1.12.2: `ItemStack.getTagCompound`, `ItemStack.setTagCompound`, `NBTTagCompound.setInteger`, Beschreibung über `Item.addInformation`
