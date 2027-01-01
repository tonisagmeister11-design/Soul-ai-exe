'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { globToRegex } = require('../src/main/tools/code');
const { unifiedDiff, diffText } = require('../src/main/diff');
const { buildRegistry } = require('../src/main/tools');
const { Permissions } = require('../src/main/permissions');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soulcode-'));
  fs.mkdirSync(path.join(dir, 'src', 'util'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'main.js'), "import { add } from './util/math.js';\nconsole.log(add(1, 2));\n// TODO: mehr\n");
  fs.writeFileSync(path.join(dir, 'src', 'util', 'math.js'), 'export function add(a, b) {\n  return a + b;\n}\nexport const PI = 3.14;\n');
  fs.writeFileSync(path.join(dir, 'node_modules', 'x', 'add.js'), 'function add() {}');
  fs.writeFileSync(path.join(dir, 'README.md'), '# Demo\nadd numbers\n');
  const settings = { permissions: { files: 'auto', terminal: 'auto' }, workspaceDir: dir, allowedDirs: [] };
  const perms = new Permissions({ store: { get: () => settings }, logDir: dir, confirmFn: async () => true });
  const changes = [];
  const conv = {};
  const ctx = { perms, conv, signal: new AbortController().signal, progress() {}, store: { get: () => settings }, projects: { active: () => ({ path: dir }) }, recordChange: (c) => changes.push(c) };
  return { dir, ctx, changes, reg: buildRegistry() };
}
const run = (reg, ctx, name, input) => reg.execute({ name, input }, ctx);

test('glob to regex', () => {
  assert.ok(globToRegex('*.js').test('src/main.js'));
  assert.ok(globToRegex('src/**/*.js').test('src/util/math.js'));
  assert.ok(globToRegex('src/**/*.js').test('src/main.js'));
  assert.ok(globToRegex('**/*.{js,ts}').test('a/b.ts'));
  assert.ok(!globToRegex('src/*.js').test('src/util/math.js'));
});

test('glob_files skips node_modules', async () => {
  const { reg, ctx } = setup();
  const r = await run(reg, ctx, 'glob_files', { pattern: '**/*.js' });
  assert.equal(r.isError, false, r.content);
  assert.match(r.content, /src\/main\.js/); assert.match(r.content, /src\/util\/math\.js/);
  assert.doesNotMatch(r.content, /node_modules/);
});

test('grep_search modes', async () => {
  const { reg, ctx } = setup();
  const files = await run(reg, ctx, 'grep_search', { pattern: 'function add' });
  assert.match(files.content, /1 Treffer in 1 Dateien/);
  const content = await run(reg, ctx, 'grep_search', { pattern: 'add\\(', output_mode: 'content', glob: '*.js', context: 1 });
  assert.match(content.content, /src\/main\.js:2: console\.log/);
  assert.match(content.content, /src\/util\/math\.js:1: export function add/);
  const ci = await run(reg, ctx, 'grep_search', { pattern: 'todo', case_insensitive: true, output_mode: 'count' });
  assert.match(ci.content, /src\/main\.js: 1/);
  const bad = await run(reg, ctx, 'grep_search', { pattern: '(' });
  assert.equal(bad.isError, true);
});

test('multi_edit is atomic and records changes', async () => {
  const { reg, ctx, dir, changes } = setup();
  const f = path.join(dir, 'src', 'util', 'math.js');
  const before = fs.readFileSync(f, 'utf8');
  const fail = await run(reg, ctx, 'multi_edit', { path: 'src/util/math.js', edits: [{ old_text: 'a + b', new_text: 'a + b + 0' }, { old_text: 'nicht vorhanden', new_text: 'x' }] });
  assert.equal(fail.isError, true);
  assert.equal(fs.readFileSync(f, 'utf8'), before, 'nothing changed on failure');
  const ok = await run(reg, ctx, 'multi_edit', { path: 'src/util/math.js', edits: [{ old_text: 'add', new_text: 'sum', replace_all: true }, { old_text: '3.14', new_text: 'Math.PI' }] });
  assert.equal(ok.isError, false, ok.content);
  assert.match(fs.readFileSync(f, 'utf8'), /function sum\(a, b\)[\s\S]*PI = Math\.PI/);
  assert.equal(changes.length, 1); assert.equal(changes[0].existed, true); assert.ok(fs.existsSync(changes[0].backup));
  assert.equal(fs.readFileSync(changes[0].backup, 'utf8'), before);
  assert.match(ok.display.diff, /^-export const PI = 3\.14;$/m);
  assert.match(ok.display.diff, /^\+export const PI = Math\.PI;$/m);
});

