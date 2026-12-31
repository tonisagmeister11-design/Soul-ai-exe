'use strict';
// Local knowledge store: full-text index (SQLite FTS5, BM25) over folders and documents the user gives Soul.
// The index lives on disk, so it can hold many millions of words while only matching passages enter the context.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { extractText, DOC } = require('./documents');
const { SECRET_FILE } = require('./permissions');

const TEXT = new Set('.txt .md .markdown .rst .csv .tsv .json .jsonl .yaml .yml .toml .ini .cfg .xml .html .htm .css .scss .js .mjs .cjs .ts .tsx .jsx .py .java .kt .kts .cs .cpp .cc .cxx .c .h .hpp .rs .go .rb .php .lua .luau .swift .dart .zig .nim .pas .hs .sql .sh .ps1 .bat .cmd .gd .gdshader .shader .hlsl .glsl .vert .frag .tex .srt .vtt .log .vue .svelte .gradle .properties .mcfunction .mcmeta'.split(' '));
const SKIP = new Set(['node_modules', '.git', '.soul', '__pycache__', '.venv', 'venv', 'dist', 'build', '.gradle', 'target', '.cache', 'obj', 'bin', '$RECYCLE.BIN', 'AppData']);
const MAX_FILE = 60 * 1024 * 1024, CHUNK = 1400;
const STOP = new Set('der die das und oder ein eine einen einem einer ist sind war mit für von zu im in am an auf den dem des es er sie wir ich du mir mich dir dich mein meine dein deine bitte soul mal wie was wer wo wann warum kann kannst soll sollst will möchte nicht noch auch nur aber wenn dann doch schon the and for with that this from are was what how can you your mach mache machen erstelle erstell zeig zeige sag öffne'.split(' '));

