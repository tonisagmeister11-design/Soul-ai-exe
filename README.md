# Soul 1.2.7

Persönlicher KI-Assistent für Windows. Soul läuft **vollständig auf deinem PC**: kein Konto, kein API-Key, keine Kosten pro Nachricht. Nach dem ersten Start funktioniert es auch ohne Internet.

**[Soul herunterladen](https://github.com/tonisagmeister11-design/Soul-ai-exe/releases/latest)**

## Installation

1. `Soul-1.2.7-Setup.exe` ausführen. Admin-Rechte sind nicht nötig. Der Installer ist nicht signiert, deshalb zeigt Windows beim ersten Mal eine Warnung: *Weitere Informationen → Trotzdem ausführen*.
2. Soul starten. Es schaut sich deinen PC an und schlägt ein passendes Gehirn vor. Der Download passiert einmal (2 bis 38 GB, je nach Gehirn; Soul Max 215 GB, Soul Plus Ultra 594 GB).
3. Festlegen, wie viel Soul am PC darf.

Eine ältere Version („SOUL AI“) wird ersetzt. Gespräche, Projekte und Erinnerungen bleiben.

## Welches Gehirn passt?

| Gehirn | Modell | Download | Empfohlen ab | Punkte* |
|---|---|---|---|---|
| Soul Mini | Qwen3.5 2B | 2 GB | 5 GB RAM, für sehr schwache Laptops | – |
| Soul Basis | Qwen3.5 4B | 3,6 GB | 8 GB RAM | – |
| Soul Plus | Qwen3.5 9B | 6,9 GB | 6 GB Grafikspeicher und 16 GB RAM | – |
| Soul Pro | Qwen4 35B-A3B | 38 GB | 24 GB RAM, oder 16 GB RAM mit 8 GB Grafikspeicher | 24 |
| Soul Ultra | Muse Glimmer 1.5 30B | 15 GB | 12 GB Grafikspeicher | 31 |
| Soul Max | DeepSeek V4.1 Flash | 215 GB | 128 GB RAM und 12 GB Grafikspeicher | 39 |
| Soul Plus Ultra | Kimi K3.1 Pro | 594 GB | 640 GB Arbeits- und Grafikspeicher zusammen (Server) | 43 |
| Soul Heretic Mini | Qwen3.5 4B Heretic | 3,5 GB | 8 GB RAM | – |
| Soul Heretic Plus | Qwen3.5 9B Heretic | 6,4 GB | 8 GB Grafikspeicher oder 16 GB RAM | – |
| Soul Ultra mit Heretic | Muse Glimmer 1.5 30B Heretic | 15 GB, oder 13 GB wenn Soul Ultra schon da ist | 12 GB Grafikspeicher | – |

\* Artificial Analysis Intelligence Index v5.1, Stand 1. Januar 2027, gemessen an den ungeschrumpften Originalen bei höchster Denkstufe. Soul nutzt verkleinerte Fassungen und denkt meist kürzer, im Alltag ist es also etwas weniger. Für die Gehirne ohne Zahl gibt es dort keinen aktuellen Messwert.

**Soul Max** und **Soul Plus Ultra** sind noch auf keinem passenden PC mit Soul getestet. Kimi K3.1 Pro hat eine [eigene Lizenz](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/main/LICENSE); privat ist es frei, für sehr große Firmen gelten Bedingungen.

**Heretic** sind Modelle, denen fast alle Verweigerungen entfernt wurden. **Soul Ultra** lässt sich mit und ohne Heretic benutzen, der Schalter steht an der Karte von Soul Ultra und oben im Fenster. Für schwächere PCs gibt es Heretic Mini und Plus. Es ist nur für Erwachsene, Soul fragt vor dem Download nach und wählt es nie von allein. Freigaben und Not-Aus gelten dort genauso. Wer schon ein Gehirn aus einer früheren Fassung geladen hat, kann es weiter benutzen.

Wie klug und schnell Soul ist, hängt vom Gehirn und damit vom PC ab. Soul Mini reicht für Fragen; Programme bedienen und programmieren klappt erst ab Soul Basis brauchbar, größere Gehirne machen weniger Fehler. Ohne Grafikkarte dauern größere Aufgaben mehrere Minuten. Grafikkarten von NVIDIA, AMD und Intel werden über Vulkan genutzt.

## Was Soul kann

- **PC bedienen:** Programme öffnen, Bildschirm ansehen, klicken, tippen, Fenster verwalten, mit der Maus zeichnen („öffne Paint und male …“)
- **Internet bedienen:** Webseiten in einem eigenen Browser öffnen, suchen, lesen, klicken, Dateien herunterladen, PDFs lesen. Zum Beispiel einen YouTube-Kanal finden und bei mehreren Treffern vergleichen. Manche Seiten sperren Programme aus, das sagt Soul dann.
- **Bilder aus dem Internet:** alle Bilder einer Seite ansehen und speichern, oder nach Bildern suchen
- **E-Mails:** lesen, suchen, zusammenfassen, schreiben und beantworten, auf deinen Befehl und mit jedem Gehirn. Das Postfach verbindest du links unter „E-Mail“ (IMAP und SMTP). Bei Gmail, iCloud, Yahoo und AOL brauchst du dafür ein App-Passwort, bei GMX und WEB.DE musst du den Zugriff erst erlauben. Outlook und Hotmail lassen nur die Anmeldung im Browser zu, dort bedient Soul die Webseite. Vor dem Senden siehst du jede E-Mail und kannst sie ändern.
- **Programmieren:** Projekte anlegen, Code schreiben, testen, Fehler suchen, Git. Es gibt keine fertigen Vorlagen, Soul schreibt jeden Code selbst. Dafür gibt es eine eigene Umgebung: [Soul Code](#soul-code)
- **Java und Minecraft-Mods:** Programme, Fabric- und NeoForge-Mods und Paper-Plugins, siehe [unten](#java-und-minecraft)
- **Minecraft spielen:** Soul steuert deine Figur und baut nach eigenen Plänen, siehe [unten](#minecraft-spielen)
- **Programme bauen:** Java, Kotlin, Python, C#, C/C++, Rust, Go, Zig, Nim, Swift, Lua, Ruby, JavaScript, TypeScript und mehr. Fehlende Compiler installiert Soul nach Rückfrage. EXE-Dateien lassen sich mit UPX verkleinern.
- **3D:** Modelle per Code bauen und als GLB, OBJ oder STL exportieren, auf Wunsch mit Blender. Mit Mini, Basis und Plus bleiben die Modelle einfach, und Teile können falsch sitzen
- **Agenten:** mehrere Helfer arbeiten gleichzeitig im Hintergrund, auch nach Zeitplan
- **Eigene Modelle:** ein Gehirn mit eigener Rolle, eigenem Wissen, Skills und Werkzeugen. Die neuronalen Gewichte werden dabei nicht neu trainiert.
- **Wissen:** Ordner und Dokumente (PDF, Word, Text, Code) durchsuchbar machen, getestet mit 18 Millionen Token
- **401 Skills:** Fachanleitungen für 3D, Spiele und Engines aus freien GitHub-Projekten, siehe [Herkunft](skills/ATTRIBUTION.md)
- **Selbstkontrolle:** fertige Arbeit wird von einem unabhängigen zweiten Durchgang geprüft, bei gefundenen Fehlern bessert Soul nach. Die Prüfung findet nicht alles und irrt sich manchmal (abschaltbar)
- **Stimme:** hören und sprechen direkt auf dem PC

## Soul Code

Der Knopf `</>` links öffnet die Programmier-Umgebung. Du wählst einen Ordner und sagst, was passieren soll. Soul liest den Code, ändert Dateien, baut, testet und bessert nach.

- **Änderungen:** jede geänderte Zeile dieser Sitzung oder seit dem letzten Commit, einzeln zurücksetzbar
- **Editor, Terminal, Vorschau** und eine Suche über alle Dateien. Soul weiß, was du gerade offen und markiert hast.
- **Drei Freigaben**, umschaltbar mit `Umschalt+Tab`: *Erst fragen* (du siehst jede Änderung vorher und kannst sagen, was anders sein soll), *Ändern erlaubt*, *Nur planen*
- **Zurückspulen:** zweimal `Esc` oder `/rewind` setzt Dateien, Gespräch oder beides auf einen früheren Punkt zurück. Was Befehle verändert haben, bleibt.
- **Kürzel:** `@datei` gibt eine Datei mit, `!befehl` führt etwas im Terminal aus, `# regel` merkt sich eine Regel für das Projekt. `/help` zeigt alle Befehle, darunter `/init`, `/plan`, `/review`, `/test`, `/fix` und `/commit`.
- **Eigene Befehle:** Textdateien in `.soul/commands`. Hinweise zum Projekt stehen in `SOUL.md` (auch `AGENTS.md` und `CLAUDE.md` werden gelesen).

Du kannst weiterschreiben, während Soul arbeitet. Es liest die Nachricht beim nächsten Schritt.

## Java und Minecraft

Soul richtet Java (Eclipse Temurin) und Gradle selbst ein und fragt vorher. Welche Versionen von Minecraft, Fabric, NeoForge oder Paper zusammenpassen, schaut es live nach. Auch ältere Versionen gehen, mit Forge zum Beispiel 1.20.1, 1.12.2, 1.8.9 und 1.7.10.

- **Wissen ab Werk:** Jedes Gehirn, auch Heretic und die kleinen, bekommt zu deiner Anfrage die passenden Kapitel eines eigenen Minecraft-Handbuchs: Gegenstände, Blöcke, Maschinen, Wesen, Weltgenerierung, Netzwerk, Mixins und mehr. Jedes Java-Beispiel darin wurde gegen die echten Klassen des Spiels kompiliert, für 26.4.1, 1.21.1, 1.20.1, 1.12.2, 1.8.9 und 1.7.10.
- **Neue Version, kein Problem:** „Stell meine Mod auf die neueste Minecraft-Version um“ passt die Baudateien an, vergleicht beide Spielversionen genau an den Stellen, die deine Mod benutzt, und Soul baut den Code danach um.
- **Launcher, Mods und Clients:** Soul öffnet den Minecraft Launcher, sucht Mods bei Modrinth, baut sie samt nötiger Zusatzmods ein, tauscht sie aus, schaltet sie ab oder fügt selbst programmierte Mods und Clients hinzu. Auch Prism, MultiMC und CurseForge werden erkannt. Geschlossene Clients wie Lunar oder Badlion lassen sich nicht verändern.
- **Echte Namen statt Raten:** Minecraft ändert sich mit jeder Version. Soul schlägt Klassen und Methoden in den Dateien nach, mit denen die Mod wirklich gebaut wird, auf Wunsch auch im lesbar gemachten Quelltext.
- **Fehler verstehen:** Zu Fehlern des Compilers bekommt Soul dazu, was es stattdessen gibt. Fehlende Texturen und Modelle findet es vor dem Start.
- **Wirklich testen:** Soul startet einen Minecraft-Server mit der Mod, schickt Befehle und liest das Protokoll. Dafür musst du der Minecraft-EULA zustimmen. Aussehen und Gefühl im Spiel prüfst du selbst.
- **Texturen** malt Soul als Pixelbild.

Vorgefertigt ist nur das Gerüst des Projekts. Was die Mod tut, programmiert Soul selbst, und das gelingt umso besser, je größer das Gehirn ist.

## Minecraft spielen

„Spiel für mich Minecraft und mach eine Steinspitzhacke“ oder „Bau mir ein kleines Haus“: Soul steuert deine Figur, schaut sich um, läuft, baut ab, craftet, schmilzt, baut, kämpft, isst und schläft. Was als Nächstes zu tun ist und wie ein Haus aussieht, überlegt sich das Gehirn selbst.

- **Voraussetzung:** Minecraft Java 1.20 bis 1.20.1, 1.21 bis 1.21.1 oder ab 26.1. Soul baut nach Rückfrage die kleine Mod „Soul Spieler“ in dein Fabric-Profil ein und richtet Fabric ein, wenn es fehlt. Ihr Quelltext liegt in [`src/main/java/spieler`](src/main/java/spieler).
- **Anhalten:** Eine Lauftaste drücken, Abbrechen in Soul oder Not-Aus. Die Figur bleibt sofort stehen.
- **Nur auf deinem PC:** Die Mod nimmt nur Aufträge von diesem PC an, mit einem Schlüssel, der bei jedem Spielstart neu ist.
- **Fremde Server:** Viele verbieten automatisches Spielen. Soul fragt deshalb vorher, und jede Nachricht im Chat zeigt es dir erst.
- **Stand:** geprüft gegen die echten Dateien von 1.20.1, 1.21.1, 26.1, 26.2 und 26.4.1, aber noch nicht in einem laufenden Spiel. Erst in einer Testwelt ausprobieren.

## Sicherheit

- Drei Stufen: *Vorsichtig*, *Standard*, *Vollzugriff*. Jede Fähigkeit lässt sich einzeln abschalten.
- Auch bei Vollzugriff fragt Soul vor Dingen, die sich nicht rückgängig machen lassen, etwa Laufwerke formatieren, und vor jedem Senden einer E-Mail.
- Gespeicherte Passwörter, Browserprofile und Schlüsseldateien liest Soul nie. Windows-Sicherheitsabfragen bestätigst immer du.
- **Not-Aus** oben rechts oder überall mit `Strg+Alt+Q`: stoppt sofort Gehirn, Agenten, Maus, Tastatur und Mikrofon.
- Das Protokoll zeigt jede Aktion. Gespräche und Dateien verlassen den PC nicht. Ins Internet geht Soul nur für Downloads, Websuche und Webseiten und, wenn du ein Postfach verbindest, zu deinem E-Mail-Anbieter. Das E-Mail-Passwort speichert Windows verschlüsselt, kein Gehirn bekommt es zu sehen.

## Tasten

`Enter` senden · `Umschalt+Enter` neue Zeile · `Strg+Leertaste` Mikrofon · `Strg+N` neues Gespräch · `Esc` abbrechen · `Strg+Alt+Q` Not-Aus · `/plan` erst planen, dann arbeiten · `/init` Projekt kennenlernen. Die Tasten von Soul Code zeigt dort `/help`.

## Selbst bauen

```bash
npm install
npm test
npm start
```

Installer unter Windows (braucht NSIS): `npm run fetch:llama`, dann `npm run dist:win`.

## Verwendete freie Projekte

[llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT) · Qwen-Modelle (Apache-2.0, GGUF von Unsloth) · [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0) · [ImapFlow](https://github.com/postalsys/imapflow) (MIT) und [Nodemailer](https://github.com/nodemailer/nodemailer) (MIT-0) · Whisper (MIT) · Supertonic 3 (Modell unter OpenRAIL-M) · Electron, Three.js, CodeMirror (MIT) · Gradle Wrapper (Apache-2.0) · Schriften Unbounded, Instrument Sans, JetBrains Mono (OFL)

Erst bei Bedarf geladen: [Eclipse Temurin](https://adoptium.net) (GPLv2 mit Classpath-Ausnahme), Gradle (Apache-2.0), [Vineflower](https://github.com/Vineflower/vineflower) (Apache-2.0). Soul ist kein offizielles Minecraft-Produkt und nicht mit Mojang oder Microsoft verbunden.
