'use strict';
// Decides which base brain and which own model answers, and hands out engine endpoints.
const catalog = require('../brain/catalog');

class Brains {
  constructor({ engine, store, profiles }) { this.engine = engine; this.store = store; this.profiles = profiles; }
  activeProfile() { const id = this.store.get().brain.activeModel; return id ? this.profiles.get(id) : null; }
  /** Main base: the chosen one if installed, otherwise the strongest installed one. */
  mainBase() {
    const want = this.store.get().brain.base; if (process.env.SOUL_ENGINE_URL) return want && want !== 'auto' ? want : 'soul-basis';
    if (want && want !== 'auto' && this.engine.installed(want)) return want;
    const have = this.engine.installedIds(), usual = have.filter((id) => !(catalog.get(id) || {}).special); return usual[usual.length - 1] || have[have.length - 1] || null; // Heretic only when it was chosen
  }
  baseFor(profile) { const b = profile && profile.base; return b && b !== 'auto' && this.engine.installed(b) ? b : this.mainBase(); }
  async endpoint(profile, { background = false } = {}) {
    const main = this.mainBase(); let id = this.baseFor(profile);
    if (!id) { const e = new Error('Kein Gehirn installiert'); e.code = 'NO_BRAIN'; throw e; }
    // A background agent never unloads the brain the user is talking to: without room for a second one it shares the main one.
    if (background && id !== main && !this.engine.running.has(id) && !(await this.engine.roomFor(id))) id = main;
    return this.engine.endpoint(id);
  }
  async restart(profile) { const id = this.baseFor(profile); if (id && !process.env.SOUL_ENGINE_URL) { const r = this.engine.running.get(id); if (r && r.proc && r.proc.exitCode !== null) this.engine.running.delete(id); } }
  /** Soul Ultra with or without Heretic. Only changes what runs when that version is on this PC; missing = it has to be downloaded first. */
  heretic(on) {
    const now = this.mainBase(), here = catalog.get(now), pair = catalog.twin(now) ? now : 'soul-ultra-2', t = catalog.twin(pair), want = !!catalog.get(pair).special === !!on ? pair : t.id, active = now === pair;
    const brain = { heretic: !!on }, missing = !this.engine.installed(want); if (active && !missing) brain.base = want; else if (active && !on && here.special) brain.base = 'auto';
    this.store.update({ brain }); return { want, missing, changed: this.mainBase() !== now };
  }
  /** How many tokens the brain that answers can hold; the smallest size Soul ever uses as long as it has not started. */
  ctxSize() { const r = this.engine.running && this.engine.running.get(this.baseFor(this.activeProfile())); return (r && r.ctx) || Number(process.env.SOUL_ENGINE_URL && process.env.SOUL_ENGINE_CTX) || 16384; }
  label(profile) { const b = catalog.get(this.baseFor(profile)); return profile ? profile.name : b ? b.name : 'Soul'; }
  status() {
    const p = this.activeProfile(), base = this.baseFor(p), b = catalog.get(base), run = this.engine.running.get(base);
    return { base, name: this.label(p), engine: b ? b.engine : null, profile: p ? p.id : null, loaded: !!(run && run.up) || !!process.env.SOUL_ENGINE_URL };
  }
}
module.exports = { Brains };
