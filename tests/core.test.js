'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const models = require('../src/main/models');
const { isCriticalCommand, Permissions } = require('../src/main/permissions');
const { sanitizeSvg, verifyFile, blueprintMarkdown } = require('../src/main/tools/creative');
const { Memory } = require('../src/main/memory');
const { inputPreview, extractSources } = require('../src/main/agent');
const { parseKeys } = require('../src/main/helpers/pc');
const { buildRegistry } = require('../src/main/tools');

test('model resolution from natural language', () => {
  const avail = ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-4-8'];
  assert.equal(models.resolve('Fable 5.2', avail).id, 'claude-fable-5-2');
  assert.equal(models.resolve('claude fable fünf punkt zwei', avail).id, 'claude-fable-5-2');
  assert.equal(models.resolve('Sonnet 5.5', avail).id, 'claude-sonnet-5-5');
  assert.equal(models.resolve('wieder auf Opus', avail).id, 'claude-opus-5-5');
  assert.equal(models.resolve('opus 4.8', avail).id, 'claude-opus-4-8');
  assert.equal(models.resolve('das leistungsstärkste Modell', avail).id, 'claude-fable-5-2');
  assert.equal(models.resolve('günstigste', avail).id, 'claude-haiku-5-5');
  assert.equal(models.resolve('claude-sonnet-5-5', avail).id, 'claude-sonnet-5-5');
  assert.equal(models.resolve('Mythos 5.2', avail).id, null, 'unavailable model must not resolve');
  assert.equal(models.resolve('gpt-5', avail).id, null);
  assert.equal(models.resolve('Opus 9.9', avail).id, null);
});

test('most capable never picks an unverified Mythos model', () => {
  const r = models.resolve('stärkste', []);
  assert.equal(r.id, 'claude-fable-5-2');
});

test('capabilities and cost', () => {
  assert.equal(models.capabilities('claude-opus-5-5').adaptiveThinking, true);
  assert.equal(models.capabilities('claude-haiku-4-5').adaptiveThinking, false);
  assert.equal(models.capabilities('claude-haiku-5-5').newWebTools, false);
  assert.equal(models.capabilities('claude-fable-5-2').fallbacks, true);
  const c = models.costUsd('claude-opus-5-5', { input_tokens: 1e6, output_tokens: 1e6 });
  assert.equal(Math.round(c), 24);
});

test('critical command detection', () => {
  for (const c of ['Remove-Item -Recurse C:\\x', 'del foo.txt', 'winget install Blender', 'pip install numpy', 'npm install -g x', 'shutdown /s', 'reg add HKLM\\x', 'Set-ExecutionPolicy Bypass', 'iex (iwr x)', 'git push origin main', 'taskkill /F /IM x.exe'])
    assert.ok(isCriticalCommand(c), c);
  for (const c of ['npm install', 'npm run build', 'python main.py', 'git status', 'dir', 'node -v', 'gradle build'])
    assert.ok(!isCriticalCommand(c), c);
});

test('path guard: protected and secret files are refused, workspace allowed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-'));
  const settings = { permissions: { files: 'auto', filesOutside: 'ask' }, workspaceDir: dir, allowedDirs: [] };
  const asked = [];
  const p = new Permissions({ store: { get: () => settings }, logDir: dir, confirmFn: async (r) => { asked.push(r); return false; } });
  assert.equal(await p.checkPath('a/b.txt', 'write'), path.join(dir, 'a', 'b.txt'));
  await assert.rejects(p.checkPath(path.join(os.homedir(), '.ssh', 'id_rsa'), 'read'));
  await assert.rejects(p.checkPath(path.join(dir, '.env'), 'read'));
  const sysFile = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'config', 'SAM') : '/etc/passwd';
  await assert.rejects(p.checkPath(sysFile, 'read'), /Geschützter Systempfad/);
  await assert.rejects(p.checkPath(path.join(os.tmpdir(), 'elsewhere.txt'), 'write'));
  assert.equal(asked.length, 1, 'outside write must ask');
  assert.equal(asked[0].critical, true);
  await assert.rejects(p.checkPath('x.txt', 'delete'));
  assert.equal(asked[1].critical, true, 'delete always asks');
  p.halt();
  await assert.rejects(p.checkPath('x.txt', 'read'), /NOT-AUS/);
});

test('permission modes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-'));
  const settings = { permissions: { terminal: 'off', apps: 'ask', input: 'auto' }, workspaceDir: dir };
  let n = 0;
  const p = new Permissions({ store: { get: () => settings }, logDir: dir, confirmFn: async () => { n++; return 'remember'; } });
  await assert.rejects(p.require('terminal', { title: 'x' }), /deaktiviert/);
  await p.require('input', { title: 'x' }); assert.equal(n, 0);
  await p.require('apps', { title: 'x', grantKey: 'k' }); await p.require('apps', { title: 'x', grantKey: 'k' });
  assert.equal(n, 1, 'session grant remembered');
  await p.require('input', { title: 'x', critical: true }); assert.equal(n, 2, 'critical always asks');
});