test('edit_file replace_all and uniqueness', async () => {
  const { reg, ctx } = setup();
  fs.writeFileSync(path.join(ctx.projects.active().path, 'a.txt'), 'x x x');
  assert.equal((await run(reg, ctx, 'edit_file', { path: 'a.txt', old_text: 'x', new_text: 'y' })).isError, true);
  const r = await run(reg, ctx, 'edit_file', { path: 'a.txt', old_text: 'x', new_text: 'y', replace_all: true });
  assert.equal(r.isError, false);
  assert.equal(fs.readFileSync(path.join(ctx.projects.active().path, 'a.txt'), 'utf8'), 'y y y');
});

test('write_file records new files and diffs existing', async () => {
  const { reg, ctx, changes } = setup();
  await run(reg, ctx, 'write_file', { path: 'neu/datei.txt', content: 'hallo' });
  assert.equal(changes[0].existed, false);
  const r = await run(reg, ctx, 'write_file', { path: 'README.md', content: '# Demo\nadd numbers fast\n' });
  assert.match(r.display.diff, /\+add numbers fast/);
});

test('plan mode blocks changes until approved', async () => {
  const { reg, ctx } = setup();
  ctx.conv.planMode = true; ctx.conv.planApproved = false;
  const w = await run(reg, ctx, 'write_file', { path: 'x.txt', content: '1' });
  assert.equal(w.isError, true); assert.match(w.content, /Planmodus/);
  const g = await run(reg, ctx, 'grep_search', { pattern: 'add' });
  assert.equal(g.isError, false, 'reading allowed in plan mode');
  ctx.conv.planApproved = true;
  assert.equal((await run(reg, ctx, 'write_file', { path: 'x.txt', content: '1' })).isError, false);
});

test('todo_write stores list', async () => {
  const { reg, ctx } = setup();
  const r = await run(reg, ctx, 'todo_write', { todos: [{ content: 'A', status: 'completed' }, { content: 'B', status: 'in_progress', active_form: 'Mache B' }] });
  assert.match(r.content, /1\/2/); assert.equal(ctx.conv.todos.length, 2);
});

test('unified diff', () => {
  const d = unifiedDiff('a\nb\nc\nd\ne\nf\ng\nh\ni\nj', 'a\nb\nc\nd\nE\nf\ng\nh\ni\nj\nk');
  assert.equal(d.added, 2); assert.equal(d.removed, 1);
  const t = diffText(d, 'x');
  assert.match(t, /-e\n\+E/); assert.match(t, /\+k/); assert.match(t, /@@ -2 \+2 @@/);
  assert.equal(unifiedDiff('same', 'same').hunks.length, 0);
});

