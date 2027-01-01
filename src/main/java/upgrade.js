'use strict';
// Moves a mod or plugin to another Minecraft version. Nothing about single versions is written down here: both games are
// compared as they are, and only where the project uses them. So it also works for versions that come out later.
const fs = require('fs');
const path = require('path');
const P = require('./project');
const { line } = require('./classfile');

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
function walk(dir, ok, out = []) { let l = []; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch {} for (const e of l) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f, ok, out); else if (ok(f)) out.push(f); } return out; }

/** The build files for the new version: only versions are replaced, everything the user added stays. Returns { path: text }. */
function buildFiles(dir, kind, v) {
  const out = {}, put = (rel, fn) => { const f = path.join(dir, rel), t = read(f); if (!t) return; const n = fn(t); if (n !== t) out[rel] = n; }, prop = (t, k, x) => t.replace(new RegExp(`^(${k}\\s*=\\s*).*$`, 'm'), `$1${x}`), plug = (t, id, now, x) => t.replace(new RegExp(`(id\\s*\\(?\\s*['"])${id}(['"]\\s*\\)?\\s*version\\s*['"])[^'"]+`), `$1${now}$2${x}`);
  const made = P.files(kind, v, { names: P.names({ name: 'Muster' }), name: 'Muster' }).files;
  put('gradle.properties', (t) => { t = prop(t, 'minecraft_version', v.mc); if (kind === 'fabric') t = prop(prop(t, 'loader_version', v.loader), 'fabric_api_version', v.api); if (kind === 'neoforge') t = prop(t, 'neo_version', v.neo); return t; });
  const build = (t) => {
    t = t.replace(/(options\.release(?:\.set\(|\s*=\s*)\s*)\d+/g, `$1${v.java}`).replace(/(JavaLanguageVersion\.of\(\s*)\d+/g, `$1${v.java}`).replace(/(JavaVersion\.VERSION_)[\d_]+/g, `$1${v.java}`);
    if (kind === 'fabric') { const mapped = v.plugin.endsWith('remap'); t = t.replace(/(id\s*\(?\s*['"])(?:net\.fabricmc\.)?fabric-loom(?:-remap)?(['"]\s*\)?\s*version\s*)(?:['"][^'"]+['"]|"\$\{[^}]+\}")/, `$1${v.plugin}$2'${v.loom}'`); if (mapped) { if (!/^\s*mappings\b/m.test(t)) t = t.replace(/^(\s*)(minecraft\s*\(?\s*["']com\.mojang:minecraft.*)$/m, '$1$2\n$1mappings loom.officialMojangMappings()'); t = t.replace(/^(\s*)implementation(\s*\(?\s*["']net\.fabricmc)/gm, '$1modImplementation$2'); } else t = t.replace(/^[ \t]*mappings\b.*\n/gm, '').replace(/\bmod(Implementation|Api|CompileOnly|RuntimeOnly|LocalRuntime)\b/g, (m, a) => a[0].toLowerCase() + a.slice(1)); }
    if (kind === 'neoforge') t = plug(t, 'net\\.neoforged\\.moddev', 'net.neoforged.moddev', v.dev);
    if (kind === 'paper') { t = t.replace(/(io\.papermc\.paper:paper-api:)[^'"]+/g, `$1${v.api}`); if (v.run) t = plug(t, 'xyz\\.jpenilla\\.run-paper', 'xyz.jpenilla.run-paper', v.run); } return t;
  };
  put('build.gradle', build); put('build.gradle.kts', build); put('gradle/wrapper/gradle-wrapper.properties', (t) => (P.cmp((/gradle-([\d.]+)-/.exec(t) || [])[1] || '0', P.GRADLE.version) < 0 ? made['gradle/wrapper/gradle-wrapper.properties'] : t));
  put('src/main/resources/fabric.mod.json', (t) => t.replace(/("minecraft"\s*:\s*)"[^"]*"/, `$1"~${v.mc}"`).replace(/("java"\s*:\s*)"[^"]*"/, `$1">=${v.java}"`).replace(/("fabricloader"\s*:\s*)"[^"]*"/, `$1">=${v.loader}"`));
  put('src/main/resources/META-INF/neoforge.mods.toml', (t) => t.replace(/(modId\s*=\s*"(neoforge|minecraft)"[\s\S]*?versionRange\s*=\s*)"[^"]*"/g, (m, a, id) => `${a}"${id === 'neoforge' ? `[${v.neo},)` : `[${v.mc}]`}"`));
  put('src/main/resources/plugin.yml', (t) => t.replace(/^(api-version:\s*).*$/m, `$1'${v.mc.split('.').slice(0, 2).join('.')}'`));
  for (const f of walk(path.join(dir, 'src', 'main', 'resources'), (x) => /mixins\.json$/.test(x))) put(path.relative(dir, f).replace(/\\/g, '/'), (t) => t.replace(/("compatibilityLevel"\s*:\s*)"JAVA_\d+"/, `$1"JAVA_${v.java}"`));
  return out;
}

const short = (n) => n.split(/[.$]/).pop(), nice = (n) => n.replace(/\$/g, '.');
const shape = (m) => m.name + (m.params ? `(${m.params.map((t) => t.split('.').pop()).join(',')})` : '');

/** Where something may have gone: a constant that lives in another class now, or a method with a new name that takes and returns the same. */
async function elsewhere(a, b, f, now, n, lost) {
  const out = await b.today(n), old = [...lost.values()].filter((x) => x.m.name === n); if (!out.length && old.some((x) => x.m.type)) { await b.readMembers(); const t = short(old.find((x) => x.m.type).m.type), l = (b.members.get(n.toLowerCase().replace(/_/g, '')) || []).filter(([c, m]) => m.name === n && m.type && /^net\.minecraft\./.test(c.name)), same = l.filter(([, m]) => short(m.type) === t); for (const [c, m] of same.length ? same : l) out.push(`${nice(c.name)}: ${line(c, m)}`); }
  if (!out.length) { const had = new Set(a.all(f).map((x) => x.m.name)), sig = (m) => `${(m.params || []).map(short).join()}>${short(m.ret || '')}`, want = new Set(old.filter((x) => x.m.params && x.m.params.length).map((x) => sig(x.m))), hits = new Map(); for (const x of now) if (x.m.params && !had.has(x.m.name) && want.has(sig(x.m))) hits.set(x.m.name, (hits.get(x.m.name) || 0) + 1); for (const [k] of [...hits].sort((p, q) => q[1] - p[1]).slice(0, 2)) { const x = now.find((y) => y.m.name === k && want.has(sig(y.m))); out.push(`vielleicht ${line(x.c, x.m)}`); } }
  return out.slice(0, 3);
}
/** Compares the two games at the places the source uses. a, b: old and new game. Returns { moved: Map(old import -> new), text }. */
async function compareCode(a, b, files) {
  const moved = new Map(), L = [], todo = new Map(), told = new Set();
  for (const { rel, text } of files) {
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), names = new Set([...code.matchAll(/^import\s+(?:static\s+)?(net\.minecraft\.[\w.]+)\s*;/gm)].map((m) => m[1])), used = new Set([...code.matchAll(/[.:]\s*(\w+)|@Override[^{;]*?\b(\w+)\s*\(/g)].map((m) => m[1] || m[2]));
    for (const n of names) { let f = a.rank(a.lookup(n))[0], x = n; while (!f && x.includes('.')) { x = x.slice(0, x.lastIndexOf('.')); f = /\.[A-Z]/.test(x) ? a.rank(a.lookup(x))[0] : null; } if (!f) continue; if (!todo.has(f)) todo.set(f, { files: new Set(), used: new Set() }); const t = todo.get(f); t.files.add(rel); for (const u of used) t.used.add(u); }
  }
  for (const [f, { files: where, used }] of todo) {
    const at = [...where].slice(0, 3).join(', '); let g = b.byName.has(f) ? f : ''; if (!g) { const same = b.rank(b.exact(short(f))).filter((x) => /^(net\.minecraft|com\.mojang)\./.test(x) && x.includes('$') === f.includes('$')); if (same.length === 1) { g = same[0]; moved.set(nice(f), nice(g)); } }
    if (!g) { const s = b.similar(short(f), 4); L.push(`- ${nice(f)} gibt es nicht mehr (${at}).${s.length ? ` Ähnlich: ${s.map(nice).join(', ')}` : ''}`); continue; }
    const now = b.all(g), nk = new Set(now.map((x) => shape(x.m))), lost = new Map(); for (const { c, m } of a.all(f)) if (m.name !== '<init>' && used.has(m.name) && !nk.has(shape(m)) && !lost.has(shape(m)) && (c.name || '').startsWith('net.minecraft') && !told.has(c.name + shape(m))) { told.add(c.name + shape(m)); lost.set(shape(m), { c, m }); } if (!lost.size) continue;
    const byName = new Map(); for (const x of lost.values()) { if (!byName.has(x.m.name)) byName.set(x.m.name, []); byName.get(x.m.name).push(line(x.c, x.m)); } const rows = [];
    for (const [n, old] of [...byName].slice(0, 8)) { const here = now.filter((x) => x.m.name === n).slice(0, 4).map((x) => line(x.c, x.m)), t = here.length ? [] : await elsewhere(a, b, f, now, n, lost); rows.push(...old.slice(0, 2).map((l) => `    alt: ${l}`), ...(here.length ? here.map((x) => `    neu: ${x}`) : t.length ? t.map((x) => `    heute: ${x}`) : ['    neu: heißt anders oder ist weg, nachsehen mit java_api'])); } L.push(`- ${nice(g)} (${at})`, ...rows);
  }
  return { moved, text: L.join('\n') };
}

/** Which keys a JSON file has, lists taken together: two files with the same outline follow the same format. */
function outline(x, at = '', out = new Set()) { if (Array.isArray(x)) x.forEach((y) => outline(y, at + '[]', out)); else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) { const p = `${at}.${/^#?[\w.-]+:[\w./-]+$/.test(k) || /^[A-Z#*]$/.test(k) ? '*' : k}`; out.add(p); outline(y, p, out); } else out.add(`${at}=${typeof x}`); return out; }
const parse = (e) => { try { return JSON.parse(e.read().toString('utf8')); } catch { return null; } }, flat = (x, n = 700) => { const t = JSON.stringify(x); return t.length > n ? t.slice(0, n) + ' …' : t; };
/** Compares how the game itself writes the kinds of files the project has. Returns { renames: [[from, to]], text }. */
function compareFormats(a, b, dir) {
  const root = path.join(dir, 'src', 'main', 'resources'), mine = walk(root, (f) => /\.(json|nbt)$/.test(f)).map((f) => path.relative(root, f).replace(/\\/g, '/')), L = [], renames = new Map(), kinds = new Map(), A = new Map(a.files.map((e) => [e.name, e])), B = new Map(b.files.map((e) => [e.name, e]));
  const folder = (n) => { const p = n.split('/'); return p[2] === 'worldgen' || p[2] === 'tags' ? p.slice(2, p[3] === 'worldgen' ? 5 : 4).join('/') : p[2]; }, top = (m, side) => { const s = new Map(); for (const n of m.keys()) if (n.startsWith(side + '/minecraft/') && n.split('/').length > 3) { const k = folder(n); if (!s.has(k)) s.set(k, []); s.get(k).push(n); } return s; };
  for (const side of ['data', 'assets']) {
    const ta = top(A, side), tb = top(B, side);
    for (const rel of mine.filter((f) => f.startsWith(side + '/') && f.split('/').length > 3)) { const k = folder(rel); let j = null; if (rel.endsWith('.json')) try { j = JSON.parse(read(path.join(root, rel))); } catch {} const type = j && typeof j.type === 'string' ? j.type : '', id = `${side}|${k}|${type}`; if (!kinds.has(id)) kinds.set(id, { side, k, type, rel, j }); }
    for (const [, x] of kinds) {
      if (x.side !== side || !ta.has(x.k)) continue; const olds = ta.get(x.k), base = (n) => n.split('/').slice(2 + x.k.split('/').length).join('/'); let target = x.k;
      if (!tb.has(x.k)) { const names = new Set(olds.map(base)), best = [...tb].map(([k, l]) => [k, l.filter((n) => names.has(n.split('/').slice(2 + k.split('/').length).join('/'))).length]).sort((p, q) => q[1] - p[1])[0]; if (best && best[1] >= Math.min(3, olds.length)) { target = best[0]; renames.set(`${side}/*/${x.k}`, `${side}/*/${target}`); } else { L.push(`- Den Ordner ${side}/<id>/${x.k} gibt es in ${b.version} nicht mehr (z. B. ${x.rel}).`); continue; } }
      // a format counts as changed when most of the game's own files of this kind are written differently now
      const oM = x.j ? outline(x.j) : null, tried = [], hit = []; for (const n of olds) { if (tried.length >= 15) break; const e = B.get(`${side}/minecraft/${target}/${base(n)}`), ja = e && parse(A.get(n)); if (!ja || (x.type && ja.type !== x.type)) continue; const jb = parse(e); if (!jb) continue; tried.push(n); const ob = outline(jb), gone = [...outline(ja)].filter((k) => !ob.has(k)); if (gone.length && (!oM || gone.some((k) => oM.has(k)))) hit.push([n, ja, jb]); }
      if (hit.length && hit.length >= tried.length * 0.5) { const [n, ja, jb] = hit.sort((p, q) => JSON.stringify(p[1]).length - JSON.stringify(q[1]).length)[0]; L.push(`- ${side}/<id>/${target}${x.type ? ` mit type ${x.type}` : ''}, so schreibt es das Spiel selbst (${base(n)}):`, `    alt: ${flat(ja)}`, `    neu: ${flat(jb)}`); }
    }
    for (const k of ['items']) if (side === 'assets' && !ta.has(k) && tb.has(k) && mine.some((f) => /^assets\/[^/]+\/models\/item\//.test(f))) L.push(`- Neu Pflicht: assets/<id>/${k}/<name>.json für jeden Gegenstand, zum Beispiel: ${flat(parse(B.get(tb.get(k)[0])), 300)}`);
  }
  return { renames: [...renames], text: L.join('\n') };
}
module.exports = { buildFiles, compareCode, compareFormats, outline, walk };
