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
  const t = T.minecraftFor('füge ein Erz hinzu', { folder: dir }); assert.match(t, /DeferredRegister/); assert.match(t, /Dein Projekt ist für 27\.1, geprüft ist alles hier für/); fs.rmSync(dir, { recursive: true, force: true });
});
test('teach: reaches main chat, agents and the code workspace', () => {
  const ctx = { store: { get: () => ({ workspaceDir: '/w', access: 'standard' }) }, projects: { active: () => null }, memory: { relevantFor: () => [] } };
  assert.match(contextBlock(ctx, 'hallo', { minecraft: 'MINECRAFT-WISSEN x' }), /MINECRAFT-WISSEN x\n<\/kontext>/); assert.match(codeContext({ folder: '/w', mode: 'edit', minecraft: 'MINECRAFT-WISSEN x' }), /MINECRAFT-WISSEN x\n<\/kontext>/);
  for (const t of ['minecraft_guide', 'minecraft_lookup']) assert.ok(PACKS.java.tools.includes(t)); for (const f of ['agent/agent.js', 'agent/manager.js', 'code/space.js']) assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'main', f), 'utf8'), /minecraft: .*minecraftFor\(/, f);
});