test('java: finds the class to start, also with umlauts and in the short form', () => {
  const { findJavaMain } = require('../src/main/tools/build'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-main-')), w = (n, t) => { const f = path.join(dir, n + '.java'); fs.writeFileSync(f, t); return f; };
  const a = w('Höhe', 'package de.max.größen;\npublic class Höhe { public static void main(String[] a) {} }'), b = w('Kurz', 'void main() { IO.println("x"); }'), c = w('Teil', 'class Teil { int main(int x) { return x; } }'); assert.equal(findJavaMain([c, b, a]), 'de.max.größen.Höhe'); assert.equal(findJavaMain([c, b]), 'Kurz'); assert.equal(findJavaMain([c]), null); fs.rmSync(dir, { recursive: true, force: true });
});
test('tools: a list sent as text arrives as a list of texts', async () => {
  const { ToolRegistry } = require('../src/main/tools'), { z } = require('zod/v4'); let got; const reg = new ToolRegistry([[{ name: 't', description: '', schema: z.object({ args: z.array(z.string()).optional() }), run: async (i) => { got = i.args; return { text: 'ok' }; } }]]);
  for (const [sent, want] of [['[2]', ['2']], ['a, b', ['a', 'b']], [[1, 'x'], ['1', 'x']]]) { await reg.execute({ name: 't', input: { args: sent } }, { perms: { assertRunning() {}, log() {} }, progress() {}, signal: new AbortController().signal }); assert.deepEqual(got, want); }
});
test('process_control: waits for a text and types into a running program', async () => {
  const reg = buildRegistry(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-proc-')), asked = [], ctx = { emit() {}, conv: {}, progress() {}, signal: new AbortController().signal, projects: { active: () => ({ path: dir }) }, store: { get: () => ({ workspaceDir: dir }) }, perms: { assertRunning() {}, log() {}, require: async () => {}, checkPath: async (p) => path.resolve(dir, p), requireCommand: async (c) => { asked.push(c); } } };
  fs.writeFileSync(path.join(dir, 'a.js'), "setTimeout(() => console.log('BEREIT 1'), 400); process.stdin.on('data', (d) => { console.log('ECHO ' + d); if (/ende/.test(d)) process.exit(3); });"); const run = async (name, input) => (await reg.execute({ name, input }, ctx)).content;
  await run('start_process', { name: 'echo', command: 'node a.js', wait_sec: 0 }); assert.match(await run('process_control', { action: 'wait', name: 'echo', until: 'bereit \\d', timeout_sec: 20 }), /ist da \(läuft\)[\s\S]*BEREIT 1/); assert.match(await run('process_control', { action: 'send', name: 'echo', text: 'hallo' }), /ECHO hallo/); assert.ok(asked.includes('hallo'));
  await run('process_control', { action: 'send', name: 'echo', text: 'ende' }); assert.match(await run('process_control', { action: 'wait', name: 'echo', timeout_sec: 20 }), /beendet, Code 3/); await run('process_control', { action: 'stop', name: 'echo' }); fs.rmSync(dir, { recursive: true, force: true });
});
test('git: clone only from real addresses, nothing that starts other programs', async () => {
  const reg = buildRegistry(), ctx = { conv: {}, progress() {}, signal: new AbortController().signal, projects: { active: () => ({ path: os.tmpdir() }) }, store: { get: () => ({ workspaceDir: os.tmpdir() }) }, perms: { assertRunning() {}, log() {}, require: async () => { throw new Error('gefragt'); } } }, run = async (input) => (await reg.execute({ name: 'git', input }, ctx)).content;
  assert.match(await run({ action: 'clone', args: ['ext::sh -c x'] }), /nicht erlaubt/); assert.match(await run({ action: 'clone', args: ['/etc'] }), /https/); assert.match(await run({ action: 'fetch', args: ['--upload-pack=x'] }), /nicht erlaubt/); assert.match(await run({ action: 'clone', args: ['https://github.com/a/b', 'b'] }), /gefragt/);
});
test('read_file: a notebook is shown as cells', async () => {
  const reg = buildRegistry(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-nb-')), ctx = { conv: {}, progress() {}, signal: new AbortController().signal, projects: { active: () => ({ path: dir }) }, store: { get: () => ({ workspaceDir: dir }) }, perms: { assertRunning() {}, log() {}, require: async () => {}, checkPath: async (p) => path.resolve(dir, p) } };
  fs.writeFileSync(path.join(dir, 'n.ipynb'), JSON.stringify({ cells: [{ cell_type: 'code', source: ['x = 1\n', 'x'], outputs: [{ data: { 'text/plain': ['1'] } }] }] })); const r = (await reg.execute({ name: 'read_file', input: { path: 'n.ipynb' } }, ctx)).content; assert.match(r, /Zelle 1 \(Code\)[\s\S]*x = 1[\s\S]*→ 1/); fs.rmSync(dir, { recursive: true, force: true });
});
