'use strict';
// Sets up Java in Soul's own folder: no administrator rights, nothing else on the PC changes. The source is the official
// Temurin build of the Eclipse Foundation, checked against the checksum the foundation publishes.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile } = require('child_process');
const { downloadAll } = require('../brain/downloader');

const WIN = process.platform === 'win32', EXE = WIN ? '.exe' : '', NEWEST = 25;
const VIEWER = { version: '1.12.0', size: 1633863, sha256: '1dfcfe974395734fa467ce620661c7623d05ba83670de0529b1fbd63ff548b9d' }; // Vineflower, Apache-2.0: shows the source of compiled classes

const nap = (ms) => new Promise((r) => setTimeout(r, ms));
/** Web services answer with "too many requests" now and then; waiting a moment is enough. */
async function get(url, as = 'text', { tries = 4, signal } = {}) {
  for (let i = 0; ; i++) {
    let r; try { r = await fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(25000)]) : AbortSignal.timeout(25000), headers: { 'User-Agent': 'soul-desktop' } }); } catch (e) { if ((signal && signal.aborted) || i >= tries - 1) throw new Error(`${new URL(url).host} ist nicht erreichbar.`); await nap(1500 * (i + 1)); continue; }
    if (r.ok) return as === 'json' ? r.json() : r.text(); if (r.status === 404) return null; if (i >= tries - 1) throw new Error(`${new URL(url).host} antwortet mit ${r.status}.`); await nap(2500 * (i + 1));
  }
}

