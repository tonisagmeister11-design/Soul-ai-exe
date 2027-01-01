# So arbeitest du an einer Mod
für: fabric neoforge forge paper
kern: ja
wörter: grundlagen vorgehen anfang start ablauf
Arbeite in dieser Reihenfolge, dann klappt es:
1. Version und Lader festlegen (Fabric, NeoForge, Forge oder Paper). Sagt der Nutzer nichts: Fabric und die neueste Version. Für 1.12.2 und älter gibt es nur Forge (`kind: forge`). Projekt mit `java_project` anlegen, nie von Hand.
2. Zu jedem Teil zuerst `minecraft_guide` lesen (zum Beispiel „Block mit Inventar“), dann Klassen und Methoden mit `java_api` prüfen. Dateien des Spiels (Rezepte, Modelle, Beute) zeigt `minecraft_lookup`. Dein eigenes Gedächtnis kennt meist alte Namen.
3. Kleine Schritte: eine Sache schreiben, `java_build`, Fehler beheben, dann die nächste. Soll etwas repariert werden: zuerst `java_build`, dann nur ändern, was er meldet, und nichts neu schreiben, was schon geht.
4. Zu jedem Gegenstand und Block gehören Dateien: Modell, Textur (`pixel_image`, am leichtesten mit `shapes`), Name in `lang/en_us.json` und `de_de.json`, bei Blöcken auch Blockstate, Beute und Werkzeug-Tag. Fehlt eine, sieht man lila-schwarz oder der Block lässt nichts fallen.
5. Zum Schluss mit `java_build` prüfen, dass die JAR entsteht, und dem Nutzer sagen, wo sie liegt und wohin sie gehört (`.minecraft/mods`, bei Paper `plugins`).

Fünf Regeln, die fast alle Fehler verhindern:
- Der Server entscheidet, der Client zeigt an. Welt, Inventar, Schaden und Beute nur ändern, wenn `!level.isClientSide()`. Zeichnen, Tasten und Bildschirme nur im Client-Teil.
- Alles, was es im Spiel gibt, wird beim Start einmal in einem Register angemeldet, unter `modid:name` (nur a-z, 0-9, `_`, `-`, `/`).
- `Item`, `Block` und `EntityType` gibt es je einmal. Daten der einzelnen Stücke liegen in Komponenten (`ItemStack`), im `BlockState`, in der Block-Entity oder im Wesen.
- 20 Ticks sind eine Sekunde. Nichts darf den Tick aufhalten: kein `Thread.sleep`, keine Downloads, keine riesigen Schleifen.
- Was sich als Datei beschreiben lässt (Rezept, Beute, Tag, Erz, Fortschritt), kommt als JSON in `src/main/resources/data/<modid>/`, nicht in Code.
