# SOUL AI

Persönlicher KI-Desktop-Assistent für Windows. **SOUL ist das Gehirn, Claude ist seine Intelligenz, der PC ist seine Arbeitsumgebung, der Chat ist seine zentrale Steuerung.**

Alles läuft über **einen einzigen Chat**: SOUL erkennt selbst, welches Werkzeug eine Aufgabe braucht (3D, Code, Recherche, PC-Steuerung, Design, Bauplan, Modellwechsel …), führt es tatsächlich aus und zeigt das echte Ergebnis direkt im Gespräch.

## Installation

1. `SOUL-AI-Setup-1.0.0.exe` ausführen (Installation ins Benutzerprofil, keine Admin-Rechte nötig). Der Installer ist nicht code-signiert: Windows SmartScreen zeigt beim ersten Start ggf. „Unbekannter Herausgeber“ → *Weitere Informationen → Trotzdem ausführen*.
2. SOUL starten → **Einstellungen → Claude & Modelle** → Claude-API-Key eintragen (von console.anthropic.com).
   Der Key wird mit der Windows-Datenschutz-API (DPAPI, Electron `safeStorage`) verschlüsselt in `%APPDATA%\SOUL AI` abgelegt – nie im Code oder in der EXE.
3. „Verbindung testen“ – SOUL lädt die Modelle, auf die Ihr Konto tatsächlich Zugriff hat.

Optional (**Einstellungen → Dienste**): OpenAI-Key für Whisper-Spracherkennung, natürliche OpenAI-Stimmen (z. B. „onyx“) und Rasterbild-Generierung.

## Funktionen

