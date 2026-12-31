'use strict';
// "Eigene Modelle": a base brain plus its own role, knowledge, skills, tools and settings. Stored locally, usable in
// the chat and by background agents. This specialises a base model, it does not change its neural weights.
const path = require('path');
const crypto = require('crypto');
const { readJson, writeJsonAtomic } = require('../store');
const catalog = require('../brain/catalog');

class Profiles {
  constructor(dir) { this.file = path.join(dir, 'models.json'); this.items = readJson(this.file, []); }
  _save() { writeJsonAtomic(this.file, this.items); }
  list() { return [...this.items].sort((a, b) => a.name.localeCompare(b.name)); }
  get(id) { return this.items.find((m) => m.id === id) || null; }
  find(q) { const s = String(q || '').toLowerCase().trim(); if (!s) return null; return this.items.find((m) => m.id === s || m.name.toLowerCase() === s) || this.items.find((m) => s.includes(m.name.toLowerCase())) || null; }
  upsert(p) {
    const name = String(p.name || '').trim().slice(0, 60); if (!name) throw new Error('Das Modell braucht einen Namen.');
    if (p.base && p.base !== 'auto' && !catalog.get(p.base)) throw new Error('Unbekanntes Basis-Gehirn: ' + p.base);
    let m = p.id ? this.get(p.id) : this.items.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!m) { m = { id: 'mod_' + crypto.randomBytes(5).toString('hex'), created: Date.now(), color: ['#7df9ff', '#ffb86b', '#b388ff', '#69f0ae', '#ff7597', '#ffe66d'][this.items.length % 6] }; this.items.push(m); }
    Object.assign(m, { name, base: p.base || m.base || 'auto', instructions: String(p.instructions ?? m.instructions ?? '').slice(0, 8000), temperature: p.temperature ?? m.temperature ?? 0.6, thinking: p.thinking || m.thinking || 'auto', packs: p.packs || m.packs || [], skills: p.skills || m.skills || [], knowledge: p.knowledge || m.knowledge || [], updated: Date.now() });
    this._save(); return m;
  }
  remove(id) { const n = this.items.length; this.items = this.items.filter((m) => m.id !== id); this._save(); return n !== this.items.length; }
}
module.exports = { Profiles };
