'use strict';
// Finds mistakes in mod resources that no compiler reports: the game would just show a purple and black block.
const fs = require('fs');
const path = require('path');
const { cmp } = require('./project');
const { readZip } = require('../zip');
const games = new Map(); // jar -> names of the game's own models and textures
/** What Minecraft itself brings, from the libraries the project was loaded with. Null when they are not there yet, or come without pictures (old Forge). */
function gameFiles(dir) {
  let jars = []; try { jars = JSON.parse(fs.readFileSync(path.join(dir, '.soul', 'java-classpath.json'), 'utf8')).jars; } catch { return null; }
  for (const j of jars.filter((x) => /minecraft|forge/i.test(path.basename(x)))) { if (!games.has(j)) { let l = new Set(); try { l = new Set(readZip(fs.readFileSync(j)).map((e) => e.name).filter((n) => /^assets\/minecraft\/(models|textures)\//.test(n))); } catch {} games.set(j, l); } if (games.get(j).size > 500) return games.get(j); } return null;
}
function walk(dir, out = []) { let es = []; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; } for (const e of es) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; }
/** Width and height from the head of a PNG, null when it is none. */
function pngSize(f) { const b = Buffer.alloc(24); let fd; try { fd = fs.openSync(f, 'r'); if (fs.readSync(fd, b, 0, 24, 0) < 24 || b.readUInt32BE(0) !== 0x89504e47) return null; } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); } const w = b.readUInt32BE(16), h = b.readUInt32BE(20); return w && h ? { w, h } : null; }
const BUILTIN = /^(?:minecraft:)?(builtin\/|item\/generated|item\/handheld|block\/)/;
/** Where the game really looks for recipes, loot and tags, if this file lies in the wrong place. */
function rightPlace(r) { const m = /^assets\/([^/]+)\/(data\/.*|recipe\/.*|loot_table\/.*|advancement\/.*|tags\/.*)$/.exec(r); return m ? `src/main/resources/${m[2].startsWith('data/') ? m[2] : `data/${m[1]}/${m[2]}`}` : ''; }
/** The recipe format changed with 1.20.5 (result) and 1.21.2 (ingredients). The game skips a recipe in the old format without stopping, so nobody notices. */
function oldRecipe(j, mc) {
  if (!j || typeof j.type !== 'string' || !/^(minecraft:)?(crafting_|smelting|blasting|smoking|campfire|stonecutting|smithing)/.test(j.type) || !mc || cmp(mc, '1.20.5') < 0) return ''; const out = [];
  if (j.result && typeof j.result === 'object' && j.result.item && !j.result.id) out.push(`"result":{"id":"${j.result.item}"${j.result.count > 1 ? `,"count":${j.result.count}` : ''}} statt "item"`);
  const plain = (o) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === 1 && (o.item || o.tag), all = [...Object.entries(j.key || {}), ...[].concat(j.ingredients || [], j.ingredient || [], j.base || [], j.addition || [], j.template || []).map((o) => ['', o])], old = cmp(mc, '1.21.2') < 0 ? null : all.find(([, o]) => plain(o));
  if (old) { const [k, o] = old, v = o.item ? o.item : '#' + o.tag; out.push(`Zutaten direkt als Text, also ${k ? `"${k}":` : ''}"${v}" statt ${k ? `"${k}":` : ''}${JSON.stringify(o)}`); } return out.length ? `Altes Rezeptformat, Minecraft ${mc} überspringt das Rezept. Richtig: ${out.join('; ')}.` : '';
}
const version = (dir) => { try { return (/^(?:minecraft_version|minecraftVersion)\s*=\s*(\S+)/m.exec(fs.readFileSync(path.join(dir, 'gradle.properties'), 'utf8')) || [])[1] || ''; } catch { return ''; } };
const SHOWS = ['empty', 'model', 'range_dispatch', 'special', 'composite', 'bundle/selected_item', 'select', 'condition']; // ItemModels of the game
/** Since 1.21.4 a file in items/ says which model an item shows. Without "model" it is a purple and black block. */
function badItem(j, r, mc) {
  const m = /^assets\/([^/]+)\/items\/(.+)\.json$/.exec(r); if (!m || !j || typeof j !== 'object' || Array.isArray(j) || !mc || cmp(mc, '1.21.4') < 0) return ''; const right = `Richtig: {"model":{"type":"minecraft:model","model":"${m[1]}:item/${m[2]}"}}, bei einem Block "${m[1]}:block/${m[2]}".`, t = j.model && typeof j.model === 'object' ? String(j.model.type || '') : '';
  if (!j.model) return `"model" fehlt, der Gegenstand hätte kein Aussehen. ${right}`; const own = /^(?:minecraft:)?([a-z0-9_/]+)$/.exec(t);
  if (!t || (own && !SHOWS.includes(own[1]))) return `${t ? `"type":"${t}" gibt es hier nicht` : '"type" fehlt in "model"'}, der Gegenstand hätte kein Aussehen. ${right} Was sonst noch darin stand, zum Beispiel "textures", gehört in src/main/resources/assets/${m[1]}/models/item/${m[2]}.json.`;
  return own && own[1] === 'model' && typeof j.model.model !== 'string' ? `In "model" fehlt das Modell selbst. ${right}` : '';
}
/** Everything that is registered with a name that stands in the code: [registry, name]. Variables are followed inside their file, names handed to a helper method are left out. */
function registered(text) {
  const out = []; for (const m of text.matchAll(/\bRegistry\s*\.\s*register\s*\(\s*BuiltInRegistries\s*\.\s*(\w+)\s*,\s*/g)) {
    let d = 0, i = m.index + m[0].length, e = ''; for (; i < text.length; i++) { const c = text[i]; if (c === '(') d++; else if (c === ')' && !d--) break; else if (c === ',' && !d) break; e += c; }
    for (let n = 0; n < 4 && !e.includes('"'); n++) { const v = (e.match(/(?<![.\w])[a-z]\w*(?!\w*\s*[(.])/g) || []).pop(); if (!v) break; const all = [...text.slice(0, m.index).matchAll(new RegExp(`[\\w>\\]]\\s+${v}\\s*=\\s*([^;]+);`, 'g'))]; if (!all.length) break; e = all.pop()[1]; }
    const l = /"([^"]*)"[)\s]*$/.exec(e); if (l) out.push([m[1], l[1].split(':').pop()]); // ("rubin", name) is not known
  }
  for (const m of text.matchAll(/\b(ITEMS|BLOCKS)\s*\.\s*register\w*\(\s*"([a-z0-9_./-]+)"/g)) out.push([m[1].slice(0, -1), m[2]]); return out;
}
/** Names given to an own helper method that registers them: ModItems.register("rubin_axt", …). Returns [registry, name] like registered(). */
function handed(files) {
  const out = [], help = []; for (const t of files) for (const m of t.matchAll(/[\w>\]]\s+(\w+)\s*\(\s*(?:final\s+)?String\s+(\w+)[^){;]*\)\s*\{/g)) {
    let d = 1, i = m.index + m[0].length; for (; i < t.length && d; i++) d += t[i] === '{' ? 1 : t[i] === '}' ? -1 : 0; const body = t.slice(m.index + m[0].length, i); if (!/\bRegistry\s*\.\s*register\s*\(/.test(body) || new RegExp(`\\+\\s*${m[2]}\\b|\\b${m[2]}\\s*\\+`).test(body)) continue;
    const regs = ['ITEM', 'BLOCK'].filter((r) => new RegExp(`register\\s*\\(\\s*BuiltInRegistries\\s*\\.\\s*${r}\\b`).test(body)); if (regs.length) help.push({ name: m[1], cls: (/\bclass\s+(\w+)/.exec(t) || [])[1], file: t, regs });
  }
  for (const h of help) for (const t of files) for (const c of t.matchAll(new RegExp(`(?:\\b(\\w+)\\s*\\.\\s*|(?<![.\\w]))${h.name}\\s*\\(\\s*"([a-z0-9_./-]+)"\\s*[,)]`, 'g'))) if (c[1] ? c[1] === h.cls : t === h.file) for (const r of h.regs) out.push([r, c[2]]);
  return out;
}
const TOOL = [[/(sword|schwert)$/, 'sword(MATERIAL, 3, -2.4F)'], [/(pickaxe|spitzhacke)$/, 'pickaxe(MATERIAL, 1, -2.8F)'], [/(shovel|schaufel)$/, 'shovel(MATERIAL, 1.5F, -3)'], [/((?<!pick)axe|axt)$/, 'axe(MATERIAL, 5, -3)'], [/(hoe|(?<!spitz)hacke)$/, 'hoe(MATERIAL, -3, 0)']];
/** Right after a resource file is written: is it in the right place, and in the format of this version? */
function resourceNote(file, text) {
  const top = path.dirname(file), base = path.basename(file); if (/^(fabric\.mod\.json|plugin\.yml|paper-plugin\.yml)$/.test(base) && ['build.gradle', 'build.gradle.kts', 'pom.xml'].some((f) => fs.existsSync(path.join(top, f)))) { const there = fs.existsSync(path.join(top, 'src', 'main', 'resources', base)); return `\nDort wird diese Datei nicht gelesen. Sie gehört nach src/main/resources/${base}${there ? ', und dort liegt schon eine: lies und ändere diese' : ''}. Lösche die falsche mit delete_path.`; }
  const out0 = /^(.*?)[\\/]((?:assets|data)[\\/].+)$/.exec(file); if (out0 && version(out0[1])) return `\nDort liest das Spiel diese Datei nicht. Sie gehört nach src/main/resources/${out0[2].replace(/\\/g, '/')}. Speichere sie dort mit write_file und lösche diese hier mit delete_path.`;
  const m = /^(.*)[\\/]src[\\/](?:main|client)[\\/]resources[\\/]((?:assets|data)[\\/].+)$/.exec(file); if (!m) return ''; const place = rightPlace(m[2].replace(/\\/g, '/')), out = []; if (place) out.push(`Dort liest das Spiel diese Datei nicht. Sie gehört nach ${place}. Speichere sie dort mit write_file und lösche diese hier mit delete_path.`);
  if (/^assets[\\/][^\\/]+[\\/]items[\\/].+\.json$/.test(m[2])) { try { const o = badItem(JSON.parse(text), m[2].replace(/\\/g, '/'), version(m[1])); if (o) out.push(o); } catch {} }
  if (/[\\/]recipe[\\/].+\.json$/.test(m[2])) { try { const o = oldRecipe(JSON.parse(text), version(m[1])); if (o) out.push(o); } catch {} } return out.length ? `\n${out.join('\n')}` : '';
}
/** Registered, but without a look or a name in the game. Nothing is said when the files are generated, or the look comes from the code. */
function bare({ names, blocks, code, has, data, mc, ns }) {
  const out = []; if (!ns || !mc || /DataGenerator|ModelProvider|BlockModelGenerators|ITEM_MODEL|PolymerItem|setModelId|\.modelId\s*\(/.test(code)) return out; const R = `src/main/resources/assets/${ns}`, a = `assets/${ns}`, now = cmp(mc, '1.21.4') >= 0;
  for (const n of names) { if (has(`${a}/models/item/${n}.json`) || (now && has(`${a}/items/${n}.json`))) continue; const b = blocks.has(n); out.push(`"${n}" hat im Spiel kein Aussehen. Es fehlt ${now ? `${R}/items/${n}.json: {"model":{"type":"minecraft:model","model":"${ns}:${b ? 'block' : 'item'}/${n}"}}${b ? '' : ' und dazu '}` : ''}${b ? (now ? '' : `${R}/models/item/${n}.json: {"parent":"${ns}:block/${n}"}`) : `${R}/models/item/${n}.json mit einer Textur textures/item/${n}.png`}.`); }
  for (const n of blocks) if (!has(`${a}/blockstates/${n}.json`)) out.push(`Der Block "${n}" hat im Spiel kein Aussehen. Es fehlt ${R}/blockstates/${n}.json: {"variants":{"":{"model":"${ns}:block/${n}"}}} und dazu ${R}/models/block/${n}.json mit einer Textur.`);
  if (/ITEM_NAME|CUSTOM_NAME|overrideDescription|getName\s*\(|descriptionId/.test(code)) return out; const lang = data.get(`${a}/lang/en_us.json`) || {}, no = [...[...names].filter((n) => !blocks.has(n)).map((n) => `item.${ns}.${n}`), ...[...blocks].map((n) => `block.${ns}.${n}`)].filter((k) => !(k in lang));
  if (no.length) out.push(`Ohne Namen, im Spiel stünde nur "${no[0]}". Ergänze in ${R}/lang/en_us.json und de_de.json: ${no.slice(0, 8).map((k) => `"${k}": "…"`).join(', ')}.`);
  const odd = no.length ? Object.keys(lang).filter((k) => new RegExp(`^(item|block)\\.${ns}\\.[a-z0-9_]+$`).test(k) && !names.has(k.split('.').pop()) && !blocks.has(k.split('.').pop())) : [];
  if (odd.length) out.push(`${R}/lang/en_us.json hat Namen für ${odd.slice(0, 6).map((k) => `"${k}"`).join(', ')}, so ist aber nichts angemeldet. Im Java-Code heißt es ${[...new Set([...names, ...blocks])].slice(0, 10).map((n) => `"${n}"`).join(', ')}. Ändere die Schlüssel in der Sprachdatei, nicht die Anmeldung im Java-Code.`); return out;
}
/** seen: names of the game's own files, to recognise models and textures that Minecraft does not have. */
function checkResources(dir, seen = gameFiles(dir)) {
  const res = path.join(dir, 'src', 'main', 'resources'), probs = []; if (!fs.existsSync(res)) return probs; const all = [...walk(res), ...walk(path.join(dir, 'src', 'main', 'generated')), ...walk(path.join(dir, 'src', 'client', 'resources'))], roots = [res, path.join(dir, 'src', 'main', 'generated'), path.join(dir, 'src', 'client', 'resources')];
  const has = (p) => roots.some((r) => fs.existsSync(path.join(r, p))), rel = (f) => path.relative(dir, f).split(path.sep).join('/'), data = new Map(), at = new Map();
  for (const f of all) { const r = path.relative(roots.find((x) => f.startsWith(x + path.sep)) || res, f).split(path.sep).join('/'); if (/^(assets|data)\//.test(r) && /[^a-z0-9_./-]/.test(r)) probs.push(`${rel(f)}: Minecraft erlaubt hier nur Kleinbuchstaben, Ziffern, _ und -.`); const lost = rightPlace(r); if (lost) probs.push(`${rel(f)}: Das liest das Spiel dort nicht. Rezepte, Beute und Tags gehören nach ${lost}.`);
    if (/^assets\/[^/]+\/textures\/(item|block)\/.+\.png$/.test(r)) { const s = pngSize(f); if (!s) probs.push(`${rel(f)}: kein gültiges Bild. Mit pixel_image malen.`); else if (s.h % s.w) probs.push(`${rel(f)}: ${s.w}x${s.h} Pixel, Texturen müssen quadratisch sein (16x16).`); }
    if (!/\.(json|mcmeta)$/.test(f)) continue; at.set(r, rel(f)); try { data.set(r, JSON.parse(fs.readFileSync(f, 'utf8').replace(/"\$\{version\}"/g, '"1"'))); } catch (e) { probs.push(`${rel(f)}: kein gültiges JSON (${e.message.slice(0, 120)})`); } }
  const spaces = new Set([...data.keys(), ...all.map((f) => path.relative(res, f).split(path.sep).join('/'))].map((r) => (/^assets\/([^/]+)\//.exec(r) || [])[1]).filter(Boolean)); spaces.delete('minecraft');
  const own = (id) => { const m = /^([a-z0-9_.-]+):(.+)$/.exec(id || ''); return m && spaces.has(m[1]) ? m : null; }, model = (id, from) => {
    const m = own(id), g = /^(?:minecraft:)?([a-z0-9_./-]+)$/.exec(id || ''); if (m && !has(`assets/${m[1]}/models/${m[2]}.json`)) probs.push(`${from}: Modell ${id} fehlt. Lege die Datei src/main/resources/assets/${m[1]}/models/${m[2]}.json an${m[2].startsWith('item/') ? `, zum Beispiel {"parent":"minecraft:item/generated","textures":{"layer0":"${m[1]}:${m[2]}"}}, bei Schwertern und Werkzeugen "minecraft:item/handheld"` : ''}.`);
    if (seen && g && !/^(builtin|neoforge|forge)\//.test(g[1]) && !seen.has(`assets/minecraft/models/${g[1]}.json`) && !has(`assets/minecraft/models/${g[1]}.json`)) { const l = [...data.keys()].map((k) => /^assets\/([^/]+)\/models\/(.+)\.json$/.exec(k)).filter((k) => k && path.posix.basename(k[2]) === path.posix.basename(g[1]) && !from.endsWith(`/models/${k[2]}.json`)), mine = l.find((k) => k[2].startsWith('block/') === /\/blockstates\//.test(from)) || l[0]; probs.push(`${from}: Ein Modell "${id}" gibt es in Minecraft nicht, im Spiel wäre das lila-schwarz. ${mine ? `Richtig ist "${mine[1]}:${mine[2]}"` : g[1].startsWith('block/') ? 'Für einfache Blöcke: "minecraft:block/cube_all" mit "textures":{"all":"…"}' : 'Für Schwerter und Werkzeuge: "minecraft:item/handheld", sonst "minecraft:item/generated", dazu "textures":{"layer0":"…"}'}.`); }
  };
  const each = (o, fn) => { if (Array.isArray(o)) o.forEach((x) => each(x, fn)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { fn(k, v); each(v, fn); } };
  const mc = version(dir);
  for (const [r, j] of data) {
    const f = at.get(r); if (/(^|\/)data\/[^/]+\/recipe\//.test(r)) { const o = oldRecipe(j, mc); if (o) probs.push(`${f}: ${o}`); } const look = badItem(j, r, mc); if (look) probs.push(`${f}: ${look}`);
    if (/^assets\/[^/]+\/(items|blockstates)\//.test(r)) each(j, (k, v) => { if (k === 'model' && typeof v === 'string' && (seen || !BUILTIN.test(v))) model(v, f); });
    if (/^assets\/[^/]+\/models\//.test(r)) { if (typeof j.parent === 'string') model(j.parent, f); for (const t of Object.values(j.textures || {})) { const s = t && typeof t === 'object' ? t.sprite : t, m = own(typeof s === 'string' ? s : ''); if (m && !has(`assets/${m[1]}/textures/${m[2]}.png`)) probs.push(`${f}: Textur ${s} fehlt. Male sie mit pixel_image nach src/main/resources/assets/${m[1]}/textures/${m[2]}.png, der Ordner entsteht dabei von selbst.`); }
      if (/^(minecraft:)?item\/(generated|handheld|handheld_rod|handheld_mace)$/.test(j.parent || '') && !(j.textures && j.textures.layer0)) { const n = /^assets\/([^/]+)\/models\/(.+)\.json$/.exec(r); if (![...data.values()].some((x) => x && x.parent === `${n[1]}:${n[2]}`)) probs.push(`${f}: Die Textur fehlt, der Gegenstand wäre unsichtbar. Ergänze "textures":{"layer0":"${n[1]}:${n[2]}"}.`); } }
    const it = /^assets\/([^/]+)\/models\/item\/(.+)\.json$/.exec(r); if (it && data.size && [...data.keys()].some((x) => x.startsWith('assets/' + it[1] + '/items/')) && !data.has(`assets/${it[1]}/items/${it[2]}.json`) && !/_(pulling|inventory|layer|\d)/.test(it[2])) probs.push(`src/main/resources/assets/${it[1]}/items/${it[2]}.json fehlt, ohne sie hat der Gegenstand kein Aussehen: {"model":{"type":"minecraft:model","model":"${it[1]}:item/${it[2]}"}}.`);
  }
  const mod = data.get('fabric.mod.json'); if (mod) { const src = ['src/main/java', 'src/client/java', 'src/main/kotlin'], there = (c) => src.some((s) => ['.java', '.kt'].some((x) => fs.existsSync(path.join(dir, s, c.split('::')[0].split('$')[0].replace(/\./g, '/') + x)))); for (const [k, l] of Object.entries(mod.entrypoints || {})) for (const e of [].concat(l)) { const c = typeof e === 'string' ? e : e.value; if (c && !there(c)) probs.push(`fabric.mod.json: Die Klasse ${c} (${k}) gibt es nicht.`); } for (const m of mod.mixins || []) { const f = typeof m === 'string' ? m : m.config; if (!has(f)) probs.push(`fabric.mod.json: ${f} fehlt.`); } }
  // created but never registered: compiles, and the game stops at the start
  if (mod) { const code = ['src/main/java', 'src/client/java'].flatMap((d) => walk(path.join(dir, d))).filter((f) => f.endsWith('.java')).map((f) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')).join('\n'); for (const [made, what] of [[/\.setId\s*\(|new (?:Item|BlockItem)\s*\(/, 'Gegenstände oder Blöcke']]) if (made.test(code) && !/Registry\s*\.\s*register\w*\s*\(|\bItems\.registerItem\s*\(|\bBlocks\.register\s*\(|PolymerItem/.test(code)) probs.push(`Im Code werden ${what} erzeugt, aber nirgends angemeldet. Es fehlt Registry.register(BuiltInRegistries.ITEM, key, item), sonst startet das Spiel nicht.`); }
  // an own item or block that nothing ever creates: everything compiles, and in the game it is just an ordinary one
  const files = ['src/main/java', 'src/client/java'].flatMap((d) => walk(path.join(dir, d))).filter((f) => f.endsWith('.java')).map((f) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''));
  for (const t of files) for (const m of t.matchAll(/^((?:\w+\s+)*)class\s+(\w+)(?:<[^>{]*>)?\s+extends\s+(\w*(?:Item|Block))\b/gm)) { if (/abstract/.test(m[1])) continue; const use = new RegExp(`\\bnew\\s+${m[2]}\\b|\\b${m[2]}\\s*::|\\bextends\\s+${m[2]}\\b|\\b${m[2]}\\.\\w`); if (!files.some((x) => use.test(x))) probs.push(`Die Klasse ${m[2]} wird nirgends benutzt, im Spiel bewirkt sie so nichts. Erzeuge deinen ${/Block$/.test(m[3]) ? 'Block' : 'Gegenstand'} mit new ${m[2]}(…)${/^(Item|Block)$/.test(m[3]) ? ` statt new ${m[3]}(…)` : ''}.`); }
  // called a sword, but it hits like a bare hand
  const every = [...files.flatMap(registered), ...handed(files)], of = (reg) => new Set(every.filter(([r]) => r === reg).map(([, n]) => n)), names = of('ITEM'), blocks = of('BLOCK'), code = files.join('\n');
  if (/new\s+ToolMaterial\s*\([^;]*,\s*null\s*\)/.test(code)) probs.push('new ToolMaterial(…, null): Der letzte Wert ist das Material zum Reparieren. Mit null bricht das Spiel beim Start ab. Nimm zum Beispiel ItemTags.DIAMOND_TOOL_MATERIALS (import net.minecraft.tags.ItemTags;).');
  probs.push(...bare({ names, blocks, code, has, data, mc, ns: (mod && typeof mod.id === 'string' && /^[a-z0-9_.-]+$/.test(mod.id) && mod.id) || (spaces.size === 1 ? [...spaces][0] : '') }));
  if (mc && cmp(mc, '1.21.5') >= 0 && !/\.attributes\s*\(|ATTRIBUTE_MODIFIERS/.test(code)) for (const n of names) { const t = TOOL.find(([re]) => re.test(n)); if (t && !new RegExp(`\\.${t[1].split('(')[0]}\\s*\\(`).test(code)) probs.push(`"${n}" hat keine Werte, es schlägt und gräbt wie die leere Hand. Ergänze bei new Item.Properties() zum Beispiel .${t[1].replace('MATERIAL', 'ToolMaterial.DIAMOND')}.`); }
  // files beside the folder that gets into the mod
  if (mc) for (const d of ['assets', 'data']) { const l = walk(path.join(dir, d)); if (l.length) probs.push(`${l.slice(0, 5).map(rel).join(', ')}${l.length > 5 ? ' …' : ''}: Das liest das Spiel dort nicht. Solche Dateien gehören nach src/main/resources/${d}/. Lösche nur diese hier, genau mit diesem Pfad: delete_path {"path":"${rel(l[0])}"}.`); }
  // registered twice: compiles, and the game stops at the start
  const twice = new Map(); for (const t of files) for (const [reg, n] of registered(t)) twice.set(`${reg} ${n}`, (twice.get(`${reg} ${n}`) || 0) + 1); for (const [k, n] of twice) if (n > 1) probs.push(`"${k.split(' ')[1]}" wird ${n}-mal als ${k.split(' ')[0]} angemeldet, das Spiel bricht dann beim Start ab. Lass nur eine Anmeldung stehen.`);
  const calls = (t) => new Set([...t.matchAll(/(?<![.\w])([A-Z]\w*)\s*\.\s*(\w+)\s*\(\s*\)\s*;/g)].map((m) => `${m[1]}.${m[2]}()`)), main = files.filter((t) => /implements\s+[^{]*\bModInitializer\b/.test(t)).map(calls), client = files.filter((t) => /implements\s+[^{]*\bClientModInitializer\b/.test(t)).map(calls);
  for (const c of new Set(client.flatMap((x) => [...x]))) if (main.some((x) => x.has(c)) && files.some((t) => new RegExp(`\\bclass\\s+${c.split('.')[0]}\\b`).test(t) && /\bregister\w*\s*\(/.test(t))) probs.push(`${c} wird beim Start und im Client-Teil noch einmal aufgerufen, damit wird alles doppelt angemeldet und das Spiel bricht ab. Rufe es nur in onInitialize() auf, nicht in onInitializeClient().`);
  const yml = path.join(res, 'plugin.yml'); if (fs.existsSync(yml)) { const c = (/^main:\s*['"]?([\w.]+)/m.exec(fs.readFileSync(yml, 'utf8')) || [])[1]; if (!c) probs.push('plugin.yml: main fehlt.'); else if (!fs.existsSync(path.join(dir, 'src/main/java', c.replace(/\./g, '/') + '.java'))) probs.push(`plugin.yml: Die Klasse ${c} gibt es nicht.`); }
  return [...new Set(probs)];
}
/** What the Java code registers, as it is called in commands: ["rubin:rubin_schwert"]. */
function registeredIds(dir, id) { const src = walk(path.join(dir, 'src')).filter((f) => /\.(java|kt)$/.test(f)).map((f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }); return [...new Set([...src.flatMap(registered), ...handed(src)].filter(([r]) => r === 'ITEM' || r === 'BLOCK').map(([, n]) => `${id}:${n}`))]; }
module.exports = { registeredIds, checkResources, resourceNote, gameFiles };
