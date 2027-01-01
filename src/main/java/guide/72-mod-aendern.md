# Eine vorhandene Mod oder einen Client verändern
für: fabric neoforge forge paper
wörter: verändern modifizieren ändern umbauen fork vorhandene fremde mod client quelltext klonen lizenz erweitern addon verbessern anpassen
1. `minecraft_mods` mit `info` zeigt Lizenz und Quelltext. Davon hängt der Weg ab.
2. Offener Quelltext: mit `git` klonen und den Zweig oder die Marke nehmen, die zur Spielversion des Nutzers gehört (oft heißt der Zweig wie die Version). Ohne Änderung einmal `java_build` ausführen. Baut es so schon nicht, liegt es nicht an dir.
3. Die Stelle finden: im Spiel sichtbaren Text in `assets/<id>/lang/en_us.json` suchen, dann den Schlüssel im Code. So kommt man in zwei Schritten von der Oberfläche zur Klasse.
4. Klein ändern, bauen, mit `minecraft_mods` `replace` (old = Name der Mod) einsetzen. Die Mod-ID bleibt gleich, sonst lädt das Spiel beide. An die Version etwas anhängen, zum Beispiel `1.4.0+eigen`.
5. Liegen die Projekte in Unterordnern (`common`, `fabric`, `neoforge`), ist die fertige JAR in `fabric/build/libs`. `common` enthält den gemeinsamen Code.

Kein Quelltext oder „All Rights Reserved“: die JAR nicht zerlegen und verändert weitergeben. Statt dessen eine eigene kleine Mod daneben:
- Über die Schnittstelle der Mod, falls sie eine hat (`modCompileOnly` oder `compileOnly` auf ihre JAR, in `fabric.mod.json` unter `suggests`).
- Über ein Mixin auf Klassen des Spiels, nicht auf die der fremden Mod.
- Vieles geht ganz ohne Code: Aussehen und Texte einer Mod lassen sich mit einem Ressourcenpaket ersetzen (`assets/<id der Mod>/…`), Rezepte und Beute mit einem Datenpaket, Verhalten oft in `config/<id>.json`.

Clients mit eigenem Programm (Lunar, Badlion, Feather) sind geschlossen und prüfen ihre Dateien. Dort geht nur, was ihre Einstellungen anbieten. Will der Nutzer mehr: ein eigenes Fabric-Profil mit offenen Mods, die dasselbe können, und dazu der eigene Client.

Lizenzen kurz: MIT, Apache: ändern und weitergeben mit Namensnennung. LGPL, GPL: geänderter Quelltext muss mit veröffentlicht werden, wenn man die Mod weitergibt. Für sich selbst ändern darf man bei allen offenen Lizenzen.
