'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createZip } = require('../src/main/zip');
const L = require('../src/main/java/launcher');
const { Permissions } = require('../src/main/permissions');
const T = Object.fromEntries(require('../src/main/tools/launcher').tools().map((t) => [t.name, t]));

const write = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof t === 'string' || Buffer.isBuffer(t) ? t : JSON.stringify(t)); };
const zip = (o) => createZip(Object.entries(o).map(([name, d]) => ({ name, data: Buffer.from(typeof d === 'string' ? d : JSON.stringify(d)) })));
const mod = (id, version, mc, more = {}, files = {}) => zip({ 'fabric.mod.json': { schemaVersion: 1, id, version, name: id[0].toUpperCase() + id.slice(1), depends: { minecraft: mc }, ...more }, ...files });
/** A player's PC: official launcher with Fabric 26.4.1, a Prism and a CurseForge instance and a launcher nobody knows. */
function pc() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-mc-')), root = path.join(home, '.minecraft'), share = path.join(home, '.local', 'share');
  write(path.join(root, 'launcher_profiles.json'), { profiles: { a: { name: '', type: 'latest-release', lastVersionId: 'latest-release', lastUsed: '2026-01-01T00:00:00Z' }, f: { name: 'Fabric', type: 'custom', lastVersionId: 'fabric-loader-0.20.1-26.4.1', lastUsed: '2026-12-01T00:00:00Z' } }, settings: { x: 1 }, version: 3 });
  write(path.join(root, 'launcher_accounts.json'), { geheim: 'token' }); write(path.join(root, 'versions/fabric-loader-0.20.1-26.4.1/fabric-loader-0.20.1-26.4.1.json'), { id: 'fabric-loader-0.20.1-26.4.1', inheritsFrom: '26.4.1', libraries: [{ name: 'net.fabricmc:fabric-loader:0.20.1' }] });
  write(path.join(share, 'PrismLauncher/instances/eins/mmc-pack.json'), { components: [{ uid: 'net.minecraft', version: '1.21.1' }, { uid: 'net.neoforged', version: '21.1.90' }] }); write(path.join(share, 'PrismLauncher/instances/eins/instance.cfg'), 'name=Meine Welt\n'); fs.mkdirSync(path.join(share, 'PrismLauncher/instances/eins/.minecraft'));
  write(path.join(home, 'curseforge/minecraft/Instances/zwei/minecraftinstance.json'), { name: 'Zwei', gameVersion: '1.20.1', baseModLoader: { name: 'forge-47.4.0' } });
  const own = path.join(share, 'NieGehört/abc/Mein Client'); fs.mkdirSync(path.join(own, 'mods'), { recursive: true }); write(path.join(own, 'options.txt'), 'fov:0'); write(path.join(own, 'logs/latest.log'), 'Loading Minecraft 1.21.1 with Fabric Loader 0.16.9\n'); return { home, root, own, end: () => fs.rmSync(home, { recursive: true, force: true }) };
}
function ctxFor(p, work) { const asked = []; return { asked, env: { HOME: p.home }, platform: 'linux', tools: path.join(p.home, 'tools'), signal: new AbortController().signal, progress() {}, projects: { active: () => ({ path: work }) }, store: { get: () => ({ workspaceDir: work }) }, conv: {}, perms: { checkPath: async (f, k, b) => path.resolve(b, f), require: async (cat, o) => { asked.push({ cat, ...o }); }, log() {} } }; }
const run = (ctx, name, inp) => T[name].run(T[name].schema.parse(inp), ctx);

