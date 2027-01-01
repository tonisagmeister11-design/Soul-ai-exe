'use strict';
// Slash commands of the code workspace. "ui" ones are carried out by the window, the others become a task for the brain.
// Own commands are Markdown files in .soul/commands of the project (name of the file = name of the command).
const fs = require('fs');
const path = require('path');

const BUILTIN = [
  { name: 'init', text: 'Projekt kennenlernen und SOUL.md schreiben', prompt: 'Lerne dieses Projekt kennen und schreibe oder verbessere danach die Datei SOUL.md im Projektordner. Sieh dir dafür die Ordner, die Startdateien, die Baudateien und eine vorhandene README wirklich an. In die SOUL.md gehören auf höchstens einer Seite: wozu das Projekt dient, wie es aufgebaut ist (wichtige Ordner und Dateien), die genauen Befehle zum Bauen, Starten und Testen, und Regeln, an die man sich beim Ändern halten muss. Schreibe nur, was du in den Dateien gesehen hast.$ZUSATZ' },
  { name: 'plan', arg: 'Aufgabe', text: 'Erst einen Plan zeigen, dann arbeiten', plan: true, prompt: '$ARGUMENTS' },
  { name: 'review', arg: 'worauf achten', text: 'Änderungen auf Fehler prüfen', prompt: 'Prüfe die aktuellen Änderungen in diesem Projekt wie ein strenger, fairer Kollege. Hole sie mit git (status, diff), ohne Git lies die zuletzt geänderten Dateien. Suche echte Fehler: falsche Logik, fehlende Fehlerbehandlung, Abstürze, Sicherheitslücken, kaputte Sonderfälle. Lies den umliegenden Code, bevor du etwas behauptest. Ändere nichts. Nenne die Funde nach Wichtigkeit, jeweils mit `datei:zeile`, dem Problem und einem konkreten Beispiel, wann es auftritt. Findest du nichts, sage das.$ZUSATZ' },
  { name: 'test', arg: 'was', text: 'Tests ausführen und Fehler beheben', prompt: 'Führe die Tests dieses Projekts aus. Finde zuerst heraus, wie sie gestartet werden. Gibt es keine, schreibe für den wichtigsten Teil ein paar sinnvolle und führe sie aus. Schlägt etwas fehl, suche die Ursache im Code und behebe sie dort. Ändere einen Test nur, wenn er selbst falsch ist, und sage das dann. Höre auf, wenn alles durchläuft.$ZUSATZ' },
  { name: 'fix', arg: 'Fehler', text: 'Einen Fehler suchen und beheben', prompt: 'Behebe diesen Fehler: $ARGUMENTS\nStelle ihn zuerst nach, finde die Ursache im Code und behebe sie dort. Prüfe danach, dass der Fehler weg ist und nichts anderes kaputtging.' },
  { name: 'explain', arg: 'Datei oder Frage', text: 'Code erklären', prompt: 'Erkläre mir verständlich: $ARGUMENTS\nLies dafür die nötigen Dateien. Sage, was der Code tut, wie die Teile zusammenhängen und wo man ansetzt, wenn man etwas ändern will, mit `datei:zeile`. Ändere nichts.' },
  { name: 'commit', arg: 'Hinweis', text: 'Änderungen mit passender Nachricht committen', prompt: 'Committe die aktuellen Änderungen. Sieh sie dir zuerst mit git status und git diff an. Nimm nur Dateien auf, die zusammengehören, keine Zugangsdaten und keine Bauergebnisse. Schreibe eine kurze, genaue Nachricht im Stil der bisherigen Commits. Nicht pushen.$ZUSATZ' },
  { name: 'clear', ui: true, text: 'Neue Sitzung, Soul vergisst das bisherige Gespräch' }, { name: 'compact', ui: true, text: 'Gespräch zusammenfassen, macht Platz zum Denken' }, { name: 'rewind', ui: true, text: 'Zu einem früheren Punkt zurück, Dateien oder Gespräch' }, { name: 'resume', ui: true, text: 'Frühere Sitzung fortsetzen' },
  { name: 'diff', ui: true, text: 'Alle Änderungen zeigen' }, { name: 'terminal', ui: true, text: 'Terminal öffnen' }, { name: 'memory', ui: true, text: 'SOUL.md bearbeiten, was Soul über das Projekt wissen soll' }, { name: 'model', ui: true, text: 'Gehirn wechseln' }, { name: 'status', ui: true, text: 'Gehirn, Platz im Gespräch, Ordner' }, { name: 'help', ui: true, text: 'Was hier alles geht' },
];

const DIRS = ['.soul/commands', '.claude/commands'];
/** Commands the project brings along. The header may hold "description:" and "argument-hint:". */
function own(folder) {
  const out = [];
  for (const d of DIRS) {
    let list = []; try { list = fs.readdirSync(path.join(folder, d)); } catch { continue; }
    for (const f of list.sort()) {
      const name = /^([\w-]{1,40})\.md$/.exec(f); if (!name || out.some((c) => c.name === name[1]) || BUILTIN.some((c) => c.name === name[1])) continue;
      let raw = ''; try { raw = fs.readFileSync(path.join(folder, d, f), 'utf8').replace(/\r/g, '').slice(0, 20000); } catch { continue; }
      const head = /^---\n([\s\S]*?)\n---\n?/.exec(raw), get = (k) => (head && (new RegExp(`^${k}:\\s*(.+)$`, 'm').exec(head[1]) || [])[1] || '').replace(/^["']|["']$/g, ''), prompt = (head ? raw.slice(head[0].length) : raw).trim(); if (!prompt) continue;
      out.push({ name: name[1], own: true, text: get('description') || prompt.split('\n')[0].slice(0, 80), arg: get('argument-hint') || (/\$ARGUMENTS|\$1/.test(prompt) ? 'Angaben' : ''), prompt });
    }
  }
  return out;
}
const list = (folder) => [...BUILTIN, ...(folder ? own(folder) : [])].map(({ prompt, ...c }) => c);

/** "/review nur die Anmeldung" -> what the brain is told. null = not a command. */
function expand(text, folder) {
  const m = /^\/([\w-]+)(?:\s+([\s\S]+))?$/.exec(String(text || '').trim()); if (!m) return null;
  const c = [...BUILTIN, ...(folder ? own(folder) : [])].find((x) => x.name === m[1].toLowerCase() || x.name === m[1]), args = (m[2] || '').trim();
  if (!c) return { unknown: m[1] }; if (c.ui) return { ui: c.name, args };
  if (!args && (c.name === 'plan' || c.name === 'fix' || c.name === 'explain')) return { needs: c.arg, name: c.name };
  const words = args.match(/"[^"]*"|\S+/g) || []; let p = c.prompt; const takes = /\$ARGUMENTS|\$[1-9]/.test(p);
  p = p.replace(/\$ARGUMENTS/g, () => args).replace(/\$([1-9])/g, (_, n) => (words[n - 1] || '').replace(/^"|"$/g, '')).replace('$ZUSATZ', () => (args ? '\nBeachte dabei: ' + args : ''));
  if (c.own && !takes && args) p += '\n\n' + args; return { name: c.name, prompt: p, plan: !!c.plan };
}
module.exports = { BUILTIN, list, expand, own };
