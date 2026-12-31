'use strict';
// Skills: folders with a SKILL.md (open format). Bundled ones ship with the app, own ones live in the user's profile.
// Soul only sees names and descriptions until it opens one. Skills are reference texts, nothing in them runs by itself.
const fs = require('fs');
const path = require('path');
const { readJson } = require('./store');

const DE_EN = { spiel: 'game', spiele: 'game', spieler: 'player', gegner: 'enemy ai', kamera: 'camera', physik: 'physics', wasser: 'water', ozean: 'ocean', feuer: 'fire particles', partikel: 'particles', licht: 'lighting', beleuchtung: 'lighting', schatten: 'shadows', gelände: 'terrain', landschaft: 'terrain landscape', welt: 'world', figur: 'character', charakter: 'character', animation: 'animation', auto: 'vehicle car', fahrzeug: 'vehicle', rennen: 'racing', schießen: 'shooter', shooter: 'shooter fps', plattform: 'platformer', rätsel: 'puzzle', mehrspieler: 'multiplayer', multiplayer: 'multiplayer networking', speichern: 'save', menü: 'menu ui', oberfläche: 'ui', inventar: 'inventory', musik: 'music audio', ton: 'audio sound', sound: 'audio sound', leistung: 'performance optimization', ruckelt: 'performance optimization', textur: 'texture materials', texturen: 'texture materials', material: 'materials', modell: 'modeling model', modellieren: 'modeling', rendern: 'rendering', gras: 'grass foliage', baum: 'tree foliage', bäume: 'tree foliage', himmel: 'sky atmosphere', wolken: 'clouds', wetter: 'weather', leveldesign: 'level design', mod: 'mod', plugin: 'plugin', datapack: 'datapack', druck: 'printing stl', raumschiff: 'spaceship hard surface', schiff: 'ship vehicle', waffe: 'weapon', kreatur: 'creature', monster: 'creature enemy', gesicht: 'face head', kleidung: 'cloth', haare: 'hair', haus: 'architecture building', gebäude: 'architecture building', roboter: 'robot hard surface', explosion: 'explosion vfx', effekte: 'effects vfx', filmisch: 'cinematic' };
const EN_STOP = new Set('the and for with use when user wants asks this that from skill create creating build building make using into your any all via such like also not are you can code'.split(' '));
const tok = (s) => String(s || '').toLowerCase().replace(/(\w+)\.js\b/g, '$1js').replace(/\b([23])-d\b/g, '$1d').split(/[^a-z0-9äöüß+#]+/).filter((x) => x.length > 1 && !EN_STOP.has(x));

function frontmatter(md) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(md); if (!m) return { meta: {}, body: md };
  const meta = {}; let key = null;
  for (const l of m[1].split(/\r?\n/)) { const k = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(l); if (k) { key = k[1].toLowerCase(); meta[key] = /^[>|][+-]?$/.test(k[2]) ? '' : k[2].replace(/^(["'])([\s\S]*)\1$/, '$2'); } else if (key && /^\s+\S/.test(l) && typeof meta[key] === 'string') meta[key] = (meta[key] + ' ' + l.trim()).trim(); }
  return { meta, body: m[2] };
}

class Skills {
  constructor({ bundledDir, userDir }) { this.bundledDir = bundledDir; this.userDir = userDir; this.reload(); }
  reload() {
    this.items = new Map(); const idx = readJson(path.join(this.bundledDir || '', 'index.json'), { skills: [] });
    for (const s of idx.skills) this.items.set(s.id, { ...s, dir: path.join(this.bundledDir, s.dir), bundled: true });
    try {
      for (const d of fs.readdirSync(this.userDir)) { const dir = path.join(this.userDir, d), f = path.join(dir, 'SKILL.md'); if (!fs.existsSync(f)) continue; const { meta } = frontmatter(fs.readFileSync(f, 'utf8')); const src = readJson(path.join(dir, '.source.json'), {}); this.items.set(d, { id: d, name: meta.name || d, description: (meta.description || '').slice(0, 600), category: src.repo ? 'installiert' : 'eigene', source: src.repo || 'eigener Skill', license: src.license || '', dir, bundled: false }); }
    } catch {}
    this.index = null;
  }
  list() { return [...this.items.values()].map(({ dir, ...s }) => s); }
  get(id) { return this.items.get(id) || [...this.items.values()].find((s) => s.name.toLowerCase() === String(id).toLowerCase()) || null; }
  build() { if (this.index) return; const df = new Map(); this.index = [...this.items.values()].map((s) => { const n = new Set(tok(s.name + ' ' + s.id + ' ' + (s.category || ''))), d = new Set(tok(s.description)); for (const t of new Set([...n, ...d])) df.set(t, (df.get(t) || 0) + 1); return { s, n, d }; }); this.df = df; }
  search(q, limit = 8) {
    this.build(); const raw = tok(q), terms = new Map(); for (const t of raw) { terms.set(t, 1); const e = DE_EN[t] || DE_EN[t.replace(/(en|er|es|e|n|s)$/, '')]; if (e) for (const x of e.split(' ')) terms.set(x, 0.9); else if (t.length > 6) for (const k of Object.keys(DE_EN)) if (k.length > 3 && t.includes(k)) for (const x of DE_EN[k].split(' ')) if (!terms.has(x)) terms.set(x, 0.6); }
    const N = this.index.length || 1; const res = [];
    for (const { s, n, d } of this.index) { let sc = 0; for (const [t, w] of terms) { const idf = Math.log(1 + N / (1 + (this.df.get(t) || 0))); if (n.has(t)) sc += 3 * idf * w; else if (d.has(t)) sc += idf * w; else if (t.length > 4 && [...n].some((x) => x.startsWith(t) || t.startsWith(x) && x.length > 4)) sc += 1.2 * idf * w; } if (sc > 0) res.push([s, sc]); }
    return res.sort((a, b) => b[1] - a[1]).slice(0, limit).map(([s, score]) => ({ ...s, score }));
  }
  /** Only for requests that are about making something with an engine, 3D or a game. */
  suggest(text, profile) {
    const own = ((profile && profile.skills) || []).map((i) => this.get(i)).filter(Boolean).slice(0, 5);
    if (!/(spiel|game|3-?d|unity|unreal|godot|roblox|minecraft|blender|three\.?js|shader|level|engine|modellier|datapack|plugin|render)/i.test(text || '')) return own;
    const missing = (this.missing ? this.missing() : []).filter((x) => !String(text).toLowerCase().includes(x)), needs = (s) => missing.some((x) => `${s.id} ${s.name} ${s.description}`.toLowerCase().includes(x)); // no advice for programs that are not installed
    return [...own, ...this.search(text, 12).filter((s) => !needs(s)).slice(0, 4).filter((s) => s.score > 4 && !own.some((o) => o.id === s.id))].slice(0, 6);
  }
  files(s) { const out = []; const rec = (d, r) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith('.')) continue; const f = path.join(d, e.name), q = r ? r + '/' + e.name : e.name; if (e.isDirectory()) rec(f, q); else out.push(q); } }; rec(s.dir, ''); return out.filter((f) => f !== 'SKILL.md'); }
  read(id, file) {
    const s = this.get(id); if (!s) return null; const abs = path.resolve(s.dir, file || 'SKILL.md'); const rel = path.relative(path.resolve(s.dir), abs); if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Ungültiger Dateiname'); if (!fs.existsSync(abs)) throw new Error('Diese Datei gibt es in dem Skill nicht. Vorhanden: ' + this.files(s).slice(0, 60).join(', '));
    const t = fs.readFileSync(abs, 'utf8'); return { skill: s, text: file ? t : frontmatter(t).body, files: file ? [] : this.files(s) };
  }
  remove(id) { const s = this.get(id); if (!s || s.bundled) throw new Error('Mitgelieferte Skills können nicht gelöscht werden.'); fs.rmSync(s.dir, { recursive: true, force: true }); this.reload(); }
}
module.exports = { Skills, frontmatter };
