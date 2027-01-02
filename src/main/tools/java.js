'use strict';
// Java for real: set up the compiler, start programs, mods and plugins, look up what classes really offer, build, and try the
// result on a real Minecraft server. Nothing here is a finished mod, the code is always written by the brain.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { z } = require('zod/v4');
const files = require('./files');
const { runStep, spawnCmd, resolveCmd, findJavaMain, inspectArtifact } = require('./build');
const { readZip } = require('../zip');
const S = require('../java/setup');
const P = require('../java/project');
const { ClassIndex, explainErrors } = require('../java');
const { projectOf } = require('../java/teach');
const { registeredIds, checkResources } = require('../java/check');
const keep = require('../java/keep');
const { png, color, pixelTool } = require('./pixel');

const WIN = process.platform === 'win32', { projectDir, trackBefore, trimOutput, killTree } = files;
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const BUILD = ['build.gradle', 'build.gradle.kts', 'pom.xml'];

const own = (dir) => { const l = []; const go = (d, n) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const f = path.join(d, e.name); if (e.isDirectory()) { if (n < 12) go(f, n + 1); } else if (/\.(java|kt)$/.test(e.name)) l.push(path.relative(dir, f).split(path.sep).join('/')); } }; go(path.join(dir, 'src'), 0); return l.length ? ` mit ${l.slice(0, 15).join(', ')}${l.length > 15 ? ' …' : ''}` : ''; };
/** The folder the build file is in, and what kind of project it is. */
async function look(ctx, folder) {
  const base = projectDir(ctx), builds = (d) => BUILD.some((f) => fs.existsSync(path.join(d, f))); let dir = folder ? await ctx.perms.checkPath(folder, 'read', base) : base;
  // "src/main/java" or a single file instead of the project: the build file further up counts, otherwise everything would be compiled without its libraries
  if (!builds(dir)) for (let d = dir; d.startsWith(base + path.sep); ) { d = path.dirname(d); if (builds(d)) { dir = d; break; } }
  if (folder && dir !== base && !fs.existsSync(dir)) throw new Error(`Den Ordner ${dir} gibt es nicht. Ohne folder nimmt Soul das offene Projekt.`); if (!fs.statSync(dir).isDirectory()) dir = path.dirname(dir);
  if (!builds(dir)) { const sub = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && BUILD.some((f) => fs.existsSync(path.join(dir, e.name, f)))); if (sub.length === 1) dir = path.join(dir, sub[0].name); }
  const has = (f) => fs.existsSync(path.join(dir, f)), g = read(path.join(dir, 'build.gradle')) + read(path.join(dir, 'build.gradle.kts')), props = read(path.join(dir, 'gradle.properties')), pom = has('pom.xml') ? read(path.join(dir, 'pom.xml')) : '';
  const kind = /fabric-loom|fabricmc/.test(g) ? 'fabric' : /legacyforge|retrofuturagradle|gg\.essential\.loom/.test(g) ? 'forge' : /net\.neoforged/.test(g) ? 'neoforge' : /paper-api|paperweight/.test(g + pom) ? 'paper' : /minecraftforge/.test(g) ? 'forge' : g ? 'gradle' : pom ? 'maven' : 'java', mc = (/^(?:minecraft_version|minecraftVersion)\s*=\s*(\S+)/m.exec(props) || [])[1];
  const rel = +((/options\.release(?:\.set\(|\s*=\s*)\s*(\d+)/.exec(g) || /JavaLanguageVersion\.of\((\d+)\)/.exec(g) || /<(?:maven\.compiler\.release|java\.version|release)>(\d+)</.exec(pom) || [])[1] || 0), rfg = /retrofuturagradle/.test(g), loom = /gg\.essential\.loom/.test(g), want = kind === 'forge' ? (rfg || loom ? 25 : 21) : Math.max(rel, mc ? (P.open(mc) ? 25 : 21) : 17), also = kind !== 'forge' ? [] : rfg ? [8, 17] : loom ? [8] : [17]; /* Gradle itself runs on want, old games are compiled with also */ return { dir, kind, mc, want, also, rfg, gradle: !!g, game: ['fabric', 'neoforge', 'paper', 'forge'].includes(kind) };
}
function gradleCmd(dir) { const w = path.join(dir, WIN ? 'gradlew.bat' : 'gradlew'); if (fs.existsSync(w)) return WIN ? [w, []] : ['sh', [w]]; if (resolveCmd('gradle')) return ['gradle', []]; throw new Error('Das Projekt hat keinen Gradle-Wrapper (gradlew). Lege es mit java_project an oder kopiere die Wrapper-Dateien eines anderen Projekts.'); }
/** The library servers sometimes turn a request away. That has nothing to do with the project, so it is simply tried again. */
const NETWORK = /status code (?:429|5\d\d)|Too Many Requests|(?:Could not (?:GET|HEAD|resolve|download)[\s\S]{0,600}?)(?:timed out|Connection reset|No such host|UnknownHost|Network is unreachable|Remote host terminated)/i;
/** Older games need their own Java next to the one Gradle runs on. Returns the argument that tells Gradle where they are. */
async function extraJdks(ctx, p) { const homes = []; for (const v of p.also || []) { const j = S.jdks(ctx.tools).find((x) => x.version === v) || await S.installJdk(ctx, v); homes.push(j.home); } return homes.length ? ['-Porg.gradle.java.installations.paths=' + homes.join(',')] : []; }
async function gradle(ctx, p, jdk, args, o = {}) {
  const [cmd, pre] = gradleCmd(p.dir), more = await extraJdks(ctx, p); for (let i = 0; ; i++) {
    const r = await runStep(ctx, { label: o.label || 'Gradle', cmd, args: [...pre, ...more, ...args, '--console=plain', ...(i ? ['--max-workers=' + (i > 1 ? 1 : 2)] : [])], cwd: p.dir, env: { ...S.javaEnv(jdk), ...o.env }, timeoutSec: o.timeoutSec || 1800, allowFail: i < 2 || o.allowFail !== false }); if (!r.code || i >= 2 || ctx.signal.aborted || !NETWORK.test(r.output)) { if (r.code && o.allowFail === false) throw new Error(trouble(r.output)); return r; }
    ctx.progress({ phase: 'step', label: 'Ein Server im Internet ist überlastet, gleich noch einmal', state: 'on' }); await new Promise((ok) => { const t = setTimeout(ok, [15000, 40000][i]); ctx.signal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); }); ctx.progress({ phase: 'step', label: 'Ein Server im Internet ist überlastet, gleich noch einmal', state: 'done' });
  }
}

