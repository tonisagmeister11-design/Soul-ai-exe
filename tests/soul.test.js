'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const P = require('../src/main/permissions');
const catalog = require('../src/main/brain/catalog');
const { downloadAll } = require('../src/main/brain/downloader');
const { parseDevices, pickContext } = require('../src/main/brain/engine');
const { thinkingBudget, thinkingParams, sampling } = require('../src/main/brain/thinking');
const { Brains } = require('../src/main/agent/brains');
const { parsePartial } = require('../src/main/brain/partial-json');
const packs = require('../src/main/agent/toolpacks');
const H = require('../src/main/agent/history');
const { Profiles } = require('../src/main/agent/profiles');
const { runLoop, Cancelled } = require('../src/main/agent/loop');
const { Memory } = require('../src/main/memory');
const { Knowledge } = require('../src/main/knowledge');
const { Skills } = require('../src/main/skills');
const { buildRegistry } = require('../src/main/tools');
const { sanitizeSvg, verifyFile } = require('../src/main/tools/creative');
const { parseKeys } = require('../src/main/helpers/pc');
const { looseFind } = require('../src/main/tools/files');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'soul-'));
function perms(settings, confirmFn) { const dir = tmp(); return { dir, p: new P.Permissions({ store: { get: () => ({ workspaceDir: dir, allowedDirs: [], ...settings }) }, logDir: dir, confirmFn }) }; }
const listen = (handler) => new Promise((r) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => r({ s, url: 'http://127.0.0.1:' + s.address().port })); });

// ------------------------------------------------------------------ no cloud
test('the version is the same everywhere', () => {
  const root = path.join(__dirname, '..'), v = require('../package.json').version.replace(/\.0$/, ''), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  assert.ok(read('src/renderer/index.html').includes(`<b>Soul</b><i>${v}</i>`)); assert.ok(read('README.md').startsWith(`# Soul ${v}\n`)); assert.ok(read('README.md').includes(`Soul-${v}-Setup.exe`)); assert.ok(read('.github/release-notes.md').startsWith(`## Soul ${v}\n`)); assert.ok(read('.github/release-notes.md').includes(`Soul-${v}-Setup.exe`));
});
test('no cloud AI service, no API key anywhere in the program', () => {
  const bad = /anthropic|openai\.com|generativelanguage|openrouter|\/\/api\.(x|groq|mistral)\.|sk-ant|x-api-key/i, hits = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.(js|html|css|ps1)$/.test(e.name)) fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (bad.test(l)) hits.push(path.relative('.', f) + ':' + (i + 1) + ' ' + l.trim().slice(0, 100)); }); } };
  walk(path.join(__dirname, '..', 'src')); assert.deepEqual(hits, []);
  const pkg = require('../package.json'); assert.ok(!Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((n) => /anthropic|openai/.test(n)));
});

// ------------------------------------------------------------------ brain
test('every model file is pinned to a revision, size and checksum', () => {
  for (const b of catalog.BASES) { assert.match(b.rev, /^[0-9a-f]{40}$/); for (const f of b.files) { assert.match(f.sha256, /^[0-9a-f]{64}$/); assert.ok(f.size > 1e6); assert.ok(['model', 'part', 'table', 'vision'].includes(f.role)); assert.ok(catalog.fileUrl(b, f).startsWith('https://huggingface.co/')); } }
});
test('recommends a brain that fits the machine', () => {
  assert.equal(catalog.recommend({ ramGB: 4, vramGB: 0 }), 'soul-mini');
  assert.equal(catalog.recommend({ ramGB: 8, vramGB: 0 }), 'soul-basis');
  assert.equal(catalog.recommend({ ramGB: 15.8, vramGB: 6 }), 'soul-plus');
  assert.equal(catalog.recommend({ ramGB: 16, vramGB: 8 }), 'soul-pro');
  assert.equal(catalog.recommend({ ramGB: 32, vramGB: 0 }), 'soul-pro');
  assert.equal(catalog.recommend({ ramGB: 32, vramGB: 12 }), 'soul-ultra-2');
  assert.equal(catalog.recommend({ ramGB: 128, vramGB: 24 }), 'soul-max-2');
  for (const ramGB of [6, 8, 16, 24, 32, 64]) assert.ok(catalog.fits(catalog.get(catalog.recommend({ ramGB, vramGB: 0 })), { ramGB, vramGB: 0 }), ramGB + ' GB');
  assert.equal(catalog.resolve('nimm Soul Plus'), 'soul-plus'); assert.equal(catalog.resolve('das stärkste', { ramGB: 8 }), 'soul-basis'); assert.equal(catalog.resolve('irgendwas'), null);
  assert.equal(catalog.resolve('das stärkste', { ramGB: 32, vramGB: 0 }), 'soul-pro'); assert.equal(catalog.resolve('das stärkste', { ramGB: 32, vramGB: 16 }), 'soul-ultra-2');
  assert.equal(catalog.resolve('Soul Ultra'), 'soul-ultra-2'); assert.equal(catalog.resolve('nimm max'), 'soul-max-2'); assert.equal(catalog.resolve('soul-ultra'), 'soul-ultra');
});
test('earlier brains stay usable but are only offered to those who have them', () => {
  assert.ok(catalog.get('soul-max') && catalog.get('soul-ultra')); assert.ok(!catalog.offered().some((b) => b.old));
  assert.deepEqual(catalog.offered().map((b) => b.name), ['Soul Mini', 'Soul Basis', 'Soul Plus', 'Soul Pro', 'Soul Ultra', 'Soul Max', 'Soul Plus Ultra', 'Soul Heretic Mini', 'Soul Heretic Plus', 'Soul Ultra Heretic']);
  assert.ok(catalog.offered((id) => id === 'soul-max').some((b) => b.id === 'soul-max'));
});
test('Soul Heretic comes in three sizes that only the user can choose', () => {
  const all = catalog.offered().filter((b) => /Heretic/.test(b.name)); assert.equal(all.length, 3); for (const h of all) assert.ok(h.special && /18/.test(h.note) && /Erwachsene/.test(h.warn), h.name);
  for (const ramGB of [4, 8, 16, 32, 64, 128]) for (const vramGB of [0, 6, 8, 12, 16, 24, 48]) { assert.ok(!catalog.get(catalog.recommend({ ramGB, vramGB })).special); assert.ok(!catalog.get(catalog.resolve('das beste', { ramGB, vramGB })).special); }
  const pick = (q, ramGB, vramGB) => catalog.resolve(q, { ramGB, vramGB }); // without a size it is the strongest one this PC runs well
  assert.equal(pick('nimm Heretic', 8, 0), 'soul-heretic-mini'); assert.equal(pick('nimm Heretic', 16, 8), 'soul-heretic-plus'); assert.equal(pick('nimm Heretic', 32, 8), 'soul-heretic-plus'); assert.equal(pick('nimm Heretic', 32, 12), 'soul-ultra-heretic');
  assert.equal(catalog.resolve('Heretic', { ramGB: 32, vramGB: 12 }, (id) => id === 'soul-heretic-mini'), 'soul-heretic-mini'); // what is already there comes first
  assert.equal(catalog.resolve('Heretic Mini'), 'soul-heretic-mini'); assert.equal(catalog.resolve('wechsle zu Heretic Ultra'), 'soul-ultra-heretic'); assert.equal(catalog.resolve('nimm Ultra'), 'soul-ultra-2'); assert.equal(catalog.resolve('nimm mini'), 'soul-mini'); assert.equal(catalog.resolve('nimm plus'), 'soul-plus');
  const brains = (ids) => new Brains({ engine: { installedIds: () => ids }, store: { get: () => ({ brain: { base: 'auto' } }) } }).mainBase();
  assert.equal(brains(['soul-basis', 'soul-heretic-mini', 'soul-ultra-heretic']), 'soul-basis'); assert.equal(brains(['soul-ultra-heretic']), 'soul-ultra-heretic');
});
test('Soul Ultra runs with or without Heretic, and the switch only changes Ultra', () => {
  const make = (have, base = 'auto') => { let s = { brain: { base, heretic: false } }; const b = new Brains({ engine: { installedIds: () => catalog.BASES.filter((x) => have.includes(x.id)).map((x) => x.id), installed: (id) => have.includes(id) }, store: { get: () => s, update: (p) => { s = { brain: { ...s.brain, ...p.brain } }; } } }); return { b, s: () => s.brain }; };
  const two = make(['soul-plus', 'soul-ultra-2', 'soul-ultra-heretic']); assert.equal(two.b.mainBase(), 'soul-ultra-2');
  assert.deepEqual(two.b.heretic(true), { want: 'soul-ultra-heretic', missing: false, changed: true }); assert.equal(two.b.mainBase(), 'soul-ultra-heretic'); assert.equal(two.s().heretic, true);
  assert.equal(two.b.heretic(false).changed, true); assert.equal(two.b.mainBase(), 'soul-ultra-2');
  const first = make(['soul-plus', 'soul-ultra-2']); assert.deepEqual(first.b.heretic(true), { want: 'soul-ultra-heretic', missing: true, changed: false }); assert.equal(first.b.mainBase(), 'soul-ultra-2'); // stays until the other version is loaded
  const only = make(['soul-plus', 'soul-ultra-heretic'], 'soul-ultra-heretic'); assert.equal(only.b.heretic(false).missing, true); assert.equal(only.b.mainBase(), 'soul-plus'); // off really means off
  const other = make(['soul-plus', 'soul-ultra-2', 'soul-ultra-heretic'], 'soul-plus'); assert.equal(other.b.heretic(true).changed, false); assert.equal(other.b.mainBase(), 'soul-plus');
  const u = catalog.get('soul-ultra-2'), h = catalog.get('soul-ultra-heretic'); assert.equal(catalog.twin(u.id), h); assert.equal(catalog.twin(h.id), u); assert.equal(catalog.twin('soul-max-2'), null);
  for (const k of ['needRam', 'needVram', 'gpuGB', 'kvKB']) assert.equal(h[k], u[k]); assert.equal(h.files[1].sha256, u.files[1].sha256); assert.match(catalog.fileUrl(h, h.files[1]), /ISTA-DASLab/); assert.match(catalog.fileUrl(h, h.files[0]), /OS-Software.*Heretic/);
});
test('Soul Plus Ultra is only for machines with about 640 GB of memory', () => {
  const p = catalog.get('soul-plus-ultra'); assert.equal(p.score, 43); assert.equal(p.files.length, 15); assert.equal(catalog.twin(p.id), null); assert.ok(catalog.BASES.every((b) => !b.special || !b.score));
  for (const ramGB of [16, 64, 128, 256, 512]) { assert.ok(!catalog.fits(p, { ramGB, vramGB: 48 })); assert.notEqual(catalog.recommend({ ramGB, vramGB: 48 }), p.id); } assert.equal(catalog.recommend({ ramGB: 768, vramGB: 48 }), p.id);
  for (const q of ['Plus Ultra', 'nimm Ultra Plus', 'ultraplus']) assert.equal(catalog.resolve(q), p.id, q); assert.equal(catalog.resolve('Soul Plus'), 'soul-plus');
  const k = thinkingParams({ base: p.id, fast: true }, 'max', 60).chat_template_kwargs; assert.equal(k.thinking, true); assert.equal(k.thinking_effort, 'max'); assert.equal(thinkingParams({ base: p.id, fast: true }, 'off', 0).chat_template_kwargs.thinking, false);
});
test('every brain gets only thinking levels its template knows, and the level stays the same while the budget varies', () => {
  const known = { 'soul-pro': ['low', 'high', 'xhigh'], 'soul-ultra': ['low', 'high', 'xhigh'], 'soul-max': ['low', 'high', 'xhigh'], 'soul-ultra-2': ['low', 'medium', 'high', 'xhigh'], 'soul-max-2': ['low', 'high', 'max'], 'soul-plus-ultra': ['low', 'high', 'max'], 'soul-ultra-heretic': ['low', 'medium', 'high', 'xhigh'] };
  for (const b of catalog.BASES) for (const fast of [false, true]) for (const set of ['auto', 'off', 'short', 'normal', 'deep', 'max']) {
    const ep = { base: b.id, fast }, budget = thinkingBudget(set, 20, fast), p = thinkingParams(ep, set, budget);
    if (!known[b.id]) assert.equal(p.reasoning_effort, undefined); else if (set !== 'off' || b.alwaysThinks) assert.ok(known[b.id].includes(p.reasoning_effort), `${b.id} ${set} ${p.reasoning_effort}`);
    assert.equal(p.chat_template_kwargs.enable_thinking, set !== 'off'); if (set === 'off') assert.ok(!p.reasoning_budget_tokens); else assert.equal(p.reasoning_budget_tokens, budget);
  }
  const u = { base: 'soul-ultra-2', fast: true }, level = (speed) => thinkingParams(u, 'auto', thinkingBudget('auto', speed, true)).reasoning_effort;
  assert.equal(level(0), level(8)); assert.equal(level(8), level(60)); assert.notEqual(thinkingBudget('auto', 8, true), thinkingBudget('auto', 60, true));
  assert.equal(thinkingParams(u, 'off', 0).reasoning_budget_tokens, 0); // this one cannot switch thinking off, so it gets no tokens for it
  assert.equal(sampling(u, 0.6).top_k, 64); assert.equal(sampling(u, 0.3).temperature, 0.3); assert.equal(sampling({ base: 'soul-basis' }, 0.6).temperature, 0.6); assert.equal(sampling({ base: 'soul-mini' }, 0.6, true).temperature, 0.2); assert.equal(sampling({ base: 'soul-mini' }, 0.9, true).temperature, 0.9); assert.deepEqual(sampling(u, 0.6, true), sampling(u, 0.6));
});
test('a long context never pushes a brain out of the graphics memory', () => {
  const u = catalog.get('soul-ultra-2'), h = catalog.get('soul-ultra-heretic');
  for (const [b, vramGB] of [[u, 12], [u, 16], [h, 16], [h, 24]]) { const ctx = pickContext(b, { ramGB: 64, vramGB }); assert.ok(ctx >= 32768); assert.ok(b.gpuGB + ctx * b.kvKB / 1e6 < vramGB, `${b.name} ${vramGB} GB: ${ctx}`); }
  assert.ok(pickContext(u, { ramGB: 64, vramGB: 24 }) > pickContext(u, { ramGB: 64, vramGB: 12 }));
});
test('graphics cards: integrated ones do not count as extra memory', () => {
  const d = parseDevices('Available devices:\n  Vulkan0: NVIDIA GeForce RTX 4070 (12282 MiB, 11900 MiB free)\n  Vulkan1: Intel(R) UHD Graphics 770 (16000 MiB, 15000 MiB free)\n');
  assert.deepEqual(d.map((x) => x.integrated), [false, true]); assert.equal(d[0].totalGB, 12);
  assert.equal(pickContext(catalog.get('soul-max'), { ramGB: 128, vramGB: 24 }), 262144); assert.equal(pickContext(catalog.get('soul-mini'), { ramGB: 6 }), 32768); assert.equal(pickContext(catalog.get('soul-max'), {}, 5e6), 1000000);
});
test('downloader: resumes after an interruption and rejects wrong files', async () => {
  const data = crypto.randomBytes(3e6), sha256 = crypto.createHash('sha256').update(data).digest('hex'); let n = 0; const ranges = [];
  const { s, url } = await listen((q, r) => { n++; const from = q.headers.range ? +/bytes=(\d+)/.exec(q.headers.range)[1] : 0; ranges.push(from); r.writeHead(from ? 206 : 200, { 'content-length': data.length - from }); if (n === 1) { r.write(data.subarray(0, 1e6)); setTimeout(() => r.destroy(), 80); } else r.end(data.subarray(from)); });
  const dir = tmp(), dest = path.join(dir, 'm', 'a.gguf'), phases = new Set();
  await downloadAll([{ url, dest, size: data.length, sha256 }], { onProgress: (p) => phases.add(p.phase) });
  assert.ok(fs.readFileSync(dest).equals(data)); assert.ok(ranges[1] > 0, 'second request continues'); assert.ok(phases.has('verify') && phases.has('done'));
  await assert.rejects(downloadAll([{ url, dest: path.join(dir, 'b.gguf'), size: data.length, sha256: '0'.repeat(64) }]), /Prüfsumme/); assert.ok(!fs.existsSync(path.join(dir, 'b.gguf')) && !fs.existsSync(path.join(dir, 'b.gguf.part')));
  s.close();
});
test('partial tool arguments can be previewed', () => {
  assert.equal(parsePartial('{"path":"a.js","content":"const a').content, 'const a'); assert.equal(parsePartial('{"path":"a.js","con').path, 'a.js'); assert.equal(parsePartial('{"a":"x\\').a, 'x');
});

