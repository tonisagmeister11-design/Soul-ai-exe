'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const G = require('../src/main/java/guide');
const T = require('../src/main/java/teach');
const { contextBlock } = require('../src/main/agent/prompt');
const { codeContext } = require('../src/main/code/prompt');
const { PACKS } = require('../src/main/agent/toolpacks');

const LOADERS = ['fabric', 'neoforge', 'forge', 'paper', 'datapack'];
test('guide: every chapter is well formed', () => {
  const titles = new Set();
  for (const c of G.all()) {
    assert.ok(c.title && !titles.has(c.title), c.file); titles.add(c.title); assert.ok(c.keys.length || c.core, c.file + ' has no search words'); assert.ok(c.loaders.length && c.loaders.every((l) => LOADERS.includes(l)), c.file);
    for (const p of c.parts) { if (p.code !== undefined && p.lang === 'java') assert.ok(p.file && p.loader, c.file + ': example without a name'); if (p.code && p.lang === 'json') JSON.parse(p.code); }
    for (let i = 1; i < c.older.length; i++) assert.ok(G.cmp(c.older[i - 1].v, c.older[i].v) > 0, `${c.file}: ältere ${c.older[i - 1].v} before ${c.older[i].v}`);
    const raw = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'java', 'guide', c.file), 'utf8'); assert.equal((raw.match(/^```/gm) || []).length % 2, 0, c.file); assert.equal(raw.split('\n').filter((l) => /^- \d[\d.]*: /.test(l)).length, c.older.length, c.file);
  }
});
test('guide: the right chapter comes first', () => {
  const first = (t, o) => (G.find(t, o)[0] || {}).title || '';
  for (const [t, want] of [['Block mit Inventar', /Block-Entity/], ['Rubinschwert', /Schwert/], ['eigener Trank', /Effekt|Trank|Tränke/], ['Mixin', /Mixin/], ['neuer Befehl', /Befehl/], ['eigene Dimension', /Dimension/], ['Paper Plugin mit Menü', /Paper: Menüs/], ['Flüssigkeit', /Flüssigkeit/], ['Crash Log lesen', /Fehler/]]) assert.match(first(t), want, t);
  assert.deepEqual(G.find('danke, das war super'), []);
});
test('guide: examples of the other loader stay out', () => {
  const t = (loader) => G.find('Block-Entity Renderer', { loader, budget: 40000 }).map((c) => c.text).join('\n'); assert.match(t('fabric'), /BuiltInClientRegistries/); assert.doesNotMatch(t('fabric'), /DependentDeferredRegister/); assert.match(t('neoforge'), /DependentDeferredRegister/); assert.doesNotMatch(t('neoforge'), /BuiltInClientRegistries/);
});
test('teach: about Minecraft every brain gets the chapters, each one once', () => {
  const a = T.minecraftFor('Programmiere eine Minecraft Mod mit einem Rubinschwert'); assert.match(a, /## So arbeitest du/); assert.match(a, /## Schwerter/); assert.ok(a.length < 12000, String(a.length));
  const messages = [{ role: 'user', content: `<kontext>\n${a}\n</kontext>\n\nhallo` }], b = T.minecraftFor('Mach noch ein zweites Schwert und einen Block dazu', { messages }); assert.doesNotMatch(b, /## So arbeitest du|## Schwerter/); assert.match(b, /## Bl/);
  assert.equal(T.minecraftFor('danke, sehr gut', { messages }), ''); assert.equal(T.minecraftFor('Schreib mir ein Gedicht über Schwerter'), '');
});
test('teach: knows loader and version of the open project', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-mc-')); fs.writeFileSync(path.join(dir, 'build.gradle'), "plugins { id 'net.neoforged.moddev' version '2' }"); fs.writeFileSync(path.join(dir, 'gradle.properties'), 'minecraft_version=27.1\n'); assert.deepEqual(T.projectOf(dir), { kind: 'neoforge', version: '27.1' });
  const t = T.minecraftFor('füge ein Erz hinzu', { folder: dir }); assert.match(t, /DeferredRegister/); assert.match(t, /## Blöcke anlegen/); assert.doesNotMatch(t, /## Minecraft Launcher/); assert.match(t, /Dein Projekt ist für 27\.1, geprüft ist alles hier für/); fs.rmSync(dir, { recursive: true, force: true });
});
test('teach: reaches main chat, agents and the code workspace', () => {
  const ctx = { store: { get: () => ({ workspaceDir: '/w', access: 'standard' }) }, projects: { active: () => null }, memory: { relevantFor: () => [] } };
  assert.match(contextBlock(ctx, 'hallo', { minecraft: 'MINECRAFT-WISSEN x' }), /MINECRAFT-WISSEN x\n<\/kontext>/); assert.match(codeContext({ folder: '/w', mode: 'edit', minecraft: 'MINECRAFT-WISSEN x' }), /MINECRAFT-WISSEN x\n<\/kontext>/);
  for (const t of ['minecraft_guide', 'minecraft_lookup']) assert.ok(PACKS.java.tools.includes(t)); for (const f of ['agent/agent.js', 'agent/manager.js', 'code/space.js']) assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'main', f), 'utf8'), /minecraft: .*minecraftFor\(/, f);
});

const U = require('../src/main/java/upgrade'), P = require('../src/main/java/project');
const project = (kind, v) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-up-')); for (const [f, t] of Object.entries(P.files(kind, v, { names: P.names({ name: 'Rubin' }), name: 'Rubin' }).files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); } return dir; };
test('upgrade: build files end up exactly like those of a fresh project', () => {
  const V = { fabric: [{ mc: '1.21.1', java: 21, loader: '0.16.0', plugin: 'net.fabricmc.fabric-loom-remap', loom: '1.10.1', api: '0.116.0+1.21.1' }, { mc: '27.1', java: 25, loader: '0.21.0', plugin: 'net.fabricmc.fabric-loom', loom: '1.21.0', api: '0.180.0+27.1' }], neoforge: [{ mc: '1.21.1', java: 21, neo: '21.1.200', dev: '2.0.100' }, { mc: '27.1', java: 25, neo: '27.1.0.5', dev: '2.1.0' }], paper: [{ mc: '1.21.1', java: 21, api: '1.21.1-R0.1-SNAPSHOT', run: '3.0.0' }, { mc: '27.1', java: 25, api: '27.1.build.9-beta', run: '3.3.0' }] };
  for (const [kind, [a, b]] of Object.entries(V)) for (const [from, to] of [[a, b], [b, a]]) { const dir = project(kind, from), want = P.files(kind, to, { names: P.names({ name: 'Rubin' }), name: 'Rubin' }).files, got = U.buildFiles(dir, kind, to); for (const f of Object.keys(want)) if (!f.endsWith('.java')) assert.equal(got[f] || fs.readFileSync(path.join(dir, f), 'utf8'), want[f], `${kind} ${from.mc} -> ${to.mc}: ${f}`); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('upgrade: notices moved folders and changed formats by itself', () => {
  const dir = project('fabric', { mc: '1.21.1', java: 21, loader: '1', plugin: 'net.fabricmc.fabric-loom-remap', loom: '1', api: '1' }), put = (f, j) => { const t = path.join(dir, 'src/main/resources', f); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, JSON.stringify(j)); };
  put('data/rubin/recipes/a.json', { type: 'minecraft:x', result: { item: 'rubin:a' } }); put('data/rubin/tags/item/a.json', { values: [] }); const game = (version, l) => ({ version, files: Object.entries(l).map(([name, j]) => ({ name, read: () => Buffer.from(JSON.stringify(j)) })) }), many = (d, j) => Object.fromEntries(['p', 'q', 'r'].map((n) => [`data/minecraft/${d}/${n}.json`, j]));
  const r = U.compareFormats(game('1', { ...many('recipes', { type: 'minecraft:x', result: { item: 'm:s' } }), ...many('tags/item', { values: ['a'] }) }), game('2', { ...many('recipe', { type: 'minecraft:x', result: { id: 'm:s' } }), ...many('tags/item', { values: ['a'] }) }), dir);
  assert.deepEqual(r.renames, [['data/*/recipes', 'data/*/recipe']]); assert.match(r.text, /alt: .*"item"[\s\S]*neu: .*"id"/); assert.doesNotMatch(r.text, /tags/); fs.rmSync(dir, { recursive: true, force: true });
});
test('old versions: chapters made for that version reach the brain, with code and without today\'s names', () => {
  const g = require('../src/main/java/guide');
  for (const [text, o, want, not] of [['mach mir ein schwert das brennt für 1.12.2', {}, /onItemRightClick[\s\S]*EnumActionResult/, /InteractionResult\./], ['baue eine kiste mit inventar', { kind: 'forge', version: '1.7.10' }, /getStackInSlotOnClosing/, /IBlockState s|BlockEntityTicker/], ['fabric mod 1.20.1 mit einer maschine', {}, /load\(CompoundTag/, /loadAdditional/], ['neuer gegner', { kind: 'neoforge', version: '1.21.1' }, /extends Monster[\s\S]*|getBaseExperience/, /EntityTypes\./], ['mod 1.20.1 forge mit paket', {}, /SimpleChannel/, /CustomPacketPayload/]]) {
    const r = g.forPrompt(text, o); assert.ok(r, text); assert.match(r.text, want, text); assert.doesNotMatch(r.text, not, text); assert.ok(r.text.length < 16000, text + ' ' + r.text.length);
  }
  assert.equal(g.forPrompt('installiere node 1.20.1', {}), null); assert.doesNotMatch(g.forPrompt('mach eine mod mit schwert', {}).text, /FMLPreInit|^## Forge 1/m);
});
test('java_project: old versions become Forge projects with their own Java', async () => {
  const P = require('../src/main/java/project'), n = P.names({ name: 'Rubin Mod' });
  const a = P.files('forge', { mc: '1.12.2', java: 8, rfg: '2.0.10' }, { names: n, name: 'Rubin "Mod"', description: '' }).files; assert.match(a['build.gradle'], /retrofuturagradle/); assert.match(a['src/main/java/de/rubinmod/RubinMod.java'], /name = "Rubin \\"Mod\\""/); JSON.parse(a['src/main/resources/mcmod.info']);
  const b = P.files('forge', { mc: '1.20.1', java: 17, forge: '1.20.1-47.4.32', dev: '2.0.152' }, { names: n, name: 'Rubin Mod', description: '' }).files; assert.match(b['build.gradle'], /legacyforge/); assert.match(b['src/main/resources/META-INF/mods.toml'], /loaderVersion="\[47,\)"/);
  for (const [k, v, m] of [['fabric', '1.12.2', /kind forge/], ['neoforge', '1.20.1', /kind forge/], ['forge', '26.4.1', /neoforge/]]) await assert.rejects(P.versions(k, v), m);
});

test('minecraft guide: everyday questions lead to the right chapter', () => {
  const want = {
    'tricks': 'Gegner in Brand setzen, Gegner anzünden, Brand beim Treffer, set enemy on fire, Blitz einschlagen lassen, Teleportieren, Fliegen, Spieler heilen',
    'werkzeuge': 'hurtEnemy, Waffe anmelden, neues Schwert erstellen, Rüstung',
    'gegenstaende': 'Textur für Gegenstand, Modell JSON Gegenstand, Item registrieren',
    'projekt': 'Sprachdatei, Übersetzung de_de.json',
    'bloecke': 'Block der leuchtet, Drop beim Abbauen',
    'blockentity': 'Block mit Inventar, Truhe programmieren, Ofen Maschine, Energie speichern',
    'rezepte': 'Crafting Rezept, Ofenrezept',
    'weltgenerierung': 'Erz in der Welt generieren, neues Biom',
    'strukturen-dimensionen': 'eigene Dimension, Haus generieren',
    'geschosse': 'Feuerball schießen',
    'bewegung': 'Doppelsprung',
    'effekte': 'neuer Trank, eigene Verzauberung',
    'partikel-ton': 'Partikel anzeigen, Sound abspielen',
    'tasten-hud': 'Taste drücken, HUD anzeigen',
    'menue': 'GUI Bildschirm',
    'befehle': 'Befehl hinzufügen, Command',
    'netzwerk': 'Paket an Server senden',
    'speichern': 'Daten speichern',
    'mixins': 'Mixin',
    'tests': 'Tests schreiben',
    'wesen': 'Boss mit Lebensbalken, Haustier zähmen, Reittier',
    'essen': 'Essen',
    'beute': 'Beutetabelle',
    'tags-fortschritte': 'Fortschritt, Tag',
    'paper-befehle': 'Plugin Befehl',
    'fluessigkeiten': 'Flüssigkeit',
    'client-bauen': 'Zoom Client',
    'mod-aendern': 'Mod ändern',
    'umstellen': 'Update auf neue Version',
    'blockverhalten': 'Redstone Signal, Block rechtsklicken, Pflanze wachsen lassen',
  }, missed = [];
  for (const [id, list] of Object.entries(want)) for (const q of list.split(', ')) if (!G.find(q, { loader: id.startsWith('paper') ? 'paper' : 'fabric' }).some((c) => G.all().find((x) => x.title === c.title).id === id)) missed.push(`${q} -> ${id}`);
  assert.deepEqual(missed, []); assert.equal(G.find('Halloween', { loader: 'fabric' }).length, 0);
});

test('minecraft 1.8.9: project frame and the chapters that go with it', () => {
  const n = P.names({ name: 'PvP Client' }), f = P.files('forge', { mc: '1.8.9', java: 8, forge: '1.8.9-11.15.1.2318-1.8.9', loom: '1.15.54' }, { names: n, name: 'PvP Client', description: '' }).files;
  assert.match(f['build.gradle'], /gg\.essential\.loom' version '1\.15\.54'/); assert.match(f['build.gradle'], /mcp_stable:22-1\.8\.9/); assert.match(f['gradle.properties'], /loom\.platform=forge/); assert.match(f['src/main/resources/mcmod.info'], /1\.8\.9/);
  const client = G.forPrompt('Programmiere mir einen Client für 1.8.9 mit FPS und CPS', {}), sword = G.forPrompt('Schwert für 1.8.9', {}); assert.ok(client.titles.some((t) => /eigener Client/.test(t))); assert.ok(!sword.titles.some((t) => /eigener Client/.test(t))); assert.match(sword.text, /onItemRightClick/);
  for (const [q, t] of [['Kiste mit Inventar für 1.7.10', /TileEntity/], ['Gegner mit KI für 1.12.2', /Wesen/], ['Maschine mit Strom für 1.20.1', /Maschine/], ['Boss für 1.20.1 mit forge', /Wesen/], ['Mod für 1.12.2: eigenes Paket zum Server senden', /Netzwerk/]]) assert.ok((G.forPrompt(q, {}) || { titles: [] }).titles.some((x) => t.test(x)), q);
  assert.doesNotMatch(sword.text, /cpw\.mods/);
});

test('minecraft guide: whole requests bring the right chapters along by themselves', () => {
  const missed = []; for (const [text, want] of [
    ['Programmiere eine Fabric-Mod für die neueste Minecraft-Version mit dem Namen Rubin: ein Rubinschwert mit eigener Textur, das Gegner beim Treffer in Brand setzt. Baue sie, bis die fertige JAR da ist. Einen Server musst du nicht starten.', 'werkzeuge'],
    ['Mach mir eine Minecraft-Mod mit einem Ofen, der doppelt so schnell schmilzt', 'blockentity'],
    ['Ich will eine Mod mit einem Boss, der Feuerbälle schießt', 'wesen'],
    ['Programmiere eine Mod mit neuem Erz, das in der Welt vorkommt, und einer Rüstung daraus', 'weltgenerierung,werkzeuge'],
    ['Mach mir einen Stab für Minecraft, der Blitze schießt', 'tricks'],
    ['Mod mit einem neuen Biom', 'strukturen-dimensionen,weltgenerierung'],
    ['Mod: eine Taste, die mich 10 Blöcke nach vorn teleportiert', 'tasten-hud,tricks'],
    ['Programmiere mir einen eigenen Minecraft Client mit FPS Anzeige und Zoom', 'client-bauen'],
    ['Schreib ein Paper-Plugin mit /sethome und /home', 'paper-befehle'],
    ['Ich will einen neuen Trank in Minecraft, der unsichtbar macht', 'effekte'],
    ['Programmiere einen Rucksack für Minecraft, den man öffnen kann', 'menue'],
    ['Minecraft Mod mit einer Pistole', 'geschosse'],
    ['Mach eine Mod mit einer Kiste, die doppelt so groß ist', 'menue,blockentity'],
    ['Programmiere eine Mod mit einem Apfel, der einen fliegen lässt', 'essen'],
    ['Mod, bei der Kühe auch Diamanten fallen lassen', 'beute'],
    ['Erstelle eine Mod mit einem Block, der leuchtet wenn man draufsteht', 'blockverhalten,bloecke'],
    ['Mach ein Datapack, das ein neues Rezept für Diamanten hat', 'rezepte'],
    ['Mod mit einem Hund, der für mich kämpft', 'wesen'],
    ['Mod mit einer neuen Dimension und einem Portal', 'strukturen-dimensionen'],
    ['Programmiere eine Mod mit Dornen-Verzauberung für Schwerter', 'effekte'],
    ['Mach aus meiner Mod eine Version für die neueste Minecraft Version', 'umstellen'],
    ['Mod mit Autos, in die man einsteigen kann', 'wesen'],
    ['Mein Plugin soll Spielern beim Beitreten ein Item geben', 'paper'],
    ['Paper Plugin mit einem Shop-Menü und Geld', 'paper-inventar,paper-daten'],
  ]) for (const budget of [14000, 9000]) { const got = (G.forPrompt(text, { budget }) || { titles: [] }).titles.map((t) => G.all().find((x) => x.title === t).id), l = want.split(','); if (!(budget > 10000 ? l.every((x) => got.includes(x)) : l.some((x) => got.includes(x)))) missed.push(`${budget} ${text.slice(0, 60)} -> ${got}`); }
  assert.ok(missed.length <= 1, missed.join('\n')); // a tight budget has room for one chapter only
});

test('pixel_image: shapes with coordinates, forgiving rows, and a picture the brain can read', async () => {
  const { draw, square, pixelTool } = require('../src/main/tools/pixel'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-px-')), t = pixelTool(() => dir, async () => {}), ctx = { perms: { checkPath: async (p) => path.resolve(dir, p), log() {} } }, run = (i) => t.run(t.schema.parse(i), ctx), at = 'assets/a/textures/item/s.png';
  const r = await run({ path: at, shapes: [{ type: 'line', at: [4, 11], to: [13, 2], width: 2, color: '#e0115f' }], outline: '#300010' }); assert.match(r.text, /16x16/); assert.match(r.text, /abba/); assert.equal(fs.readFileSync(path.join(dir, at)).readUInt32BE(16), 16);
  await assert.rejects(run({ path: at, rows: ['................', '..cc................', '.cccccc...........'], palette: { c: '#c00' } }), /nur 3 Zeilen[\s\S]*shapes/); await assert.rejects(run({ path: at }), /shapes/); await assert.rejects(run({ path: at, shapes: [{ type: 'pixel', at: [40, 40], color: '#fff' }] }), /leer/);
  assert.match((await run({ path: at, rows: Array.from({ length: 16 }, (_, i) => '.'.repeat(i) + 'cc'), palette: { c: '#c00' } })).text, /16x16[\s\S]*eingepasst/); assert.equal(square(['ab', 'a']).length, 16); assert.equal(draw(8, [{ type: 'noise', at: [0, 0], to: [7, 7], colors: ['#111', '#222'] }]).filter(Boolean).length, 64); fs.rmSync(dir, { recursive: true, force: true });
});
test('resources check: items that are made but never registered', () => {
  const { checkResources } = require('../src/main/java/check'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-reg-')), w = (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); }; w('src/main/resources/fabric.mod.json', '{"id":"a"}');
  w('src/main/java/a/A.java', 'class A { static Item X = new Item(new Item.Properties().setId(K)); }'); assert.match(checkResources(dir).join(), /nirgends angemeldet/); w('src/main/java/a/A.java', 'class A { static Item X = Registry.register(R, K, new Item(new Item.Properties().setId(K))); }'); assert.doesNotMatch(checkResources(dir).join(), /angemeldet/); fs.rmSync(dir, { recursive: true, force: true });
});

test('build errors bring the checked lines that do it right, with the constants and helpers they need', () => {
  const ex = (l, loader, version = '26.4.1') => G.example([].concat(l), { loader, version });
  const sword = ex('public static final Item S = Registry.register(BuiltInRegistries.ITEM, id, new BrennSchwert(new Item.Properties().tool(new ToolMaterial(BlockTags.INCORRECT_FOR_DIAMOND_TOOL, 1800, 8.5F))));', 'fabric'); assert.match(sword, /new ToolMaterial\(BlockTags\.INCORRECT_FOR_DIAMOND_TOOL, 1800, 8\.5F, 3\.5F, 16, REPARATUR\)/); assert.match(sword, /TagKey<Item> REPARATUR =/);
  const block = ex('public static final Block B = Registry.register(BuiltInRegistries.BLOCK, id, new Block(BlockBehaviour.Properties.ofFullCube()));', 'fabric'); assert.match(block, /static <T extends Block> T register\([\s\S]*setId[\s\S]*\n}/); assert.ok(block.split('\n').length < 28);
  assert.doesNotMatch(ex('new ToolMaterial(BlockTags.X)', 'neoforge'), /ModItems\.register\(/); assert.match(ex('GameRegistry.registerItem(new Item(), "x");', 'forge', '1.8.9'), /GameRegistry\.registerItem\(/);
  assert.equal(ex('new ToolMaterial(BlockTags.X)', 'fabric', '1.21.1'), '', 'examples of another version would mislead'); assert.equal(ex('foo.bar(1);', 'fabric'), ''); assert.equal(G.example([], {}), '');
});
test('resources check: recipes in the wrong place and pictures that are none', () => {
  const { checkResources } = require('../src/main/java/check'), { png } = require('../src/main/tools/pixel'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-res-')), w = (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, 'src/main/resources', f)), { recursive: true }); fs.writeFileSync(path.join(dir, 'src/main/resources', f), t); };
  w('assets/a/data/a/recipe/x.json', '{}'); w('assets/a/recipe/y.json', '{}'); w('assets/a/textures/item/leer.png', ''); w('assets/a/textures/item/breit.png', png(18, 3, Buffer.alloc(18 * 3 * 4))); w('assets/a/textures/item/gut.png', png(16, 16, Buffer.alloc(1024))); w('assets/a/textures/block/film.png', png(16, 64, Buffer.alloc(4096))); w('data/a/recipe/z.json', '{}');
  const p = checkResources(dir), t = p.join('\n'); assert.equal(p.length, 4, t); assert.match(t, /src\/main\/resources\/data\/a\/recipe\/x\.json/); assert.match(t, /src\/main\/resources\/data\/a\/recipe\/y\.json/); assert.match(t, /leer\.png: kein gültiges Bild/); assert.match(t, /breit\.png: 18x3/); fs.rmSync(dir, { recursive: true, force: true });
});
test('project names: a package with umlauts is put right instead of refused', () => {
  const { names } = require('../src/main/java/project'); assert.equal(names({ name: 'Größen Rechner', pkg: 'de.max.größen-rechner' }).pkg, 'de.max.groessenrechner'); assert.equal(names({ name: 'Rubin', pkg: 'de.Max.Mod' }).pkg, 'de.max.mod'); assert.throws(() => names({ name: 'Rubin', pkg: 'de.new.x' }), /Paketname/);
});
test('writing a Java file tells at once which imports do not exist in this version', async () => {
  const { importNote } = require('../src/main/tools/java'), { createZip } = require('../src/main/zip'), crypto = require('crypto'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-imp-')), jar = path.join(dir, 'spiel.jar'), f = path.join(dir, 'src', 'main', 'java', 'A.java'); fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(jar, createZip(['net/minecraft/world/item/ToolMaterial', 'net/minecraft/world/item/Item', 'net/minecraft/world/item/Item$Properties', 'net/minecraft/tags/BlockTags'].map((n) => ({ name: n + '.class', data: Buffer.from('x') })))); const code = 'package a;\nimport java.util.List;\nimport net.minecraft.world.item.Item.Properties;\nimport static net.minecraft.world.item.Item.byId;\nimport net.minecraft.world.level.block.tags.BlockTags;\nimport net.minecraft.world.item.Gibtsnicht;\n';
  assert.equal(await importNote(f, code), '', 'without known libraries it stays quiet'); fs.mkdirSync(path.join(dir, '.soul')); const key = crypto.createHash('sha1').update(Array(6).fill('').join('\0')).digest('hex'); fs.writeFileSync(path.join(dir, '.soul', 'java-classpath.json'), JSON.stringify({ key, jars: [jar] }));
  const t = await importNote(f, code); assert.match(t, /block\.tags\.BlockTags → richtig ist net\.minecraft\.tags\.BlockTags/); assert.match(t, /- net\.minecraft\.world\.item\.Gibtsnicht/); assert.equal(t.trim().split('\n').length, 3, t); fs.rmSync(dir, { recursive: true, force: true });
});
test('a source folder instead of the project: the build file above it counts', async () => {
  const { look } = require('../src/main/tools/java'), dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'soul-up-'))), src = path.join(dir, 'mod', 'src', 'main', 'java'), ctx = (d) => ({ projects: { active: () => ({ path: d }) }, store: { get: () => ({ workspaceDir: d }) }, conv: {}, perms: { checkPath: async (p, k, b) => path.resolve(b, p) } });
  fs.mkdirSync(src, { recursive: true }); fs.writeFileSync(path.join(dir, 'mod', 'build.gradle'), "plugins { id 'net.fabricmc.fabric-loom' }"); fs.writeFileSync(path.join(src, 'A.java'), 'class A {}'); const root = path.join(dir, 'mod');
  for (const f of ['src/main/java', 'src', 'src/main/java/A.java', undefined, '.']) { const p = await look(ctx(root), f); assert.equal(p.dir, root, String(f)); assert.equal(p.kind, 'fabric'); } assert.equal((await look(ctx(dir))).dir, root); await assert.rejects(look(ctx(dir), 'gibtsnicht'), /gibt es nicht/);
  fs.mkdirSync(path.join(dir, 'solo', 'x'), { recursive: true }); assert.equal((await look(ctx(path.join(dir, 'solo')), 'x')).dir, path.join(dir, 'solo', 'x'), 'never looks above the open folder'); fs.rmSync(dir, { recursive: true, force: true });
});
test('build errors: one entry per missing name, what can be explained first, own class named like the library one', () => {
  const { explainErrors } = require('../src/main/java/index'), err = (f, n, m, ...b) => [`${f}:${n}: error: ${m}`, ...b, ''].join('\n'), sym = (n, name) => err('/p/A.java', n, 'cannot find symbol', `        ${name} x;`, '        ^', `  symbol:   class ${name}`, '  location: class A');
  const ix = { exact: () => [], similar: (n) => (n === 'Tier' ? ['io.netty.util.Timer', 'net.minecraft.world.item.ToolMaterial'] : []), lookup: () => [], rank: (l) => l, all: () => [] };
  const out = [...Array.from({ length: 9 }, (_, i) => err('/p/A.java', 50 + i, `incompatible types: ${i}`, `   f${i}();`, '   ^')), sym(3, 'Tier'), sym(7, 'Tier'), sym(9, 'Tier'), sym(9, 'Tier').replace(/ {2,}/g, ' '), err('/p/B.java', 2, 'B is already defined in this compilation unit', 'import net.x.B;', '^')].join('\n'), e = explainErrors(out, ix, { root: '/p' });
  assert.equal(e.count, 13); assert.match(e.text, /^A\.java:3: cannot find symbol \(auch Zeile 7, 9\)/); assert.equal(e.text.match(/Tier gibt es/g).length, 1); assert.match(e.text, /Ähnlich: net\.minecraft\.world\.item\.ToolMaterial/); assert.doesNotMatch(e.text, /netty/); assert.match(e.text, /heißt genauso wie die importierte/); assert.match(e.text, /… und 3 weitere Fehler/);
});
test('an own class named like the imported one is reported on saving, nested classes are fine', async () => {
  const { importNote } = require('../src/main/tools/java'), f = path.join(os.tmpdir(), 'X.java');
  const t = await importNote(f, 'package a;\nimport net.fabricmc.api.ClientModInitializer;\n\npublic class ClientModInitializer implements ClientModInitializer {\n}\n'); assert.match(t, /Deine Klasse ClientModInitializer heißt genauso wie die importierte net\.fabricmc\.api\.ClientModInitializer/); assert.match(t, /fabric\.mod\.json/);
  assert.equal(await importNote(f, 'import net.x.Item;\npublic final class ModItems {\n  static class Item {}\n  Item i;\n}\n'), ''); assert.equal(await importNote(f, 'import java.util.List;\n// class List\npublic class Liste {}\n'), '');
});
test('recipes: wrong folder and the format of an older version are reported on saving, with the right line', () => {
  const { resourceNote, checkResources } = require('../src/main/java/check'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-rez-')), ver = (v) => fs.writeFileSync(path.join(dir, 'gradle.properties'), `minecraft_version=${v}\n`), res = path.join(dir, 'src', 'main', 'resources');
  const alt = '{"type":"minecraft:crafting_shaped","pattern":["R","S"],"key":{"R":{"item":"a:rubin"},"S":{"tag":"minecraft:planks"}},"result":{"item":"a:schwert","count":2}}', neu = '{"type":"minecraft:crafting_shaped","pattern":["R","S"],"key":{"R":"a:rubin","S":"#minecraft:planks"},"result":{"id":"a:schwert"}}', good = path.join(res, 'data', 'a', 'recipe', 'x.json'), bad = path.join(res, 'assets', 'a', 'data', 'a', 'recipe', 'x.json');
  ver('26.4.1'); const t = resourceNote(bad, alt); assert.match(t, /gehört nach src\/main\/resources\/data\/a\/recipe\/x\.json/); assert.ok(t.includes('"result":{"id":"a:schwert","count":2} statt "item"')); assert.ok(t.includes('"R":"a:rubin" statt "R":{"item":"a:rubin"}')); assert.equal(resourceNote(good, neu), ''); assert.equal(resourceNote(good, '{"type":"minecraft:crafting_shapeless","ingredients":[{"fabric:type":"fabric:components","base":"a:b"},["a:c","a:d"]],"result":{"id":"a:x"}}'), '');
  assert.match(resourceNote(good, '{"type":"minecraft:crafting_shapeless","ingredients":[{"tag":"minecraft:planks"}],"result":{"id":"a:x"}}'), /"#minecraft:planks" statt/); ver('1.21.1'); assert.doesNotMatch(resourceNote(good, alt), /Zutaten/); assert.match(resourceNote(good, alt), /"id":"a:schwert"/); ver('1.20.1'); assert.equal(resourceNote(good, alt), '');
  ver('26.4.1'); fs.mkdirSync(path.dirname(good), { recursive: true }); fs.writeFileSync(good, alt); assert.match(checkResources(dir).join('\n'), /x\.json: Altes Rezeptformat, Minecraft 26\.4\.1 überspringt/); fs.writeFileSync(good, neu); assert.deepEqual(checkResources(dir), []); assert.equal(resourceNote(path.join(dir, 'README.md'), 'x'), ''); fs.rmSync(dir, { recursive: true, force: true });
});
test('hints only name tools and parameters that exist', () => {
  const src = path.join(__dirname, '..', 'src', 'main'), files = ['tools', 'java'].flatMap((d) => fs.readdirSync(path.join(src, d)).filter((f) => f.endsWith('.js')).map((f) => path.join(src, d, f))), all = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n'), names = new Set([...all.matchAll(/name: '([a-z][a-z0-9_]*)'|\b([a-z]\w*): z\./g)].map((m) => m[1] || m[2])); // tools and their parameters
  const told = new Set([...all.matchAll(/(?<![\w.])mit ([a-z][a-z0-9]*_[a-z0-9_]+)(?![\w(.])/g)].map((m) => m[1])); assert.ok(told.size > 5); assert.deepEqual([...told].filter((n) => !names.has(n)), []);
});
test('build errors: final fields, a wrong type with the call to leave out, and each error only once', () => {
  const { explainErrors } = require('../src/main/java/index'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-typ-')), f = path.join(dir, 'A.java'); fs.writeFileSync(f, 'class A {\n  public static final Block B;\n  void a() {\n    B = new BlockItem(C.STEIN.defaultBlockState(), p);\n  }\n}\n');
  const e = (ind, extra) => [`${ind}${f}:4: error: incompatible types: BlockState cannot be converted to Block`, `${ind}    B = new BlockItem(C.STEIN.defaultBlockState(), p);`, `${ind}                     ^`, `${ind}Note: Some messages have been simplified`, ...extra], r = explainErrors([...e('', ['']), ...e('  ', ['  1 error', '']), `${f}:4: error: cannot assign a value to static final variable B`, '    B = new BlockItem(', '    ^'].join('\n'), null, { root: dir });
  assert.equal(r.count, 2, r.text); assert.match(r.text, /Verlangt ist Block, dein Ausdruck liefert BlockState/); assert.match(r.text, /nicht später in einer Methode: public static final Block B = …;/); assert.doesNotMatch(r.text, /Note:|1 error/); fs.rmSync(dir, { recursive: true, force: true });
});
test('an own item class that nothing creates is reported', () => {
  const { checkResources } = require('../src/main/java/check'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-nie-')), w = (n, t) => { fs.mkdirSync(path.join(dir, 'src/main/java'), { recursive: true }); fs.writeFileSync(path.join(dir, 'src/main/java', n), t); }; fs.mkdirSync(path.join(dir, 'src/main/resources'), { recursive: true });
  w('Feuer.java', 'public class Feuer extends Item {\n  public Feuer(Properties p) { super(p); }\n}'); w('M.java', 'class M { Item a = new Item(p); } // new Feuer(p)'); assert.match(checkResources(dir).join(), /Die Klasse Feuer wird nirgends benutzt/);
  for (const t of ['class M { Item a = new Feuer(p); }', 'class M { Item a = r("x", Feuer::new); }', 'class M extends Feuer { }']) { w('M.java', t); assert.doesNotMatch(checkResources(dir).join(), /Klasse Feuer/, t); } fs.rmSync(dir, { recursive: true, force: true });
});
test('what compiles but stops the game: registered twice, registering again in the client part, items without a model', () => {
  const { checkResources, resourceNote } = require('../src/main/java/check'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-dop-')), w = (n, t) => { const f = path.join(dir, 'src/main', n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); return f; }, all = () => checkResources(dir).filter((x) => !/hat im Spiel kein Aussehen|^Ohne Namen/.test(x)).join('\n'); fs.writeFileSync(path.join(dir, 'gradle.properties'), 'minecraft_version=26.4.1\n');
  w('resources/assets/a/lang/en_us.json', '{}'); w('java/Start.java', 'public class Start implements ModInitializer {\n  public void onInitialize() { Dinge.init(); LOG.info("x"); }\n}'); w('java/Start2.java', 'public class Start2 implements ClientModInitializer {\n  public void onInitializeClient() { Dinge.init(); Bilder.init(); }\n}');
  const body = (x) => `public class Dinge {\n  static void init() {\n    Identifier id = Start.id("stein");\n    B = Registry.register(BuiltInRegistries.BLOCK, id, new Block(p));\n    ResourceKey<Item> item = ResourceKey.create(Registries.ITEM, id);\n    Registry.register(BuiltInRegistries.ITEM, item, new BlockItem(B, p));\n    ${x}\n  }\n}`;
  w('java/Dinge.java', body('C = Registry.register(BuiltInRegistries.ITEM, Start.id("stein"), new BlockItem(B, q));')); let t = all(); assert.match(t, /"stein" wird 2-mal als ITEM angemeldet/); assert.match(t, /Dinge\.init\(\) wird beim Start und im Client-Teil/); assert.doesNotMatch(t, /Bilder|als BLOCK/);
  w('java/Dinge.java', body('C = Registry.register(BuiltInRegistries.ITEM, Start.id("apfel"), new Item(q));')); w('java/Start2.java', 'public class Start2 implements ClientModInitializer {\n  public void onInitializeClient() { Bilder.init(); }\n}'); assert.equal(all(), '');
  w('java/Dinge.java', 'public class Dinge {\n  static Item r(String name, Item i) { return Registry.register(BuiltInRegistries.ITEM, Start.id(name), i); }\n  static Block b(String name, Block i) { ResourceKey<Item> k = key(name); Registry.register(BuiltInRegistries.ITEM, k, x); return i; }\n  static Item A = r("a", x), B = r("b", y);\n}'); assert.equal(all(), '', 'names handed to a helper are unknown');
  w('java/Dinge.java', 'public class Dinge {\n  static final X A = ITEMS.registerItem("rubin", Item::new);\n  static final X B = ITEMS.registerItem("rubin", Item::new);\n}'); assert.match(all(), /"rubin" wird 2-mal als ITEM/); w('java/Dinge.java', 'public class Dinge { }');
  const f = w('resources/assets/a/items/schwert.json', '{"description":{"translate":"item.a.schwert"}}'); assert.match(all(), /items\/schwert\.json: "model" fehlt/); assert.match(resourceNote(f, '{}'), /"model":"a:item\/schwert"/); assert.equal(resourceNote(f, '{"model":{"type":"minecraft:model","model":"a:item/schwert"}}'), ''); fs.writeFileSync(path.join(dir, 'gradle.properties'), 'minecraft_version=1.21.1\n'); assert.doesNotMatch(all(), /"model" fehlt/); fs.rmSync(dir, { recursive: true, force: true });
});
test('build files that worked are remembered, a changed version is reported when saving and after a failed build', () => {
  const keep = require('../src/main/java/keep'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-bau-')), f = path.join(dir, 'build.gradle'), w = (t) => { fs.writeFileSync(f, t); return t; }, a = "plugins {\n\tid 'net.fabricmc.fabric-loom' version '1.20.2'\n}\n";
  w(a); assert.equal(keep.note(f, a.replace('1.20.2', '1.8.0')), '', 'nothing known yet'); assert.equal(keep.back(dir), ''); keep.remember(dir); assert.equal(keep.back(dir), ''); assert.equal(keep.note(f, a + '\n// Notiz\n'), '');
  const b = w(a.replace('1.20.2', '1.8.0')); assert.match(keep.note(f, b), /version '1\.20\.2'` ist das Projekt eingerichtet/); assert.match(keep.back(dir), /build\.gradle: dort stand `id 'net\.fabricmc\.fabric-loom' version '1\.20\.2'`, jetzt `id 'net\.fabricmc\.fabric-loom' version '1\.8\.0'`/);
  const c = w(a + "dependencies {\n\timplementation 'a:b:1.0'\n}\n"); assert.equal(keep.note(f, c), '', 'adding something is no changed version'); assert.match(keep.back(dir), /neu ist `dependencies \{` und `implementation 'a:b:1\.0'`/); w(a.replace(/\n/g, '\r\n')); assert.equal(keep.back(dir), '', 'line ends do not matter');
  w(b); keep.forget(dir); assert.equal(keep.back(dir), ''); assert.equal(keep.note(f, a), ''); fs.rmSync(dir, { recursive: true, force: true });
});
test('fabric.mod.json next to the build file is reported, the right place is not', () => {
  const { resourceNote } = require('../src/main/java/check'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-ort-')), res = path.join(dir, 'src', 'main', 'resources'); fs.mkdirSync(res, { recursive: true }); fs.writeFileSync(path.join(dir, 'build.gradle'), '');
  const t = resourceNote(path.join(dir, 'fabric.mod.json'), '{}'); assert.match(t, /gehört nach src\/main\/resources\/fabric\.mod\.json\. Lösche/); fs.writeFileSync(path.join(res, 'fabric.mod.json'), '{}'); assert.match(resourceNote(path.join(dir, 'fabric.mod.json'), '{}'), /dort liegt schon eine/);
  assert.equal(resourceNote(path.join(res, 'fabric.mod.json'), '{}'), ''); fs.rmSync(dir, { recursive: true, force: true });
});
test('trying one version after the other counts as the same failure', () => {
  const { Proof } = require('../src/main/agent/proof'), p = new Proof(), no = (v) => `Bauen fehlgeschlagen.\nPlugin [id: 'net.fabricmc.fabric-loom', version: '${v}'] was not found in any of the following sources:\n- (loom.gradle.plugin:${v})`, go = (t) => p.add('java_build', {}, { isError: true }, t, false);
  assert.equal(go(no('1.8.0')), ''); assert.match(go(no('1.7.4')), /nur mit einer anderen Versionsnummer\. Rate keine weitere/); assert.match(go(no('1.7.4')), /genau dieselben Fehler/); go(no('0.16.11')); assert.ok(!p.stuck); go(no('1.4.0-alpha.3')); assert.ok(p.stuck);
  const q = new Proof(), err = (n) => `Bauen fehlgeschlagen.\n${n} Fehler im Code:\nA.java:${n}: ;`; assert.equal(q.add('java_build', {}, { isError: true }, err(9), false), ''); assert.equal(q.add('java_build', {}, { isError: true }, err(8), false), '', 'fewer errors are progress');
});
test('models are compared with what the game really has, the hint names the whole path and the right model', () => {
  const { checkResources, resourceNote, gameFiles } = require('../src/main/java/check'), { createZip } = require('../src/main/zip'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-mod-')), w = (n, t) => { const f = path.join(dir, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); return f; }, R = 'src/main/resources/assets/a/', all = () => checkResources(dir).join('\n');
  w('gradle.properties', 'minecraft_version=26.4.1\n'); w(R + 'items/schwert.json', '{"model":{"type":"minecraft:model","model":"a:item/schwert"}}'); w(R + 'textures/item/schwert.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQ', 'base64')); w(R + 'models/block/stein.json', '{"parent":"minecraft:block/cube_all","textures":{"all":"minecraft:block/stone"}}'); w(R + 'blockstates/stein.json', '{"variants":{"":{"model":"a/stein"}}}'); w(R + 'items/stein.json', '{"model":{"type":"minecraft:model","model":"a:block/stein"}}');
  assert.equal(gameFiles(dir), null); let t = all(); assert.match(t, /^src\/main\/resources\/assets\/a\/items\/schwert\.json: Modell a:item\/schwert fehlt\. Lege die Datei src\/main\/resources\/assets\/a\/models\/item\/schwert\.json an/m); assert.doesNotMatch(t, /in Minecraft nicht/, 'without the game nothing is claimed');
  const names = ['item/handheld', 'item/generated', 'block/cube_all', ...Array.from({ length: 520 }, (_, i) => 'item/x' + i)].map((n) => `assets/minecraft/models/${n}.json`); w('minecraft-merged.jar', createZip(names.map((name) => ({ name, data: Buffer.from('{}') })))); w('.soul/java-classpath.json', JSON.stringify({ jars: [path.join(dir, 'minecraft-merged.jar')] })); assert.ok(gameFiles(dir).has('assets/minecraft/models/item/handheld.json'));
  w(R + 'models/item/schwert.json', '{"parent":"item/handheld_item_frame"}'); t = all(); assert.match(t, /models\/item\/schwert\.json: Ein Modell "item\/handheld_item_frame" gibt es in Minecraft nicht.*"minecraft:item\/handheld"/); assert.match(t, /blockstates\/stein\.json: Ein Modell "a\/stein" gibt es in Minecraft nicht.*Richtig ist "a:block\/stein"/);
  w(R + 'blockstates/stein.json', '{"variants":{"":{"model":"a:block/stein"}}}'); w(R + 'models/item/schwert.json', '{"parent":"item/handheld"}'); assert.match(all(), /^src\/main\/resources\/assets\/a\/models\/item\/schwert\.json: Die Textur fehlt.*"layer0":"a:item\/schwert"/); w(R + 'models/item/schwert.json', '{"parent":"item/handheld","textures":{"layer0":"a:item/schwert"}}'); assert.equal(all(), '');
  const f = w('assets/a/models/item/x.json', '{}'); assert.match(resourceNote(f, '{}'), /gehört nach src\/main\/resources\/assets\/a\/models\/item\/x\.json/); assert.match(all(), /assets\/a\/models\/item\/x\.json: Das liest das Spiel dort nicht/); fs.writeFileSync(path.join(dir, 'gradle.properties'), ''); assert.equal(resourceNote(f, '{}'), '', 'an ordinary program may have such a folder'); fs.rmSync(dir, { recursive: true, force: true });
});
test('a sword without values is reported, one with values or another name is not', () => {
  const { checkResources } = require('../src/main/java/check'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-wert-')), w = (t) => fs.writeFileSync(path.join(dir, 'src/main/java/D.java'), `public class D {\n  static Item A = ${t};\n}`); for (const d of ['java', 'resources']) fs.mkdirSync(path.join(dir, 'src/main', d), { recursive: true }); fs.writeFileSync(path.join(dir, 'gradle.properties'), 'minecraft_version=26.4.1\n'); const all = () => checkResources(dir).join('\n');
  const reg = (n, p) => `Registry.register(BuiltInRegistries.ITEM, M.id("${n}"), new Item(new Item.Properties()${p}))`; w(reg('rubin_schwert', '')); assert.match(all(), /"rubin_schwert" hat keine Werte.*\.sword\(ToolMaterial\.DIAMOND, 3, -2\.4F\)/); w(reg('ruby_pickaxe', '')); assert.match(all(), /\.pickaxe\(/); w(reg('spitzhacke', '')); assert.match(all(), /\.pickaxe\(/);
  for (const t of [reg('rubin_schwert', '.sword(ToolMaterial.IRON, 3, -2.4F)'), reg('rubin_schwert', '.attributes(x)'), reg('rubin', ''), reg('schwertgriff', '')]) { w(t); assert.equal(all(), '', t); } w(reg('rubin_schwert', '')); fs.writeFileSync(path.join(dir, 'gradle.properties'), 'minecraft_version=1.20.1\n'); assert.equal(all(), ''); fs.rmSync(dir, { recursive: true, force: true });
});
test('registered through an own method: missing look and name are reported, invented model types and null as well', () => {
  const { checkResources, resourceNote } = require('../src/main/java/check'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-bild-')), w = (n, t) => { const f = path.join(dir, 'src/main', n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); return f; }, all = () => checkResources(dir, null).join('\n'), R = 'resources/assets/rubin/'; fs.writeFileSync(path.join(dir, 'gradle.properties'), 'minecraft_version=26.4.1\n');
  w('resources/fabric.mod.json', '{"id":"rubin"}'); w('java/ModItems.java', 'public class ModItems {\n  static <T extends Item> T register(String name, Function<Item.Properties, T> factory, Item.Properties props) {\n    ResourceKey<Item> key = ResourceKey.create(Registries.ITEM, Identifier.fromNamespaceAndPath("rubin", name));\n    return Registry.register(BuiltInRegistries.ITEM, key, factory.apply(props.setId(key)));\n  }\n}');
  w('java/ModTools.java', 'public class ModTools {\n  static final ToolMaterial R = new ToolMaterial(BlockTags.X, 1800, 8.5F, 3.5F, 16, null);\n  static final Item AXT = ModItems.register("rubin_axt", Item::new, new Item.Properties().axe(R, 5, -3));\n  static final Object X = Andere.register("fremd", 1);\n}');
  let t = all(); assert.match(t, /"rubin_axt" hat im Spiel kein Aussehen.*src\/main\/resources\/assets\/rubin\/items\/rubin_axt\.json: \{"model":\{"type":"minecraft:model","model":"rubin:item\/rubin_axt"\}\}/); assert.match(t, /Ergänze in src\/main\/resources\/assets\/rubin\/lang\/en_us\.json.*"item\.rubin\.rubin_axt"/); assert.match(t, /Mit null bricht das Spiel/); assert.doesNotMatch(t, /fremd|"rubin" hat|2-mal/);
  w('java/ModTools.java', 'public class ModTools {\n  static final ToolMaterial R = new ToolMaterial(BlockTags.X, 1800, 8.5F, 3.5F, 16, REPARATUR);\n  static final Item AXT = ModItems.register("rubin_axt", Item::new, new Item.Properties().axe(R, 5, -3));\n}'); w(R + 'lang/en_us.json', '{"item.rubin.rubin_axt":"Ruby Axe"}'); w(R + 'models/item/rubin_axt.json', '{"parent":"minecraft:item/handheld","textures":{"layer0":"minecraft:item/iron_axe"}}');
  const f = w(R + 'items/rubin_axt.json', '{"model":{"type":"minecraft:handheld","textures":{"layer0":"rubin:item/rubin_axt"}}}'); assert.match(all(), /^src\/main\/resources\/assets\/rubin\/items\/rubin_axt\.json: "type":"minecraft:handheld" gibt es hier nicht.*models\/item\/rubin_axt\.json\.$/); assert.match(resourceNote(f, fs.readFileSync(f, 'utf8')), /gibt es hier nicht/);
  w(R + 'items/rubin_axt.json', '{"model":{"type":"model"}}'); assert.match(all(), /fehlt das Modell selbst/); for (const j of ['{"model":{"type":"minecraft:model","model":"rubin:item/rubin_axt"}}', '{"model":{"type":"minecraft:select","cases":[]}}', '{"model":{"type":"fabric:eigen"}}']) { w(R + 'items/rubin_axt.json', j); assert.equal(all(), '', j); }
  w('java/ModBlocks.java', 'public class ModBlocks {\n  static Block block(String name) { Block b = Registry.register(BuiltInRegistries.BLOCK, id(name), x); Registry.register(BuiltInRegistries.ITEM, id(name), new BlockItem(b, p)); return b; }\n  static Block ERZ = block("rubin_erz");\n}'); t = all(); assert.match(t, /"rubin_erz" hat im Spiel kein Aussehen.*"rubin:block\/rubin_erz"/); assert.match(t, /Der Block "rubin_erz".*blockstates\/rubin_erz\.json/); assert.match(t, /"block\.rubin\.rubin_erz"/); assert.doesNotMatch(t, /"item\.rubin\.rubin_erz"/);
  w('java/Daten.java', 'public class Daten implements DataGeneratorEntrypoint { }'); assert.equal(all(), '', 'generated files are not missed'); fs.rmSync(dir, { recursive: true, force: true });
});
test('build errors: a function where the method wants something else', () => {
  const { explainErrors } = require('../src/main/java/index'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-fun-')), f = path.join(dir, 'A.java'), l = '  static final Item A = ModItems.register("axt", (props) -> new Item(props));'; fs.writeFileSync(f, `class A {\n${l}\n}\n`);
  const r = explainErrors(`${f}:2: error: incompatible types: Properties is not a functional interface\n${l}\n                                                 ^\n1 error`, null, { root: dir }); assert.equal(r.count, 1); assert.match(r.text, /erwartet die Methode Properties, du gibst eine Funktion an.*Function<Item\.Properties, T> factory.*factory\.apply\(props\) statt new Item\(props\)/); fs.rmSync(dir, { recursive: true, force: true });
});
test('a helper method of the project that does not fit the call: shown as it is declared, and a finished item is no function', () => {
  const { explainErrors } = require('../src/main/java'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-eigen-')), at = path.join(dir, 'src/main/java/de/x'); fs.mkdirSync(at, { recursive: true });
  const items = path.join(at, 'ModItems.java'), tools = path.join(at, 'ModTools.java'), call = '  static final Item SCHWERT = ModItems.register("schwert", (p) -> new Schwert(p));';
  fs.writeFileSync(items, 'class ModItems {\n  static <T extends Item> T register(String name, net.minecraft.world.item.Item.Properties props) {\n    return null;\n  }\n  static <T extends Item> T register(String name, Item factory, Item.Properties props) {\n    return factory.apply(props);\n  }\n}\n'); fs.writeFileSync(tools, `class ModTools {\n${call}\n}\n`);
  const r = explainErrors(`${items}:6: error: cannot find symbol\n    return factory.apply(props);\n                  ^\n  symbol:   method apply(Properties)\n  location: variable factory of type Item\n${tools}:2: error: no suitable method found for register(String,(p)->new Schwert(p))\n${call}\n                                     ^\n    method ModItems.<T#1>register(String,Properties) is not applicable\n2 errors`, null, { root: dir });
  assert.equal(r.count, 2); assert.match(r.text, /factory hat bei dir den Typ Item.*Function<Item\.Properties, T> factory/); assert.match(r.text, /ModItems\.register gibt es so: register\(String name, Item\.Properties props\) \| register\(String name, Item factory, Item\.Properties props\)\..*lösche die Form/);
  const other = explainErrors(`${tools}:2: error: no suitable method found for println(String,int)\n  System.out.println("a", 1);\n            ^\n1 error`, null, { root: dir }); assert.doesNotMatch(other.text, /Deine eigene Methode/, 'nur eigene Methoden'); fs.rmSync(dir, { recursive: true, force: true });
});
test('names in the language file that belong to nothing: the file is wrong, not the code', () => {
  const { checkResources, registeredIds } = require('../src/main/java/check'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-namen-')), put = (p, t) => { const f = path.join(dir, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
  put('gradle.properties', 'minecraft_version=26.4.1\n'); put('src/main/resources/fabric.mod.json', '{"id":"rubin"}'); put('src/main/java/a/ModItems.java', 'class ModItems {\n  static final Item S = register("rubin_schwert", new Item.Properties());\n  static Item register(String name, Item.Properties p) {\n    return Registry.register(BuiltInRegistries.ITEM, key(name), new Item(p));\n  }\n}\n');
  put('src/main/resources/assets/rubin/lang/en_us.json', '{"item.rubin.rubin_sword":"Ruby Sword"}'); let t = checkResources(dir, null).join('\n'); assert.match(t, /"item\.rubin\.rubin_schwert": "…"/); assert.match(t, /hat Namen für "item\.rubin\.rubin_sword", so ist aber nichts angemeldet\. Im Java-Code heißt es "rubin_schwert"\. Ändere die Schlüssel in der Sprachdatei/);
  put('src/main/resources/assets/rubin/lang/en_us.json', '{"item.rubin.rubin_schwert":"Ruby Sword","item.rubin.rubin_schwert.tooltip":"x","item.rubin.extra":"y"}'); t = checkResources(dir, null).join('\n'); assert.doesNotMatch(t, /hat Namen für|Ohne Namen/); assert.deepEqual(registeredIds(dir, 'rubin'), ['rubin:rubin_schwert']); fs.rmSync(dir, { recursive: true, force: true });
});
test('the game crashed at the start: the reason comes from its crash report, only from this start', () => {
  const { crash } = require('../src/main/tools/java'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-absturz-')), at = path.join(dir, 'run/crash-reports'), f = path.join(at, 'crash-1-client.txt'); assert.equal(crash(dir, 0), ''); fs.mkdirSync(at, { recursive: true });
  fs.writeFileSync(f, `---- Minecraft Crash Report ----\nTime: x\nDescription: Initializing game\n\njava.lang.RuntimeException: Could not execute entrypoint\n${'\tat a.b.C.d(C.java:1)\n'.repeat(30)}Caused by: java.lang.NullPointerException: Item id not set\n\tat de.x.ModItems.init(ModItems.java:12)\n\nA detailed walkthrough of the error\n-- Head --\nviel\n`);
  const t = crash(dir, Date.now() - 1000); assert.match(t, /^Absturzbericht run\/crash-reports\/crash-1-client\.txt:\nDescription: Initializing game\njava\.lang\.RuntimeException[\s\S]*Caused by: java\.lang\.NullPointerException: Item id not set\n\tat de\.x\.ModItems\.init\(ModItems\.java:12\)$/); assert.equal((t.match(/a\.b\.C/g) || []).length, 4); assert.equal(crash(dir, Date.now() + 60000), '', 'ein alter Bericht zählt nicht');
  fs.writeFileSync(f, 'Description: Initializing game\n\njava.lang.IllegalStateException: Unable to initialize SDL: No available video device\n'); assert.match(crash(dir, 0), /Das liegt nicht an der Mod/); fs.rmSync(dir, { recursive: true, force: true });
});
