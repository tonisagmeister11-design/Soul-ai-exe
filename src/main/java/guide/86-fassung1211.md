# Minecraft 1.21.1: Gegenstände, Blöcke, Wesen (Fabric und NeoForge)
für: fabric neoforge
kern: ja
version: 1.21.1 (1.20.5 bis 1.21.1)
wörter: 1211 gegenstand item block schwert werkzeug registrieren komponente wesen mob kreativ rezept beute tier gegner textur modell schaden feuer
Java 21, Mojangs Namen. Gegenüber heute anders: kein `setId` in den Eigenschaften, `ResourceLocation.fromNamespaceAndPath` statt `Identifier`, Stufen als `Tier`, Rechtsklick gibt `InteractionResultHolder` zurück, Modelle ohne `assets/<mod>/items/`. Daten an Gegenständen sind schon Komponenten, NBT am `ItemStack` gibt es nicht mehr.

```java fabric/Beispiel.java
public class Beispiel implements ModInitializer {
	public static final String MOD_ID = "beispiel";
	public static ResourceLocation id(String name) { return ResourceLocation.fromNamespaceAndPath(MOD_ID, name); }

	@Override public void onInitialize() {
		ModItems.init(); ModBlockEntities.init(); ModEntities.init(); Netz.init();
		ServerLivingEntityEvents.ALLOW_DAMAGE.register((wesen, quelle, menge) -> !(quelle.is(DamageTypeTags.IS_FALL) && wesen.getMainHandItem().is(ModItems.RUBIN)));
	}
}
```

```java fabric/ModItems.java
public class ModItems {
	public static final DataComponentType<Integer> TREFFER = Registry.register(BuiltInRegistries.DATA_COMPONENT_TYPE, Beispiel.id("treffer"), DataComponentType.<Integer>builder().persistent(Codec.INT).networkSynchronized(ByteBufCodecs.VAR_INT).build());
	public static final Item RUBIN = item("rubin", new Item(new Item.Properties()));
	public static final Item SCHWERT = item("rubinschwert", new RubinSchwert(RubinStufe.RUBIN, new Item.Properties().attributes(SwordItem.createAttributes(RubinStufe.RUBIN, 3, -2.4f))));
	public static final Block RUBINBLOCK = block("rubinblock", new Block(BlockBehaviour.Properties.of().mapColor(MapColor.COLOR_RED).strength(5, 6).sound(SoundType.METAL).requiresCorrectToolForDrops()));
	public static final Block SCHMELZER = block("schmelzer", new SchmelzerBlock(BlockBehaviour.Properties.ofFullCopy(Blocks.FURNACE)));

	static Item item(String n, Item i) { return Registry.register(BuiltInRegistries.ITEM, Beispiel.id(n), i); }
	static Block block(String n, Block b) { item(n, new BlockItem(b, new Item.Properties())); return Registry.register(BuiltInRegistries.BLOCK, Beispiel.id(n), b); }
	static void init() {
		Registry.register(BuiltInRegistries.CREATIVE_MODE_TAB, Beispiel.id("tab"), FabricItemGroup.builder().title(Component.translatable("itemGroup.beispiel")).icon(() -> new ItemStack(RUBIN)).displayItems((p, out) -> { out.accept(RUBIN); out.accept(SCHWERT); out.accept(RUBINBLOCK); out.accept(SCHMELZER); }).build());
	}
}
```

```java neoforge/Beispiel.java
@Mod(Beispiel.MOD_ID)
public class Beispiel {
	public static final String MOD_ID = "beispiel";
	public static ResourceLocation id(String name) { return ResourceLocation.fromNamespaceAndPath(MOD_ID, name); }

	public Beispiel(IEventBus modBus, ModContainer container) {
		for (DeferredRegister<?> r : List.of(ModItems.ITEMS, ModItems.BLOCKS, ModItems.DATEN, ModItems.TABS, ModBlockEntities.TYPEN, ModBlockEntities.MENUS, ModEntities.TYPEN)) r.register(modBus);
		modBus.addListener(Netz::init);
		modBus.addListener((EntityAttributeCreationEvent e) -> e.put(ModEntities.WAECHTER.get(), Waechter.werte().build()));
		modBus.addListener((RegisterCapabilitiesEvent e) -> e.registerBlockEntity(Capabilities.ItemHandler.BLOCK, ModBlockEntities.SCHMELZER.get(), (t, seite) -> new InvWrapper(t.lager)));
		NeoForge.EVENT_BUS.addListener((LivingIncomingDamageEvent e) -> { if (e.getSource().is(DamageTypeTags.IS_FALL) && e.getEntity().getMainHandItem().is(ModItems.RUBIN.get())) e.setCanceled(true); });
	}
}
```

