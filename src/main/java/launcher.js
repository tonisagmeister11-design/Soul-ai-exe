'use strict';
// The player's own Minecraft: which launchers, profiles and mods there are, what fits together, and where new things come from.
// Files with sign-ins (launcher_accounts.json and the like) are never opened here.
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { readZip } = require('../zip');
const { get } = require('./setup');
const { cmp } = require('./project');

const read = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''); } catch { return ''; } }, json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const dirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } }, list = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
const MC = /(?<![\d.])(1\.\d{1,2}(?:\.\d{1,2})?|2\d\.\d{1,2}(?:\.\d{1,2})?)(?![\d.])/;

// ---- what is installed
function bases(env = process.env, platform = process.platform) {
  const home = env.USERPROFILE && platform === 'win32' ? env.USERPROFILE : env.HOME || os.homedir(), roam = platform === 'win32' ? env.APPDATA || path.join(home, 'AppData', 'Roaming') : platform === 'darwin' ? path.join(home, 'Library', 'Application Support') : path.join(home, '.local', 'share'), local = platform === 'win32' ? env.LOCALAPPDATA || path.join(home, 'AppData', 'Local') : path.join(home, '.config');
  return { home, roam, local, vanilla: platform === 'win32' ? path.join(roam, '.minecraft') : platform === 'darwin' ? path.join(roam, 'minecraft') : path.join(home, '.minecraft') };
}
const PROFILES = ['launcher_profiles.json', 'launcher_profiles_microsoft_store.json'];

/** Game version and mod loader of an installed version of the official launcher. */
function versionInfo(root, id) {
  const j = /^latest-/.test(id || '') ? null : json(path.join(root, 'versions', String(id), `${id}.json`)); if (!j) return { mc: (MC.exec(id || '') || [])[1] || '', loader: /fabric/i.test(id) ? 'fabric' : /neoforge/i.test(id) ? 'neoforge' : /forge/i.test(id) ? 'forge' : '' };
  const libs = (j.libraries || []).map((l) => String(l.name)), ver = (re) => { const l = libs.find((n) => re.test(n)); return l ? l.split(':')[2] : ''; }, mc = j.inheritsFrom || (MC.exec(j.id) || [])[1] || j.id;
  const loader = /quilt-loader/.test(libs.join()) ? 'quilt' : /net\.fabricmc:fabric-loader/.test(libs.join()) ? 'fabric' : /neoforge/i.test(j.id + libs.join()) ? 'neoforge' : /minecraftforge/i.test(libs.join()) || /forge/i.test(j.id) ? 'forge' : ''; return { mc, loader, loaderVersion: ver(/:(fabric|quilt)-loader:/) || (loader === 'neoforge' ? j.id.replace(/^neoforge-/, '') : ''), optifine: /optifine/i.test(j.id + libs.join()) };
}

/** Loader and version as the game itself noted them at its last start, for launchers that keep them in a database. */
function fromLog(dir) { const t = read(path.join(dir, 'logs', 'latest.log')).slice(0, 60000), f = /Loading Minecraft (\S+) with (Fabric|Quilt) Loader (\S+)/i.exec(t); if (f) return { mc: f[1], loader: f[2].toLowerCase(), loaderVersion: f[3] }; const mc = (/--fml\.mcVersion,? ([\d.]+)/.exec(t) || [])[1]; return mc ? { mc, loader: /neoforge|--fml\.neoForgeVersion/i.test(t) ? 'neoforge' : 'forge' } : {}; }

function fromMods(mods) {
  const c = {}, v = {}; for (const m of mods) { for (const l of m.loaders) c[l] = (c[l] || 0) + 1; const x = (MC.exec(String(m.mc || '')) || MC.exec(m.file.replace(/^[^-_+]*/, '')) || [])[1]; if (x) v[x] = (v[x] || 0) + 1; } const top = (o) => (Object.entries(o).sort((a, b) => b[1] - a[1])[0] || [''])[0]; return { mc: top(v), loader: top(c) };
}

