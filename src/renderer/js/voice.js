// Speaking and listening. Audio stays on this PC: recognised by the local Whisper model (or Windows as a fallback),
// spoken by the local voice (or a Windows voice). The microphone only runs while it is switched on.
import { speakable } from './markdown.js';
export class Voice {
  constructor(cb) { Object.assign(this, cb); this.queue = []; this.buf = ''; this.gen = 0; this.speaking = this.busy = false; this.mic = 'off'; this.said = ''; const l = () => { this.voices = speechSynthesis.getVoices(); }; l(); speechSynthesis.onvoiceschanged = l; }
  s() { return this.settings().voice; }
  ctx() { this.ac = this.ac || new AudioContext(); if (this.ac.state === 'suspended') this.ac.resume(); return this.ac; }
  // ---- speaking: whole sentences while the answer is still being written
  feed(d) {
    if (!this.s().autoSpeak) return; this.buf += d;
    for (;;) {
      if (this.code) { const e = this.buf.indexOf('```'); if (e < 0) { this.buf = this.buf.slice(-2); return; } this.buf = this.buf.slice(e + 3); this.code = false; continue; }
      const f = this.buf.indexOf('```'), seg = f >= 0 ? this.buf.slice(0, f) : this.buf, m = /(?<!\b(?:z|B|d|h|u|a|ca|bzw|usw|Nr|\d+))[.!?…:](?=\s)|\n/.exec(seg);
      if (m) { const e = m.index + m[0].length; this.say(seg.slice(0, e)); this.buf = this.buf.slice(e); continue; }
      if (f >= 0) { this.say(seg); this.buf = this.buf.slice(f + 3); this.code = true; continue; } return;
    }
  }
  flush() { if (!this.code && this.buf.trim()) this.say(this.buf); this.buf = ''; this.code = false; }
  say(text, force) { if (!force && !this.s().autoSpeak) return; const t = speakable(text); if (t.length < 2 || !/[\p{L}\d]/u.test(t)) return; const l = this.queue[this.queue.length - 1]; if (l && !l.audio && l.text.length + t.length < 90) l.text += ' ' + t; else this.queue.push({ text: t }); this.pump(); }
  prepare(q) { if (!q || q.audio || !this.local()) return; q.audio = window.soul.speak(q.text); q.audio.catch(() => {}); }
  local() { return this.s().ttsProvider !== 'windows' && this.hasLocal(); }
  set(on) { if (this.speaking !== on) { this.speaking = on; this.onSpeaking(on); } }
  async pump() {
    if (this.busy) return; const q = this.queue.shift(); if (!q) return this.set(false); this.busy = true; this.set(true); const g = this.gen;
    try { if (this.local()) { this.prepare(q); this.prepare(this.queue[0]); await this.play(await q.audio, g); } else await this.windows(q.text, g); } catch (e) { if (g === this.gen) { this.onError('Sprachausgabe: ' + e.message); this.queue = []; } }
    if (g === this.gen) { this.busy = false; this.pump(); }
  }
  play(a, g) {
    return new Promise((done) => {
      if (g !== this.gen) return done(); const c = this.ctx(), b = c.createBuffer(1, a.samples.length, a.sampleRate); b.copyToChannel(new Float32Array(a.samples), 0); const src = this.src = c.createBufferSource(); src.buffer = b; const v = c.createGain(); v.gain.value = this.s().volume ?? 0.9; const an = c.createAnalyser(); an.fftSize = 512; src.connect(an); an.connect(v); v.connect(c.destination);
      const d = new Float32Array(an.fftSize); let raf; const loop = () => { an.getFloatTimeDomainData(d); let s = 0; for (const x of d) s += x * x; this.onSpeakLevel(Math.min(1, Math.sqrt(s / d.length) * 5)); raf = requestAnimationFrame(loop); }; src.onended = () => { cancelAnimationFrame(raf); this.onSpeakLevel(0); done(); }; src.start(); loop();
    });
  }
  windows(text, g) {
    return new Promise((done) => {
      if (g !== this.gen) return done(); const u = new SpeechSynthesisUtterance(text), s = this.s(), l = (s.sttLanguage || 'de').slice(0, 2), c = this.voices.filter((x) => x.lang.toLowerCase().startsWith(l)); const v = this.voices.find((x) => x.name === s.voiceName) || c.find((x) => /stefan|conrad|killian|florian|markus/i.test(x.name)) || c[0] || this.voices[0]; if (!v) return done(); u.voice = v; u.lang = v.lang; u.rate = s.rate || 1; u.pitch = s.pitch ?? 0.9; u.volume = s.volume ?? 0.9;
      let e = 0, raf; const loop = () => { e *= 0.9; this.onSpeakLevel(0.2 + e); raf = requestAnimationFrame(loop); }; u.onboundary = () => { e = 0.7; }; u.onstart = loop; u.onend = u.onerror = () => { cancelAnimationFrame(raf); this.onSpeakLevel(0); done(); }; speechSynthesis.speak(u);
    });
  }
  hush() { this.gen++; this.queue = []; this.buf = ''; this.code = false; try { speechSynthesis.cancel(); } catch {} try { this.src && this.src.stop(); } catch {} this.busy = false; this.set(false); this.onSpeakLevel(0); }
  // ---- listening
  async start(mode = 'active') {
    if (this.mic !== 'off') await this.stop(); this.mic = mode; this.onMic(mode);
    if (!this.hasLocal()) { await window.soul.sttStart(this.s().sttLanguage); return; }
    try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) { this.mic = 'off'; this.onMic('off'); this.onError('Kein Zugriff auf das Mikrofon. Bitte in den Windows-Einstellungen unter Datenschutz > Mikrofon erlauben. (' + e.message + ')'); return; }
    if (this.mic === 'off') return this.release();
    const c = this.rec = new AudioContext({ sampleRate: 16000 }), src = c.createMediaStreamSource(this.stream), node = c.createScriptProcessor(1024, 1, 1); src.connect(node); node.connect(c.destination);
    let floor = 0.006, pre = [], talk = null, quiet = 0, loud = 0;
    node.onaudioprocess = (e) => {
      const x = new Float32Array(e.inputBuffer.getChannelData(0)); let s = 0; for (const v of x) s += v * v; const rms = Math.sqrt(s / x.length); this.onLevel(this.speaking ? 0 : Math.min(1, rms * 9)); if (this.speaking) { talk = null; pre = []; loud = 0; return; } // never listens to its own voice
      const on = rms > Math.max(0.011, floor * 3); if (!on) floor = floor * 0.97 + rms * 0.03; const sec = x.length / 16000;
      if (!talk) { pre.push(x); if (pre.length > 6) pre.shift(); loud = on ? loud + sec : 0; if (loud > 0.12) { talk = pre; pre = []; quiet = 0; } return; }
      talk.push(x); quiet = on ? 0 : quiet + sec; if (quiet * 1000 > (this.s().silenceMs || 1100) || talk.length * sec > 45) { const t = talk; talk = null; loud = 0; this.recognise(t); }
    };
  }
  async recognise(parts) {
    const n = parts.reduce((a, p) => a + p.length, 0); if (n < 16000 * 0.45) return; const all = new Float32Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } this.onPartial('…');
    try { const { text } = await window.soul.listen(all, 16000); this.onPartial(''); if (text && this.mic !== 'off') this.heard(text); } catch (e) { this.onPartial(''); this.onError(e.message); }
  }
  heard(text) {
    text = text.trim(); if (!text) return; const s = this.s();
    if (this.mic === 'wake') { const w = (s.wakeWordPhrase || 'soul').toLowerCase(), i = text.toLowerCase().indexOf(w); if (i < 0) return; const rest = text.slice(i + w.length).replace(/^[\s,.:!?]+/, ''); this.onWake(); if (rest.length > 2) this.onText(rest); else { this.mic = 'active'; this.follow = true; this.onMic('active'); } return; }
    this.onText(text); if (this.follow) { this.follow = false; this.mic = 'wake'; this.onMic('wake'); } else if (!s.continuous) this.stop();
  }
  /** Events of the Windows recogniser, used while the local voice is not installed. */
  windowsEvent(ev) {
    if (this.mic === 'off') return; if (ev.type === 'level') return this.onLevel(Math.min(1, (ev.level || 0) / 60)); if (ev.type === 'error' || ev.type === 'stopped') { this.mic = 'off'; this.onMic('off'); if (ev.message || ev.code) this.onError(ev.message || 'Die Windows-Spracherkennung wurde beendet.'); return; }
    if (this.speaking) return; if (ev.type === 'partial') return this.onPartial((this.said + ' ' + ev.text).trim()); if (ev.type !== 'final') return; if (this.mic === 'wake') return this.heard(ev.text);
    this.said = (this.said + ' ' + ev.text).trim(); this.onPartial(this.said); clearTimeout(this.timer); this.timer = setTimeout(() => { const t = this.said; this.said = ''; this.onPartial(''); this.heard(t); }, 700);
  }
  release() { if (this.stream) this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; if (this.rec) this.rec.close().catch(() => {}); this.rec = null; }
  async stop() { this.mic = 'off'; this.follow = false; this.said = ''; clearTimeout(this.timer); this.release(); this.onLevel(0); this.onPartial(''); this.onMic('off'); await window.soul.sttStop().catch(() => {}); }
}
