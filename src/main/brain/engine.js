'use strict';
// Runs the bundled llama.cpp server as a child process on 127.0.0.1 (random port, random key). One process per base model.
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const catalog = require('./catalog');
const { downloadAll, isPinnedFile } = require('./downloader');

const EXE = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';

function serverPath() {
  const dirs = [process.env.SOUL_LLAMA_DIR, process.resourcesPath && path.join(process.resourcesPath, 'llama'), path.join(__dirname, '..', '..', '..', 'vendor', 'llama')].filter(Boolean);
  for (const d of dirs) { const p = path.join(d, EXE); if (fs.existsSync(p)) return p; }
  return null;
}
function childEnv(exe) { const e = { ...process.env }; if (process.platform !== 'win32') e.LD_LIBRARY_PATH = path.dirname(exe) + (e.LD_LIBRARY_PATH ? ':' + e.LD_LIBRARY_PATH : ''); return e; }
function freePort() { return new Promise((res, rej) => { const s = net.createServer(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); }); }

/** Parse "llama-server --list-devices". Integrated GPUs share system RAM, so they do not count as extra memory. */
function parseDevices(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const m = /^\s*([A-Za-z]+\d+):\s*(.+?)\s*\((\d+)\s*MiB,\s*(\d+)\s*MiB free\)/.exec(line);
    if (m) out.push({ id: m[1], name: m[2], totalGB: +(m[3] / 1024).toFixed(1), freeGB: +(m[4] / 1024).toFixed(1), integrated: /(uhd|iris|xe graphics|arc\(tm\) graphics|radeon(\(tm\))? graphics|vega \d+ graphics|780m|760m|890m|880m|llvmpipe|microsoft basic|warp)/i.test(m[2]) && !/\b(rx|rtx|gtx)\b/i.test(m[2]) });
  }
  return out;
}

async function detectHardware() {
  const exe = serverPath(); let gpus = [];
  if (exe) gpus = await new Promise((resolve) => execFile(exe, ['--list-devices'], { env: childEnv(exe), windowsHide: true, timeout: 25000 }, (_e, so, se) => resolve(parseDevices((so || '') + '\n' + (se || '')))));
  const real = gpus.filter((g) => !g.integrated), n = os.cpus().length;
  // Real cores are what counts for speed; Hyper-Threading twins only add overhead.
  const cores = process.platform !== 'win32' ? n : await new Promise((r) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_Processor | Measure-Object NumberOfCores -Sum).Sum'], { windowsHide: true, timeout: 12000 }, (_e, so) => r(parseInt(so, 10) || Math.max(2, Math.ceil(n * 0.6)))));
  return {
    ramGB: +(os.totalmem() / 2 ** 30).toFixed(1), freeRamGB: +(os.freemem() / 2 ** 30).toFixed(1), cpu: (os.cpus()[0] || {}).model || '', threads: n, cores: Math.min(cores, n),
    gpus, vramGB: +real.reduce((n, g) => Math.max(n, g.totalGB), 0).toFixed(1), engine: !!exe,
  };
}

/**
 * The engine's threads wait for each other at every step, so one thread that has to share its core slows all of them down.
 * Measured on 4 cores with one of them busy: 4 threads 1.5 tokens/s (0.6 with lowered priority), 3 threads 6.1 tokens/s.
 * Therefore one core always stays free, which also keeps the PC smooth.
 */
function threadPlan(hw, wanted) {
  const n = hw.threads || 4, free = Math.max(2, n - 1), w = wanted > 0 ? Math.min(wanted, n) : 0;
  return { gen: w || Math.max(2, Math.min(24, hw.cores || 4, free)), batch: w || Math.max(2, n > 4 ? n - 2 : free) };
}

