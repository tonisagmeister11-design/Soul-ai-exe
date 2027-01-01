'use strict';
// Local long-term memory, conversations and project registry (JSON files in userData).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readJson, writeJsonAtomic } = require('./store');

const id = (p) => p + '_' + crypto.randomBytes(6).toString('hex');
const STOP = new Set('der die das und oder ein eine einen ist sind mit für von zu im in am an auf den dem des the a an and or of to is are for on with mir mich mein meine bitte soul'.split(' '));
function tokens(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9äöüß]+/).filter((t) => t.length > 2 && !STOP.has(t));
}

class Memory {
  constructor(dir) {
    this.file = path.join(dir, 'memory.json');
    this.items = readJson(this.file, []);
  }
  _save() { writeJsonAtomic(this.file, this.items); }
  list() { return [...this.items].sort((a, b) => b.updated - a.updated); }
  add({ content, type = 'fact', tags = [], project = null, pinned = false }) {
    const now = Date.now();
    const dup = this.items.find((m) => m.content.trim().toLowerCase() === String(content).trim().toLowerCase());
    if (dup) { dup.updated = now; this._save(); return dup; }
    const item = { id: id('mem'), type, content: String(content).slice(0, 4000), tags, project, pinned, created: now, updated: now };
    this.items.push(item); this._save(); return item;
  }
  update(mid, patch) {
    const m = this.items.find((x) => x.id === mid);
    if (!m) return null;
    Object.assign(m, patch, { id: m.id, updated: Date.now() });
    this._save(); return m;
  }
  remove(mid) { const n = this.items.length; this.items = this.items.filter((m) => m.id !== mid); this._save(); return n !== this.items.length; }
  clear() { this.items = []; this._save(); }
  search(query, limit = 8) {
    const q = tokens(query);
    if (!q.length) return this.list().slice(0, limit);
    const scored = this.items.map((m) => {
      const t = tokens(m.content + ' ' + (m.tags || []).join(' ') + ' ' + (m.project || ''));
      let s = 0;
      for (const w of q) for (const x of t) { if (x === w) s += 2; else if (x.startsWith(w) || w.startsWith(x)) s += 1; }
      return { m, s };
    }).filter((x) => x.s > 0);
    scored.sort((a, b) => b.s - a.s || b.m.updated - a.m.updated);
    return scored.slice(0, limit).map((x) => x.m);
  }
  // pinned + preferences always, plus top matches for the message
  relevantFor(text, limit = 8) {
    const always = this.items.filter((m) => m.pinned || m.type === 'preference').slice(0, 10);
    const found = this.search(text, limit).filter((m) => !always.includes(m));
    return [...always, ...found].slice(0, limit + always.length);
  }
}

class Conversations {
  constructor(dir) {
    this.dir = path.join(dir, 'conversations');
    fs.mkdirSync(this.dir, { recursive: true });
  }
  create(model) {
    return { id: id('conv'), title: 'Neue Unterhaltung', created: Date.now(), updated: Date.now(), model, messages: [], ui: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0 }, summaryOf: null };
  }
  file(cid) { return path.join(this.dir, cid.replace(/[^a-z0-9_]/gi, '') + '.json'); }
  save(conv) { conv.updated = Date.now(); writeJsonAtomic(this.file(conv.id), conv); }
  load(cid) { return readJson(this.file(cid), null); }
  remove(cid) { try { fs.unlinkSync(this.file(cid)); return true; } catch { return false; } }
  list() {
    const out = [];
    for (const f of fs.readdirSync(this.dir)) {
      if (!f.endsWith('.json')) continue;
      const c = readJson(path.join(this.dir, f), null);
      if (c) out.push({ id: c.id, title: c.title, updated: c.updated, created: c.created, turns: (c.ui || []).filter((u) => u.role === 'user').length, kind: c.kind || 'chat', folder: c.folder || null });
    }
    return out.sort((a, b) => b.updated - a.updated);
  }
}

class Projects {
  constructor(dir) {
    this.file = path.join(dir, 'projects.json');
    this.data = readJson(this.file, { active: null, items: [] });
  }
  _save() { writeJsonAtomic(this.file, this.data); }
  list() { return [...this.data.items].sort((a, b) => b.updated - a.updated); }
  get(pid) { return this.data.items.find((p) => p.id === pid) || null; }
  byPath(p) { return this.data.items.find((x) => path.resolve(x.path).toLowerCase() === path.resolve(p).toLowerCase()) || null; }
  active() { return this.get(this.data.active); }
  upsert({ name, dir, type = 'general', notes }) {
    let p = this.byPath(dir);
    const now = Date.now();
    if (!p) { p = { id: id('prj'), name, path: dir, type, notes: notes || '', created: now, updated: now, artifacts: [] }; this.data.items.push(p); }
    else { p.updated = now; if (notes) p.notes = notes; if (type && type !== 'general') p.type = type; }
    this._save(); return p;
  }
  setActive(pid) { this.data.active = pid; const p = this.get(pid); if (p) p.updated = Date.now(); this._save(); return p; }
  addArtifact(pid, artifact) {
    const p = this.get(pid); if (!p) return;
    p.artifacts = (p.artifacts || []).filter((a) => a.path !== artifact.path);
    p.artifacts.push({ ...artifact, ts: Date.now() });
    p.updated = Date.now(); this._save();
  }
  remove(pid) { this.data.items = this.data.items.filter((p) => p.id !== pid); if (this.data.active === pid) this.data.active = null; this._save(); }
}

module.exports = { Memory, Conversations, Projects, tokens, newId: id };
