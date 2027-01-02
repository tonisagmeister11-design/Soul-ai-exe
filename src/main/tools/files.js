'use strict';
// Projects, files (with version snapshots), terminal commands, background processes and live previews.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { z } = require('zod/v4');
const vm = require('vm');
const { isInside } = require('../permissions');
const { unifiedDiff, diffText } = require('../diff');
const NO_TEXT = /\.(png|jpe?g|gif|webp|bmp|ico|ogg|mp3|wav|mp4|zip|jar|exe|dll|class|glb|pdf|docx|xlsx|pptx)$/i;

const MAX_READ = 200 * 1024;
const IGNORE_DIRS = new Set(['node_modules', '.git', '.soul', '__pycache__', '.venv', 'venv', 'dist', 'build', '.next', '.gradle', 'target', '.idea', '.vscode']);

function safeName(s) { return String(s || 'Projekt').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Projekt'; }

/** Folder a command runs in. A missing one is named clearly, otherwise the system only reports that the shell was not found. */
async function workDir(ctx, cwd) {
  if (!cwd) return projectDir(ctx);
  const abs = await ctx.perms.checkPath(cwd, 'read', projectDir(ctx));
  let st = null; try { st = await fsp.stat(abs); } catch {}
  if (!st || !st.isDirectory()) throw new Error(`Den Ordner ${abs} gibt es nicht. Ohne cwd läuft der Befehl im Projektordner ${projectDir(ctx)}.`);
  return abs;
}
function projectDir(ctx) {
  const p = ctx.projects.active();
  if (p && fs.existsSync(p.path)) return p.path;
  const d = path.join(ctx.store.get().workspaceDir, 'Allgemein');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

async function snapshot(ctx, abs) {
  try {
    const st = await fsp.stat(abs);
    if (!st.isFile() || st.size > 5 * 1024 * 1024) return null;
    const root = projectDir(ctx);
    const rel = isInside(abs, root) ? path.relative(root, abs) : abs.replace(/[:\\/]+/g, '_');
    const dir = path.join(root, '.soul', 'history', rel);
    await fsp.mkdir(dir, { recursive: true }); const off = path.join(root, '.soul', 'history', '.gitignore'); if (!fs.existsSync(off)) await fsp.writeFile(off, '*\n'); // backups never end up in the user's repository
    const dst = path.join(dir, new Date().toISOString().replace(/[:.]/g, '-') + '.bak');
    await fsp.copyFile(abs, dst);
    return dst;
  } catch { return null; }
}

/** Record a file's state before Soul changes it (backup for "undo this task"). */
async function trackBefore(ctx, abs) {
  let existed = false, backup = null;
  try { const st = await fsp.stat(abs); existed = true; if (st.isFile()) backup = await snapshot(ctx, abs); else existed = 'dir'; } catch {}
  if (ctx.recordChange) ctx.recordChange({ path: abs, existed, backup });
  return { existed, backup };
}

/** Immediate feedback for the model: does the file at least parse? Returns a short error text or ''. */
function syntaxProblem(file, text) {
  const ext = path.extname(file).toLowerCase();
  const js = (code, name) => { try { new vm.Script(code, { filename: name }); return ''; } catch (e) { if (/import|export|await is only|Cannot use/.test(e.message)) return ''; const line = (/:(\d+)\n/.exec(e.stack || '') || [])[1]; return `${e.message}${line ? ' in Zeile ' + line : ''}`; } };
  if (ext === '.json') { try { JSON.parse(text); return ''; } catch (e) { return e.message; } }
  if (ext === '.js' && !/^\s*(import|export)\s/m.test(text)) return js(text, path.basename(file));
  if (ext === '.html' || ext === '.htm') {
    const re = /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi; let m;
    while ((m = re.exec(text))) { if (/type\s*=\s*["']?(module|application|importmap|text\/(?!javascript))/i.test(m[1]) || /^\s*(import|export)\s/m.test(m[2])) continue; const before = text.slice(0, m.index + m[0].indexOf('>') + 1).split('\n').length - 1; const e = js('\n'.repeat(before) + m[2], path.basename(file)); if (e) return e; }
    if (/<script/i.test(text) && (text.match(/<script/gi) || []).length !== (text.match(/<\/script>/gi) || []).length) return 'ein <script> ist nicht geschlossen, die Datei ist vermutlich unvollständig';
  }
  return '';
}
const importNote = (file, text) => (/\.java$/i.test(file) ? require('./java').importNote(file, text) : /[\\/](resources|assets|data)[\\/]|[\\/](fabric\.mod\.json|(paper-)?plugin\.yml)$/.test(file) ? require('../java/check').resourceNote(file, text) : require('../java/keep').FILES.includes(path.basename(file)) ? require('../java/keep').note(file, text) : ''); // java.js needs this file too, so it is loaded late
const syntaxNote = (file, text) => { const e = syntaxProblem(file, text); return e ? `\nAchtung, Syntaxfehler: ${e}. Bitte gleich beheben.` : ''; };

/** A file that is not there: say so in plain words, and where one of that name lies. */
function notThere(e, abs, root) {
  if (!e || e.code !== 'ENOENT') return e; const name = path.basename(abs).toLowerCase(), hits = []; let seen = 0;
  const go = (d, n) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const x of es) { if (hits.length >= 5 || ++seen > 20000) return; const f = path.join(d, x.name); if (x.isDirectory()) { if (n < 12 && !/^(\.git|\.soul|\.gradle|node_modules|build|dist|out|target)$/.test(x.name)) go(f, n + 1); } else if (x.name.toLowerCase() === name) hits.push(path.relative(root, f).split(path.sep).join('/')); } };
  if (root) go(root, 0); return new Error(`Die Datei ${abs} gibt es nicht.${hits.length ? ` Eine mit diesem Namen liegt hier: ${hits.join(', ')}` : ''}`);
}
/** Only text can be changed as text: written back, a program, picture or 3D file would be destroyed. */
async function readText(abs, root) {
  const buf = await fsp.readFile(abs).catch((e) => { throw notThere(e, abs, root); }); if (!buf.subarray(0, 8000).includes(0)) return buf.toString('utf8');
  throw new Error(/\.(glb|gltf|stl|obj)$/i.test(abs) ? 'Das ist die fertige 3D-Datei, darin steht kein Code. Ändere das Modell mit model3d_code, model_id und edits, die Datei wird dabei neu erzeugt.' : 'Das ist keine Textdatei, als Text bearbeitet wäre sie kaputt. Ändere den Quelltext, aus dem sie entsteht, und erzeuge sie neu. Es wurde nichts geändert.');
}
/** Why a passage was not found: the change is already there, or what the most similar place really looks like. Saves small models from searching for something that is done. */
function whyMissing(src, a, b) {
  const lines = src.split(/\r?\n/), at = b.trim().length >= 20 ? looseFind(src, b) : null;
  if (at) return ` Aber genau dein new_text steht schon in der Datei, ab Zeile ${src.slice(0, at[0]).split('\n').length}. War das die ganze Änderung, ist sie erledigt: mach mit dem nächsten Schritt weiter.`;
  const words = (t) => t.match(/[\p{L}\p{N}_]{2,}/gu) || [], want = new Set(words(a)), len = Math.min(a.split('\n').length + 2, 30); if (want.size < 2 || lines.length > 20000) return '';
  const per = lines.map((l) => words(l).filter((w) => want.has(w))); let best = 0, from = 0;
  for (let i = 0; i < lines.length; i++) { if (!per[i].length) continue; const n = new Set(per.slice(i, i + len).flat()).size; if (n > best) { best = n; from = i; } }
  return best >= Math.max(2, want.size / 2) ? ` Am ähnlichsten ist die Stelle ab Zeile ${from + 1}, dort steht:\n${lines.slice(from, from + len).join('\n').slice(0, 3000)}` : '';
}
/** Replaces one passage. An empty old_text appends; small differences in spacing are forgiven. */
function swap(src, { old_text: a, new_text: b, replace_all: all }, missing) {
  if (!a) return src + (src && !src.endsWith('\n') ? '\n' : '') + b;
  const n = src.split(a).length - 1;
  if (n === 0) { const at = looseFind(src, a); if (!at) { const lined = byLines(src, a, b); if (lined === null) throw new Error(missing + whyMissing(src, a, b)); return lined; } return src.slice(0, at[0]) + b + src.slice(at[1]); }
  if (n > 1 && !all) throw new Error(`old_text kommt ${n}-mal vor. Gib mehr Zeilen drumherum an oder setze replace_all.`);
  return all ? src.split(a).join(b) : src.replace(a, () => b);
}
/** Small models leave out lines when they quote a longer passage. If old and new differ only inside single lines, all quoted lines are there in the same order, and each changed line exists just once, it is clear what is meant. */
function byLines(src, a, b) {
  const norm = (l) => l.trim().replace(/\s+/g, ' '), old = a.replace(/\r/g, '').split('\n'), neu = b.replace(/\r/g, '').split('\n'), lines = src.split('\n'), put = []; if (old.length !== neu.length || old.length < 2) return null; let at = -1;
  for (let k = 0; k < old.length; k++) {
    const want = norm(old[k]); if (!want) { if (norm(neu[k])) return null; continue; }
    do at++; while (at < lines.length && norm(lines[at]) !== want); if (at >= lines.length) return null;
    if (want !== norm(neu[k])) { if (want.length < 8 || lines.filter((l) => norm(l) === want).length !== 1) return null; put.push([at, /^\s*/.exec(lines[at])[0] + neu[k].trim() + (lines[at].endsWith('\r') ? '\r' : '')]); }
  }
  if (!put.length) return null; for (const [i, l] of put) lines[i] = l; return lines.join('\n');
}
/** Find old_text even when only indentation or line endings differ. Returns [start, end] or null. */
function looseFind(src, old) {
  const norm = (l) => l.trim().replace(/\s+/g, ' '); const want = old.replace(/\r/g, '').split('\n').map(norm);
  while (want.length && !want[0]) want.shift(); while (want.length && !want[want.length - 1]) want.pop();
  if (!want.length || want.join('').length < 8) return null;
  const lines = src.split('\n'); const hits = [];
  for (let i = 0; i + want.length <= lines.length; i++) { let ok = true; for (let k = 0; k < want.length && ok; k++) ok = norm(lines[i + k]) === want[k]; if (ok) hits.push(i); }
  if (hits.length !== 1) return null;
  const start = lines.slice(0, hits[0]).join('\n').length + (hits[0] ? 1 : 0); return [start, start + lines.slice(hits[0], hits[0] + want.length).join('\n').length];
}

function trimOutput(s, max = 30000) {
  if (s.length <= max) return s;
  return s.slice(0, max * 0.4) + `\n… [${s.length - max} Zeichen gekürzt] …\n` + s.slice(-max * 0.6);
}

/** A Jupyter notebook as readable cells with their results. Run it with: jupyter nbconvert --to notebook --execute --inplace <file> */
function notebook(raw) {
  let j; try { j = JSON.parse(raw); } catch { return raw; } const t = (x) => (Array.isArray(x) ? x.join('') : String(x || ''));
  return (j.cells || []).map((c, i) => `# Zelle ${i + 1} (${c.cell_type === 'code' ? 'Code' : 'Text'})\n${t(c.source)}${(c.outputs || []).map((o) => `\n# → ${(o.ename ? `${o.ename}: ${o.evalue}` : t(o.text || (o.data && (o.data['text/plain'] || Object.keys(o.data).join(', '))))).slice(0, 1500)}`).join('')}`).join('\n\n');
}
function shellSpawn(command, cwd) {
  const env = { PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', ...process.env };
  if (process.platform === 'win32') {
    if (/\bjavac?\b/i.test(command)) { env.JDK_JAVAC_OPTIONS = '-encoding UTF-8 ' + (env.JDK_JAVAC_OPTIONS || ''); env.JDK_JAVA_OPTIONS = '-Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8 ' + (env.JDK_JAVA_OPTIONS || ''); } // sources are UTF-8, older Java reads them as Windows-1252
    const pre = '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $ProgressPreference="SilentlyContinue"; ';
    return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${pre}${command}\nif (-not $?) { if ($LASTEXITCODE) { exit $LASTEXITCODE } else { exit 1 } }`], { cwd, windowsHide: true, env }); // without this every failure would be code 1
  }
  return spawn('bash', ['-lc', command], { cwd, env, detached: true }); // own process group, so that everything it started can be ended with it
}
function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
  else try { process.kill(-child.pid, 'SIGTERM'); } catch { try { child.kill('SIGTERM'); } catch {} }
}

/**
 * Calls back once when a command has ended. What it opened itself may live on and keep the output open (a window like the editor, a server):
 * 'close' then only comes when that is closed too, so the end of the command counts, plus a moment for its last output.
 * Returns a function that ends the waiting in any case, for a program that cannot be stopped.
 */
function ended(child, cb) {
  let done = false, last = 0; const note = () => { last = Date.now(); }, end = (code, left) => { if (done) return; done = true; for (const s of [child.stdout, child.stderr]) { s.removeAllListeners('data'); s.resume(); if (s.unref) s.unref(); } /* still read, so that the program left behind is not disturbed */ cb(code, left); };
  child.stdout.on('data', note); child.stderr.on('data', note); child.on('close', (code) => end(code, false));
  child.on('exit', (code) => { const gone = Date.now(), look = () => { if (done) return; if (Date.now() - last < 400 && Date.now() - gone < 5000) setTimeout(look, 200); else end(code, true); }; setTimeout(look, 1200); });
  return () => setTimeout(() => end(child.exitCode, true), 3000);
}

// ---------- static preview server ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.obj': 'text/plain', '.stl': 'model/stl' };
const servers = new Map(); // root -> {server, port}
function serveStatic(root) {
  const key = path.resolve(root).toLowerCase();
  if (servers.has(key)) return Promise.resolve(servers.get(key).port);
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        let file = path.join(root, rel);
        if (!isInside(file, root)) { res.writeHead(403); return res.end('forbidden'); }
        let st = await fsp.stat(file).catch(() => null);
        if (st && st.isDirectory()) { file = path.join(file, 'index.html'); st = await fsp.stat(file).catch(() => null); }
        if (!st) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('404 – ' + rel); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        fs.createReadStream(file).pipe(res);
      } catch (e) { res.writeHead(500); res.end(String(e)); }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => { const port = server.address().port; servers.set(key, { server, port }); resolve(port); });
  });
}

// ---------- background processes ----------
const processes = new Map(); // name -> {child, log, cwd, command, started}
/** Starts something that keeps running; its output can be read later with process_control. */
function background(ctx, name, command, start, cwd) {
  if (processes.has(name)) { killTree(processes.get(name).child); processes.delete(name); } const child = start(), entry = { child, log: '', cwd, command, started: Date.now(), exit: null }, add = (d) => { entry.log = (entry.log + d.toString('utf8')).slice(-60000); ctx.emit('process-output', { name, chunk: d.toString('utf8') }); };
  child.stdout.on('data', add); child.stderr.on('data', add); child.on('error', (e) => { add(e.message); entry.exit = -1; }); child.on('close', (c) => { entry.exit = c; }); /* as long as something started by it lives, it counts as running */ processes.set(name, entry); ctx.perms.log({ type: 'process-start', name, command, cwd }); return entry;
}
const listProcesses = () => [...processes.entries()].map(([name, p]) => ({ name, command: p.command, running: p.exit === null, code: p.exit, started: p.started, output: p.log.slice(-8000) }));
function stopProcess(name) { const p = processes.get(name); if (p) { killTree(p.child); processes.delete(name); } return listProcesses(); }
function stopAllProcesses() { for (const [n, p] of processes) { killTree(p.child); processes.delete(n); } }

function tools() {
  return [
    {
      name: 'project_open', kind: 'code',
      description: 'Erstellt oder öffnet ein Projekt im Arbeitsordner (oder einen bestehenden Ordner mit existing_path). Danach gelten relative Pfade für dieses Projekt. Zuerst aufrufen, bevor du ein Programm, Spiel oder eine Website anlegst.',
      schema: z.object({
        name: z.string().describe('Projektname, z. B. "Neon Racer"'),
        type: z.string().optional().describe('kurz, z. B. 3d-modell, website, python, spiel'),
        existing_path: z.string().optional().describe('Absoluter Pfad eines bestehenden Projektordners (optional)'),
        notes: z.string().optional().describe('Kurzbeschreibung / Ziel des Projekts'),
      }),
      async run(inp, ctx) {
        let dir;
        if (inp.existing_path) {
          dir = await ctx.perms.checkPath(inp.existing_path, 'read');
          if (!fs.existsSync(dir)) throw new Error('Ordner existiert nicht: ' + dir);
        } else {
          dir = path.join(ctx.store.get().workspaceDir, safeName(inp.name));
          await ctx.perms.checkPath(dir, 'write');
          await fsp.mkdir(dir, { recursive: true });
        }
        const p = ctx.projects.upsert({ name: inp.name, dir, type: inp.type || 'general', notes: inp.notes });
        ctx.projects.setActive(p.id);
        ctx.emit('project', p);
        const listing = await listTree(dir, 2, 80);
        let instr = ''; try { instr = (await fsp.readFile(path.join(dir, 'SOUL.md'), 'utf8')).slice(0, 8000); } catch {}
        let git = ''; if (fs.existsSync(path.join(dir, '.git'))) git = '\nGit-Repository: ja';
        return { text: `Aktives Projekt: ${p.name}\nPfad: ${dir}\nTyp: ${p.type}${git}\nInhalt:\n${listing.text || '(leer)'}${instr ? '\n\nProjektanweisungen (SOUL.md):\n' + instr : ''}`, display: { type: 'project', project: p, tree: listing.items } };
      },
    },
    {
      name: 'list_files', kind: 'code',
      description: 'Listet Dateien und Ordner. Pfad relativ zum Projekt oder absolut (jeder Ordner des PCs).',
      schema: z.object({ path: z.string().optional(), depth: z.number().int().min(1).max(6).optional() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path || '.', 'read', projectDir(ctx));
        const r = await listTree(abs, inp.depth || (isInside(abs, projectDir(ctx)) ? 3 : 1), 300);
        return { text: `${abs}\n${r.text || '(leer)'}`, display: { type: 'tree', root: abs, items: r.items } };
      },
    },
    {
      name: 'read_file', kind: 'code',
      description: 'Liest eine Textdatei mit Zeilennummern (auch PDF, Word und Jupyter-Notebooks), Bilder siehst du als Bild. Für lange Dateien start_line und end_line nutzen.',
      schema: z.object({ path: z.string(), start_line: z.number().int().min(1).optional(), end_line: z.number().int().min(1).optional() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path, 'read', projectDir(ctx));
        const st = await fsp.stat(abs).catch((e) => { throw notThere(e, abs, projectDir(ctx)); });
        if (st.size > 20 * 1024 * 1024) throw new Error('Datei zu groß (' + st.size + ' Bytes)');
        const imgType = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }[path.extname(abs).toLowerCase()];
        if (imgType) {
          const { withImage } = require('./index'); let buf = await fsp.readFile(abs), mime = imgType;
          try { const { nativeImage } = require('electron'); let img = nativeImage.createFromBuffer(buf); if (!img.isEmpty()) { const { width, height } = img.getSize(); if (Math.max(width, height) > 1280) img = img.resize(width >= height ? { width: 1280 } : { height: 1280 }); buf = img.toJPEG(85); mime = 'image/jpeg'; } } catch {}
          if (buf.length > 5 * 1024 * 1024) throw new Error('Bild zu groß für die Analyse (max. 5 MB)');
          const b64 = buf.toString('base64');
          return { content: withImage(b64, `Bild ${abs}`, mime), text: 'Bild gelesen: ' + abs, display: { type: 'image', title: path.basename(abs), path: abs, dataUrl: `data:${mime};base64,${b64}` } };
        }
        const doc = await require('../documents').extractText(abs);
        let text = doc !== null ? doc : await fsp.readFile(abs, 'utf8'); if (/\.ipynb$/i.test(abs)) text = notebook(text);
        const lines = text.split('\n');
        const s = (inp.start_line || 1) - 1, e = inp.end_line || lines.length;
        text = lines.slice(s, e).map((l, i) => String(s + i + 1).padStart(5) + '  ' + l).join('\n');
        if (text.length > MAX_READ) text = text.slice(0, MAX_READ) + '\n… [gekürzt – nutze start_line/end_line]';
        return { text: `${abs} (${lines.length} Zeilen)\n${text}`, display: { type: 'file-read', path: abs, lines: lines.length } };
      },
    },
    {
      name: 'write_file', kind: 'code', eager: true, mutating: true,
      description: 'Schreibt eine Datei mit vollständigem Inhalt (legt Ordner an, sichert die alte Version). Höchstens etwa 400 Zeilen auf einmal, größere Programme in mehrere Dateien aufteilen.',
      schema: z.object({ path: z.string(), content: z.string() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path, 'write', projectDir(ctx));
        if (NO_TEXT.test(abs)) throw new Error(`${path.extname(abs)} ist kein Text, write_file kann so eine Datei nicht erzeugen.${/\.(png|ico)$/i.test(abs) ? ` Kleine Bilder und Texturen malst du mit pixel_image, zum Beispiel {"path":"${String(inp.path).replace(/\\/g, '/')}","shapes":[{"type":"line","at":[4,11],"to":[13,2],"width":2,"color":"#e0115f"}]}. Den Ordner legt es selbst an.` : ''}`);
        const old = fs.existsSync(abs) ? await fsp.readFile(abs, 'utf8').catch(() => null) : null;
        if (ctx.perms.approveEdit) await ctx.perms.approveEdit({ abs, before: old, after: inp.content });
        const { existed, backup } = await trackBefore(ctx, abs);
        await fsp.mkdir(path.dirname(abs), { recursive: true });
        await fsp.writeFile(abs, inp.content, 'utf8');
        const lines = inp.content.split('\n').length;
        const r = path.relative(projectDir(ctx), abs);
        const d = old !== null ? unifiedDiff(old, inp.content) : null;
        ctx.perms.log({ type: 'file-write', path: abs, bytes: Buffer.byteLength(inp.content), backup });
        return { text: `${old === inp.content ? 'Unverändert, genau dieser Inhalt stand schon darin' : existed ? 'Aktualisiert' : 'Erstellt'}: ${abs} (${lines} Zeilen${d ? `, +${d.added} / -${d.removed}` : ''})${backup ? ', alte Version gesichert' : ''}${syntaxNote(abs, inp.content)}${await importNote(abs, inp.content)}`, display: { type: 'file-write', path: abs, rel: r, lines, existed: !!existed, language: path.extname(abs).slice(1), diff: d ? diffText(d, r).slice(0, 60000) : null, added: d ? d.added : lines, removed: d ? d.removed : 0 } };
      },
    },
    {
      name: 'edit_file', kind: 'code', eager: true, mutating: true,
      description: 'Ersetzt einen Textabschnitt in einer Datei. old_text genau so angeben, wie er in der Datei steht, und nur so lang wie nötig. Mit old_text leer wird new_text am Ende angehängt.',
      schema: z.object({ path: z.string(), old_text: z.string(), new_text: z.string(), replace_all: z.boolean().optional() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path, 'write', projectDir(ctx));
        const src = await readText(abs, projectDir(ctx));
        const n = inp.old_text ? src.split(inp.old_text).length - 1 : 0, out = swap(src, inp, 'old_text steht so nicht in der Datei. Lies die Stelle mit read_file und übernimm sie genau.');
        if (ctx.perms.approveEdit) await ctx.perms.approveEdit({ abs, before: src, after: out });
        await trackBefore(ctx, abs);
        await fsp.writeFile(abs, out, 'utf8');
        ctx.perms.log({ type: 'file-edit', path: abs, replacements: inp.replace_all ? n : 1 });
        const r = path.relative(projectDir(ctx), abs);
        const d = unifiedDiff(src, out);
        return { text: `Bearbeitet: ${abs} (${inp.replace_all ? n + ' Ersetzungen, ' : ''}+${d.added} / -${d.removed} Zeilen)${syntaxNote(abs, out)}${await importNote(abs, out)}`, display: { type: 'file-diff', path: abs, rel: r, diff: diffText(d, r).slice(0, 60000), added: d.added, removed: d.removed } };
      },
    },
    {
      name: 'delete_path', kind: 'code', mutating: true,
      description: 'Löscht eine Datei oder einen Ordner (landet im Papierkorb).',
      schema: z.object({ path: z.string(), reason: z.string().optional() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path, 'delete', projectDir(ctx));
        await fsp.stat(abs);
        await trackBefore(ctx, abs);
        let bin = false; if (ctx.shell && ctx.shell.trashItem) { try { await ctx.shell.trashItem(abs); bin = true; } catch (e) { if (process.platform === 'win32') throw new Error('Konnte nicht in den Papierkorb verschoben werden: ' + e.message); } }
        if (!bin) await fsp.rm(abs, { recursive: true, force: false });
        ctx.perms.log({ type: 'delete', path: abs });
        return { text: (bin ? 'In den Papierkorb verschoben: ' : 'Gelöscht: ') + abs, display: { type: 'file-delete', path: abs } };
      },
    },
    {
      name: 'file_versions', kind: 'code', mutating: true,
      description: 'Listet gesicherte frühere Versionen einer Datei auf oder stellt eine wieder her (restore).',
      schema: z.object({ path: z.string(), restore: z.string().optional().describe('Dateiname der Sicherung, die wiederhergestellt werden soll') }),
      async run(inp, ctx) {
        const root = projectDir(ctx);
        const abs = await ctx.perms.checkPath(inp.path, inp.restore ? 'write' : 'read', root);
        const rel = isInside(abs, root) ? path.relative(root, abs) : abs.replace(/[:\\/]+/g, '_');
        const dir = path.join(root, '.soul', 'history', rel);
        const versions = fs.existsSync(dir) ? (await fsp.readdir(dir)).sort().reverse() : [];
        if (inp.restore) {
          if (!versions.includes(inp.restore)) throw new Error('Version nicht gefunden');
          await trackBefore(ctx, abs);
          await fsp.copyFile(path.join(dir, inp.restore), abs);
          return { text: `Wiederhergestellt: ${abs} ← ${inp.restore}`, display: { type: 'file-write', path: abs, rel, existed: true } };
        }
        return { text: versions.length ? versions.join('\n') : 'Keine gesicherten Versionen.' };
      },
    },
    {
      name: 'run_command', kind: 'code', mutating: true,
      description: 'Führt einen Befehl aus (unter Windows PowerShell) und liefert Ausgabe und Exit-Code. Für Skripte, Tests, Compiler, Paketmanager und alles andere am PC. Startet Programme nicht im Fenster: dafür open, für Server start_process.',
      schema: z.object({ command: z.string().min(1), cwd: z.string().optional(), timeout_sec: z.number().int().min(1).max(1800).optional(), purpose: z.string().optional().describe('Kurz: wozu der Befehl dient') }),
      async run(inp, ctx) {
        const cwd = await workDir(ctx, inp.cwd);
        const critical = await ctx.perms.requireCommand(inp.command, { detail: `${inp.command}\n\nOrdner: ${cwd}${inp.purpose ? '\nZweck: ' + inp.purpose : ''}`, grantKey: 'cmd:' + inp.command.split(/\s+/)[0].toLowerCase() });
        ctx.perms.log({ type: 'command', command: inp.command, cwd, critical });
        ctx.progress({ phase: 'run', message: inp.command });
        const res = await new Promise((resolve) => {
          const child = shellSpawn(inp.command, cwd);
          let out = '';
          const timer = setTimeout(() => { out += '\n[Timeout – Prozess beendet]'; killTree(child); force(); }, (inp.timeout_sec || 120) * 1000);
          const onAbort = () => { out += '\n[Abgebrochen]'; killTree(child); force(); };
          ctx.signal.addEventListener('abort', onAbort, { once: true });
          child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8'); const onData = (stream) => (s) => { out += s; ctx.progress({ phase: 'output', stream, chunk: s }); };
          child.stdout.on('data', onData('stdout'));
          child.stderr.on('data', onData('stderr'));
          child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, failed: true, out: out + '\nDer Befehl konnte nicht gestartet werden: ' + e.message }); });
          const force = ended(child, (code, left) => { clearTimeout(timer); ctx.signal.removeEventListener('abort', onAbort); resolve({ code, out: out + (left && code === 0 ? '\n[Der Befehl ist fertig, ein damit gestartetes Programm läuft weiter.]' : '') }); });
        });
        const text = trimOutput(res.out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/^NOTE: Picked up JDK_\w+:.*\r?\n/gm, ''));
        const better = res.code && /(^|[\s/\\&;|])gradlew?(\.bat)?\s/.test(inp.command + ' ') ? '\n\nNimm dafür java_build. Es bringt das passende Java mit, das diesem Befehl hier fehlen kann, und erklärt die Fehler.' : '';
        return { text: `Exit-Code: ${res.code}\n${text || '(keine Ausgabe)'}${better}`, isError: !!res.failed, display: { type: 'terminal', command: inp.command, cwd, code: res.code, output: text.slice(-12000) } };
      },
    },
    {
      name: 'start_process', kind: 'code', mutating: true,
      description: 'Startet etwas, das länger läuft (Server, Spiel, Bot), im Hintergrund und zeigt die ersten Ausgaben.',
      schema: z.object({ name: z.string().describe('eindeutiger Name, z. B. "devserver"'), command: z.string(), cwd: z.string().optional(), wait_sec: z.number().min(0).max(60).optional() }),
      async run(inp, ctx) {
        const cwd = await workDir(ctx, inp.cwd);
        await ctx.perms.requireCommand(inp.command, { title: 'Hintergrundprozess starten', detail: `${inp.command}\nOrdner: ${cwd}`, grantKey: 'proc:' + inp.command.split(/\s+/)[0].toLowerCase() });
        const entry = background(ctx, inp.name, inp.command, () => shellSpawn(inp.command, cwd), cwd);
        await new Promise((r) => setTimeout(r, (inp.wait_sec ?? 4) * 1000));
        const urls = [...new Set((entry.log.match(/https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?[^\s'"]*/g) || []))];
        return { text: `Prozess "${inp.name}" ${entry.exit === null ? 'läuft' : 'beendet (Code ' + entry.exit + ')'}.\nAusgabe:\n${trimOutput(entry.log, 8000)}${urls.length ? '\nErkannte URLs: ' + urls.join(', ') : ''}`, display: { type: 'process', name: inp.name, command: inp.command, running: entry.exit === null, output: entry.log.slice(-6000), urls } };
      },
    },
    {
      name: 'process_control', kind: 'code',
      description: 'Hintergrundprozesse: output (Ausgabe lesen), wait (warten, bis until in der Ausgabe steht oder er endet), send (text eintippen, mit Enter), stop oder list.',
      schema: z.object({ action: z.enum(['output', 'wait', 'send', 'stop', 'list']), name: z.string().optional(), until: z.string().max(200).optional().describe('Text oder regulärer Ausdruck'), text: z.string().max(4000).optional(), timeout_sec: z.number().min(1).max(1800).optional() }),
      async run(inp, ctx) {
        if (inp.action === 'list') return { text: [...processes.entries()].map(([n, p]) => `${n}: ${p.command} – ${p.exit === null ? 'läuft' : 'beendet ' + p.exit}`).join('\n') || 'Keine Prozesse.' };
        const p = processes.get(inp.name) || (processes.size === 1 && !inp.name ? [...processes.values()][0] : null);
        if (!p) throw new Error(`Kein Prozess mit diesem Namen. Vorhanden: ${[...processes.keys()].join(', ') || 'keiner'}`);
        if (inp.action === 'stop') { killTree(p.child); for (const [n, x] of processes) if (x === p) processes.delete(n); return { text: 'Prozess gestoppt.' }; }
        const state = () => (p.exit === null ? 'läuft' : 'beendet ' + p.exit);
        if (inp.action === 'send') { // what is typed into a shell is a command like any other
          if (inp.text === undefined) throw new Error('Gib text an.'); if (p.exit !== null) throw new Error('Der Prozess ist schon beendet.'); await ctx.perms.requireCommand(inp.text, { title: 'In ein laufendes Programm eintippen', detail: `${inp.text}\n\nProgramm: ${p.command}`, grantKey: 'send:' + p.command.split(/\s+/)[0].toLowerCase() });
          const from = p.log.length; p.child.stdin.write(inp.text + '\n'); await new Promise((r) => setTimeout(r, 1500)); return { text: `${state()}\n${trimOutput(p.log.slice(Math.min(from, p.log.length)), 8000) || '(noch keine Antwort)'}` };
        }
        if (inp.action === 'wait') {
          let re = null; if (inp.until) try { re = new RegExp(inp.until, 'i'); } catch { re = new RegExp(inp.until.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); } const end = Date.now() + (inp.timeout_sec || 300) * 1000, hit = () => re && re.test(p.log);
          while (!hit() && p.exit === null && Date.now() < end && !ctx.signal.aborted) await new Promise((r) => setTimeout(r, 300)); const why = hit() ? `„${inp.until}“ ist da` : p.exit !== null ? 'beendet, Code ' + p.exit : ctx.signal.aborted ? 'abgebrochen' : `nach ${inp.timeout_sec || 300} s noch nicht so weit`; return { text: `${why} (${state()})\n${trimOutput(p.log, 8000)}` };
        }
        return { text: `${state()}\n${trimOutput(p.log, 12000)}` };
      },
    },
    {
      name: 'show_preview', kind: 'code',
      description: 'Startet eine Website oder ein Browserspiel des Projekts, zeigt es dem Nutzer und testet es: du bekommst ein Bild davon und alle Fehlermeldungen. Mit keys (z. B. "space right right") oder click_text vorher bedienen.',
      schema: z.object({ file: z.string().optional().describe('HTML-Datei relativ zum Projekt, Standard index.html'), url: z.string().optional().describe('oder eine lokale Adresse wie http://localhost:5173'), title: z.string().optional(), keys: z.string().optional(), click_text: z.string().optional() }),
      async run(inp, ctx) {
        let url = inp.url, previewRoot = null, rel = null;
        if (url) {
          if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url)) throw new Error('Vorschau unterstützt nur lokale URLs (localhost/127.0.0.1). Für Seiten im Internet browser_open verwenden.');
        } else {
          const root = projectDir(ctx);
          const abs = await ctx.perms.checkPath(inp.file || 'index.html', 'read', root);
          if (!fs.existsSync(abs)) throw new Error('Datei nicht gefunden: ' + abs);
          const base = isInside(abs, root) ? root : path.dirname(abs);
          const port = await serveStatic(base);
          previewRoot = base; rel = path.relative(base, abs);
          url = `http://127.0.0.1:${port}/${rel.split(path.sep).map(encodeURIComponent).join('/')}`;
        }
        const display = { type: 'preview', url, title: inp.title || rel || url, root: previewRoot, rel };
        if (!ctx.previewTest) return { text: `Live-Vorschau geöffnet: ${url}`, display };
        const { withImage } = require('./index'); const t = await ctx.previewTest(url, { keys: inp.keys, clickText: inp.click_text, signal: ctx.signal });
        const text = `Vorschau: ${url}\n${t.errors.length ? 'FEHLER beim Ausführen:\n' + t.errors.map((e) => '- ' + e).join('\n') + '\nBitte beheben und erneut testen.' : 'Keine Fehlermeldungen.'}${t.logs.length ? '\nKonsole: ' + t.logs.join(' | ').slice(0, 800) : ''}${t.text ? '\nSichtbarer Text: ' + t.text.slice(0, 500) : ''}${t.buttons && t.buttons.length ? `\nNoch nicht bedient. Knöpfe auf der Seite: ${t.buttons.map((b) => `"${b}"`).join(', ')}. Teste sie mit click_text und die Steuerung mit keys, bevor du fertig meldest.` : ''}\nBild: so sieht es gerade aus.`;
        return { content: t.image ? withImage(t.image, text) : text, text, display: { ...display, errors: t.errors } };
      },
    },
  ];
}

async function listTree(root, depth, max) {
  const items = []; const lines = [];
  async function walk(dir, d, prefix) {
    if (items.length >= max) return;
    let entries = [];
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name));
    for (const e of entries) {
      if (items.length >= max) { lines.push(prefix + '…'); return; }
      if (e.isDirectory() && IGNORE_DIRS.has(e.name)) { lines.push(prefix + e.name + '/ (ausgelassen)'); continue; }
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full);
      if (e.isDirectory()) {
        items.push({ path: rel, dir: true }); lines.push(prefix + e.name + '/');
        if (d < depth) await walk(full, d + 1, prefix + '  ');
      } else {
        let size = 0; try { size = (await fsp.stat(full)).size; } catch {}
        items.push({ path: rel, dir: false, size }); lines.push(prefix + e.name + ` (${size} B)`);
      }
    }
  }
  await walk(root, 1, '');
  return { items, text: lines.join('\n') };
}

module.exports = { swap, readText, tools, syntaxProblem, looseFind, projectDir, serveStatic, background, listProcesses, stopProcess, stopAllProcesses, killTree, ended, shellSpawn, trimOutput, listTree, safeName, snapshot, trackBefore };
