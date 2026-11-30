'use strict';
// Speech: offline Windows recognition (System.Speech helper), optional OpenAI Whisper transcription and
// OpenAI text-to-speech. The microphone is only used while the user has switched it on.
const { spawn } = require('child_process');
const readline = require('readline');
const { helperPath, psFileCommand } = require('./helpers/pc');

class WindowsStt {
  constructor(emit) { this.emit = emit; this.proc = null; }
  running() { return !!this.proc; }
  start(culture) {
    if (process.platform !== 'win32') { this.emit({ type: 'error', message: 'Windows-Spracherkennung ist nur unter Windows verfügbar. Bitte Whisper wählen.' }); return; }
    if (this.proc) return;
    const c = String(culture || 'de-DE').replace(/[^a-zA-Z-]/g, '');
    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psFileCommand(helperPath('stt-helper.ps1'), `-Culture '${c}'`)], { windowsHide: true });
    const rl = readline.createInterface({ input: this.proc.stdout });
    rl.on('line', (line) => { try { this.emit(JSON.parse(line.replace(/^﻿/, ''))); } catch {} });
    let err = '';
    this.proc.stderr.on('data', (d) => { err += d; });
    this.proc.on('exit', (code) => { this.proc = null; this.emit({ type: 'stopped', code, stderr: err.slice(0, 400) }); });
  }
  stop() { if (this.proc) { try { this.proc.kill(); } catch {} this.proc = null; } }
}

async function whisperTranscribe(key, model, audioBuf, mime, language) {
  const form = new FormData();
  const ext = /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : 'webm';
  form.append('file', new Blob([audioBuf], { type: mime }), 'speech.' + ext);
  form.append('model', model || 'whisper-1');
  if (language) form.append('language', language.slice(0, 2));
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: form });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('Whisper-Fehler ' + res.status + ': ' + ((j.error && j.error.message) || ''));
  return j.text || '';
}

async function openaiSpeech(key, { model, voice, text, speed }) {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: model || 'gpt-4o-mini-tts', voice: voice || 'onyx', input: text, speed: speed || 1.0, response_format: 'mp3',
      ...(String(model).includes('gpt-4o') ? { instructions: 'Ruhige, tiefe, souveräne und warme Stimme eines hochintelligenten KI-Butlers. Natürlich, nicht theatralisch.' } : {}) }),
  });
  if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error('TTS-Fehler ' + res.status + ': ' + ((j.error && j.error.message) || '')); }
  return Buffer.from(await res.arrayBuffer());
}

module.exports = { WindowsStt, whisperTranscribe, openaiSpeech };