/** Working context for a base on this machine. The model's own maximum is the upper bound, memory decides the rest. */
function pickContext(base, hw, wanted) {
  if (wanted && wanted > 0) return Math.min(wanted, base.nativeCtx);
  const spare = (hw.ramGB || 8) + (hw.vramGB || 0) - base.needRam;
  const steps = [[60, 262144], [28, 131072], [14, 98304], [7, 65536], [2, 49152]];
  // Brains that live in the graphics memory must not be pushed out of it by a long context: that would make them many times slower.
  const room = base.gpuGB && (hw.vramGB || 0) >= base.needVram ? (hw.vramGB - base.gpuGB - 0.9) * 1e6 / base.kvKB : Infinity;
  for (const [gb, ctx] of steps) if (spare >= gb && ctx <= room) return Math.min(ctx, base.nativeCtx);
  return 32768;
}

class Engine {
  constructor({ modelsDir, settings, emit = () => {}, logDir }) {
    this.modelsDir = modelsDir; this.settings = settings; this.emit = emit; this.logDir = logDir;
    this.running = new Map(); // baseId -> { proc, url, key, ctx, slots, ready }
    this.hw = null; this.download = null; this.stopping = false; this.opening = new Map();
  }
  async hardware(force) { if (!this.hw || force) this.hw = await detectHardware(); return this.hw; }
  fileFor(b, f) { return path.join(this.modelsDir, b.id, path.basename(f.path)); }
  installed(id) { const b = catalog.get(id); return !!b && b.files.every((f) => isPinnedFile(this.fileFor(b, f), f.size)); }
  /** Bytes that really have to be downloaded (or are freed by deleting): files shared with another installed brain do not count. */
  need(b) { return b.files.filter((f) => !catalog.BASES.some((o) => o.id !== b.id && o.files.some((g) => g.sha256 === f.sha256 && isPinnedFile(this.fileFor(o, g), g.size)))).reduce((n, f) => n + f.size, 0); }
  installedIds() { return catalog.BASES.filter((b) => this.installed(b.id)).map((b) => b.id); }

  async install(id) {
    const b = catalog.get(id); if (!b) throw new Error('Unbekanntes Gehirn: ' + id);
    if (this.download) throw new Error('Es läuft bereits ein Download.');
    const abort = new AbortController(); this.download = { id, abort, progress: null };
    try {
      // Bases that share files (Soul Ultra / Soul Max) reuse what is already on disk.
      for (const f of b.files) {
        const dest = this.fileFor(b, f); if (isPinnedFile(dest, f.size)) continue;
        for (const o of catalog.BASES) for (const g of o.files) if (o.id !== b.id && g.sha256 === f.sha256 && isPinnedFile(this.fileFor(o, g), g.size)) { fs.mkdirSync(path.dirname(dest), { recursive: true }); try { fs.linkSync(this.fileFor(o, g), dest); } catch {} }
      }
      await downloadAll(b.files.map((f) => ({ url: catalog.fileUrl(b, f), dest: this.fileFor(b, f), size: f.size, sha256: f.sha256 })), {
        signal: abort.signal, onProgress: (p) => { if (this.download) this.download.progress = p; this.emit('brain-download', { id, ...p }); },
      });
      this.emit('brain-download', { id, phase: 'installed', done: 1, total: 1 });
      return true;
    } catch (e) { this.emit('brain-download', { id, phase: e.name === 'AbortError' ? 'paused' : 'error', error: e.message }); throw e; }
    finally { this.download = null; }
  }
  cancelDownload() { if (this.download) this.download.abort.abort(); }
  async remove(id) { await this.stop(id); const b = catalog.get(id); if (b) fs.rmSync(path.join(this.modelsDir, b.id), { recursive: true, force: true }); }

  /** Is there room to run a second base next to the one already loaded? */
  async roomFor(id) {
    const hw = await this.hardware(); let used = 0;
    for (const k of this.running.keys()) used += catalog.get(k).needRam;
    return hw.ramGB + hw.vramGB >= used + catalog.get(id).needRam + 3;
  }

