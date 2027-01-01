'use strict';
// Every Minecraft version, readable: the classes with real names and the files of the game itself (models, recipes, loot, tags).
// Everything comes straight from Mojang and, for versions before 1.14, from the Forge project, and is only kept on this PC.
//   26.1 and later: the game comes with readable names.   1.14.4 to 1.21.11: Mojang publishes the names separately.   1.7.10 to 1.12.2: names of the MCP project.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { readZip } = require('../zip');
const { parseClass, line } = require('./classfile');
const { ClassIndex } = require('./index');
const { get } = require('./setup');
const { cmp } = require('./project');

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json', FORGE = 'https://maven.minecraftforge.net', MCP = FORGE + '/de/oceanlabs/mcp';
/** Names of the years before Mojang published its own, and the Forge build the mods of that time use. */
const OLD = {
  '1.7.10': { srg: 'mcp/1.7.10/mcp-1.7.10-srg.zip', csv: 'mcp_stable/12-1.7.10/mcp_stable-12-1.7.10.zip', forge: '1.7.10-10.13.4.1614-1.7.10' }, '1.8.9': { srg: 'mcp/1.8.9/mcp-1.8.9-srg.zip', csv: 'mcp_stable/22-1.8.9/mcp_stable-22-1.8.9.zip', forge: '1.8.9-11.15.1.2318-1.8.9' },
  '1.9.4': { srg: 'mcp/1.9.4/mcp-1.9.4-srg.zip', csv: 'mcp_stable/26-1.9.4/mcp_stable-26-1.9.4.zip' }, '1.10.2': { srg: 'mcp/1.10.2/mcp-1.10.2-srg.zip', csv: 'mcp_stable/29-1.10.2/mcp_stable-29-1.10.2.zip' },
  '1.11.2': { srg: 'mcp/1.11.2/mcp-1.11.2-srg.zip', csv: 'mcp_stable/32-1.11/mcp_stable-32-1.11.zip' }, '1.12.2': { srg: 'mcp/1.12.2/mcp-1.12.2-srg.zip', csv: 'mcp_stable/39-1.12/mcp_stable-39-1.12.zip', forge: '1.12.2-14.23.5.2860' },
  '1.13.2': { srg: 'mcp_config/1.13.2/mcp_config-1.13.2.zip', csv: 'mcp_stable/47-1.13.2/mcp_stable-47-1.13.2.zip' },
};
const LIBS = /^(com\.mojang:(brigadier|datafixerupper|authlib)):/;

async function download(url, dest, { sha1, signal, onProgress = () => {}, size = 0 } = {}) {
  if (fs.existsSync(dest)) return dest; await fsp.mkdir(path.dirname(dest), { recursive: true });
  for (let i = 0; ; i++) try {
    const r = await fetch(url, { signal, headers: { 'User-Agent': 'soul-desktop' } }); if (!r.ok) throw Object.assign(new Error(`${new URL(url).host} antwortet mit ${r.status}.`), { status: r.status });
    const h = crypto.createHash('sha1'), parts = []; let n = 0; for await (const c of r.body) { h.update(c); parts.push(c); n += c.length; onProgress(n, size); } if (sha1 && h.digest('hex') !== sha1) throw new Error('Die Datei kam beschädigt an.');
    await fsp.writeFile(dest + '.part', Buffer.concat(parts)); await fsp.rename(dest + '.part', dest); return dest;
  } catch (e) { if ((signal && signal.aborted) || i >= 3 || e.status === 404) throw e; await new Promise((ok) => setTimeout(ok, 2000 * (i + 1))); }
}

/** "1.20", "neueste", "1.12" -> an existing release. */
async function resolve(want, { signal } = {}) {
  const m = await get(MANIFEST, 'json', { signal }), rel = m.versions.filter((v) => v.type === 'release'), w = String(want || '').trim().replace(/^(minecraft|mc|version|java)\s*/i, ''); if (!w || /^(latest|neue?ste?r?|aktuell)/i.test(w)) return rel[0];
  const hit = rel.find((v) => v.id === w) || (/^\d+\.\d+(\.x)?$/.test(w) && rel.filter((v) => v.id.startsWith(w.replace(/\.x$/, '') + '.'))[0]); if (hit) return hit;
  const near = rel.filter((v) => v.id.split('.').slice(0, 2).join('.') === w.split('.').slice(0, 2).join('.')).map((v) => v.id); throw new Error(`Minecraft ${w} gibt es nicht. ${near.length ? 'Ähnlich: ' + near.slice(0, 8).join(', ') : 'Neueste Version: ' + rel[0].id}`);
}

