'use strict';
// Soul Code (workspace, terminal, approvals, rewind) and the Java/Minecraft helpers, without network and without a window.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const P = require('../src/main/permissions');
const commands = require('../src/main/code/commands');
const { Terminal } = require('../src/main/code/terminal');
const { CodeSpace, HARMLESS } = require('../src/main/code/space');
const { buildRegistry } = require('../src/main/tools');
const project = require('../src/main/java/project');
const { checkResources } = require('../src/main/java/check');
const J = require('../src/main/tools/java');

const WIN = process.platform === 'win32', tmp = (n = 'soulspace-') => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), n)));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('nicht eingetreten: ' + fn); await new Promise((r) => setTimeout(r, 15)); } };

/** A model server that plays back turns; what it was sent is kept in "seen". */
function model(turns) {
  const seen = []; return new Promise((ok) => {
    const s = http.createServer(async (q, r) => {
      let b = ''; for await (const c of q) b += c; if (!q.url.includes('chat')) return r.end('{"status":"ok"}'); const body = JSON.parse(b); r.writeHead(200, { 'content-type': 'text/event-stream' }); const ev = (d, f) => r.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: d, finish_reason: f || null }] }) + '\n\n'); if (body.max_tokens < 5) { ev({ content: '.' }, 'length'); return r.end('data: [DONE]\n\n'); }
      seen.push(body); const t = turns[Math.min(seen.length - 1, turns.length - 1)]; if (t.wait) await t.wait(); if (t.text) ev({ content: t.text }); (t.calls || []).forEach(([name, args], i) => ev({ tool_calls: [{ index: i, id: `k${seen.length}_${i}`, function: { name, arguments: JSON.stringify(args) } }] })); ev({}, t.calls ? 'tool_calls' : 'stop'); r.end('data: ' + JSON.stringify({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } }) + '\n\ndata: [DONE]\n\n');
    }); s.listen(0, '127.0.0.1', () => ok({ seen, url: 'http://127.0.0.1:' + s.address().port, close: () => { s.closeAllConnections(); s.close(); } }));
  });
}
/** All of Soul's services without a window; "answer" decides the questions. */
async function soul(turns, { answer = () => true, mode = 'edit' } = {}) {
  const m = await model(turns); process.env.SOUL_ENGINE_URL = m.url; const { createServices } = require('../src/main/services'), dir = tmp(), asked = [], events = [], trashed = [];
  const svc = createServices({ dataDir: path.join(dir, 'daten'), docsDir: path.join(dir, 'dokumente'), skillsDir: path.join(__dirname, '..', 'skills'), emit: (ch, p) => events.push([ch, p]), confirm: async (r) => { asked.push(r); return answer(r); }, shell: { trashItem: async (p) => { trashed.push(p); fs.rmSync(p, { recursive: true }); } }, compact() {}, isCompact: () => false });
  const folder = path.join(dir, 'projekt'); fs.mkdirSync(folder); fs.writeFileSync(path.join(folder, 'a.js'), 'const x = 1;\n'); svc.store.update({ code: { recent: [], mode }, brain: { ...svc.store.get().brain, thinking: 'off' } });
  const file = (n) => path.join(folder, n), read = (n) => fs.readFileSync(file(n), 'utf8'); return { svc, m, folder, file, read, asked, events, trashed, code: svc.code, idle: () => until(() => !svc.agent.busy), end: () => { try { svc.shutdown(); } catch {} m.close(); delete process.env.SOUL_ENGINE_URL; } };
}
/** One task from the window to the end, the same way the window sends it. */
async function task(s, text, atts) { const p = await s.code.prepare(text, atts); await s.svc.agent.send(s.svc.conv, p.task, p.atts, { shown: text, planMode: p.plan || s.svc.conv.mode === 'plan' }); await s.idle(); }

