'use strict';
// Persistent settings + encrypted secrets (Windows: DPAPI via Electron safeStorage).
const fs = require('fs');
const path = require('path');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}
function deepMerge(base, patch) {
  if (Array.isArray(patch) || typeof patch !== 'object' || patch === null) return patch;
  const out = { ...(base && typeof base === 'object' && !Array.isArray(base) ? base : {}) };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = (v && typeof v === 'object' && !Array.isArray(v)) ? deepMerge(out[k], v) : v;
  }
  return out;
}

const DEFAULT_PERSONALITY =
  'Du bist SOUL – extrem intelligent, analytisch und kreativ, professionell, ruhig und souverän. ' +
  'Du klingst natürlich und menschlich, bist technisch äußerst versiert, selbstständig und lösungsorientiert. ' +
  'Trockener, feiner Humor ist erlaubt, wenn er zur Situation passt.';

function defaultSettings(docsDir) {
  return {
    persona: { address: 'Master', personality: DEFAULT_PERSONALITY, language: 'de-DE', formal: true },
    claude: {
      defaultModel: 'claude-opus-5-5', activeModel: null, effort: 'high',
      showThinking: true, useFallbacks: true, compactAtTokens: 180000,
    },
    voice: {
      ttsProvider: 'system', voiceName: '', rate: 1.0, pitch: 0.8, volume: 0.9, autoSpeak: true,
      sttProvider: 'windows', sttLanguage: 'de-DE', wakeWord: false, wakeWordPhrase: 'soul',
      silenceMs: 1300, openaiTtsVoice: 'onyx', openaiTtsModel: 'gpt-4o-mini-tts', openaiSttModel: 'whisper-1',
      continuous: false,
    },
    permissions: {
      files: 'auto', filesOutside: 'ask', terminal: 'ask', apps: 'auto', input: 'ask',
      screen: 'ask', web: 'auto', system: 'auto', imageApi: 'auto', blender: 'ask',
    },
    workspaceDir: path.join(docsDir, 'SOUL Projects'),
    allowedDirs: [],
    ui: { reducedMotion: false, introEnabled: true, introSound: true, chatWidth: 640 },
    images: { provider: 'openai', model: 'gpt-image-1' },
  };
}

class Store {
  constructor(dataDir, safeStorage, docsDir) {
    this.dir = dataDir;
    this.safeStorage = safeStorage;
    this.file = path.join(dataDir, 'settings.json');
    this.secretsFile = path.join(dataDir, 'secrets.json');
    this.defaults = defaultSettings(docsDir);
    this.settings = deepMerge(this.defaults, readJson(this.file, {}));
    this.memorySecrets = {};
    this.listeners = new Set();
    fs.mkdirSync(dataDir, { recursive: true });
  }
  get() { return this.settings; }
  update(patch) {
    this.settings = deepMerge(this.settings, patch || {});
    writeJsonAtomic(this.file, this.settings);
    for (const fn of this.listeners) { try { fn(this.settings); } catch {} }
    return this.settings;
  }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  activeModel() { return this.settings.claude.activeModel || this.settings.claude.defaultModel; }

  // ---- secrets ----
  encryptionAvailable() {
    try { return !!(this.safeStorage && this.safeStorage.isEncryptionAvailable()); } catch { return false; }
  }
  setSecret(name, value) {
    const all = readJson(this.secretsFile, {});
    if (!value) { delete all[name]; delete this.memorySecrets[name]; writeJsonAtomic(this.secretsFile, all); return { stored: 'deleted' }; }
    if (!this.encryptionAvailable()) {
      // Never write a plain-text key to disk. Keep it for this session only.
      this.memorySecrets[name] = value;
      return { stored: 'session-only' };
    }
    all[name] = this.safeStorage.encryptString(value).toString('base64');
    writeJsonAtomic(this.secretsFile, all);
    this.memorySecrets[name] = value;
    return { stored: 'encrypted' };
  }
  getSecret(name) {
    if (this.memorySecrets[name]) return this.memorySecrets[name];
    const all = readJson(this.secretsFile, {});
    if (!all[name] || !this.encryptionAvailable()) return null;
    try {
      const v = this.safeStorage.decryptString(Buffer.from(all[name], 'base64'));
      this.memorySecrets[name] = v;
      return v;
    } catch { return null; }
  }
  hasSecret(name) { return !!this.getSecret(name); }
}

module.exports = { Store, readJson, writeJsonAtomic, deepMerge, defaultSettings };
