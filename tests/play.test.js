'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { game } = require('./fakes/game.cjs');
const plan = require('../src/main/minecraft/plan');
const line = require('../src/main/minecraft/play');
const M = require('../src/main/minecraft/spieler');
const L = require('../src/main/java/launcher');
const { ToolRegistry } = require('../src/main/tools');
const P = require('../src/main/tools/play');
const { guessPacks } = require('../src/main/agent/toolpacks');
const { playHint } = require('../src/main/agent/prompt');

const write = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof t === 'string' ? t : JSON.stringify(t)); };
/** A player's PC with one Fabric profile, and a tool context that notes every question. */
function pc(answer = async () => {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-play-')), root = path.join(home, '.minecraft'), asked = [], steps = [], ctl = new AbortController(); P.servers.clear(); line.drop();
  write(path.join(root, 'launcher_profiles.json'), { profiles: { f: { name: 'Fabric', type: 'custom', lastVersionId: 'fabric-loader-0.20.1-26.4.1', lastUsed: '2026-12-01T00:00:00Z' } }, settings: {}, version: 3 }); write(path.join(root, 'versions/fabric-loader-0.20.1-26.4.1/fabric-loader-0.20.1-26.4.1.json'), { id: 'fabric-loader-0.20.1-26.4.1', inheritsFrom: '26.4.1', libraries: [{ name: 'net.fabricmc:fabric-loader:0.20.1' }] });
  const ctx = { env: { HOME: home }, platform: 'linux', tools: path.join(home, 'tools'), signal: ctl.signal, progress: (p) => steps.push(p), conv: {}, perms: { require: async (cat, o) => { asked.push({ cat, ...o }); await answer(o); return true; }, log() {} } }, reg = new ToolRegistry([P.tools()]);
  return { home, root, asked, steps, ctl, ctx, run: async (input) => { const r = await reg.execute({ name: 'minecraft_play', input }, ctx); return { text: r.content, bad: r.isError }; }, end: () => { line.drop(); fs.rmSync(home, { recursive: true, force: true }); } };
}

test('play: a building plan becomes single blocks, later lines win', () => {
  const d = new ToolRegistry([P.tools()]).definitions(['minecraft_play'])[0].function.parameters; assert.deepEqual(d.required, ['action']); assert.equal(d.properties.plan.type, 'string', 'als Text kommt der Plan Zeile für Zeile an'); assert.equal(plan.expand('["fill 0 0 0 1 0 1 stone","setblock 0 1 0 torch"]').blocks.length, 5);
  const p = plan.expand('fill 0 0 0 6 0 6 oak_planks\n/fill 0 1 0 6 4 6 minecraft:oak_log hollow\n```\n2. setblock 3,1,0 oak_door[facing=south]  # Tür\nsetblock 2 2 0 glass_pane'), at = (x, y, z) => (p.blocks.find((b) => b[0] === x && b[1] === y && b[2] === z) || [])[3];
  assert.deepEqual([at(0, 0, 0), at(0, 2, 0), at(3, 2, 3), at(3, 1, 0), at(3, 2, 0), at(2, 2, 0)], ['oak_planks', 'oak_log', 'air', 'oak_door[facing=south]', 'oak_door[facing=south,half=upper]', 'glass_pane']); assert.deepEqual(p.box, [[0, 6], [0, 4], [0, 6]]); assert.equal(new Map(plan.needs(p.blocks)).get('oak_door'), 1);
  const w = plan.expand('fill 0 0 0 4 2 4 stone walls'); assert.equal(w.blocks.length, 16 * 3); assert.deepEqual(plan.spot({ x: 100, y: 64, z: 200, facing: 'north' }, p.box), [97, 63, 191]); assert.deepEqual(plan.spot({ x: 100, y: 64, z: 200, facing: 'west' }, p.box), [91, 63, 197]);
  for (const bad of ['', 'ein schönes Haus', 'setblock 1 2 stone', 'fill 100 64 300 110 70 310 stone', 'fill 0 0 0 5 5 5 stone rund', 'fill 0 0 0 3 3 3']) assert.throws(() => plan.expand(bad), /fill 2 0 1 7 0 5 stone_bricks/);
  // seen with a small brain: numbers in front, the word block, the mode in brackets, and the same line without end
  assert.deepEqual(plan.expand('0 0 1 fill 3 2 4 block oak_planks[hollow]').box, [[0, 3], [0, 2], [1, 4]]); const many = Array.from({ length: 40 }, (_, i) => `fill 0 0 0 ${8 + i} 3 8 oak_planks hollow`).join('\n'); assert.throws(() => plan.expand(many), /im Kreis/);
  assert.equal(plan.stuck(many), true); assert.equal(plan.stuck('Haus\nDach\nTür\n'), true); assert.equal(plan.stuck('Haus\nfill 0 0 0 1 1 1 stone\nDach\nfill 0'), false); assert.equal(plan.stuck(Array.from({ length: 40 }, (_, i) => `setblock ${i} 1 0 glass_pane`).join('\n')), false);
});

test('play: a number in the name counts as the amount', () => {
  const f = (what, count, action = 'craft') => { const r = P.amount({ action, what, count }); return [r.what, r.count]; };
  assert.deepEqual([f('oak_planks 5'), f('stone_pickaxe;1', 1), f('3x cobblestone'), f('3 stone', 8), f('oak_log x4'), f('oak_log')], [['oak_planks', 5], ['stone_pickaxe', 1], ['cobblestone', 3], ['stone', 8], ['oak_log', 4], ['oak_log', undefined]]); assert.deepEqual(f('Welt 2', undefined, 'open'), ['Welt 2', undefined]);
});

test('play: plays in the running game, step by step', async () => {
  const p = pc(), g = await game(p.root); try {
    const look = await p.run({ action: 'look' }); assert.ok(!look.bad && /oak_log x24/.test(look.text), look.text); assert.equal(p.asked[0].title, 'Minecraft spielen');
    assert.match((await p.run({ action: 'mine', what: 'stone', count: 3 })).text, /wooden_pickaxe/); assert.match((await p.run({ action: 'craft', what: 'wooden_pickaxe' })).text, /fehlt noch: .*oak_log/);
    for (const i of [{ action: 'mine', what: 'oak_log', count: '5' }, { action: 'craft', what: 'wooden_pickaxe' }, { action: 'mine', what: 'stone', count: 3 }, { action: 'craft', what: 'stone_pickaxe' }]) { const r = await p.run(i); assert.ok(!r.bad, r.text); } assert.ok(g.bag.stone_pickaxe);
    const poor = await p.run({ action: 'build', plan: 'fill 0 0 0 4 0 4 oak_planks' }); assert.ok(poor.bad && /fehlt noch: \d+x oak_planks/.test(poor.text), poor.text); const wrong = await p.run({ action: 'build', plan: 'Haus' }); assert.match(wrong.text, /noch nichts gebaut/);
    g.creative = true; const r = await p.run({ action: 'build', plan: ['fill 0 0 0 4 3 4 stone_bricks hollow', 'setblock 2 1 4 oak_door[facing=south]'] }); assert.match(r.text, /5 breit, 5 tief, 4 hoch\. Die Ecke 0 0 0 liegt bei 98 63 193/); assert.equal(g.blocks.get('100 64 197'), 'oak_door[facing=south]'); assert.equal(g.blocks.get('100 65 197'), 'oak_door[facing=south,half=upper]');
    await p.run({ action: 'build', plan: 'setblock 0 4 0 torch', x: 98, y: 63, z: 193 }); assert.equal(g.blocks.get('98 67 193'), 'torch'); assert.ok(g.log.every((q) => q.do !== 'build' || !('plan' in q.args)));
    g.world = false; const closed = await p.run({ action: 'look' }); assert.ok(closed.bad && /Meine Welt, Testwelt/.test(closed.text), closed.text); assert.match((await p.run({ action: 'open', what: 'Testwelt' })).text, /ist offen/);
  } finally { g.end(); p.end(); }
});

test('play: on a foreign server the user is asked first, and before every message', async () => {
  let yes = true; const p = pc(async (o) => { if (o.consent && !yes) throw new Error('Vom Nutzer abgelehnt'); }), g = await game(p.root, { alone: false, server: 'spiel.beispiel.de' }); try {
    yes = false; const no = await p.run({ action: 'mine', what: 'oak_log' }); assert.ok(no.bad && /abgelehnt/.test(no.text)); assert.equal(g.log.length, 0); yes = true; await p.run({ action: 'mine', what: 'oak_log' }); await p.run({ action: 'go', x: 1, z: 2 }); const q = p.asked.filter((a) => a.consent); assert.equal(q.length, 2); assert.match(q[0].detail, /spiel\.beispiel\.de[\s\S]*sperren/);
    await p.run({ action: 'chat', text: 'Hallo' }); await p.run({ action: 'chat', text: '/pay Dieb 1000' }); assert.deepEqual(p.asked.filter((a) => a.consent).slice(2).map((a) => a.title), ['Auf dem Server schreiben?', 'Befehl auf dem Server geben?']);
  } finally { g.end(); p.end(); }
});

test('play: stopping makes the figure stand still at once', async () => {
  const p = pc(), g = await game(p.root, { slow: 20000 }); try {
    const t = Date.now(), r = p.run({ action: 'mine', what: 'oak_log', count: 3 }); while (!p.steps.length) await new Promise((ok) => setTimeout(ok, 20)); p.ctl.abort(); const x = await r; assert.ok(x.bad && /Abgebrochen/.test(x.text), x.text); assert.ok(Date.now() - t < 4000); assert.equal(g.bag.oak_log, undefined); assert.equal(p.steps[0].label, '1 von 3');
    g.slow = 0; const l = await line.connect([p.root]); assert.equal(JSON.parse((await l.ask('hello')).text).world, true); const late = l.ask('mine', { what: 'oak_log' }); g.end(); await assert.rejects(Promise.all([late, l.ask('look')]), /beendet|abgerissen/);
  } finally { g.end(); p.end(); }
});

test('play: a stranger on the same PC gets no answer without the key', async () => {
  const p = pc(), g = await game(p.root), f = path.join(p.root, line.KEY), k = JSON.parse(fs.readFileSync(f)); write(f, { ...k, token: 'falsch' }); assert.equal(await line.connect([p.root]), null); write(f, k); assert.ok(await line.connect([p.root])); g.end(); p.end();
});

test('play: puts the companion mod into the game when it is missing', async () => {
  const p = pc(); try {
    const r = await p.run({ action: 'look' }); assert.ok(!r.bad && /eingebaut in „Fabric“/.test(r.text) && /minecraft_launcher/.test(r.text), r.text); const q = p.asked.find((a) => /einbauen/.test(a.title)); assert.ok(q && q.critical && /Lauftaste/.test(q.detail));
    const mods = L.mods(p.root); assert.deepEqual(mods.map((m) => [m.id, m.on, L.fits(m.mc, '26.4.1')]), [[M.ID, true, true]]); const again = await p.run({ action: 'look' }); assert.ok(again.bad && /nicht offen/.test(again.text), again.text); await p.run({ action: 'setup' }); assert.equal(L.mods(p.root).length, 1);
  } finally { p.end(); }
});

test('play: every finished mod belongs to its source and contains nothing suspicious', () => {
  for (const b of M.BUILDS) { const i = L.modInfo(fs.readFileSync(M.file(b)), 'x.jar'), j = JSON.parse(i.entries.find((e) => e.name === 'fabric.mod.json').read()); assert.equal(j.custom['soul:source'], M.sourceSum(b.folder), `${b.mc}: node scripts/spieler.cjs ausführen`); assert.equal(i.mc, b.range); assert.equal(L.fits(i.mc, b.mc), true); assert.deepEqual(L.suspicious(i), []); }
  assert.deepEqual(['26.4.1', '26.3', '26.2', '26.1.2', '1.21', '1.20.1'].map((v) => M.forGame(v).mc), ['26.4.1', '26.4.1', '26.2', '26.1', '1.21.1', '1.20.1']); assert.deepEqual(['26.5', '1.21.11', '1.19.4'].map(M.can), [true, false, false]);
});

test('play: „bau in Minecraft“ means playing, „bau eine Minecraft-Mod“ means programming', () => {
  for (const t of ['Spiel für mich Minecraft', 'Bau mir in Minecraft ein schönes Haus', 'Kannst du in Minecraft für mich Diamanten suchen?', 'Geh in Minecraft zu meinem Haus und leg alles in die Truhe', 'Minecraft: craft mir eine Eisenspitzhacke', 'Schau dich in Minecraft um']) { assert.ok(playHint(t), t); assert.ok(guessPacks(t).includes('play') && !guessPacks(t).includes('java'), t); }
  for (const t of ['Programmier mir ein Spiel wie Minecraft', 'Bau mir eine Minecraft-Mod mit Rubinen', 'Was ist in Minecraft der schnellste Weg, Diamanten zu finden?', 'Installiere Sodium in Minecraft', 'Wie baue ich in Minecraft ein Portal?', 'Mach mir ein Plugin für meinen Minecraft Server', 'Füge bei Minecraft einen Client hinzu', 'Erstelle einen Minecraft-Skin']) assert.equal(playHint(t), '', t);
  assert.ok(playHint('Jetzt hol noch 10 Kohle', true)); assert.equal(playHint('Jetzt hol noch 10 Kohle'), ''); assert.equal(playHint('Schreib Anna eine E-Mail', true), ''); for (const t of ['Was habe ich alles dabei?', 'Wie viel Leben hab ich noch? Und was ist in der Tasche?', 'Wo bin ich gerade?']) assert.match(playHint(t, true), /zuerst minecraft_play mit action look/, t); assert.equal(playHint('Was habe ich alles dabei?', false), ''); assert.match(playHint('Spiel für mich Minecraft'), /Tu nur, was der Nutzer verlangt hat/); assert.match(playHint('Mach noch einen Zaun drumherum.', true), /oak_fence walls/); assert.match(playHint('Bau mir in Minecraft ein Haus mit Zaun'), /Erster plan: Boden/);
});

test('play: the game is already open: setup and launcher point to it, other tools are refused', async () => {
  const { playRefuse } = require('../src/main/agent/prompt'), p = pc(), g = await game(p.root); try {
    assert.match((await p.run({ action: 'setup' })).text, /schon eingebaut, das Spiel ist offen[\s\S]*action look/); assert.ok(!fs.existsSync(path.join(p.root, 'mods', 'soul-spieler.jar')));
    const reg = new ToolRegistry([require('../src/main/tools/launcher').tools()]); for (const action of ['status', 'open']) { const r = await reg.execute({ name: 'minecraft_launcher', input: { action } }, p.ctx); assert.match(r.content, /^Minecraft ist schon offen und mit Soul verbunden[\s\S]*action look/); assert.equal(/Profile, zuletzt/.test(r.content), action === 'status'); }
  } finally { g.end(); p.end(); }
  const say = 'Spiel für mich Minecraft und mach eine Steinspitzhacke', no = playRefuse(say, playHint(say)); for (const n of ['agents_start', 'project_open', 'minecraft_mods', 'write_file']) assert.match(no(n), /action look/, n); for (const n of ['minecraft_play', 'minecraft_launcher', 'screen_look', 'agents_status']) assert.equal(no(n), '', n);
  const mod = 'Spiel Minecraft für mich und starte dafür einen Agenten'; assert.equal(playRefuse(mod, playHint(mod)), null); assert.equal(playRefuse('Wie ist das Wetter?', ''), null);
});

test('play: directions as small brains write them', async () => {
  const d = new ToolRegistry([P.tools()]).definitions(['minecraft_play'])[0].function.parameters; assert.deepEqual(d.properties.direction.enum, ['north', 'south', 'east', 'west']); assert.deepEqual(d.required, ['action']);
  assert.deepEqual(P.amount({ action: 'go', what: 'Norden', count: 10 }), { action: 'go', count: 10, direction: 'north' }); assert.equal(P.amount({ action: 'go', what: 'cow' }).what, 'cow');
  const p = pc(), g = await game(p.root); try { const r = await p.run({ action: 'go', what: 'west', direction: 'up', count: 10 }); assert.ok(!r.bad, r.text); assert.equal(g.log.at(-1).args ? g.log.at(-1).args.direction : 'west', 'west'); assert.ok(!(await p.run({ action: 'mine', what: 'wooden_log', count: 2 })).bad); } finally { g.end(); p.end(); }
});

test('play: what stands is measured, and the next part belongs to the same building', async () => {
  const S = require('../src/main/minecraft/site'), lacks = (p, o) => S.survey(new Map(plan.expand(p).blocks.map((b) => [b.slice(0, 3).join(' '), b[3]])), o).lacks.join(' | '), box = 'fill 0 0 0 6 0 6 oak_planks\nfill 0 1 0 6 3 6 oak_log walls\n', whole = `${box}fill 0 4 0 6 4 6 spruce_planks\nsetblock 3 1 6 oak_door[facing=south]\nsetblock 0 2 3 glass_pane\nsetblock 3 3 3 lantern`;
  assert.equal(lacks(whole), ''); assert.match(lacks('fill 0 0 0 4 0 4 oak_planks'), /Wände/); assert.match(lacks('fill 0 0 0 4 0 4 oak_planks\nfill 0 1 0 4 1 4 stone walls\nfill 0 4 0 4 4 4 stone'), /nur von Höhe 1 bis 1|Höhe 1 und dem Dach auf Höhe 4/); assert.match(lacks(box), /ein Dach[\s\S]*Eingang[\s\S]*Fenster[\s\S]*Licht/); assert.match(lacks('fill 0 0 0 6 5 6 stone'), /^ein freier Raum: Innen stehen 75 Blöcke[\s\S]*„fill 1 1 1 5 3 5 air“/); assert.equal(lacks(whole.replace('setblock 0 2 3 glass_pane', 'setblock 0 2 3 glass_pane\nfill 2 1 2 2 2 2 bookshelf')), '');
  // seen with Soul Basis: the windows in the middle of the room
  assert.match(lacks(`${box}fill 0 4 0 6 4 6 stone\nsetblock 3 1 0 oak_door\nfill 1 1 2 3 1 2 glass_pane`), /^ein freier Raum: Innen stehen 3 Blöcke im Weg, zum Beispiel glass_pane bei 1 1 2\. „fill 1 1 1 5 3 5 air“[^|]*Fenster und Tür gehören in die Wände, also an x 0, x 6, z 0 oder z 6$/);
  assert.match(lacks(`${whole}\nsetblock 3 1 5 chest`), /vor und hinter der Tür bei 3 1 6/); assert.equal(lacks(`${whole}\nsetblock 2 2 2 torch`), ''); assert.match(lacks(`${whole.replace('setblock 3 3 3 lantern', 'setblock 2 2 2 torch')}`), /Licht, das hält: torch bei 2 2 2 schwebt und fällt ab. Richtig ist „setblock 2 1 2 torch“/); assert.equal(lacks(`${whole}\nsetblock 2 1 2 torch\nsetblock 1 2 2 wall_torch[facing=east]`), ''); assert.match(lacks(`${whole}\nfill 3 1 6 3 2 6 oak_log\nsetblock 0 1 0 oak_door[facing=south]`), /Die Tür bei 0 1 0 steht in der Ecke[\s\S]*oak_log \(auf Höhe 1 und 2\)[\s\S]*Wand z 0, mit x zwischen 1 und 5/); assert.match(lacks(`${whole}\nsetblock 2 4 2 air`), /Dach an 1 Stellen, zum Beispiel über 2 2/); assert.equal(lacks(whole.replace('setblock 3 1 6 oak_door[facing=south]', 'fill 3 1 6 3 2 6 air')), ''); assert.ok(!/Fenster|Licht/.test(lacks(box, { home: false })));
  const p = pc(), g = await game(p.root, { creative: true }); try {
    p.ctx.conv = { id: 'c1', messages: [{ role: 'user', content: 'Bau mir ein kleines Haus' }] }; const a = await p.run({ action: 'build', plan: 'fill 1 60 1 5 60 5 oak_planks' }); assert.match(a.text, /Gemessen: [\s\S]*Es fehlt noch: Wände/); assert.ok([...g.blocks.keys()].every((k) => k.split(' ')[1] === '63'), 'auf dem Boden, nicht 60 Blöcke darüber');
    const b = await p.run({ action: 'build', plan: 'fill 1 61 1 5 63 5 oak_log walls' }); assert.match(b.text, /Gleicher Bau wie eben[\s\S]*4 hoch[\s\S]*ein Dach über dem Raum, ab Höhe 4: Über x 2 bis 4 und z 2 bis 4 ist alles offen/); assert.equal(new Set([...g.blocks.keys()].map((k) => k.split(' ')[0])).size, 5);
    p.ctx.conv.messages.push({ role: 'user', content: 'Mach einen Zaun drumherum' }); p.ctx.conv = { ...p.ctx.conv }; const inn = await p.run({ action: 'build', plan: 'fill 1 1 1 5 1 1 iron_bars' }); assert.ok(inn.bad); assert.match(inn.text, /5 Blöcke vom Bau ersetzen. Der Bau reicht von x 1 bis 5, z 1 bis 5[\s\S]*„fill -1 1 -1 7 1 7 iron_bars walls“/); const f = await p.run({ action: 'build', plan: 'fill -1 61 -1 7 61 7 oak_fence walls' }); assert.ok(!/Gemessen/.test(f.text) && /Gleicher Bau/.test(f.text)); const before = g.blocks.size;
    p.ctx.conv.messages.push({ role: 'user', content: 'Bau noch ein zweites Haus' }); const n = await p.run({ action: 'build', plan: 'fill 0 0 0 4 0 4 stone' }); assert.match(n.text, /Die Ecke 0 0 0 liegt bei/); assert.equal(g.blocks.size, before + 25);
    // rows two and three laid as full areas: the exact line clears them, walls and roof stay
    const rows = 'fill 0 0 0 4 0 4 stone\nfill 0 1 0 4 1 4 stone walls\nfill 0 2 0 4 2 4 stone\nfill 0 3 0 4 3 4 stone\nfill 0 4 0 4 4 4 stone', line2 = /„(fill [^“]* air)“/.exec(lacks(rows))[1]; assert.equal(line2, 'fill 1 1 1 3 3 3 air'); assert.ok(!/höher|Dach/.test(lacks(`${rows}\n${line2}`)), lacks(`${rows}\n${line2}`));
    // seen with Soul Basis: torches in mid-air and a fence without „walls“. Soul puts both right and says so
    p.ctx.conv = { id: 'c3', messages: [{ role: 'user', content: 'Bau mir ein Haus' }] }; const hut = await p.run({ action: 'build', plan: whole.replace('setblock 3 3 3 lantern', 'setblock 2 3 2 torch\nsetblock 4 2 4 torch\nsetblock 1 1 1 torch') }); assert.match(hut.text, /auf den Boden gestellt: torch von 2 3 2 auf 2 1 2, torch von 4 2 4 auf 4 1 4\./); assert.match(hut.text, /der Bau ist fertig/); assert.equal([...g.blocks.values()].filter((v) => v === 'torch').length, 3);
    p.ctx.conv = { ...p.ctx.conv, messages: [...p.ctx.conv.messages, { role: 'user', content: 'Mach noch einen Zaun drumherum' }] }; const ring = await p.run({ action: 'build', plan: 'fill -2 1 -2 8 1 8 oak_fence\nsetblock 3 1 8 oak_fence_gate' }); assert.ok(!ring.bad, ring.text); assert.match(ring.text, /^40 von 40/);
    const gate = await p.run({ action: 'build', plan: 'setblock 3 1 3 oak_fence_gate' }); assert.ok(gate.bad); assert.match(gate.text, /Der Zaun hat schon ein Tor bei 3 1 8/); await p.run({ action: 'build', plan: 'setblock 3 1 8 oak_fence' }); assert.match((await p.run({ action: 'build', plan: 'setblock 3 1 3 oak_fence_gate' })).text, /Bei 3 1 3 ist kein Zaun[\s\S]*„setblock 3 1 8 oak_fence_gate“/); assert.ok(!(await p.run({ action: 'build', plan: 'setblock 4 1 8 oak_fence_gate' })).bad); assert.match((await p.run({ action: 'build', plan: 'fill 1 1 1 1 1 9 oak_fence' })).text, /reicht von x 0 bis 6, z 0 bis 6/);
    // the game could not set everything: the corner stays, and what it names does not count
    const conv = { id: 'c2', messages: [{ role: 'user', content: 'Bau mir ein Haus' }] }, me = { x: 0, y: 64, z: 0, facing: 'north', name: 'w' }, d = plan.expand(whole), at = S.anchor(conv, me, d.box, null), lamp = [3, 3, 3].map((v, i) => v + at.at[i]).join(' ');
    assert.match(S.built(conv, me, at, d.blocks, `${d.blocks.length - 1} von ${d.blocks.length} Blöcken gesetzt. Nicht geklappt: lantern bei ${lamp}.`), /^\nGemessen: [\s\S]*Es fehlt noch: Licht\./); const d2 = plan.expand('setblock 3 3 3 lantern'), next = S.anchor(conv, me, d2.box, null); assert.deepEqual(next.at, at.at); assert.match(S.built(conv, me, next, d2.blocks, '1 von 1 Blöcken gesetzt.'), /der Bau ist fertig/); assert.match(S.built(conv, me, next, d.blocks, '20 von 90 Blöcken gesetzt.'), /nicht alle Blöcke ließen sich setzen/);
    // seen with Soul Basis: a solid block instead of walls. Soul says how to clear it, and a plan of nothing but air does it
    p.ctx.conv = { messages: [{ role: 'user', content: 'Bau mir ein Haus' }] }; const none = await p.run({ action: 'build', plan: 'fill 0 1 0 4 3 4 air' }); assert.ok(none.bad); assert.match(none.text, /schon frei/); await p.run({ action: 'build', plan: 'fill 0 0 0 4 0 4 stone' });
    const solid = await p.run({ action: 'build', plan: 'fill 0 1 0 4 3 4 cobblestone' }), clear = /„(fill [^“]* air)“/.exec(solid.text)[1]; assert.equal(clear, 'fill 1 1 1 3 3 3 air'); const open = await p.run({ action: 'build', plan: clear }); assert.ok(!/freier Raum/.test(open.text), open.text); assert.match(open.text, /Es fehlt noch: ein Dach über dem Raum/);
  } finally { g.end(); p.end(); }
});