| Bereich | Umsetzung |
|---|---|
| Intelligenz | Claude Messages API (offizielles `@anthropic-ai/sdk`), Streaming, adaptives Denken mit einstellbarer Denktiefe, Prompt-Caching, automatische Kontext-Zusammenfassung bei langen Gesprächen, Server-Fallback bei Ablehnungen |
| Modellwechsel | Per Sprache/Text („SOUL, wechsle auf Fable 5.2“, „nimm das stärkste Modell“, „wieder Opus“), per Modell-Chip im Chat, `/model sonnet 5.5` oder in der Modellverwaltung. Verfügbarkeit wird live über die Anthropic-Models-API geprüft, die Liste ist dynamisch, Preise werden angezeigt. Der Wechsel gilt sofort für die nächste Antwort, das Gespräch läuft weiter. |
| Programme kompilieren | `build_executable` baut das aktive Projekt zu einem fertigen Programm und prüft das Ergebnis (PE-Header: 32/64-Bit, Konsole/GUI; JAR: Klassen, Main-Class, Minecraft-Plugin/Mod-Erkennung): **Java** → JAR oder EXE mit eingebetteter Java-Laufzeit bzw. Setup (jpackage), **Maven/Gradle** → JAR (auch Minecraft-Plugins/Mods, Shadow-JAR), **Python** → EXE (PyInstaller, inkl. Asset-Ordner), **C#** → Einzeldatei-EXE (dotnet publish), **C/C++** → EXE (MinGW, Clang oder MSVC), **Rust**, **Go**, **Node.js** → EXE (Single Executable Application), **Electron** → portable EXE/Installer. Optional Testlauf und ZIP. Build-Log live, Download/Ordner/Starten erst nach Prüfung. |
| Compiler & Werkzeuge | `detect_toolchains` zeigt, was installiert ist; `install_toolchain` installiert fehlende Compiler per winget (JDK 21, Python, PyInstaller, Node.js, .NET 8, MinGW-GCC, VS Build Tools, Rust, Go, Git, NSIS, Inno Setup) – **immer erst nach Ihrer Bestätigung**; neue Werkzeuge sind ohne Neustart nutzbar |
| Archive | `create_archive` komprimiert Dateien/Ordner zu ZIP, `extract_archive` entpackt ZIP/JAR (und tar/7z über Windows-tar) mit Schutz gegen gefährliche Pfade |
| 3D-Studio | Claude entwirft eine Bauteil-Spezifikation (Primitive, Lathe-Profile, Extrusionen, Rohre, Arrays, PBR-Materialien, prozedurale Texturen, Licht, Animationen). Der Aufbau im Chat zeigt die echten Schritte: Workspace → Vertices/Kanten/Flächen jedes Bauteils → Materialien → Licht → Präsentation → Export GLB/OBJ/STL (glTF optional). Jede Datei wird nach dem Schreiben geprüft; Download erst danach aktiv. Änderungen erzeugen neue Versionen. Optional Blender-Skripte (`bpy`) im Hintergrund. |
| Programmieren (wie Claude Code) | Bestehende Ordner/Repos öffnen, `glob_files` (Dateien nach Muster), `grep_search` (Regex-Suche mit Zeilennummern/Kontext), `read_file` (mit Zeilennummern, auch Bilder), `edit_file` (exakte Ersetzung, `replace_all`), `multi_edit` (mehrere Änderungen atomar), `write_file` (Code erscheint live), Diff-Anzeige jeder Änderung, `run_command` (Builds/Tests/Linter), Hintergrundprozesse (Dev-Server), `git` (status/diff/log/commit …; push/reset nur mit Bestätigung), sichtbare Aufgabenliste (`todo_write`), **Planmodus** (Plan zur Freigabe vor jeder Änderung), lesender **Sub-Agent** (`delegate_task`) für große Codebasen, Projektanweisungen in `SOUL.md`, Versionssicherungen und **„Änderungen rückgängig machen“** pro Auftrag, Live-Vorschau im Chat |
| Recherche | Websuche und Webseitenabruf über Claudes Server-Werkzeuge, Quellen im Chat |
| PC-Steuerung | Programme/URLs/Ordner öffnen, Fenster auflisten/aktivieren, Screenshots zur Bildschirmanalyse, Maus, Tastatur (Unicode), Systeminfos. Während der Steuerung schrumpft SOUL zu einem kleinen Fenster oben rechts mit sichtbarem Not-Aus. |
| Design | Vektor-Designs (Logos, UI-Entwürfe) als bereinigtes SVG + PNG-Export; Rasterbilder über OpenAI Images (nur mit Key – Claude erzeugt selbst keine Rasterbilder) |
| Baupläne | Architekturdiagramm, Phasen, Aufgaben, Abhängigkeiten, Fortschritt; Export JSON/Markdown/SVG |
| Stimme | Satzweises Vorlesen während des Streamings (Windows-Stimmen oder OpenAI), Lautstärke/Tempo/Tonhöhe, Unterbrechen (Esc / „Stopp“), Spracherkennung offline (Windows) oder Whisper mit Pausenerkennung, Gesprächsmodus, optionales Wake-Word |
| Gedächtnis | Lokales Langzeitgedächtnis (einsehen, bearbeiten, anheften, löschen), Gespräche und Projekte bleiben nach Neustart erhalten, unterbrochene Aufgaben werden sauber fortgesetzt |
| Oberfläche | Prozedurales 3D-Gehirn (Three.js, Shader, Bloom) mit Zuständen Standby/Listening/Thinking/Speaking/Working/Error, cinematischer Start mit echten Systemprüfungen und ehrlicher Ladezeit (überspringbar), reduzierte Animationen einstellbar |

## Sicherheit & Kontrolle

- **Berechtigungsmanager** (Einstellungen → Berechtigungen): jede Fähigkeit *Aus / Fragen / Auto*.
- Löschen, Installationen, Systemänderungen, kritische Befehle und Schreiben außerhalb freigegebener Ordner erfordern **immer** eine Bestätigung.
- Gesperrt: Systemordner, `.ssh`, Browserprofile, Windows-Anmeldeinformationen, `.env`/Schlüsseldateien. Keine Umgehung von UAC.
- **NOT-AUS**: Knopf oben rechts oder global **Strg+Alt+Q** – stoppt sofort Claude, Prozesse, Maus/Tastatur-Helfer und Mikrofon.
- Mikrofon nur nach Klick (oder Strg+Leertaste), mit dauerhaft sichtbarer Anzeige. Keine Kamera.
- **Aktivitätsprotokoll**: jede tatsächliche Aktion und jede Bestätigung wird lokal protokolliert.

