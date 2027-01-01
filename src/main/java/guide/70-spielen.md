# Minecraft Launcher, Mods und Clients einbauen
für: fabric neoforge forge paper
wörter: launcher mods ordner client clients modpack einbauen hinzufügen installieren tauschen ersetzen ausschalten modrinth curseforge sodium iris optifine shader texturenpaket profil spielen starten
1. `minecraft_launcher` mit `status` zeigt alle Profile auf dem PC: Version, Lader, Ordner. Damit anfangen, außer der Nutzer will nur den Launcher offen haben (`open`).
2. Mods gehören zu genau einem Lader und einer Spielversion. Fehlt ein passendes Profil, richtet `setup` eins ein. Neueste Version und Fabric sind die beste Wahl, wenn der Nutzer nichts sagt.
3. „Client“ kann drei Dinge heißen: ein Modpack (Fabulously Optimized), eine einzelne Mod (Sodium) oder ein eigenes Programm mit eigenem Launcher (Lunar, Badlion, Feather). Die ersten zwei baut `minecraft_mods` mit `install` ein. Das dritte lädt der Nutzer von der Webseite des Herstellers, verändern lässt es sich nicht.
4. `install` holt auch alles, was die Mod braucht, und prüft die Datei. `replace` tauscht: die alte Mod wird nur ausgeschaltet und lässt sich mit `enable` zurückholen. Bei einem Modpack entsteht ein eigenes Profil, das alte bleibt.
5. Die selbst gebaute Mod kommt mit `minecraft_mods`, `install` ohne query und file, ins Spiel. Vorher muss `java_build` erfolgreich gewesen sein.
6. Nach dem Einbauen startet der Nutzer das Profil neu. Stürzt das Spiel ab, steht der Grund in `crash-reports` oder `logs/latest.log` im Ordner des Profils. Meist fehlt eine Mod, eine passt nicht zur Version oder zwei vertragen sich nicht: die neue mit `disable` ausschalten und erneut starten.

„Besserer Client“: erst fragen oder ableiten, was besser heißen soll. Mehr Bilder pro Sekunde: Sodium, Lithium, FerriteCore, ImmediatelyFast. Shader: Iris. Zoom, Karte, Anzeigen: mit `search` suchen. Zwei Mods, die dasselbe ersetzen (Sodium und OptiFine), nie zusammen.
Nur Modrinth oder die Seite des Entwicklers benutzen. Clients aus Videos, Discord oder Kurzlinks stehlen oft das Konto. Meldet `install` eine auffällige Datei, rate ab.
Cheats sind auf fast allen Servern verboten und führen zur Sperre. Sag das dazu, wenn jemand danach fragt.
