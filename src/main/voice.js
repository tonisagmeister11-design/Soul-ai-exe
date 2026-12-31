'use strict';
// Speech runs completely on this PC. Fallbacks without the voice download: the speech recognition and voices of Windows.
// The microphone is only used while the user has switched it on in the window.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { helperPath, psFileCommand } = require('./helpers/pc');
const { downloadAll, isPinnedFile } = require('./brain/downloader');

const HF = 'https://huggingface.co';
const PACK = [
  { dir: 'listen', repo: 'csukuangfj/sherpa-onnx-whisper-small', rev: '8f3c18b358db4d1f2fc1eae49d75cd20989e4309', files: [
    { path: 'small-encoder.int8.onnx', size: 112442483, sha256: '4cbe7b22fa9026b843b60a68640c747de05bafb1a11b57edc0e66c232d9f33a9' },
    { path: 'small-decoder.int8.onnx', size: 262226114, sha256: 'acad50b5c782696e91b55914cc5ab4f756f1532f76e22aa6fc615f39fb69a8ee' },
    { path: 'small-tokens.txt', size: 816730, sha256: 'b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126' } ] },
  { dir: 'speak', repo: 'csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11', rev: 'cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4', files: [
    { path: 'duration_predictor.int8.onnx', size: 3700147, sha256: 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db' },
    { path: 'text_encoder.int8.onnx', size: 36416150, sha256: 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff' },
    { path: 'vector_estimator.int8.onnx', size: 78400833, sha256: '20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd' },
    { path: 'vocoder.int8.onnx', size: 25991073, sha256: 'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152' },
    { path: 'tts.json', size: 8253, sha256: '42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09' },
    { path: 'unicode_indexer.bin', size: 262144, sha256: '8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30' },
    { path: 'voice.bin', size: 517168, sha256: '67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8' } ] },
];
/** Order follows the speaker ids of the voice file; the pitch was measured. */
const VOICES = [
  { id: 6, name: 'Titan', note: 'sehr tief, männlich' }, { id: 9, name: 'Atlas', note: 'tief, männlich' }, { id: 7, name: 'Orion', note: 'warm, männlich' }, { id: 5, name: 'Leon', note: 'mittel, männlich' }, { id: 8, name: 'Milan', note: 'heller, männlich' },
  { id: 4, name: 'Nora', note: 'ruhig, weiblich' }, { id: 2, name: 'Vega', note: 'warm, weiblich' }, { id: 0, name: 'Luna', note: 'klar, weiblich' }, { id: 3, name: 'Mira', note: 'lebhaft, weiblich' }, { id: 1, name: 'Stella', note: 'hell, weiblich' },
];

class VoiceService {
  constructor({ dir, emit = () => {}, fork }) { this.dir = dir; this.emit = emit; this.fork = fork; this.proc = null; this.waiting = new Map(); this.seq = 0; this.download = null; }
  files() { return PACK.flatMap((p) => p.files.map((f) => ({ url: `${HF}/${p.repo}/resolve/${p.rev}/${f.path}`, dest: path.join(this.dir(), p.dir, f.path), size: f.size, sha256: f.sha256 }))); }
  installed() { return this.files().every((f) => isPinnedFile(f.dest, f.size)); }
  status() { return { installed: this.installed(), bytes: this.files().reduce((n, f) => n + f.size, 0), voices: VOICES, downloading: !!this.download, progress: this.download && this.download.progress }; }
  async install() {
    if (this.download) throw new Error('Die Stimme wird schon geladen.'); const abort = new AbortController(); this.download = { abort, progress: null };
    try { await downloadAll(this.files(), { signal: abort.signal, onProgress: (p) => { if (this.download) this.download.progress = p; this.emit('voice-download', p); } }); this.emit('voice-download', { phase: 'installed', done: 1, total: 1 }); return true; }
    catch (e) { this.emit('voice-download', { phase: e.name === 'AbortError' ? 'paused' : 'error', error: e.message }); throw e; }
    finally { this.download = null; }
  }
  cancel() { if (this.download) this.download.abort.abort(); }
  remove() { this.stop(); fs.rmSync(this.dir(), { recursive: true, force: true }); }
  async worker() {
    if (this.proc) return this.proc;
    const p = this.fork(path.join(__dirname, 'voice-worker.js')); this.proc = p;
    p.on('message', (m) => { const w = this.waiting.get(m.id); if (!w) return; this.waiting.delete(m.id); if (m.error) w.reject(new Error(m.error)); else w.resolve(m.result); });
    p.on('exit', () => { if (this.proc !== p) return; this.proc = null; for (const w of this.waiting.values()) w.reject(new Error('Der Sprachdienst wurde beendet.')); this.waiting.clear(); });
    this.post(p, 'init', { dir: this.dir() }).catch(() => {}); return p;
  }
  post(p, job, payload) { return new Promise((resolve, reject) => { const id = ++this.seq; this.waiting.set(id, { resolve, reject }); (p.postMessage ? p.postMessage({ id, job, payload }) : p.send({ id, job, payload })); }); }
  async call(job, payload) {
    if (!this.installed()) throw Object.assign(new Error('Die lokale Stimme ist noch nicht geladen.'), { code: 'NO_VOICE' });
    clearTimeout(this.idle); try { return await this.post(await this.worker(), job, payload); } finally { clearTimeout(this.idle); this.idle = setTimeout(() => this.stop(), 10 * 60000); if (this.idle.unref) this.idle.unref(); } // free the memory when unused
  }
  speak(text, { voice, speed, lang }) { return this.call('speak', { text: spoken(text), voice, speed, lang: String(lang || 'de').slice(0, 2) }); }
  async listen(samples, sampleRate, lang) { const r = await this.call('listen', { samples, sampleRate, lang: String(lang || 'de').slice(0, 2) }); return { text: clean(r.text) }; }
  stop() { clearTimeout(this.idle); const p = this.proc; this.proc = null; for (const w of this.waiting.values()) w.reject(new Error('Der Sprachdienst wurde beendet.')); this.waiting.clear(); if (p) try { p.kill(); } catch {} }
}
/** Text the way it should be pronounced. */
function spoken(t) { return String(t).replace(/\bSoul\b/g, 'Sohl').replace(/https?:\/\/(www\.)?([^\s/]+)\S*/g, '$2').replace(/[*_`#>|~]+/g, ' ').replace(/\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim(); }
/** Whisper writes typical phrases for silence and noise; those are not something the user said. */
function clean(t) { const s = String(t || '').replace(/\[[^\]]*\]|\([^)]*\)|♪/g, '').trim(); return /^(untertitel|vielen dank für|copyright|swr|zdf|das war's|bis zum nächsten mal|danke fürs? zuschauen|amara\.org)/i.test(s) && s.length < 90 ? '' : s.replace(/^[.\s…]+$/, '').replace(/\b(sol|saul|sohl|seoul|soll?)\b(?=[,.!?])/gi, 'Soul').replace(/^(hey |hallo |ok |okay )?(sol|saul|sohl|seoul)\b/i, (m, a) => (a || '') + 'Soul'); }

class WindowsStt {
  constructor(emit) { this.emit = emit; this.proc = null; }
  start(culture) {
    if (process.platform !== 'win32') { this.emit({ type: 'error', message: 'Für die Spracherkennung bitte zuerst die lokale Stimme laden (Einstellungen → Stimme).' }); return; }
    if (this.proc) return;
    const c = String(culture || 'de-DE').replace(/[^a-zA-Z-]/g, '');
    const proc = this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psFileCommand(helperPath('stt-helper.ps1'), `-Culture '${c}'`)], { windowsHide: true });
    readline.createInterface({ input: proc.stdout }).on('line', (line) => { try { this.emit(JSON.parse(line.replace(/^\uFEFF/, ''))); } catch {} });
    let err = ''; proc.stderr.on('data', (d) => { err += d; });
    proc.on('exit', (code) => { if (this.proc === proc) this.proc = null; this.emit({ type: 'stopped', code, stderr: err.slice(0, 400) }); });
  }
  stop() { if (this.proc) { try { this.proc.kill(); } catch {} this.proc = null; } }
}
module.exports = { VoiceService, WindowsStt, VOICES, spoken, clean };
