## SOUL AI 1.2.1

Persönlicher KI-Desktop-Assistent für Windows – Claude ist seine Intelligenz.

**Download:** `SOUL-AI-Setup-1.2.1.exe` unten bei „Assets“.

### Installation
1. Setup ausführen (keine Admin-Rechte nötig). Der Installer ist nicht signiert: bei der SmartScreen-Warnung *Weitere Informationen → Trotzdem ausführen*.
2. In SOUL: Einstellungen → Claude & Modelle → Claude-API-Key eintragen → „Verbindung testen“.

### Funktionen
- Zentraler Chat mit Sprache, 3D-Gehirn und cinematischem Start
- Modellwechsel per Sprache („wechsle auf Fable 5.2“)
- 3D-Modelle (GLB/OBJ/STL), Designs, Baupläne, Recherche
- Programmieren wie Claude Code: Suche, Multi-Edit, Diffs, Planmodus, Sub-Agent, Git, Rückgängig
- **Build Studio:** kompiliert Java/Maven/Gradle (JAR, Minecraft-Plugins), Python, C#, C/C++, Rust, Go, Node.js und Electron zu EXE/JAR und prüft das Ergebnis
- PC-Steuerung mit Berechtigungsmanager, Not-Aus (Strg+Alt+Q) und Aktivitätsprotokoll

SHA-256: siehe `SHA256SUMS.txt`

### Neu in 1.2.1
- Windows: Maven-, npm- und npx-Builds starten jetzt zuverlässig (vorher wurde das falsche Skript gewählt)
- Windows: Gradle-Builds hängen nicht mehr am Gradle-Daemon
- Verständliche Meldung, wenn kein Mikrofon angeschlossen ist