/** Every place on this PC from which Minecraft is played, newest first. */
function instances(env, platform) {
  const b = bases(env, platform), out = [], seen = new Set(), add = (i) => { const k = path.resolve(i.dir).toLowerCase() + '|' + (i.version || ''); if (seen.has(k)) return; seen.add(k); out.push({ mc: '', loader: '', lastUsed: 0, ...i }); };
  if (fs.existsSync(b.vanilla)) {
    for (const f of PROFILES) { const j = json(path.join(b.vanilla, f)); for (const [key, p] of Object.entries((j && j.profiles) || {})) { const id = p.lastVersionId || p.type || '', name = p.name || (/snapshot/.test(id + p.type) ? 'Neuester Snapshot' : 'Neueste Version'); add({ launcher: 'Minecraft Launcher', root: b.vanilla, key, name, dir: p.gameDir || b.vanilla, version: id, lastUsed: Date.parse(p.lastUsed) || 0, ...versionInfo(b.vanilla, id) }); } }
    if (!out.length) add({ launcher: 'Minecraft Launcher', root: b.vanilla, name: '.minecraft', dir: b.vanilla });
  }
  const when = (d) => { try { return fs.statSync(path.join(d, 'logs', 'latest.log')).mtimeMs; } catch { return 0; } };
  for (const r of [path.join(b.roam, 'PrismLauncher', 'instances'), path.join(b.roam, 'MultiMC', 'instances')]) for (const d of dirs(r)) {
    const pack = json(path.join(r, d, 'mmc-pack.json')); if (!pack) continue; const comp = (u) => ((pack.components || []).find((c) => c.uid === u) || {}).version || '', dir = ['minecraft', '.minecraft'].map((x) => path.join(r, d, x)).find((x) => fs.existsSync(x)) || path.join(r, d, 'minecraft'); const l = [['fabric', 'net.fabricmc.fabric-loader'], ['quilt', 'org.quiltmc.quilt-loader'], ['neoforge', 'net.neoforged'], ['forge', 'net.minecraftforge']].find(([, u]) => comp(u));
    add({ launcher: /Prism/.test(r) ? 'Prism Launcher' : 'MultiMC', name: (/^name=(.*)$/m.exec(read(path.join(r, d, 'instance.cfg'))) || [])[1] || d, dir, mc: comp('net.minecraft'), loader: l ? l[0] : '', loaderVersion: l ? comp(l[1]) : '', lastUsed: when(dir) });
  }
  for (const r of [path.join(b.home, 'curseforge', 'minecraft', 'Instances'), path.join(b.home, 'Documents', 'curseforge', 'minecraft', 'Instances')]) for (const d of dirs(r)) { const j = json(path.join(r, d, 'minecraftinstance.json')); if (!j) continue; const n = String((j.baseModLoader || {}).name || ''); add({ launcher: 'CurseForge', name: j.name || d, dir: path.join(r, d), mc: j.gameVersion || '', loader: (/^(neoforge|fabric|quilt|forge)/.exec(n) || [''])[0], lastUsed: Date.parse(j.lastPlayed) || when(path.join(r, d)) }); }
  // every other launcher: any folder that looks like a game folder, without knowing the program
  const skip = /^(node_modules|cache|code cache|gpucache|temp|packages|microsoft|google|mozilla|npm|pip|programs|nvidia|versions|libraries|assets|saves|world|logs|backups|\.git|soul.*)$/i, known = new Set(out.map((i) => path.resolve(i.dir).toLowerCase())); let left = 15000;
  const look = (d, depth, app) => { if (left <= 0 || known.has(path.resolve(d).toLowerCase())) return; let e = []; try { e = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } left -= e.length; const sub = e.filter((x) => x.isDirectory()).map((x) => x.name); if (sub.includes('mods') && (e.some((x) => x.name === 'options.txt') || sub.includes('resourcepacks') || sub.includes('saves'))) { const n = path.basename(d); add({ launcher: app, name: /^\.?minecraft$/.test(n) ? path.basename(path.dirname(d)) : n, dir: d, lastUsed: when(d), guess: true }); return; } if (depth > 0) for (const s of sub) if (!skip.test(s)) look(path.join(d, s), depth - 1, app); };
  for (const top of [...new Set([b.roam, b.local, b.home])]) for (const d of dirs(top)) if (!skip.test(d) && !/^(appdata|windows|library|\.cache|\.gradle|\.m2|onedrive|pictures|music|videos|downloads|desktop)$/i.test(d) && path.join(top, d) !== b.vanilla) { const before = left; left = Math.min(left, 2500); const budget = left; look(path.join(top, d), 4, d.replace(/^\./, '')); left = before - (budget - left); }
  return out.sort((x, y) => y.lastUsed - x.lastUsed);
}