// ---- classes of the project
const INIT = `allprojects { p -> p.afterEvaluate { def ss = p.extensions.findByName('sourceSets'); if (ss != null && ss.findByName('main') != null) { def cp = ss.main.compileClasspath; p.tasks.register('soulClasspath') { dependsOn cp; doLast { def out = new File(System.getenv('SOUL_CP')); cp.files.each { out.append(it.absolutePath + '\\n', 'UTF-8') } } } } } }\n`;
const loaded = new Map(); // project folder -> { key, index }
async function index(ctx, p, jdk, { quiet = false } = {}) {
  const key = crypto.createHash('sha1').update(['build.gradle', 'build.gradle.kts', 'gradle.properties', 'settings.gradle', 'pom.xml', 'gradle/libs.versions.toml'].map((f) => read(path.join(p.dir, f))).join('\0')).digest('hex'), hit = loaded.get(p.dir); if (hit && hit.key === key) return hit.index;
  const store = path.join(p.dir, '.soul', 'java-classpath.json'); let jars = null; try { const s = JSON.parse(read(store)); if (s.key === key && s.jars.every((j) => fs.existsSync(j))) jars = s.jars; } catch {}
  if (!jars && quiet) { // only a hint while saving: the libraries from before will do, as long as it is the same version of the game
    const mc = (/^(?:minecraft_version|minecraftVersion)\s*=\s*(\S+)/m.exec(read(path.join(p.dir, 'gradle.properties'))) || [])[1]; try { const s = JSON.parse(read(store)); if (!mc || !s.jars.some((j) => j.includes(mc)) || !s.jars.every((j) => fs.existsSync(j))) return null; if (hit && hit.key === s.key) return hit.index; const ix = await ClassIndex.load(s.jars); loaded.clear(); loaded.set(p.dir, { key: s.key, index: ix }); return ix; } catch { return null; }
  }
  if (!jars) {
    if (quiet) return null; if (!p.gradle) return null; const old = p.rfg, rfg = path.join(p.dir, 'build', 'rfg'), tmp = path.join(ctx.tools, 'tmp'); /* up to 1.12.2 the game is compiled into the project folder */ await fsp.mkdir(tmp, { recursive: true }); const init = path.join(tmp, 'soul-init.gradle'), out = path.join(tmp, `cp-${Date.now()}.txt`); await fsp.writeFile(init, INIT); await fsp.writeFile(out, '');
    const r = await gradle(ctx, p, jdk, ['-q', '-I', init, 'soulClasspath', ...(old ? ['packagePatchedMc'] : []), '--no-configuration-cache'], { label: 'Bibliotheken des Projekts laden', env: { SOUL_CP: out } }); jars = [...new Set(read(out).split('\n').filter((x) => x.endsWith('.jar')))]; await fsp.rm(out, { force: true }); if (old && fs.existsSync(rfg)) jars.unshift(...fs.readdirSync(rfg).filter((f) => /^recompiled_minecraft.*\.jar$/.test(f)).map((f) => path.join(rfg, f)));
    if (!jars.length) { if (r.code) throw new Error('Die Bibliotheken ließen sich nicht laden:\n' + trouble(r.output)); return null; } await fsp.mkdir(path.dirname(store), { recursive: true }); await fsp.writeFile(store, JSON.stringify({ key, jars }));
  }
  const ix = await ClassIndex.load(jars); loaded.clear(); loaded.set(p.dir, { key, index: ix }); return ix;
}
const LIBS = /^(net\.(minecraft|fabricmc|neoforged|minecraftforge)|com\.mojang|org\.bukkit|io\.papermc)\./;
/** Right after a Java file is written: an own class named like an imported one, and imports that do not exist in this version of the game. The latter only when the libraries are known already, it must not cost time. */
async function importNote(file, text) {
  const own = new Set([...String(text).matchAll(/^(?:(?:public|abstract|final|sealed|non-sealed|strictfp)\s+)*(?:class|interface|enum|record|@interface)\s+(\w+)/gm)].map((m) => m[1])), twice = [...String(text).matchAll(/^\s*import\s+([\w.]+)\.(\w+)\s*;/gm)].find((m) => own.has(m[2]));
  return (twice ? `\nDeine Klasse ${twice[2]} heißt genauso wie die importierte ${twice[1]}.${twice[2]}, das lässt sich nicht übersetzen. Gib deiner Klasse und ihrer Datei einen anderen Namen, auch überall, wo sie genannt wird (z. B. in fabric.mod.json).` : '') + await wrongImports(file, text);
}
async function wrongImports(file, text) {
  try {
    let dir = path.dirname(file); while (!fs.existsSync(path.join(dir, '.soul', 'java-classpath.json'))) { const up = path.dirname(dir); if (up === dir) return ''; dir = up; } const all = [...new Set([...String(text).matchAll(/^\s*import\s+(static\s+)?([\w.]+)\s*;/gm)].map((m) => (m[1] ? m[2].split('.').slice(0, -1).join('.') : m[2])))].filter((n) => LIBS.test(n)); if (!all.length) return '';
    const ix = await index(null, { dir }, null, { quiet: true }); if (!ix) return ''; const bad = all.filter((n) => !ix.lookup(n).length); if (!bad.length) return '';
    return `\nDiese Importe gibt es in deiner Version nicht, bitte gleich ändern:\n${bad.slice(0, 8).map((n) => { const s = n.split('.').pop(), ex = ix.exact(s), l = ex.length ? ex : ix.similar(s, 9).filter((x) => LIBS.test(x)); return `- ${n}${l.length ? ` → ${ex.length ? 'richtig ist' : 'ähnlich sind'} ${l.slice(0, 3).map((x) => x.replace(/\$/g, '.')).join(', ')}` : ''}`; }).join('\n')}`;
  } catch { return ''; }
}
/** Names of the classes in the JDK itself, from its source archive. */
let jdkNames = null;
async function jdkClass(jdk, name) { if (!jdkNames || jdkNames.home !== jdk.home) { const m = new Map(); try { for (const e of readZip(await fsp.readFile(path.join(jdk.home, 'lib', 'src.zip')))) { const x = /^[\w.]+\/((?:java|javax)\/.+)\.java$/.exec(e.name); if (!x) continue; const full = x[1].replace(/\//g, '.'), s = full.slice(full.lastIndexOf('.') + 1); m.set(full, e); if (!m.has(s)) m.set(s, e); } } catch {} jdkNames = { home: jdk.home, m }; } const e = jdkNames.m.get(name); return e ? { full: e.name.replace(/^[^/]+\//, '').slice(0, -5).replace(/\//g, '.'), e } : null; }
/** One method out of a source file, with its braces. */
function bodyOf(src, name) { const out = [], re = new RegExp(`^[ \\t]+(?:@\\w+[^\\n]*\\n[ \\t]+)*(?:[\\w<>\\[\\],.?@ ]+\\s)?${name.replace(/\$/g, '\\$')}\\s*\\([^;{]*\\)[^;{]*\\{`, 'gm'); let m; while ((m = re.exec(src)) && out.length < 4) { let d = 0, i = m.index + m[0].length - 1; for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}' && !--d) break; } out.push(src.slice(m.index, i + 1)); } return out.join('\n\n'); }
async function source(ctx, ix, full, jdk) {
  const outer = full.split('$')[0], entry = ix.byName.get(outer), keep = path.join(ctx.tools, 'quelltext', crypto.createHash('sha1').update(entry.jar).digest('hex').slice(0, 12)), file = path.join(keep, outer.replace(/\./g, '/') + '.java'); if (fs.existsSync(file)) return read(file);
  const jar = await S.viewer(ctx), tmp = path.join(ctx.tools, 'tmp', 'src-' + Date.now()), base = outer.replace(/\./g, '/'); try { for (const e of readZip(await fsp.readFile(entry.jar))) if (e.name === base + '.class' || (e.name.startsWith(base + '$') && e.name.endsWith('.class'))) { const t = path.join(tmp, 'in', e.name); await fsp.mkdir(path.dirname(t), { recursive: true }); await fsp.writeFile(t, e.read()); }
    await runStep(ctx, { label: 'Quelltext lesbar machen', cmd: path.join(jdk.home, 'bin', WIN ? 'java.exe' : 'java'), args: ['-jar', jar, '-log=error', '-e=' + entry.jar, path.join(tmp, 'in'), path.join(tmp, 'out')], cwd: tmp, timeoutSec: 180 }); const made = path.join(tmp, 'out', base + '.java'); await fsp.mkdir(path.dirname(file), { recursive: true }); await fsp.copyFile(made, file); return read(file); } finally { await fsp.rm(tmp, { recursive: true, force: true }); }
}

// ---- results
/** Gradle prints a lot. This keeps what explains a failure. */
function trouble(out) { const t = String(out).replace(/\r/g, ''), m = /\* What went wrong:\n([\s\S]*?)(?:\n\* (?:Try|Exception)|$)/.exec(t); return trimOutput((m ? m[1] : t).split('\n').filter((l) => l.trim() && !/^> Task .*(UP-TO-DATE|NO-SOURCE)$|^Download(ing)? |^Picked up|Daemon|daemon/.test(l)).join('\n'), 5000); }
/** What the game itself wrote down when it crashed: the reason and where, without the long rest. '' when there is no report from this start. */
function crash(dir, since) {
  let best = null; for (const d of ['run', 'runs/client']) { const at = path.join(dir, d, 'crash-reports'); try { for (const n of fs.readdirSync(at)) { const t = fs.statSync(path.join(at, n)).mtimeMs; if (n.endsWith('.txt') && t >= since - 2000 && (!best || t > best.t)) best = { t, f: path.join(at, n) }; } } catch {} }
  const L = best ? read(best.f).replace(/\r/g, '').split('\n') : [], from = L.findIndex((l) => /^Description:/.test(l)); if (from < 0) return ''; const end = L.findIndex((l, i) => i > from && /^A detailed walkthrough/.test(l)), body = L.slice(from, end < 0 ? from + 60 : end).filter((l) => l.trim()), keep = []; let n = 0; for (const l of body) { if (!/^\s+at /.test(l)) { keep.push(l); n = 0; } else if (n++ < 4) keep.push(l); }
  const t = keep.join('\n'); return `Absturzbericht ${path.relative(dir, best.f).split(path.sep).join('/')}:\n${trimOutput(t, 3500)}${/No available video device|Failed to initialize GLFW|no display|\$DISPLAY/i.test(t) ? '\nDieser PC hat hier keinen Bildschirm für das Spiel. Das liegt nicht an der Mod.' : ''}`;
}
function jarsOf(dir, since = 0) { const l = path.join(dir, 'build', 'libs'); try { return fs.readdirSync(l).filter((f) => f.endsWith('.jar') && !/-(sources|dev|javadoc|all-dev)\.jar$/.test(f)).map((f) => path.join(l, f)).filter((f) => fs.statSync(f).mtimeMs >= since).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs); } catch { return []; } }
/** For mods and plugins: how the guide does what just went wrong. */
const sample = (p, e) => { try { const m = projectOf(p.dir), t = m.kind && require('../java/guide').example(e.wrong, { loader: m.kind, version: m.version }); return t ? `\n\nSo geht es richtig, geprüfte Zeilen aus minecraft_guide (Namen an dein Projekt anpassen, Beispiel.id ist Identifier.fromNamespaceAndPath mit deiner Mod-ID):\n${t}` : ''; } catch { return ''; } };
/** The build files themselves are the problem: what stood there when it worked, or which version there really is. */
async function wayBack(ctx, p, out) {
  if (!/was not found in any|Could not (find|resolve|compile)|problem occurred (evaluating|configuring)|Build file '/.test(out)) return ''; const b = keep.back(p.dir); if (b) return '\n\n' + b; const m = /Plugin \[id: '([^']+)', version: '([^']+)'[^\]]*\] was not found/.exec(out); if (!m || !['fabric', 'neoforge'].includes(p.kind)) return '';
  try { const v = await P.versions(p.kind, p.mc, ctx.signal), right = p.kind === 'fabric' ? v.loom : v.dev; return right ? `\n\nDie Version ${m[2]} gibt es nicht, rate keine andere. Für Minecraft ${p.mc || v.mc} gehört dorthin: id '${m[1]}' version '${right}'` : ''; } catch { return ''; }
}
async function fail(ctx, p, jdk, step, what) { let ix = null; try { ix = await index(ctx, p, jdk); } catch {} const e = explainErrors(step.output, ix, { root: p.dir }); const text = !e.count && NETWORK.test(step.output) ? `Die Bibliotheken ließen sich gerade nicht laden: ${(/Received status code[^\n]*|[^\n]*(?:timed out|Connection reset|No such host|UnknownHost)[^\n]*/i.exec(step.output) || ['keine Verbindung'])[0].trim().slice(0, 200)}\nDas liegt am Internet, nicht am Projekt. Ändere deshalb nichts am Code oder an den Baudateien. Versuche es später noch einmal oder sage es dem Nutzer.` : e.count ? `${e.count} Fehler im Code:\n\n${e.text}${sample(p, e)}${ix ? '\n\nMit java_api nachschlagen, was eine Klasse wirklich kann.' : ''}` : trouble(step.output) + await wayBack(ctx, p, step.output); return { text: `${what} fehlgeschlagen.\n${text}`, isError: true, display: { type: 'terminal', command: 'java_build', output: text.slice(0, 6000), code: step.code } }; }
const report = (dir) => { const x = []; const go = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) if (e.isDirectory()) go(path.join(d, e.name)); else if (/^TEST-.*\.xml$/.test(e.name)) x.push(read(path.join(d, e.name))); }; go(path.join(dir, 'build', 'test-results')); let n = 0, bad = []; for (const t of x) { n += +((/tests="(\d+)"/.exec(t) || [])[1] || 0); for (const m of t.matchAll(/<testcase name="([^"]+)" classname="([^"]+)"[^>]*>\s*<(?:failure|error) message="([^"]*)"/g)) bad.push(`${m[2]}.${m[1]}: ${m[3].replace(/&#10;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').slice(0, 300)}`); } return { n, bad }; };

/** For programs started through Gradle: what is typed reaches them, and umlauts survive in both directions. */
async function runInit(ctx) {
  const f = path.join(ctx.tools, 'tmp', 'soul-run.gradle'); await fsp.mkdir(path.dirname(f), { recursive: true });
  await fsp.writeFile(f, "allprojects { tasks.withType(JavaExec).configureEach { if (name == 'run' || name == 'runServer') { standardInput = System.in; ['file', 'stdin', 'stdout', 'stderr'].each { k -> systemProperty(k + '.encoding', 'UTF-8') } } } }\n"); return f;
}

/** A command named something that is not registered under that name: then the command is wrong, not the code. */
function unknownIds(dir, id, answers) {
  const wrong = [...new Set([...answers.join('\n').matchAll(/Unknown (?:item|block type|block) '([a-z0-9_.-]+:[a-z0-9_./-]+)'/g)].map((m) => m[1]))].filter((x) => id && x.startsWith(id + ':')); if (!wrong.length) return '';
  const have = registeredIds(dir, id); if (!have.length || wrong.some((x) => have.includes(x))) return ''; return `\n\n${wrong.join(', ')} gibt es nicht, angemeldet ist in deinem Java-Code: ${have.slice(0, 12).join(', ')}. Der Name im Befehl war falsch, nicht die Anmeldung.`;
}

/** Starts the real game server with the mod, types the given commands and stops it again. */
async function serve(ctx, p, jdk, commands, limit) {
  const run = ['run', 'runs/server'].map((d) => path.join(p.dir, d)), old = (p.also || []).includes(8), dir = ['neoforge', 'forge'].includes(p.kind) && fs.existsSync(run[1]) ? run[1] : run[0], eula = path.join(dir, 'eula.txt');
  if (!/eula\s*=\s*true/i.test(read(eula))) { await ctx.perms.require('terminal', { title: 'Minecraft-Server zum Testen starten', detail: 'Der Testserver läuft nur auf diesem PC. Mojang verlangt dafür, dass du der Minecraft-EULA zustimmst:\nhttps://aka.ms/MinecraftEULA\n\nMit „Erlauben“ stimmst du ihr zu.', consent: true }); await fsp.mkdir(dir, { recursive: true }); await fsp.writeFile(eula, 'eula=true\n'); }
  const sp = path.join(dir, 'server.properties'); if (!fs.existsSync(sp)) await fsp.writeFile(sp, old ? 'level-type=FLAT\nserver-ip=127.0.0.1\nserver-port=25599\nonline-mode=false\nview-distance=4\nspawn-protection=0\nmax-tick-time=-1\n' : 'level-type=minecraft\\:flat\ngenerator-settings={"layers"\\:[{"block"\\:"minecraft\\:bedrock","height"\\:1},{"block"\\:"minecraft\\:dirt","height"\\:2},{"block"\\:"minecraft\\:grass_block","height"\\:1}],"biome"\\:"minecraft\\:plains"}\nserver-ip=127.0.0.1\nserver-port=25599\nonline-mode=false\nview-distance=4\nsimulation-distance=4\nspawn-protection=0\nmax-tick-time=-1\n');
  const init = await runInit(ctx);
  const [cmd, pre] = gradleCmd(p.dir), t0 = Date.now(), label = 'Testserver starten'; ctx.progress({ phase: 'step', label, state: 'on' }); const child = spawnCmd(cmd, [...pre, ...(await extraJdks(ctx, p)), '-I', init, 'runServer', '--console=plain', ...(old ? ['--args=nogui'] : ['neoforge', 'forge'].includes(p.kind) ? [] : ['--args=--nogui'])], { cwd: p.dir, env: { ...process.env, ...S.javaEnv(jdk) } });
  let out = '', ended = null; const add = (d) => { const s = d.toString('utf8').replace(/\x1b\[[0-9;]*m|\[\d+(?:;\d+)*m/g, ''); out = (out + s).slice(-600000); ctx.progress({ phase: 'output', stream: 'stdout', chunk: s }); }; child.stdout.on('data', add); child.stderr.on('data', add); child.stdin.on('error', () => {}); child.on('error', (e) => { out += '\n' + e.message; ended = -1; }); child.on('exit', (c) => { ended = c === null ? -1 : c; });
  const until = async (fn, sec) => { const end = Date.now() + sec * 1000; while (Date.now() < end && ended === null && !ctx.signal.aborted) { if (fn()) return true; await new Promise((r) => setTimeout(r, 200)); } return fn(); }, stop = () => killTree(child); ctx.signal.addEventListener('abort', stop, { once: true });
  try {
    const up = await until(() => /Done \([\d.,]+ ?s\)!/.test(out), limit); if (ctx.signal.aborted) throw Object.assign(new Error('Abgebrochen'), { name: 'AbortError' }); const answers = [];
    if (up && ended === null && commands.length && !old) { child.stdin.write('forceload add 0 0\n'); await until(() => /Marked chunk|force ?load/i.test(out), 5); await new Promise((r) => setTimeout(r, 2500)); } // the area around 0 0 exists then, without a player nothing would be loaded
    if (up && ended === null) for (const c of commands) { const at = out.length; child.stdin.write(c.replace(/^\//, '').replace(/[\r\n]+/g, ' ') + '\n'); await until(() => out.length > at, 6); await new Promise((r) => setTimeout(r, 400)); answers.push(`> ${c}\n${out.slice(at).split('\n').map((l) => l.replace(/^\[[^\]]*\]\s*(?:\[[^\]]*\]\s*)*:?\s*/, '').trim()).filter((l) => l && l !== c.replace(/^\//, '')).slice(0, 12).join('\n') || '(keine Antwort)'}`); }
    if (ended === null) { child.stdin.write('stop\n'); if (!(await until(() => ended !== null, 40)) && ended === null) stop(); } ctx.progress({ phase: 'step', label, state: up ? 'done' : 'fail' });
    const id = (/"id"\s*:\s*"([^"]+)"/.exec(read(path.join(p.dir, 'src/main/resources/fabric.mod.json'))) || /modId\s*=\s*"([^"]+)"/.exec(read(path.join(p.dir, 'src/main/resources/META-INF/neoforge.mods.toml')) + read(path.join(p.dir, 'src/main/resources/META-INF/mods.toml'))) || /"modid"\s*:\s*"([^"]+)"/.exec(read(path.join(p.dir, 'src/main/resources/mcmod.info'))) || /^name:\s*(\S+)/m.exec(read(path.join(p.dir, 'src/main/resources/plugin.yml'))) || [])[1] || '', ls = out.replace(/\r/g, '').split('\n');
    const bad = ls.filter((l) => /\/(ERROR|FATAL)\]|ERROR\]:|Exception|Caused by|^\s+at .*(\bde\.|mod)/.test(l) && !/^\s+at (java|net\.minecraft|jdk|org\.gradle)/.test(l)), mine = id ? ls.filter((l) => l.toLowerCase().includes(id.toLowerCase()) && !/^>|Gradle|gradlew/.test(l)) : [];
    if (!up) { const e = explainErrors(out, await index(ctx, p, jdk, { quiet: true }).catch(() => null), { root: p.dir }); return { ok: false, text: `Der Testserver ist nicht hochgekommen.\n${e.count ? e.text : trimOutput(bad.join('\n') || trouble(out), 6000)}`, ms: Date.now() - t0 }; }
    return { ok: true, ms: Date.now() - t0, text: `Der echte Minecraft-Server ${p.mc || ''} ist mit ${id || 'dem Projekt'} gestartet (${Math.round((Date.now() - t0) / 1000)} s) und wieder beendet.${mine.length ? `\n\nZeilen zu ${id}:\n${trimOutput([...new Set(mine)].slice(0, 25).join('\n'), 3000)}` : ''}${answers.length ? `\n\nBefehle:\n${answers.join('\n')}` : ''}${unknownIds(p.dir, id, answers)}${bad.length ? `\n\nFehler im Protokoll, bitte prüfen:\n${trimOutput(bad.slice(0, 40).join('\n'), 3000)}` : '\n\nKeine Fehler im Protokoll.'}` };
  } finally { ctx.signal.removeEventListener('abort', stop); if (ended === null) stop(); }
}


const list = (title, l) => (l.length ? `\n${title}:\n${l.map((x) => '- ' + x.replace(/\$/g, '.')).join('\n')}` : '');
/** For a name that does not exist: what it is called today, similar classes, members with that name or its words. Empty if nothing fits. */
async function missing(ix, raw) {
  const last = raw.split('.').pop(), sim = ix.similar(last, 8).filter((f) => !/\.datafix\./.test(f)), now = await ix.today(last), ms = /^[a-zA-Z_]\w+$/.test(last) ? await ix.membersNamed(last, now.length ? 6 : 25) : [], near = now.length || ms.length > 5 ? [] : (await ix.byWords(raw)).filter((x) => !ms.includes(x));
  return sim.length || ms.length || near.length || now.length ? `${ms.length ? `„${raw}“ gibt es, das ist keine Klasse:${list('Methoden und Felder mit diesem Namen', ms)}` : `Eine Klasse „${raw}“ gibt es nicht.`}${list('Heißt heute', now)}${list('Ähnliche Klassen', sim)}${list('Mit ähnlichen Wörtern', near)}` : '';
}
async function noMember(ix, full, member) {
  const name = full.replace(/\$/g, '.'), now = await ix.today(member), near = now.length ? [] : await ix.byWords(member, 8);
  return `${name} hat nichts mit „${member}“.${list('Heißt heute', now)}${list('Mit ähnlichen Wörtern anderswo', near)}${now.length ? `\nAlles in der Klasse zeigt {"query":"${name.split('.').pop()}"}.` : `\nDas gibt es in ${name}:\n${trimOutput(ix.describe(full, { max: 60 }).text, 6000)}`}`;
}

function tools() {
  return [
    {
      name: 'java_project', kind: 'build', mutating: true,
      description: 'Legt ein baufertiges Java-Projekt an: programm, fabric (Minecraft-Mod), neoforge (Minecraft-Mod), paper (Server-Plugin) oder forge (nur alte Versionen: 1.7.10, 1.8.9, 1.12.2, 1.18.2, 1.19.2, 1.20.1). Holt passende aktuelle Versionen und schreibt Baudateien und eine leere Startklasse. Den Inhalt programmierst du danach selbst.',
      schema: z.object({ kind: z.enum(['programm', 'fabric', 'neoforge', 'paper', 'forge']), name: z.string().min(1).max(60).describe('Name, z. B. "Rubin Mod"'), minecraft_version: z.string().optional().describe('leer = neueste'), mod_id: z.string().optional().describe('z. B. rubin_mod'), package: z.string().optional().describe('z. B. de.max.rubin'), description: z.string().max(200).optional(), folder: z.string().optional().describe('Unterordner, leer = Projektordner') }),
      async run(inp, ctx) {
        const dir = await ctx.perms.checkPath(inp.folder || '.', 'write', projectDir(ctx)), there = BUILD.find((f) => fs.existsSync(path.join(dir, f))); if (there) throw new Error(`In ${dir} liegt schon ein Projekt (${there})${own(dir)}. Arbeite darin weiter: Starte mit java_build, das zeigt, was noch fehlt, und lies die vorhandenen Dateien, bevor du neue schreibst. An den Versionen in den Baudateien änderst du nichts. Nur für ein zweites Projekt gibst du mit folder einen anderen Ordner an.`);
        const names = P.names({ name: inp.name, mod_id: inp.mod_id, pkg: inp.package }); ctx.progress({ phase: 'step', label: 'Passende Versionen suchen', state: 'on' }); const v = await P.versions(inp.kind, inp.minecraft_version && !/^(latest|neueste?|aktuell)/i.test(inp.minecraft_version) ? inp.minecraft_version.trim() : undefined, ctx.signal); ctx.progress({ phase: 'step', label: 'Passende Versionen suchen', state: 'done' });
        const jdk = await S.ensureJdk(ctx, inp.kind === 'programm' ? 17 : v.java >= 25 ? 25 : 21); if (inp.kind === 'programm') v.java = Math.min(v.java, jdk.version); const made = P.files(inp.kind, v, { names, name: inp.name, description: inp.description }), w = P.wrapperDir(); if (!w) throw new Error('Der Gradle-Wrapper fehlt in dieser Installation.'); const list = { ...made.files };
        const about = [`${P.LABEL[inp.kind]}${v.mc ? ` für Minecraft ${v.mc}` : ''}, Java ${v.java}.${v.waiting ? ` Minecraft ${v.waiting} ist schon draußen, aber für ${P.LABEL[inp.kind].split('-')[0]} gibt es noch nichts dafür.` : ''}`, 'Bauen und prüfen mit java_build (task build, test, run, server, client).', ...made.notes]; if (!fs.existsSync(path.join(dir, 'SOUL.md'))) list['SOUL.md'] = `# ${inp.name}\n\n${about.map((n) => '- ' + n).join('\n')}\n`;
        if (ctx.perms.approvePlan) await ctx.perms.approvePlan({ title: `${P.LABEL[inp.kind]} anlegen`, detail: Object.keys(list).join('\n') }); const put = async (rel, data) => { const abs = path.join(dir, rel); if (fs.existsSync(abs) && rel === '.gitignore') return; await trackBefore(ctx, abs); await fsp.mkdir(path.dirname(abs), { recursive: true }); await fsp.writeFile(abs, data); };
        for (const [rel, t] of Object.entries(list)) await put(rel, t); for (const [f, t] of [['gradlew', 'gradlew'], ['gradlew.bat', 'gradlew.bat'], ['gradle-wrapper.jar', 'gradle/wrapper/gradle-wrapper.jar']]) await put(t, await fsp.readFile(path.join(w, f))); if (!WIN) await fsp.chmod(path.join(dir, 'gradlew'), 0o755); keep.remember(dir); ctx.perms.log({ type: 'java-project', path: dir, kind: inp.kind, versions: v });
        return { text: `${about.join('\n')}\nOrdner: ${dir}\nDateien: ${Object.keys(list).join(', ')}, Gradle-Wrapper\nVersionen: ${Object.entries(v).filter(([k]) => k !== 'waiting').map(([k, x]) => `${k} ${x}`).join(', ')}\n\nStartklasse ${made.entry}:\n${list[made.entry]}\nAls Nächstes: nachschlagen mit java_api, Code schreiben, java_build.`, display: { type: 'file-write', path: path.join(dir, made.entry), rel: path.relative(projectDir(ctx), path.join(dir, made.entry)), content: list[made.entry], lines: list[made.entry].split('\n').length } };
      },
    },
    {
      name: 'java_api', kind: 'code',
      description: 'Schlägt in den echten Bibliotheken des Projekts nach (Minecraft, Fabric, NeoForge, Paper, Java). query: Klasse ("CreativeModeTab"), Klasse mit Methode ("Item.Properties.food"), oder nur ein Methodenname. Mehrere Namen mit Leerzeichen trennen. source zeigt den Quelltext, am besten von einer Methode ("Item.hurtEnemy").',
      schema: z.object({ query: z.string().min(2).max(200), source: z.boolean().optional(), folder: z.string().optional() }),
      async run(inp, ctx) {
        inp = { ...inp, query: inp.query.replace(/\b(?:new|class|interface|enum|extends|implements)\s+([\w.$]+)/g, (t, n) => (t.startsWith('new') ? `${n}.new` : n)) };
        const many = [...new Set(inp.query.replace(/\([^)]*\)/g, '').replace(/^import\s+/, '').split(/[\s,;|]+/).filter((q) => /^[\w.$#:]{2,}$/.test(q)))]; if (many.length < 2) return this.one(inp, ctx);
        const res = []; for (const query of many.slice(0, 4)) { const r = await this.one({ ...inp, query }, ctx).catch((e) => ({ text: e.message, isError: true })); res.push(r); if (ctx.signal.aborted) break; } const text = res.map((r) => trimOutput(r.text, Math.floor(9000 / res.length))).join('\n\n');
        return { text, display: { type: 'text', text: text.slice(0, 6000) }, isError: res.every((r) => r.isError) };
      },
      async one(inp, ctx) {
        const p = await look(ctx, inp.folder), jdk = S.findJdk(ctx.tools, p.want) || S.findJdk(ctx.tools, 17) || await S.ensureJdk(ctx, p.want); if (p.gradle && !loaded.has(p.dir) && !fs.existsSync(path.join(p.dir, '.soul', 'java-classpath.json'))) await ctx.perms.requireCommand('gradlew soulClasspath', { title: 'Bibliotheken des Projekts laden', detail: `Gradle lädt, was das Projekt braucht.\nOrdner: ${p.dir}`, grantKey: 'java-build' });
        const ix = await index(ctx, p, jdk) || new ClassIndex([]), raw = inp.query.trim().replace(/^import\s+/, '').replace(/[;()]+$/g, '').replace(/#|::/g, '.').replace(/\(.*$/, ''), parts = raw.split('.'), out = (text) => ({ text, display: { type: 'text', text: text.slice(0, 6000) } });
        let hit = ix.rank(ix.lookup(raw)), member = ''; if (!hit.length && parts.length > 1) { const l = ix.rank(ix.lookup(parts.slice(0, -1).join('.'))); if (l.length) { hit = l; member = parts[parts.length - 1]; } }
        if (!hit.length) { const j = await jdkClass(jdk, raw) || (parts.length > 1 && await jdkClass(jdk, parts.slice(0, -1).join('.')).then((x) => { if (x) member = parts[parts.length - 1]; return x; })); if (j && (/^[A-Z]/.test(parts[parts.length - 1]) || member)) { const src = j.e.read().toString('utf8'); if (inp.source || member) return out(`${j.full}\n${trimOutput((member && bodyOf(src, member)) || src, 9000)}`); const r = await runStep(ctx, { label: 'javap', cmd: path.join(jdk.home, 'bin', WIN ? 'javap.exe' : 'javap'), args: ['-public', j.full], cwd: p.dir, timeoutSec: 30, allowFail: true }); return out(trimOutput(r.output.split('\n').filter((l) => !/^(Picked up|Compiled from)/.test(l)).join('\n').replace(/\b(?:[a-z_]\w*\.)+(?=[A-Z])/g, '').replace(/\$/g, '.').replace(/^/, `import ${j.full};\n`), 9000)); } }
        if (!hit.length) return missing(ix, raw).then((t) => (t ? out(t) : { text: `Zu „${inp.query}“ gibt es nichts in den Bibliotheken dieses Projekts.${p.gradle ? '' : ' Hier ist noch kein Java-Projekt, lege es mit java_project an.'}`, isError: true }));
        const full = hit[0], others = hit.slice(1).filter((f) => !/^(org\.(objectweb|apache|lwjgl|slf4j|jetbrains|intellij)|com\.(sun|google)|it\.unimi|io\.netty|javax?)\./.test(f)).slice(0, 5), name = full.replace(/\$/g, '.'), tail = others.length ? `\n\nGleichnamig: ${others.map((o) => o.replace(/\$/g, '.')).join(', ')}` : ''; let d = ix.describe(full, { filter: member }); if (!d) throw new Error('Diese Klasse ließ sich nicht lesen.');
        if (member && !d.found) return out(await noMember(ix, full, member));
        if (inp.source) {
          if (member) { const own = ix.all(full).filter((x) => x.m.name === member), from = own.length ? own[0].c.name : full, body = bodyOf(await source(ctx, ix, from, jdk), member); if (body) return out(`${from.replace(/\$/g, '.')}.${member}${from === full ? '' : ` (${name} erbt das)`}\n${trimOutput(body, 9000)}${tail}`); return out(trimOutput(d.text, 9000) + tail); }
          const src = await source(ctx, ix, full, jdk), inner = full.includes('$') ? full.split('$').pop() : '', at = inner ? src.search(new RegExp(`\\b(class|interface|enum|record)\\s+${inner}\\b`)) : -1, part = at < 0 ? src : src.slice(src.lastIndexOf('\n', at) + 1);
          if (part.length <= 7000) return out(`${name}\n${part}${tail}`); d = ix.describe(full); return out(`${trimOutput(d.text, 8000)}\n\nDer ganze Quelltext ist lang. Einzelne Methoden zeigt {"query":"${name.split('.').slice(inner ? -2 : -1).join('.')}.methode","source":true}.${tail}`);
        }
        return out(trimOutput(d.text, 9000) + tail);
      },
    },
    {
      name: 'java_build', kind: 'build', mutating: true,
      description: 'Baut und prüft ein Java-Projekt (Gradle, Maven oder einfache .java-Dateien). task: build (Standard), test, run (Programm starten), server (echten Minecraft-Server mit der Mod starten, commands eintippen, beenden), client (Minecraft mit der Mod für den Nutzer öffnen). Bei Fehlern kommen passende Klassen und Methoden als Vorschlag.',
      schema: z.object({ task: z.enum(['build', 'test', 'run', 'server', 'client']).optional(), commands: z.array(z.string()).max(20).optional().describe('nur server: z. B. ["setblock 0 80 0 rubin:rubin_block", "data get block 0 80 0"]'), args: z.array(z.string()).optional().describe('nur run: Programmargumente'), input: z.string().optional().describe('nur run: Eingabe für das Programm'), folder: z.string().optional(), timeout_sec: z.number().min(10).max(3600).optional() }),
      async run(inp, ctx) {
        const p = await look(ctx, inp.folder), task = inp.task || 'build', since = Date.now(), jdk = await S.ensureJdk(ctx, p.want), name = { build: 'Bauen', test: 'Testen', run: 'Programm starten', server: 'Testserver', client: 'Minecraft öffnen' }[task];
        await ctx.perms.requireCommand(p.gradle ? `gradlew ${task}` : p.kind === 'maven' ? `mvn ${task}` : `javac ${task}`, { title: 'Java: ' + name, detail: `Ordner: ${p.dir}`, grantKey: 'java-build' });
        // the first time the libraries are read in, so that the check knows what the game itself brings; later this costs nothing
        const lint = async () => { if (!p.game || (p.mc && P.cmp(p.mc, '1.13') < 0)) return ''; if (p.gradle && !fs.existsSync(path.join(p.dir, '.soul', 'java-classpath.json'))) try { await index(ctx, p, jdk); } catch {} const probs = checkResources(p.dir); return probs.length ? `\n\nIn den Ressourcen fehlt noch etwas, das beim Bauen nicht auffällt:\n${probs.slice(0, 20).map((x) => '- ' + x).join('\n')}` : ''; };
        if ((task === 'server' || task === 'client') && !p.game) throw new Error('Das ist kein Minecraft-Projekt.');
        if (task === 'client') {
          if (p.kind === 'paper') throw new Error('Ein Plugin läuft auf dem Server. Nimm task server.'); const c = await gradle(ctx, p, jdk, ['classes'], { label: 'Bauen' }); if (c.code) return fail(ctx, p, jdk, c, 'Bauen'); const [cmd, pre] = gradleCmd(p.dir), more = await extraJdks(ctx, p); const e = files.background(ctx, 'minecraft', `${path.basename(cmd)} runClient`, () => spawnCmd(cmd, [...pre, ...more, 'runClient', '--console=plain'], { cwd: p.dir, env: { ...process.env, ...S.javaEnv(jdk) } }), p.dir); ctx.progress({ phase: 'step', label: 'Minecraft starten', state: 'on' });
          const end = Date.now() + (inp.timeout_sec || 600) * 1000; while (Date.now() < end && e.exit === null && !ctx.signal.aborted && !/Sound engine started|OpenAL initialized|Created: \d+x\d+x\d+/.test(e.log)) await new Promise((r) => setTimeout(r, 500)); const up = e.exit === null && !ctx.signal.aborted; ctx.progress({ phase: 'step', label: 'Minecraft starten', state: up ? 'done' : 'fail' }); const warn = e.log.split('\n').filter((l) => /Missing texture|Unable to load model|Failed to load|\/ERROR\]/.test(l));
          return { text: up ? `Minecraft ${p.mc || ''} ist mit der Mod offen, der Nutzer kann sie jetzt ausprobieren. Ausgaben liest du mit process_control (name "minecraft").${warn.length ? '\n\nAuffällig:\n' + trimOutput(warn.slice(0, 20).join('\n'), 3000) : ''}${await lint()}` : `Minecraft ist nicht gestartet.\n${crash(p.dir, since) || trouble(e.log)}`, isError: !up };
        }
        if (task === 'server') { const c = await gradle(ctx, p, jdk, ['classes'], { label: 'Bauen' }); if (c.code) return fail(ctx, p, jdk, c, 'Bauen'); const r = await serve(ctx, p, jdk, inp.commands || [], inp.timeout_sec || 900); return { text: r.text + await lint(), isError: !r.ok, display: { type: 'terminal', command: 'Minecraft-Server', output: r.text.slice(0, 8000), code: r.ok ? 0 : 1 } }; }
        if (!p.gradle && p.kind !== 'maven') {
          const src = []; const go = (d, n) => { if (n > 6) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) { if (!/^(\.|node_modules|build|out|target)/.test(e.name)) go(path.join(d, e.name), n + 1); } else if (e.name.endsWith('.java')) src.push(path.join(d, e.name)); } }; go(p.dir, 0); if (!src.length) throw new Error('Hier sind keine .java-Dateien. Ein neues Projekt legst du mit java_project an.'); const out = path.join(p.dir, '.soul', 'classes'), list = path.join(p.dir, '.soul', 'quellen.txt'); await fsp.rm(out, { recursive: true, force: true }); await fsp.mkdir(out, { recursive: true }); await fsp.writeFile(list, src.map((f) => `"${path.relative(p.dir, f).replace(/\\/g, '/')}"`).join('\n')); // relative and read as UTF-8: older compilers on Windows lose umlauts in folder names otherwise
          const c = await runStep(ctx, { label: 'Übersetzen', cmd: path.join(jdk.home, 'bin', WIN ? 'javac.exe' : 'javac'), args: ['-J-Duser.language=en', '-J-Dfile.encoding=UTF-8', '-J-Dstdout.encoding=UTF-8', '-J-Dstderr.encoding=UTF-8', '-encoding', 'UTF-8', '-d', '.soul/classes', '@.soul/quellen.txt'], cwd: p.dir, env: S.javaEnv(jdk), allowFail: true }); if (c.code) return fail(ctx, p, jdk, c, 'Übersetzen'); if (task !== 'run') return { text: `${src.length} Java-Dateien ohne Fehler übersetzt. Starten mit task run, als EXE oder JAR bauen mit build_executable.` }; const main = findJavaMain(src); if (!main) throw new Error('Keine Klasse mit einer main-Methode gefunden.'); return play(ctx, path.join(jdk.home, 'bin', WIN ? 'java.exe' : 'java'), ['-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-cp', '.soul/classes', main, ...(inp.args || [])], p.dir, S.javaEnv(jdk), inp);
        }
        if (task === 'run') { if (p.game) throw new Error('Eine Mod startest du mit task server oder client.'); if (p.gradle) { const c = await gradle(ctx, p, jdk, ['classes'], { label: 'Bauen' }); if (c.code) return fail(ctx, p, jdk, c, 'Bauen'); const [cmd, pre] = gradleCmd(p.dir); return play(ctx, cmd, [...pre, '-I', await runInit(ctx), '-q', 'run', '--console=plain', ...((inp.args || []).length ? ['--args=' + inp.args.join(' ')] : [])], p.dir, S.javaEnv(jdk), inp); } throw new Error('Maven-Programme startest du mit run_command, zum Beispiel mvn exec:java.'); }
        const step = p.gradle ? await gradle(ctx, p, jdk, [task], { label: name, timeoutSec: inp.timeout_sec }) : await runStep(ctx, { label: name, cmd: 'mvn', args: ['-B', task === 'test' ? 'test' : 'package'], cwd: p.dir, env: S.javaEnv(jdk), allowFail: true, timeoutSec: inp.timeout_sec || 1800 }), t = report(p.dir);
        if (step.code) { if (t.bad.length && !/Compilation failed|COMPILATION ERROR/.test(step.output)) return { text: `${t.bad.length} von ${t.n} Tests fehlgeschlagen:\n${t.bad.slice(0, 15).join('\n')}`, isError: true, display: { type: 'terminal', command: name, output: t.bad.join('\n').slice(0, 6000), code: step.code } }; return fail(ctx, p, jdk, step, name); }
        if (p.gradle || p.kind === 'maven') keep.remember(p.dir); const jars = jarsOf(p.dir), warn = [...new Set(step.output.split('\n').filter((l) => /\.java:\d+: warning/.test(l)))].slice(0, 6), text = `${name} erfolgreich (${Math.round((Date.now() - since) / 1000)} s).${t.n ? ` ${t.n} Tests bestanden.` : ''}${task === 'build' && jars[0] ? `\nFertig: ${jars[0]} (${(fs.statSync(jars[0]).size / 1024).toFixed(1)} KB)` : ''}${p.game && task === 'build' ? `\n${p.kind === 'paper' ? 'Kommt in den Ordner plugins des Servers.' : `Kommt in den Ordner mods von Minecraft ${p.mc || ''}${p.kind === 'fabric' ? ', zusammen mit der Fabric API' : ''}.`} Ob sie im Spiel läuft, zeigt erst task server.` : ''}${warn.length ? '\nHinweise des Compilers:\n' + warn.join('\n') : ''}${await lint()}`; return { text, display: task === 'build' && jars[0] ? { type: 'build', name: path.basename(p.dir), language: P.LABEL[p.kind] || 'Java', ms: step.ms, files: [inspectArtifact(jars[0])] } : { type: 'terminal', command: name, output: text, code: 0 } };
      },
    },
    {
      name: 'java_setup', kind: 'build', mutating: true,
      description: 'Zeigt, welches Java da ist, und richtet fehlendes ein (ohne Administratorrechte, nach Zustimmung). java_project und java_build machen das bei Bedarf von selbst.',
      schema: z.object({ version: z.union([z.literal(21), z.literal(25)]).optional().describe('leer = nur nachsehen') }),
      async run(inp, ctx) { const have = S.jdks(ctx.tools); if (inp.version && !have.some((j) => j.version === inp.version)) { const j = await S.installJdk(ctx, inp.version); return { text: `Java ${j.version} ist eingerichtet: ${j.home}` }; } return { text: have.length ? 'Vorhanden:\n' + have.map((j) => `- Java ${j.version}: ${j.home}`).join('\n') : 'Auf diesem PC ist noch kein Java zum Programmieren. Mit version 25 richtest du es ein.' }; },
    },
    pixelTool(projectDir, trackBefore),
  ];
}
/** Runs the finished program and shows what it prints. */
async function play(ctx, cmd, args, cwd, env, inp) { const t0 = Date.now(), child = spawnCmd(cmd, args, { cwd, env: { ...process.env, ...env } }); let out = '', over = false; const add = (d) => { const s = d.toString('utf8'); out = (out + s).slice(-200000); ctx.progress({ phase: 'output', stream: 'stdout', chunk: s }); }; child.stdout.on('data', add); child.stderr.on('data', add); child.stdin.on('error', () => {}); child.stdin.end(inp.input || ''); const stop = () => killTree(child); ctx.signal.addEventListener('abort', stop, { once: true });
  const code = await new Promise((ok) => { const t = setTimeout(() => { over = true; stop(); }, (inp.timeout_sec || 60) * 1000); child.on('error', (e) => { out += e.message; clearTimeout(t); ok(-1); }); child.on('exit', (c) => setTimeout(() => { clearTimeout(t); ok(c === null ? -1 : c); }, 150)); }); ctx.signal.removeEventListener('abort', stop); if (ctx.signal.aborted) throw Object.assign(new Error('Abgebrochen'), { name: 'AbortError' });
  const text = `${over ? `Nach ${inp.timeout_sec || 60} s beendet. Programme mit Fenster oder Endlosschleife startest du mit start_process.` : `Beendet mit Code ${code} (${Math.round((Date.now() - t0) / 1000)} s).`}\nAusgabe:\n${trimOutput(out, 9000) || '(keine)'}`; return { text, isError: !over && code !== 0, display: { type: 'terminal', command: 'Java-Programm', code, output: out.slice(-6000) } }; }
module.exports = { tools, gradle, png, color, importNote, trouble, crash, look, bodyOf, NETWORK, missing, noMember };
