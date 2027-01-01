# Soul 1.1

Persönlicher KI-Assistent für Windows. Soul läuft **vollständig auf deinem PC**: kein Konto, kein API-Key, keine Kosten pro Nachricht. Nach dem ersten Start funktioniert es auch ohne Internet.

**[Soul herunterladen](https://github.com/tonisagmeister11-design/Soul-ai-exe/releases/latest)**

## Installation

1. `Soul-1.1-Setup.exe` ausführen. Admin-Rechte sind nicht nötig. Der Installer ist nicht signiert, deshalb zeigt Windows beim ersten Mal eine Warnung: *Weitere Informationen → Trotzdem ausführen*.
2. Soul starten. Es schaut sich deinen PC an und schlägt ein passendes Gehirn vor. Der Download passiert einmal (2 bis 38 GB, je nach Gehirn).
3. Festlegen, wie viel Soul am PC darf.

Eine ältere Version („SOUL AI“) wird ersetzt. Gespräche, Projekte und Erinnerungen bleiben.

## Welches Gehirn passt?

| Gehirn | Modell | Download | Empfohlen ab |
|---|---|---|---|
| Soul Mini | Qwen3.5 2B | 2 GB | 5 GB RAM |
| Soul Basis | Qwen3.5 4B | 3,6 GB | 8 GB RAM |
| Soul Plus | Qwen3.5 9B | 6,9 GB | 8 GB Grafikspeicher oder 16 GB RAM |
| Soul Ultra | Qwen4 35B-A3B (3 Bit) | 32 GB | 24 GB RAM |
| Soul Max | Qwen4 35B-A3B (4 Bit) | 38 GB | 32 GB RAM |

Wie klug und schnell Soul ist, hängt vom Gehirn und damit vom PC ab. Soul Mini reicht für Fragen; Programme bedienen und programmieren klappt erst ab Soul Basis brauchbar, größere Gehirne machen weniger Fehler. Ohne Grafikkarte dauern größere Aufgaben mehrere Minuten. Grafikkarten von NVIDIA, AMD und Intel werden über Vulkan genutzt.

## Was Soul kann

- **PC bedienen:** Programme öffnen, Bildschirm ansehen, klicken, tippen, Fenster verwalten, mit der Maus zeichnen („öffne Paint und male …“)
- **Internet bedienen:** Webseiten in einem eigenen Browser öffnen, suchen, lesen, klicken. Zum Beispiel einen YouTube-Kanal finden und bei mehreren Treffern vergleichen.
- **Programmieren:** Projekte anlegen, Code schreiben, testen, Fehler suchen, Git. Es gibt keine fertigen Vorlagen, Soul schreibt jeden Code selbst.
- **Programme bauen:** Java, Kotlin, Python, C#, C/C++, Rust, Go, Zig, Nim, Swift, Lua, Ruby, JavaScript, TypeScript und mehr. Fehlende Compiler installiert Soul nach Rückfrage. EXE-Dateien lassen sich mit UPX verkleinern.
- **3D:** Modelle per Code bauen und als GLB, OBJ oder STL exportieren, auf Wunsch mit Blender. Mit Mini, Basis und Plus bleiben die Modelle einfach, und Teile können falsch sitzen
- **Agenten:** mehrere Helfer arbeiten gleichzeitig im Hintergrund, auch nach Zeitplan
- **Eigene Modelle:** ein Gehirn mit eigener Rolle, eigenem Wissen, Skills und Werkzeugen. Die neuronalen Gewichte werden dabei nicht neu trainiert.
- **Wissen:** Ordner und Dokumente (PDF, Word, Text, Code) durchsuchbar machen, getestet mit 18 Millionen Token
- **401 Skills:** Fachanleitungen für 3D, Spiele und Engines aus freien GitHub-Projekten, siehe [Herkunft](skills/ATTRIBUTION.md)
- **Selbstkontrolle:** fertige Arbeit wird von einem unabhängigen zweiten Durchgang geprüft, bei gefundenen Fehlern bessert Soul nach. Die Prüfung findet nicht alles und irrt sich manchmal (abschaltbar)
- **Stimme:** hören und sprechen direkt auf dem PC

## Sicherheit

- Drei Stufen: *Vorsichtig*, *Standard*, *Vollzugriff*. Jede Fähigkeit lässt sich einzeln abschalten.
- Auch bei Vollzugriff fragt Soul vor Dingen, die sich nicht rückgängig machen lassen, etwa Laufwerke formatieren.
- Gespeicherte Passwörter, Browserprofile und Schlüsseldateien liest Soul nie. Windows-Sicherheitsabfragen bestätigst immer du.
- **Not-Aus** oben rechts oder überall mit `Strg+Alt+Q`: stoppt sofort Gehirn, Agenten, Maus, Tastatur und Mikrofon.
- Das Protokoll zeigt jede Aktion. Gespräche und Dateien verlassen den PC nicht. Ins Internet geht Soul nur für Downloads, Websuche und Webseiten.

## Tasten

`Enter` senden · `Umschalt+Enter` neue Zeile · `Strg+Leertaste` Mikrofon · `Strg+N` neues Gespräch · `Esc` abbrechen · `Strg+Alt+Q` Not-Aus · `/plan` erst planen, dann arbeiten · `/init` Projekt kennenlernen

## Selbst bauen

```bash
npm install
npm test
npm start
```

Installer unter Windows (braucht NSIS): `npm run fetch:llama`, dann `npm run dist:win`.

## Verwendete freie Projekte

[llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT) · Qwen-Modelle (Apache-2.0, GGUF von Unsloth) · [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0) · Whisper (MIT) · Supertonic 3 (Modell unter OpenRAIL-M) · Electron, Three.js (MIT) · Schriften Unbounded, Instrument Sans, JetBrains Mono (OFL)
