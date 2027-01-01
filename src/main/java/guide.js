'use strict';
// The Minecraft guide: chapters in guide/*.md, written for the brains and checked by compiling every example against the real game.
// Format of a chapter: "# title", "für: loaders", "wörter: search words", text, code blocks "```java <loader>/<File>.java", and at the
// end "ältere:" with lines "- <version>: how it was called up to that version". Chapters about one old version carry "version: 1.12.2 (1.9 bis 1.12.2)".
const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, 'guide');
const LOADERS = ['fabric', 'neoforge', 'forge', 'paper', 'datapack'];
const cmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
const plain = (t) => String(t).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const STOP = new Set('und oder der die das den dem des ein eine einen einem einer eines mit fuer von vom zum zur bei beim auf aus ist sind soll sollen wird werden kann koennen mir mich dir ich du er sie es wir ihr wie was wer bitte mach mache machen erstelle erstellen bau baue schreib schreibe programmiere neue neuen neues neuer minecraft mod mods plugin plugins version fabric neoforge forge paper spigot bukkit java the and for with that this auch noch dann wenn nicht mein meine meinen meiner eigene eigener eigenes eigenen hat haben gibt geben immer alle alles ganz einfach jetzt setzen setze setzt lassen laesst moechte will wollen gerade etwas dass damit sich nach ueber unter fuege hinzu dazu soll sowie bitte mehr weitere weiteren'.split(' '));
const words = (t) => [...new Set(plain(t).replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^a-z0-9.]+/).map((w) => w.replace(/^\.+|\.+$/g, '')).filter((w) => w.length > 2 && !STOP.has(w)))];

