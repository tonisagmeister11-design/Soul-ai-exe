'use strict';
// Separate process for speech: Whisper (hearing) and Supertonic (speaking), both on this PC. If the native library
// ever crashes, only this process ends and Soul keeps running.
const path = require('path');
const port = process.parentPort || { on: (_e, fn) => process.on('message', (m) => fn({ data: m })), postMessage: (m) => process.send(m) };
let lib = null, tts = null, stt = null, dir = '';
const threads = Math.max(2, Math.min(6, Math.floor(require('os').cpus().length / 2)));
const load = () => (lib = lib || require('sherpa-onnx-node'));

function speaker() {
  if (tts) return tts; const d = (f) => path.join(dir, 'speak', f);
  return (tts = new (load().OfflineTts)({ model: { supertonic: { durationPredictor: d('duration_predictor.int8.onnx'), textEncoder: d('text_encoder.int8.onnx'), vectorEstimator: d('vector_estimator.int8.onnx'), vocoder: d('vocoder.int8.onnx'), ttsJson: d('tts.json'), unicodeIndexer: d('unicode_indexer.bin'), voiceStyle: d('voice.bin') }, numThreads: threads, provider: 'cpu' } }));
}
function listener(lang) {
  if (stt && stt.lang === lang) return stt.r; const d = (f) => path.join(dir, 'listen', f);
  stt = { lang, r: new (load().OfflineRecognizer)({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { whisper: { encoder: d('small-encoder.int8.onnx'), decoder: d('small-decoder.int8.onnx'), language: lang, task: 'transcribe', tailPaddings: -1 }, tokens: d('small-tokens.txt'), numThreads: threads, provider: 'cpu', debug: 0 } }) };
  return stt.r;
}
const jobs = {
  init: (p) => { dir = p.dir; return true; },
  async speak({ text, voice, speed, lang }) {
    const a = await speaker().generateAsync({ text, enableExternalBuffer: false, generationConfig: new (load().GenerationConfig)({ sid: voice || 0, speed: speed || 1, numSteps: 6, extra: { lang: lang || 'de' } }) });
    return { samples: Float32Array.from(a.samples), sampleRate: a.sampleRate };
  },
  async listen({ samples, sampleRate, lang }) {
    const r = listener(lang || 'de'), s = r.createStream(); s.acceptWaveform({ samples: samples instanceof Float32Array ? samples : Float32Array.from(Object.values(samples)), sampleRate });
    if (r.decodeAsync) await r.decodeAsync(s); else r.decode(s); return { text: String(r.getResult(s).text || '').trim() };
  },
};
let chain = Promise.resolve();
port.on('message', ({ data }) => { chain = chain.then(async () => { try { port.postMessage({ id: data.id, result: await jobs[data.job](data.payload || {}) }); } catch (e) { port.postMessage({ id: data.id, error: e.message || String(e) }); } }); });
