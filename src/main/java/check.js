'use strict';
// Finds mistakes in mod resources that no compiler reports: the game would just show a purple and black block.
const fs = require('fs');
const path = require('path');
function walk(dir, out = []) { let es = []; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; } for (const e of es) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; }
const BUILTIN = /^(?:minecraft:)?(builtin\/|item\/generated|item\/handheld|block\/)/;
function checkResources(dir) {
  const res = path.join(dir, 'src', 'main', 'resources'), probs = []; if (!fs.existsSync(res)) return probs; const all = [...walk(res), ...walk(path.join(dir, 'src', 'main', 'generated')), ...walk(path.join(dir, 'src', 'client', 'resources'))], roots = [res, path.join(dir, 'src', 'main', 'generated'), path.join(dir, 'src', 'client', 'resources')];
  const has = (p) => roots.some((r) => fs.existsSync(path.join(r, p))), rel = (f) => path.relative(dir, f).split(path.sep).join('/'), data = new Map();
  for (const f of all) { const r = path.relative(roots.find((x) => f.startsWith(x + path.sep)) || res, f).split(path.sep).join('/'); if (/^(assets|data)\//.test(r) && /[^a-z0-9_./-]/.test(r)) probs.push(`${rel(f)}: Minecraft erlaubt hier nur Kleinbuchstaben, Ziffern, _ und -.`); if (!/\.(json|mcmeta)$/.test(f)) continue; try { data.set(r, JSON.parse(fs.readFileSync(f, 'utf8').replace(/"\$\{version\}"/g, '"1"'))); } catch (e) { probs.push(`${rel(f)}: kein gültiges JSON (${e.message.slice(0, 120)})`); } }
  const spaces = new Set([...data.keys(), ...all.map((f) => path.relative(res, f).split(path.sep).join('/'))].map((r) => (/^assets\/([^/]+)\//.exec(r) || [])[1]).filter(Boolean)); spaces.delete('minecraft');
  const own = (id) => { const m = /^([a-z0-9_.-]+):(.+)$/.exec(id || ''); return m && spaces.has(m[1]) ? m : null; }, model = (id, from) => { const m = own(id); if (m && !has(`assets/${m[1]}/models/${m[2]}.json`)) probs.push(`${from}: Modell ${id} fehlt (erwartet: assets/${m[1]}/models/${m[2]}.json)`); };
  const each = (o, fn) => { if (Array.isArray(o)) o.forEach((x) => each(x, fn)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { fn(k, v); each(v, fn); } };
  for (const [r, j] of data) {
    if (/^assets\/[^/]+\/(items|blockstates)\//.test(r)) each(j, (k, v) => { if (k === 'model' && typeof v === 'string' && !BUILTIN.test(v)) model(v, r); });
    if (/^assets\/[^/]+\/models\//.test(r)) { if (typeof j.parent === 'string') model(j.parent, r); for (const t of Object.values(j.textures || {})) { const s = t && typeof t === 'object' ? t.sprite : t, m = own(typeof s === 'string' ? s : ''); if (m && !has(`assets/${m[1]}/textures/${m[2]}.png`)) probs.push(`${r}: Textur ${s} fehlt (erwartet: assets/${m[1]}/textures/${m[2]}.png)`); } }
    const it = /^assets\/([^/]+)\/models\/item\/(.+)\.json$/.exec(r); if (it && data.size && [...data.keys()].some((x) => x.startsWith('assets/' + it[1] + '/items/')) && !data.has(`assets/${it[1]}/items/${it[2]}.json`) && !/_(pulling|inventory|layer|\d)/.test(it[2])) probs.push(`assets/${it[1]}/items/${it[2]}.json fehlt, ohne sie hat der Gegenstand kein Aussehen.`);
  }
  const mod = data.get('fabric.mod.json'); if (mod) { const src = ['src/main/java', 'src/client/java', 'src/main/kotlin'], there = (c) => src.some((s) => ['.java', '.kt'].some((x) => fs.existsSync(path.join(dir, s, c.split('::')[0].split('$')[0].replace(/\./g, '/') + x)))); for (const [k, l] of Object.entries(mod.entrypoints || {})) for (const e of [].concat(l)) { const c = typeof e === 'string' ? e : e.value; if (c && !there(c)) probs.push(`fabric.mod.json: Die Klasse ${c} (${k}) gibt es nicht.`); } for (const m of mod.mixins || []) { const f = typeof m === 'string' ? m : m.config; if (!has(f)) probs.push(`fabric.mod.json: ${f} fehlt.`); } }
  // created but never registered: compiles, and the game stops at the start
  if (mod) { const code = ['src/main/java', 'src/client/java'].flatMap((d) => walk(path.join(dir, d))).filter((f) => f.endsWith('.java')).map((f) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')).join('\n'); for (const [made, what] of [[/\.setId\s*\(|new (?:Item|BlockItem)\s*\(/, 'Gegenstände oder Blöcke']]) if (made.test(code) && !/Registry\s*\.\s*register\w*\s*\(|\bItems\.registerItem\s*\(|\bBlocks\.register\s*\(|PolymerItem/.test(code)) probs.push(`Im Code werden ${what} erzeugt, aber nirgends angemeldet. Es fehlt Registry.register(BuiltInRegistries.ITEM, key, item), sonst startet das Spiel nicht.`); }
  const yml = path.join(res, 'plugin.yml'); if (fs.existsSync(yml)) { const c = (/^main:\s*['"]?([\w.]+)/m.exec(fs.readFileSync(yml, 'utf8')) || [])[1]; if (!c) probs.push('plugin.yml: main fehlt.'); else if (!fs.existsSync(path.join(dir, 'src/main/java', c.replace(/\./g, '/') + '.java'))) probs.push(`plugin.yml: Die Klasse ${c} gibt es nicht.`); }
  return [...new Set(probs)];
}
module.exports = { checkResources };
