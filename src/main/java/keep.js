'use strict';
// Remembers the build files of the last build that worked. Small models like to „update“ a version number that was right, and then only guess.
const fs = require('fs');
const path = require('path');
const FILES = ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts', 'gradle.properties', 'pom.xml'];
const store = (dir) => path.join(dir, '.soul', 'bau-ok.json'), read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const lines = (t) => String(t || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^(\/\/|#)/.test(l));

function remember(dir) { const files = {}; for (const f of FILES) { const t = read(path.join(dir, f)); if (t !== null) files[f] = t; } try { fs.mkdirSync(path.dirname(store(dir)), { recursive: true }); fs.writeFileSync(store(dir), JSON.stringify({ files })); } catch {} }
/** After a wanted change of the version: what worked before is no longer the measure. */
function forget(dir) { try { fs.rmSync(store(dir), { force: true }); } catch {} }
/** What is different since then: [{ file, was, now }], lines only. */
function changed(dir, only, text) {
  let old = null; try { old = JSON.parse(read(store(dir))).files; } catch {} if (!old) return []; const out = [];
  for (const [file, t] of Object.entries(old)) { if (only && file !== only) continue; const a = lines(t), b = lines(only ? text : read(path.join(dir, file))), was = a.filter((l) => !b.includes(l)), now = b.filter((l) => !a.includes(l)); if (was.length || now.length) out.push({ file, was, now }); }
  return out;
}
const some = (l) => l.slice(0, 5).map((x) => `\`${x.slice(0, 160)}\``).join(' und ');
/** For a build that failed because of the build files. */
function back(dir) {
  const c = changed(dir); if (!c.length) return ''; return `Seit dem letzten Bau, der geklappt hat, sind die Baudateien anders. Nimm das zurück, rate keine Versionen:\n${c.map(({ file, was, now }) => `- ${file}: ${was.length ? `dort stand ${some(was)}${now.length ? `, jetzt ${some(now)}` : ', das fehlt jetzt'}` : `neu ist ${some(now)}`}`).join('\n')}`;
}
/** Right after such a file is written: was a version changed that has worked? */
function note(file, text) {
  const dir = path.dirname(file), c = changed(dir, path.basename(file), text)[0], was = c ? c.was.filter((l) => /version|\d+\.\d+/i.test(l)) : []; if (!was.length) return '';
  return `\nAchtung: Mit ${some(was)} ist das Projekt eingerichtet und baut damit. Ändere Versionen nur, wenn der Nutzer das will. Sonst stelle die Zeile jetzt wieder her.`;
}
module.exports = { remember, forget, changed, back, note, FILES };
