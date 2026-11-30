// Voice I/O: sentence-streamed TTS (Windows voices or OpenAI), speech recognition (Windows offline or
// Whisper with voice-activity detection), real microphone levels for the brain, wake word.
import { speakable } from './markdown.js';

export class Voice {
  constructor({ getSettings, onLevel, onSpeakLevel, onSpeakingChange, onTranscript, onPartial, onMicState, onError }) {
    Object.assign(this, { getSettings, onLevel, onSpeakLevel, onSpeakingChange, onTranscript, onPartial, onMicState, onError });
    this.queue = []; this.speaking = false; this.buffer = ''; this.inCode = false; this.ttsGen = 0;
    this.mic = 'off'; // off | active | wake
    this.voices = [];
    const load = () => { this.voices = speechSynthesis.getVoices(); };
    load(); speechSynthesis.onvoiceschanged = load;
    this.audioCtx = null;
    this.finalBuf = ''; this.finalTimer = null;
  }
  s() { return this.getSettings().voice; }

  // ---------------- TTS ----------------
  listVoices() { return this.voices.map((v) => ({ name: v.name, lang: v.lang, local: v.localService })); }
  pickVoice() {
    const s = this.s(); const lang = (s.sttLanguage || 'de-DE').slice(0, 2);
    if (s.voiceName) { const v = this.voices.find((x) => x.name === s.voiceName); if (v) return v; }
    const cands = this.voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith(lang));
    return cands.find((v) => /natural|neural|online/i.test(v.name) && /conrad|killian|florian|stefan|male|mann/i.test(v.name))
      || cands.find((v) => /stefan|conrad|killian|florian|markus|male/i.test(v.name))
      || cands.find((v) => /natural|neural/i.test(v.name)) || cands[0] || this.voices[0] || null;
  }
  /** Feed streaming assistant text; complete sentences are spoken immediately. */
  feed(delta) {
    if (!this.s().autoSpeak) return;
    this.buffer += delta;
    for (;;) {
      if (this.inCode) { const e = this.buffer.indexOf('```'); if (e < 0) { this.buffer = this.buffer.slice(-2); return; } this.buffer = this.buffer.slice(e + 3); this.inCode = false; continue; }
      const f = this.buffer.indexOf('```');
      const seg = f >= 0 ? this.buffer.slice(0, f) : this.buffer;
      const m = /[.!?…;:](?=\s)|\n\s*\n/.exec(seg);
      if (m) { const end = m.index + m[0].length; this.enqueue(seg.slice(0, end)); this.buffer = this.buffer.slice(end); continue; }
      if (f >= 0) { this.enqueue(seg); this.buffer = this.buffer.slice(f + 3); this.inCode = true; continue; }
      break;
    }
  }
  flush() { if (this.buffer.trim() && !this.inCode) this.enqueue(this.buffer); this.buffer = ''; this.inCode = false; }
  say(text) { if (this.s().autoSpeak) { this.enqueue(text); } }
  enqueue(text) {
    const t = speakable(text); if (!t || t.length < 2) return;
    this.queue.push(t); this.pump();
  }
  setSpeaking(on) { if (this.speaking !== on) { this.speaking = on; this.onSpeakingChange(on); } }
  async pump() {
    if (this.busy) return;
    const next = this.queue.shift();
    if (!next) { this.setSpeaking(false); return; }
    this.busy = true; this.setSpeaking(true);
    const gen = this.ttsGen;
    try {
      if (this.s().ttsProvider === 'openai') await this.playOpenAI(next, gen);
      else await this.playSystem(next, gen);
    } catch (e) { this.onError && this.onError('Sprachausgabe: ' + e.message); }
    this.busy = false;
    if (gen === this.ttsGen) this.pump(); else this.setSpeaking(false);
  }
  playSystem(text, gen) {
    return new Promise((resolve) => {
      if (gen !== this.ttsGen) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      const s = this.s(); const v = this.pickVoice();
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = s.rate || 1; u.pitch = s.pitch ?? 0.8; u.volume = s.volume ?? 0.9;
      let env = 0; let raf;
      const loop = () => { env *= 0.9; this.onSpeakLevel(0.25 + env); raf = requestAnimationFrame(loop); };
      u.onboundary = () => { env = 0.75; };
      u.onstart = () => { loop(); };
      const end = () => { cancelAnimationFrame(raf); this.onSpeakLevel(0); resolve(); };
      u.onend = end; u.onerror = end;
      speechSynthesis.speak(u);
      // Chrome bug guard: very long utterances can stall
      setTimeout(() => { if (speechSynthesis.speaking && gen === this.ttsGen) {/* still speaking */} }, 15000);
    });
  }
  async playOpenAI(text, gen) {
    const buf = await window.soul.tts(text);
    if (gen !== this.ttsGen) return;
    const ctx = this.ctx(); const audio = await ctx.decodeAudioData(buf.buffer ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : buf);
    if (gen !== this.ttsGen) return;
    const src = ctx.createBufferSource(); src.buffer = audio;
    const gain = ctx.createGain(); gain.gain.value = this.s().volume ?? 0.9;
    const an = ctx.createAnalyser(); an.fftSize = 512;
    src.connect(an); an.connect(gain); gain.connect(ctx.destination);
    this.currentSrc = src;
    const data = new Uint8Array(an.fftSize); let raf;
    const loop = () => { an.getByteTimeDomainData(data); let sum = 0; for (const x of data) sum += ((x - 128) / 128) ** 2; this.onSpeakLevel(Math.min(1, Math.sqrt(sum / data.length) * 4)); raf = requestAnimationFrame(loop); };
    await new Promise((res) => { src.onended = () => { cancelAnimationFrame(raf); this.onSpeakLevel(0); res(); }; src.start(); loop(); });
  }
  stopSpeaking() {
    this.ttsGen++; this.queue = []; this.buffer = ''; this.inCode = false;
    try { speechSynthesis.cancel(); } catch {}
    try { this.currentSrc && this.currentSrc.stop(); } catch {}
    this.busy = false; this.setSpeaking(false); this.onSpeakLevel(0);
  }
  ctx() { if (!this.audioCtx) this.audioCtx = new AudioContext(); if (this.audioCtx.state === 'suspended') this.audioCtx.resume(); return this.audioCtx; }

  // ---------------- STT ----------------
  async startMic(mode = 'active') {
    if (this.mic !== 'off') await this.stopMic();
    this.mic = mode; this.onMicState(mode);
    const s = this.s();
    if (s.sttProvider === 'whisper') return this.startWhisper();
    await window.soul.sttStart(s.sttLanguage);
  }
  async stopMic() {
    const was = this.mic; this.mic = 'off'; this.onMicState('off'); this.onLevel(0);
    clearTimeout(this.finalTimer);
    if (this.finalBuf.trim() && was === 'active') { const t = this.finalBuf.trim(); this.finalBuf = ''; this.onTranscript(t, { viaWake: false }); }
    this.finalBuf = '';
    try { await window.soul.sttStop(); } catch {}
    this.stopWhisper();
  }
  /** Events from the Windows recognizer helper. */
  handleStt(ev) {
    if (this.mic === 'off') return;
    if (ev.type === 'level') { this.onLevel(Math.min(1, (ev.level || 0) / 60)); return; }
    if (ev.type === 'error') { this.onError(ev.message); this.mic = 'off'; this.onMicState('off'); return; }
    if (ev.type === 'stopped') { if (this.mic !== 'off') { this.mic = 'off'; this.onMicState('off'); if (ev.code) this.onError('Spracherkennung beendet. ' + (ev.stderr || '')); } return; }
    if (this.speaking) return; // never transcribe SOUL's own voice
    if (ev.type === 'partial') { this.onPartial(this.finalBuf + ' ' + ev.text); return; }
    if (ev.type === 'final') this.handleFinal(ev.text);
  }
  handleFinal(text) {
    text = String(text || '').trim(); if (!text) return;
    const s = this.s();
    if (this.mic === 'wake') {
      const phrase = (s.wakeWordPhrase || 'soul').toLowerCase();
      const low = text.toLowerCase(); const idx = low.indexOf(phrase);
      if (idx < 0) return;
      const rest = text.slice(idx + phrase.length).replace(/^[\s,.:!]+/, '');
      this.onWake && this.onWake();
      if (rest.length > 2) this.onTranscript(rest, { viaWake: true });
      else { this.mic = 'active'; this.onMicState('active'); this.wakeFollow = true; }
      return;
    }
    this.finalBuf += (this.finalBuf ? ' ' : '') + text;
    this.onPartial(this.finalBuf);
    clearTimeout(this.finalTimer);
    this.finalTimer = setTimeout(() => {
      const t = this.finalBuf.trim(); this.finalBuf = '';
      if (!t) return;
      this.onTranscript(t, { viaWake: !!this.wakeFollow });
      if (this.wakeFollow) { this.wakeFollow = false; this.mic = 'wake'; this.onMicState('wake'); }
      else if (!s.continuous) this.stopMic();
    }, Math.max(500, (s.silenceMs || 1300) - 600));
  }

  // Whisper with simple voice-activity detection on the real microphone signal
  async startWhisper() {
    try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { this.onError('Mikrofon nicht verfügbar: ' + e.message); this.mic = 'off'; this.onMicState('off'); return; }
    const ctx = this.ctx(); const src = ctx.createMediaStreamSource(this.stream);
    const an = ctx.createAnalyser(); an.fftSize = 1024; src.connect(an);
    const data = new Uint8Array(an.fftSize);
    let rec = null, chunks = [], voiced = 0, silentSince = 0, startedAt = 0;
    const s = this.s();
    const startRec = () => {
      chunks = []; rec = new MediaRecorder(this.stream, { mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm' });
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        const blob = new Blob(chunks, { type: rec.mimeType }); rec = null;
        if (blob.size < 6000 || this.mic === 'off') return;
        try {
          this.onPartial('… transkribiere');
          const text = await window.soul.whisper(new Uint8Array(await blob.arrayBuffer()), blob.type);
          if (text.trim()) {
            if (this.mic === 'wake') this.handleFinal(text);
            else { this.onTranscript(text.trim(), { viaWake: !!this.wakeFollow }); if (this.wakeFollow) { this.wakeFollow = false; this.mic = 'wake'; this.onMicState('wake'); } else if (!s.continuous) this.stopMic(); }
          } else this.onPartial('');
        } catch (e) { this.onError(e.message); }
      };
      rec.start(250); startedAt = performance.now();
    };
    const loop = () => {
      if (this.mic === 'off' || !this.stream) return;
      an.getByteTimeDomainData(data); let sum = 0; for (const x of data) sum += ((x - 128) / 128) ** 2;
      const lvl = Math.min(1, Math.sqrt(sum / data.length) * 5); this.onLevel(lvl);
      const now = performance.now();
      if (!this.speaking) {
        if (lvl > 0.12) { voiced++; silentSince = now; if (!rec && voiced > 3) startRec(); }
        else if (rec && now - silentSince > (s.silenceMs || 1300)) { voiced = 0; rec.stop(); }
        if (rec && now - startedAt > 60000) rec.stop();
      }
      this.vadRaf = requestAnimationFrame(loop);
    };
    loop();
  }
  stopWhisper() {
    cancelAnimationFrame(this.vadRaf);
    if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; }
  }
}