```java neoforge/ModItems.java
public class ModItems {
	public static final DeferredRegister.Items ITEMS = DeferredRegister.createItems(Beispiel.MOD_ID);
	public static final DeferredRegister.Blocks BLOCKS = DeferredRegister.createBlocks(Beispiel.MOD_ID);
	public static final DeferredRegister.DataComponents DATEN = DeferredRegister.createDataComponents(Registries.DATA_COMPONENT_TYPE, Beispiel.MOD_ID);
	public static final DeferredRegister<CreativeModeTab> TABS = DeferredRegister.create(Registries.CREATIVE_MODE_TAB, Beispiel.MOD_ID);

	public static final Supplier<DataComponentType<Integer>> TREFFER = DATEN.registerComponentType("treffer", b -> b.persistent(Codec.INT).networkSynchronized(ByteBufCodecs.VAR_INT));
	public static final DeferredItem<Item> RUBIN = ITEMS.registerSimpleItem("rubin");
	public static final DeferredItem<Item> SCHWERT = ITEMS.register("rubinschwert", () -> new RubinSchwert(RubinStufe.RUBIN, new Item.Properties().attributes(SwordItem.createAttributes(RubinStufe.RUBIN, 3, -2.4f))));
	public static final DeferredBlock<Block> RUBINBLOCK = block("rubinblock", () -> new Block(BlockBehaviour.Properties.of().mapColor(MapColor.COLOR_RED).strength(5, 6).sound(SoundType.METAL).requiresCorrectToolForDrops()));
	public static final DeferredBlock<Block> SCHMELZER = block("schmelzer", () -> new SchmelzerBlock(BlockBehaviour.Properties.ofFullCopy(Blocks.FURNACE)));
	public static final Supplier<CreativeModeTab> TAB = TABS.register("tab", () -> CreativeModeTab.builder().title(Component.translatable("itemGroup.beispiel")).icon(() -> new ItemStack(RUBIN.get())).displayItems((p, out) -> ITEMS.getEntries().forEach(i -> out.accept(i.get()))).build());

	static DeferredBlock<Block> block(String n, Supplier<Block> s) { DeferredBlock<Block> b = BLOCKS.register(n, s); ITEMS.registerSimpleBlockItem(b); return b; }
}
```

```java beide/RubinStufe.java
public enum RubinStufe implements Tier {
	RUBIN;
	@Override public int getUses() { return 1200; }
	@Override public float getSpeed() { return 9; }
	@Override public float getAttackDamageBonus() { return 4; }
	@Override public int getEnchantmentValue() { return 18; }
	@Override public TagKey<Block> getIncorrectBlocksForDrops() { return BlockTags.INCORRECT_FOR_DIAMOND_TOOL; }
	@Override public Ingredient getRepairIngredient() { return Ingredient.of(ModItems.RUBIN); }
}
```