test('a folder is opened only after the user trusts it, and never a whole drive', async () => {
  let yes = false; const s = await soul([{ text: 'ok' }], { answer: () => yes }); try {
    await assert.rejects(s.code.open(s.folder), /nicht geöffnet/); assert.equal(s.code.folder, null); await assert.rejects(s.code.open(path.parse(s.folder).root), /zu viel/); await assert.rejects(s.code.open(os.homedir()), /zu viel/); await assert.rejects(s.code.open(s.file('gibtesnicht')), /gibt es nicht/);
    yes = true; const st = await s.code.open(s.folder); assert.equal(st.name, 'projekt'); assert.equal(st.git.repo, false); assert.equal(s.svc.conv.kind, 'code'); const n = s.asked.length; await s.code.open(s.folder); assert.equal(s.asked.length, n, 'asked once'); assert.ok(!s.svc.code.leave().kind); assert.equal((await s.code.enter()).folder, s.folder);
  } finally { s.end(); }
});
test('files outside the folder and secrets stay out of reach, also through links', async () => {
  const s = await soul([{ text: 'ok' }]); try {
    await s.code.open(s.folder); for (const p of ['../geheim.txt', path.join(path.dirname(s.folder), 'x'), 'a/../../x']) { await assert.rejects(async () => s.code.read(p), /außerhalb/); await assert.rejects(async () => s.code.save(p, 'x'), /außerhalb/); }
    const out = path.join(path.dirname(s.folder), 'draussen'); fs.mkdirSync(out); fs.writeFileSync(path.join(out, 'x.txt'), 'privat'); fs.symlinkSync(out, s.file('link'), 'junction'); await assert.rejects(async () => s.code.read('link/x.txt'), /außerhalb/); await assert.rejects(async () => s.code.make('link/neu.txt'), /außerhalb/);
    fs.writeFileSync(s.file('.env'), 'PASSWORT=1'); const e = await s.code.read('.env'); assert.ok(e.secret && !('text' in e)); await assert.rejects(s.code.save('.env', 'x')); assert.equal((await s.code.prepare('lies @.env @a.js')).atts.map((a) => a.name).join(), 'a.js'); assert.equal((await s.code.search('PASSWORT')).length, 0);
  } finally { s.end(); }
});
test('tree, editor, search: what the window shows is what is on the disk', async () => {
  const s = await soul([{ text: 'ok' }]); try {
    await s.code.open(s.folder); await s.code.make('src/main/UserController.java'); await s.code.make('leer', true); await assert.rejects(s.code.make('a.js'), /gibt es schon/); assert.deepEqual((await s.code.tree('')).map((e) => e.name + (e.dir ? '/' : '')), ['leer/', 'src/', 'a.js']);
    const f = await s.code.read('a.js'); assert.equal(f.text, 'const x = 1;\n'); const r = await s.code.save('a.js', 'const x = 2;\n', f.mtime); assert.ok(r.mtime); fs.writeFileSync(s.file('a.js'), 'von außen'); fs.utimesSync(s.file('a.js'), new Date(), new Date(Date.now() + 5000)); assert.deepEqual(await s.code.save('a.js', 'meins', r.mtime), { conflict: true }); assert.equal(s.read('a.js'), 'von außen');
    assert.equal((await s.code.find('usrctl'))[0], 'src/main/UserController.java'); assert.equal((await s.code.find('a.js'))[0], 'a.js'); assert.deepEqual(await s.code.search('AUSSEN'.toLowerCase().replace('ss', 'ß')), [{ rel: 'a.js', line: 1, text: 'von außen' }]);
    await s.code.rename('a.js', 'b.js'); assert.equal(s.read('b.js'), 'von außen'); await assert.rejects(s.code.rename('b.js', 'src'), /gibt es schon/); await s.code.trash('b.js'); assert.equal(s.trashed.length, 1); await assert.rejects(s.code.trash('.'), /bleibt/);
  } finally { s.end(); }
});
test('a whole task: change, list of changes, put back, rewind to an earlier message', async () => {
  const s = await soul([{ calls: [['read_file', { path: 'a.js' }], ['edit_file', { path: 'a.js', old_text: '1', new_text: '2' }]] }, { calls: [['write_file', { path: 'neu.js', content: 'eins\nzwei\n' }], ['read_file', { path: 'neu.js' }]] }, { text: 'Fertig.' }]); try {
    await s.code.open(s.folder); await task(s, 'Ändere x auf 2'); assert.equal(s.read('a.js'), 'const x = 2;\n'); assert.equal(s.asked.filter((a) => a.kind === 'edit').length, 0);
    const c = await s.code.changes(); assert.deepEqual(c.files.map((f) => [f.rel, f.status, f.added, f.removed]), [['a.js', 'geändert', 1, 1], ['neu.js', 'neu', 2, 0]]); assert.ok(c.files[0].hunks[0].lines.some(([t, l]) => t === '+' && l === 'const x = 2;'));
    assert.match(s.m.seen[0].messages[0].content, /projekt/); const tools = s.m.seen[0].tools.map((t) => t.function.name); for (const t of ['edit_file', 'run_command', 'grep_search', 'todo_write']) assert.ok(tools.includes(t), t + ' fehlt'); assert.ok(!tools.includes('java_build'), 'no Java tools in a JavaScript project'); assert.ok(!tools.includes('project_open'));
    assert.equal(await s.code.revert('neu.js'), 'removed'); assert.ok(!fs.existsSync(s.file('neu.js'))); const p = s.code.points(); assert.equal(p.length, 1); assert.equal(p[0].files, 2); assert.equal(p[0].chat, true);
    const r = await s.code.rewind(p[0].turnId); assert.equal(r.restored, 1); assert.equal(r.text, 'Ändere x auf 2'); assert.equal(s.read('a.js'), 'const x = 1;\n'); assert.equal(s.svc.conv.messages.length, 0); assert.equal(s.code.points().length, 0);
  } finally { s.end(); }
});
test('"ask first": every change is shown, a refusal with a reason reaches the brain, "always" switches the mode', async () => {
  const s = await soul([{ calls: [['write_file', { path: 'n.txt', content: 'eins' }]] }, { calls: [['write_file', { path: 'n.txt', content: 'zwei' }]] }, { calls: [['write_file', { path: 'm.txt', content: 'drei' }]] }, { text: 'Fertig.' }], { mode: 'ask', answer: (r) => { if (r.kind !== 'edit') return true; if (/eins/.test(JSON.stringify(r.diff))) { r.said = 'lieber zwei'; return false; } return 'remember'; } }); try {
    await s.code.open(s.folder); await task(s, 'Schreibe n.txt'); const edits = s.asked.filter((a) => a.kind === 'edit'); assert.equal(edits.length, 2); assert.equal(edits[0].title, 'n.txt anlegen'); assert.match(JSON.stringify(s.m.seen[1].messages), /lieber zwei/); assert.equal(s.read('n.txt'), 'zwei'); assert.equal(s.read('m.txt'), 'drei'); assert.equal(s.svc.conv.mode, 'edit'); assert.ok(s.events.some(([c, p]) => c === 'code-mode' && p === 'edit'));
  } finally { s.end(); }
});
test('"ask first" also covers commands and deleting; looking around needs no question', async () => {
  const s = await soul([{ calls: [['run_command', { command: 'git status' }]] }, { calls: [['run_command', { command: 'node -e "require(\'fs\').writeFileSync(\'weg.txt\',\'1\')"' }]] }, { calls: [['delete_path', { path: 'a.js' }]] }, { text: 'Gut.' }], { mode: 'ask', answer: (r) => /vertrauen/.test(r.title) }); try {
    await s.code.open(s.folder); await task(s, 'Räume auf'); const q = s.asked.slice(1); assert.equal(q.length, 2, q.map((x) => x.title).join()); assert.ok(!fs.existsSync(s.file('weg.txt'))); assert.ok(fs.existsSync(s.file('a.js'))); assert.equal(s.trashed.length, 0);
  } finally { s.end(); }
  for (const c of ['git status', 'git diff HEAD~1', 'ls -la src', 'node --version', 'git branch -vv', 'git show HEAD:a.js', 'git log --oneline -5']) assert.ok(HARMLESS.test(c), c); for (const c of ['git status; rm -rf .', 'git diff > x', 'ls $(rm x)', 'ls `rm x`', 'git push', 'git log && x', 'node x.js', 'git diff | sh', 'git branch\nrm x', 'git branch -D main', 'git branch neu', 'git diff --output=a.js', 'git log -p --output a.js', 'git diff --ext-diff', 'dir & del x']) assert.ok(!HARMLESS.test(c), c);
});
test('messages sent while Soul works are read at the next step', async () => {
  let go; const gate = new Promise((r) => { go = r; }); const s = await soul([{ wait: () => gate, calls: [['list_files', {}]] }, { text: 'Beides erledigt.' }]); try {
    await s.code.open(s.folder); const run = task(s, 'Erste Aufgabe'); await until(() => s.m.seen.length === 1); s.svc.agent.enqueue('und noch das'); go(); await run; assert.match(JSON.stringify(s.m.seen[1].messages), /und noch das/); assert.ok(s.events.some(([c, e]) => c === 'agent' && e.type === 'queue' && (e.read || []).includes('und noch das')));
  } finally { s.end(); }
});
test('changes since the last commit, with and without git', async () => {
  const s = await soul([{ text: 'ok' }]); try {
    await s.code.open(s.folder); assert.deepEqual(await s.code.changes('git'), { source: 'git', files: [], repo: false }); const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...a], { cwd: s.folder }); git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'eins');
    fs.writeFileSync(s.file('a.js'), 'const x = 3;\n'); fs.writeFileSync(s.file('ä neu.txt'), 'x\n'); const c = await s.code.changes('git'); assert.deepEqual(c.files.map((f) => [f.rel, f.status]).sort(), [['a.js', 'geändert'], ['ä neu.txt', 'neu']]); const g = await s.code.git(); assert.equal(g.branch, 'main'); assert.equal(g.changed, 2);
  } finally { s.end(); }
});
test('slash commands: built in, own ones, missing details', async () => {
  const d = tmp(); fs.mkdirSync(path.join(d, '.soul', 'commands'), { recursive: true }); fs.writeFileSync(path.join(d, '.soul', 'commands', 'release.md'), '---\ndescription: Neue Fassung\nargument-hint: Version\n---\nBaue Version $1 für $2. Alles: $ARGUMENTS'); fs.writeFileSync(path.join(d, '.soul', 'commands', 'review.md'), 'darf das eingebaute nicht ersetzen');
  assert.equal(commands.expand('/release 1.2 "Windows 11"', d).prompt, 'Baue Version 1.2 für Windows 11. Alles: 1.2 "Windows 11"'); assert.ok(commands.list(d).some((c) => c.name === 'release' && c.own && c.arg === 'Version')); assert.match(commands.expand('/review nur $& die Anmeldung', d).prompt, /Beachte dabei: nur \$& die Anmeldung$/); assert.equal(commands.expand('/fix', d).needs, 'Fehler'); assert.equal(commands.expand('/gibtesnicht', d).unknown, 'gibtesnicht'); assert.equal(commands.expand('/plan eine Mod').plan, true); assert.equal(commands.expand('/clear').ui, 'clear'); for (const t of ['hallo', '/home/x/y.txt ansehen', 'a /review']) assert.equal(commands.expand(t, d), null);
});
test('the terminal keeps its folder, passes input on and can be stopped', async () => {
  const d = tmp(), ev = []; fs.mkdirSync(path.join(d, 'unter')); const t = new Terminal({ emit: (e) => ev.push(e) }); t.cwd = d; await t.run('cd unter'); assert.equal(path.basename(t.cwd), 'unter'); const r = await t.run('node -e "console.log(process.cwd());process.exit(3)"'); assert.equal(r.code, 3); assert.match(r.output, /unter/); assert.ok(!/cwd:/.test(r.output), 'the marker is not shown');
  const p = t.run('node -e "process.stdin.once(\'data\',d=>{console.log(\'Hallo \'+d);process.exit()})"'); await assert.rejects(async () => t.run('echo 2'), /läuft noch/); setTimeout(() => t.input('Welt'), WIN ? 2500 : 300); assert.match((await p).output, /Hallo Welt/); const q = t.run('node -e "setInterval(()=>{},1000)"'); setTimeout(() => t.stop(), WIN ? 2500 : 300); assert.notEqual((await q).code, 0); assert.equal(t.child, null);
  const no = new Terminal({ emit() {}, allowed: () => { throw new Error('Not-Aus'); } }); assert.throws(() => no.run('echo x'), /Not-Aus/);
});