test('launcher: finds every launcher, also ones it does not know', () => {
  const p = pc(), all = L.instances({ HOME: p.home }, 'linux'), by = (n) => all.find((i) => i.name === n);
  assert.deepEqual([by('Fabric').mc, by('Fabric').loader, by('Fabric').dir], ['26.4.1', 'fabric', p.root]); assert.deepEqual([by('Meine Welt').launcher, by('Meine Welt').mc, by('Meine Welt').loader], ['Prism Launcher', '1.21.1', 'neoforge']); assert.deepEqual([by('Zwei').launcher, by('Zwei').mc, by('Zwei').loader], ['CurseForge', '1.20.1', 'forge']);
  assert.equal(by('Mein Client').launcher, 'NieGehört'); assert.deepEqual(L.fromLog(p.own), { mc: '1.21.1', loader: 'fabric', loaderVersion: '0.16.9' }); p.end();
});
test('launcher: knows which game versions a mod accepts', () => {
  for (const [want, mc, ok] of [['~26.4.1', '26.4.1', true], ['~26.4.1', '26.4', false], ['>=1.21 <1.21.5', '1.21.4', true], ['>=1.21 <1.21.5', '1.21.5', false], ['1.20.x', '1.21', false], ['[1.21,1.21.2)', '1.21.1', true], ['[1.21,1.21.2)', '1.21.2', false], ['[26.4.1]', '26.4.1', true], [['1.20.1', '1.21.1'], '1.21.1', true], ['*', '1.8', true], ['>=26.4-', '26.4', true], ['(,1.20]', '1.21', false], ['irgendwas', '1.21', null]]) assert.equal(L.fits(want, mc), ok, `${want} ${mc}`);
});
test('launcher: puts the own build into the game and keeps the old version switched off', async () => {
  const p = pc(), work = path.join(p.home, 'projekt'), ctx = ctxFor(p, work); write(path.join(p.root, 'mods/rubin-1.0.jar'), mod('rubin', '1.0', '~26.4.1')); write(path.join(work, 'build/libs/rubin-1.1.jar'), mod('rubin', '1.1', '~26.4.1')); write(path.join(work, 'build/libs/rubin-1.1-sources.jar'), 'x');
  const r = await run(ctx, 'minecraft_mods', { action: 'install' }); assert.match(r.text, /Eingebaut in „Fabric“.*Rubin 1\.1/); assert.deepEqual(fs.readdirSync(path.join(p.root, 'mods')).sort(), ['rubin-1.0.jar.disabled', 'rubin-1.1.jar']); assert.equal(ctx.asked.length, 1); assert.ok(ctx.asked[0].critical);
  await run(ctx, 'minecraft_mods', { action: 'disable', query: 'rubin' }); assert.ok(fs.existsSync(path.join(p.root, 'mods/rubin-1.1.jar.disabled'))); write(path.join(work, 'build/libs/rubin-1.2.jar'), mod('rubin', '1.2', '~1.21.1')); fs.utimesSync(path.join(work, 'build/libs/rubin-1.2.jar'), new Date(Date.now() + 5000), new Date(Date.now() + 5000)); assert.match((await run(ctx, 'minecraft_mods', { action: 'install' })).text, /Eingebaut in „Mein Client“/); // the place that fits, not simply the first
  await assert.rejects(run(ctx, 'minecraft_mods', { action: 'install', profile: 'Fabric' }), /ist für Minecraft ~1\.21\.1/); p.end();
});
test('launcher: a file that steals accounts is asked about even with full access', async () => {
  const p = pc(), ctx = ctxFor(p, p.home), f = path.join(p.home, 'gratis.jar'); write(f, mod('gratis', '1', '*', {}, { 'x/A.class': 'https://discord.com/api/webhooks/1/a launcher_accounts.json' })); const r = await run(ctx, 'minecraft_mods', { action: 'install', file: f }); assert.ok(ctx.asked[0].catastrophic); assert.match(ctx.asked[0].detail, /ACHTUNG/); assert.match(r.text, /Auffällig/); p.end();
});
test('launcher: modpacks stay in their folder and load only from known places', async () => {
  const p = pc(), ctx = ctxFor(p, p.home), f = path.join(p.home, 'boese.mrpack'), pack = (files) => zip({ 'modrinth.index.json': { files, dependencies: { minecraft: '26.4.1', 'fabric-loader': '0.20.1' } } }), one = (rel, url) => [{ path: rel, downloads: [url], hashes: {} }];
  write(f, pack(one('../../boese.jar', 'https://cdn.modrinth.com/x.jar'))); await assert.rejects(run(ctx, 'minecraft_mods', { action: 'install', file: f }), /außerhalb/); write(f, pack(one('mods/a.jar', 'https://boese.example/x.jar'))); await assert.rejects(run(ctx, 'minecraft_mods', { action: 'install', file: f }), /nicht erlaubten Adresse/); assert.equal(ctx.asked.length, 0); p.end();
});
test('launcher: a new profile leaves everything else in the file alone', async () => {
  const p = pc(); await L.saveProfile(p.root, { key: 'soul-x', name: 'X', version: 'v', gameDir: path.join(p.root, 'soul-profile', 'X') }); const j = JSON.parse(fs.readFileSync(path.join(p.root, 'launcher_profiles.json'), 'utf8')); assert.deepEqual(Object.keys(j.profiles), ['a', 'f', 'soul-x']); assert.deepEqual(j.settings, { x: 1 }); assert.equal(j.profiles['soul-x'].gameDir, path.join(p.root, 'soul-profile', 'X')); assert.ok(fs.existsSync(path.join(p.root, 'launcher_profiles.json.soul-sicherung')));
  write(path.join(p.root, 'mods/alt.jar'), mod('alt', '1', '1.20.1')); assert.match(L.folderFor(p.root, 'Neu', { mc: '26.4.1', loader: 'fabric' }).dir, /soul-profile/); p.end();
});
test('launcher: sign-ins of the launchers stay closed', async () => {
  const p = pc(), perms = new Permissions({ store: { get: () => ({ workspaceDir: p.home, access: 'full' }) }, logDir: p.home, confirmFn: async () => true }); await assert.rejects(perms.checkPath(path.join(p.root, 'launcher_accounts.json'), 'read'), /Zugangsdaten/); await assert.rejects(perms.requireCommand('type %APPDATA%\\.minecraft\\launcher_accounts.json'), /Zugangsdaten/); await perms.checkPath(path.join(p.root, 'launcher_profiles.json'), 'read'); p.end();
});
