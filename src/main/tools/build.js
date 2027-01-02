'use strict';
// Compile & package programs into real executables (EXE, JAR, app images, installers), toolchain detection
// and installation (winget, always with confirmation), artifact verification, ZIP archives.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { z } = require('zod/v4');
const { projectDir, killTree, trimOutput, safeName } = require('./files');
const { createZip, collect, readZip, extractZip } = require('../zip');

const WIN = process.platform === 'win32';
const SKIP = new Set(['node_modules', '.git', '.soul', 'release', 'target', 'build', 'dist', 'out', 'bin', 'obj', '.gradle', '.idea', '.vscode', '__pycache__', '.venv', 'venv']);

// ------------------------------------------------------------------ command resolution & PATH
function exists(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }
/** Find an executable on PATH. On Windows only real executables count (PATHEXT): Maven, npm etc. ship an
 *  extension-less shell script next to mvn.cmd / npm.cmd, which Windows cannot start. */
function resolveCmd(cmd, { platform = process.platform, pathEnv = process.env.PATH, pathext = process.env.PATHEXT } = {}) {
  const win = platform === 'win32';
  const P = path; // native path ops; only the executable rules depend on the target platform
  const exts = (pathext || '.COM;.EXE;.BAT;.CMD').toLowerCase().split(';').filter(Boolean);
  const hasExt = win && exts.includes(P.extname(cmd).toLowerCase());
  if (P.isAbsolute(cmd)) return exists(cmd) && (!win || hasExt) ? cmd : null;
  const tries = win ? (hasExt ? [''] : exts) : [''];
  for (const dir of (pathEnv || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const e of tries) { const f = P.join(dir.replace(/^"|"$/g, ''), cmd + e); if (exists(f)) return f; }
  }
  return null;
}
function addToPath(dir) {
  if (!dir || !fs.existsSync(dir)) return false;
  const parts = (process.env.PATH || '').split(path.delimiter);
  if (parts.some((p) => path.resolve(p).toLowerCase() === path.resolve(dir).toLowerCase())) return false;
  process.env.PATH = dir + path.delimiter + process.env.PATH;
  return true;
}
function globDirs(base, re) { try { return fs.readdirSync(base).filter((d) => re.test(d)).sort().reverse().map((d) => path.join(base, d)); } catch { return []; } }

/** Every Python on this PC that can be started, best guess first. */
const pythons = () => (WIN ? [['py', ['-3']], ['python', []], ['python3', []]] : [['python3', []], ['python', []]]).filter((c) => resolveCmd(c[0]));

/** .NET can be installed several times, often only to run programs. Puts the one that can also build first; null if there is none. */
function dotnetSdk() {
  const exe = WIN ? 'dotnet.exe' : 'dotnet', dirs = [...(process.env.PATH || '').split(path.delimiter), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'dotnet'), path.join(os.homedir(), '.dotnet')].filter(Boolean).map((d) => d.replace(/^"|"$/g, ''));
  for (const d of dirs) { const f = path.join(d, exe); if (!exists(f)) continue; let root = d; try { root = path.dirname(fs.realpathSync(f)); } catch {} if (!globDirs(path.join(root, 'sdk'), /^\d+\./).length) continue; process.env.PATH = [d, ...(process.env.PATH || '').split(path.delimiter).filter((p) => p !== d)].join(path.delimiter); return f; }
  return null;
}

/** Windows: pick up PATH changes from installers (registry) and common SDK folders without restarting Soul. */
async function refreshPath() {
  if (!WIN) return;
  const q = (key) => new Promise((res) => execFile('reg', ['query', key, '/v', 'Path'], { windowsHide: true }, (e, out) => res(e ? '' : ((/Path\s+REG_(?:EXPAND_)?SZ\s+(.*)/i.exec(out) || [])[1] || ''))));
  const sys = await q('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment');
  const usr = await q('HKCU\\Environment');
  const expand = (s) => s.replace(/%([^%]+)%/g, (m, v) => process.env[v] || process.env[v.toUpperCase()] || m);
  for (const d of [...expand(usr).split(';'), ...expand(sys).split(';')].reverse()) if (d.trim()) addToPath(d.trim());
  const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
  const local = process.env.LOCALAPPDATA || '';
  const extra = [
    process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin'),
    ...pf.flatMap((p) => [...globDirs(path.join(p, 'Eclipse Adoptium'), /jdk/i), ...globDirs(path.join(p, 'Java'), /jdk/i), ...globDirs(path.join(p, 'Microsoft'), /^jdk/i), ...globDirs(path.join(p, 'Zulu'), /jdk/i)].map((d) => path.join(d, 'bin'))),
    ...globDirs(path.join(local, 'Microsoft', 'WinGet', 'Packages'), /WinLibs/i).flatMap((d) => [path.join(d, 'mingw64', 'bin'), path.join(d, 'mingw32', 'bin')]),
    'C:\\msys64\\ucrt64\\bin', 'C:\\msys64\\mingw64\\bin', 'C:\\mingw64\\bin',
    path.join(os.homedir(), '.cargo', 'bin'), 'C:\\Program Files\\Go\\bin', path.join(os.homedir(), 'go', 'bin'),
    ...pf.map((p) => path.join(p, 'NSIS')), ...pf.map((p) => path.join(p, 'Inno Setup 6')), ...pf.map((p) => path.join(p, 'dotnet')), ...pf.map((p) => path.join(p, 'nodejs')),
    path.join(local, 'Microsoft', 'WinGet', 'Links'), ...globDirs(path.join(local, 'Microsoft', 'WinGet', 'Packages'), /^(UPX\.|zig\.|nim\.|DEVCOM\.Lua|Oven-sh|DenoLand|GodotEngine)/i).flatMap((d) => [d, ...globDirs(d, /./).filter((x) => { try { return fs.statSync(x).isDirectory(); } catch { return false; } }).flatMap((x) => [x, path.join(x, 'bin')])]),
    ...pf.flatMap((p) => globDirs(path.join(p, 'Blender Foundation'), /blender/i)), ...pf.map((p) => path.join(p, 'CMake', 'bin')),
    ...globDirs(path.join(local, 'Programs', 'Python'), /^Python3/i).flatMap((d) => [d, path.join(d, 'Scripts')]),
  ];
  for (const d of extra) addToPath(d);
  dotnetSdk();
}

function winQuote(a) { a = String(a); return /[\s"&|<>^()%!]/.test(a) || a === '' ? '"' + a.replace(/"/g, '""') + '"' : a; }
function spawnCmd(cmd, args, opts = {}) {
  const full = resolveCmd(cmd) || cmd;
  if (WIN && /\.(cmd|bat)$/i.test(full)) {
    const line = [full, ...args].map(winQuote).join(' ');
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], { ...opts, windowsVerbatimArguments: true, windowsHide: true });
  }
  return spawn(full, args, { ...opts, windowsHide: true });
}