```java beide/RubinSchwert.java
public class RubinSchwert extends SwordItem {
	public RubinSchwert(Tier t, Properties p) { super(t, p); }

	@Override public boolean hurtEnemy(ItemStack stack, LivingEntity ziel, LivingEntity von) {
		ziel.igniteForSeconds(4);
		stack.update(ModItems.TREFFER, 0, n -> n + 1);
		return true;
	}
	@Override public InteractionResultHolder<ItemStack> use(Level level, Player spieler, InteractionHand hand) {
		ItemStack stack = spieler.getItemInHand(hand);
		if (!level.isClientSide) {
			spieler.addEffect(new MobEffectInstance(MobEffects.MOVEMENT_SPEED, 100, 1));
			spieler.getCooldowns().addCooldown(this, 200);
			stack.hurtAndBreak(5, spieler, LivingEntity.getSlotForHand(hand));
		}
		return InteractionResultHolder.sidedSuccess(stack, level.isClientSide);
	}
	@Override public void appendHoverText(ItemStack stack, TooltipContext c, List<Component> text, TooltipFlag flag) { text.add(Component.translatable("item.beispiel.rubinschwert.treffer", stack.getOrDefault(ModItems.TREFFER, 0))); }
}
```

```java fabric/ModEntities.java
public class ModEntities {
	public static final EntityType<Waechter> WAECHTER = Registry.register(BuiltInRegistries.ENTITY_TYPE, Beispiel.id("waechter"), EntityType.Builder.of(Waechter::new, MobCategory.MONSTER).sized(0.6f, 1.95f).build("waechter"));
	static void init() { FabricDefaultAttributeRegistry.register(WAECHTER, Waechter.werte()); }
}
```

```java neoforge/ModEntities.java
public class ModEntities {
	public static final DeferredRegister<EntityType<?>> TYPEN = DeferredRegister.create(Registries.ENTITY_TYPE, Beispiel.MOD_ID);
	public static final Supplier<EntityType<Waechter>> WAECHTER = TYPEN.register("waechter", () -> EntityType.Builder.of(Waechter::new, MobCategory.MONSTER).sized(0.6f, 1.95f).build("waechter"));
}
```

```java beide/Waechter.java
public class Waechter extends Monster {
	public Waechter(EntityType<? extends Waechter> t, Level l) { super(t, l); }
	static AttributeSupplier.Builder werte() { return Monster.createMonsterAttributes().add(Attributes.MAX_HEALTH, 40).add(Attributes.MOVEMENT_SPEED, 0.27).add(Attributes.ATTACK_DAMAGE, 6); }
	@Override protected void registerGoals() {
		goalSelector.addGoal(0, new FloatGoal(this));
		goalSelector.addGoal(2, new MeleeAttackGoal(this, 1, false));
		goalSelector.addGoal(5, new WaterAvoidingRandomStrollGoal(this, 0.8));
		targetSelector.addGoal(1, new HurtByTargetGoal(this));
		targetSelector.addGoal(2, new NearestAttackableTargetGoal<>(this, Player.class, true));
	}
}
```

```java beide/WaechterRenderer.java
public class WaechterRenderer extends HumanoidMobRenderer<Waechter, HumanoidModel<Waechter>> {
	public WaechterRenderer(EntityRendererProvider.Context c) { super(c, new HumanoidModel<>(c.bakeLayer(ModelLayers.ZOMBIE)), 0.5f); }
	@Override public ResourceLocation getTextureLocation(Waechter w) { return Beispiel.id("textures/entity/waechter.png"); }
}
```

Dateien (ab 1.21 Ordner in der Einzahl):
- `data/beispiel/recipe/rubinschwert.json`: `{"type":"minecraft:crafting_shaped","category":"equipment","pattern":["R","R","S"],"key":{"R":{"item":"beispiel:rubin"},"S":{"item":"minecraft:stick"}},"result":{"id":"beispiel:rubinschwert","count":1}}`
- `data/beispiel/loot_table/blocks/rubinblock.json`: `{"type":"minecraft:block","pools":[{"rolls":1,"entries":[{"type":"minecraft:item","name":"beispiel:rubinblock"}],"conditions":[{"condition":"minecraft:survives_explosion"}]}]}`
- `data/minecraft/tags/block/mineable/pickaxe.json`, `assets/beispiel/models/item/rubin.json`, `assets/beispiel/blockstates/rubinblock.json`

ältere:
- 1.20.6: `new ResourceLocation(mod, name)` statt `ResourceLocation.fromNamespaceAndPath`; Ordner in der Mehrzahl (`recipes`, `loot_tables`, `tags/blocks`)
