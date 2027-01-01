# Gegenstände (Items) anlegen
für: fabric neoforge
wörter: item gegenstand registrieren registrierung anmelden edelstein kreativmenü tab itemgroup rarity stapel modell textur aussehen sprachdatei übersetzung name
Ein Gegenstand ist ein einziges `Item`-Objekt im Register `BuiltInRegistries.ITEM`. Was Spieler in der Hand halten, ist ein `ItemStack`: Verweis auf das Item, Anzahl und Komponenten (Daten). Eigene Werte gehören deshalb nie als Feld in die Item-Klasse, sondern in Komponenten des Stapels.

Seit 1.21.2 muss die ID schon in den Properties stehen (`setId`), sonst stürzt das Spiel beim Start mit „Item id not set“ ab.

```java fabric/ModItems.java
public class ModItems {
	public static final Item RUBIN = register("rubin", Item::new, new Item.Properties());
	public static final Item STAB = register("stab", StabItem::new, new Item.Properties().stacksTo(1).durability(250).rarity(Rarity.RARE));

	// Eigener Reiter im Kreativmenü
	public static final ResourceKey<CreativeModeTab> TAB = ResourceKey.create(Registries.CREATIVE_MODE_TAB, Beispiel.id("alles"));

	static <T extends Item> T register(String name, Function<Item.Properties, T> factory, Item.Properties props) {
		ResourceKey<Item> key = ResourceKey.create(Registries.ITEM, Beispiel.id(name));
		return Registry.register(BuiltInRegistries.ITEM, key, factory.apply(props.setId(key)));
	}

	/** Aus onInitialize() aufrufen, sonst wird die Klasse nie geladen und nichts angemeldet. */
	public static void init() {
		CreativeModeTabEvents.modifyOutputEvent(CreativeModeTabs.INGREDIENTS).register(out -> out.accept(RUBIN)); // in einen vorhandenen Reiter
		Registry.register(BuiltInRegistries.CREATIVE_MODE_TAB, TAB, FabricCreativeModeTab.builder().title(Component.translatable("itemGroup.beispiel.alles")).icon(() -> new ItemStack(RUBIN)).displayItems((params, out) -> { out.accept(RUBIN); out.accept(STAB); }).build());
	}
}
```

```java neoforge/ModItems.java
public class ModItems {
	public static final DeferredRegister.Items ITEMS = DeferredRegister.createItems(Beispiel.MOD_ID);
	public static final DeferredRegister<CreativeModeTab> TABS = DeferredRegister.create(Registries.CREATIVE_MODE_TAB, Beispiel.MOD_ID);

	// Die ID setzt registerItem selbst. Ein DeferredItem ist ein Platzhalter: das echte Item gibt es erst nach dem Start mit .get()
	public static final DeferredItem<Item> RUBIN = ITEMS.registerSimpleItem("rubin");
	public static final DeferredItem<StabItem> STAB = ITEMS.registerItem("stab", StabItem::new, p -> p.stacksTo(1).durability(250).rarity(Rarity.RARE));

	public static final DeferredHolder<CreativeModeTab, CreativeModeTab> TAB = TABS.register("alles", () -> CreativeModeTab.builder().title(Component.translatable("itemGroup.beispiel.alles")).icon(() -> new ItemStack(RUBIN.get())).displayItems((params, out) -> { out.accept(RUBIN.get()); out.accept(STAB.get()); }).build());
	// In einen vorhandenen Reiter: modBus.addListener((BuildCreativeModeTabContentsEvent e) -> { if (e.getTabKey() == CreativeModeTabs.INGREDIENTS) e.accept(RUBIN.get()); });
}
```

Verhalten kommt in eine eigene Klasse. Die wichtigen Methoden von `Item`: `use` (Rechtsklick in die Luft), `useOn` (auf einen Block), `interactLivingEntity` (auf ein Wesen), `hurtEnemy` (nach einem Treffer), `mineBlock`, `inventoryTick` (jeden Tick, nur Server), `finishUsingItem`, `releaseUsing`, `getUseDuration`.

```java beide/StabItem.java
public class StabItem extends Item {
	public StabItem(Properties props) { super(props); }

	@Override
	public InteractionResult use(Level level, Player player, InteractionHand hand) {
		ItemStack stack = player.getItemInHand(hand);
		if (level instanceof ServerLevel server) { // nur der Server verändert die Welt
			server.sendParticles(ParticleTypes.FLAME, player.getX(), player.getY() + 1, player.getZ(), 20, 0.5, 0.5, 0.5, 0.02);
			player.addEffect(new MobEffectInstance(MobEffects.SPEED, 100, 1)); // 100 Ticks = 5 Sekunden, Stufe II
			stack.hurtAndBreak(1, player, hand); // Haltbarkeit
			player.getCooldowns().addCooldown(stack, 40);
		}
		return InteractionResult.SUCCESS;
	}

	@Override
	public InteractionResult useOn(UseOnContext ctx) {
		Level level = ctx.getLevel();
		BlockPos pos = ctx.getClickedPos();
		if (!level.getBlockState(pos).is(Blocks.STONE)) return InteractionResult.PASS; // PASS: andere dürfen reagieren
		if (!level.isClientSide()) level.setBlockAndUpdate(pos, Blocks.GOLD_BLOCK.defaultBlockState());
		return InteractionResult.SUCCESS;
	}
}
```

Dazu gehören immer diese Dateien, sonst sieht man lila-schwarze Würfel oder rohe Namen:
- `assets/<id>/items/rubin.json`: `{"model":{"type":"minecraft:model","model":"<id>:item/rubin"}}`
- `assets/<id>/models/item/rubin.json`: `{"parent":"minecraft:item/generated","textures":{"layer0":"<id>:item/rubin"}}`, Werkzeuge mit `minecraft:item/handheld`
- `assets/<id>/textures/item/rubin.png`, 16x16. Mit `pixel_image` und `shapes` malen: erst große Flächen, dann hellere und dunklere Töne derselben Farbe für Licht (oben links) und Schatten, zuletzt `outline` in einem sehr dunklen Ton. Werkzeuge liegen schräg, Griff unten links, Spitze oben rechts. Blöcke füllen das ganze Bild, `noise` mit drei ähnlichen Grautönen ergibt Stein
- `assets/<id>/lang/en_us.json` und `de_de.json`: `{"item.<id>.rubin":"Rubin"}`

ältere:
- 1.21.11: `Item.use`, `ResourceKey.create` wie heute, aber `ResourceLocation` heißt erst seit dieser Version `Identifier`
- 1.21.1: kein `setId`, `new Item(new Item.Properties())` genügt; `Item.use` gibt `InteractionResultHolder` zurück, `hurtAndBreak` will einen `EquipmentSlot`; die Datei unter `assets/<id>/items/` gibt es erst ab 1.21.4, vorher zählt allein `models/item/`
- 1.20.1: Daten im Stapel stehen in NBT (`ItemStack.getOrCreateTag`) statt in Komponenten; `new ResourceLocation(id, name)` statt `fromNamespaceAndPath`
- 1.16.5: Reiter über `Item.Properties.tab` mit `CreativeModeTab`
- 1.12.2: `Item.setRegistryName`, `Item.setTranslationKey`, `Item.setCreativeTab`, Rechtsklick ist `Item.onItemRightClick`, auf Block `Item.onItemUse`
