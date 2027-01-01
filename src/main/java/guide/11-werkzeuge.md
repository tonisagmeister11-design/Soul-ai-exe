# Schwerter, Werkzeuge und Rüstung
für: fabric neoforge
wörter: schwert sword spitzhacke pickaxe axt axe schaufel hacke speer werkzeug tool material rüstung armor helm brustplatte hose stiefel angriff schaden haltbarkeit reparieren tier waffe treffer hauen dolch hammer
Seit 1.21.5 gibt es keine Klassen `SwordItem`, `PickaxeItem` oder `ArmorItem` mehr, in 26.4 auch kein `AxeItem`, `ShovelItem` und `HoeItem`. Schwert, Werkzeug und Rüstung sind normale `Item`, die ihre Eigenschaften als Komponenten über `Item.Properties` bekommen. Eine Unterklasse brauchst du nur für besonderes Verhalten.

`ToolMaterial(nicht abbaubare Blöcke, Haltbarkeit, Abbautempo, Schadensbonus, Verzauberbarkeit, Reparatur-Tag)`. Zum Vergleich: Holz 59/2/0/15, Stein 131/4/1/5, Eisen 250/6/2/14, Diamant 1561/8/3/10, Gold 32/12/0/22, Netherit 2031/9/4/15. Schaden im Menü = 1 + Schadensbonus + erster Wert von `sword(...)`, Angriffstempo = 4 + zweiter Wert. Ein Diamantschwert ist `sword(DIAMOND, 3, -2.4F)`, Spitzhacke `(1, -2.8F)`, Axt `(5, -3)`.

```java fabric/ModTools.java
public class ModTools {
	public static final TagKey<Item> REPARATUR = TagKey.create(Registries.ITEM, Beispiel.id("rubin_reparatur"));
	public static final ToolMaterial RUBIN = new ToolMaterial(BlockTags.INCORRECT_FOR_DIAMOND_TOOL, 1800, 8.5F, 3.5F, 16, REPARATUR);
	public static final Item SCHWERT = ModItems.register("rubin_schwert", BrennSchwert::new, new Item.Properties().sword(RUBIN, 3, -2.4F));
	public static final Item SPITZHACKE = ModItems.register("rubin_spitzhacke", Item::new, new Item.Properties().pickaxe(RUBIN, 1, -2.8F));
	public static final Item AXT = ModItems.register("rubin_axt", Item::new, new Item.Properties().axe(RUBIN, 5, -3)); // ebenso shovel, hoe, spear; Rinde schälen und Acker machen geht damit von selbst

	// Rüstung: Aussehen steht in assets/<id>/equipment/rubin.json, Texturen in textures/entity/equipment/humanoid(_leggings)/rubin.png
	public static final ResourceKey<EquipmentAsset> AUSSEHEN = ResourceKey.create(EquipmentAssets.ROOT_ID, Beispiel.id("rubin"));
	public static final ArmorMaterial RUESTUNG = new ArmorMaterial(33, Map.of(ArmorType.HELMET, 3, ArmorType.CHESTPLATE, 8, ArmorType.LEGGINGS, 6, ArmorType.BOOTS, 3), 12, SoundEvents.ARMOR_EQUIP_DIAMOND, 2.0F, 0.0F, REPARATUR, AUSSEHEN);
	public static final Item HELM = ModItems.register("rubin_helm", Item::new, new Item.Properties().humanoidArmor(RUESTUNG, ArmorType.HELMET).durability(ArmorType.HELMET.getDurability(33)));

	public static void init() {}
}
```

```java neoforge/ModTools.java
public class ModTools {
	public static final TagKey<Item> REPARATUR = TagKey.create(Registries.ITEM, Beispiel.id("rubin_reparatur"));
	public static final ToolMaterial RUBIN = new ToolMaterial(BlockTags.INCORRECT_FOR_DIAMOND_TOOL, 1800, 8.5F, 3.5F, 16, REPARATUR);
	public static final DeferredItem<BrennSchwert> SCHWERT = ModItems.ITEMS.registerItem("rubin_schwert", BrennSchwert::new, p -> p.sword(RUBIN, 3, -2.4F));
	public static final DeferredItem<Item> SPITZHACKE = ModItems.ITEMS.registerSimpleItem("rubin_spitzhacke", p -> p.pickaxe(RUBIN, 1, -2.8F));
	public static final DeferredItem<Item> AXT = ModItems.ITEMS.registerSimpleItem("rubin_axt", p -> p.axe(RUBIN, 5, -3)); // ebenso shovel, hoe, spear

	// Rüstung: Aussehen steht in assets/<id>/equipment/rubin.json, Texturen in textures/entity/equipment/humanoid(_leggings)/rubin.png
	public static final ResourceKey<EquipmentAsset> AUSSEHEN = ResourceKey.create(EquipmentAssets.ROOT_ID, Beispiel.id("rubin"));
	public static final ArmorMaterial RUESTUNG = new ArmorMaterial(33, Map.of(ArmorType.HELMET, 3, ArmorType.CHESTPLATE, 8, ArmorType.LEGGINGS, 6, ArmorType.BOOTS, 3), 12, SoundEvents.ARMOR_EQUIP_DIAMOND, 2.0F, 0.0F, REPARATUR, AUSSEHEN);
	public static final DeferredItem<Item> HELM = ModItems.ITEMS.registerSimpleItem("rubin_helm", p -> p.humanoidArmor(RUESTUNG, ArmorType.HELMET).durability(ArmorType.HELMET.getDurability(33)));

	public static void init() {} // lädt die Klasse, bevor die Register schließen
}
```

```java beide/BrennSchwert.java
public class BrennSchwert extends Item {
	public BrennSchwert(Properties props) { super(props); }

	@Override
	public void hurtEnemy(ItemStack stack, LivingEntity target, LivingEntity attacker) { // läuft nur auf dem Server
		target.igniteForSeconds(5);
		super.hurtEnemy(stack, target, attacker);
	}
}
```

Dazu Tags, sonst lässt es sich nicht verzaubern: `data/minecraft/tags/item/swords.json` (`pickaxes`, `axes`, `head_armor` …) mit `{"values":["<id>:rubin_schwert"]}`, und der Reparatur-Tag. `assets/<id>/equipment/rubin.json`: `{"layers":{"humanoid":[{"texture":"<id>:rubin"}],"humanoid_leggings":[{"texture":"<id>:rubin"}]}}`.

ältere:
- 1.21.1: `SwordItem`, `PickaxeItem`, `ArmorItem` sind Klassen; Material ist das Interface `Tier`, Werte über `SwordItem.createAttributes`; `ArmorMaterial` ist ein angemeldeter record
- 1.20.1: `new SwordItem(Tier, int, float, Properties)`, `ArmorMaterial` ist ein Interface, Texturen unter `textures/models/armor/<name>_layer_1.png`; feuern mit `Entity.setSecondsOnFire`
- 1.12.2: `EnumHelper.addToolMaterial`, `ItemSword`, `ItemPickaxe`, `ItemArmor`, Treffer ist `Item.hitEntity`, feuern mit `Entity.setFire`
