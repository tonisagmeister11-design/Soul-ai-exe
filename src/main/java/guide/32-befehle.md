# Befehle
für: fabric neoforge
wörter: befehl command kommando brigadier argument slash op rechte vorschlag
Befehle werden mit Brigadier als Baum gebaut: `literal` ist ein festes Wort, `argument` ein Wert, `executes` der Code. Zahl zurückgeben, 1 heißt erfolgreich.

```java beide/HeilBefehl.java
public class HeilBefehl {
	private static final SimpleCommandExceptionType VOLL = new SimpleCommandExceptionType(Component.literal("Schon volle Herzen."));

	/** /heile, /heile <spieler>, /heile <spieler> <herzen> */
	public static void anmelden(CommandDispatcher<CommandSourceStack> dispatcher) {
		dispatcher.register(Commands.literal("heile")
			.requires(Commands.hasPermission(new PermissionCheck.Require(Permissions.COMMANDS_GAMEMASTER))) // früher Stufe 2
			.executes(ctx -> heilen(ctx.getSource(), List.of(ctx.getSource().getPlayerOrException()), 20))
			.then(Commands.argument("spieler", EntityArgument.players())
				.executes(ctx -> heilen(ctx.getSource(), EntityArgument.getPlayers(ctx, "spieler"), 20))
				.then(Commands.argument("herzen", IntegerArgumentType.integer(1, 100))
					.executes(ctx -> heilen(ctx.getSource(), EntityArgument.getPlayers(ctx, "spieler"), IntegerArgumentType.getInteger(ctx, "herzen"))))));
	}

	private static int heilen(CommandSourceStack quelle, Collection<ServerPlayer> spieler, int herzen) throws CommandSyntaxException {
		if (spieler.stream().allMatch(p -> p.getHealth() >= p.getMaxHealth())) throw VOLL.create(); // rote Fehlermeldung
		spieler.forEach(p -> p.heal(herzen * 2));
		quelle.sendSuccess(() -> Component.literal(spieler.size() + " Spieler geheilt"), true); // true: auch an andere Operatoren
		return spieler.size();
	}
}
```

```java fabric/Befehle.java
public class Befehle {
	public static void init() { CommandRegistrationCallback.EVENT.register((dispatcher, registries, umgebung) -> HeilBefehl.anmelden(dispatcher)); }
}
```

Argumente: `StringArgumentType.word()`, `.string()` in Anführungszeichen, `.greedyString()` Rest der Zeile, `BoolArgumentType.bool()`, `BlockPosArgument.blockPos()` mit `getLoadedBlockPos`, `EntityArgument.entity()`, `ItemArgument.item(registries)`, `IdentifierArgument.id()`, `ResourceArgument.resource(registries, Registries.ENCHANTMENT)`. Vorschläge: `.suggests((ctx, b) -> SharedSuggestionProvider.suggest(List.of("a", "b"), b))`.
Einen Befehl aus dem Code ausführen: `server.getCommands().performPrefixedCommand(server.createCommandSourceStack(), "time set day")`.

ältere:
- 1.21.10: `.requires(s -> s.hasPermission(2))` mit `CommandSourceStack.hasPermission`
- 1.19.4: `CommandSourceStack.sendSuccess(Component, boolean)` ohne Lambda
- 1.12.2: `CommandBase` mit `CommandBase.execute`, `CommandBase.getName`, `CommandBase.getUsage`, angemeldet in `FMLServerStartingEvent`; vor 1.13 gibt es kein Brigadier
