# Paper: eigene Gegenstände, Rezepte, Daten speichern
für: paper
wörter: speichern daten config pdc persistentdatacontainer namespacedkey gegenstand item rezept datei sqlite spielerdaten geld konto punkte
Eigene Gegenstände erkennt man an unsichtbaren Daten (`PersistentDataContainer`), nie am Namen: den kann jeder im Amboss vergeben.

```java paper/Zauberstab.java
public final class Zauberstab {
	private static NamespacedKey schluessel(Plugin plugin) { return new NamespacedKey(plugin, "zauberstab"); }

	public static ItemStack neu(Plugin plugin) {
		ItemStack stab = ItemStack.of(Material.BLAZE_ROD);
		stab.editMeta(m -> {
			m.customName(Component.text("Feuerstab", NamedTextColor.RED).decoration(TextDecoration.ITALIC, false));
			m.lore(List.of(Component.text("Rechtsklick: Feuerball", NamedTextColor.GRAY)));
			m.setEnchantmentGlintOverride(true);
			m.setMaxStackSize(1);
			m.getPersistentDataContainer().set(schluessel(plugin), PersistentDataType.INTEGER, 1); // 1: Stufe
		});
		return stab;
	}

	public static boolean istEiner(Plugin plugin, ItemStack stack) { return stack != null && !stack.isEmpty() && stack.getPersistentDataContainer().has(schluessel(plugin)); }

	public static void rezept(Plugin plugin) {
		ShapedRecipe r = new ShapedRecipe(schluessel(plugin), neu(plugin));
		r.shape(" D ", " B ", " B ");
		r.setIngredient('D', Material.DIAMOND);
		r.setIngredient('B', Material.BLAZE_ROD);
		plugin.getServer().addRecipe(r);
	}
}
```

```java paper/Punkte.java
/** Zahlen je Spieler: am Spieler selbst gespeichert, keine eigene Datei nötig. */
public final class Punkte {
	private final NamespacedKey schluessel;

	public Punkte(Plugin plugin) { schluessel = new NamespacedKey(plugin, "punkte"); }

	public int lesen(Player p) { return p.getPersistentDataContainer().getOrDefault(schluessel, PersistentDataType.INTEGER, 0); }
	public void geben(Player p, int n) { p.getPersistentDataContainer().set(schluessel, PersistentDataType.INTEGER, lesen(p) + n); }
}
```

Dasselbe `getPersistentDataContainer()` haben Spieler, Wesen, Chunks, Welten und Block-Entities (`TileState`, danach `update()`).
Einstellungen: `config.yml` in `src/main/resources`, lesen mit `getConfig().getInt("schaden", 4)`, neu laden mit `reloadConfig()`. Eigene Dateien: `YamlConfiguration.loadConfiguration(new File(getDataFolder(), "daten.yml"))`, speichern mit `save`, am besten in einer Nebenaufgabe. Viele Spieler oder Ranglisten: SQLite, der Treiber ist bei Paper schon dabei (`jdbc:sqlite:plugins/Beispiel/daten.db`), nie auf dem Haupt-Thread abfragen.

ältere:
- 1.20.1: Glanz mit `ItemMeta.addEnchant` und `ItemFlag.HIDE_ENCHANTS` statt `setEnchantmentGlintOverride`, Daten nur über `ItemMeta.getPersistentDataContainer`
- 1.13.2: `CustomItemTagContainer` statt `PersistentDataContainer` (den gibt es ab 1.14)