/** Mojang's list of names: "net.minecraft.Foo -> abc:" followed by indented members. */
function fromMojang(text) {
  const cls = new Map(), members = new Map(); let cur = null;
  for (const l of text.split('\n')) {
    if (!l || l[0] === '#') continue; if (l[0] !== ' ') { const m = /^(\S+) -> (\S+):/.exec(l); if (m) { cls.set(m[2].replace(/\./g, '/'), m[1].replace(/\./g, '/')); cur = new Map(); members.set(m[1], cur); } continue; }
    const m = /^\s+(?:\d+:\d+:)?(\S+) ([^\s(]+)(\(([^)]*)\))?(?::\d+(?::\d+)?)? -> (\S+)/.exec(l); if (m && cur) cur.set(m[3] ? `${m[5]}(${m[4].replace(/\$/g, '.')})${m[1].replace(/\$/g, '.')}` : `${m[5]} ${m[1].replace(/\$/g, '.')}`, m[2]);
  }
  return { cls, member: (owner, m) => { const l = members.get(owner); return l && l.get(m.params ? `${m.name}(${m.raw.params.join(',')})${m.raw.ret}` : `${m.name} ${m.raw.type}`); }, param: () => null };
}
const csv = (text) => text.split(/\r?\n/).slice(1).map((l) => l.split(',')).filter((a) => a.length > 1);
/** Names of the MCP project: first scrambled -> numbered (srg), then numbered -> readable (csv). */
function fromMcp(srgZip, csvZip) {
  const files = new Map(readZip(srgZip).map((e) => [e.name, e])), cls = new Map(), members = new Map(), put = (o, n, d, to) => { if (!members.has(o)) members.set(o, new Map()); members.get(o).set(n + (d || ''), to); }, old = files.get('joined.srg'), neu = files.get('config/joined.tsrg');
  if (old) for (const l of old.read().toString('utf8').split(/\r?\n/)) { const p = l.split(' '); if (p[0] === 'CL:') cls.set(p[1], p[2]); else if (p[0] === 'FD:') { const i = p[1].lastIndexOf('/'); put(p[1].slice(0, i), p[1].slice(i + 1), '', p[2].slice(p[2].lastIndexOf('/') + 1)); } else if (p[0] === 'MD:') { const i = p[1].lastIndexOf('/'); put(p[1].slice(0, i), p[1].slice(i + 1), p[2], p[3].slice(p[3].lastIndexOf('/') + 1)); } }
  else { let o = ''; for (const l of neu.read().toString('utf8').split(/\r?\n/)) { const p = l.trim().split(' '); if (!/^\s/.test(l)) { o = p[0]; if (o) cls.set(o, p[1]); } else if (p.length === 2) put(o, p[0], '', p[1]); else if (p.length === 3) put(o, p[0], p[1], p[2]); } }
  const names = new Map(), params = new Map(); for (const e of readZip(csvZip)) { const t = /^(fields|methods|params)\.csv$/.exec(e.name); if (t) for (const [a, b] of csv(e.read().toString('utf8'))) (t[1] === 'params' ? params : names).set(a, b); }
  return { cls, member: (_owner, m, scrambled) => { const l = members.get(scrambled), srg = l && l.get(m.name + (m.params ? m.desc : '')); return srg && (names.get(srg) || srg); }, srg: (scrambled, m) => { const l = members.get(scrambled); return l && l.get(m.name + (m.params ? m.desc : '')); }, param: (srg, i, slot) => { const n = /^func_(\d+)_/.exec(srg || ''); return n ? params.get(`p_${n[1]}_${slot}_`) || null : null; } };
}

