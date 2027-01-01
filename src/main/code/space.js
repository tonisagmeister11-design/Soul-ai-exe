'use strict';
// The code workspace: one open folder with its own conversation, file tree, editor access, list of changes, checkpoints and terminal.
// The brain and its tools are the same as in the chat. What differs: instructions, tool selection and how changes are approved.
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { isInside, realPath, PermissionError, SECRET_FILE, isSecretCommand } = require('../permissions');
const files = require('../tools/files');
const { walk, runGit } = require('../tools/code');
const { unifiedDiff } = require('../diff');
const { Terminal } = require('./terminal');
const commands = require('./commands');
const { minecraftFor } = require('../java/teach');
const { codePrompt, codeContext, instructions, facts, NOTES } = require('./prompt');

const MODES = ['ask', 'edit', 'plan'];
const DIM = new Set(['node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build', '.next', '.gradle', 'target', '.idea', '.vscode', 'out', 'bin', 'obj', '.cache', 'run', '.soul']);
const IMAGE = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.bmp': 'image/bmp' };
/** Commands that only look. In the mode "ask first" they run without a question, anything chained or redirected does not count. */
const HARMLESS = /^\s*(git (status|diff|log|show)( (?!--(output|ext-diff|textconv|no-index)\b)[\w./=~^:-]+)*|git branch( (-a|-r|-v|-vv|--list|--all|--show-current))*|(ls|dir|pwd|Get-ChildItem|Get-Location)( [\w./\\*-]+)*|(node|npm|python3?|py|java|javac|gradle|\.\/gradlew|\.\\gradlew(\.bat)?|cargo|go|dotnet|git) (--version|-v|-version|version))\s*$/i;

class CodeSpace {
  constructor(svc) {
    this.s = svc; this.folder = null; this.chat = null; this.grants = new Map(); this.edited = new Set(); this.seen = { at: 0, list: [] };
    this.term = new Terminal({ emit: (e) => svc.emit('code-term', e), log: (e) => svc.perms.log(e), allowed: () => svc.perms.assertRunning() });
  }
  cfg() { const c = this.s.store.get().code || {}; return { recent: c.recent || [], mode: MODES.includes(c.mode) ? c.mode : 'edit' }; }
  need() { if (!this.folder) throw new Error('Es ist kein Ordner offen.'); return this.folder; }

