// Subtle synthesized interface sounds (WebAudio, no files). Can be switched off in the settings.
let ctx = null, enabled = true, master = null;
function ac() {
  if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.gain.value = 0.18; master.connect(ctx.destination); }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
export function setSfx(on) { enabled = on; }
function tone({ f = 440, f2 = null, d = 0.2, type = 'sine', g = 0.3, delay = 0 }) {
  if (!enabled) return;
  try {
    const a = ac(), t = a.currentTime + delay;
    const o = a.createOscillator(), v = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + 0.02); v.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(v); v.connect(master); o.start(t); o.stop(t + d + 0.05);
  } catch {}
}
export const sfx = {
  boot() { // low swell + shimmer
    if (!enabled) return;
    try {
      const a = ac(), t = a.currentTime; const n = a.createBufferSource(); const len = a.sampleRate * 3.2;
      const buf = a.createBuffer(1, len, a.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
      n.buffer = buf; const fl = a.createBiquadFilter(); fl.type = 'bandpass'; fl.Q.value = 4; fl.frequency.setValueAtTime(180, t); fl.frequency.exponentialRampToValueAtTime(2400, t + 2.8);
      const v = a.createGain(); v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(0.35, t + 1.8); v.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
      n.connect(fl); fl.connect(v); v.connect(master); n.start(t);
    } catch {}
    tone({ f: 55, f2: 110, d: 3.2, type: 'sine', g: 0.4 });
    tone({ f: 880, f2: 1760, d: 1.4, type: 'sine', g: 0.05, delay: 2.4 });
  },
  title() { tone({ f: 220, d: 1.6, g: 0.14 }); tone({ f: 330, d: 1.6, g: 0.1, delay: 0.05 }); tone({ f: 660, d: 1.2, g: 0.06, delay: 0.1 }); },
  send() { tone({ f: 620, f2: 980, d: 0.12, g: 0.08, type: 'triangle' }); },
  done() { tone({ f: 740, d: 0.16, g: 0.07 }); tone({ f: 1110, d: 0.24, g: 0.06, delay: 0.09 }); },
  success() { tone({ f: 523, d: 0.3, g: 0.08 }); tone({ f: 659, d: 0.3, g: 0.08, delay: 0.1 }); tone({ f: 784, d: 0.5, g: 0.08, delay: 0.2 }); tone({ f: 1046, d: 0.7, g: 0.05, delay: 0.32 }); },
  error() { tone({ f: 220, f2: 140, d: 0.4, g: 0.12, type: 'sawtooth' }); },
  wake() { tone({ f: 880, d: 0.12, g: 0.08 }); tone({ f: 1320, d: 0.16, g: 0.07, delay: 0.08 }); },
  micOn() { tone({ f: 500, f2: 800, d: 0.12, g: 0.07 }); },
  micOff() { tone({ f: 800, f2: 500, d: 0.12, g: 0.07 }); },
  alert() { tone({ f: 980, d: 0.18, g: 0.09, type: 'square' }); tone({ f: 980, d: 0.18, g: 0.09, type: 'square', delay: 0.25 }); },
};