let chapters = null;
function parse(file) {
  const raw = fs.readFileSync(path.join(DIR, file), 'utf8').replace(/\r/g, ''), title = /^# (.+)$/m.exec(raw)[1].trim(), head = (k) => ((new RegExp('^' + k + ': *(.*)$', 'm').exec(raw) || [])[1] || '').trim();
  let body = raw.replace(/^# .+\n/, '').replace(/^(für|wörter|kern|version): .*\n/gm, '').trim(); const at = body.search(/^ältere:$/m), older = []; if (at >= 0) { for (const l of body.slice(at).split('\n').slice(1)) { const m = /^- (\d[\d.]*): (.+)$/.exec(l); if (m) older.push({ v: m[1], text: m[2] }); } body = body.slice(0, at).trim(); }
  const parts = []; let last = 0; for (const m of body.matchAll(/```(\w*)(?: (beide|fabric|neoforge|forge|paper)\/(\S+))?\n([\s\S]*?)```/g)) { if (m.index > last) parts.push({ text: body.slice(last, m.index).trim() }); parts.push({ lang: m[1], loader: m[2] || '', file: m[3] || '', code: m[4].trimEnd() }); last = m.index + m[0].length; } if (last < body.length) parts.push({ text: body.slice(last).trim() });
  const ver = /^(\S+) \((\S+) bis (\S+)\)/.exec(head('version'));
  return { file, version: ver ? { own: ver[1], from: ver[2], to: ver[3] } : null, id: file.replace(/^\d+-|\.md$/g, ''), title, loaders: head('für').split(/\s+/).filter(Boolean), keys: words(head('wörter')), title_: words(title), names: new Set(words(parts.map((p) => (p.file || '').replace(/\.java$/, '').replace(/([a-z])([A-Z])/g, '$1 $2')).join(' '))), text_: plain(parts.map((p) => p.text || '').join(' ')), code_: parts.map((p) => p.code || '').join('\n'), parts: parts.filter((p) => p.code || p.text), older, core: head('kern') === 'ja' };
}
function all() { if (!chapters) chapters = fs.readdirSync(DIR).filter((f) => f.endsWith('.md')).sort().map(parse); return chapters; }
const titles = () => all().filter((c) => !c.core).map((c) => c.title);
const contents = () => all().map((c) => `- ${c.title}`).join('\n');

const alike = (a, b) => a === b || (a.length > 3 && b.length > 3 && (a.startsWith(b) || b.startsWith(a) || (a.length > 5 && b.length > 5 && (a.includes(b) || b.includes(a)))));
const part = (w, k) => k.length > 3 && w.length > k.length && (w.endsWith(k) || w.replace(/(e|en|er|n|s)$/, '').endsWith(k)); // Rubinschwert is about a Schwert
const stem = (w) => { const x = w.replace(/(?:ungen|ung|end|test|ten|est|en|er|es|em|et|st|e|n|s|t)$/, ''); return x.length > 3 ? x : w; }; // teleportieren = teleportiert
let common = null; // in how many chapters a word is a keyword: "server" says little, "schwert" a lot
const weight = (c, k) => { if (c.version) return 1; if (!common) { common = new Map(); for (const x of all()) if (!x.version) for (const w of new Set(x.keys.map(stem))) common.set(w, (common.get(w) || 0) + 1); } return 1 / (1 + 0.35 * ((common.get(stem(k)) || 1) - 1)); };
function score(c, q, ids = []) {
  let n = 0; for (const i of ids) if (c.code_.includes(i)) n += 5;
  for (const w of q) { const t = stem(w); let best = 0; for (const k of c.keys) { const v = k === w || stem(k) === t ? 5 : part(w, k) ? 4.5 : alike(k, w) ? 3 : 0; if (v) best = Math.max(best, v * weight(c, k)); } n += best; if (c.title_.some((k) => alike(k, w) || stem(k) === t)) n += best ? 1.5 : 3; if (c.names.has(w)) n += 1; else if (w.length > 4 && c.text_.includes(w)) n += 0.7; }
  return n;
}
const fitting = (c, loader) => !loader || !c.loaders.length || c.loaders.includes(loader) || (loader === 'forge' && c.loaders.includes('neoforge'));

const ANCIENT = '1.12.2'; // up to here nearly nothing of today's code works, only chapters about those versions help
/** How well a chapter suits loader and version: 0 never, 1 fully. */
function suits(c, loader, version) {
  if (c.version) return !version ? 0.3 : cmp(version, c.version.from) >= 0 && cmp(version, c.version.to) <= 0 ? (fitting(c, loader) ? 1.6 : 0) : 0;
  if (!loader && c.loaders.length === 1 && c.loaders[0] === 'paper') return 0.4; return (fitting(c, loader) ? 1 : 0.25) * (version && cmp(version, ANCIENT) <= 0 && loader !== 'paper' ? 0.25 : 1);
}

/** Shared examples name what was registered like on Fabric. On NeoForge that is a holder, the thing itself comes from get(). */
const neo = (code) => code.replace(/\bMod(?:Items|Blocks|Tools|Food|Components|BlockEntities|Menus|Entities|Sounds|Rezepte)\.[A-Z][A-Z_]+\b(?!\s*[.(])/g, '$&.get()').replace(/\bModFluids\.[A-Z][A-Z_]+\b(?!\.get)/g, '$&.get()');

/** One chapter as text for this loader and version. Names of older versions are only shown to those who need them. */
function render(c, { loader = '', version = '' } = {}) {
  const L = [`## ${c.title}`], want = loader && loader !== 'datapack' ? loader : c.loaders.length === 1 ? c.loaders[0] : 'fabric', old = version ? c.older.filter((o) => cmp(o.v, version) >= 0) : [], past = !!version && old.length > 0;
  if (past) { L.push(`Dein Projekt ist für ${version}. Der Code unten zeigt die neueste Version. So hieß es früher (die Angaben gelten für die genannte Version und ältere, die letzte passt am besten):`, ...old.map((o) => `- ${o.v}: ${o.text}`)); }
  for (const p of c.parts) { if (p.text) { L.push(p.text); continue; } if (p.loader && p.loader !== want && !(p.loader === 'beide' && want !== 'paper')) continue; L.push((p.file ? `${p.file}:\n` : '') + '```' + p.lang + '\n' + (p.loader === 'beide' && want !== 'fabric' ? neo(p.code) : p.code) + '\n```'); }
  if (!past && !version && c.older.length) L.push('In älteren Versionen:', ...c.older.map((o) => `- ${o.v}: ${o.text}`)); return L.join('\n');
}

const CHECKED = '26.4.1'; // the version all examples without their own version were compiled and loaded with
const versionOf = (t) => (/\b(1\.\d{1,2}(?:\.\d{1,2})?|2[6-9]\.\d(?:\.\d)?)\b/.exec(t) || [])[1] || '';
const loaderOf = (t) => LOADERS.find((l) => new RegExp('\\b' + l, 'i').test(t)) || (/\b(spigot|bukkit|plugins?)\b/i.test(t) ? 'paper' : /datenpaket/i.test(t) ? 'datapack' : '');

/** The chapters that fit a topic, best first, as long as they fit into the budget (characters). */
function find(topic, { loader = '', version = '', budget = 14000, max = 3, min = 2.5, skip = [], own = false } = {}) {
  const q = words(topic).filter((w) => !/^[\d.]+$/.test(w)), ids = String(topic).match(/\b[a-zA-Z]+[a-z][A-Z]\w*\b/g) || []; version = version || versionOf(topic); loader = loader || loaderOf(topic);
  const hits = all().filter((c) => !skip.includes(c.title) && (!own || c.version)).map((c) => ({ c, n: (score(c, q, ids) + (c.version && version ? 2.5 : 0)) * suits(c, loader, version) })).filter((x) => x.n >= min).sort((a, b) => b.n - a.n), out = []; let room = budget;
  for (const { c, n } of hits.slice(0, max)) { if (out.length && n < hits[0].n * 0.3) break; const text = render(c, { loader, version }); if (text.length > room) { if (out.length) continue; const cut = text.slice(0, room), end = cut.lastIndexOf('\n```\n'); out.push({ title: c.title, text: `${end > room / 3 ? cut.slice(0, end + 4) : cut}\n(gekürzt, ganz mit minecraft_guide)` }); break; } room -= text.length; out.push({ title: c.title, text }); }
  return out;
}

const ABOUT = /minecraft|\bmods?\b|modding|\bfabric\b|\b(neo)?forge\b|\bpaper(mc)?\b|\bspigot\b|\bbukkit\b|datapack|datenpaket|resource ?pack|ressourcenpaket|\bcreeper|redstone|enderman|nether\b|\bplugin\b.*\bspielern?\b|\bspielern?\b.*\bplugin\b/i;
/** "ein Schwert für 1.12.2": a version of the game together with something from the game */
const VERSIONED = /\b(1\.(7\.10|8(\.\d)?|12(\.\d)?|1[3-9](\.\d)?|2[01](\.\d+)?)|2[6-9]\.\d(\.\d)?)\b/, THINGS = /schwert|spitzhacke|werkzeug|rüstung|\bblock|\bitems?\b|gegenst[aä]nd|\bmobs?\b|gegner|\berze?\b|rezept|biom|verzauber|trank|tränke|\bclient\b|kiste|truhe|inventar|\bofen\b|maschine|monster|\bboss\b|dimension|\bhud\b|partikel|spieler|redstone|\bwelt\b/i;
const isMinecraft = (text) => { const t = String(text || ''); return ABOUT.test(t) || (VERSIONED.test(t) && THINGS.test(t)); };
/** What every brain gets to read by itself as soon as it is about Minecraft: the basics once, then the chapters for this request.
 *  kind, version: of the open project · shown: titles that are still in the conversation */
const PLAYS = /launcher|modrinth|curseforge|mod-?pack|\b(install\w*|füge?|lade?|hol\w*|tausch\w*|ersetz\w*|nimm|pack\w*|öffne|start\w*|(de)?aktivier\w*|(aus|ein)schalt\w*|aktualisier\w*)\b.*\b(mods?|clients?|shader\w*|minecraft)\b/i, MAKES = /programmier|\bcod(e|en|est)\b|schreib|entwickl|erstell|\bbau(e|en|st)?\b|eigene[nrs]?\b|selbst|änder|modifizier|umbau|umstell|plugin|datapack|fehler|java\b/i;
/** Only about playing with finished mods: one short chapter is enough, nothing about code. */
const playing = (text) => PLAYS.test(text) && !MAKES.test(text);
function forPrompt(text, { kind = '', version = '', shown = [], budget = 9000 } = {}) {
  const play = all().find((c) => c.file === '70-spielen.md'); if (playing(text)) return shown.includes(play.title) ? null : { titles: [play.title], text: 'MINECRAFT-WISSEN (geprüft, gilt mehr als deine Erinnerung)\n\n' + render(play) };
  const game = ['fabric', 'neoforge', 'forge', 'paper'].includes(kind); if (!game && !shown.length && !isMinecraft(text)) return null;
  text = String(text).replace(/[^.!?\n]*\b(?:musst|brauchst|sollst) du (?:\S+ ){0,3}(?:nicht|kein\w*)\b[^.!?\n]*/gi, ' '); const loader = game ? kind : loaderOf(text), ver = version || versionOf(text), one = (c) => c.loaders.length === 1, own = !!ver && all().some((c) => c.version && suits(c, loader, ver)), L = [], titles = [];
  const basics = all().filter((c) => c.core && !shown.includes(c.title) && fitting(c, loader) && (c.version ? ver && suits(c, loader, ver) : !one(c) || c.loaders[0] === loader)).map((c) => ({ title: c.title, text: render(c, { loader, version: ver }) }));
  let room = budget; for (const c of basics) { L.push(c.text); titles.push(c.title); room -= c.text.length; }
  for (const c of find(text, { loader, version: ver, budget: Math.max(own ? budget * (budget < 10000 ? 0.5 : 0.7) : 2500, room), max: own ? 1 : 3, min: own ? 7 : 2.5, skip: [...shown, ...titles, ...(PLAYS.test(text) ? [] : [play.title])], own })) { L.push(c.text); titles.push(c.title); } if (!L.length || (!game && !isMinecraft(text) && titles.length === basics.length)) return null;
  const head = ['MINECRAFT-WISSEN (geprüft, gilt mehr als deine Erinnerung)']; if (ver && cmp(ver, CHECKED) > 0) head.push(`Dein Projekt ist für ${ver}, geprüft ist alles hier für ${CHECKED}. Was sich geändert hat, zeigt minecraft_lookup mit compare_with "${CHECKED}".`);
  if (basics.length) L.push(`Weitere Kapitel öffnest du mit minecraft_guide: ${all().filter((c) => !c.core && (own ? c.version && suits(c, loader, ver) : !c.version) && fitting(c, loader) && !titles.includes(c.title)).map((c) => c.title).join(', ')}.`); return { titles, text: [...head, ...L].join('\n\n') };
}
const idents = (t) => new Set((String(t).replace(/"(?:[^"\\]|\\.)*"|\/\/.*$/gm, '""').match(/[A-Za-z_]\w{3,}/g) || []).filter((w) => !/^(public|private|static|final|class|extends|return|void|this|super|else|import|null|true|false|String|float|double|boolean|Beispiel|Override)$/.test(w)));
let known = null; // in how many lines of all examples a name occurs: "Item" says little, "ToolMaterial" a lot
/** For code that does not compile: the lines of the checked examples that do the same thing right, with the constants they need. */
function example(lines, { loader = '', version = '' } = {}) {
  const fits = all().filter((c) => (c.version ? version && suits(c, loader, version) >= 1 : !version || cmp(version, '26') >= 0) && (c.version || fitting(c, loader))); if (!known) { known = new Map(); for (const c of all()) for (const l of c.code_.split('\n')) for (const w of idents(l)) known.set(w, (known.get(w) || 0) + 1); }
  const parts = fits.flatMap((c) => c.parts.filter((p) => p.lang === 'java' && p.code && (!p.loader || p.loader === 'beide' || !loader || p.loader === loader))), best = [];
  for (const line of lines) {
    const want = [...idents(line)].filter((w) => known.has(w)); let top = null;
    for (const p of parts) for (const [i, l] of p.code.split('\n').entries()) { if (/[,(+|&.]\s*$|^\s*(import|package|public class|@)/.test(l)) continue; const has = idents(l), n = want.filter((w) => has.has(w)).reduce((s, w) => s + 1 / Math.sqrt(known.get(w)), 0) - has.size * 0.015; if (n > 0.45 && (!top || n > top.n)) top = { n, p, i }; }
    if (top && !best.some((x) => x.p === top.p && x.i === top.i)) best.push(top);
  }
  const found = new Map(), add = (p, i) => { if (!found.has(p)) found.set(p, new Set()); found.get(p).add(i); }; // constants and small helper methods the line needs come along
  for (const { p, i } of best.sort((x, y) => y.n - x.n).filter((x) => x.n > best[0].n * 0.5).slice(0, 3)) {
    add(p, i); const code = p.code.split('\n'); if (/^\t\t/.test(code[i])) { let a = i, b = i; while (a > 0 && !/^\t\S/.test(code[a])) a--; while (b < code.length - 1 && !/^\t}/.test(code[b])) b++; if (b - a < 9) for (let k = a; k <= b; k++) add(p, k); } /* inside a small method: all of it */ for (const w of code[i].match(/\b[A-Z][A-Z_]{2,}\b/g) || []) { const d = code.findIndex((l) => new RegExp(`\\bfinal\\b[^=]*\\b${w}\\s*=`).test(l)); if (d >= 0) add(p, d); }
    for (const [, owner, name] of code[i].matchAll(/(?:\b([A-Z]\w+)\.|(?<![.\w]))([a-z]\w+)\(/g)) { const q = owner ? parts.find((x) => x.file === owner + '.java') : p; if (!q) continue; const l = q.code.split('\n'), d = l.findIndex((x) => new RegExp(`^\\s*(?:public |private )?static .*\\b${name}\\(.*\\{\\s*$`).test(x)); if (d < 0) continue; const ind = /^\s*/.exec(l[d])[0], e = l.findIndex((x, k) => k > d && x.startsWith(ind + '}')); if (e > d && e - d < 9) for (let k = d; k <= e; k++) add(q, k); }
  }
  const out = []; let n = 0; for (const [p, set] of found) { const code = p.code.split('\n'), l = [...set].sort((x, y) => x - y).map((i) => code[i].replace(/^\t/, '')); n += l.length; if (n > 24) break; const t = l.join('\n'); out.push(`${p.file ? p.file + ':\n' : ''}${p.loader === 'beide' && loader === 'neoforge' ? neo(t) : t}`); } return out.join('\n');
}

module.exports = { all, example, neo, find, render, titles, contents, forPrompt, isMinecraft, versionOf, loaderOf, CHECKED, cmp, LOADERS };