## Bedienung

- `Enter` senden, `Shift+Enter` neue Zeile, Dateien/Bilder/PDFs per Drag & Drop oder Büroklammer anhängen
- `Strg+Leertaste` Mikrofon · `Esc` Sprachausgabe stoppen · `/model <Name>` · `/neu`
- `/plan` oder der Listen-Knopf neben der Büroklammer: Planmodus an/aus · `/init`: SOUL analysiert das aktive Projekt und legt eine `SOUL.md` an
- Unter jedem Auftrag, der Dateien geändert hat, erscheint „Änderungen rückgängig machen“
- Gespräche, Projekte, Gedächtnis, Protokoll, Einstellungen: Symbole oben rechts

## Selbst bauen

```bash
npm install
npm test
node tests/integration/build.integration.js   # echte Builds mit installierten Compilern
npm start            # Entwicklung
npm run dist:win     # release/win-unpacked + release/SOUL-AI-Setup-<version>.exe (benötigt NSIS/makensis)
```

`npm run build:icon` erzeugt das Icon neu. `.github/workflows/release.yml` baut den Installer auf einem Windows-Runner, testet die Windows-Helfer und veröffentlicht ihn bei jedem Push auf `main` als GitHub-Release (Version aus `package.json`).

## Architektur

```
src/main/           Electron-Hauptprozess
  agent.js          Agent-Loop: Streaming, Tool-Ausführung, Modellwechsel, Ereignisse, Kosten, Zusammenfassung
  models.js         Modellkatalog (offizielle IDs, Preise), Models-API, Sprachauflösung
  permissions.js    Berechtigungen, Pfadschutz, kritische Befehle, Not-Aus, Aktivitätsprotokoll
  store.js          Einstellungen + DPAPI-verschlüsselte Schlüssel
  memory.js         Gedächtnis, Gespräche, Projekte (lokale JSON-Datenbank)
  diff.js           Zeilen-Diff für die Änderungsanzeige
  tools/            meta (Modelle, Gedächtnis), files (Projekte, Code, Terminal, Vorschau),
                    code (Glob, Grep, Multi-Edit, Aufgaben, Git, Planmodus, Sub-Agent),
                    build (Compiler-Erkennung/-Installation, Build-Rezepte, EXE/JAR-Prüfung, ZIP),
  zip.js            ZIP lesen/schreiben (Builds, Archive, JAR-Prüfung)
                    creative (3D, SVG, Bilder, Blender, Baupläne), pc (Apps, Fenster, Maus, Tastatur, Screenshots)
  helpers/*.ps1     PowerShell/Win32-Helfer für Eingabe/Fenster und Windows-Spracherkennung
src/renderer/       Oberfläche: brain.js (3D-Gehirn + Intro), studio3d.js (3D-Aufbau/Export),
                    cards.js (Arbeitsbereiche im Chat), voice.js, panels.js, app.js
```

Echte Fortschrittsanzeigen: Werkzeuge senden Ereignisse (`tool_pending`, `tool_input`, `tool_start`, `tool_progress`, `tool_end`) an die Oberfläche; Animationen werden ausschließlich von diesen Ereignissen bzw. vom tatsächlichen 3D-Aufbau angetrieben.

## Bekannte Grenzen

- Mythos-Modelle sind nur für verifizierte Organisationen verfügbar; SOUL zeigt nur, was Ihr Key wirklich nutzen kann.
- Windows-Offline-Spracherkennung braucht das Windows-Sprachpaket mit Spracherkennung und ist weniger genau als Whisper.
- Natürlichste Stimmen über OpenAI (Key nötig); Windows-Stimmen hängen von den installierten Sprachpaketen ab.
- Die 3D-Modelle bestehen aus parametrischen Bauteilen – für organische, hochdetaillierte Formen ist Blender (falls installiert) die bessere Wahl; SOUL kann es per Skript bedienen.