/** Run one build step, streaming output to the UI. */
function runStep(ctx, { label, cmd, args = [], cwd, env, timeoutSec = 1800, allowFail = false, raw = null }) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    ctx.progress({ phase: 'step', label, state: 'on' });
    ctx.progress({ phase: 'output', stream: 'cmd', chunk: `\n❯ ${raw || [cmd, ...args].join(' ')}\n` });
    let child;
    try { child = raw ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${raw}"`], { cwd, env: { ...process.env, ...env }, windowsVerbatimArguments: true, windowsHide: true }) : spawnCmd(cmd, args, { cwd, env: { ...process.env, ...env } }); }
    catch (e) { return reject(e); }
    let out = '';
    const onData = (stream) => (d) => { const s = d.toString('utf8'); out += s; if (out.length > 400000) out = out.slice(-300000); ctx.progress({ phase: 'output', stream, chunk: s }); };
    child.stdout.on('data', onData('stdout')); child.stderr.on('data', onData('stderr'));
    const timer = setTimeout(() => { out += '\n[Zeitlimit erreicht – abgebrochen]'; killTree(child); setTimeout(() => finish(child.exitCode), 5000); }, timeoutSec * 1000);
    const onAbort = () => { killTree(child); setTimeout(() => finish(child.exitCode), 5000); };
    ctx.signal.addEventListener('abort', onAbort, { once: true });
    child.on('error', (e) => { clearTimeout(timer); ctx.progress({ phase: 'step', label, state: 'fail' }); reject(new Error(`${label}: ${cmd} konnte nicht gestartet werden (${e.code === 'ENOENT' ? 'nicht installiert' : e.message})`)); });
    // Resolve when the process EXITS: build tools like the Gradle daemon can keep the output pipes open
    // long after the build finished (seen on Windows), so waiting for 'close' alone could hang.
    let finished = false;
    const finish = (code) => {
      if (finished) return; finished = true;
      clearTimeout(timer); ctx.signal.removeEventListener('abort', onAbort);
      try { child.stdout.destroy(); child.stderr.destroy(); } catch {}
      const step = { label, code, ms: Date.now() - t0, output: out };
      if (ctx.signal.aborted) return reject(Object.assign(new Error('Abgebrochen'), { name: 'AbortError' }));
      ctx.progress({ phase: 'step', label, state: code === 0 || allowFail ? 'done' : 'fail' });
      if (code !== 0 && !allowFail) { const e = new Error(`${label} fehlgeschlagen (Exit ${code}):\n${trimOutput(out, 12000)}`); e.step = step; return reject(e); }
      resolve(step);
    };
    child.on('close', (code) => finish(code));
    child.on('exit', (code) => setTimeout(() => finish(code), 1500));
  });
}

