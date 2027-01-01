# Testen und Fehler suchen
für: fabric neoforge forge paper
wörter: test testen junit gametest prüfen fehler suchen debug log absturz crash crashreport server starten ausprobieren
Vom schnellsten zum gründlichsten:
1. `java_build` mit `build`: findet falsche Namen und Typen.
2. `java_build` mit `test`: eigene JUnit-Tests für reine Rechnungen (Schadensformel, Codec hin und zurück).
3. `java_build` mit `server`: startet den echten Server, lädt alle Dateien und führt Befehle aus, zum Beispiel `["give @a <id>:rubin","place feature <id>:rubinerz","loot spawn 0 64 0 loot <id>:blocks/rubin_erz"]`. Findet kaputte JSON-Dateien, fehlende Anmeldung, falsche Mixins.
4. `java_build` mit `client`: öffnet das Spiel. Nur hier sieht man Modelle, Texturen und Bildschirme. Den Nutzer bitten, kurz hinzusehen.

Mit dem Spiel testen, ohne es zu starten (Fabric): `testImplementation "net.fabricmc:fabric-loader-junit:${project.loader_version}"` und `test { useJUnitPlatform() }` in `build.gradle`. Im Test zuerst `SharedConstants.tryDetectVersion(); Bootstrap.bootStrap();`, danach gibt es Register, Items und Codecs.

**Absturz lesen**: Datei in `crash-reports/` oder `logs/latest.log`. Von oben die erste `Caused by:`-Zeile suchen, darunter die erste Zeile mit dem eigenen Paket: dort liegt der Fehler. Häufige Meldungen:
- `Registry Object not present` oder `Trying to access unbound value`: bei NeoForge zu früh `.get()` gerufen, zum Beispiel in einem statischen Feld.
- `Item id not set` / `Block id not set`: `setId` fehlt in den Properties.
- `Cannot get property … as it does not exist in Block`: Zustand fehlt in `createBlockStateDefinition`, oder Properties mit `ofFullCopy` von einem Block kopiert, der diesen Zustand hat (Ofen, Lampe).
- `Failed to load registries due to errors`: eine JSON-Datei ist falsch. Darüber steht, welche und welches Feld.
- `Unbound values in registry`: eine Datei verweist auf etwas, das es nicht gibt (Tippfehler in der ID).
- `Missing tag`: eine verlangte Tag-Datei fehlt.
- `Invalid argument type`: Befehl mit Argument aus `com.mojang.brigadier` statt `net.minecraft.commands.arguments`.
- `ClassNotFoundException: net/minecraft/client/…` auf dem Server: Client-Klasse in gemeinsamem Code.
- `NoSuchMethodError`, `NoClassDefFoundError`: Mod für eine andere Version gebaut oder Abhängigkeit fehlt.
- `Mixin apply failed`: Ziel heißt in dieser Version anders, mit `java_api` nachsehen.
- `ConcurrentModificationException`: Liste geändert, während man sie durchläuft, oder Zugriff aus einem fremden Thread.
- Lila-schwarzer Würfel: Modell oder Textur nicht gefunden, der Pfad steht im Log („Missing textures“, „Unable to load model“).
- Name wie `item.<id>.rubin`: fehlt in `lang/en_us.json`.

**Im Spiel**: F3 zeigt Block und Zustand unter dem Kreuz, F3+H IDs in der Beschreibung, F3+B Trefferflächen, F3+T lädt Texturen neu, `/reload` lädt Daten neu (nicht `worldgen` und `dimension`, dafür Welt neu starten), `/data get entity @s` zeigt gespeicherte Werte.

ältere:
- 1.16.5: `place` heißt `locate` und `setblock`, Features lassen sich nicht einzeln setzen
- 1.12.2: kein `/reload` für Texturen außer F3+T, Fehler stehen in `logs/fml-client-latest.log` oder `logs/latest.log`
