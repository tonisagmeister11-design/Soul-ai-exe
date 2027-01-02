'use strict';
// Persistent settings (JSON in the user's profile).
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
  'Du bist klug, ruhig und souverän, dabei kreativ und professionell. ' +
  'Du klingst natürlich und menschlich, bist technisch äußerst versiert, selbstständig und lösungsorientiert. ' +
  'Trockener, feiner Humor ist erlaubt, wenn er zur Situation passt.';

function defaultSettings(docsDir) {
  return {
    persona: { address: 'Master', personality: DEFAULT_PERSONALITY, language: 'de-DE', formal: true },
    // Local brain: base = which open model runs ('auto' = strongest installed), activeModel = own model of the user or null
    brain: { base: 'auto', heretic: false, activeModel: null, contextTokens: 0, thinking: 'auto', temperature: 0.6, selfCheck: true, parallelAgents: 4, useGpu: true, threads: 0, modelsDir: '' },
    access: 'standard',
    background: { keepRunning: true },
    voice: {
      ttsProvider: 'local', voiceId: 6, voiceName: '', rate: 1.05, pitch: 0.9, volume: 0.9, autoSpeak: true,
      sttProvider: 'local', sttLanguage: 'de-DE', wakeWord: false, wakeWordPhrase: 'soul', silenceMs: 1100, continuous: false,
    },
    permissions: { ...require('./permissions').ACCESS.standard },
    workspaceDir: path.join(docsDir, 'SOUL Projects'),
    allowedDirs: [],
    code: { recent: [], mode: 'edit' }, // code workspace: folders opened last, how changes are approved
    ui: { reducedMotion: false, introEnabled: true, introSound: true, quality: 'auto', setupDone: false },
  };
}

class Store {
  constructor(dataDir, docsDir) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'settings.json');
    this.secretsFile = path.join(dataDir, 'secrets.json');
    this.defaults = defaultSettings(docsDir);
    const saved = readJson(this.file, {});
    if (saved.claude) { // settings from versions that used a cloud API: keep personal choices, drop everything about the API
      delete saved.claude; delete saved.images; if (saved.permissions) delete saved.permissions.imageApi;
      if (saved.voice) { delete saved.voice.ttsProvider; delete saved.voice.sttProvider; for (const k of Object.keys(saved.voice)) if (/^openai/.test(k)) delete saved.voice[k]; }
      if (saved.ui) delete saved.ui.chatWidth;
      if (saved.persona && /^Du bist SOUL – extrem intelligent/.test(saved.persona.personality || '')) delete saved.persona.personality;
      // Own permission choices stay as they are; the old defaults make way for the access level chosen in the setup.
      const old = { files: 'auto', filesOutside: 'ask', terminal: 'ask', apps: 'auto', input: 'ask', screen: 'ask', web: 'auto', system: 'auto', blender: 'ask' };
      if (saved.permissions && Object.keys(old).some((k) => saved.permissions[k] && saved.permissions[k] !== old[k])) saved.access = 'custom'; else delete saved.permissions;
    }
    // A capability that is new since then follows the access level of the user, not the default of a fresh installation.
    if (saved.permissions) { const { ACCESS } = require('./permissions'), lvl = ACCESS[saved.access || 'standard']; for (const k of Object.keys(ACCESS.standard)) if (!saved.permissions[k]) saved.permissions[k] = (lvl && lvl[k]) || 'ask'; }
    this.settings = deepMerge(this.defaults, saved);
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

  /** API keys saved by earlier versions are no longer used. The user can delete the file from the settings. */
  hasOldKeys() { return Object.keys(readJson(this.secretsFile, {})).length > 0; }
  deleteOldKeys() { fs.rmSync(this.secretsFile, { force: true }); }
}

module.exports = { Store, readJson, writeJsonAtomic, deepMerge, defaultSettings };
