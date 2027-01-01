# Paper: Menüs aus Kisten
für: paper
wörter: menü gui inventar kiste shop klick auswahl inventoryholder fenster laden kaufen
Das Fenster ist eine Kiste mit 9 bis 54 Plätzen. Der eigene `InventoryHolder` erkennt es wieder, niemals am Titel erkennen.

```java paper/Menue.java
public final class Menue implements InventoryHolder {
	private final Inventory fenster;

	public Menue(Beispiel plugin) {
		fenster = plugin.getServer().createInventory(this, 27, Component.text("Auswahl"));
		ItemStack rand = ItemStack.of(Material.GRAY_STAINED_GLASS_PANE);
		rand.editMeta(m -> m.setHideTooltip(true));
		for (int i = 0; i < 27; i++) fenster.setItem(i, rand);
		fenster.setItem(11, knopf(Material.BLAZE_ROD, "Zauberstab"));
		fenster.setItem(15, knopf(Material.GOLDEN_APPLE, "Heilen"));
	}

	private static ItemStack knopf(Material material, String name) {
		ItemStack i = ItemStack.of(material);
		i.editMeta(m -> m.customName(Component.text(name, NamedTextColor.YELLOW).decoration(TextDecoration.ITALIC, false)));
		return i;
	}

	@Override public Inventory getInventory() { return fenster; }
}
```

```java paper/MenueKlicks.java
public final class MenueKlicks implements Listener {
	private final Beispiel plugin;

	public MenueKlicks(Beispiel plugin) { this.plugin = plugin; }

	@EventHandler
	public void klick(InventoryClickEvent e) {
		if (!(e.getInventory().getHolder(false) instanceof Menue)) return;
		e.setCancelled(true); // auch bei Umschalt-Klick und Zifferntasten kann nichts herausgenommen werden
		if (e.getClickedInventory() != e.getInventory() || !(e.getWhoClicked() instanceof Player p)) return;
		switch (e.getSlot()) {
			case 11 -> p.give(Zauberstab.neu(plugin));
			case 15 -> p.setHealth(p.getAttribute(Attribute.MAX_HEALTH).getValue());
			default -> { return; }
		}
		p.playSound(p, Sound.UI_BUTTON_CLICK, 1, 1);
		plugin.getServer().getScheduler().runTask(plugin, () -> p.closeInventory()); // nicht mitten im Klick schließen
	}

	@EventHandler public void ziehen(InventoryDragEvent e) { if (e.getInventory().getHolder(false) instanceof Menue) e.setCancelled(true); }
}
```

`MenueKlicks` wie jeden Listener mit `registerEvents` anmelden.

ältere:
- 1.20.1: `getHolder()` ohne Parameter, `new ItemStack(Material)`, Name mit `ItemMeta.displayName`
- 1.12.2: `Material.STAINED_GLASS_PANE` mit Datenwert 7, `ItemMeta.setDisplayName(String)`