// ------------------------------------------------------------------ toolchains
const PROBES = [
  { id: 'java', label: 'Java (JDK)', cmds: [['javac', ['-version']]], also: [['jar', ['--version']], ['jpackage', ['--version']]] },
  { id: 'maven', label: 'Maven', cmds: [['mvn', ['-v']]] },
  { id: 'gradle', label: 'Gradle', cmds: [['gradle', ['-v']]] },
  { id: 'python', label: 'Python', cmds: WIN ? [['py', ['-3', '--version']], ['python', ['--version']]] : [['python3', ['--version']], ['python', ['--version']]] },
  { id: 'pyinstaller', label: 'PyInstaller', cmds: WIN ? [['py', ['-3', '-m', 'PyInstaller', '--version']], ['python', ['-m', 'PyInstaller', '--version']]] : [['python3', ['-m', 'PyInstaller', '--version']]] },
  { id: 'node', label: 'Node.js', cmds: [['node', ['-v']]], also: [['npm', ['-v']]] },
  { id: 'dotnet', label: '.NET SDK', cmds: [['dotnet', ['--version']]] },
  { id: 'gcc', label: 'GCC / MinGW (C/C++)', cmds: [['g++', ['--version']], ['x86_64-w64-mingw32-g++', ['--version']], ['gcc', ['--version']]] },
  { id: 'clang', label: 'Clang', cmds: [['clang++', ['--version']]] },
  { id: 'msvc', label: 'Visual C++ (MSVC)', special: 'msvc' },
  { id: 'rust', label: 'Rust (cargo)', cmds: [['cargo', ['--version']]] },
  { id: 'go', label: 'Go', cmds: [['go', ['version']]] },
  { id: 'zig', label: 'Zig', cmds: [['zig', ['version']]] },
  { id: 'nim', label: 'Nim', cmds: [['nim', ['--version']]] },
  { id: 'kotlin', label: 'Kotlin', cmds: [['kotlinc', ['-version']]] },
  { id: 'dart', label: 'Dart', cmds: [['dart', ['--version']]] },
  { id: 'swift', label: 'Swift', cmds: [['swiftc', ['--version']]] },
  { id: 'pascal', label: 'Free Pascal', cmds: [['fpc', ['-iV']]] },
  { id: 'haskell', label: 'Haskell (GHC)', cmds: [['ghc', ['--version']]] },
  { id: 'lua', label: 'Lua', cmds: [['lua', ['-v']], ['lua54', ['-v']], ['luajit', ['-v']]] },
  { id: 'php', label: 'PHP', cmds: [['php', ['-v']]] },
  { id: 'ruby', label: 'Ruby', cmds: [['ruby', ['-v']]] },
  { id: 'cmake', label: 'CMake', cmds: [['cmake', ['--version']]] },
  { id: 'godot', label: 'Godot', cmds: [['godot', ['--version']], ['godot_console', ['--version']]] },
  { id: 'blender', label: 'Blender', cmds: [['blender', ['--version']]] },
  { id: 'upx', label: 'UPX (EXE komprimieren)', cmds: [['upx', ['--version']]] },
  { id: 'nsis', label: 'NSIS (Installer)', cmds: [['makensis', [WIN ? '/VERSION' : '-VERSION']]] },
  { id: 'innosetup', label: 'Inno Setup', cmds: [['iscc', ['/?']]] },
  { id: 'git', label: 'Git', cmds: [['git', ['--version']]] },
  { id: 'winget', label: 'winget (Paketmanager)', cmds: [['winget', ['--version']]], winOnly: true },
];
function probe(cmd, args) {
  return new Promise((res) => {
    const full = resolveCmd(cmd); if (!full) return res(null);
    const child = spawnCmd(cmd, args, {});
    let out = ''; const t = setTimeout(() => { killTree(child); res(null); }, 12000);
    child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
    child.on('error', () => { clearTimeout(t); res(null); });
    child.on('close', (code) => {
      clearTimeout(t);
      const lines = out.trim().split('\n').map((l) => l.trim()).filter((l) => l && !/^(Picked up|NOTE: Picked up|WARNING)/i.test(l));
      res(code === 0 || lines.length ? { path: full, version: (lines.find((l) => /\d+\.\d+/.test(l)) || lines[0] || '').slice(0, 120), code } : null);
    });
  });
}
function vswhere() {
  if (!WIN) return null;
  const vw = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (!exists(vw)) return Promise.resolve(null);
  return new Promise((res) => execFile(vw, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { windowsHide: true }, (e, out) => {
    const dir = (out || '').trim(); const bat = dir && path.join(dir, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
    res(bat && exists(bat) ? { path: bat, version: path.basename(dir) } : null);
  }));
}
async function detectToolchains() {
  await refreshPath();
  const result = {};
  await Promise.all(PROBES.map(async (p) => {
    if (p.winOnly && !WIN) return;
    let found = null;
    if (p.special === 'msvc') found = await vswhere();
    else if (p.id === 'dotnet' && !dotnetSdk()) found = null;
    else for (const [c, a] of p.cmds) { found = await probe(c, a); if (found) { found.cmd = c; break; } }
    const extras = {};
    if (found && p.also) for (const [c, a] of p.also) extras[c] = !!(await probe(c, a));
    result[p.id] = { label: p.label, found: !!found, ...(found || {}), ...(Object.keys(extras).length ? { tools: extras } : {}) };
  }));
  const ordered = {};
  for (const p of PROBES) if (result[p.id]) ordered[p.id] = result[p.id];
  return ordered;
}

// winget package IDs for one-click installation (each install needs the user's confirmation)
const INSTALLABLE = {
  jdk: { winget: 'EclipseAdoptium.Temurin.21.JDK', label: 'Java JDK 21 (Eclipse Temurin) – javac, jar, jpackage' },
  python: { winget: 'Python.Python.3.13', label: 'Python 3.13' },
  pyinstaller: { pip: 'pyinstaller', label: 'PyInstaller (Python → EXE)' },
  node: { winget: 'OpenJS.NodeJS.LTS', label: 'Node.js LTS' },
  dotnet: { winget: 'Microsoft.DotNet.SDK.10', label: '.NET 10 SDK (C#)' },
  mingw: { winget: 'BrechtSanders.WinLibs.POSIX.UCRT', label: 'MinGW-w64 GCC (C/C++)' },
  msvc: { winget: 'Microsoft.VisualStudio.2022.BuildTools', label: 'Visual Studio Build Tools (C++, groß ~3 GB)', extra: ['--override', '--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended'] },
  rust: { winget: 'Rustlang.Rustup', label: 'Rust (rustup)' },
  go: { winget: 'GoLang.Go', label: 'Go' },
  git: { winget: 'Git.Git', label: 'Git' },
  nsis: { winget: 'NSIS.NSIS', label: 'NSIS (Windows-Installer)' },
  innosetup: { winget: 'JRSoftware.InnoSetup', label: 'Inno Setup (Windows-Installer)' },
  upx: { winget: 'UPX.UPX', label: 'UPX (EXE komprimieren)' },
  zig: { winget: 'zig.zig', label: 'Zig' },
  nim: { winget: 'nim.nim', label: 'Nim' },
  swift: { winget: 'Swift.Toolchain', label: 'Swift' },
  lua: { winget: 'DEVCOM.Lua', label: 'Lua' },
  ruby: { winget: 'RubyInstallerTeam.RubyWithDevKit.3.4', label: 'Ruby' },
  bun: { winget: 'Oven-sh.Bun', label: 'Bun (JavaScript/TypeScript)' },
  deno: { winget: 'DenoLand.Deno', label: 'Deno (JavaScript/TypeScript)' },
  cmake: { winget: 'Kitware.CMake', label: 'CMake' },
  gh: { winget: 'GitHub.cli', label: 'GitHub CLI (Pull Requests, Issues, Releases)' },
  ffmpeg: { winget: 'Gyan.FFmpeg', label: 'FFmpeg (Video und Ton)' },
  godot: { winget: 'GodotEngine.GodotEngine', label: 'Godot (Spiele-Engine)' },
  blender: { winget: 'BlenderFoundation.Blender', label: 'Blender (3D)' },
};

// ------------------------------------------------------------------ artifact verification
function inspectArtifact(file) {
  const buf = fs.readFileSync(file);
  const info = { path: file, size: buf.length };
  if (buf.length >= 64 && buf.toString('ascii', 0, 2) === 'MZ') {
    const pe = buf.readUInt32LE(0x3c);
    if (pe + 24 > buf.length || buf.toString('ascii', pe, pe + 4) !== 'PE\0\0') return { ...info, kind: 'exe', verified: false, problem: 'PE-Signatur fehlt' };
    const machine = buf.readUInt16LE(pe + 4);
    const opt = pe + 24; const magic = buf.readUInt16LE(opt);
    const subsystem = buf.readUInt16LE(opt + 68);
    const ch = buf.readUInt16LE(pe + 22);
    return { ...info, kind: ch & 0x2000 ? 'dll' : 'exe', verified: !!(ch & 0x0002), arch: { 0x8664: 'x64', 0x14c: 'x86', 0xaa64: 'ARM64' }[machine] || '0x' + machine.toString(16), format: magic === 0x20b ? 'PE32+' : 'PE32', subsystem: { 2: 'GUI (Fenster)', 3: 'Konsole' }[subsystem] || String(subsystem), problem: ch & 0x0002 ? null : 'nicht als ausführbar markiert' };
  }
  if (buf.length > 4 && buf.toString('ascii', 0, 2) === 'PK') {
    let entries; try { entries = readZip(buf); } catch (e) { return { ...info, kind: 'zip', verified: false, problem: e.message }; }
    if (/\.jar$/i.test(file)) {
      const mf = entries.find((e) => e.name.toUpperCase() === 'META-INF/MANIFEST.MF');
      const manifest = mf ? mf.read().toString('utf8') : '';
      const main = (/^Main-Class:\s*(.+)$/mi.exec(manifest) || [])[1];
      const classes = entries.filter((e) => e.name.endsWith('.class')).length;
      const plugin = entries.some((e) => /^(plugin|paper-plugin|bungee)\.yml$/.test(e.name)) ? 'Minecraft-Plugin' : entries.some((e) => e.name === 'fabric.mod.json') ? 'Fabric-Mod' : entries.some((e) => /mods\.toml$/.test(e.name)) ? 'Forge/NeoForge-Mod' : null;
      return { ...info, kind: 'jar', verified: classes > 0, mainClass: main ? main.trim() : null, classes, plugin, problem: classes ? null : 'enthält keine .class-Dateien' };
    }
    return { ...info, kind: 'zip', verified: true, files: entries.length };
  }
  if (buf.length > 4 && buf[0] === 0x7f && buf.toString('ascii', 1, 4) === 'ELF') return { ...info, kind: 'elf', verified: true, problem: null };
  return { ...info, kind: 'unknown', verified: false, problem: 'unbekanntes Dateiformat' };
}

// ------------------------------------------------------------------ project helpers
async function walkFiles(root, exts, max = 5000) {
  const out = [];
  async function rec(d) {
    if (out.length >= max) return;
    let es; try { es = await fsp.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name) && !e.name.startsWith('.')) await rec(f); }
      else if (exts.some((x) => e.name.toLowerCase().endsWith(x))) out.push(f);
    }
  }
  await rec(root); return out;
}
async function detectLanguage(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  if (has('pom.xml')) return 'maven';
  if (has('build.gradle') || has('build.gradle.kts')) return 'gradle';
  if ((await fsp.readdir(dir)).some((f) => /\.(cs|fs)proj$/.test(f))) return 'csharp';
  if (has('Cargo.toml')) return 'rust';
  if (has('go.mod')) return 'go';
  if (has('package.json')) { try { const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); if ((p.devDependencies && p.devDependencies.electron) || (p.dependencies && p.dependencies.electron)) return 'electron'; } catch {} return 'node'; }
  for (const [lang, ext] of [['kotlin', '.kt'], ['zig', '.zig'], ['nim', '.nim'], ['dart', '.dart'], ['swift', '.swift'], ['pascal', '.pas'], ['haskell', '.hs']]) if ((await walkFiles(dir, [ext], 1)).length) return lang;
  if ((await walkFiles(dir, ['.java'], 1)).length) return 'java';
  if ((await walkFiles(dir, ['.py'], 1)).length) return 'python';
  if ((await walkFiles(dir, ['.cpp', '.cc', '.cxx'], 1)).length) return 'cpp';
  if ((await walkFiles(dir, ['.c'], 1)).length) return 'c';
  if ((await walkFiles(dir, ['.go'], 1)).length) return 'go';
  if ((await walkFiles(dir, ['.cs'], 1)).length) return 'csharp';
  return null;
}
/** Class to start: the classic main first, then the short form newer Java allows. Names may contain umlauts. */
function findJavaMain(files) {
  for (const re of [/public\s+static\s+(final\s+)?void\s+main\s*\(/, /^\s*(static\s+)?void\s+main\s*\(/m]) for (const f of files) {
    const src = fs.readFileSync(f, 'utf8'); if (!re.test(src)) continue;
    const pkg = (/^\s*package\s+([\p{L}\p{N}_$.]+)\s*;/mu.exec(src) || [])[1]; return (pkg ? pkg + '.' : '') + path.basename(f, '.java');
  }
  return null;
}
function pickNewest(files) { return files.map((f) => [f, fs.statSync(f).mtimeMs]).sort((a, b) => b[1] - a[1]).map((x) => x[0])[0] || null; }
function listDir(d, re) { try { return fs.readdirSync(d).filter((f) => re.test(f)).map((f) => path.join(d, f)); } catch { return []; } }
async function copyDir(src, dst) { await fsp.rm(dst, { recursive: true, force: true }); await fsp.cp(src, dst, { recursive: true }); }

// ------------------------------------------------------------------ recipes
async function jpackageImage(ctx, { dir, name, jarPath, mainClass, gui, icon, type }) {
  if (!resolveCmd('jpackage')) throw new Error('jpackage fehlt (Teil des JDK ab Version 14). Installiere das JDK mit install_toolchain("jdk").');
  const work = path.join(dir, '.soul', 'build', 'jpackage');
  const input = path.join(work, 'input');
  await fsp.rm(work, { recursive: true, force: true }); await fsp.mkdir(input, { recursive: true });
  await fsp.copyFile(jarPath, path.join(input, path.basename(jarPath)));
  const libDir = path.join(path.dirname(jarPath), 'lib');
  if (fs.existsSync(libDir)) await fsp.cp(libDir, path.join(input, 'lib'), { recursive: true });
  const args = ['--type', type === 'installer' ? (WIN ? 'exe' : 'app-image') : 'app-image', '--name', name, '--input', input, '--main-jar', path.basename(jarPath), '--dest', path.join(work, 'out'), '--app-version', '1.0.0'];
  if (mainClass) args.push('--main-class', mainClass);
  if (WIN && !gui) args.push('--win-console');
  if (type === 'installer' && WIN) args.push('--win-menu', '--win-shortcut', '--win-dir-chooser');
  if (icon) args.push('--icon', icon);
  await runStep(ctx, { label: type === 'installer' ? 'Installer (jpackage)' : 'EXE mit Java-Laufzeit (jpackage)', cmd: 'jpackage', args, cwd: dir });
  const release = path.join(dir, 'release');
  if (type === 'installer' && WIN) {
    const exe = pickNewest(listDir(path.join(work, 'out'), /\.exe$/i));
    const dst = path.join(release, path.basename(exe)); await fsp.copyFile(exe, dst); return { primary: dst, extra: [] };
  }
  const appDir = path.join(release, name + '-app');
  await copyDir(path.join(work, 'out', name), appDir);
  const exe = WIN ? path.join(appDir, name + '.exe') : path.join(appDir, 'bin', name);
  return { primary: exe, folder: appDir, extra: [] };
}

/** Compilers that turn one main file into one program. */
async function simple(ctx, o, r) {
  if (!resolveCmd(r.cmd)) throw new Error(`${r.cmd} fehlt.${r.tool ? ` Mit install_toolchain("${r.tool}") installieren.` : ' Mit install_toolchain(search) suchen und installieren.'}`);
  const files = await walkFiles(o.dir, [r.ext]); if (!files.length) throw new Error(`Keine ${r.ext}-Dateien gefunden.`);
  const entry = o.entry ? path.resolve(o.dir, o.entry) : r.all ? files : files.find((f) => r.main.test(path.basename(f))) || files[0];
  const release = path.join(o.dir, 'release'); await fsp.mkdir(release, { recursive: true }); const out = path.join(release, o.name + (WIN || o.target === 'windows' ? '.exe' : ''));
  await runStep(ctx, { label: `Kompilieren (${r.cmd})`, cmd: r.cmd, args: [...r.args(entry, out), ...(o.extra_args || [])], cwd: o.dir }); return { primary: out };
}

const RECIPES = {
  async java(ctx, o) {
    for (const t of ['javac', 'jar']) if (!resolveCmd(t)) throw new Error(`${t} fehlt – das Java JDK ist nicht installiert. Mit install_toolchain("jdk") installieren.`);
    const sources = await walkFiles(o.dir, ['.java']);
    if (!sources.length) throw new Error('Keine .java-Dateien gefunden.');
    const mainClass = o.main_class || findJavaMain(sources);
    if (!mainClass) throw new Error('Keine main-Methode gefunden – main_class angeben.');
    const work = path.join(o.dir, '.soul', 'build', 'java'); const classes = path.join(work, 'classes');
    await fsp.rm(work, { recursive: true, force: true }); await fsp.mkdir(classes, { recursive: true });
    await fsp.writeFile(path.join(work, 'sources.txt'), sources.map((s) => '"' + s.replace(/\\/g, '/') + '"').join('\n'));
    const libs = listDir(path.join(o.dir, 'lib'), /\.jar$/i).concat(listDir(path.join(o.dir, 'libs'), /\.jar$/i));
    const args = ['-encoding', 'UTF-8', '-d', classes];
    if (libs.length) args.push('-cp', libs.join(path.delimiter));
    args.push('@' + path.join(work, 'sources.txt'));
    await runStep(ctx, { label: `Kompilieren (${sources.length} Java-Dateien)`, cmd: 'javac', args, cwd: o.dir });
    for (const res of ['src/main/resources', 'resources', 'assets']) { const r = path.join(o.dir, res); if (fs.existsSync(r)) await fsp.cp(r, path.join(classes, res === 'assets' ? 'assets' : ''), { recursive: true }); }
    const release = path.join(o.dir, 'release'); await fsp.mkdir(release, { recursive: true });
    const jarPath = path.join(release, o.name + '.jar');
    let mf = `Manifest-Version: 1.0\nMain-Class: ${mainClass}\nCreated-By: Soul\n`;
    if (libs.length) { await fsp.mkdir(path.join(release, 'lib'), { recursive: true }); for (const l of libs) await fsp.copyFile(l, path.join(release, 'lib', path.basename(l))); mf += `Class-Path: ${libs.map((l) => 'lib/' + path.basename(l)).join(' ')}\n`; }
    await fsp.writeFile(path.join(work, 'MANIFEST.MF'), mf);
    await runStep(ctx, { label: 'JAR packen', cmd: 'jar', args: ['--create', '--file', jarPath, '--manifest', path.join(work, 'MANIFEST.MF'), '-C', classes, '.'], cwd: o.dir });
    if (o.output_type === 'jar') return { primary: jarPath, runJar: jarPath };
    const img = await jpackageImage(ctx, { dir: o.dir, name: o.name, jarPath, mainClass, gui: o.gui, icon: o.icon, type: o.output_type });
    return { ...img, extra: [jarPath], runJar: jarPath };
  },
  async maven(ctx, o) {
    const mvn = fs.existsSync(path.join(o.dir, WIN ? 'mvnw.cmd' : 'mvnw')) ? path.join(o.dir, WIN ? 'mvnw.cmd' : 'mvnw') : 'mvn';
    if (mvn === 'mvn' && !resolveCmd('mvn')) throw new Error('Maven fehlt. Mit install_toolchain(winget_id: …) installieren (vorher install_toolchain search "maven") oder einen Maven-Wrapper (mvnw) ins Projekt legen.');
    await runStep(ctx, { label: 'Maven-Build', cmd: mvn, args: ['-B', 'package', ...(o.skip_tests ? ['-DskipTests'] : [])], cwd: o.dir });
    const jars = listDir(path.join(o.dir, 'target'), /\.jar$/i).filter((f) => !/(sources|javadoc|original-)/i.test(path.basename(f)));
    return RECIPES._javaArtifact(ctx, o, jars);
  },
  async gradle(ctx, o) {
    const wrapper = path.join(o.dir, WIN ? 'gradlew.bat' : 'gradlew');
    const cmd = fs.existsSync(wrapper) ? wrapper : 'gradle';
    if (cmd === 'gradle' && !resolveCmd('gradle')) throw new Error('Gradle fehlt und das Projekt hat keinen Gradle-Wrapper (gradlew). Mit „gradle wrapper“ einen anlegen oder Gradle installieren.');
    if (!WIN && cmd === wrapper) { try { fs.chmodSync(wrapper, 0o755); } catch {} }
    const buildFile = ['build.gradle', 'build.gradle.kts'].map((f) => path.join(o.dir, f)).find((f) => fs.existsSync(f));
    const txt = buildFile ? fs.readFileSync(buildFile, 'utf8') : '';
    const task = /shadow/i.test(txt) ? 'shadowJar' : /remapJar|fabric-loom/i.test(txt) ? 'build' : 'build';
    await runStep(ctx, { label: `Gradle ${task}`, cmd, args: [task, '--console=plain', '--no-daemon', ...(o.skip_tests ? ['-x', 'test'] : [])], cwd: o.dir });
    const jars = listDir(path.join(o.dir, 'build', 'libs'), /\.jar$/i).filter((f) => !/(-sources|-javadoc|-plain|-dev)\.jar$/i.test(f));
    return RECIPES._javaArtifact(ctx, o, jars);
  },
  async _javaArtifact(ctx, o, jars) {
    if (!jars.length) throw new Error('Build lief, aber es wurde keine JAR-Datei gefunden.');
    const jar = jars.find((f) => /-all\.jar$/i.test(f)) || jars.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
    const release = path.join(o.dir, 'release'); await fsp.mkdir(release, { recursive: true });
    const dst = path.join(release, path.basename(jar)); await fsp.copyFile(jar, dst);
    if (o.output_type === 'jar') return { primary: dst, runJar: dst };
    const info = inspectArtifact(dst);
    if (!info.mainClass && !o.main_class) throw new Error('Die JAR hat keine Main-Class (z. B. Minecraft-Plugins/Mods sind keine eigenständigen Programme) – output_type "jar" verwenden.');
    const img = await jpackageImage(ctx, { dir: o.dir, name: o.name, jarPath: dst, mainClass: o.main_class || info.mainClass, gui: o.gui, icon: o.icon, type: o.output_type });
    return { ...img, extra: [dst], runJar: dst };
  },
  async python(ctx, o) {
    const all = pythons(); if (!all.length) throw new Error('Python fehlt – mit install_toolchain("python") installieren.');
    let py = null; for (const c of all) { const r = await probe(c[0], [...c[1], '-m', 'PyInstaller', '--version']); if (r && r.code === 0) { py = c; break; } } // several Pythons can be installed, only one of them may have it
    if (!py) throw new Error('PyInstaller fehlt – mit install_toolchain("pyinstaller") installieren.');
    let entry = o.entry && path.resolve(o.dir, o.entry);
    if (!entry) { const files = await walkFiles(o.dir, ['.py']); entry = files.find((f) => /^(main|app|__main__|run)\.py$/i.test(path.basename(f))) || files.find((f) => /__name__\s*==\s*['"]__main__['"]/.test(fs.readFileSync(f, 'utf8'))); }
    if (!entry) throw new Error('Kein Python-Einstiegspunkt gefunden – entry angeben (z. B. main.py).');
    const work = path.join(o.dir, '.soul', 'build', 'pyinstaller');
    const release = path.join(o.dir, 'release');
    const args = [...py[1], '-m', 'PyInstaller', '--noconfirm', '--clean', '--onefile', '--name', o.name, '--distpath', release, '--workpath', work, '--specpath', work];
    if (o.gui) args.push('--windowed');
    if (o.icon) args.push('--icon', o.icon);
    for (const d of ['assets', 'data', 'resources', 'images', 'sounds']) { const p = path.join(o.dir, d); if (fs.existsSync(p)) args.push('--add-data', `${p}${WIN ? ';' : ':'}${d}`); }
    if (o.extra_args) args.push(...o.extra_args);
    args.push(entry);
    await runStep(ctx, { label: 'PyInstaller (Python → EXE)', cmd: py[0], args, cwd: o.dir });
    return { primary: path.join(release, o.name + (WIN ? '.exe' : '')) };
  },
  async csharp(ctx, o) {
    if (!dotnetSdk()) throw new Error('.NET SDK fehlt – mit install_toolchain("dotnet") installieren.');
    let proj = (await fsp.readdir(o.dir)).find((f) => /\.(cs|fs|vb)proj$/.test(f));
    if (!proj) { // loose .cs files: the compiler needs a project file
      const v = await probe('dotnet', ['--version']); const major = (/(\d+)\./.exec((v && v.version) || '') || [])[1] || '8'; proj = o.name + '.csproj';
      const src = (await walkFiles(o.dir, ['.cs'])).map((f) => fs.readFileSync(f, 'utf8')).join('\n'); const forms = /System\.Windows\.Forms/.test(src), wpf = /System\.Windows\.(Controls|Media)|PresentationFramework/.test(src);
      await fsp.writeFile(path.join(o.dir, proj), `<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <OutputType>${o.gui || forms || wpf ? 'WinExe' : 'Exe'}</OutputType>\n    <TargetFramework>net${major}.0${forms || wpf ? '-windows' : ''}</TargetFramework>\n${forms ? '    <UseWindowsForms>true</UseWindowsForms>\n' : ''}${wpf ? '    <UseWPF>true</UseWPF>\n' : ''}    <ImplicitUsings>enable</ImplicitUsings>\n    <Nullable>disable</Nullable>\n    <EnableWindowsTargeting>true</EnableWindowsTargeting>\n  </PropertyGroup>\n</Project>\n`);
    }
    const out = path.join(o.dir, '.soul', 'build', 'dotnet');
    await runStep(ctx, { label: '.NET publish (Einzeldatei, self-contained)', cmd: 'dotnet', args: ['publish', ...(proj ? [proj] : []), '-c', 'Release', '-r', 'win-x64', '--self-contained', 'true', '-p:PublishSingleFile=true', '-p:IncludeNativeLibrariesForSelfExtract=true', '-o', out, ...(o.extra_args || [])], cwd: o.dir });
    const exe = pickNewest(listDir(out, /\.exe$/i));
    if (!exe) throw new Error('Keine EXE im Publish-Ordner gefunden.');
    const release = path.join(o.dir, 'release'); await fsp.mkdir(release, { recursive: true });
    const dst = path.join(release, path.basename(exe)); await fsp.copyFile(exe, dst);
    return { primary: dst };
  },
  async cpp(ctx, o) { return RECIPES._native(ctx, o, true); },
  async c(ctx, o) { return RECIPES._native(ctx, o, false); },
  async _native(ctx, o, cpp) {
    const exts = cpp ? ['.cpp', '.cc', '.cxx', '.c'] : ['.c'];
    const sources = o.entry ? [path.resolve(o.dir, o.entry)] : await walkFiles(o.dir, exts);
    if (!sources.length) throw new Error('Keine C/C++-Quelldateien gefunden.');
    const release = path.join(o.dir, 'release'); await fsp.mkdir(release, { recursive: true });
    const wantExe = WIN || o.target === 'windows';
    const out = path.join(release, o.name + (wantExe ? '.exe' : ''));
    const inc = ['include', 'src'].map((d) => path.join(o.dir, d)).filter((d) => fs.existsSync(d));
    const candidates = WIN ? (cpp ? ['g++', 'clang++'] : ['gcc', 'clang']) : wantExe ? [cpp ? 'x86_64-w64-mingw32-g++' : 'x86_64-w64-mingw32-gcc'] : (cpp ? ['g++', 'clang++'] : ['gcc', 'clang']);
    const cc = candidates.find((c) => resolveCmd(c));
    if (cc) {
      const args = ['-O2', '-o', out, ...inc.map((d) => '-I' + d), ...sources];
      if (cpp) args.unshift('-std=c++17');
      if (wantExe) args.push('-static', '-static-libgcc', ...(cpp ? ['-static-libstdc++'] : []));
      if (wantExe && o.gui) args.push('-mwindows');
      if (o.extra_args) args.push(...o.extra_args);
      await runStep(ctx, { label: `Kompilieren (${cc}, ${sources.length} Dateien)`, cmd: cc, args, cwd: o.dir });
      return { primary: out };
    }
    const msvc = await vswhere();
    if (msvc) {
      const flags = ['/nologo', '/O2', '/EHsc', cpp ? '/std:c++17' : '', `/Fe:${out}`, ...inc.map((d) => '/I' + d), ...sources, ...(o.extra_args || []), ...(o.gui ? ['/link', '/SUBSYSTEM:WINDOWS'] : [])].filter(Boolean);
      await runStep(ctx, { label: 'Kompilieren (MSVC)', raw: `call ${winQuote(msvc.path)} >nul && cl ${flags.map(winQuote).join(' ')}`, cwd: o.dir });
      return { primary: out };
    }
    throw new Error(`Kein C/C++-Compiler gefunden. Mit install_toolchain("mingw") (empfohlen, klein) oder install_toolchain("msvc") installieren.`);
  },
  async rust(ctx, o) {
    if (!resolveCmd('cargo')) throw new Error('Rust fehlt – mit install_toolchain("rust") installieren.');
    await runStep(ctx, { label: 'cargo build --release', cmd: 'cargo', args: ['build', '--release', ...(o.extra_args || [])], cwd: o.dir });
    const toml = fs.readFileSync(path.join(o.dir, 'Cargo.toml'), 'utf8');
    const name = (/^\s*name\s*=\s*"([^"]+)"/m.exec(toml) || [])[1] || o.name;
    const built = path.join(o.dir, 'target', 'release', name + (WIN ? '.exe' : ''));
    const release = path.join(o.dir, 'release'); await fsp.mkdir(release, { recursive: true });
    const dst = path.join(release, path.basename(built)); await fsp.copyFile(built, dst);
    return { primary: dst };
  },
  async go(ctx, o) {
    if (!resolveCmd('go')) throw new Error('Go fehlt – mit install_toolchain("go") installieren.');
    const wantExe = WIN || o.target === 'windows';
    const release = path.join(o.dir, 'release'); await fsp.mkdir(release, { recursive: true });
    const out = path.join(release, o.name + (wantExe ? '.exe' : ''));
    const ld = '-s -w' + (wantExe && o.gui ? ' -H windowsgui' : '');
    await runStep(ctx, { label: 'go build', cmd: 'go', args: ['build', '-trimpath', '-ldflags', ld, '-o', out, ...(o.extra_args || []), '.'], cwd: o.dir, env: wantExe && !WIN ? { GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' } : {} });
    return { primary: out };
  },
  async node(ctx, o) {
    if (!resolveCmd('node')) throw new Error('Node.js fehlt – mit install_toolchain("node") installieren.');
    let entry = o.entry;
    if (!entry) { try { entry = JSON.parse(fs.readFileSync(path.join(o.dir, 'package.json'), 'utf8')).main; } catch {} }
    entry = path.resolve(o.dir, entry || 'index.js');
    if (!fs.existsSync(entry)) throw new Error('Einstiegsdatei nicht gefunden: ' + entry);
    const work = path.join(o.dir, '.soul', 'build', 'sea'); await fsp.rm(work, { recursive: true, force: true }); await fsp.mkdir(work, { recursive: true });
    if (fs.existsSync(path.join(o.dir, 'package.json')) && !fs.existsSync(path.join(o.dir, 'node_modules'))) await runStep(ctx, { label: 'npm install', cmd: 'npm', args: ['install'], cwd: o.dir });
    await runStep(ctx, { label: 'Bündeln (esbuild)', cmd: 'npx', args: ['--yes', 'esbuild@0.25.10', entry, '--bundle', '--platform=node', '--format=cjs', '--outfile=' + path.join(work, 'app.cjs')], cwd: o.dir });
    await fsp.writeFile(path.join(work, 'sea-config.json'), JSON.stringify({ main: path.join(work, 'app.cjs'), output: path.join(work, 'sea-prep.blob'), disableExperimentalSEAWarning: true }));
    await runStep(ctx, { label: 'Single Executable vorbereiten', cmd: 'node', args: ['--experimental-sea-config', path.join(work, 'sea-config.json')], cwd: o.dir });
    const nodeBin = await new Promise((res) => execFile(resolveCmd('node'), ['-p', 'process.execPath'], (e, out) => res((out || '').trim())));
    const release = path.join(o.dir, 'release'); await fsp.mkdir(release, { recursive: true });
    const out = path.join(release, o.name + (WIN ? '.exe' : ''));
    await fsp.copyFile(nodeBin, out);
    await runStep(ctx, { label: 'Programm einbetten (postject)', cmd: 'npx', args: ['--yes', 'postject@1.0.0-alpha.6', out, 'NODE_SEA_BLOB', path.join(work, 'sea-prep.blob'), '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], cwd: o.dir });
    return { primary: out };
  },
  async kotlin(ctx, o) {
    if (!resolveCmd('kotlinc')) throw new Error('kotlinc fehlt. Am einfachsten: das Projekt als Gradle-Projekt mit Kotlin-Plugin anlegen (language "gradle") oder den Kotlin-Compiler installieren.');
    const src = await walkFiles(o.dir, ['.kt']); const release = path.join(o.dir, 'release'); await fsp.mkdir(release, { recursive: true }); const jar = path.join(release, o.name + '.jar');
    await runStep(ctx, { label: `Kotlin kompilieren (${src.length} Dateien)`, cmd: 'kotlinc', args: [...src, '-include-runtime', '-d', jar, ...(o.extra_args || [])], cwd: o.dir });
    return RECIPES._javaArtifact(ctx, o, [jar]);
  },
  zig: (ctx, o) => simple(ctx, o, { cmd: 'zig', tool: 'zig', ext: '.zig', main: /^main\.zig$/i, args: (e, out) => ['build-exe', e, '-O', 'ReleaseSmall', '-femit-bin=' + out, ...(o.target === 'windows' && !WIN ? ['-target', 'x86_64-windows'] : []), ...(o.gui ? ['--subsystem', 'windows'] : [])] }),
  nim: (ctx, o) => simple(ctx, o, { cmd: 'nim', tool: 'nim', ext: '.nim', main: /^main\.nim$/i, args: (e, out) => ['c', '-d:release', '--opt:size', ...(o.gui ? ['--app:gui'] : []), '--out:' + out, e] }),
  dart: (ctx, o) => simple(ctx, o, { cmd: 'dart', ext: '.dart', main: /^main\.dart$/i, args: (e, out) => ['compile', 'exe', e, '-o', out] }),
  swift: (ctx, o) => simple(ctx, o, { cmd: 'swiftc', tool: 'swift', ext: '.swift', all: true, args: (e, out) => ['-O', ...[].concat(e), '-o', out] }),
  pascal: (ctx, o) => simple(ctx, o, { cmd: 'fpc', ext: '.pas', main: /^(main|program)\.pas$/i, args: (e, out) => ['-O2', '-XX', '-Xs', ...(o.gui && WIN ? ['-WG'] : []), '-o' + out, e] }),
  haskell: (ctx, o) => simple(ctx, o, { cmd: 'ghc', ext: '.hs', main: /^main\.hs$/i, args: (e, out) => ['-O2', '-outputdir', path.join(o.dir, '.soul', 'build', 'ghc'), '-o', out, e] }),
  /** Any other compiler: Soul gives the command itself and names the file it produces. */
  async custom(ctx, o) {
    if (!o.command || !o.artifact) throw new Error('Für language "custom" brauche ich command (Compiler-Aufruf) und artifact (erzeugte Datei).');
    await ctx.perms.requireCommand(o.command, { title: 'Eigener Build-Befehl', detail: o.command + '\nOrdner: ' + o.dir });
    const sh = WIN ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', o.command]] : ['bash', ['-c', o.command]];
    await runStep(ctx, { label: 'Eigener Build-Befehl', cmd: sh[0], args: sh[1], cwd: o.dir });
    return { primary: await ctx.perms.checkPath(o.artifact, 'read', o.dir) };
  },
  async electron(ctx, o) {
    if (!fs.existsSync(path.join(o.dir, 'node_modules'))) await runStep(ctx, { label: 'npm install', cmd: 'npm', args: ['install'], cwd: o.dir });
    await runStep(ctx, { label: 'electron-builder', cmd: 'npx', args: ['--yes', 'electron-builder', '--win', o.output_type === 'installer' ? 'nsis' : 'portable', '--x64'], cwd: o.dir });
    const exe = pickNewest(listDir(path.join(o.dir, 'dist'), /\.exe$/i));
    if (!exe) throw new Error('electron-builder hat keine EXE erzeugt.');
    return { primary: exe };
  },
};

/** Real EXE compression with UPX. The original is kept, the packed file is tested before it replaces anything. */
async function upxPack(ctx, file, { best = false, output = null } = {}) {
  await refreshPath(); if (!resolveCmd('upx')) throw new Error('UPX fehlt. Mit install_toolchain("upx") installieren.');
  const before = fs.statSync(file).size, tmp = file.replace(/(\.\w+)?$/, (x) => '.upx-tmp' + x);
  await fsp.rm(tmp, { force: true });
  const r = await runStep(ctx, { label: 'EXE komprimieren (UPX)', cmd: 'upx', args: [best ? '--ultra-brute' : '--best', '--lzma', '-o', tmp, file], cwd: path.dirname(file), allowFail: true, timeoutSec: 1800 });
  if (r.code !== 0 || !exists(tmp)) { await fsp.rm(tmp, { force: true }); const why = /(\w+Exception: .*)/.exec(r.output); throw new Error(/AlreadyPacked/.test(r.output) ? 'Die Datei ist bereits mit UPX komprimiert.' : /NotCompressible/.test(r.output) ? 'Die Datei lässt sich nicht weiter verkleinern (Inhalt ist schon komprimiert).' : /CantPack/.test(r.output) ? 'UPX kann dieses Programm nicht packen: ' + ((why && why[1]) || '') : 'UPX-Fehler: ' + trimOutput(r.output, 600)); }
  await runStep(ctx, { label: 'Komprimierte Datei prüfen', cmd: 'upx', args: ['-t', tmp], cwd: path.dirname(file) });
  const info = inspectArtifact(tmp); if (!info.verified) { await fsp.rm(tmp, { force: true }); throw new Error('Die komprimierte Datei wäre beschädigt, das Original bleibt unverändert.'); }
  const after = info.size, dst = output || file; let original = null;
  if (dst === file) { original = file.replace(/(\.\w+)?$/, (x) => '.original' + x); await fsp.rename(file, original); }
  await fsp.rm(dst, { force: true }); await fsp.rename(tmp, dst);
  return { path: dst, before, after, original, note: `${(before / 1024).toFixed(0)} KB → ${(after / 1024).toFixed(0)} KB (${Math.round((1 - after / before) * 100)} % kleiner)${original ? ', Original: ' + path.basename(original) : ''}` };
}

function tools() {
  return [
    {
      name: 'detect_toolchains', kind: 'build',
      acts: false,
      description: 'Prüft, welche Compiler und Werkzeuge installiert sind (Java, Python, Node, .NET, C/C++, Rust, Go, Zig, Nim, Godot, Blender, UPX …).',
      schema: z.object({}),
      async run(inp, ctx) {
        await ctx.perms.require('system', { title: 'Installierte Entwicklungswerkzeuge prüfen' });
        ctx.progress({ phase: 'step', label: 'Werkzeuge prüfen', state: 'on' });
        const r = await detectToolchains();
        ctx.progress({ phase: 'step', label: 'Werkzeuge prüfen', state: 'done' });
        const lines = Object.entries(r).map(([id, t]) => `${t.found ? '✓' : '✗'} ${t.label}${t.found ? ` – ${t.version}${t.tools ? ' (' + Object.entries(t.tools).map(([k, v]) => k + (v ? ' ✓' : ' ✗')).join(', ') + ')' : ''}` : ' – nicht gefunden'}`);
        return { text: lines.join('\n') + `\n\nInstallierbar per install_toolchain: ${Object.keys(INSTALLABLE).join(', ')}`, display: { type: 'toolchains', items: Object.entries(r).map(([id, t]) => ({ id, label: t.label, found: t.found, version: t.version || '' })) } };
      },
    },
    {
      name: 'install_toolchain', kind: 'build', mutating: true,
      description: `Installiert ein Werkzeug über winget: ${Object.keys(INSTALLABLE).join(', ')}. Für anderes zuerst search, dann winget_id.`,
      schema: z.object({ toolchain: z.enum(Object.keys(INSTALLABLE)).optional(), winget_id: z.string().regex(/^[\w.+-]+$/).optional(), search: z.string().optional() }),
      async run(inp, ctx) {
        if (!WIN) throw new Error('Automatische Installation ist nur unter Windows (winget) verfügbar. Bitte den Paketmanager des Systems nutzen.');
        if (inp.search) {
          await ctx.perms.require('terminal', { title: 'winget-Suche', detail: 'winget search ' + inp.search, grantKey: 'winget-search' });
          const s = await runStep(ctx, { label: 'winget search', cmd: 'winget', args: ['search', inp.search, '--accept-source-agreements'], cwd: os.homedir(), allowFail: true, timeoutSec: 120 });
          return { text: trimOutput(s.output, 8000) };
        }
        const spec = inp.toolchain ? INSTALLABLE[inp.toolchain] : inp.winget_id ? { winget: inp.winget_id, label: inp.winget_id } : null;
        if (!spec) throw new Error('toolchain, winget_id oder search angeben');
        let step;
        if (spec.pip) {
          const py = resolveCmd('py') ? ['py', ['-3']] : ['python', []];
          await ctx.perms.require('terminal', { title: 'Software installieren', detail: `${spec.label}\n\n${py[0]} ${py[1].join(' ')} -m pip install --user ${spec.pip}`, critical: true });
          step = await runStep(ctx, { label: 'Installation: ' + spec.label, cmd: py[0], args: [...py[1], '-m', 'pip', 'install', '--user', '--upgrade', spec.pip], cwd: os.homedir(), timeoutSec: 1200 });
        } else {
          const args = ['install', '--id', spec.winget, '-e', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity', ...(spec.extra || [])];
          await ctx.perms.require('terminal', { title: 'Software installieren', detail: `${spec.label}\n\nwinget ${args.join(' ')}\n\nDamit nimmst du auch die Lizenzbedingungen dieser Software an. Windows fragt eventuell zusätzlich nach Administratorrechten.`, critical: true });
          step = await runStep(ctx, { label: 'Installation: ' + spec.label, cmd: 'winget', args, cwd: os.homedir(), timeoutSec: 3600, allowFail: true });
          if (step.code !== 0 && !/already installed|bereits installiert|No newer package|Kein neueres Paket/i.test(step.output)) throw new Error(`Installation fehlgeschlagen (Exit ${step.code}):\n${trimOutput(step.output, 4000)}`);
        }
        ctx.perms.log({ type: 'install', package: spec.winget || spec.pip });
        await refreshPath();
        const r = await detectToolchains();
        const found = Object.values(r).filter((t) => t.found).map((t) => t.label).join(', ');
        return { text: `${spec.label} installiert.\nJetzt verfügbar: ${found}`, display: { type: 'toolchains', items: Object.entries(r).map(([id, t]) => ({ id, label: t.label, found: t.found, version: t.version || '' })) } };
      },
    },
    {
      name: 'build_executable', kind: 'build', mutating: true,
      description: 'Baut das Projekt zu einem fertigen Programm in <Projekt>/release und prüft das Ergebnis. language auto erkennt die Sprache; output_type: exe, jar, installer. Mit test_run wird es kurz gestartet. Für jede andere Sprache: language custom mit command und artifact.',
      schema: z.object({
        language: z.enum(['auto', 'java', 'kotlin', 'maven', 'gradle', 'python', 'csharp', 'c', 'cpp', 'rust', 'go', 'zig', 'nim', 'dart', 'swift', 'pascal', 'haskell', 'node', 'electron', 'custom']).optional(),
        output_type: z.enum(['exe', 'jar', 'installer', 'app-image']).optional(),
        name: z.string().optional().describe('Programmname (ohne Endung)'),
        entry: z.string().optional().describe('Einstiegsdatei (z. B. main.py, src/main.cpp, index.js)'),
        main_class: z.string().optional().describe('Java: vollqualifizierte Hauptklasse'),
        gui: z.boolean().optional().describe('true = Fensteranwendung ohne Konsolenfenster'),
        icon: z.string().optional().describe('.ico-Datei für das Programm (relativ zum Projekt)'),
        target: z.enum(['windows', 'native']).optional().describe('C/C++/Go: Zielsystem (Standard: windows auf Windows)'),
        skip_tests: z.boolean().optional(), zip: z.boolean().optional().describe('zusätzlich als ZIP'), compress: z.boolean().optional().describe('EXE danach mit UPX verkleinern'),
        command: z.string().optional().describe('nur custom: Compiler-Aufruf'), artifact: z.string().optional().describe('nur custom: erzeugte Datei'),
        extra_args: z.array(z.string()).optional().describe('zusätzliche Compiler-/Build-Argumente, z. B. ["-lws2_32"]'),
        test_run: z.boolean().optional().describe('Programm nach dem Build kurz starten und Ausgabe prüfen'), test_args: z.array(z.string()).optional(),
      }),
      async run(inp, ctx) {
        const dir = projectDir(ctx);
        await refreshPath();
        const lang = !inp.language || inp.language === 'auto' ? await detectLanguage(dir) : inp.language;
        if (!lang) throw new Error('Projektsprache nicht erkannt – language angeben.');
        const name = safeName(inp.name || path.basename(dir)).replace(/\s+/g, '-');
        const output_type = inp.output_type || (lang === 'maven' || lang === 'gradle' ? 'jar' : 'exe');
        const icon = inp.icon ? await ctx.perms.checkPath(inp.icon, 'read', dir) : null;
        await ctx.perms.require('terminal', { title: `Programm bauen (${lang} → ${output_type})`, detail: `Projekt: ${dir}\nName: ${name}`, grantKey: 'build:' + dir });
        ctx.perms.log({ type: 'build', lang, output_type, dir });
        ctx.progress({ phase: 'meta', language: lang, output_type, name });
        const t0 = Date.now();
        const res = await RECIPES[lang](ctx, { ...inp, dir, name, output_type, icon });
        let packed = null; if (inp.compress && res.primary && /\.exe$|^[^.]+$/i.test(path.basename(res.primary))) { try { packed = await upxPack(ctx, res.primary, {}); } catch (e) { packed = { note: 'nicht komprimiert: ' + e.message }; } }
        // verify
        ctx.progress({ phase: 'step', label: 'Ergebnis prüfen', state: 'on' });
        const files = [];
        for (const f of [res.primary, ...(res.extra || [])].filter(Boolean)) {
          if (!fs.existsSync(f)) { files.push({ path: f, size: 0, verified: false, problem: 'Datei wurde nicht erzeugt' }); continue; }
          files.push(inspectArtifact(f));
        }
        if (res.folder || inp.zip) {
          const src = res.folder || res.primary;
          const zipPath = path.join(dir, 'release', `${name}${res.folder ? '-' + (WIN ? 'windows' : process.platform) : ''}.zip`);
          await fsp.writeFile(zipPath, createZip(collect([src])));
          const zi = inspectArtifact(zipPath); zi.note = res.folder ? 'Programmordner inkl. Laufzeit – entpacken und die EXE starten' : 'komprimiert';
          files.push(zi);
        }
        const ok = files.length && files[0].verified;
        ctx.progress({ phase: 'step', label: 'Ergebnis prüfen', state: ok ? 'done' : 'fail' });
        // optional test run
        let test = null;
        if (inp.test_run && ok) {
          const a = files[0];
          const canRun = a.kind === 'jar' || (a.kind === 'exe' && WIN) || a.kind === 'elf';
          if (canRun) {
            const cmd = a.kind === 'jar' ? 'java' : a.path; const args = a.kind === 'jar' ? ['-jar', a.path, ...(inp.test_args || [])] : (inp.test_args || []);
            const s = await runStep(ctx, { label: 'Testlauf', cmd, args, cwd: dir, timeoutSec: inp.gui ? 6 : 20, allowFail: true });
            test = { code: s.code, output: trimOutput(s.output, 3000), timedOut: /Zeitlimit/.test(s.output) };
          } else test = { skipped: 'Windows-EXE kann auf diesem System nicht gestartet werden' };
        }
        const p = ctx.projects.active(); if (p && ok) ctx.projects.addArtifact(p.id, { kind: 'build', name: path.basename(files[0].path), path: files[0].path });
        const fmt = (f) => `- ${f.path} (${(f.size / 1024).toFixed(1)} KB) ${f.verified ? '✓' : '✗ ' + (f.problem || '')}${f.kind === 'exe' ? ` [${f.format} ${f.arch}, ${f.subsystem}]` : ''}${f.kind === 'jar' ? ` [${f.classes} Klassen${f.mainClass ? ', Main-Class ' + f.mainClass : ''}${f.plugin ? ', ' + f.plugin : ''}]` : ''}${f.note ? ' – ' + f.note : ''}`;
        return {
          text: `Build ${ok ? 'erfolgreich' : 'mit Problemen'} (${lang} → ${output_type}, ${((Date.now() - t0) / 1000).toFixed(1)} s):\n${files.map(fmt).join('\n')}${packed ? `\nKomprimierung: ${packed.note}` : ''}${test ? `\nTestlauf: ${test.skipped || `Exit ${test.code}${test.timedOut ? ' (lief bis zum Zeitlimit – bei GUI/Server normal)' : ''}\n${test.output}`}` : ''}`,
          isError: !ok,
          display: { type: 'build', language: lang, output_type, name, files, test, ms: Date.now() - t0 },
        };
      },
    },
    {
      name: 'compress_exe', kind: 'build', mutating: true,
      description: 'Verkleinert eine EXE oder DLL wirklich (UPX). Sie läuft danach normal weiter, das Original bleibt als .original erhalten. best = maximal, dauert länger.',
      schema: z.object({ path: z.string(), best: z.boolean().optional(), output: z.string().optional().describe('andere Zieldatei statt ersetzen') }),
      async run(inp, ctx) {
        const dir = projectDir(ctx), file = await ctx.perms.checkPath(inp.path, inp.output ? 'read' : 'write', dir), out = inp.output ? await ctx.perms.checkPath(inp.output, 'write', dir) : null;
        if (!exists(file)) throw new Error('Datei nicht gefunden: ' + file); const src = inspectArtifact(file); if (!['exe', 'dll', 'elf'].includes(src.kind)) throw new Error('Das ist keine Programmdatei. Für normale Dateien create_archive verwenden.');
        const r = await upxPack(ctx, file, { best: inp.best, output: out }); ctx.perms.log({ type: 'compress-exe', path: r.path, before: r.before, after: r.after });
        return { text: `Komprimiert: ${r.path}\n${r.note}\nHinweis: Manche Virenscanner melden gepackte Programme vorsorglich.`, display: { type: 'build', name: path.basename(r.path), files: [{ ...inspectArtifact(r.path), note: r.note }] } };
      },
    },
    {
      name: 'create_archive', kind: 'build', mutating: true,
      description: 'Komprimiert Dateien oder Ordner zu einem ZIP-Archiv.',
      schema: z.object({ sources: z.array(z.string()).min(1), output: z.string().describe('Zieldatei, z. B. release/MeinSpiel.zip') }),
      async run(inp, ctx) {
        const dir = projectDir(ctx);
        const srcs = []; for (const s of inp.sources) srcs.push(await ctx.perms.checkPath(s, 'read', dir));
        const out = await ctx.perms.checkPath(inp.output.endsWith('.zip') ? inp.output : inp.output + '.zip', 'write', dir);
        const entries = collect(srcs, { skip: (p) => /[\\/](node_modules|\.git)$/.test(p) });
        const raw = entries.reduce((n, e) => n + e.data.length, 0);
        await fsp.mkdir(path.dirname(out), { recursive: true });
        await fsp.writeFile(out, createZip(entries));
        const size = fs.statSync(out).size;
        return { text: `ZIP erstellt: ${out} (${entries.length} Einträge, ${(raw / 1024).toFixed(1)} KB → ${(size / 1024).toFixed(1)} KB)`, display: { type: 'build', name: path.basename(out), files: [{ ...inspectArtifact(out), note: `${entries.length} Einträge, ${Math.round((1 - size / Math.max(1, raw)) * 100)} % kleiner` }] } };
      },
    },
    {
      name: 'extract_archive', kind: 'build', mutating: true,
      description: 'Entpackt ein Archiv (zip, jar, tar, tar.gz, 7z) in einen Ordner.',
      schema: z.object({ archive: z.string(), destination: z.string() }),
      async run(inp, ctx) {
        const dir = projectDir(ctx);
        const arc = await ctx.perms.checkPath(inp.archive, 'read', dir);
        const dest = await ctx.perms.checkPath(inp.destination, 'write', dir);
        await fsp.mkdir(dest, { recursive: true });
        if (/\.(zip|jar)$/i.test(arc)) {
          const files = extractZip(await fsp.readFile(arc), dest);
          return { text: `${files.length} Dateien entpackt nach ${dest}` };
        }
        await runStep(ctx, { label: 'Entpacken (tar)', cmd: 'tar', args: ['-xf', arc, '-C', dest], cwd: dir });
        return { text: `Entpackt nach ${dest}` };
      },
    },
  ];
}

module.exports = { tools, runStep, spawnCmd, upxPack, inspectArtifact, detectLanguage, findJavaMain, resolveCmd, dotnetSdk, detectToolchains, INSTALLABLE, RECIPES };