// ------------------------------------------------------------------ permissions
test('commands: secrets refused, destructive ones recognised, normal work free', () => {
  for (const c of ['Remove-Item -Recurse C:\\x', 'winget install Blender', 'pip install numpy', 'npm install -g x', 'shutdown /s', 'reg add HKLM\\x', 'git push origin main']) assert.ok(P.isCriticalCommand(c), c);
  for (const c of ['npm install', 'npm run build', 'python main.py', 'git status', 'dir', 'gradle build']) assert.ok(!P.isCriticalCommand(c), c);
  for (const c of ['format c:', 'shutdown /r', 'Remove-Item C:\\Windows -Recurse', 'del /s /q C:\\', 'git push']) assert.ok(P.isCatastrophicCommand(c), c);
  assert.ok(!P.isCatastrophicCommand('del build\\app.obj')); assert.ok(P.isSecretCommand('cmdkey /list')); assert.ok(!P.isSecretCommand('dir'));
});
test('access levels: full access works without asking, but not for irreversible things or passwords', async () => {
  const asked = [], { p, dir } = perms({ access: 'full', permissions: { ...P.ACCESS.full } }, async (r) => { asked.push(r); return false; });
  await p.checkPath(path.join(os.tmpdir(), 'other.txt'), 'write'); await p.checkPath('x.txt', 'delete'); await p.requireCommand('winget install Git.Git'); assert.equal(asked.length, 0);
  await assert.rejects(p.requireCommand('format c:')); assert.equal(asked.length, 1);
  await assert.rejects(p.requireCommand('cmdkey /list'), /Zugangsdaten/); await assert.rejects(p.checkPath(path.join(os.homedir(), '.ssh', 'id_rsa'), 'read'), /Geschützt/); await assert.rejects(p.checkPath(path.join(dir, '.env'), 'read')); assert.equal(asked.length, 1, 'secrets are refused without a question');
});
test('standard access asks outside the work folder, off means off, emergency stop stops everything', async () => {
  const asked = [], { p, dir } = perms({ permissions: { ...P.ACCESS.standard, screen: 'off' } }, async (r) => { asked.push(r); return 'remember'; });
  assert.equal(await p.checkPath('a/b.txt', 'write'), path.join(dir, 'a', 'b.txt')); assert.equal(asked.length, 0);
  await p.checkPath(path.join(os.tmpdir(), 'elsewhere.txt'), 'write'); assert.equal(asked[0].critical, true); await p.checkPath('x.txt', 'delete'); assert.equal(asked.length, 2);
  await assert.rejects(p.require('screen', { title: 'x' }), /deaktiviert/);
  await p.forActor('Bauer').requireCommand('winget install Git.Git'); assert.equal(asked[2].actor, 'Bauer', 'a confirmation names the agent');
  p.halt(); await assert.rejects(p.checkPath('x.txt', 'read'), /NOT-AUS/); await assert.rejects(p.forActor('Bauer').require('files', {}), /NOT-AUS/); p.resume(); await p.checkPath('x.txt', 'read');
});

// ------------------------------------------------------------------ tools
test('every tool belongs to exactly one pack and has a valid definition', () => {
  const reg = buildRegistry(), defs = reg.definitions(), names = defs.map((d) => d.function.name), listed = packs.ORDER.flatMap((p) => packs.PACKS[p].tools);
  assert.deepEqual([...names].sort(), [...listed].sort()); assert.equal(new Set(listed).size, listed.length);
  for (const d of defs) { assert.equal(d.type, 'function'); assert.equal(d.function.parameters.type, 'object'); assert.ok(d.function.description.length > 10); }
  assert.ok(!packs.packList().includes('plan ('), 'plan mode is only the user\'s switch');
});
test('tool packs follow the request', () => {
  const g = (t) => packs.guessPacks(t);
  assert.ok(g('Öffne Paint und male ein Haus').includes('pc')); assert.ok(g('Öffne auf YouTube den Kanal von TV').includes('browser')); assert.ok(packs.BASE.includes('agents'), 'starting agents must not change the tool list'); assert.ok(g('Erstelle 3 Modelle, die im Hintergrund arbeiten').includes('models')); assert.ok(g('lösche das Modell Koch').includes('models')); assert.ok(!g('Bau mir ein 3D Modell und mach ein 3D-Modell').includes('models')); assert.ok(g('Bau mir ein 3D-Modell').includes('design3d')); assert.ok(g('komprimiere die EXE').includes('build')); assert.deepEqual(g('Wie geht es dir?'), []);
});
test('slightly wrong tool input is repaired, really wrong input is refused', async () => {
  const reg = buildRegistry(), { p, dir } = perms({ permissions: P.ACCESS.standard }, async () => true), ctx = { perms: p, conv: {}, signal: new AbortController().signal, progress() {}, projects: { active: () => ({ path: dir }) }, recordChange() {}, store: { get: () => ({ workspaceDir: dir }) } };
  const ok = await reg.execute({ name: 'todo_write', input: { todos: JSON.stringify([{ content: 'a', status: 'pending' }]) } }, ctx); assert.equal(ok.isError, false, ok.content);
  const no = await reg.execute({ name: 'write_file', input: { path: 'x' } }, ctx); assert.equal(no.isError, true); assert.match(no.content, /Ungültige Eingabe/); assert.equal((await reg.execute({ name: 'gibt_es_nicht', input: {} }, ctx)).isError, true);
});
test('file edits tolerate different indentation but stay unique', () => { assert.ok(looseFind('function a() {\n    return 1;\n}\n', 'function a() {\n  return 1;\n}')); assert.ok(!looseFind('abc', 'xyz')); });
test('key combinations', () => { assert.deepEqual(parseKeys('ctrl+s').vks, [0x11, 0x53]); assert.deepEqual(parseKeys('alt+F4').vks, [0x12, 0x73]); assert.equal(parseKeys('win+r').ext[0], true); assert.throws(() => parseKeys('ctrl+banana')); });
test('svg drawings cannot contain scripts', () => { const s = sanitizeSvg('x<svg viewBox="0 0 10 10"><script>alert(1)</script><rect onclick="x()" width="5"/><a href="javascript:e()">x</a><foreignObject><div>x</div></foreignObject></svg>y'); assert.ok(!/script|onclick|javascript|foreignObject/i.test(s), s); assert.ok(s.startsWith('<svg') && s.endsWith('</svg>') && s.includes('xmlns=')); });
test('exported 3D files are checked', () => { const g = Buffer.alloc(28); g.write('glTF', 0, 'ascii'); g.writeUInt32LE(2, 4); g.writeUInt32LE(28, 8); assert.equal(verifyFile('glb', g), null); g.writeUInt32LE(99, 8); assert.ok(verifyFile('glb', g)); assert.ok(verifyFile('stl', Buffer.alloc(90))); assert.ok(verifyFile('obj', Buffer.from('# leer'))); });

// ------------------------------------------------------------------ memory, knowledge, skills, own models
test('memory: search, no duplicates, survives a restart', () => { const d = tmp(), m = new Memory(d); m.add({ content: 'Der Nutzer entwickelt Minecraft-Plugins mit Java 21', type: 'preference' }); m.add({ content: 'Lieblingsfarbe ist Türkis' }); m.add({ content: 'lieblingsfarbe ist türkis' }); assert.equal(m.list().length, 2); assert.match(m.search('minecraft plugin')[0].content, /Minecraft/); assert.equal(new Memory(d).list().length, 2); });
test('own models are stored and found by name', () => { const d = tmp(), p = new Profiles(d); p.upsert({ name: 'Bauer', instructions: 'Du baust Spiele', packs: ['code'], base: 'soul-mini' }); assert.equal(new Profiles(d).find('Bauer').instructions, 'Du baust Spiele'); assert.throws(() => p.upsert({ name: '' })); assert.throws(() => p.upsert({ name: 'X', base: 'gpt' })); assert.ok(p.remove(p.find('bauer').id)); assert.equal(p.list().length, 0); });
test('bundled skills load and are found with German words', () => { const s = new Skills({ bundledDir: path.join(__dirname, '..', 'skills'), userDir: tmp() }); const l = s.list(); assert.ok(l.length > 350, String(l.length)); assert.ok(l.every((x) => x.license || x.source), 'every skill names its origin'); assert.ok(s.search('Spielfigur steuern in Godot').some((x) => /godot/i.test(x.name + x.description))); });
test('old conversations can still be opened', () => { const c = H.migrate({ ui: [{ role: 'assistant', segments: [{ type: 'text', text: 'vorher' }] }, { role: 'user', text: 'Hallo' }, { role: 'assistant', segments: [{ type: 'text', text: 'Hi' }] }] }); assert.deepEqual(c.messages, [{ role: 'user', content: 'Hallo' }, { role: 'assistant', content: 'Hi' }]); });
test('long histories are shortened without separating a call from its result', () => {
  const m = [{ role: 'user', content: 'x' }]; for (let i = 0; i < 12; i++) m.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, function: { name: 'read_file', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'c' + i, content: 'z'.repeat(5000) });
  const before = H.estimate(m), at = H.tailStart(m, 4000); assert.notEqual(m[at].role, 'tool'); assert.ok(H.trimOld(m)); assert.ok(H.estimate(m) < before / 2);
});