  /** Engines that are running right now, so that one left over from a crash can be found again. */
  note() {
    const list = [...this.running.values()].filter((e) => e.ep && e.proc).map((e) => ({ pid: e.proc.pid, url: e.ep.url, key: e.ep.key })), file = path.join(this.logDir, 'running.json');
    try { if (list.length) fs.writeFileSync(file, JSON.stringify(list), { mode: 0o600 }); else fs.rmSync(file, { force: true }); } catch {}
  }
  /** Ends engines a crashed Soul left behind. Only a server that accepts the random key of back then is certainly our own. */
  async reap() {
    const file = path.join(this.logDir, 'running.json'); let list = []; try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return 0; }
    let n = 0; for (const e of list) {
      if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(e.url) || !Number.isInteger(e.pid) || e.pid < 2) continue;
      const ask = (key) => fetch(e.url + '/props', { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
      if ((await ask(e.key)) && !(await ask('falsch'))) { try { process.kill(e.pid, 'SIGKILL'); n++; } catch {} }
    }
    fs.rmSync(file, { force: true }); return n;
  }
  /** Endpoint of a running server for this base; starts it when needed. exclusive=true stops other bases first. */
  async endpoint(id, o = {}) { // several agents may ask at the same moment: they all get the same server
    const open = this.opening.get(id); if (open) return open;
    const p = this._open(id, o).finally(() => this.opening.delete(id)); this.opening.set(id, p); return p;
  }
  async _open(id, { exclusive = false } = {}) {
    if (this.closed) throw new Error('Soul wird gerade beendet.');
    if (process.env.SOUL_ENGINE_URL) return { url: process.env.SOUL_ENGINE_URL, key: process.env.SOUL_ENGINE_KEY || 'x', ctx: Number(process.env.SOUL_ENGINE_CTX || 32768), slots: 2, base: id };
    await (this.reaped = this.reaped || this.reap());
    const cur = this.running.get(id);
    if (cur) return cur.ready;
    if (!this.installed(id)) { const e = new Error('Dieses Gehirn ist noch nicht heruntergeladen.'); e.code = 'NO_BRAIN'; throw e; }
    if (exclusive || !(await this.roomFor(id))) for (const k of [...this.running.keys()]) await this.stop(k);
    const entry = { proc: null, failed: false };
    entry.ready = this._start(id, entry).catch((e) => { this.running.delete(id); throw e; });
    this.running.set(id, entry);
    return entry.ready;
  }

