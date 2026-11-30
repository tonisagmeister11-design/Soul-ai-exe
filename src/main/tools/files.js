'use strict';
// Projects, files (with version snapshots), terminal commands, background processes and live previews.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { z } = require('zod/v4');
const { isCriticalCommand, isInside } = require('../permissions');
const { unifiedDiff, diffText } = require('../diff');

const MAX_READ = 200 * 1024;
const IGNORE_DIRS = new Set(['node_modules', '.git', '.soul', '__pycache__', '.venv', 'venv', 'dist', 'build', '.next', '.gradle', 'target', '.idea', '.vscode']);

function safeName(s) { return String(s || 'Projekt').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Projekt'; }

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
    await fsp.mkdir(dir, { recursive: true });
    const dst = path.join(dir, new Date().toISOString().replace(/[:.]/g, '-') + '.bak');
    await fsp.copyFile(abs, dst);
    return dst;
  } catch { return null; }
}

/** Record a file's state before SOUL changes it (backup for "undo this task"). */
async function trackBefore(ctx, abs) {
  let existed = false, backup = null;
  try { const st = await fsp.stat(abs); existed = true; if (st.isFile()) backup = await snapshot(ctx, abs); else existed = 'dir'; } catch {}
  if (ctx.recordChange) ctx.recordChange({ path: abs, existed, backup });
  return { existed, backup };
}

function trimOutput(s, max = 30000) {
  if (s.length <= max) return s;
  return s.slice(0, max * 0.4) + `\n… [${s.length - max} Zeichen gekürzt] …\n` + s.slice(-max * 0.6);
}

function shellSpawn(command, cwd) {
  if (process.platform === 'win32') {
    const pre = '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $ProgressPreference="SilentlyContinue"; ';
    return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', pre + command], { cwd, windowsHide: true, env: process.env });
  }
  return spawn('bash', ['-lc', command], { cwd, env: process.env });
}
function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
  else try { child.kill('SIGTERM'); } catch {}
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
function stopAllProcesses() { for (const [n, p] of processes) { killTree(p.child); processes.delete(n); } }