// ------------------------------------------------------------------ agent loop against a scripted model server
function script(turns) { const seen = []; return listen(async (q, r) => { let b = ''; for await (const c of q) b += c; const body = JSON.parse(b); seen.push(body); const t = turns[Math.min(seen.length - 1, turns.length - 1)]; r.writeHead(200, { 'content-type': 'text/event-stream' }); const ev = (d, f) => r.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: d, finish_reason: f || null }] }) + '\n\n'); if (t.text) for (const p of t.text.match(/.{1,5}/gs)) ev({ content: p }); (t.calls || []).forEach(([name, args], i) => { ev({ tool_calls: [{ index: i, id: `k${seen.length}_${i}`, function: { name, arguments: '' } }] }); for (const p of JSON.stringify(args).match(/.{1,9}/gs)) ev({ tool_calls: [{ index: i, function: { arguments: p } }] }); }); ev({}, t.finish || (t.calls ? 'tool_calls' : 'stop')); r.end('data: ' + JSON.stringify({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 20 } }) + '\n\ndata: [DONE]\n\n'); }).then((x) => ({ ...x, seen })); }
function loopOpts(url, extra = {}) {
  const { p, dir } = perms({ permissions: P.ACCESS.standard }, async () => true), events = [], sink = new Proxy({}, { get: (_t, k) => (...a) => { events.push([k, ...a]); } });
  return { dir, events, o: { endpoint: async () => ({ url, key: 'k', ctx: 32768 }), registry: buildRegistry(), conv: { system: 's', messages: [{ role: 'user', content: 'los' }], packs: new Set(['code']) }, params: { thinking: 'off' }, signal: new AbortController().signal, sink, makeCtx: ({ conv, signal, progress }) => ({ perms: p, conv, signal, progress, projects: { active: () => ({ path: dir }) }, recordChange() {}, store: { get: () => ({ workspaceDir: dir }) } }), ...extra } };
}
test('loop: a call that can only fail is stopped while it is being written, and the brain learns why', async () => {
  const seen = []; let cut = 0; const { s, url } = await listen(async (q, r) => {
    let b = ''; for await (const c of q) b += c; if (q.url === '/slots') return r.end('[]'); seen.push(JSON.parse(b)); r.writeHead(200, { 'content-type': 'text/event-stream' }); const ev = (d, f) => r.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: d, finish_reason: f || null }] }) + '\n\n');
    if (seen.length > 1) { ev({ content: 'Ich versuche es anders.' }, 'stop'); return r.end('data: [DONE]\n\n'); } ev({ content: 'Ich baue.' }); ev({ tool_calls: [{ index: 0, id: 'k1', function: { name: 'minecraft_play', arguments: '{"action":"build","plan":"' } }] });
    const t = setInterval(() => ev({ tool_calls: [{ index: 0, function: { arguments: 'ein Haus mit Dach\\n' } }] }), 40); r.on('close', () => { clearInterval(t); cut++; }); // never ends by itself
  });
  const { o } = loopOpts(url); assert.equal(await runLoop(o), 'Ich versuche es anders.'); s.close(); s.closeAllConnections(); assert.equal(cut, 1); const m = seen[1].messages; const call = m.find((x) => x.tool_calls), res = m.find((x) => x.role === 'tool'); assert.equal(call.content, 'Ich baue.'); assert.match(JSON.parse(call.tool_calls[0].function.arguments).plan, /^ein Haus mit Dach\n…$/); assert.match(res.content, /beginnt nicht mit fill oder setblock/);
});
test('loop: tools that lead astray are refused, asking agents again and again ends', async () => {
  const ask = (n) => ({ calls: [['agents_status', { name: n }]] }), a = { name: 'sucher', status: 'running', step: 1, action: '', log: [] }, { s, url, seen } = await script([{ calls: [['agents_start', { agents: [{ name: 'x', task: 'y' }] }]] }, ask('sucher'), ask('sucher'), ask('sucher'), ask('sucher'), { text: 'Der Agent sucht noch.' }]), { o } = loopOpts(url, { refuse: (n) => (n === 'agents_start' ? 'Das brauchst du nicht.' : '') }); const mk = o.makeCtx; o.makeCtx = (c) => ({ ...mk(c), manager: { find: () => a, view: (x) => x, list: () => [a], start() { throw new Error('darf nicht starten'); } } });
  assert.equal(await runLoop(o), 'Der Agent sucht noch.'); s.close(); const r = seen.at(-1).messages.filter((m) => m.role === 'tool').map((m) => m.content); assert.equal(r[0], 'Das brauchst du nicht.'); assert.match(r[1], /^sucher \[running\][^]*$/); assert.ok(!/arbeiten noch/.test(r[2])); assert.match(r[3], /Sie arbeiten noch/); assert.ok(seen.length <= 6);
});
test('loop: a house without a roof is not called finished', async () => {
  const S = require('../src/main/minecraft/site'), plan = require('../src/main/minecraft/plan'), conv = { id: 'haus', system: 's', messages: [{ role: 'user', content: 'Bau mir ein Haus' }], packs: new Set(['play']) }, me = { x: 0, y: 64, z: 0, facing: 'north', name: 'w' }, d = plan.expand('fill 0 0 0 4 0 4 stone\nfill 0 1 0 4 3 4 stone walls');
  S.built(conv, me, S.anchor(conv, me, d.box, null), d.blocks, '73 von 73 Blöcken stehen.'); const { s, url, seen } = await script([{ text: 'Dein Haus ist fertig!' }, { text: 'Jetzt ist es fertig!' }, { text: 'Das Haus steht, das Dach fehlt noch.' }]), { o, events } = loopOpts(url, { conv });
  assert.equal(await runLoop(o), 'Das Haus steht, das Dach fehlt noch.'); s.close(); assert.equal(seen.length, 3); assert.match(JSON.stringify(seen[1].messages.at(-1)), /noch nicht fertig, gemessen fehlt: ein Dach über dem Raum/); assert.ok(events.some((e) => e[0] === 'notice' && /Am Bau fehlt noch: ein Dach/.test(e[2])));
  conv.messages.push({ role: 'user', content: 'Wie spät ist es?' }); assert.deepEqual(S.open(conv), []);
});
test('loop: writes a real file, reports errors back to the model, checks itself, stops', async () => {
  const { s, url, seen } = await script([{ calls: [['write_file', { path: 'a.txt', content: 'Hallo Welt' }], ['read_file', { path: 'fehlt.txt' }]] }, { calls: [['edit_file', { path: 'a.txt', old_text: 'Welt', new_text: 'Soul' }]] }, { text: 'Fertig, die Datei steht.' }, { text: 'OK' }]);
  const { o, dir, events } = loopOpts(url, { selfCheck: true }); const text = await runLoop(o); s.close();
  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'Hallo Soul'); assert.equal(text, 'Fertig, die Datei steht.');
  const results = seen[1].messages.filter((m) => m.role === 'tool'); assert.equal(results.length, 2); assert.equal(events.filter((e) => e[0] === 'toolEnd').map((e) => e[2].ok).join(), 'true,false,true'); assert.ok(!seen.some((b) => (b.tools || []).some((t) => t.function.name === 'present_plan')));
});
test('loop: the smallest brain writes a mail without seeing the one before, a larger one sees everything', async () => {
  for (const base of ['soul-mini', 'soul-basis']) {
    const { s, url, seen } = await script([{ text: 'Gut.' }]), { o } = loopOpts(url); o.endpoint = async () => ({ url, key: 'k', ctx: 32768, base }); o.params.exact = true; o.conv.messages = [{ role: 'user', content: 'Antworte Anna' }, { role: 'assistant', content: '', tool_calls: [{ id: 'm1', type: 'function', function: { name: 'mail_send', arguments: '{"text":"Tiramisu"}' } }] }, { role: 'tool', tool_call_id: 'm1', content: 'Gesendet' }, { role: 'assistant', content: 'Tiramisu ist gesendet.' }, { role: 'user', content: 'Schreib Tom' }];
    assert.equal(await runLoop(o), 'Gut.'); s.close(); const sent = JSON.stringify(seen[0].messages); assert.equal(seen[0].messages.length, base === 'soul-mini' ? 2 : 6, base); assert.equal(sent.includes('Tiramisu'), base !== 'soul-mini'); assert.equal(seen[0].temperature, 0.2);
  }
});
test('loop: the same call over and over is stopped', async () => { const { s, url, seen } = await script([{ calls: [['list_files', { path: '.' }]] }, { calls: [['list_files', { path: '.' }]] }, { calls: [['list_files', { path: '.' }]] }, { text: 'Ich komme nicht weiter.' }]); const { o } = loopOpts(url); await runLoop(o); s.close(); assert.match(seen[3].messages.at(-1).content, /schon mehrfach/); });
test('loop: tools outside the allowed set are refused', async () => { const { s, url, seen } = await script([{ calls: [['run_command', { command: 'echo x' }]] }, { text: 'ok, geht nicht' }]); const { o } = loopOpts(url, { allow: new Set(['read_file']) }); await runLoop(o); s.close(); assert.deepEqual(seen[0].tools.map((t) => t.function.name), ['read_file']); assert.match(seen[1].messages.at(-1).content, /nicht zur Verfügung/); });
test('loop: cancelling ends the turn at once', async () => { const ac = new AbortController(), { s, url } = await listen((_q, r) => { r.writeHead(200); r.write('data: {"choices":[{"delta":{"content":"a"}}]}\n\n'); setTimeout(() => ac.abort(), 50); }); const { o } = loopOpts(url, { signal: ac.signal }); await assert.rejects(runLoop(o), Cancelled); s.closeAllConnections(); s.close(); });
test('knowledge store finds what was added', async () => { const d = tmp(), src = path.join(d, 'texte'); fs.mkdirSync(src); fs.writeFileSync(path.join(src, 'a.md'), '# Drachenhöhle\nDer Schlüssel liegt unter dem dritten Stein.\n'); fs.writeFileSync(path.join(src, 'b.txt'), 'Einkaufsliste: Milch, Brot'); const k = new Knowledge(path.join(d, 'db')); await k.addPath(src); const hit = k.search('Wo ist der Schlüssel?'); k.close(); assert.match(JSON.stringify(hit), /dritten Stein/); });
test('agent reports cannot start new agents forever', async () => { const reg = buildRegistry(), { p } = perms({ permissions: P.ACCESS.standard }, async () => true); let n = 0; const ctx = (autoRounds) => ({ perms: p, conv: { id: 'c', autoRounds }, signal: new AbortController().signal, progress() {}, projects: { active: () => null }, profiles: { list: () => [] }, manager: { start: (a) => ({ id: 'a' + n++, modelName: 'x', ...a }) } }), call = { name: 'agents_start', input: { agents: [{ name: 'A', task: 'etwas' }] } }; assert.equal((await reg.execute(call, ctx(0))).isError, false); assert.equal((await reg.execute(call, ctx(2))).isError, false); const r = await reg.execute(call, ctx(3)); assert.equal(r.isError, true); assert.match(r.content, /frage den Nutzer/); assert.equal(n, 2); });
test('settings of the old version are taken over without anything about the API', () => {
  const { Store } = require('../src/main/store'), make = (o) => { const d = tmp(); fs.writeFileSync(path.join(d, 'settings.json'), JSON.stringify({ claude: { defaultModel: 'x' }, images: {}, persona: { address: 'Chef', personality: 'Du bist SOUL – extrem intelligent, analytisch', formal: true }, voice: { ttsProvider: 'openai', openaiTtsVoice: 'onyx', volume: 0.4 }, permissions: { files: 'auto', filesOutside: 'ask', terminal: 'ask', apps: 'auto', input: 'ask', screen: 'ask', web: 'auto', system: 'auto', imageApi: 'auto', blender: 'ask', ...o } })); return new Store(d, d).get(); };
  const a = make({}); assert.equal(a.persona.address, 'Chef'); assert.ok(!/SOUL/.test(a.persona.personality)); assert.equal(a.voice.volume, 0.4); assert.ok(!('claude' in a) && !('images' in a) && !Object.keys(a.voice).some((k) => /openai/.test(k))); assert.deepEqual(a.permissions, P.ACCESS.standard); assert.notEqual(a.access, 'custom');
  const b = make({ terminal: 'off' }); assert.equal(b.access, 'custom'); assert.equal(b.permissions.terminal, 'off'); assert.equal(b.permissions.input, 'ask');
});
test('links cannot lead out of the work folder and hidden commands are always asked', async () => {
  const asked = [], { p } = perms({ permissions: P.ACCESS.standard }, async (r) => { asked.push(r); return false; }), ws = p.workspace(), other = tmp(); fs.mkdirSync(ws, { recursive: true }); fs.mkdirSync(path.join(other, 'x')); fs.writeFileSync(path.join(other, 'secrets.json'), '{}');
  fs.symlinkSync(other, path.join(ws, 'raus'), process.platform === 'win32' ? 'junction' : 'dir'); await assert.rejects(p.checkPath(path.join(ws, 'raus', 'neu.txt'), 'write'), /abgelehnt/); assert.equal(asked.length, 1); await p.checkPath(path.join(ws, 'neu', 'a.txt'), 'write'); assert.equal(asked.length, 1);
  if (process.platform !== 'win32') { fs.symlinkSync(path.join(other, 'secrets.json'), path.join(ws, 'harmlos.txt')); await assert.rejects(p.checkPath(path.join(ws, 'harmlos.txt'), 'read'), /Zugangsdaten/); }
  for (const c of ['powershell -enc SQBFAFgAIAAoAE4AZQB3AC0A', 'powershell.exe -NoProfile -EncodedCommand SQBFAFgAIAAoAE4AZQB3AC0A', 'iex ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($x)))']) assert.equal(P.isCatastrophicCommand(c), true, c);
  for (const c of ['powershell -File build.ps1', 'powershell -ExecutionPolicy Bypass -File a.ps1', 'python main.py', 'npm run build']) assert.equal(P.isCatastrophicCommand(c), false, c);
});
test('the engine always leaves one processor core free', () => { const { threadPlan } = require('../src/main/brain/engine'); assert.deepEqual(threadPlan({ threads: 4, cores: 4 }), { gen: 3, batch: 3 }); assert.deepEqual(threadPlan({ threads: 8, cores: 4 }), { gen: 4, batch: 6 }); assert.deepEqual(threadPlan({ threads: 12, cores: 6 }), { gen: 6, batch: 10 }); assert.deepEqual(threadPlan({ threads: 2, cores: 2 }), { gen: 2, batch: 2 }); assert.deepEqual(threadPlan({ threads: 8, cores: 8 }, 5), { gen: 5, batch: 5 }); assert.equal(threadPlan({ threads: 64, cores: 32 }).gen, 24); });
test('drawing area and colour palette are found in a picture of the screen', () => {
  const { findCanvas, findPalette, nearest, freeCorner, overlap } = require('../src/main/canvas'), W = 900, H = 600, data = Buffer.alloc(W * H * 4, 60), box = (x, y, w, h, [r, g, b]) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const o = (j * W + i) * 4; data[o] = b; data[o + 1] = g; data[o + 2] = r; } }, img = { data, width: W, height: H };
  box(50, 40, 700, 500, [240, 240, 245]); box(60, 180, 500, 340, [255, 255, 255]); const cols = [[0, 0, 0], [237, 28, 36], [255, 242, 0], [34, 177, 76], [0, 162, 232], [163, 73, 164], [255, 255, 255], [185, 122, 87]]; cols.forEach((c, i) => { box(299 + i * 24, 69, 20, 20, [150, 150, 150]); box(300 + i * 24, 70, 18, 18, c); }); for (let i = 0; i < 8; i++) { box(299 + i * 24, 95, 20, 20, [150, 150, 150]); box(300 + i * 24, 96, 18, 18, [228, 228, 230]); }
  const win = { x: 50, y: 40, w: 700, h: 500 }, c = findCanvas(img, win); assert.ok(c.x >= 60 && c.y >= 180 && c.x + c.w <= 560 && c.y + c.h <= 520 && c.w > 470 && c.h > 315, JSON.stringify(c));
  const p = findPalette(img, win); assert.equal(p.length, 8); assert.deepEqual(nearest([200, 0, 0], p).rgb, [237, 28, 36]); assert.deepEqual(nearest([90, 50, 20], p).rgb, [185, 122, 87]); assert.ok(Math.abs(nearest([0, 150, 60], p).x - (300 + 3 * 24 + 9)) <= 2); assert.deepEqual(findPalette({ data: Buffer.alloc(W * H * 4, 255), width: W, height: H }, win), []);
  const area = { x: 0, y: 0, w: 1024, h: 728 }, work = { x: 110, y: 77, w: 580, h: 600 }, f = freeCorner(area, work); assert.equal(overlap(f, work), 0); assert.equal(freeCorner(area, null).w, 380);
});
test('what the model has already read stays the same from one step to the next', () => {
  const { asSent, toolDefs } = require('../src/main/agent/loop'), { BASE, guessPacks } = require('../src/main/agent/toolpacks'), reg = buildRegistry(), names = (t) => toolDefs(reg, new Set([...BASE, ...guessPacks(t)])).map((x) => x.function.name);
  assert.deepEqual(names('Hallo, wie geht es dir?'), names('Öffne auf YouTube den Kanal von Gronkh')); assert.deepEqual(names('Hallo'), names('Öffne Paint und male ein Haus')); assert.deepEqual(names('Hallo'), names('Starte einen Agenten im Hintergrund, der ein Gedicht schreibt')); assert.ok(names('Programmiere ein Spiel').includes('show_preview')); assert.ok(names('Hallo').length <= 29, 'a short list keeps small models on track'); const base = names('Hallo'); for (const q of ['Programmiere ein Spiel', 'Modelliere eine 3D-Rakete', 'Erstelle 2 Agenten']) assert.deepEqual(names(q).slice(0, base.length), base, 'more tools are only added at the end');
  const m = [{ role: 'user', content: 'Hallo' }, { role: 'assistant', content: 'x' }, { role: 'user', content: '[Selbstkontrolle] Prüfe.' }], s = asSent(m); assert.equal(s[0], m[0]); assert.match(s[2].content, /^<tool_response>\n\[Selbstkontrolle\] Prüfe\.\n<\/tool_response>$/); assert.equal(m[2].content, '[Selbstkontrolle] Prüfe.');
});
test('a repeated project name in a path means the project, except when deleting', async () => {
  const { dir, p } = perms({ permissions: { ...P.ACCESS.full }, access: 'full' }, async () => true), base = path.join(dir, 'Spiel'); fs.mkdirSync(base);
  assert.equal(await p.checkPath('Spiel/main.py', 'write', base), path.join(base, 'main.py')); assert.equal(await p.checkPath('spiel', 'read', base), base);
  assert.equal(await p.checkPath('Spiel', 'write', base), path.join(base, 'Spiel')); assert.equal(await p.checkPath('Spiel', 'delete', base), path.join(base, 'Spiel')); assert.equal(await p.checkPath('Spiel/x', 'delete', base), path.join(base, 'Spiel', 'x'));
  fs.mkdirSync(path.join(base, 'Spiel')); assert.equal(await p.checkPath('Spiel/main.py', 'write', base), path.join(base, 'Spiel', 'main.py'));
});
test('an independent check sends Soul back to work only for a concrete problem', async () => {
  const work = [{ calls: [['write_file', { path: 'a.txt', content: 'eins zwei' }], ['read_file', { path: 'a.txt' }]] }, { calls: [['edit_file', { path: 'a.txt', old_text: 'zwei', new_text: 'drei' }]] }, { text: 'Fertig: eins drei.' }];
  const { s, url, seen } = await script([...work, { text: '{"befund":"In a.txt fehlt die zwei.","urteil":"fehler"}' }, { calls: [['write_file', { path: 'a.txt', content: 'eins zwei drei' }], ['write_file', { path: 'b.txt', content: 'x' }]] }, { text: 'Jetzt stimmt es.' }, { text: '{"befund":"Alles stimmt.","urteil":"ok"}' }]);
  const { o, dir, events } = loopOpts(url, { selfCheck: true }); assert.equal(await runLoop(o), 'Jetzt stimmt es.'); s.close(); assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'eins zwei drei'); assert.equal(seen.length, 7);
  const check = seen[3].messages; assert.equal(check.length, 2); assert.ok(!seen[3].tools || !seen[3].tools.length); assert.match(check[1].content, /<auftrag>\nlos\n[\s\S]*eins zwei[\s\S]*drei[\s\S]*<antwort>\nFertig: eins drei\./); assert.match(seen[4].messages.at(-1).content, /^<tool_response>\n\[Selbstkontrolle\][\s\S]*fehlt die zwei/); assert.ok(events.some((e) => e[0] === 'notice' && /fehlt die zwei/.test(e[2])));
  const b = await script([...work, { text: 'OK' }]), l = loopOpts(b.url, { selfCheck: true }); assert.equal(await runLoop(l.o), 'Fertig: eins drei.'); b.s.close(); assert.equal(b.seen.length, 4); assert.ok(!l.o.conv.messages.some((m) => /Selbstkontrolle/.test(String(m.content))));
});
test('going round in circles ends with an honest summary, never endlessly', async () => {
  const same = { calls: [['window', { action: 'list' }]] }, reg = () => ({ definitions: () => [], kind: () => 'pc', get: () => ({}), execute: async () => ({ content: 'ok', isError: false }) });
  const a = await script([same, same, same, same, { text: 'Der Text steht im Editor, gespeichert ist er nicht.' }]), l = loopOpts(a.url, { registry: reg() }); assert.equal(await runLoop(l.o), 'Der Text steht im Editor, gespeichert ist er nicht.'); a.s.close(); assert.equal(a.seen.length, 5); assert.match(a.seen[4].messages.at(-1).content, /drehst dich im Kreis/);
  const b = await script([same]), m = loopOpts(b.url, { registry: reg() }); await runLoop(m.o); b.s.close(); assert.equal(b.seen.length, 5); assert.ok(m.events.some((e) => e[0] === 'notice' && /wiederholt/.test(e[2])));
  const t = await script([same, same, same, same, { calls: [['java_build', {}]] }, { text: 'Gebaut.' }]), k2 = loopOpts(t.url, { registry: reg() }); k2.o.conv.todos = [{ content: 'Mod bauen', status: 'pending' }]; assert.equal(await runLoop(k2.o), 'Gebaut.'); t.s.close(); assert.equal(t.seen.length, 6); assert.match(t.seen[4].messages.at(-1).content, /nächsten offenen Schritt: „Mod bauen“/); // first a way out, then the end
  const u = await script([same]), k3 = loopOpts(u.url, { registry: reg() }); k3.o.conv.todos = [{ content: 'Mod bauen', status: 'pending' }]; await runLoop(k3.o); u.s.close(); assert.ok(u.seen.length <= 9, String(u.seen.length));
  const { settle, CUT } = require('../src/main/agent/history'), h = m.o.conv.messages, n = h.length; settle(h, true); assert.ok(h.length < n); assert.ok(!h.some((x) => /^\[System\]|schon mehrfach/.test(String(x.content)))); h.forEach((x, i) => { if (x.role === 'tool') assert.ok(['assistant', 'tool'].includes(h[i - 1].role)); });
  const long = [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:x' } }, { type: 'text', text: 'was ist das?' }] }, { role: 'assistant', content: '', tool_calls: [{ id: 'a', function: { name: 'write_file', arguments: JSON.stringify({ path: 'a', content: 'x'.repeat(3000) }) } }] }, { role: 'tool', tool_call_id: 'a', content: [{ type: 'image_url', image_url: { url: 'data:y' } }, { type: 'text', text: 'z'.repeat(3000) }] }, { role: 'assistant', content: 'fertig' }];
  settle(long, true); assert.equal(long[0].content[0].type, 'image_url'); assert.ok(long[2].content.length < 900); assert.ok(long[1].tool_calls[0].function.arguments.includes(CUT));
  const c = await script([{ calls: [['write_file', { path: 'a.txt', content: `abc [… 9 ${CUT} …]` }]] }, { text: 'ok' }]), k = loopOpts(c.url); await runLoop(k.o); c.s.close(); assert.ok(!fs.existsSync(path.join(k.dir, 'a.txt')));
});
test('what is not installed is neither offered as a tool nor recommended', () => {
  const { toolDefs } = require('../src/main/agent/loop'), { Skills } = require('../src/main/skills'), reg = buildRegistry(), t = reg.get('blender_run_script'), names = () => toolDefs(reg, new Set(['design3d'])).map((x) => x.function.name), was = t.available;
  t.available = () => false; assert.ok(!names().includes('blender_run_script') && names().includes('model3d_code')); t.available = () => true; assert.ok(names().includes('blender_run_script')); t.available = was;
  const s = new Skills({ bundledDir: path.resolve('skills'), userDir: tmp() }), has = (q) => s.suggest(q).some((x) => /blender/i.test(x.id + x.name + x.description)); s.missing = () => ['blender'];
  assert.ok(!has('Modelliere mir eine 3D-Rakete als GLB')); assert.ok(s.suggest('Modelliere mir eine 3D-Rakete als GLB').length); assert.ok(has('Modelliere ein Auto in Blender'));
});
test('faulty 3D code is kept, a correction only needs the wrong passage', async () => {
  const dir = tmp(), run = buildRegistry().get('model3d_code').run, seen = [], ctx = { projects: { active: () => ({ id: 'p', path: dir }), addArtifact() {} }, perms: { checkPath: async (p) => p, log() {} }, progress() {}, signal: null, dataDir: dir, workshop: { model3d: async (code) => { seen.push(code); return { error: 'ReferenceError: x', line: 1, source: code }; } } };
  await assert.rejects(run({ name: 'Rakete', code: 'a(1);\nb(2);' }, ctx), /edits/); await assert.rejects(run({ name: 'Rakete', edits: [{ old_text: 'b(2)', new_text: 'c(3)' }] }, ctx), /edits/);
  await assert.rejects(run({ name: 'Rakete', edits: [{ old_text: 'fehlt', new_text: 'z' }] }, ctx), /nichts geändert/); await assert.rejects(run({ name: 'Andere', edits: [{ old_text: 'a', new_text: 'z' }] }, ctx), /noch keinen Code/);
  assert.deepEqual(seen, ['a(1);\nb(2);', 'a(1);\nc(3);']);
});
test('an engine left over from a crash is ended, a foreign program never', async () => {
  const { Engine } = require('../src/main/brain/engine'), { spawn } = require('child_process'), logDir = tmp(), file = path.join(logDir, 'running.json');
  const serve = (check) => new Promise((ok) => { const c = spawn(process.execPath, ['-e', `const s=require('http').createServer((q,r)=>{r.statusCode=${check};r.end('{}')});s.listen(0,'127.0.0.1',()=>console.log(s.address().port))`]); c.stdout.once('data', (d) => ok({ c, url: 'http://127.0.0.1:' + String(d).trim() })); });
  const own = await serve("q.headers.authorization==='Bearer geheim'?200:401"), open = await serve('200'), other = await serve("q.headers.authorization==='Bearer anders'?200:401");
  fs.writeFileSync(file, JSON.stringify([own, open, other].map((x) => ({ pid: x.c.pid, url: x.url, key: 'geheim' }))));
  const gone = new Promise((r) => own.c.once('exit', r)), e = new Engine({ modelsDir: tmp(), settings: () => ({}), emit() {}, logDir });
  assert.equal(await e.reap(), 1); await gone; assert.ok(open.c.exitCode === null && other.c.exitCode === null && !fs.existsSync(file)); open.c.kill(); other.c.kill();
  assert.equal(await e.reap(), 0); e.killNow(); await assert.rejects(e.endpoint('soul-mini'), /beendet/);
});
test('a message that arrives while Soul reads ahead uses that work instead of throwing it away', async () => {
  const A = require('../src/main/agent/agent'), a = Object.create((A.Agent || A).prototype), conv = { system: 'S' }, mk = () => { let over; const w = { ctl: new AbortController(), conv, system: 'S', packs: new Set(['pc', 'browser']), done: new Promise((r) => { over = r; }) }; w.ctl.signal.addEventListener('abort', () => over()); return [w, () => over()]; };
  a.abort = new AbortController(); let [w, over] = mk(); a.warming = w; const sink = {}; let fin = false; const p = a.joinWarm(conv, new Set(['pc']), sink).then((r) => { fin = true; return r; }); await new Promise((r) => setTimeout(r, 20));
  assert.ok(!fin && w.sink === sink && !w.ctl.signal.aborted); over(); assert.equal(await p, true);
  for (const [c, packs] of [[{ system: 'S' }, ['pc']], [conv, ['pc', 'design3d']]]) { [w] = mk(); a.warming = w; assert.equal(await a.joinWarm(c, new Set(packs), sink), false); assert.ok(w.ctl.signal.aborted); }
  [w] = mk(); a.warming = w; const q = a.joinWarm(conv, new Set(['pc']), sink); a.abort.abort(); await q; assert.ok(w.ctl.signal.aborted, 'Abbrechen wirkt sofort');
});
test('a stroke with the mouse in a drawing program points to the drawing tool, elsewhere it does not', async () => {
  const run = buildRegistry().get('mouse').run, mk = (proc) => ({ actor: 'a', actorName: 'A', perms: { require: async () => {}, log() {} }, pcLock: { take() {} }, ui: { compact() {} }, screen: { toScreen: (x, y) => ({ x, y }) }, pc: { call: async (n) => (n === 'active' ? { title: 'Fenster', process: proc } : true) } });
  const go = async (proc, action) => (await run({ action, x: 1, y: 2, x2: 3, y2: 4 }, mk(proc))).text;
  assert.match(await go('mspaint', 'drag'), /draw mit der ganzen Zeichnung/); assert.match(await go('mspaint', 'click'), /screen_look/); assert.match(await go('explorer', 'drag'), /screen_look/);
});
test('after a cancelled request the next one waits until its place in the engine is free', async () => {
  const { chat } = require('../src/main/brain/client'); let polls = 0, second = null, n = 0;
  const srv = require('http').createServer((q, res) => {
    if (q.url === '/slots') { polls++; return res.end(JSON.stringify([{ is_processing: polls < 3 }, { is_processing: false }])); }
    q.resume(); q.on('end', () => { if (++n === 1) return res.write('data: {"choices":[]}\n\n'); second ??= polls; res.end('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const ep = { url: 'http://127.0.0.1:' + srv.address().port, key: 'k' }, c = new AbortController(), first = chat(ep, {}, { signal: c.signal });
  setTimeout(() => c.abort(), 80); await assert.rejects(first); assert.equal((await chat(ep, {})).text, 'ok'); assert.equal(second, 3); await chat(ep, {}); assert.equal(polls, 3, 'ohne Abbruch wird nicht gefragt');
  srv.closeAllConnections(); srv.close();
});
test('an edit that leaves out lines while quoting still lands where it belongs, an unclear one does not', () => {
  const { swap } = require('../src/main/tools/files'), src = 'const a = make();\na.position.set(1, 1, 0);\nscene.add(a);\n\nconst b = make();\n  b.position.set(2, 1, 0);\nscene.add(b);\n';
  const go = (o, n) => swap(src, { old_text: o, new_text: n }, 'fehlt');
  assert.equal(go('const a = make();\na.position.set(1, 1, 0);\n\nconst b = make();\nb.position.set(2, 1, 0);', 'const a = make();\na.position.set(1, 5, 0);\n\nconst b = make();\nb.position.set(2, 5, 0);'), src.replace('1, 1, 0', '1, 5, 0').replace('2, 1, 0', '2, 5, 0'));
  assert.throws(() => go('b.position.set(2, 1, 0);\na.position.set(1, 1, 0);', 'b.position.set(9, 1, 0);\na.position.set(9, 1, 0);'), /fehlt/, 'andere Reihenfolge');
  assert.throws(() => go('const a = make();\nscene.add(c);', 'const a = make();\nscene.add(d);'), /fehlt/);
  assert.throws(() => swap('q.add(part1);\ny();\nq.add(part1);\ne();\nz();', { old_text: 'q.add(part1);\nz();', new_text: 'q.add(part2);\nz();' }, 'fehlt'), /fehlt/, 'nicht eindeutig');
});
test('3D edits that do not fit the broken draft are applied to the last version that worked', async () => {
  const dir = tmp(), v1 = path.join(dir, 'models', 'Rakete', 'v1'), seen = []; fs.mkdirSync(v1, { recursive: true }); fs.writeFileSync(path.join(v1, 'model.js'), 'fenster(2.5);\nflosse();');
  const ctx = { projects: { active: () => ({ id: 'p', path: dir }), addArtifact() {} }, perms: { checkPath: async (p) => p, log() {} }, progress() {}, signal: null, dataDir: dir, workshop: { model3d: async (code) => { seen.push(code); return { error: 'doppelt' }; } } };
  fs.writeFileSync(path.join(dir, 'models3d.json'), JSON.stringify({ m1: { id: 'm1', name: 'Rakete', versions: [{ version: 1, dir: v1 }] } })); const run = buildRegistry().get('model3d_code').run, e1 = { old_text: 'fenster(2.5)', new_text: 'fenster(1.2)' };
  await assert.rejects(run({ name: 'Rakete', model_id: 'm1', edits: [e1, { old_text: 'flosse();', new_text: 'flosse();\nflosse();' }] }, ctx), /doppelt/); // now the draft is broken
  await assert.rejects(run({ name: 'Rakete', model_id: 'm1', edits: [e1] }, ctx), /doppelt/); assert.equal(seen[1], 'fenster(1.2);\nflosse();'); // the same edit again, without the wrong one
});
test('different colours stay different in a small palette, a door does not vanish in its wall', () => {
  const { assign } = require('../src/main/canvas'), pal = [[0, 0, 0], [127, 127, 127], [136, 0, 21], [237, 28, 36], [255, 127, 39], [255, 255, 255], [185, 122, 87], [255, 201, 14]].map((rgb) => ({ rgb })), at = (a, c) => a.pick.get(c.join()).rgb;
  const wall = [160, 82, 45], door = [92, 58, 33], a = assign([wall, door, wall, [255, 215, 0]], pal); assert.deepEqual(at(a, wall), [185, 122, 87]); assert.notDeepEqual(at(a, door), at(a, wall)); assert.deepEqual(a.same, []);
  const whites = assign([[250, 250, 250], [255, 255, 255]], pal); assert.deepEqual(at(whites, [250, 250, 250]), [255, 255, 255]); assert.deepEqual(whites.same, []); // hardly different, may share
  assert.equal(assign([[0, 0, 255], [0, 200, 0]], [{ rgb: [0, 0, 0] }]).same.length, 1); assert.equal(assign([[1, 2, 3]], []).pick.size, 0);
});
test('ctrl+s is not reported as saved while the title still has its star', async () => {
  const run = buildRegistry().get('keyboard').run, ctx = (title) => ({ perms: { require: async () => {}, log() {} }, pcLock: { take() {} }, ui: { compact() {} }, actor: 'soul', signal: null, pc: { call: async (m) => (m === 'active' ? { title, process: 'notepad', pid: 1, handle: 1 } : m === 'windows' ? [] : {}) } });
  assert.match((await run({ keys: 'ctrl+s' }, ctx('*Untitled - Notepad'))).text, /noch NICHT gespeichert/); assert.match((await run({ keys: 'ctrl+s' }, ctx('Save As'))).text, /noch NICHT\. Tippe jetzt mit keyboard den Dateinamen/); assert.match((await run({ keys: 'ctrl+s' }, ctx('Brief - Word'))).text, /steht damit noch nicht fest/);
  let n = 0; const slow = ctx(''); slow.pc.call = async (m) => (m === 'active' ? { title: ++n < 5 ? '*Untitled - Notepad' : 'Save As', process: 'notepad', pid: 1, handle: 1 } : {}); assert.match((await run({ keys: 'ctrl+s' }, slow)).text, /Speichern-Fenster ist offen/, 'the window opens late'); assert.doesNotMatch((await run({ keys: 'enter' }, ctx('*Untitled - Notepad'))).text, /gespeichert/);
});
test('finished files such as GLB or EXE are never edited as text', async () => {
  const { dir, p } = perms({ permissions: { ...P.ACCESS.full }, access: 'full' }, async () => true), reg = buildRegistry(), bytes = Buffer.from([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 255, 254, 128]), ctx = { perms: p, conv: {}, signal: null, progress() {}, projects: { active: () => ({ path: dir }) }, recordChange() {}, store: { get: () => ({ workspaceDir: dir }) } };
  for (const f of ['a.glb', 'b.exe']) { fs.writeFileSync(path.join(dir, f), bytes); for (const [name, input] of [['edit_file', { path: f, old_text: '', new_text: 'x' }], ['multi_edit', { path: f, edits: [{ old_text: 'gl', new_text: 'x' }] }]]) { const r = await reg.execute({ name, input }, ctx); assert.equal(r.isError, true); assert.match(r.content, f === 'a.glb' ? /model3d_code/ : /keine Textdatei/); } assert.deepEqual(fs.readFileSync(path.join(dir, f)), bytes); }
  fs.writeFileSync(path.join(dir, 't.txt'), 'äö eins'); const ok = await reg.execute({ name: 'edit_file', input: { path: 't.txt', old_text: 'eins', new_text: 'zwei' } }, ctx); assert.equal(ok.isError, false, ok.content); assert.equal(fs.readFileSync(path.join(dir, 't.txt'), 'utf8'), 'äö zwei');
});
test('an agent repeats its work only when the user wants that, and made-up models are ignored', async () => {
  const reg = buildRegistry(), { p } = perms({ permissions: P.ACCESS.standard }, async () => true), go = async (text, own = []) => { let got; const ctx = { perms: p, conv: { id: 'c', ui: [{ role: 'user', text }] }, signal: new AbortController().signal, progress() {}, projects: { active: () => null }, profiles: { list: () => own }, manager: { start: (a) => { got = a; return { id: 'a', modelName: 'x', ...a }; } } }; const r = await reg.execute({ name: 'agents_start', input: { agents: [{ name: 'A', task: 'etwas', model: 'gpt-4o-mini', every_minutes: 10 }] } }, ctx); assert.equal(r.isError, false, r.content); return got; };
  const once = await go('Starte einen Agenten im Hintergrund, der in einer Datei gedicht.txt ein kurzes Gedicht über den Winter schreibt.'); assert.equal(once.every, undefined); assert.equal(once.model, undefined);
  for (const t of ['Prüfe alle Dateien und alle Ordner', 'Jeder Agent macht etwas anderes', 'Schreib jedes Kapitel']) assert.equal((await go(t)).every, undefined, t);
  for (const t of ['Ein Agent soll alle 10 Minuten nach neuen Mails sehen', 'Überwache den Ordner', 'schau jede Stunde nach', 'jeden Morgen', 'mach das täglich', 'regelmäßig prüfen']) assert.equal((await go(t)).every, 10, t);
  assert.equal((await go('los', [{ name: 'Koch' }])).model, 'gpt-4o-mini'); // with own models the manager says which ones there are
});
test('parts that got lost while changing a 3D model are named, a new colour is no loss', () => {
  const { lostParts } = require('../src/main/tools/creative'); assert.match(lostParts({ Box: 4, Cone: 1 }, { Box: 2, Cone: 1 }), /fehlen: 2-mal Box\./);
  for (const [a, b] of [[{ Box: 4 }, { Box: 4 }], [{ Box: 4 }, { Sphere: 5 }], [undefined, { Box: 1 }], [{ Box: 2 }, null]]) assert.equal(lostParts(a, b), '');
});
test('Soul never types into a window it did not open or choose, and not into its own', async () => {
  const reg = buildRegistry(), own = { title: 'Soul', process: 'Soul', pid: process.pid, handle: 9001 }, con = { title: 'Fremde Konsole', process: 'WindowsTerminal', pid: 7, handle: 9002 }, pad = { title: 'Hallo von Soul - Notepad', process: 'notepad', pid: 8, handle: 9003 }; let front = own, wins = [own, con]; const typed = [];
  const pc = { call: async (m, a) => { if (m === 'active') return front; if (m === 'windows') return wins; if (m === 'focus') { front = wins.find((w) => w.title.toLowerCase().includes(a.title.toLowerCase())); return front; } if (m === 'type') typed.push([front.title, a.text]); return {}; } }, ctx = { perms: { require: async () => {}, log() {} }, pcLock: { take() {} }, ui: { compact() {} }, pc, signal: null }, run = (n, i) => reg.get(n).run(i, ctx);
  await assert.rejects(run('keyboard', { text: 'Hallo' }), /nichts getan.*Fremde Konsole/s); assert.deepEqual(typed, []); assert.equal(front, own);
  await assert.rejects(run('window', { action: 'focus', title: 'Soul' }), /mein eigenes Fenster/); assert.doesNotMatch((await run('window', { action: 'list' })).text, /"Soul"/);
  wins = [own, con, pad]; await run('window', { action: 'focus', title: 'Soul' }); assert.equal(front, pad, 'a program whose title contains Soul can still be chosen'); front = own; // the chat is in front again
  await run('keyboard', { text: 'Welt' }); assert.deepEqual(typed, [[pad.title, 'Welt']]);
});
test('a corrected drawing replaces only its own wrong shapes, an addition takes nothing away', () => {
  const { outdated } = require('../src/main/tools/pc'), b = (...ids) => ids.map((id) => ({ id })), ids = (l) => l.map((x) => x.id), prev = { key: 'k', boxes: b('dach alt', 'wand', 'tür', 'sonne') };
  assert.deepEqual(ids(outdated(prev, 'k', b('dach neu', 'wand', 'tür', 'sonne'))), ['dach alt']); assert.deepEqual(outdated(prev, 'k', b('baum')), []); assert.deepEqual(outdated(prev, 'k', b('wand', 'baum', 'haus')), [], 'another picture');
  assert.deepEqual(outdated(prev, 'anderes Fenster', b('dach neu', 'wand', 'tür', 'sonne')), []); assert.deepEqual(outdated(null, 'k', b('wand')), []);
});
test('questions about current things are marked for looking up, everything else is not', () => {
  const { needsLookup } = require('../src/main/agent/prompt'), now = new Date('2027-01-01');
  for (const q of ['Wer hat die Fußball-WM 2026 gewonnen?', 'Wer ist gerade Bundeskanzler?', 'Was kostet eine PS5?', 'Wie wird das Wetter morgen?', 'Was ist die neueste Version von Python?', 'wer ist aktuell Präsident der USA', 'Wann ist heute das Spiel von Bayern?']) assert.ok(needsLookup(q, now), q);
  for (const q of ['Was bedeutet Entropie?', 'Was heißt Rizz?', 'Wer hat die WM 1990 gewonnen?', 'Wie spät ist es?', 'Öffne Paint und male ein Haus', 'Programmiere ein Spiel mit Highscore 2026', 'Bitte schreib heute ein Gedicht, was mit Schnee', 'Hallo Soul!', 'Wie funktioniert ein Motor?', 'Welcher Tag ist heute?']) assert.ok(!needsLookup(q, now), q);
});
test('pictures from pages: numbers, file names, kinds and what another site is told', () => {
  const { wanted, fileName, PAY, SEND } = require('../src/main/tools/web'), { imageType, referer, free } = require('../src/main/browser');
  assert.deepEqual(wanted('1,3', 5), [1, 3]); assert.deepEqual(wanted('2-4', 5), [2, 3, 4]); assert.deepEqual(wanted('alle', 3), [1, 2, 3]); assert.deepEqual(wanted('9', 3), []);
  assert.ok(!/[\\/:*?"<>|]/.test(fileName('a/b:c*?"<>|.. Hund'))); assert.equal(fileName('Ein Fuchs im Schnee'), 'Ein Fuchs im Schnee'); for (const n of ['CON', 'nul']) assert.ok(!/^(con|nul)$/i.test(fileName(n)), n);
  assert.equal(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), '.jpg'); assert.equal(imageType(Buffer.from('89504e470d0a1a0a', 'hex')), '.png'); assert.ok(!imageType(Buffer.from('<!doctype html><p>Verboten</p>')));
  assert.equal(referer('https://a.de/seite?x=1#y', 'https://a.de/b.png'), 'https://a.de/seite?x=1'); assert.equal(referer('https://a.de/geheim', 'https://cdn.de/b.png'), 'https://a.de/'); assert.equal(referer('https://a.de/x', 'http://b.de/y.png'), ''); assert.equal(referer('', 'http://b.de'), '');
  for (const t of ['Jetzt kaufen', 'Zahlungspflichtig bestellen', 'Pay now']) assert.ok(PAY.test(t), t); for (const t of ['Kaufberatung', 'Weiter']) assert.ok(!PAY.test(t), t); assert.ok(SEND.test('Senden')); assert.ok(typeof free === 'function');
  for (const t of ['Speichere die Bilder von der Seite nasa.gov', 'Such mir Bilder von Füchsen', 'Lade alle Fotos von dieser Seite herunter', 'Öffne die Webseite von der Bahn']) assert.ok(packs.guessPacks(t).includes('browser'), t); assert.ok(packs.PACKS.browser.tools.includes('web_images'));
});
test('a search that only finds similar words says so', () => {
  const { missingTerm } = require('../src/main/tools/web'), hit = (title, snippet = '', url = 'https://x.de') => ({ title, snippet, url });
  assert.equal(missingTerm('Flurzelmurks Bedeutung', [hit('Murks - Wikipedia', 'Mein Leben ist ein Murks')]), 'flurzelmurks'); assert.equal(missingTerm('Flurzelmurks was ist das', [hit('Glaskörpertrübung')]), 'flurzelmurks');
  assert.equal(missingTerm('Skibidi Bedeutung slang internet', [hit('Was bedeutet Skibidi?')]), null); assert.equal(missingTerm('Fußball-WM 2026 Gewinner', [hit('Weltmeisterschaft 2026', 'Spanien')]), null, 'several words: similar hits are normal'); assert.equal(missingTerm('E-Auto Bedeutung', [hit('Das Eauto')]), null);
  assert.equal(missingTerm('Flurzelmurks Minecraft Definition', [hit('Minecraft Wiki', 'Glossary')], 'Flurzelmurks'), 'flurzelmurks', 'own guesses in the search do not hide it');
});
test('the word a question is about', () => {
  const { justAsking } = require('../src/main/agent/prompt'); assert.ok(justAsking('Was ist gerade die neueste Version von Python?')); assert.ok(justAsking('Was ist Blender?')); for (const t of ['Schreibe ein Python-Skript', 'Kannst du mir ein Spiel in Java programmieren?', 'Modelliere eine Rakete', 'Öffne auf YouTube den Kanal von Gronkh und sag mir, wie viele Abonnenten er hat.', 'Öffne Paint und male ein einfaches Haus mit Tür, Dach und Sonne.']) assert.ok(!justAsking(t), t);
  const { askedTerm } = require('../src/main/agent/facts');
  for (const [q, w] of [['Was ist ein Flurzelmurks?', 'Flurzelmurks'], ['was bedeutet das Wort „Quarkonium“?', 'Quarkonium'], ['Was heißt Rizz?', 'Rizz'], ['Hey Soul, was ist Photosynthese', 'Photosynthese'], ['Was ist die neueste Version von Python?', null], ['Wer ist Kanzler?', null], ['Was ist los mit dir?', null]]) assert.equal(askedTerm(q), w, q);
});
test('dates that stand in no source are found, correct ones are left alone', () => {
  const { unsupported } = require('../src/main/agent/facts'), turn = (found, answer, tool = 'web_search') => [{ role: 'user', content: '<kontext>\nZeit: Freitag, 1. Januar 2027 um 09:59\n</kontext>\n\nFrage?' }, { role: 'assistant', content: '', tool_calls: [{ id: 'a', function: { name: tool, arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'a', content: found }, { role: 'assistant', content: answer }], f = (a, b, t) => unsupported(turn(a, b, t), b);
  assert.deepEqual(f('Friedrich Merz ruft für 2027 zu Zuversicht auf', 'Merz ist Kanzler. Seit der Bundestagswahl 2021 ist er im Amt.'), ['2021']); assert.deepEqual(f('Seit 6. Mai 2025 ist Merz der zehnte Kanzler', 'Merz trat am 8. Dezember 2025 an und ist der 83. Bundeskanzler seit 1949.'), ['8. Dezember 2025', '1949', '83.']);
  for (const [a, b] of [['Spanien gewann 2026 in der 118. Minute', '**Spanien** siegte **2026** in der 118. Spielminute.'], ['Amtsantritt: 06.05.2025', 'Im Amt seit 6. Mai 2025.'], ['dated 2025-05-06', 'Seit dem 6. Mai 2025.'], ['nichts', 'Heute ist der 1. Januar 2027.'], ['Liste', '1. Punkt eins\n2. Punkt zwei'], ['x', 'Das kostet 1999,99 Euro oder 2.000.000 Euro. Siehe https://x.de/2019/a']]) assert.deepEqual(f(a, b), [], b);
  const two = [...turn('Archiv 2024', 'Nichts gefunden.'), ...turn('Friedrich Merz ist Kanzler', 'Er ist seit 2024 Kanzler.')]; assert.deepEqual(unsupported(two, 'Er ist seit 2024 Kanzler.'), ['2024'], 'the result of an earlier question is no proof');
  assert.deepEqual(f('nichts', 'Die Wende war 1989.', 'read_file'), [], 'only after looking something up');
});
test('loop: an answer with invented dates is written again before the user gets it', async () => {
  const reg = { definitions: () => [], get: () => ({ acts: false }), kind: () => 'research', execute: async () => ({ content: 'Friedrich Merz ist Kanzler (2027)' }) }, look = { calls: [['web_search', { query: 'Kanzler' }]] };
  const a = await script([look, { text: 'Merz, seit 2021.' }, { text: 'Merz ist Kanzler.' }]), l = loopOpts(a.url, { registry: reg }); assert.equal(await runLoop(l.o), 'Merz ist Kanzler.'); a.s.close(); assert.equal(l.events.filter((e) => e[0] === 'discard').length, 1); assert.match(a.seen[2].messages.at(-1).content, /2021/);
  const b = await script([look, { text: 'Merz, seit 2021.' }]), m = loopOpts(b.url, { registry: reg }); assert.equal(await runLoop(m.o), 'Merz, seit 2021.'); b.s.close(); assert.equal(b.seen.length, 3, 'asked once, not forever'); assert.ok(m.events.some((e) => e[0] === 'notice' && /Nicht in den gefundenen Quellen: 2021/.test(e[2])));
});
test('search hits that are not about the question do not count', async () => {
  const { fitting, keywords } = require('../src/main/tools/web'), { pastYear } = require('../src/main/agent/prompt'), hit = (title, snippet = '') => ({ title, snippet, url: 'https://x.de' }), q = 'wer hat die Fußball-WM 2026 gewonnen';
  assert.deepEqual(keywords(q), ['fußball', '2026', 'gewonnen']); assert.equal(fitting(q, [hit('wer - Wiktionary'), hit('Wer (2013) - IMDb')]), 0); assert.equal(fitting(q, [hit('wer - Wiktionary'), hit('Fußball-Weltmeisterschaft 2026', 'Weltmeister wurde Spanien')]), 1); assert.equal(fitting('Skibidi Bedeutung', [hit('Was ist Skibidi?')]), 1);
  const { SoulBrowser } = require('../src/main/browser'), b = Object.create(SoulBrowser.prototype), urls = []; let pages = [[hit('wer - Wiktionary')], [hit('Fußball-WM 2026: Spanien gewinnt')]]; Object.assign(b, { get: () => ({}), goto: async (_e, u) => { urls.push(u); }, run: async () => pages.shift() || [] });
  const r = await b.search('main', q, null, { fitting, keywords }); assert.equal(r.engine, 'Bing'); assert.equal(r.fits, true); assert.match(decodeURIComponent(urls[1]), /q=fußball 2026 gewonnen$/);
  pages = [[hit('wer - Wiktionary')], [], [hit('Wer? IMDb')]]; const p = await b.search('main', q, null, { fitting, keywords }); assert.equal(p.fits, false); assert.equal(p.results[0].title, 'wer - Wiktionary');
  assert.match(pastYear('WM 2026?', new Date('2027-01-01')), /2026 ist schon vorbei/); assert.equal(pastYear('WM 2030?', new Date('2027-01-01')), '');
});
test('a file that was asked for by name has to be written', async () => {
  const { missingFiles } = require('../src/main/agent/facts'), m = (task, calls = [], res = 'Geschrieben') => [{ role: 'user', content: task }, ...(calls.length ? [{ role: 'assistant', content: '', tool_calls: calls.map(([name, a], i) => ({ id: 'c' + i, function: { name, arguments: JSON.stringify(a) } })) }, ...calls.map((_c, i) => ({ role: 'tool', tool_call_id: 'c' + i, content: res }))] : [])], poem = 'Schreibe ein Gedicht und speichere es in C:\\Users\\x\\SOUL Projects\\gedicht.txt';
  assert.deepEqual(missingFiles(m(poem)), ['gedicht.txt']); assert.deepEqual(missingFiles(m(poem, [['write_file', { path: 'Gedicht.txt', content: 'x' }]])), []); assert.deepEqual(missingFiles(m(poem, [['write_file', { path: 'gedicht.txt' }]], 'Fehler: kein Zugriff')), ['gedicht.txt']); assert.deepEqual(missingFiles(m(poem, [['run_command', { command: 'echo x > gedicht.txt' }]])), []);
  for (const t of ['Was macht die Datei main.py?', 'Öffne den Editor und schreibe dort: Hallo Welt', 'Erkläre mir Node.js', 'Schreibe ein Gedicht', 'Lies notizen.txt und schreib mir eine Zusammenfassung', 'Mach eine Webseite wie https://x.de/index.html', 'Erstelle eine EXE aus main.py', 'Modelliere eine Rakete und speichere sie als rakete.glb']) assert.deepEqual(missingFiles(m(t)), [], t);
  const { s, url, seen } = await script([{ text: 'Fertig! Schnee fällt leis.' }, { calls: [['write_file', { path: 'gedicht.txt', content: 'Schnee fällt leis.' }]] }, { text: 'Das Gedicht steht in gedicht.txt.' }]), l = loopOpts(url); l.o.conv.messages = [{ role: 'user', content: 'Schreibe ein Gedicht in die Datei gedicht.txt' }];
  assert.equal(await runLoop(l.o), 'Das Gedicht steht in gedicht.txt.'); s.close(); assert.equal(fs.readFileSync(path.join(l.dir, 'gedicht.txt'), 'utf8'), 'Schnee fällt leis.'); assert.match(seen[1].messages.at(-1).content, /gedicht\.txt/); assert.equal(l.events.filter((e) => e[0] === 'discard').length, 1);
});
test('a picture drawn again as a whole replaces the old one, a second object next to it does not', () => {
  const { outdated } = require('../src/main/tools/pc'), b = (n, c, x0, y0, x1, y1) => ({ id: [n, c, x0, y0, x1, y1, ''].join(), x0, y0, x1, y1 }), house = (dx = 0, d = 0) => [b('rect', '139/69/19', 100 + dx + d, 150 + d, 300 + dx - d, 250 + d), b('rect', '101/67/33', 150 + dx, 200 + d, 250 + dx, 250 + d), b('polygon', '139/0/0', 100 + dx, 50 + d, 300 + dx, 150 + d), b('circle', '255/215/0', 320 + dx, 50, 380 + dx, 110)], prev = { key: 'k', boxes: house() };
  assert.equal(outdated(prev, 'k', house(0, 20)).length, 3, 'moved a little: every changed shape goes'); assert.deepEqual(outdated(prev, 'k', house(400)), [], 'a second house beside it'); assert.deepEqual(outdated(prev, 'k', [b('circle', '0/128/0', 20, 100, 90, 200), b('rect', '90/50/10', 50, 200, 60, 250), b('ellipse', '255/255/255', 40, 20, 300, 60)]), [], 'tree and cloud'); assert.deepEqual(outdated(prev, 'k', house()), []);
});
test('a save window without a file name is recognised, the same agent is started only once', () => {
  const { nameless, isSaveWindow } = require('../src/main/tools/pc'), { distinct } = require('../src/main/tools/agents'), f = (value, name = 'File name:') => [{ name: 'Save', value: '' }, { name, value }];
  assert.equal(nameless({ title: 'Save As' }, f('*.txt')), true); assert.equal(nameless({ title: 'Speichern unter' }, f('', 'Dateiname:')), true); assert.equal(nameless({ title: 'Save As' }, f('hallo.txt')), false); assert.equal(nameless({ title: 'Untitled - Notepad' }, f('*.txt')), false); assert.equal(nameless({ title: 'Save As' }, []), false); assert.equal(nameless(null, f('*')), false);
  for (const t of ['Save As', 'Speichern', 'Speichern unter', 'Save Print Output As']) assert.ok(isSaveWindow({ title: t }), t); for (const t of ['*Untitled - Notepad', 'Saved games', 'Speicherverwaltung', 'Hallo_Welt - Notepad', '']) assert.ok(!isSaveWindow({ title: t }), t);
  const a = { name: 'WinterGedicht', task: 'Schreibe ein kurzes Gedicht über den Winter in die Datei gedicht.txt im Arbeitsordner.' }, b = { name: 'wintergedicht', task: 'Schreibe ein kurzes, poetisches Gedicht über den Winter in einer Datei namens gedicht.txt im Arbeitsordner, mindestens 4 Strophen.' };
  assert.deepEqual(distinct([a, b]), [a]); assert.equal(distinct([a, { ...b, name: 'Kritiker' }]).length, 2); assert.equal(distinct([{ name: 'Texter', task: 'Schreibe die Startseite index.html für das Café' }, { name: 'Texter', task: 'Recherchiere Preise anderer Läden und lege eine Tabelle an' }]).length, 2);
});
test('every tool is described to the user in plain words', () => {
  const s = fs.readFileSync(path.join(__dirname, '../src/renderer/js/steps.js'), 'utf8'); assert.deepEqual(buildRegistry().definitions().map((d) => d.function.name).filter((n) => !new RegExp('\\b' + n + ': \\[').test(s)), []);
});

test('open: waits for the window of a slow program and says so when it is not in front', { skip: process.platform === 'win32' && 'uses a pretend Windows' }, async () => {
  const { buildRegistry } = require('../src/main/tools'), run = buildRegistry().get('open').run, real = Object.getOwnPropertyDescriptor(process, 'platform'), note = { title: 'Untitled - Notepad', process: 'notepad', pid: 1, handle: 1 }, paint = { title: 'Untitled - Paint', process: 'mspaint', pid: 2, handle: 2 };
  const ctx = (after) => { let n = 0; return { perms: { require: async () => {}, log() {} }, pcLock: { take() {} }, ui: { compact() {} }, actor: 'soul', projects: { active: () => null }, store: { get: () => ({ workspaceDir: '/tmp' }) }, signal: new AbortController().signal, pc: { call: async (m) => (m === 'active' ? (++n > after ? paint : note) : 'Gestartet: C:\\Windows\\system32\\mspaint.exe') } }; };
  Object.defineProperty(process, 'platform', { ...real, value: 'win32' }); try { const [a, b] = await Promise.all([run({ target: 'paint' }, ctx(3)), run({ target: 'paint' }, ctx(99))]); assert.match(a.text, /Aktives Fenster jetzt: "Untitled - Paint"[\s\S]*draw/); assert.match(b.text, /noch nicht vorn[\s\S]*Notepad/); } finally { Object.defineProperty(process, 'platform', real); }
});
test('write_file refuses pictures and other files that are no text', async () => {
  const { buildRegistry } = require('../src/main/tools'), run = buildRegistry().get('write_file').run, ctx = { perms: { checkPath: async (p) => '/tmp/' + p }, projects: { active: () => null }, store: { get: () => ({ workspaceDir: '/tmp' }) } }; await assert.rejects(run({ path: 'a.png', content: '' }, ctx), /pixel_image/); await assert.rejects(run({ path: 'a.jar', content: 'x' }, ctx), /kein Text/);
});
test('a passage that is not found: says when the change is already there, else shows the similar place', () => {
  const { swap } = require('../src/main/tools/files'), src = 'import a.Item;\nimport a.Level;\n\nclass Schwert {\n  int schaden = 7;\n  void treffer(Ziel ziel) {\n    ziel.brennen(5);\n  }\n}\n', why = (o, n) => { try { swap(src, { old_text: o, new_text: n }, 'fehlt.'); } catch (e) { return e.message; } return 'gefunden'; };
  assert.match(why('import a.Item;\nimport a.Entity;\nimport a.Level;\n\nclass Schwert {', 'import a.Item;\nimport a.Level;\n\nclass Schwert {'), /^fehlt\. Aber genau dein new_text steht schon in der Datei, ab Zeile 1\./);
  const t = why('void treffer(Gegner ziel) {\n  ziel.brennen(9);', 'x'); assert.match(t, /^fehlt\. Am ähnlichsten ist die Stelle ab Zeile \d/); assert.match(t, /void treffer\(Ziel ziel\) \{\n {4}ziel\.brennen\(5\);/);
  assert.equal(why('ganz etwas anderes hier', 'neu'), 'fehlt.'); assert.equal(why('}}', '}'), 'fehlt.');
});
// ------------------------------------------------------------------ building again after changes, and no „done“ after a failed build
function building(url, results, extra) { const l = loopOpts(url, extra), reg = l.o.registry, real = reg.execute.bind(reg); let n = 0; l.built = () => n; l.o.registry = new Proxy(reg, { get: (t, k) => (k === 'execute' ? async (c, x) => { if (c.name !== 'java_build') return real(c, x); const r = results[Math.min(n++, results.length - 1)]; return { content: r, summary: r, isError: /fehlgeschlagen/.test(r) }; } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) }); return l; }
/** The server is closed in any case: left open, a failed test would never end. */
const play = async (srv, l) => { try { return await runLoop(l.o); } finally { srv.s.close(); } };
const BUILD = ['java_build', { task: 'build' }], put = (v) => ['write_file', { path: 'A.java', content: `class A { int x = ${v}; }` }];
test('loop: after a change the same build may run again, as often as needed; without a change it may not', async () => {
  const t = [1, 2, 3, 4, 5].flatMap((i) => [{ calls: [BUILD] }, { calls: [put(i)] }]), a = await script([...t, { calls: [BUILD] }, { text: 'Fertig, die JAR ist gebaut.' }]), l = building(a.url, ['Bauen fehlgeschlagen.\nA', 'Bauen fehlgeschlagen.\nB', 'Bauen fehlgeschlagen.\nC', 'Bauen fehlgeschlagen.\nD', 'Bauen fehlgeschlagen.\nE', 'Bauen erfolgreich.']); assert.equal(await play(a, l), 'Fertig, die JAR ist gebaut.'); assert.equal(l.built(), 6);
  const b = await script([{ calls: [put(1)] }, { calls: [BUILD] }, { calls: [BUILD] }, { calls: [BUILD] }, { text: 'Der Bau ist fehlgeschlagen.' }]), k = building(b.url, ['Bauen fehlgeschlagen.\nA']); await play(b, k); assert.equal(k.built(), 2); assert.match(b.seen[4].messages.at(-1).content, /schon mehrfach/);
  const c = await script([{ calls: [put(1)] }, ...[1, 2, 3].flatMap(() => [{ calls: [BUILD] }, { calls: [put(1)] }]), { text: 'Der Bau ist fehlgeschlagen.' }]), m = building(c.url, ['Bauen fehlgeschlagen.\nA']); await play(c, m); assert.equal(m.built(), 2, 'the same content written again is no change'); assert.ok(c.seen.some((s) => /Unverändert, genau dieser Inhalt/.test(s.messages.at(-1).content)));
});
test('loop: „the JAR is ready“ after a failed build never reaches the user unchecked', async () => {
  const lie = { text: 'Die JAR wurde erfolgreich gebaut.\n\nNoch fehlt:\n- die Texturen' }, a = await script([{ calls: [BUILD] }, lie, { calls: [put(1)] }, lie, { calls: [BUILD] }, { text: 'Fertig, die JAR ist gebaut.' }]), l = building(a.url, ['Bauen fehlgeschlagen.\n1 Fehler im Code: A.java:3', 'Bauen erfolgreich.']); assert.equal(await play(a, l), 'Fertig, die JAR ist gebaut.');
  assert.match(a.seen[2].messages.at(-1).content, /Der letzte Bau ist fehlgeschlagen[\s\S]*A\.java:3/); assert.match(a.seen[4].messages.at(-1).content, /nicht noch einmal gebaut\. Rufe jetzt java_build auf/); assert.equal(l.events.filter((e) => e[0] === 'discard').length, 2); assert.ok(!l.events.some((e) => e[0] === 'notice'));
  const b = await script([{ calls: [BUILD] }, lie]), k = building(b.url, ['Bauen fehlgeschlagen.\nA']); await play(b, k); assert.equal(b.seen.length, 4); assert.ok(k.events.some((e) => e[0] === 'notice' && /eine fertige Datei mit diesem Stand gibt es nicht/.test(e[2])), 'if the model insists, the program says it');
  const c = await script([{ calls: [BUILD] }, { text: 'Die Mod lässt sich noch nicht bauen, es hängt an A.java.' }]), m = building(c.url, ['Bauen fehlgeschlagen.\nA']); await play(c, m); assert.equal(c.seen.length, 2, 'an honest answer is left alone');
  const d = await script([{ calls: [BUILD] }, { text: 'Fertig.' }, { calls: [put(2)] }, { text: 'Fertig.' }, { calls: [BUILD] }, { text: 'Fertig!' }]), o = building(d.url, ['Bauen erfolgreich.\n\nIn den Ressourcen fehlt noch etwas, das beim Bauen nicht auffällt:\n- Die Klasse B wird nirgends benutzt\n', 'Bauen erfolgreich.']); assert.equal(await play(d, o), 'Fertig!'); assert.match(d.seen[2].messages.at(-1).content, /im Spiel würde noch etwas fehlen[\s\S]*Klasse B/); assert.match(d.seen[4].messages.at(-1).content, /veraltet/);
});
test('loop: the same errors again after a change are named as such, and that does not go on forever', async () => {
  const a = await script([...Array.from({ length: 20 }, (_, i) => [{ calls: [BUILD] }, { calls: [put(i)] }]).flat(), { text: 'Der Bau ist fehlgeschlagen.' }]), l = building(a.url, ['Bauen fehlgeschlagen.\nA']); await play(a, l); assert.match(a.seen[3].messages.at(-1).content, /genau dieselben Fehler wie beim letzten Bau/); assert.ok(l.built() >= 5 && l.built() <= 12, String(l.built()));
});
test('honest: admits a failed build, and no sentence says the opposite', () => {
  const { honest } = require('../src/main/agent/proof');
  for (const t of ['Der Bau ist fehlgeschlagen: BlockItem erwartet einen Block.', 'Die Mod ist noch nicht fertig. Es gibt noch 2 Fehler.', 'Ich habe es nicht geschafft, die JAR zu bauen.\nFertig sind die Klassen.', 'Die Mod lässt sich leider noch nicht bauen.', 'Die JAR wurde nicht erfolgreich gebaut.', 'The build failed, it is not ready yet.']) assert.ok(honest(t), t);
  for (const t of ['Die JAR wurde erfolgreich gebaut (`rubin-1.0.jar`).\nNoch fehlt:\n- die Klasse', 'Die Mod ist gebaut, die Texturen sind noch nicht fertig.', 'Alle Dateien wurden erfolgreich übersetzt.', 'Die JAR liegt in build/libs.', 'Hier ist deine Mod.', 'The mod was built successfully.']) assert.ok(!honest(t), t);
});
test('self-check: a finding that says all is done is no error, a real one stays', () => {
  const { verdict } = require('../src/main/agent/review'), v = (befund, urteil = 'fehler') => verdict(JSON.stringify({ befund, urteil }));
  assert.equal(v('Der Auftrag wurde erfolgreich ausgeführt: Die JAR-Datei wurde erstellt. Das Protokoll zeigt jedoch Inkonsistenzen bei den Pfaden.'), null); assert.equal(v('Alles stimmt.'), null); assert.equal(v('Zeile 3 ist falsch.', 'kleinigkeit'), null);
  for (const t of ['Die Summe ist falsch, richtig ist 12.', 'Der Auftrag wurde nicht vollständig erfüllt: Die Datei b.txt fehlt.', 'Das Ergebnis ist korrekt berechnet, aber die Ausgabe zeigt 11 statt 12.', 'Die Aufgabe ist nur teilweise richtig gelöst.']) assert.equal(v(t), t);
});
// ------------------------------------------------------------------ a command that opens a window must not hold Soul up
test('run_command: a program left running does not hold up the command, neither do time limit and stop', async () => {
  const d = tmp(), f = path.join(d, 'fenster.js'), reg = buildRegistry(), { p } = perms({ permissions: P.ACCESS.full, access: 'full' }, async () => true); fs.writeFileSync(f, "console.log('offen'); require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 12000)'], { stdio: 'inherit', detached: true }).unref();\n");
  const go = (command, ac = new AbortController(), timeout_sec = 60) => { const t0 = Date.now(); return reg.execute({ name: 'run_command', input: { command, cwd: d, timeout_sec } }, { perms: p, conv: {}, signal: ac.signal, progress() {}, emit() {}, projects: { active: () => ({ path: d }) }, store: { get: () => ({ workspaceDir: d }) } }).then((r) => ({ ...r, ms: Date.now() - t0 })); };
  const ac = new AbortController(); setTimeout(() => ac.abort(), 1500); const [a, b, c] = await Promise.all([go('node fenster.js'), go('node -e "setTimeout(()=>{},20000)"', ac), go('node -e "console.log(7)"')]);
  assert.ok(a.ms < 9000, 'took ' + a.ms); assert.match(a.content, /offen[\s\S]*läuft weiter/); assert.ok(b.ms < 9000, 'stopped after ' + b.ms); assert.match(b.content, /Abgebrochen/); assert.match(c.content, /Exit-Code: 0\n7/); assert.doesNotMatch(c.content, /läuft weiter/);
});
test('stopping works even when a tool does not react to it', async () => {
  const { stoppable } = require('../src/main/tools/index'), ac = new AbortController(); setTimeout(() => ac.abort(), 30); const t0 = Date.now(); await assert.rejects(stoppable(new Promise(() => {}), ac.signal, 100), /Abgebrochen/); assert.ok(Date.now() - t0 < 2000);
  assert.equal(await stoppable(Promise.resolve(5), new AbortController().signal), 5); await assert.rejects(stoppable(Promise.reject(new Error('x')), new AbortController().signal), /x/);
});
test('a file that is not there: plain words and where one of that name lies', async () => {
  const d = tmp(), reg = buildRegistry(), { p } = perms({ permissions: P.ACCESS.full, access: 'full' }, async () => true), ctx = { perms: p, conv: {}, signal: new AbortController().signal, progress() {}, emit() {}, recordChange() {}, projects: { active: () => ({ path: d }), touch() {} }, store: { get: () => ({ workspaceDir: d }) } };
  for (const f of ['src/main/resources/fabric.mod.json', 'node_modules/x/fabric.mod.json']) { fs.mkdirSync(path.join(d, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(d, f), '{}'); }
  const a = await reg.execute({ name: 'read_file', input: { path: 'fabric.mod.json' } }, ctx); assert.ok(a.isError); assert.match(a.content, /gibt es nicht\. Eine mit diesem Namen liegt hier: src\/main\/resources\/fabric\.mod\.json$/);
  const b = await reg.execute({ name: 'edit_file', input: { path: 'weg.txt', old_text: 'a', new_text: 'b' } }, ctx); assert.ok(b.isError); assert.match(b.content, /weg\.txt gibt es nicht\.$/); assert.doesNotMatch(a.content + b.content, /ENOENT/);
});
test('a failed gradlew command points to the tool that brings Java along', async () => {
  const d = tmp(), reg = buildRegistry(), { p } = perms({ permissions: P.ACCESS.full, access: 'full' }, async () => true), ctx = { perms: p, conv: {}, signal: new AbortController().signal, progress() {}, emit() {}, projects: { active: () => ({ path: d }) }, store: { get: () => ({ workspaceDir: d }) } }, run = (command) => reg.execute({ name: 'run_command', input: { command, cwd: d } }, ctx).then((r) => r.content);
  assert.match(await run('./gradlew build'), /Nimm dafür java_build/); assert.doesNotMatch(await run('node -e "process.exit(2)"'), /java_build/);
});
test('summarising: without a graphics card the notes and the kept part are shorter, the system prompt stays the same', async () => {
  const { summarize } = require('../src/main/agent/loop'), H = require('../src/main/agent/history'), asked = []; const srv = await listen((q, res) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { if (!b) return res.end(); /* a leftover request of an earlier test on a reused port */ asked.push(JSON.parse(b)); res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: 'Die Mod baut.' } }] }) + '\n\ndata: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n'); }); });
  const go = async (fast) => { const conv = { system: 'S', messages: [{ role: 'user', content: 'Baue die Mod' }, ...Array.from({ length: 20 }, (_, i) => [{ role: 'assistant', content: 'Schritt ' + i }, { role: 'user', content: 'x'.repeat(600) }]).flat()] }; await summarize({ conv, signal: new AbortController().signal, sink: { notice() {} } }, { url: srv.url, key: 'k', ctx: 32768, slots: 1, fast }, 1000); return conv; };
  try { const slow = await go(false), quick = await go(true); assert.match(asked[0].messages[0].content, /Höchstens 250 Wörter/); assert.match(asked[1].messages[0].content, /Höchstens 500 Wörter/); assert.equal(slow.system, 'S'); assert.match(slow.messages[0].content, /Die Mod baut\.[\s\S]*Aktueller Auftrag des Nutzers/); assert.ok(H.estimate(slow.messages) < 1400 && quick.messages.length === slow.messages.length); } finally { srv.s.close(); }
});
test('the engine keeps the main conversation in its memory while something else is asked', () => { const s = fs.readFileSync(path.join(__dirname, '../src/main/brain/engine.js'), 'utf8'); assert.match(s, /'--no-cache-idle-slots'/); assert.match(s, /'--checkpoint-min-step', '1536'/); });
test('a brain that repeats itself is sent to the tool that the last error named', async () => {
  const mk = { calls: [['run_command', { command: 'mkdir -p t' }]] }, ran = [], reg = () => { const r = buildRegistry(); return new Proxy(r, { get: (t, k) => (k === 'execute' ? async (c) => { ran.push(c.name); return c.name === 'write_file' ? { content: 'Fehler: .png ist kein Text. Texturen malst du mit pixel_image, zum Beispiel {"path":"t/a.png"}.', isError: true } : { content: 'ok', isError: false }; } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) }); };
  const a = await script([{ calls: [['write_file', { path: 't/a.png', content: 'x' }]] }, mk, mk, mk, mk, { calls: [['pixel_image', { path: 't/a.png', shapes: [] }]] }, { text: 'Die Textur ist gemalt.' }]), l = loopOpts(a.url, { registry: reg() }); l.o.conv.packs = new Set(['java']); assert.equal(await runLoop(l.o), 'Die Textur ist gemalt.'); a.s.close();
  assert.equal(a.seen[5].tool_choice.function.name, 'pixel_image'); assert.match(a.seen[5].messages.at(-1).content, /Rufe jetzt pixel_image auf: \.png ist kein Text/); assert.ok(a.seen.filter((x) => x.tool_choice).length === 1 && ran.at(-1) === 'pixel_image'); assert.ok(l.o.conv.messages.some((m) => m.role === 'tool' && /Rufe stattdessen jetzt pixel_image auf/.test(m.content)));
});
test('what the finished build still lacks is told to the user by the program, unless something was changed since', () => {
  const { Proof } = require('../src/main/agent/proof'), p = new Proof(), text = 'Bauen erfolgreich (1 s).\n\nIn den Ressourcen fehlt noch etwas, das beim Bauen nicht auffällt:\n- a.json: Textur fehlt.\n- "b" hat keinen Namen.'; p.add('java_build', {}, { isError: false }, text, false);
  assert.match(p.rest, /noch etwas fehlen \(2 Punkte\): a\.json: Textur fehlt\. · "b" hat keinen Namen\./); p.problem('Fertig.', false); assert.match(p.rest, /2 Punkte/, 'auch nachdem das Gehirn es gesagt bekam'); p.add('write_file', { path: 'a.json' }, { isError: false }, '', true); assert.equal(p.rest, '');
  p.add('java_build', {}, { isError: false }, 'Bauen erfolgreich (1 s).', false); assert.equal(p.rest, '');
});
test('nobody agrees to the Minecraft EULA for the user, not even with full access', async () => {
  const asked = []; let yes = false; const { p, dir } = perms({ access: 'full', permissions: { ...P.ACCESS.full } }, async (r) => { asked.push(r); return yes; });
  await assert.rejects(p.checkPath(path.join(dir, 'run/eula.txt'), 'write'), /Minecraft-EULA/); await assert.rejects(p.requireCommand('echo eula=true > run/eula.txt'), /Minecraft-EULA/); await assert.rejects(p.require('terminal', { title: 'Testserver', consent: true }), /Testserver/);
  assert.equal(asked.length, 3); assert.ok(asked.every((r) => r.critical && !r.allowRemember)); assert.match(asked[0].detail, /aka\.ms\/MinecraftEULA/);
  await p.checkPath(path.join(dir, 'run/eula.txt'), 'read'); await p.requireCommand('echo ok'); await p.checkPath(path.join(dir, 'a.txt'), 'write'); assert.equal(asked.length, 3, 'sonst fragt Vollzugriff nicht'); yes = true; await p.checkPath(path.join(dir, 'run/eula.txt'), 'write');
  const src = fs.readFileSync(path.join(__dirname, '../src/main/tools/java.js'), 'utf8'); assert.match(src, /Minecraft-Server zum Testen starten'[^;]*consent: true \}\); await fsp\.mkdir/, 'erst die Frage, dann die Datei');
});
test('without a graphics card the notes are written inside the conversation, so nothing has to be read again', async () => {
  const { summarize } = require('../src/main/agent/loop'), long = 'Notiz: Die Mod baut, offen ist der Name von rubin_schwert in der Sprachdatei en_us.json und de_de.json.', go = async (answers, room = true) => {
    const a = await script(answers), l = loopOpts(a.url), conv = { system: 'SYSTEM', packs: new Set(['java']), messages: [{ role: 'user', content: 'Baue die Mod' }, ...Array.from({ length: 20 }, (_, i) => [{ role: 'assistant', content: 'Schritt ' + i, tool_calls: [{ id: 'c' + i, type: 'function', function: { name: 'read_file', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'c' + i, content: 'x'.repeat(600) }]).flat()] }, before = JSON.parse(JSON.stringify(conv.messages));
    const o = { ...l.o, conv, sink: { notice() {} } }; await summarize(o, { url: a.url, key: 'k', ctx: 32768, slots: 1, fast: false }, 1000, room); return { a, conv, before, o };
  };
  const one = await go([{ text: long }]), first = one.conv.messages[0].content, asked = one.a.seen.length; await summarize(one.o, { url: one.a.url, key: 'k', ctx: 32768, slots: 1, fast: false }, 300, true); one.a.s.close(); assert.equal(asked, 1); const q = one.a.seen[0]; assert.equal(q.messages[0].content, 'SYSTEM'); assert.deepEqual(q.messages.slice(1, -1), one.before, 'derselbe Anfang wie beim letzten Schritt'); assert.ok(q.tools.some((t) => t.function.name === 'java_build') && !q.tool_choice); assert.match(q.messages.at(-1).content, /^<tool_response>\n\[System\][\s\S]*Arbeitsnotizen[\s\S]*<\/tool_response>$/); assert.match(first, /offen ist der Name[\s\S]*Aktueller Auftrag des Nutzers:\nBaue die Mod$/);
  const again = one.conv.messages[0].content; assert.equal((again.match(/bisheriger_verlauf>/g) || []).length, 2, 'nicht verschachtelt'); assert.match(again, /Nutzers:\nBaue die Mod$/);
  const two = await go([{ calls: [['run_command', { command: 'dir' }]] }, { text: long }]); two.a.s.close(); assert.equal(two.a.seen.length, 2); assert.match(two.a.seen[1].messages[0].content, /^Du schreibst Arbeitsnotizen/); assert.match(two.conv.messages[0].content, /offen ist der Name/); // called a tool instead: then the old way
});
test('self-check: what the compiler has just accepted does not „not exist“', () => {
  const { refuted } = require('../src/main/agent/review'); let n = 0; const call = (name, a, out) => { const id = 'c' + n++; return [{ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(a) } }] }, { role: 'tool', tool_call_id: id, content: out }]; };
  const edit = call('edit_file', { path: 'src/main/java/a/S.java', new_text: 'target.igniteForSeconds(5f); register("rubin_axt", p);' }, 'Bearbeitet'), ok = call('java_build', { task: 'build' }, 'Bauen erfolgreich (1 s).'), bad = call('java_build', {}, 'Bauen fehlgeschlagen'), f = 'Die Mod wurde gebaut, aber `S.java` verwendet `target.igniteForSeconds(5f)` – laut Minecraft-Lookup existiert diese Methode in Version 26.4 nicht (es gibt nur `igniteForTicks(int numberOfTicks)`).';
  assert.ok(refuted(f, [...edit, ...ok])); assert.ok(!refuted(f, [...edit, ...bad])); assert.ok(!refuted(f, [...ok, ...edit]), 'nach dem Bauen geändert');
  assert.ok(!refuted('Die Methode `setOnFire` gibt es nicht.', [...edit, ...ok]), 'steht nicht im Code'); assert.ok(!refuted('Die Textur für `rubin_axt` existiert nicht.', [...edit, ...ok]), 'das merkt der Compiler nicht'); assert.ok(!refuted('Die Methode `igniteForSeconds` bekommt 5 statt 8 Sekunden.', [...edit, ...ok]));
});