/** Major version of a JDK folder, 0 if it is none (a plain runtime cannot compile). */
function jdkVersion(home) { try { if (!fs.existsSync(path.join(home, 'bin', 'javac' + EXE))) return 0; const v = /^JAVA_VERSION="(?:1\.)?(\d+)/m.exec(fs.readFileSync(path.join(home, 'release'), 'utf8')); return v ? +v[1] : 0; } catch { return 0; } }
function jdks(toolsDir) {
  const homes = []; try { for (const d of fs.readdirSync(toolsDir)) if (/^jdk-\d+$/.test(d)) homes.push(path.join(toolsDir, d)); } catch {}
  if (process.env.JAVA_HOME) homes.push(process.env.JAVA_HOME); for (const d of (process.env.PATH || '').split(path.delimiter)) { const f = path.join(d.replace(/^"|"$/g, ''), 'javac' + EXE); if (d && fs.existsSync(f)) try { homes.push(path.dirname(path.dirname(fs.realpathSync(f)))); } catch {} }
  for (const pf of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) for (const v of ['Eclipse Adoptium', 'Java', 'Microsoft', 'Zulu', 'BellSoft']) try { for (const d of fs.readdirSync(path.join(pf, v))) homes.push(path.join(pf, v, d)); } catch {}
  return [...new Set(homes)].map((home) => ({ home, version: jdkVersion(home) })).filter((j) => j.version);
}
/** The JDK that fits best: the wanted version, else the next newer one that the build tools know. */
function findJdk(toolsDir, want = 17) { return jdks(toolsDir).filter((j) => j.version >= want && j.version <= NEWEST).sort((a, b) => a.version - b.version)[0] || null; }

function unpack(file, dir, signal) { const tar = WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar'; return new Promise((ok, no) => execFile(tar, ['-xf', file, '-C', dir], { windowsHide: true, signal, maxBuffer: 1e7 }, (e, _o, err) => (e ? no(new Error('Entpacken fehlgeschlagen: ' + (String(err).trim().slice(0, 300) || e.message))) : ok()))); }
const reporter = (ctx, label) => { let last = 0; return (p) => { const pct = Math.round((p.done / p.total) * 100); if (pct >= last + 5 || p.phase === 'verify') { last = pct; ctx.progress({ phase: 'output', stream: 'stdout', chunk: `${label}: ${p.phase === 'verify' ? 'Prüfsumme wird geprüft' : pct + ' %'}\n` }); } }; };

async function installJdk(ctx, version) {
  const os = WIN ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux', arch = process.arch === 'arm64' ? 'aarch64' : 'x64';
  const list = await get(`https://api.adoptium.net/v3/assets/latest/${version}/hotspot?architecture=${arch}&image_type=jdk&os=${os}&vendor=eclipse`, 'json', { signal: ctx.signal }); const p = list && list[0] && list[0].binary && list[0].binary.package; if (!p || !/^https:\/\/github\.com\/adoptium\//.test(p.link) || !/^[0-9a-f]{64}$/.test(p.checksum)) throw new Error(`Java ${version} ist für diesen PC nicht verfügbar.`);
  await ctx.perms.require('terminal', { title: `Java ${version} einrichten`, detail: `${list[0].release_name}, etwa ${Math.round(p.size / 1e6)} MB, von der Eclipse-Stiftung (Temurin).\nKommt in Souls eigenen Ordner:\n${path.join(ctx.tools, 'jdk-' + version)}\n\nDafür sind keine Administratorrechte nötig.`, critical: true });
  const label = `Java ${version} laden`, dl = path.join(ctx.tools, 'download'), file = path.join(dl, p.name), tmp = path.join(dl, 'jdk-' + version), home = path.join(ctx.tools, 'jdk-' + version); ctx.progress({ phase: 'step', label, state: 'on' });
  await downloadAll([{ url: p.link, dest: file, size: p.size, sha256: p.checksum }], { onProgress: reporter(ctx, label), signal: ctx.signal }); ctx.progress({ phase: 'step', label, state: 'done' });
  ctx.progress({ phase: 'step', label: 'Java entpacken', state: 'on' }); await fsp.rm(tmp, { recursive: true, force: true }); await fsp.mkdir(tmp, { recursive: true }); await unpack(file, tmp, ctx.signal);
  const root = (await fsp.readdir(tmp)).map((d) => path.join(tmp, d)).flatMap((d) => [d, path.join(d, 'Contents', 'Home')]).find((d) => jdkVersion(d)); if (!root) throw new Error('Im Paket war kein vollständiges Java.');
  await fsp.rm(home, { recursive: true, force: true }); await fsp.rename(root, home); await fsp.rm(dl, { recursive: true, force: true }); ctx.progress({ phase: 'step', label: 'Java entpacken', state: 'done' }); ctx.perms.log({ type: 'install', package: list[0].release_name, path: home }); adopt(ctx.tools); return { home, version };
}
async function ensureJdk(ctx, want) { return findJdk(ctx.tools, want) || installJdk(ctx, want <= 21 ? 21 : NEWEST); }
/** Lets Soul's own Java be found by every command, unless the PC already has one. */
function adopt(toolsDir) { const j = jdks(toolsDir).sort((a, b) => b.version - a.version)[0]; if (!j) return; if (!jdkVersion(process.env.JAVA_HOME || '')) process.env.JAVA_HOME = j.home; const has = (process.env.PATH || '').split(path.delimiter).some((d) => d && fs.existsSync(path.join(d, 'javac' + EXE))); if (!has) process.env.PATH = (process.env.PATH || '') + path.delimiter + path.join(j.home, 'bin'); }
const UTF8 = '-Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8'; // otherwise umlauts arrive broken on Windows
const LOCALE = WIN || /utf-?8/i.test(process.env.LC_ALL || process.env.LC_CTYPE || process.env.LANG || '') ? {} : { LC_ALL: 'C.UTF-8' }; // without it Java cannot open folders with umlauts
const javaEnv = (jdk) => ({ ...LOCALE, GRADLE_OPTS: [process.env.GRADLE_OPTS, UTF8].filter(Boolean).join(' '), JAVA_HOME: jdk.home, PATH: path.join(jdk.home, 'bin') + path.delimiter + (process.env.PATH || '') });

async function viewer(ctx) { const dest = path.join(ctx.tools, `vineflower-${VIEWER.version}.jar`); if (!fs.existsSync(dest)) await downloadAll([{ url: `https://repo1.maven.org/maven2/org/vineflower/vineflower/${VIEWER.version}/vineflower-${VIEWER.version}.jar`, dest, size: VIEWER.size, sha256: VIEWER.sha256 }], { signal: ctx.signal }); return dest; }
module.exports = { get, jdks, findJdk, ensureJdk, installJdk, adopt, javaEnv, viewer, jdkVersion, NEWEST };