// ---- mods
function loose(t) { try { return JSON.parse(t); } catch { try { return JSON.parse(t.replace(/[\u0000-\u001f]+/g, ' ')); } catch { return null; } } }
/** What a JAR says about itself: id, name, version, loaders, for which game, what it needs. */
function modInfo(buf, file) {
  let z; try { z = readZip(buf); } catch { return null; } const text = (n) => { const e = z.find((x) => x.name === n); return e ? e.read().toString('utf8').replace(/^\uFEFF/, '') : ''; }, m = { file, id: '', name: '', version: '', loaders: [], mc: null, needs: {}, breaks: {}, entries: z };
  let t = text('fabric.mod.json'), j = t && loose(t); if (j) { const { minecraft, java, fabricloader, ...rest } = j.depends || {}; Object.assign(m, { id: j.id, name: j.name || j.id, version: String(j.version || ''), mc: minecraft || null, needs: rest, breaks: { ...j.breaks }, provides: [...(j.provides || [])] }); m.loaders.push('fabric'); for (const e of z) if (/^META-INF\/jars\/[^/]+\.jar$/.test(e.name)) try { const i = readZip(e.read()).find((x) => x.name === 'fabric.mod.json'), k = i && loose(i.read().toString('utf8')); if (k && k.id) m.provides.push(k.id, ...(k.provides || [])); } catch {} }
  t = text('quilt.mod.json'); j = t && loose(t); if (j && j.quilt_loader) { const q = j.quilt_loader; if (!m.id) Object.assign(m, { id: q.id, name: (q.metadata || {}).name || q.id, version: String(q.version || '') }); m.loaders.push('quilt'); }
  for (const [f, l] of [['META-INF/neoforge.mods.toml', 'neoforge'], ['META-INF/mods.toml', 'forge']]) { t = text(f); if (!t) continue; const str = (k, s = t) => (new RegExp(`^\\s*${k}\\s*=\\s*["']([^"']*)["']`, 'm').exec(s) || [])[1] || '', own = (t.split(/^\s*\[\[\s*mods\s*\]\]/m)[1] || '').split(/^\s*\[/m)[0]; if (!m.id) { const manifest = (/^Implementation-Version:\s*(\S+)/m.exec(text('META-INF/MANIFEST.MF')) || [])[1]; Object.assign(m, { id: str('modId', own), name: str('displayName', own) || str('modId', own), version: str('version', own).includes('${') ? manifest || '' : str('version', own) }); for (const d of t.split(/^\s*\[\[\s*dependencies\.[^\]]*\]\]/m).slice(1)) { const id = str('modId', d), need = /type\s*=\s*["']required|mandatory\s*=\s*true/.test(d); if (id === 'minecraft') m.mc = str('versionRange', d) || null; else if (need && !['neoforge', 'forge', 'java'].includes(id)) m.needs[id] = str('versionRange', d) || '*'; } } m.loaders.push(l); }
  t = text('mcmod.info'); j = !m.id && t && loose(t); if (j) { const x = (Array.isArray(j) ? j : j.modList || [])[0] || {}; Object.assign(m, { id: x.modid || '', name: x.name || x.modid || '', version: x.version || '', mc: x.mcversion || null }); m.loaders.push('forge'); } return m;
}
/** All mods in a game folder; switched-off ones end in .disabled. */
function mods(dir) { const d = path.join(dir, 'mods'); return list(d).filter((f) => /\.jar(\.disabled)?$/i.test(f)).map((f) => { let m = null; try { m = modInfo(fs.readFileSync(path.join(d, f)), f); } catch {} const { entries, ...rest } = m || { file: f, id: '', name: '', version: '', loaders: [], mc: null, needs: {}, breaks: {} }; return { ...rest, name: rest.name || f.replace(/\.jar.*$/i, ''), path: path.join(d, f), on: !/\.disabled$/i.test(f) }; }); }

/** Does the game version satisfy what a mod asks for? true, false, or null when that cannot be told. Fabric and Maven notation. */
function fits(want, mc) {
  if (!want || !mc) return null; if (Array.isArray(want)) { const r = want.map((w) => fits(w, mc)); return r.includes(true) ? true : r.every((x) => x === false) ? false : null; } const s = String(want).trim(); if (s === '*' || s === '') return true;
  if (/^[[(]/.test(s)) { const parts = s.match(/[[(][^\])]*[\])]/g) || []; return parts.some((p) => { const body = p.slice(1, -1), [lo, hi] = body.includes(',') ? body.split(',').map((x) => x.trim()) : [body, body]; return (!lo || cmp(mc, lo) > (p[0] === '[' ? -1 : 0)) && (!hi || cmp(mc, hi) < (p.endsWith(']') ? 1 : 0)); }); }
  let sure = true; for (const t of s.replace(/([<>=~^]+)\s+/g, '$1').split(/\s+/)) {
    const m = /^(>=|<=|>|<|=|~|\^)?v?(\d[\w.+-]*?|\d+(?:\.\d+)*\.[xX*])$/.exec(t); if (!m) { sure = false; continue; } const [, op, v] = m, p = v.replace(/-.*$/, '').split('.'), head = (n) => mc.split('.').slice(0, n).join('.') === p.slice(0, n).join('.');
    if (/[xX*]$/.test(v)) { if (!head(p.length - 1)) return false; continue; } const d = cmp(mc, v); if (op === '>=' ? d < 0 : op === '<=' ? d > 0 : op === '>' ? d <= 0 : op === '<' ? d >= 0 : op === '~' ? d < 0 || !head(Math.min(2, p.length)) : op === '^' ? d < 0 || !head(1) : d !== 0) return false;
  } return sure ? true : null;
}
/** Not a virus scanner, only the two things account thieves nearly always contain. Ordinary mods have neither. */
function suspicious(info) { const hits = new Set(); for (const e of info.entries) { if (!/\.(class|json|txt|js|properties)$/.test(e.name)) continue; let b; try { b = e.read(); } catch { continue; } if (b.includes('/api/webhooks/') && /discord/i.test(b.toString('latin1'))) hits.add('sendet an einen Discord-Webhook'); if (b.includes('launcher_accounts') || b.includes('launcher_msa_credentials') || b.includes('Local Storage\\leveldb') || b.includes('Local Storage/leveldb')) hits.add('greift auf gespeicherte Anmeldungen zu'); } return [...hits]; }

// ---- Modrinth
const API = 'https://api.modrinth.com/v2', q = (x) => encodeURIComponent(JSON.stringify(x)), same = (a, b) => String(a).toLowerCase().replace(/[^a-z0-9]/g, '') === String(b).toLowerCase().replace(/[^a-z0-9]/g, '');
const KIND = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks', modpack: '' }, lo = (l) => (l === 'quilt' ? ['quilt', 'fabric'] : [l]);
async function search(query, { type, loader, mc, signal, limit = 8 } = {}) {
  const facets = []; if (type) facets.push([`project_type:${type}`]); if (loader && (!type || type === 'mod' || type === 'modpack')) facets.push(lo(loader).map((l) => `categories:${l}`)); if (mc) facets.push([`versions:${mc}`]);
  const r = await get(`${API}/search?query=${encodeURIComponent(query)}&limit=${limit}${facets.length ? `&facets=${q(facets)}` : ''}`, 'json', { signal }); return ((r && r.hits) || []).map((h) => ({ id: h.project_id, slug: h.slug, title: h.title, type: h.project_type, text: h.description, downloads: h.downloads, license: h.license, versions: h.versions, categories: h.categories }));
}
/** The project that is meant, or what it could be. */
async function find(query, o = {}) { const t = query.trim(), slug = (/modrinth\.com\/[a-z]+\/([^/?#]+)/.exec(t) || [])[1] || (/^[\w!@$()`.+,"'-]{2,64}$/.test(t) ? t : t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')); const p = slug ? await get(`${API}/project/${encodeURIComponent(slug)}`, 'json', o) : null; if (p && (!o.type || p.project_type === o.type)) return { project: p }; const hits = await search(t, o), hit = hits.find((h) => same(h.title, t) || same(h.slug, t)); return hit ? { project: await get(`${API}/project/${hit.id}`, 'json', o) } : { hits }; }
async function versionFor(project, { loader, mc, signal } = {}) { const kind = project.project_type, l = (kind === 'mod' || kind === 'modpack') && loader ? `&loaders=${q(lo(loader))}` : '', all = (await get(`${API}/project/${project.id}/version?include_changelog=false${l}${mc ? `&game_versions=${q([mc])}` : ''}`, 'json', { signal })) || []; return ['release', 'beta', 'alpha'].map((t) => all.find((v) => v.version_type === t)).find(Boolean) || null; }
const fileOf = (v) => v.files.find((f) => f.primary) || v.files[0];
/** The version and everything it needs, each thing once. have: ids of mods that are already there. */
async function withNeeds(project, v, o) {
  const out = [{ project, v }], done = new Set([project.id]), queue = [...(v.dependencies || [])], optional = [], clash = []; while (queue.length) {
    const d = queue.shift(); if (d.dependency_type === 'incompatible') clash.push(d.project_id); if (d.dependency_type === 'optional' && d.project_id) optional.push(d.project_id); if (d.dependency_type !== 'required' || (!d.project_id && !d.version_id)) continue; let dv = d.version_id ? await get(`${API}/version/${d.version_id}`, 'json', o) : null; const id = d.project_id || (dv && dv.project_id); if (!id || done.has(id)) continue; done.add(id);
    const p = await get(`${API}/project/${id}`, 'json', o); if (!p) continue; if (!dv || (o.mc && !dv.game_versions.includes(o.mc)) || (o.loader && !dv.loaders.some((x) => lo(o.loader).includes(x)))) dv = await versionFor(p, o); if (!dv) { out.push({ project: p, v: null }); continue; } out.push({ project: p, v: dv }); queue.push(...(dv.dependencies || []));
  } return { all: out, optional, clash };
}

async function download(url, { sha512, sha1, sha256, signal, max = 400e6 } = {}) {
  const r = await fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(600000)]) : AbortSignal.timeout(600000), headers: { 'User-Agent': 'soul-desktop' } }); if (!r.ok) throw new Error(`${new URL(url).host} antwortet mit ${r.status}.`); const parts = []; let n = 0; for await (const c of r.body) { n += c.length; if (n > max) throw new Error('Die Datei ist unerwartet groß.'); parts.push(c); } const buf = Buffer.concat(parts);
  for (const [a, want] of Object.entries({ sha512, sha256, sha1 })) if (want && crypto.createHash(a).update(buf).digest('hex') !== String(want).trim().toLowerCase()) throw new Error(`Die Prüfsumme von ${path.basename(new URL(url).pathname)} stimmt nicht. Die Datei wurde nicht verwendet.`); return buf;
}

// ---- profiles of the official launcher
async function saveProfile(root, { key, name, version, gameDir, drop = [], now = new Date() }) {
  const there = PROFILES.filter((f) => fs.existsSync(path.join(root, f))); if (!there.length) throw new Error('Der Minecraft Launcher wurde auf diesem PC noch nie gestartet. Öffne ihn einmal, dann kann Soul ein Profil anlegen.');
  for (const f of there) { const abs = path.join(root, f), j = json(abs); if (!j) throw new Error(`${f} ist beschädigt, Soul fasst sie nicht an.`); j.profiles = j.profiles || {}; for (const k of drop) if (k !== key) delete j.profiles[k]; const old = j.profiles[key] || { created: now.toISOString(), icon: 'Crafting_Table', type: 'custom' }; j.profiles[key] = { ...old, name, lastVersionId: version, lastUsed: now.toISOString(), ...(gameDir && path.resolve(gameDir) !== path.resolve(root) ? { gameDir } : {}) }; await fsp.copyFile(abs, abs + '.soul-sicherung'); const tmp = abs + '.neu'; await fsp.writeFile(tmp, JSON.stringify(j, null, 2)); await fsp.rename(tmp, abs); }
}
const profileKeys = (root) => new Set(PROFILES.flatMap((f) => Object.keys((json(path.join(root, f)) || {}).profiles || {})));
/** The Fabric version as the official installer writes it; the launcher loads the libraries itself. */
async function addFabric(root, mc, loader, signal) {
  const l = loader || (((await get(`https://meta.fabricmc.net/v2/versions/loader/${mc}`, 'json', { signal })) || []).find((x) => x.loader.stable) || { loader: {} }).loader.version; if (!l) throw new Error(`Fabric gibt es für Minecraft ${mc} nicht.`); const p = await get(`https://meta.fabricmc.net/v2/versions/loader/${mc}/${l}/profile/json`, 'json', { signal }); if (!p) throw new Error(`Fabric ${l} gibt es für Minecraft ${mc} nicht.`); const id = `fabric-loader-${l}-${mc}`, d = path.join(root, 'versions', id); await fsp.mkdir(d, { recursive: true }); await fsp.writeFile(path.join(d, id + '.json'), JSON.stringify(p)); return { version: id, loaderVersion: l };
}
/** A mods folder holds mods for one game version only. Returns the folder a new profile should use. */
function folderFor(root, name, { mc, loader }) { const bad = mods(root).filter((m) => m.on && ((m.loaders.length && !lo(loader).some((l) => m.loaders.includes(l))) || fits(m.mc, mc) === false)); return bad.length ? { dir: path.join(root, 'soul-profile', name.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().slice(0, 50) || 'profil'), because: bad.slice(0, 3).map((m) => m.name) } : { dir: root, because: [] }; }

module.exports = { bases, instances, versionInfo, fromLog, fromMods, modInfo, mods, fits, suspicious, search, find, versionFor, withNeeds, fileOf, download, saveProfile, profileKeys, addFabric, folderFor, PROFILES, KIND, same, API };