  // ---- folder and conversation
  /** A project folder, not a whole drive or the whole user folder. */
  static tooBroad(dir) { const d = path.resolve(dir), low = d.toLowerCase(), home = os.homedir().toLowerCase(); return d === path.parse(d).root || low === home || low === path.dirname(home) || isInside(home, d); }
  async open(folder) {
    const s = this.s, dir = path.resolve(String(folder)); let st = null; try { st = await fsp.stat(dir); } catch {}
    if (!st || !st.isDirectory()) { this.forget(dir); throw new Error(`Den Ordner ${dir} gibt es nicht mehr.`); }
    if (CodeSpace.tooBroad(dir)) throw new Error('Das ist zu viel auf einmal. Öffne den Ordner eines einzelnen Projekts.');
    if (!s.perms.allowedDirs().some((d) => isInside(dir, d) && isInside(realPath(dir), realPath(d)))) {
      const ok = await s.perms.confirm({ category: 'files', title: 'Diesem Ordner vertrauen?', detail: `${dir}\n\nSoul darf darin Dateien lesen und ändern und Befehle ausführen, auch solche, die das Projekt selbst mitbringt. Öffne nur Ordner, deren Inhalt du kennst.` });
      if (!ok) throw Object.assign(new Error('Der Ordner wurde nicht geöffnet.'), { code: 'NOT_TRUSTED' });
      s.store.update({ allowedDirs: [...(s.store.get().allowedDirs || []), dir] });
    }
    if (this.term.child) this.term.stop(); this.folder = dir; this.term.cwd = dir; this.edited.clear(); this.seen.at = 0;
    const p = s.projects.byPath(dir) || s.projects.upsert({ name: path.basename(dir), dir, type: 'code' }); s.projects.setActive(p.id);
    s.store.update({ code: { ...this.cfg(), recent: [dir, ...this.cfg().recent.filter((x) => x !== dir)].slice(0, 12) } });
    const last = s.conversations.list().find((c) => c.kind === 'code' && c.folder === dir); this.use((last && s.conversations.load(last.id)) || this.fresh());
    return this.state();
  }
  async create(name) { const dir = path.join(this.s.store.get().workspaceDir, files.safeName(name)); if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`Den Ordner „${files.safeName(name)}“ gibt es schon.`); fs.mkdirSync(dir, { recursive: true }); return this.open(dir); }
  forget(dir) { this.s.store.update({ code: { ...this.cfg(), recent: this.cfg().recent.filter((x) => x !== dir) } }); return this.recents(); }
  recents() { return this.cfg().recent.map((p) => ({ path: p, name: path.basename(p), there: fs.existsSync(p) })); }
  fresh() { return Object.assign(this.s.conversations.create('Soul Code'), { kind: 'code', folder: this.folder, mode: this.cfg().mode, format: 2 }); }
  use(conv) { conv.mode = MODES.includes(conv.mode) ? conv.mode : this.cfg().mode; this.s.conv = conv; this.s.readAhead(); return conv; }
  /** Entering remembers the chat, leaving brings it back. */
  async enter() { const s = this.s; if (!s.conv || s.conv.kind !== 'code') this.chat = s.conv && s.conv.id; const last = this.folder || this.recents().filter((r) => r.there).map((r) => r.path).find((p) => s.perms.allowedDirs().some((d) => isInside(p, d))); if (!last) return this.state(); return this.open(last); }
  leave() { const s = this.s, l = s.conversations.list().filter((c) => c.kind !== 'code'), id = (this.chat && l.find((c) => c.id === this.chat) || l[0] || {}).id; s.conv = (id && s.conversations.load(id)) || s.conversations.create('Soul'); s.readAhead(); return s.conv; }
  clear() { this.need(); this.use(this.fresh()); return this.s.conv; }
  resume(id) { const c = this.s.conversations.load(id); if (!c || c.kind !== 'code' || c.folder !== this.need()) throw new Error('Diese Sitzung gehört nicht zu diesem Ordner.'); return this.use(c); }
  sessions() { return this.s.conversations.list().filter((c) => c.kind === 'code' && c.folder === this.folder && c.turns).slice(0, 40); }
  setMode(mode, conv = this.s.conv) { if (!MODES.includes(mode)) throw new Error('Diesen Modus gibt es nicht.'); if (conv && conv.kind === 'code') conv.mode = mode; if (mode !== 'plan') this.s.store.update({ code: { ...this.cfg(), mode } }); this.s.emit('code-mode', mode); return mode; }
  async state() {
    const c = this.s.conv, code = c && c.kind === 'code' && this.folder; return { folder: this.folder, name: this.folder && path.basename(this.folder), recents: this.recents(), mode: code ? c.mode : this.cfg().mode, git: this.folder ? await this.git() : null, commands: commands.list(this.folder), notes: this.folder ? NOTES.find((n) => fs.existsSync(path.join(this.folder, n))) || null : null, cwd: this.term.cwd, workspace: this.s.store.get().workspaceDir, sep: path.sep };
  }

  // ---- what the agent loop needs to know about a code conversation
  projectsFor(conv) { const own = Object.create(this.s.projects); own.active = () => this.s.projects.byPath(conv.folder) || { name: path.basename(conv.folder), path: conv.folder }; own.setActive = () => own.active(); return own; }
  /** Java tools are there from the start where they will be needed: in Java projects and in empty folders. */
  packs(conv) { if (!conv.base) { const f = facts(conv.folder); conv.base = ['code', ...(!f.top || /java|mod|plugin/i.test(f.kind) ? ['java'] : []), 'plan']; } return conv.base; }
  /** Every tool except the ones that would leave the open folder behind. */
  allowed(registry) { return this._allow || (this._allow = new Set([...registry.tools.keys()].filter((n) => !['project_open', 'list_projects'].includes(n)))); }
  system(conv, profile) { return codePrompt(this.s.store.get(), profile, conv.folder); }
  async context(conv, text, { open, skills, agents, ctx }) {
    const notes = [...(conv.notes || [])]; conv.notes = []; if (this.edited.size) { notes.push(`Seit deiner letzten Antwort hat der Nutzer selbst geändert: ${[...this.edited].slice(0, 20).join(', ')}. Lies diese Dateien neu, bevor du sie bearbeitest.`); this.edited.clear(); }
    return codeContext({ folder: conv.folder, mode: conv.mode, git: await this.git(conv.folder), notes, open, memories: this.s.memory.relevantFor(text, 3), skills, agents, minecraft: minecraftFor(text, { folder: conv.folder, messages: conv.messages, ctx }) });
  }
  /** The chosen mode can only make things stricter than Soul's general access, never looser. */
  permsFor(conv) {
    const space = this, base = this.s.perms, p = Object.create(base), ask = () => conv.mode === 'ask'; if (!this.grants.has(conv.id)) this.grants.set(conv.id, new Set()); p.sessionGrants = this.grants.get(conv.id);
    p.mode = (cat) => { const m = base.mode(cat); return ask() && m === 'auto' && cat === 'terminal' ? 'ask' : m; }; p.access = () => (ask() ? 'custom' : base.access());
    p.requireCommand = (cmd, o) => (ask() && HARMLESS.test(cmd) && !isSecretCommand(cmd) && base.mode('terminal') !== 'off' ? (base.assertRunning(), Promise.resolve(false)) : base.requireCommand.call(p, cmd, o));
    p.approveEdit = async ({ abs, before, after }) => {
      if (!ask()) return; const rel = path.relative(conv.folder, abs), fresh = before === null, d = unifiedDiff(before || '', after);
      const req = { category: 'files', kind: 'edit', title: `${rel} ${fresh ? 'anlegen' : 'ändern'}`, detail: rel, path: abs, diff: { added: fresh ? after.split('\n').length : d.added, removed: fresh ? 0 : d.removed, hunks: d.hunks.slice(0, 60), tooLarge: !!d.tooLarge }, allowRemember: true };
      const ok = await p.confirm(req); if (!ok) throw new PermissionError(`Der Nutzer hat diese Änderung an ${rel} abgelehnt.${req.said ? ` Er sagt dazu: „${req.said}“` : ' Frage ihn, was er stattdessen möchte, oder gehe anders vor.'}`);
      if (ok === 'remember') space.setMode('edit', conv);
    };
    p.approvePlan = async ({ title, detail }) => { if (!ask()) return; const req = { category: 'files', title, detail, allowRemember: true }, ok = await p.confirm(req); if (!ok) throw new PermissionError(`Der Nutzer hat das abgelehnt: ${title}.${req.said ? ` Er sagt dazu: „${req.said}“` : ''}`); if (ok === 'remember') space.setMode('edit', conv); };
    return p;
  }
  /** Remembers how each file looked before Soul touched it for the first time in this session. */
  track(conv, c) { conv.baseline = conv.baseline || {}; if (!conv.baseline[c.path]) conv.baseline[c.path] = { existed: c.existed, backup: c.backup }; this.seen.at = 0; }

  /** Turns what was typed into a task: slash commands are spelled out, files named with @ are attached. */
  async prepare(text, attachments = []) {
    const folder = this.need(), c = commands.expand(text, folder); if (c && c.unknown) throw new Error(`Den Befehl /${c.unknown} gibt es nicht. Mit /help siehst du alle.`); if (c && c.needs) throw new Error(`/${c.name} braucht noch eine Angabe: ${c.needs}.`); if (c && c.ui) throw new Error(`/${c.ui} führt das Fenster aus.`);
    const task = c ? c.prompt : text, atts = [...attachments], names = new Set(); let room = 40000;
    for (const m of String(text).matchAll(/(?:^|\s)@([^\s@]+)/g)) {
      const rel = m[1].replace(/[),.;:!?]+$/, ''); if (names.has(rel)) continue; names.add(rel); let abs, st; try { abs = this.at(rel); st = await fsp.stat(abs); } catch { continue; } if (SECRET_FILE.test(abs)) continue;
      if (st.isDirectory()) { const t = await files.listTree(abs, 2, 120); atts.push({ kind: 'text', name: rel, text: t.text || '(leer)' }); continue; }
      const mime = IMAGE[path.extname(abs).toLowerCase()]; if (mime && mime !== 'image/svg+xml' && st.size < 8e6) { atts.push({ kind: 'image', name: rel, mediaType: mime, data: (await fsp.readFile(abs)).toString('base64') }); continue; }
      let t; try { t = await files.readText(abs); } catch { continue; } const cut = t.length > room ? t.slice(0, Math.max(0, room)) + '\n… (Rest mit read_file lesen)' : t; room -= cut.length; atts.push({ kind: 'text', name: rel, text: cut });
    }
    return { task, atts, plan: !!(c && c.plan) };
  }

  // ---- files for the tree and the editor
  /** Absolute path of something inside the open folder; links that lead out of it do not count. */
  at(rel) { const root = this.need(), abs = path.resolve(root, String(rel || '.')); if (!isInside(abs, root) || !isInside(realPath(abs), realPath(root))) throw new Error('Das liegt außerhalb des geöffneten Ordners.'); return abs; }
  rel(abs) { return path.relative(this.need(), abs).split(path.sep).join('/'); }
  async tree(rel = '') {
    const abs = this.at(rel), es = await fsp.readdir(abs, { withFileTypes: true }); const out = [];
    for (const e of es) { if (e.name === '.git' || e.name === '.DS_Store' || e.name === 'Thumbs.db' || (rel === '.soul' && e.name === 'history')) continue; const dir = e.isDirectory() || (e.isSymbolicLink() && await fsp.stat(path.join(abs, e.name)).then((x) => x.isDirectory(), () => false)); out.push({ name: e.name, rel: (rel ? rel + '/' : '') + e.name, dir, dim: dir && DIM.has(e.name) }); }
    return out.sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, 'de', { numeric: true })).slice(0, 2000);
  }
  async read(rel) {
    const abs = this.at(rel), st = await fsp.stat(abs), base = { rel: this.rel(abs), path: abs, size: st.size, mtime: st.mtimeMs }; if (!st.isFile()) throw new Error('Das ist keine Datei.'); if (SECRET_FILE.test(abs)) return { ...base, secret: true };
    const mime = IMAGE[path.extname(abs).toLowerCase()]; if (mime && mime !== 'image/svg+xml') return st.size < 20e6 ? { ...base, image: `data:${mime};base64,${(await fsp.readFile(abs)).toString('base64')}` } : { ...base, large: true };
    if (st.size > 3e6) return { ...base, large: true }; const buf = await fsp.readFile(abs); if (buf.subarray(0, 8000).includes(0)) return { ...base, binary: true }; return { ...base, text: buf.toString('utf8') };
  }
  ctx() { const s = this.s; return { store: s.store, projects: this.projectsFor({ folder: this.need() }) }; }
  async save(rel, text, mtime) {
    const abs = this.at(rel); if (SECRET_FILE.test(abs)) throw new Error('Diese Datei enthält Zugangsdaten, Soul fasst sie nicht an.'); let st = null; try { st = await fsp.stat(abs); } catch {}
    if (st && mtime && Math.abs(st.mtimeMs - mtime) > 2) return { conflict: true }; if (st) await files.snapshot(this.ctx(), abs); await fsp.mkdir(path.dirname(abs), { recursive: true }); await fsp.writeFile(abs, String(text), 'utf8'); this.touched(abs); return { mtime: (await fsp.stat(abs)).mtimeMs };
  }
  touched(abs) { this.edited.add(this.rel(abs)); this.seen.at = 0; this.s.perms.log({ type: 'editor', path: abs }); }
  async make(rel, dir) { const abs = this.at(rel); if (abs === this.folder) throw new Error('Der Name fehlt.'); if (fs.existsSync(abs)) throw new Error('Das gibt es schon.'); if (dir) await fsp.mkdir(abs, { recursive: true }); else { await fsp.mkdir(path.dirname(abs), { recursive: true }); await fsp.writeFile(abs, '', { flag: 'wx' }); } this.touched(abs); return this.rel(abs); }
  async rename(from, to) { const a = this.at(from), b = this.at(to); if (a === this.folder) throw new Error('Der geöffnete Ordner lässt sich hier nicht umbenennen.'); if (fs.existsSync(b) && a.toLowerCase() !== b.toLowerCase()) throw new Error('Diesen Namen gibt es schon.'); await fsp.rename(a, b); this.touched(b); return this.rel(b); }
  async trash(rel) { const abs = this.at(rel); if (abs === this.folder) throw new Error('Der geöffnete Ordner bleibt.'); await this.s.shell.trashItem(abs); this.touched(abs); return true; }
  async all() { if (Date.now() - this.seen.at > 4000) this.seen = { at: Date.now(), list: (await walk(this.need(), { maxFiles: 20000 })).map((f) => this.rel(f)) }; return this.seen.list; }
  /** Files by name, letters may be left out: "usrctl" finds src/user/UserController.java. */
  async find(query, max = 40) {
    const q = String(query || '').toLowerCase().replace(/\\/g, '/').replace(/\s+/g, ''), l = await this.all(); if (!q) return l.slice().sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)).slice(0, max); const hit = [];
    for (const f of l) { const low = f.toLowerCase(), name = low.slice(low.lastIndexOf('/') + 1); let p; if (name === q) p = 0; else if (name.startsWith(q)) p = 1; else if (name.includes(q)) p = 2; else if (low.includes(q)) p = 3; else { let i = 0; for (const ch of low) if (ch === q[i]) i++; if (i < q.length) continue; p = 5; } hit.push([p + f.length / 1000, f]); }
    return hit.sort((a, b) => a[0] - b[0]).slice(0, max).map((x) => x[1]);
  }
  /** Plain text search through the project. */
  async search(text, max = 120) {
    const q = String(text || '').toLowerCase(); if (q.length < 2) return []; const out = [];
    for (const f of await this.all()) { if (out.length >= max) break; const abs = path.join(this.folder, f); if (SECRET_FILE.test(abs)) continue; let b; try { const st = await fsp.stat(abs); if (st.size > 1e6) continue; b = await fsp.readFile(abs); } catch { continue; } if (b.subarray(0, 4000).includes(0)) continue; const t = b.toString('utf8'); if (!t.toLowerCase().includes(q)) continue; const ls = t.split('\n'); let n = 0; for (let i = 0; i < ls.length && n < 8 && out.length < max; i++) if (ls[i].toLowerCase().includes(q)) { n++; out.push({ rel: f, line: i + 1, text: ls[i].trim().slice(0, 160) }); } }
    return out;
  }

  // ---- changes, checkpoints
  /** Git settings that could start a program of the repository are switched off here. */
  run(args, cwd = this.need()) { return runGit(['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', ...args], cwd); }
  async git(folder = this.folder) {
    if (!folder || !fs.existsSync(folder)) return null; const r = await this.run(['status', '--porcelain=v1', '--branch', '--untracked-files=normal'], folder); if (r.code) return { repo: false }; const l = r.out.split('\n').filter(Boolean), b = /^## (?:No commits yet on |Initial commit on )?(.+?)(?:\.\.\.|$| \[)/.exec(l[0] || ''); return { repo: true, branch: b ? b[1] : '', changed: l.length - 1 };
  }
  async text(abs) { try { const st = await fsp.stat(abs); if (!st.isFile()) return null; if (st.size > 2e6) return undefined; const b = await fsp.readFile(abs); return b.subarray(0, 8000).includes(0) ? undefined : b.toString('utf8'); } catch { return null; } } // null = not there, undefined = no text
  pack(rel, before, after) { if (before === after) return null; const base = { rel, status: before === null ? 'neu' : after === null ? 'gelöscht' : 'geändert' }; if (before === undefined || after === undefined) return { ...base, added: 0, removed: 0, hunks: [], binary: true }; const d = unifiedDiff(before || '', after || ''); if (before === null) d.removed = 0; if (after === null) d.added = 0; return { ...base, added: d.added, removed: d.removed, hunks: d.hunks, tooLarge: !!d.tooLarge }; }
  /** source: "session" = since the conversation began, "git" = since the last commit. */
  async changes(source = 'session') {
    const out = []; this.need();
    if (source === 'git') {
      const top = await this.run(['rev-parse', '--show-prefix']); if (top.code) return { source, files: [], repo: false }; const r = await this.run(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.']), head = (await this.run(['rev-parse', '--verify', '-q', 'HEAD'])).code === 0, prefix = top.out.trim(), parts = r.out.split('\0');
      for (let i = 0; i < parts.length && out.length < 200; i++) { const e = parts[i]; if (e.length < 4) continue; const st = e.slice(0, 2); let p = e.slice(3), old = p; if (/[RC]/.test(st)) old = parts[++i]; if (prefix && p.startsWith(prefix)) p = p.slice(prefix.length); const isNew = st === '??' || !head || st[0] === 'A'; let before = null; if (!isNew) { const g = await this.run(['show', `HEAD:${old}`]); before = g.code ? null : g.out.includes('\0') ? undefined : g.out; } const c = this.pack(p, before, await this.text(path.join(this.folder, p))); if (c) out.push(c); }
      return { source, files: out, repo: true };
    }
    for (const [abs, b] of Object.entries((this.s.conv && this.s.conv.baseline) || {})) { if (b.existed === 'dir' || !isInside(abs, this.folder)) continue; const c = this.pack(this.rel(abs), b.existed ? await this.text(b.backup || '') : null, await this.text(abs)); if (c) out.push(c); }
    return { source, files: out.sort((a, b) => a.rel.localeCompare(b.rel)), repo: true };
  }
  async put(c) { if (c.existed === true && c.backup && fs.existsSync(c.backup)) { await fsp.mkdir(path.dirname(c.path), { recursive: true }); await fsp.copyFile(c.backup, c.path); return 'restored'; } if (c.existed === false) { let st = null; try { st = await fsp.stat(c.path); } catch {} if (st && st.isFile()) await fsp.rm(c.path, { force: true }); return 'removed'; } return 'skipped'; }
  /** One file back to how it was when the conversation began. */
  async revert(rel) { const conv = this.s.conv, abs = this.at(rel), b = (conv.baseline || {})[abs]; if (!b) throw new Error('Zu dieser Datei ist kein früherer Stand gespeichert.'); await files.snapshot(this.ctx(), abs); const r = await this.put({ ...b, path: abs }); if (r === 'skipped') throw new Error('Der frühere Stand ist nicht mehr da.'); delete conv.baseline[abs]; this.touched(abs); this.s.conversations.save(conv); return r; }
  points() { const c = this.s.conv; return (c.ui || []).filter((u) => u.role === 'user' && u.turnId).map((u) => ({ turnId: u.turnId, text: u.text.slice(0, 160), ts: u.ts, files: [...new Set(Object.entries(c.changeSets || {}).filter(([t]) => t >= u.turnId).flatMap(([, s]) => s.map((x) => x.path)))].length, chat: c.messages.some((m) => m.turn === u.turnId) })).reverse(); }
  /** Back to the moment before a message was sent. Only changes made with Soul's file tools can be taken back, not what commands did. */
  async rewind(turnId, { files: undo = true, chat = true } = {}) {
    const conv = this.s.conv, res = { restored: 0, removed: 0, skipped: 0, text: '' }, at = (conv.ui || []).findIndex((u) => u.role === 'user' && u.turnId === turnId); if (at < 0) throw new Error('Diesen Punkt gibt es nicht mehr.');
    const from = conv.messages.findIndex((m) => m.turn === turnId); if (chat && from < 0) throw new Error('So weit reicht das Gespräch nicht mehr zurück, es wurde zusammengefasst. Die Dateien lassen sich trotzdem zurücksetzen.');
    if (undo) { const first = new Map(); for (const t of Object.keys(conv.changeSets || {}).filter((k) => k >= turnId).sort()) { for (const c of conv.changeSets[t]) if (!first.has(c.path)) first.set(c.path, c); delete conv.changeSets[t]; } for (const c of first.values()) { try { if (fs.existsSync(c.path) && c.existed !== 'dir') await files.snapshot(this.ctx(), c.path); res[await this.put(c)]++; } catch { res.skipped++; } } for (const u of conv.ui) if (u.role === 'changes' && u.turnId >= turnId) u.reverted = true; this.seen.at = 0; }
    if (chat) { res.text = conv.ui[at].text; conv.messages = conv.messages.slice(0, from); conv.ui = conv.ui.slice(0, at); conv.lastContextTokens = 0; conv.todos = []; } else if (undo) (conv.notes = conv.notes || []).push('Der Nutzer hat deine letzten Änderungen an den Dateien zurückgenommen. Lies sie neu.');
    this.s.perms.log({ type: 'rewind', turnId, ...res, text: undefined }); this.s.conversations.save(conv); return res;
  }

  // ---- terminal
  async shell(command, share = false) { const r = await this.term.run(String(command)); if (share) { const c = this.s.conv; (c.notes = c.notes || []).push(`Der Nutzer hat im Terminal ausgeführt: ${r.command}\nExit-Code ${r.code}, Ausgabe:\n${files.trimOutput(r.output, 6000) || '(keine)'}`); } return { code: r.code }; }
  remember(line) { const f = path.join(this.need(), NOTES.find((n) => fs.existsSync(path.join(this.folder, n))) || NOTES[0]), old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '# Hinweise für Soul\n'; fs.writeFileSync(f, old.replace(/\s*$/, '\n') + `- ${String(line).trim()}\n`); (this.s.conv.notes = this.s.conv.notes || []).push(`Neue Regel des Nutzers für dieses Projekt: ${String(line).trim()}`); this.touched(f); return path.basename(f); }
  halt() { this.term.stop(); }
  instructions() { return instructions(this.need()); }
}
module.exports = { CodeSpace, HARMLESS, MODES };