function words(q) { return [...new Set(String(q || '').toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter((w) => w.length > 2 && !STOP.has(w)))].slice(0, 14); }
function chunks(text) {
  const out = []; const paras = text.replace(/\r/g, '').split(/\n(?=\s*\n|#{1,6} |\S)/); let cur = '';
  for (let p of paras) {
    while (p.length > CHUNK * 1.5) { const cut = Math.max(p.lastIndexOf(' ', CHUNK), CHUNK * 0.6) | 0; if (cur) { out.push(cur); cur = ''; } out.push(p.slice(0, cut)); p = p.slice(cut); }
    if (cur.length + p.length > CHUNK) { out.push(cur); cur = cur.slice(-160).replace(/^\S*\s/, ''); }
    cur += (cur ? '\n' : '') + p;
  }
  if (cur.trim()) out.push(cur); return out.map((c) => c.trim()).filter((c) => c.length > 15);
}

class Knowledge {
  constructor(dir) { this.file = path.join(dir, 'knowledge.db'); this.db = null; }
  open() {
    if (this.db) return this.db;
    const { DatabaseSync } = require('node:sqlite'); fs.mkdirSync(path.dirname(this.file), { recursive: true }); this.db = new DatabaseSync(this.file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
      CREATE TABLE IF NOT EXISTS sources(path TEXT PRIMARY KEY, added INTEGER);
      CREATE TABLE IF NOT EXISTS docs(id INTEGER PRIMARY KEY, path TEXT UNIQUE, source TEXT, mtime REAL, size INTEGER, chars INTEGER);
      CREATE INDEX IF NOT EXISTS docs_source ON docs(source);
      CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(text, doc UNINDEXED, n UNINDEXED, tokenize="unicode61 remove_diacritics 2");`);
    return this.db;
  }
  exists() { return !!this.db || fs.existsSync(this.file); }
  async addPath(root, { signal, progress = () => {}, onFile } = {}) {
    const db = this.open(); const st = await fsp.stat(root); const files = [];
    const walk = async (d) => { let es; try { es = await fsp.readdir(d, { withFileTypes: true }); } catch { return; } for (const e of es) { if (signal && signal.aborted) return; const f = path.join(d, e.name); if (e.isDirectory()) { if (!SKIP.has(e.name) && !e.name.startsWith('.')) await walk(f); } else if (e.isFile()) files.push(f); } };
    if (st.isDirectory()) await walk(root); else files.push(root);
    db.prepare('INSERT OR REPLACE INTO sources VALUES(?,?)').run(root, Date.now());
    const getDoc = db.prepare('SELECT id, mtime, size FROM docs WHERE path=?'), delChunks = db.prepare('DELETE FROM chunks WHERE doc=?'), delDoc = db.prepare('DELETE FROM docs WHERE id=?');
    const insDoc = db.prepare('INSERT INTO docs(path,source,mtime,size,chars) VALUES(?,?,?,?,?)'), insChunk = db.prepare('INSERT INTO chunks(text,doc,n) VALUES(?,?,?)');
    const res = { files: 0, unchanged: 0, skipped: 0, chars: 0 }; let last = 0;
    for (let i = 0; i < files.length; i++) {
      if (signal && signal.aborted) break; const f = files[i], ext = path.extname(f).toLowerCase();
      if (Date.now() - last > 250) { last = Date.now(); progress({ phase: 'index', message: `${i + 1} von ${files.length}: ${path.basename(f)}`, done: i, total: files.length }); await new Promise((r) => setImmediate(r)); }
      if ((!TEXT.has(ext) && !DOC.has(ext)) || SECRET_FILE.test(f)) { res.skipped++; continue; }
      try {
        const s = await fsp.stat(f); if (s.size > MAX_FILE || !s.size) { res.skipped++; continue; }
        const old = getDoc.get(f); if (old && old.mtime === s.mtimeMs && old.size === s.size) { res.unchanged++; continue; }
        let text = await extractText(f); if (text === null) { const b = await fsp.readFile(f); if (b.subarray(0, 8000).includes(0)) { res.skipped++; continue; } text = b.toString('utf8'); if (/^\.html?$/.test(ext)) text = text.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' '); }
        const cs = chunks(text); db.exec('BEGIN');
        try { if (old) { delChunks.run(old.id); delDoc.run(old.id); } const id = insDoc.run(f, root, s.mtimeMs, s.size, text.length).lastInsertRowid; cs.forEach((c, n) => insChunk.run(c, id, n)); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
        res.files++; res.chars += text.length;
      } catch { res.skipped++; }
      if (onFile) onFile(f);
    }
    return res;
  }
  removeSource(root) { const db = this.open(); db.exec('BEGIN'); try { db.prepare('DELETE FROM chunks WHERE doc IN (SELECT id FROM docs WHERE source=?)').run(root); db.prepare('DELETE FROM docs WHERE source=?').run(root); db.prepare('DELETE FROM sources WHERE path=?').run(root); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } }
  search(query, { limit = 6, sources = null, any = true } = {}) {
    const w = words(query); if (!w.length || !this.exists()) return [];
    const db = this.open(); const term = (x) => `"${x.replace(/"/g, '')}"*`; const run = (op) => db.prepare(`SELECT c.text, c.n, d.path, d.source, bm25(chunks) AS score FROM chunks c JOIN docs d ON d.id=c.doc WHERE chunks MATCH ?${sources ? ` AND d.source IN (${sources.map(() => '?').join(',')})` : ''} ORDER BY score LIMIT ?`).all(w.map(term).join(op), ...(sources || []), limit * 3);
    let rows = run(' AND '); if (rows.length < limit && any && w.length > 1) { const seen = new Set(rows.map((r) => r.path + r.n)); rows = rows.concat(run(' OR ').filter((r) => !seen.has(r.path + r.n))); }
    const perDoc = {}; return rows.filter((r) => (perDoc[r.path] = (perDoc[r.path] || 0) + 1) <= 3).slice(0, limit).map((r) => ({ text: r.text, path: r.path, source: path.basename(r.path), part: r.n, hits: w.filter((x) => r.text.toLowerCase().includes(x)).length }));
  }
  /** Few passages that clearly fit the message; empty when nothing is indexed or nothing really matches. */
  forPrompt(query, profile) {
    try {
      const own = profile && profile.knowledge && profile.knowledge.length ? profile.knowledge : null, w = words(query); if (!w.length) return [];
      return this.search(query, { limit: 4, sources: own }).filter((r) => r.hits >= (own ? 1 : Math.min(2, w.length))).slice(0, 3);
    } catch { return []; }
  }
  stats() {
    if (!this.exists()) return { docs: 0, chars: 0, tokens: 0, sources: [] };
    const db = this.open(), t = db.prepare('SELECT count(*) n, coalesce(sum(chars),0) c FROM docs').get();
    return { docs: t.n, chars: t.c, tokens: Math.round(t.c / 3.6), sources: db.prepare('SELECT s.path, s.added, count(d.id) docs, coalesce(sum(d.chars),0) chars FROM sources s LEFT JOIN docs d ON d.source=s.path GROUP BY s.path ORDER BY s.added DESC').all() };
  }
  close() { if (this.db) { try { this.db.close(); } catch {} this.db = null; } }
}
module.exports = { Knowledge, chunks, words };