test('svg sanitizer removes scripts and handlers', () => {
  const s = sanitizeSvg('junk<svg viewBox="0 0 10 10"><script>alert(1)</script><rect onclick="x()" width="5"/><a href="javascript:evil()">x</a><foreignObject><div>x</div></foreignObject></svg>trailing');
  assert.ok(!/script|onclick|javascript|foreignObject/i.test(s), s);
  assert.ok(s.startsWith('<svg') && s.endsWith('</svg>'));
  assert.ok(s.includes('xmlns='));
});

test('export verification', () => {
  const glb = Buffer.alloc(28); glb.write('glTF', 0, 'ascii'); glb.writeUInt32LE(2, 4); glb.writeUInt32LE(28, 8);
  assert.equal(verifyFile('glb', glb), null);
  glb.writeUInt32LE(99, 8); assert.ok(verifyFile('glb', glb));
  const stl = Buffer.alloc(84 + 50); stl.writeUInt32LE(1, 80); assert.equal(verifyFile('stl', stl), null);
  assert.ok(verifyFile('stl', Buffer.alloc(90)));
  assert.equal(verifyFile('obj', Buffer.from('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')), null);
  assert.ok(verifyFile('obj', Buffer.from('# empty')));
});

test('memory store search and dedupe', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-'));
  const m = new Memory(dir);
  m.add({ content: 'Der Nutzer entwickelt Minecraft-Plugins mit Java 21', type: 'preference' });
  m.add({ content: 'Lieblingsfarbe ist Türkis' });
  m.add({ content: 'lieblingsfarbe ist türkis' });
  assert.equal(m.list().length, 2);
  assert.match(m.search('minecraft plugin')[0].content, /Minecraft/);
  assert.ok(m.relevantFor('hallo').some((x) => x.type === 'preference'));
  const again = new Memory(dir); assert.equal(again.list().length, 2, 'persists');
});

test('tool registry produces valid API definitions with eager streaming', () => {
  const reg = buildRegistry();
  const defs = reg.definitions();
  const names = defs.map((d) => d.name);
  for (const n of ['switch_model', 'create_3d_model', 'write_file', 'run_command', 'take_screenshot', 'create_blueprint', 'memory_save', 'show_preview'])
    assert.ok(names.includes(n), n);
  assert.equal(new Set(names).size, names.length);
  for (const d of defs) { assert.equal(d.input_schema.type, 'object'); assert.equal(d.eager_input_streaming, true); assert.ok(!('$schema' in d.input_schema)); }
  assert.deepEqual(reg.definitions(), defs, 'deterministic (prompt caching)');
});

test('tool input validation rejects malformed input', async () => {
  const reg = buildRegistry();
  const r = await reg.execute({ name: 'write_file', input: { path: 'x' } }, {});
  assert.equal(r.isError, true);
  assert.match(r.content, /INVALID_INPUT/);
});

test('streaming input preview sends deltas', () => {
  const p = { lastLen: {} };
  const a = inputPreview(p, { path: 'a.js', content: 'const a' });
  assert.equal(a.contentDelta, 'const a'); assert.equal(a.contentOffset, 0);
  const b = inputPreview(p, { path: 'a.js', content: 'const a = 1;' });
  assert.equal(b.contentDelta, ' = 1;'); assert.equal(b.contentOffset, 7);
  const c = inputPreview({ lastLen: {} }, { spec: { name: 'PC', materials: [{}], parts: [{ name: 'a' }, { name: 'b' }] } });
  assert.equal(c.spec.parts, 2);
});

test('web sources extraction', () => {
  assert.deepEqual(extractSources({ type: 'web_search_tool_result', content: [{ type: 'web_search_result', title: 'T', url: 'https://x.y', page_age: '1d' }] }), [{ title: 'T', url: 'https://x.y', age: '1d' }]);
  assert.deepEqual(extractSources({ type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' } }), [{ error: 'max_uses_exceeded' }]);
});

test('key combos', () => {
  assert.deepEqual(parseKeys('ctrl+s').vks, [0x11, 0x53]);
  assert.deepEqual(parseKeys('alt+F4').vks, [0x12, 0x73]);
  assert.equal(parseKeys('win+r').ext[0], true);
  assert.throws(() => parseKeys('ctrl+banana'));
});

test('blueprint markdown', () => {
  const md = blueprintMarkdown({ title: 'P', goal: 'G', phases: [{ id: 'a', name: 'Setup', tasks: [{ id: 'T1', title: 'Init', status: 'done' }, { id: 'T2', title: 'Next', depends_on: ['T1'] }] }] });
  assert.match(md, /\[x\] \*\*T1\*\*/); assert.match(md, /abhängig von T1/);
});