  async _start(id, entry, attempt = 0) {
    const exe = serverPath();
    if (!exe) throw Object.assign(new Error('Die KI-Engine fehlt in dieser Installation. Bitte Soul neu installieren.'), { code: 'NO_ENGINE' });
    const b = catalog.get(id), hw = await this.hardware(), s = this.settings();
    const port = await freePort(), key = crypto.randomBytes(18).toString('hex');
    const ctx = Math.max(16384, Math.round(pickContext(b, hw, s.contextTokens) / 2 ** attempt)), slots = Math.max(1, Math.min(8, s.parallelAgents || 4));
    const model = this.fileFor(b, b.files.find((f) => f.role === 'model')), vision = b.files.find((f) => f.role === 'vision'), tables = b.files.filter((f) => f.role === 'table');
    const args = ['-m', model, '--host', '127.0.0.1', '--port', String(port), '--api-key', key, '--jinja', '--no-webui',
      '-c', String(ctx), '-np', String(slots), '-kvu', '--cache-ram', String(Math.min(4096, Math.round(hw.ramGB * 90))), '--checkpoint-min-step', '1536', // at most 32 points to go back to are kept: with the usual distance the oldest, right behind Soul's long start, was the first to go
      '--no-cache-idle-slots', // otherwise every side request (self-check, summary, agent) throws the main conversation out of the memory, and all of it is read again
      '--image-max-tokens', '1600', '--spec-type', 'ngram-mod'];
    if (tables.length) args.push('--ple', tables.map((f) => this.fileFor(b, f)).join(','));
    if (vision) args.push('--mmproj', this.fileFor(b, vision));
    if (s.useGpu === false || attempt >= 2) args.push('-ngl', '0', '--no-mmproj-offload');
    else if (b.visionVram && hw.vramGB < b.visionVram) args.push('--no-mmproj-offload', '--fit-target', '512'); // the graphics memory is just enough for the thinking part
    if (s.useGpu === false || attempt >= 2 || !hw.vramGB) args.push('-b', '512'); // the processor reads in small bites, so stopping takes seconds instead of a minute and a half
    const th = threadPlan(hw, s.threads); args.push('-t', String(th.gen), '-tb', String(th.batch));
    fs.mkdirSync(this.logDir, { recursive: true });
    const logFile = path.join(this.logDir, 'engine-' + id + '.log'); const log = fs.createWriteStream(logFile, { flags: 'w' });
    this.emit('brain-state', { id, state: 'loading', name: b.name, ctx });
    if (this.closed) { log.end(); throw new Error('Soul wird gerade beendet.'); }
    const proc = spawn(exe, args, { env: childEnv(exe), cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    entry.proc = proc; let tail = '';
    for (const st of [proc.stdout, proc.stderr]) st.on('data', (d) => { tail = (tail + d).slice(-4000); log.write(d); });
    let exited = null; proc.on('error', (e) => { exited = e.message; }); proc.on('exit', (c) => { exited = exited || 'Code ' + c; log.end(); if (entry.up) { if (this.running.get(id) === entry) this.running.delete(id); this.note(); this.emit('brain-state', { id, state: entry.wanted ? 'stopped' : 'crashed', name: b.name }); } });
    const t0 = Date.now(), url = `http://127.0.0.1:${port}`, patience = Math.max(15, catalog.totalBytes(b) / 1e10) * 60000; // the giant ones take long to come off the disk
    for (;;) {
      if (exited) break;
      if (Date.now() - t0 > patience) { proc.kill(); exited = 'Zeitüberschreitung'; break; }
      try { const r = await fetch(url + '/health', { signal: AbortSignal.timeout(3000) }); if (r.ok) break; } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    if (exited) {
      if (entry.wanted) throw new Error('Start abgebrochen');
      // Usually too little graphics or main memory: retry with a smaller context, finally on the CPU only.
      if (attempt < 3) { this.emit('brain-state', { id, state: 'retry', name: b.name, attempt: attempt + 1 }); return this._start(id, entry, attempt + 1); }
      throw new Error(`${b.name} konnte nicht starten (${exited}). Wahrscheinlich reicht der Speicher nicht, ein kleineres Gehirn hilft. Letzte Meldung: ${tail.trim().split('\n').slice(-2).join(' ').slice(0, 300)}`);
    }
    entry.up = true;
    const ep = { url, key, ctx, slots, base: id, vision: !!vision, fast: s.useGpu !== false && attempt < 2 && hw.vramGB >= (b.needVram || 7) };
    try { const p = await (await fetch(url + '/props', { headers: { Authorization: 'Bearer ' + key } })).json(); const n = p.default_generation_settings && p.default_generation_settings.n_ctx; if (n) ep.ctx = n; } catch {}
    entry.ep = ep; this.note();
    this.emit('brain-state', { id, state: 'ready', name: b.name, engine: b.engine, ctx: ep.ctx, ms: Date.now() - t0 });
    return ep;
  }
  async stop(id) {
    const e = this.running.get(id); if (!e) return; e.wanted = true; this.running.delete(id);
    if (e.proc && e.proc.exitCode === null) { const gone = new Promise((r) => e.proc.once('exit', r)); e.proc.kill(); await Promise.race([gone, new Promise((r) => setTimeout(r, 4000))]); }
  }
  async stopAll() { for (const k of [...this.running.keys()]) await this.stop(k); }
  /** At the end of the program. A turn that is still running would otherwise start the brain again, and it would stay behind. */
  killNow() { this.closed = true; for (const e of this.running.values()) { e.wanted = true; try { e.proc && e.proc.kill(); } catch {} } this.running.clear(); this.note(); }
}

module.exports = { Engine, detectHardware, parseDevices, threadPlan, pickContext, serverPath };