function tools() {
  return [
    {
      name: 'project_open', kind: 'code', permission: 'files',
      description: 'Öffnet oder erstellt ein Projekt im SOUL-Arbeitsordner (oder einen bestehenden Ordner) und macht es zum aktiven Projekt. Alle relativen Pfade anderer Tools beziehen sich auf das aktive Projekt. Immer zuerst aufrufen, bevor ein neues Softwareprojekt, Spiel, Website oder Minecraft-Projekt angelegt wird.',
      schema: z.object({
        name: z.string().describe('Projektname, z. B. "Neon Racer"'),
        type: z.enum(['website', 'browsergame', 'desktop-app', 'python', 'java', 'minecraft', 'node', '3d', 'design', 'research', 'general']).optional(),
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
        return { text: `Aktives Projekt: ${p.name}\nPfad: ${dir}\nTyp: ${p.type}${git}\nInhalt:\n${listing.text || '(leer)'}${instr ? '\n\nProjektanweisungen (SOUL.md):\n' + instr : '\n\n(Keine SOUL.md – bei größeren Projekten kannst du eine mit Befehlen, Architektur und Konventionen anlegen.)'}`, display: { type: 'project', project: p, tree: listing.items } };
      },
    },
    {
      name: 'list_files', kind: 'code', permission: 'files',
      description: 'Listet Dateien und Ordner (rekursiv, ignoriert node_modules/.git usw.). Pfad relativ zum aktiven Projekt oder absolut.',
      schema: z.object({ path: z.string().optional(), depth: z.number().int().min(1).max(6).optional() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path || '.', 'read', projectDir(ctx));
        const r = await listTree(abs, inp.depth || 3, 400);
        return { text: `${abs}\n${r.text || '(leer)'}`, display: { type: 'tree', root: abs, items: r.items } };
      },
    },
    {
      name: 'read_file', kind: 'code', permission: 'files',
      description: 'Liest eine Datei mit Zeilennummern (optional Zeilenbereich). Bilder (png/jpg/gif/webp) werden als Bild zurückgegeben. Vor jeder Bearbeitung die betroffene Stelle lesen. Pfad relativ zum aktiven Projekt oder absolut.',
      schema: z.object({ path: z.string(), start_line: z.number().int().min(1).optional(), end_line: z.number().int().min(1).optional() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path, 'read', projectDir(ctx));
        const st = await fsp.stat(abs);
        if (st.size > 20 * 1024 * 1024) throw new Error('Datei zu groß (' + st.size + ' Bytes)');
        const imgType = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }[path.extname(abs).toLowerCase()];
        if (imgType) {
          if (st.size > 5 * 1024 * 1024) throw new Error('Bild zu groß für die Analyse (max. 5 MB)');
          const b64 = (await fsp.readFile(abs)).toString('base64');
          return { content: [{ type: 'image', source: { type: 'base64', media_type: imgType, data: b64 } }, { type: 'text', text: `Bild ${abs} (${st.size} B)` }], text: 'Bild gelesen: ' + abs, display: { type: 'file-read', path: abs, lines: 0 } };
        }
        let text = await fsp.readFile(abs, 'utf8');
        const lines = text.split('\n');
        const s = (inp.start_line || 1) - 1, e = inp.end_line || lines.length;
        text = lines.slice(s, e).map((l, i) => String(s + i + 1).padStart(5) + '  ' + l).join('\n');
        if (text.length > MAX_READ) text = text.slice(0, MAX_READ) + '\n… [gekürzt – nutze start_line/end_line]';
        return { text: `${abs} (${lines.length} Zeilen)\n${text}`, display: { type: 'file-read', path: abs, lines: lines.length } };
      },
    },
    {
      name: 'write_file', kind: 'code', permission: 'files', eager: true, mutating: true,
      description: 'Erstellt oder überschreibt eine Datei mit vollständigem Inhalt (Ordner werden angelegt). Vorherige Versionen werden automatisch gesichert. Pfad relativ zum aktiven Projekt.',
      schema: z.object({ path: z.string(), content: z.string() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path, 'write', projectDir(ctx));
        const old = fs.existsSync(abs) ? await fsp.readFile(abs, 'utf8').catch(() => null) : null;
        const { existed, backup } = await trackBefore(ctx, abs);
        await fsp.mkdir(path.dirname(abs), { recursive: true });
        await fsp.writeFile(abs, inp.content, 'utf8');
        const lines = inp.content.split('\n').length;
        const r = path.relative(projectDir(ctx), abs);
        const d = old !== null ? unifiedDiff(old, inp.content) : null;
        ctx.perms.log({ type: 'file-write', path: abs, bytes: Buffer.byteLength(inp.content), backup });
        return { text: `${existed ? 'Aktualisiert' : 'Erstellt'}: ${abs} (${lines} Zeilen${d ? `, +${d.added} / -${d.removed}` : ''})${backup ? ' – vorherige Version gesichert' : ''}`, display: { type: 'file-write', path: abs, rel: r, lines, existed: !!existed, language: path.extname(abs).slice(1), diff: d ? diffText(d, r).slice(0, 60000) : null, added: d ? d.added : lines, removed: d ? d.removed : 0 } };
      },
    },
    {
      name: 'edit_file', kind: 'code', permission: 'files', eager: true, mutating: true,
      description: 'Ersetzt einen exakt passenden Textabschnitt in einer Datei (old_text muss genau einmal vorkommen, außer replace_all=true, z. B. zum Umbenennen). Für gezielte Änderungen statt write_file verwenden; vorher read_file, damit old_text exakt stimmt (inkl. Einrückung).',
      schema: z.object({ path: z.string(), old_text: z.string().min(1), new_text: z.string(), replace_all: z.boolean().optional() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path, 'write', projectDir(ctx));
        const src = await fsp.readFile(abs, 'utf8');
        const n = src.split(inp.old_text).length - 1;
        if (n === 0) throw new Error('old_text nicht gefunden. Datei zuerst mit read_file prüfen.');
        if (n > 1 && !inp.replace_all) throw new Error(`old_text kommt ${n}-mal vor – mehr Kontext angeben oder replace_all setzen.`);
        await trackBefore(ctx, abs);
        const out = inp.replace_all ? src.split(inp.old_text).join(inp.new_text) : src.replace(inp.old_text, () => inp.new_text);
        await fsp.writeFile(abs, out, 'utf8');
        ctx.perms.log({ type: 'file-edit', path: abs, replacements: inp.replace_all ? n : 1 });
        const r = path.relative(projectDir(ctx), abs);
        const d = unifiedDiff(src, out);
        return { text: `Bearbeitet: ${abs} (${inp.replace_all ? n + ' Ersetzungen, ' : ''}+${d.added} / -${d.removed} Zeilen)`, display: { type: 'file-diff', path: abs, rel: r, diff: diffText(d, r).slice(0, 60000), added: d.added, removed: d.removed } };
      },
    },
    {
      name: 'delete_path', kind: 'code', permission: 'files', mutating: true,
      description: 'Löscht eine Datei oder einen Ordner. Erfordert immer die ausdrückliche Bestätigung des Nutzers. Dateien werden vorher gesichert.',
      schema: z.object({ path: z.string(), reason: z.string().optional() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path, 'delete', projectDir(ctx));
        await fsp.stat(abs);
        await trackBefore(ctx, abs);
        await fsp.rm(abs, { recursive: true, force: false });
        ctx.perms.log({ type: 'delete', path: abs });
        return { text: 'Gelöscht: ' + abs, display: { type: 'file-delete', path: abs } };
      },
    },
    {
      name: 'file_versions', kind: 'code', permission: 'files', mutating: true,
      description: 'Versionsverwaltung: listet gesicherte frühere Versionen einer Datei auf oder stellt eine Version wieder her.',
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
      name: 'run_command', kind: 'code', permission: 'terminal', mutating: true,
      description: 'Führt einen Befehl aus (Windows: PowerShell, sonst bash) und liefert stdout/stderr/Exit-Code. Für Builds, Tests, Skripte, git usw. Kritische Befehle (Installationen, Löschen, Systemänderungen) erfordern immer eine Bestätigung. Für lang laufende Server start_process verwenden.',
      schema: z.object({ command: z.string().min(1), cwd: z.string().optional(), timeout_sec: z.number().int().min(1).max(1800).optional(), purpose: z.string().optional().describe('Kurz: wozu der Befehl dient') }),
      async run(inp, ctx) {
        const cwd = inp.cwd ? await ctx.perms.checkPath(inp.cwd, 'read', projectDir(ctx)) : projectDir(ctx);
        const critical = isCriticalCommand(inp.command);
        await ctx.perms.require('terminal', { title: critical ? 'Kritischer Befehl' : 'Befehl ausführen', detail: `${inp.command}\n\nOrdner: ${cwd}${inp.purpose ? '\nZweck: ' + inp.purpose : ''}`, critical, grantKey: 'cmd:' + inp.command.split(/\s+/)[0].toLowerCase() });
        ctx.perms.log({ type: 'command', command: inp.command, cwd, critical });
        ctx.progress({ phase: 'run', message: inp.command });
        const res = await new Promise((resolve) => {
          const child = shellSpawn(inp.command, cwd);
          let out = '';
          const timer = setTimeout(() => { out += '\n[Timeout – Prozess beendet]'; killTree(child); }, (inp.timeout_sec || 120) * 1000);
          const onAbort = () => { out += '\n[Abgebrochen]'; killTree(child); };
          ctx.signal.addEventListener('abort', onAbort, { once: true });
          const onData = (stream) => (d) => { const s = d.toString('utf8'); out += s; ctx.progress({ phase: 'output', stream, chunk: s }); };
          child.stdout.on('data', onData('stdout'));
          child.stderr.on('data', onData('stderr'));
          child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: out + '\n' + e.message }); });
          child.on('close', (code) => { clearTimeout(timer); ctx.signal.removeEventListener('abort', onAbort); resolve({ code, out }); });
        });
        const text = trimOutput(res.out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, ''));
        return { text: `Exit-Code: ${res.code}\n${text || '(keine Ausgabe)'}`, isError: false, display: { type: 'terminal', command: inp.command, cwd, code: res.code, output: text.slice(-12000) } };
      },
    },
    {
      name: 'start_process', kind: 'code', permission: 'terminal', mutating: true,
      description: 'Startet einen lang laufenden Hintergrundprozess (z. B. Entwicklungsserver "npm run dev", Python-App, Minecraft-Testserver). Gibt die ersten Ausgaben zurück.',
      schema: z.object({ name: z.string().describe('eindeutiger Name, z. B. "devserver"'), command: z.string(), cwd: z.string().optional(), wait_sec: z.number().min(0).max(60).optional() }),
      async run(inp, ctx) {
        const cwd = inp.cwd ? await ctx.perms.checkPath(inp.cwd, 'read', projectDir(ctx)) : projectDir(ctx);
        await ctx.perms.require('terminal', { title: 'Hintergrundprozess starten', detail: `${inp.command}\nOrdner: ${cwd}`, critical: isCriticalCommand(inp.command), grantKey: 'proc:' + inp.command.split(/\s+/)[0].toLowerCase() });
        if (processes.has(inp.name)) { killTree(processes.get(inp.name).child); processes.delete(inp.name); }
        const child = shellSpawn(inp.command, cwd);
        const entry = { child, log: '', cwd, command: inp.command, started: Date.now(), exit: null };
        const add = (d) => { entry.log = (entry.log + d.toString('utf8')).slice(-60000); ctx.emit('process-output', { name: inp.name, chunk: d.toString('utf8') }); };
        child.stdout.on('data', add); child.stderr.on('data', add);
        child.on('close', (c) => { entry.exit = c; });
        processes.set(inp.name, entry);
        ctx.perms.log({ type: 'process-start', name: inp.name, command: inp.command, cwd });
        await new Promise((r) => setTimeout(r, (inp.wait_sec ?? 4) * 1000));
        const urls = [...new Set((entry.log.match(/https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?[^\s'"]*/g) || []))];
        return { text: `Prozess "${inp.name}" ${entry.exit === null ? 'läuft' : 'beendet (Code ' + entry.exit + ')'}.\nAusgabe:\n${trimOutput(entry.log, 8000)}${urls.length ? '\nErkannte URLs: ' + urls.join(', ') : ''}`, display: { type: 'process', name: inp.name, command: inp.command, running: entry.exit === null, output: entry.log.slice(-6000), urls } };
      },
    },
    {
      name: 'process_control', kind: 'code', permission: 'terminal',
      description: 'Liest die aktuelle Ausgabe eines Hintergrundprozesses (action=output), stoppt ihn (action=stop) oder listet alle (action=list).',
      schema: z.object({ action: z.enum(['output', 'stop', 'list']), name: z.string().optional() }),
      async run(inp) {
        if (inp.action === 'list') return { text: [...processes.entries()].map(([n, p]) => `${n}: ${p.command} – ${p.exit === null ? 'läuft' : 'beendet ' + p.exit}`).join('\n') || 'Keine Prozesse.' };
        const p = processes.get(inp.name);
        if (!p) throw new Error('Kein Prozess mit diesem Namen');
        if (inp.action === 'stop') { killTree(p.child); processes.delete(inp.name); return { text: `Prozess ${inp.name} gestoppt.` }; }
        return { text: `${p.exit === null ? 'läuft' : 'beendet ' + p.exit}\n${trimOutput(p.log, 12000)}` };
      },
    },
    {
      name: 'show_preview', kind: 'code', permission: 'files',
      description: 'Zeigt eine Live-Vorschau direkt im Chat: eine HTML-Datei des aktiven Projekts (wird über einen lokalen Server bereitgestellt) oder eine lokale URL (z. B. http://localhost:5173 eines Dev-Servers). Nach dem Erstellen von Websites, Browsergames oder Präsentationen immer aufrufen.',
      schema: z.object({ file: z.string().optional().describe('HTML-Datei relativ zum Projekt, Standard index.html'), url: z.string().optional(), title: z.string().optional() }),
      async run(inp, ctx) {
        let url = inp.url, previewRoot = null, rel = null;
        if (url) {
          if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url)) throw new Error('Vorschau unterstützt nur lokale URLs (localhost/127.0.0.1). Für Websites im Internet open_url verwenden.');
        } else {
          const root = projectDir(ctx);
          const abs = await ctx.perms.checkPath(inp.file || 'index.html', 'read', root);
          if (!fs.existsSync(abs)) throw new Error('Datei nicht gefunden: ' + abs);
          const base = isInside(abs, root) ? root : path.dirname(abs);
          const port = await serveStatic(base);
          previewRoot = base; rel = path.relative(base, abs);
          url = `http://127.0.0.1:${port}/${rel.split(path.sep).map(encodeURIComponent).join('/')}`;
        }
        return { text: `Live-Vorschau geöffnet: ${url}`, display: { type: 'preview', url, title: inp.title || url, root: previewRoot, rel } };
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

module.exports = { tools, projectDir, serveStatic, stopAllProcesses, killTree, shellSpawn, trimOutput, listTree, safeName, snapshot, trackBefore };
