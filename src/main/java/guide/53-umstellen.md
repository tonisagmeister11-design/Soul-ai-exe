# Auf eine andere Minecraft-Version umstellen
für: fabric neoforge forge paper
wörter: umstellen umsteigen update aktualisieren portieren port neue neueste neuesten version versionen draußen erschienen anpassen upgrade migrieren
1. `minecraft_upgrade` mit `check_only` sagt, ob es für diesen Lader schon etwas Neues gibt. Der Lader ist oft ein paar Tage nach dem Spiel so weit, NeoForge und Paper haben dann erst Testfassungen.
2. `minecraft_upgrade` stellt Baudateien, Java-Version, umgezogene Klassen und Ordner um und zeigt, was sich an den benutzten Klassen und Dateien geändert hat. „vielleicht“ heißt: gleiche Parameter, neuer Name, kurz mit `java_api` prüfen.
3. Zuerst alles ändern, was die Liste nennt, dann `java_build`. Die Fehler von oben nach unten beheben: einer zieht oft viele nach sich. Nach jeder Runde neu bauen.
4. Ressourcen kompilieren nicht mit. Ob Rezepte, Beute, Erze und Modelle noch stimmen, zeigt erst `java_build` mit `server`: auf „Failed to load“, „Couldn't parse“ und „Unknown“ achten.
5. Zum Schluss Mixins prüfen: falsche Ziele fallen erst beim Start auf.

Von 1.12.2 oder älter nach heute ist es ein Neuschreiben: neues Projekt mit `java_project`, dann eine Klasse nach der anderen übertragen, zuerst Gegenstände und Blöcke, dann Block-Entities, Wesen, Welt.
Mehrere Versionen zugleich: je Version ein eigener Git-Zweig. Eine JAR für viele Versionen geht nur, wenn die benutzten Klassen in allen gleich sind.

Große Umbrüche, bei denen viel zu tun ist: 1.13 (Zahlen-IDs weg), 1.17 (Java 16), 1.20.5 (Komponenten statt NBT am Gegenstand), 1.21.2 (`InteractionResult`, Essen, `setId`), 1.21.5 (Werkzeuge ohne eigene Klassen), 1.21.9 (Rendern in zwei Schritten), 1.21.11 (`Identifier`), 26.1 (Java 25, das Spiel ist lesbar, Yarn gibt es nicht mehr), 26.4 (Dateiformate von Beute und Erzen, Argumente von Befehlen).