class GameIndex extends ClassIndex {
  /** names: null when the game is readable as it is. */
  static async read(jar, libs, names) {
    const ix = await ClassIndex.load(libs); Object.setPrototypeOf(ix, GameIndex.prototype); ix.names = names; ix.files = []; ix.jar = jar;
    for (const e of readZip(await fsp.readFile(jar))) {
      if (!e.name.endsWith('.class')) { if (!e.name.endsWith('/') && !/^META-INF\//.test(e.name)) ix.files.push(e); continue; } const raw = e.name.slice(0, -6), full = ((names && names.cls.get(raw)) || raw).replace(/\//g, '.'); if (/(^|\.)(package-info|module-info)$|\$\d/.test(full) || ix.byName.has(full)) continue;
      ix.byName.set(full, { e, jar, raw }); const s = full.slice(Math.max(full.lastIndexOf('.'), full.lastIndexOf('$')) + 1); if (!ix.bySimple.has(s)) ix.bySimple.set(s, []); ix.bySimple.get(s).push(full);
    }
    return ix;
  }
  parse(full) {
    const r = this.byName.get(full); if (!r || !this.names || (r.raw === undefined && !/^(net\.minecraftforge|cpw\.mods)\./.test(full))) return super.parse(full); if (this.cache.has(full)) return this.cache.get(full); let c = null;
    if (r.raw === undefined) { try { c = parseClass(r.e.read(), (n) => this.names.cls.get(n)); } catch {} this.cache.set(full, c); return c; } // Forge's own classes name the game's classes the scrambled way
    try {
      c = parseClass(r.e.read(), (n) => this.names.cls.get(n)); const plain = (d) => { const p = []; let i = 0; const t = () => { let a = ''; while (d[i] === '[') { a += '[]'; i++; } if (d[i] === 'L') { const e = d.indexOf(';', i), n = d.slice(i + 1, e); i = e + 1; return (this.names.cls.get(n) || n).replace(/[/$]/g, '.') + a; } return { B: 'byte', C: 'char', D: 'double', F: 'float', I: 'int', J: 'long', S: 'short', Z: 'boolean', V: 'void' }[d[i++]] + a; }; if (d[0] !== '(') return { type: t() }; i = 1; while (d[i] !== ')') p.push(t()); i++; return { params: p, ret: t() }; };
      for (const m of [...c.fields, ...c.methods]) { if (m.name[0] === '<') continue; m.raw = plain(m.desc); const srg = this.names.srg && this.names.srg(r.raw, m), to = this.names.member(full, m, r.raw); if (m.params && srg) { let slot = m.access & 8 ? 0 : 1; m.names = m.params.map((t) => { const n = this.names.param(srg, 0, slot); slot += t === 'long' || t === 'double' ? 2 : 1; return n; }); } if (to) m.name = to; }
    } catch { c = null; }
    this.cache.set(full, c); return c;
  }
  /** Files of the game that fit a wish: "diamond_sword", "recipe/diamond_sword", "blockstates/oak_log.json". */
  find(query, max = 40) {
    const q = query.toLowerCase().trim().replace(/^minecraft:/, '').replace(/\\/g, '/').replace(/\s+/g, '_'), base = q.split('/').pop().replace(/\.\w+$/, ''), dir = q.split('/').slice(0, -1).filter((d) => d && d !== 'minecraft'), out = [];
    for (const e of this.files) { const n = e.name.toLowerCase(), b = n.split('/').pop().replace(/\.(json|png|mcfunction|nbt|fsh|vsh|glsl|txt|mcmeta)$/g, ''); if (dir.length && !dir.every((d) => n.includes('/' + d) || n.startsWith(d))) continue; const s = n === q || n.endsWith('/' + q) ? 0 : b === base ? 1 : b.startsWith(base + '_') || b.endsWith('_' + base) ? 3 : b.includes(base) ? 4 : -1; if (s >= 0) out.push([s + (/structure|\.nbt$/.test(n) ? 1 : 0) + (/\.png(\.mcmeta)?$/.test(n) ? 0.6 : 0) + (/advancement/.test(n) ? 0.5 : 0) + (n.includes('/tags/') ? 0.2 : 0), e]); }
    return out.sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length).slice(0, max).map(([s, e]) => ({ e, exact: s < 2 }));
  }
  /** In which tags something is listed. */
  tagsOf(id) { const want = `"minecraft:${id.replace(/^minecraft:/, '')}"`, out = []; for (const e of this.files) if (/^data\/minecraft\/tags\//.test(e.name) && e.read().toString('utf8').includes(want)) out.push(e.name.replace(/^data\/minecraft\/tags\//, '').replace(/\.json$/, '')); return out; }
}

const open = new Map();
/** Loads a version, downloads what is missing (about 25 to 45 MB the first time). ask: called before the first download. */
async function load(toolsDir, want, { signal, ask = async () => {}, step = () => {} } = {}) {
  const v = await resolve(want, { signal }), key = toolsDir + '|' + v.id; if (open.has(key)) { const o = open.get(key); open.delete(key); open.set(key, o); return o; } if (cmp(v.id, '1.7.10') < 0) throw new Error('So alte Versionen kann ich nicht nachschlagen. Ab 1.7.10 geht es.');
  const near = cmp(v.id, '1.14.4') < 0 && !OLD[v.id] ? Object.keys(OLD).sort((a, b) => Math.abs(cmp(a, v.id)) - Math.abs(cmp(b, v.id))).find((o) => o.split('.').slice(0, 2).join('.') === v.id.split('.').slice(0, 2).join('.')) : null; if (near) return load(toolsDir, near, { signal, ask, step });
  const dir = path.join(toolsDir, 'minecraft', v.id), info = await get(v.url, 'json', { signal }), dl = info.downloads, jar = path.join(dir, 'client.jar'); if (!fs.existsSync(jar)) await ask(v.id, Math.round((dl.client.size + ((dl.client_mappings || {}).size || 0)) / 1e6));
  const label = `Minecraft ${v.id} zum Nachschlagen laden`; step(label, 'on'); try {
    await download(dl.client.url, jar, { sha1: dl.client.sha1, signal }); let names = null; const libs = [];
    if (dl.client_mappings) names = fromMojang(await fsp.readFile(await download(dl.client_mappings.url, path.join(dir, 'names.txt'), { sha1: dl.client_mappings.sha1, signal }), 'utf8'));
    else if (OLD[v.id]) { const o = OLD[v.id], [a, b] = await Promise.all([download(`${MCP}/${o.srg}`, path.join(dir, 'srg.zip'), { signal }), download(`${MCP}/${o.csv}`, path.join(dir, 'names.zip'), { signal })]); names = fromMcp(await fsp.readFile(a), await fsp.readFile(b)); if (o.forge) libs.push(await download(`${FORGE}/net/minecraftforge/forge/${o.forge}/forge-${o.forge}-universal.jar`, path.join(dir, 'forge.jar'), { signal })); }
    else if (cmp(v.id, '26.1') < 0) throw new Error(`Für Minecraft ${v.id} gibt es keine lesbaren Namen. Nimm eine der Versionen ${Object.keys(OLD).join(', ')} oder ab 1.14.4.`);
    for (const l of info.libraries) if (LIBS.test(l.name) && l.downloads && l.downloads.artifact) libs.push(await download(l.downloads.artifact.url, path.join(dir, path.basename(l.downloads.artifact.path)), { sha1: l.downloads.artifact.sha1, signal }));
    const ix = await GameIndex.read(jar, libs, names); ix.version = v.id; ix.java = (info.javaVersion || {}).majorVersion || 8; open.set(key, ix); while (open.size > 2) open.delete(open.keys().next().value); step(label, 'done'); return ix; // two at a time are enough to compare
  } catch (e) { step(label, 'fail'); throw e; }
}

const sigKey = (m) => m.name + (m.params ? `(${m.params.map((t) => t.split('.').pop()).join(',')})` : '');
/** What became of a class between two versions. */
function compare(a, b, name) {
  const fa = a.rank(a.lookup(name))[0], fb = b.rank(b.lookup(name))[0] || (fa && b.rank(b.exact(fa.split(/[.$]/).pop()))[0]); if (!fa && !fb) return null; const L = [`${name}: ${a.version} → ${b.version}`];
  if (!fa) return [...L, `In ${a.version} gab es die Klasse noch nicht. In ${b.version}: ${fb.replace(/\$/g, '.')}`].join('\n'); if (!fb) { const s = b.similar(fa.split(/[.$]/).pop(), 5); return [...L, `In ${b.version} gibt es ${fa.replace(/\$/g, '.')} nicht mehr.${s.length ? ' Ähnlich: ' + s.map((x) => x.replace(/\$/g, '.')).join(', ') : ''}`].join('\n'); }
  if (fa !== fb) L.push(`Umgezogen: ${fa.replace(/\$/g, '.')} → ${fb.replace(/\$/g, '.')}`); const ca = a.parse(fa), cb = b.parse(fb), vis = (c) => [...c.fields, ...c.methods].filter((m) => (m.access & 5) && !(m.access & 0x1000) && !/^lambda\$/.test(m.name)), ma = vis(ca), mb = vis(cb), ka = new Map(ma.map((m) => [sigKey(m), m])), kb = new Map(mb.map((m) => [sigKey(m), m])), gone = ma.filter((m) => !kb.has(sigKey(m))), neu = mb.filter((m) => !ka.has(sigKey(m))), nb = new Set(neu.map((m) => m.name)), same = ma.length - gone.length, show = (c, l, sign) => l.slice(0, 45).map((m) => `${sign} ${line(c, m)}`).concat(l.length > 45 ? [`${sign} … ${l.length - 45} weitere`] : []);
  const changed = gone.filter((m) => nb.has(m.name)), lost = gone.filter((m) => !nb.has(m.name)), cn = new Set(changed.map((m) => m.name)); if (changed.length) L.push('', 'Geändert:', ...changed.slice(0, 30).flatMap((m) => [`- ${line(ca, m)}`, ...neu.filter((x) => x.name === m.name).slice(0, 3).map((x) => `+ ${line(cb, x)}`)])); if (lost.length) L.push('', `Weg seit ${b.version} oder früher:`, ...show(ca, lost, '-')); const fresh = neu.filter((m) => !cn.has(m.name)); if (fresh.length) L.push('', 'Neu:', ...show(cb, fresh, '+')); L.push('', `${same} gleich geblieben.`); return [...new Set(L.filter((x, i) => x || L[i - 1]))].length ? L.join('\n') : '';
}
module.exports = { load, resolve, compare, fromMojang, fromMcp, GameIndex, OLD };
