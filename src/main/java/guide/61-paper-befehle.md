# Paper: Befehle mit Vorschlägen
für: paper
wörter: befehl command kommando brigadier argument vorschlag tab rechte permission basiccommand home sethome warp spawn
Kleine Befehle: `BasicCommand` und `registerCommand`. Mit Argumenten, die das Spiel selbst prüft und vorschlägt: Brigadier.

```java paper/MenueBefehl.java
public final class MenueBefehl implements BasicCommand {
	private final Beispiel plugin;

	public MenueBefehl(Beispiel plugin) { this.plugin = plugin; }

	@Override
	public void execute(CommandSourceStack quelle, String[] args) {
		if (quelle.getSender() instanceof Player p) p.openInventory(new Menue(plugin).getInventory());
		else quelle.getSender().sendRichMessage("<red>Nur für Spieler.");
	}

	@Override public Collection<String> suggest(CommandSourceStack quelle, String[] args) { return args.length <= 1 ? List.of("start", "hilfe") : List.of(); }
	@Override public String permission() { return "beispiel.menue"; } // in der plugin.yml unter permissions beschreiben
}
```

```java paper/Befehle.java
public final class Befehle {
	public static void anmelden(Beispiel plugin) {
		plugin.getLifecycleManager().registerEventHandler(LifecycleEvents.COMMANDS, e -> e.registrar().register(
			Commands.literal("stab")
				.requires(q -> q.getSender().hasPermission("beispiel.stab"))
				.then(Commands.argument("spieler", ArgumentTypes.player())
					.executes(ctx -> geben(plugin, ctx, 1))
					.then(Commands.argument("anzahl", IntegerArgumentType.integer(1, 64))
						.executes(ctx -> geben(plugin, ctx, IntegerArgumentType.getInteger(ctx, "anzahl")))))
				.build(), "Gibt einen Zauberstab"));
	}

	private static int geben(Beispiel plugin, CommandContext<CommandSourceStack> ctx, int anzahl) throws CommandSyntaxException {
		Player ziel = ctx.getArgument("spieler", PlayerSelectorArgumentResolver.class).resolve(ctx.getSource()).getFirst();
		for (int i = 0; i < anzahl; i++) ziel.give(Zauberstab.neu(plugin)); // was nicht passt, fällt auf den Boden
		ctx.getSource().getSender().sendRichMessage("<green>" + anzahl + " Stück an " + ziel.getName());
		return 1; // 1 heißt erfolgreich
	}
}
```

ältere:
- 1.20.1: `commands:` in der plugin.yml und `getCommand("name").setExecutor(…)` mit `CommandExecutor.onCommand` und `TabCompleter.onTabComplete`; Brigadier erst ab 1.20.6