// ------------------------------------------------------------------ Java and Minecraft
test('names for mods: readable, allowed in Java, no reserved words', () => {
  const n = project.names({ name: 'Rubin Schwert Überall' }); assert.equal(n.id, 'rubin_schwert_ueberall'); assert.equal(n.main, 'RubinSchwertUeberall'); assert.throws(() => project.names({ name: '123' })); assert.throws(() => project.names({ name: 'x1', pkg: 'de.class.x' }), /geht in Java nicht/); assert.throws(() => project.names({ name: 'Gut', mod_id: 'Groß!' })); assert.equal(['1.9', '1.21.11', '1.21.1', '26.1', '1.21'].sort(project.cmp).join(), '1.9,1.21,1.21.1,1.21.11,26.1');
});
test('the frame of every kind of project belongs together', () => {
  const v = { programm: { junit: '6.1.3', java: 25 }, fabric: { mc: '26.4.1', java: 25, plugin: 'net.fabricmc.fabric-loom', loom: '1.20.2', loader: '0.20.1', api: '0.170.1+26.4.1' }, neoforge: { mc: '26.4.1', java: 25, neo: '26.4.1.11-beta', dev: '2.0.152' }, paper: { mc: '26.4.1', java: 25, api: '26.4.1.build.102-beta', run: '3.2.0' } };
  for (const kind of Object.keys(v)) { const names = project.names({ name: "Rubin's Mod" }), f = project.files(kind, v[kind], { name: "Rubin's \"Mod\"", description: 'Test "x" \\ y', names }), d = tmp(); for (const [p, t] of Object.entries(f.files)) { const a = path.join(d, p); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, t); } assert.ok(f.files[f.entry], kind + ': entry class'); assert.deepEqual(checkResources(d), [], kind); assert.ok(!/undefined|NaN/.test(Object.values(f.files).join('\n')), kind); assert.ok(f.files['gradle/wrapper/gradle-wrapper.properties'].includes(project.GRADLE.sha256)); }
  const old = project.files('fabric', { ...v.fabric, mc: '1.21.1', java: 21, plugin: 'net.fabricmc.fabric-loom-remap' }, { name: 'Alt', names: project.names({ name: 'Alt' }) }).files['build.gradle']; assert.match(old, /officialMojangMappings/); assert.match(old, /modImplementation/); assert.ok(project.wrapperDir());
});
test('mistakes in mod resources are found before the game shows a black and purple block', () => {
  const d = tmp(), w = (p, t) => { const a = path.join(d, 'src/main/resources', p); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, typeof t === 'string' ? t : JSON.stringify(t)); };
  w('fabric.mod.json', { id: 'rubin', entrypoints: { main: ['de.rubin.Rubin'] } }); w('assets/rubin/models/item/schwert.json', { parent: 'minecraft:item/handheld', textures: { layer0: 'rubin:item/schwert' } }); w('assets/rubin/items/schwert.json', { model: { type: 'minecraft:model', model: 'rubin:item/schwerd' } }); w('assets/rubin/lang/de_de.json', '{"a":1,}'); w('assets/rubin/textures/item/Gross.png', 'x');
  const p = checkResources(d).join('\n'); for (const r of [/Textur rubin:item\/schwert fehlt/, /Modell rubin:item\/schwerd fehlt/, /de_de\.json: kein gültiges JSON/, /nur Kleinbuchstaben/, /Klasse de\.rubin\.Rubin .* gibt es nicht/]) assert.match(p, r);
});
test('pixel art becomes a real PNG', () => {
  const b = J.png(2, 1, Buffer.from([255, 0, 0, 255, 0, 0, 0, 0])); assert.equal(b.subarray(0, 8).toString('hex'), '89504e470d0a1a0a'); assert.equal(b.readUInt32BE(16), 2); assert.equal(b.readUInt32BE(20), 1); const at = b.indexOf('IDAT'), raw = require('zlib').inflateSync(b.subarray(at + 4, at + 4 + b.readUInt32BE(at - 4))); assert.ok(raw.includes(Buffer.from([255, 0, 0, 255, 0, 0, 0, 0])));
});
test('an overloaded library server is told apart from a mistake in the project', () => {
  for (const t of ['      > Could not GET \'https://x/y.pom\'.\n         > Received status code 429 from server: Too Many Requests', "> Could not resolve a:b:1.\n > Could not GET 'https://x'.\n > Read timed out", "Could not GET 'https://x'.\n> No such host is known (x)"]) assert.ok(J.NETWORK.test(t), t);
  for (const t of ['> Could not find a:b:9.9.9.\n  Searched in the following locations:', 'Main.java:3: error: cannot find symbol', "Could not GET 'https://x'. Received status code 404 from server: Not Found"]) assert.ok(!J.NETWORK.test(t), t);
});
const javac = (() => { const e = WIN ? 'javac.exe' : 'javac', l = [process.env.SOUL_TEST_JDK, process.env.JAVA_HOME].filter(Boolean).map((h) => path.join(h, 'bin', e)).filter((f) => fs.existsSync(f)); return l[0] || (spawnSync('javac', ['-version']).status === 0 ? 'javac' : null); })();
test('the class index reads real class files and turns compiler errors into advice', { skip: !javac && 'kein JDK' }, async () => {
  const { ClassIndex, explainErrors } = require('../src/main/java/index'), { parseClass } = require('../src/main/java/classfile'), d = tmp(), run = (dir, ...a) => spawnSync(javac, ['-J-Duser.language=en', '-encoding', 'UTF-8', ...a], { cwd: dir, encoding: 'utf8' });
  const lib = path.join(d, 'lib'); fs.mkdirSync(path.join(lib, 'spiel/welt'), { recursive: true }); fs.writeFileSync(path.join(lib, 'spiel/welt/Level.java'), 'package spiel.welt; import java.util.*; public class Level<T extends Number> { public static final int HOEHE = 320; protected String name; private int geheim; public Level(String n) {} public List<? super T> spieler(Map<String, int[]> m, long... z) throws java.io.IOException { return null; } public void setBlock(int x, int y) {} public record Ort(int x, int y) {} }');
  const a = run(lib, 'spiel/welt/Level.java'); assert.equal(a.status, 0, a.stderr); const c = parseClass(fs.readFileSync(path.join(lib, 'spiel/welt/Level.class'))); assert.equal(c.name, 'spiel.welt.Level');
  const jar = path.join(d, 'spiel.jar'); execFileSync(path.join(path.dirname(javac), WIN ? 'jar.exe' : 'jar').replace(/^\.[\\/]/, ''), ['cf', jar, '-C', lib, 'spiel']); const ix = await ClassIndex.load([jar]); assert.equal(ix.size, 2); const t = ix.describe('spiel.welt.Level').text; for (const r of [/import spiel\.welt\.Level;/, /HOEHE/, /spieler\(Map<String, int\[\]> ?\w*, long(\.\.\.|\[\])/, /protected String name/]) assert.match(t, r); assert.ok(!/geheim/.test(t)); assert.equal(ix.similar('World')[0], 'spiel.welt.Level');
  const app = path.join(d, 'app'); fs.mkdirSync(app); fs.writeFileSync(path.join(app, 'A.java'), 'import spiel.welt.World;\nclass A { void x(spiel.welt.Level<Integer> l) { l.setBlok(1, 2); Level<Integer> m; } }\n'); const r = run(app, '-cp', jar, 'A.java'); assert.notEqual(r.status, 0); const e = explainErrors(r.stderr, ix, { root: app }); assert.equal(e.count, 3, r.stderr); assert.match(e.text, /setBlock\(int/); assert.match(e.text, /import spiel\.welt\.Level;/);
});
test('names that do not exist lead to the ones that do', { skip: !javac && 'kein JDK' }, async () => {
  const { ClassIndex } = require('../src/main/java/index'), d = tmp(), f = path.join(d, 'net/minecraft/world/entity/Entity.java'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'package net.minecraft.world.entity; public class Entity { public static final int FIRE_ASPECT = 1; public void igniteForSeconds(float s) {} public void setRemainingFireTicks(int t) {} public int getAge() { return 0; } public void setAge(int a) {} public void tick() {} }');
  assert.equal(spawnSync(javac, [f]).status, 0); const jar = path.join(d, 'm.jar'); execFileSync(path.join(path.dirname(javac), WIN ? 'jar.exe' : 'jar').replace(/^\.[\\/]/, ''), ['cf', jar, '-C', d, 'net']); const ix = await ClassIndex.load([jar]);
  assert.match((await ix.today('setOnFireFor')).join(), /^net\.minecraft\.world\.entity\.Entity: public void igniteForSeconds\(float/); assert.deepEqual(await ix.today('getAge'), []); assert.match((await ix.membersNamed('FireAspect')).join(), /FIRE_ASPECT/);
  const w = await ix.byWords('FireDamageInstance'); assert.equal(w.length, 2); assert.match(w.join(), /setRemainingFireTicks/); assert.deepEqual(await ix.byWords('Banane'), []);
});
test('Java tools are offered for Java, mods and empty folders, and ask before they install or agree to anything', async () => {
  const reg = buildRegistry(); for (const n of ['java_project', 'java_api', 'java_build', 'java_setup', 'pixel_image']) assert.ok(reg.tools.has(n), n); const { guessPacks } = require('../src/main/agent/toolpacks'); for (const q of ['Programmiere eine Minecraft-Mod', 'Schreib mir ein Java Programm', 'Mach ein Paper Plugin']) assert.ok([...guessPacks(q)].includes('java'), q); assert.ok(![...guessPacks('Öffne Paint')].includes('java'));
  const s = await soul([{ text: 'ok' }]); try { await s.code.open(s.folder); fs.rmSync(s.file('a.js')); s.code.clear(); assert.ok(s.code.packs(s.svc.conv).includes('java'), 'empty folder'); } finally { s.end(); }
});
