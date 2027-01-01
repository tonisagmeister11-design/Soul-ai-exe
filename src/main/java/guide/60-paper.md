# Paper-Plugins: Aufbau, Ereignisse, Zeitgeber
für: paper
kern: ja
wörter: plugin paper spigot bukkit server ereignis event listener scheduler aufgabe timer folia permission rechte beitreten join spieler
Ein Plugin läuft nur auf dem Server. Spieler brauchen nichts zu installieren, dafür sind keine neuen Blöcke, Gegenstände oder Modelle möglich. Man verkleidet vorhandene: normaler Gegenstand mit Name, Beschreibung, Verzauberungsglanz und eigenen Daten. Ein Ressourcenpaket kann ihm über `ItemMeta.setItemModel` ein eigenes Aussehen geben.

`src/main/resources/plugin.yml`: `name`, `version`, `main` (volle Klasse), `api-version: '26.4'`, `permissions`. Befehle werden im Code angemeldet, nicht hier.

```java paper/Beispiel.java
public final class Beispiel extends JavaPlugin {
	@Override
	public void onEnable() {
		saveDefaultConfig(); // kopiert config.yml aus der JAR, wenn sie noch fehlt
		getServer().getPluginManager().registerEvents(new Ereignisse(this), this);
		getServer().getPluginManager().registerEvents(new MenueKlicks(this), this);
		Zauberstab.rezept(this);
		registerCommand("menue", "Öffnet das Menü", new MenueBefehl(this));
		Befehle.anmelden(this);
	}

	@Override public void onDisable() { /* hier speichern, was noch offen ist */ }
}
```

```java paper/Ereignisse.java
public final class Ereignisse implements Listener {
	private final Beispiel plugin;

	public Ereignisse(Beispiel plugin) { this.plugin = plugin; }

	@EventHandler
	public void beimBetreten(PlayerJoinEvent e) { e.joinMessage(Component.text(e.getPlayer().getName() + " ist da!", NamedTextColor.GOLD)); }

	/** HIGH läuft nach NORMAL. ignoreCancelled: von anderen Plugins abgebrochene Ereignisse überspringen. */
	@EventHandler(priority = EventPriority.HIGH, ignoreCancelled = true)
	public void beimTreffer(EntityDamageByEntityEvent e) {
		if (!(e.getDamager() instanceof Player spieler) || !(e.getEntity() instanceof LivingEntity ziel)) return;
		if (!Zauberstab.istEiner(plugin, spieler.getInventory().getItemInMainHand())) return;
		e.setDamage(e.getDamage() + 4);
		ziel.setFireTicks(60); // 20 Ticks sind 1 Sekunde
		ziel.addPotionEffect(new PotionEffect(PotionEffectType.SLOWNESS, 100, 1));
		ziel.getWorld().spawnParticle(Particle.FLAME, ziel.getEyeLocation(), 20, 0.3, 0.3, 0.3, 0.02);
	}

	/** Kommt für beide Hände: nur die Haupthand behandeln, sonst passiert alles doppelt. */
	@EventHandler
	public void beimKlick(PlayerInteractEvent e) {
		if (e.getHand() != EquipmentSlot.HAND || !e.getAction().isRightClick() || !Zauberstab.istEiner(plugin, e.getItem())) return;
		e.setCancelled(true);
		Player p = e.getPlayer();
		if (p.hasCooldown(Material.BLAZE_ROD)) return;
		p.setCooldown(Material.BLAZE_ROD, 40);
		p.launchProjectile(SmallFireball.class, p.getEyeLocation().getDirection().multiply(1.5));
	}
}
```

Zeitgeber: `getServer().getScheduler().runTaskLater(plugin, () -> {…}, 20)` einmal nach 1 Sekunde, `runTaskTimer(plugin, aufgabe -> { if (fertig) aufgabe.cancel(); }, 0, 20)` immer wieder, `runTaskAsynchronously` für Dateien, Datenbank und Internet. Die Welt, Spieler und Wesen nur auf dem Haupt-Thread anfassen: aus einer Nebenaufgabe mit `runTask` zurückspringen. Läuft der Server mit Folia, stattdessen `entity.getScheduler()` und `getServer().getRegionScheduler()` benutzen.

Texte sind Adventure-Komponenten: `Component.text("Hallo", NamedTextColor.RED)`, `MiniMessage.miniMessage().deserialize("<gradient:red:gold>Hallo</gradient>")`, `player.sendMessage`, `player.sendActionBar`, `player.showTitle(Title.title(oben, unten))`.
Wichtige Ereignisse: `BlockBreakEvent`, `BlockPlaceEvent`, `EntityDeathEvent` mit `getDrops`, `PlayerDeathEvent`, `PlayerRespawnEvent`, `PlayerMoveEvent` (sehr oft, schnell aussteigen), `AsyncChatEvent` (fremder Thread), `CreatureSpawnEvent`, `InventoryClickEvent`, `PlayerQuitEvent`.

ältere:
- 1.20.1: `PotionEffectType.SLOW` statt `SLOWNESS`, `Attribute.GENERIC_MAX_HEALTH` statt `MAX_HEALTH`, kein `registerCommand`
- 1.16.5: Spigot-Texte als `String` mit Farbzeichen §, `PlayerJoinEvent.setJoinMessage`, `AsyncPlayerChatEvent`, Java 8 oder 11
- 1.12.2: `Material` mit Datenwerten (`Material.INK_SACK` mit 4 ist Lapis), keine `NamespacedKey`-Daten; ab 1.13 eigene Namen je Gegenstand und `api-version` in der plugin.yml
- 1.8.8: kein `getItemInMainHand`, nur `getItemInHand`; `Sound`-Namen anders (`LEVEL_UP`), nur eine Hand
