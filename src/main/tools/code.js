'use strict';
// Claude-Code-style coding tools: glob, grep, multi-edit, todo list, git, plan approval, sub-agent.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile } = require('child_process');
const { z } = require('zod/v4');
const { projectDir, trackBefore } = require('./files');
const { unifiedDiff, diffText } = require('../diff');

const SKIP_DIRS = new Set(['node_modules', '.git', '.soul', '__pycache__', '.venv', 'venv', 'dist', 'build', '.next', '.gradle', 'target', '.idea', '.vscode', '.cache', 'coverage', 'out', 'bin', 'obj']);
const MAX_FILE = 2 * 1024 * 1024;

/** glob -> RegExp (supports **, *, ?, {a,b}, [abc]); matched against posix-style relative paths */
function globToRegex(glob) {
  let g = String(glob).replace(/\\/g, '/');
  if (!g.includes('/')) g = '**/' + g; // "*.js" matches in every folder
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') { i++; if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*'; }
      else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') { const end = g.indexOf('}', i); if (end < 0) { re += '\\{'; continue; } re += '(?:' + g.slice(i + 1, end).split(',').map((x) => x.replace(/[.+^$()|\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('|') + ')'; i = end; }
    else if (c === '[') { const end = g.indexOf(']', i); if (end < 0) { re += '\\['; continue; } re += g.slice(i, end + 1); i = end; }
    else re += c.replace(/[.+^$()|\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$', process.platform === 'win32' ? 'i' : '');
}

async function walk(root, { maxFiles = 30000, signal } = {}) {
  const files = [];
  async function rec(dir) {
    if (files.length >= maxFiles || (signal && signal.aborted)) return;
    let entries; try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (files.length >= maxFiles) return;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !(e.name.startsWith('.') && e.name !== '.github')) await rec(full); }
      else if (e.isFile()) files.push(full);
    }
  }
  await rec(root);
  return files;
}
const rel = (root, f) => path.relative(root, f).split(path.sep).join('/');

function isBinary(buf) { const n = Math.min(buf.length, 8000); for (let i = 0; i < n; i++) if (buf[i] === 0) return true; return false; }

function runGit(args, cwd, signal) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, signal, maxBuffer: 20 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat' } }, (err, stdout, stderr) => {
      if (err && err.code === 'ENOENT') return resolve({ code: -1, out: 'Git ist nicht installiert (https://git-scm.com).' });
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: (stdout || '') + (stderr ? '\n' + stderr : '') });
    });
  });
}

const GIT_ACTIONS = ['status', 'diff', 'log', 'show', 'add', 'commit', 'branch', 'checkout', 'init', 'stash', 'restore', 'pull', 'push', 'reset', 'remote', 'blame'];
const GIT_CRITICAL = new Set(['push', 'reset', 'restore', 'checkout', 'stash', 'pull']);
const GIT_READONLY = new Set(['status', 'diff', 'log', 'show', 'blame', 'remote']);

function tools() {
  return [
    {
      name: 'glob_files', kind: 'code', permission: 'files',
      description: 'Findet Dateien per Glob-Muster (z. B. "**/*.ts", "src/**/*.{js,jsx}", "*.java"), sortiert nach letzter Änderung. Ignoriert node_modules, .git, Build-Ordner. Ideal, um sich in einer Codebasis zu orientieren.',
      schema: z.object({ pattern: z.string(), path: z.string().optional().describe('Startordner, Standard: aktives Projekt'), limit: z.number().int().min(1).max(1000).optional() }),
      async run(inp, ctx) {
        const root = await ctx.perms.checkPath(inp.path || '.', 'read', projectDir(ctx));
        const re = globToRegex(inp.pattern);
        const all = await walk(root, { signal: ctx.signal });
        const hits = [];
        for (const f of all) if (re.test(rel(root, f))) { let m = 0; try { m = (await fsp.stat(f)).mtimeMs; } catch {} hits.push([f, m]); }
        hits.sort((a, b) => b[1] - a[1]);
        const lim = inp.limit || 200;
        const list = hits.slice(0, lim).map(([f]) => rel(root, f));
        return { text: `${hits.length} Treffer in ${root}${hits.length > lim ? ` (erste ${lim})` : ''}:\n${list.join('\n') || '(keine)'}`, display: { type: 'search', mode: 'glob', query: inp.pattern, count: hits.length, items: list.slice(0, 60) } };
      },
    },
    {
      name: 'grep_search', kind: 'code', permission: 'files',
      description: 'Durchsucht Dateiinhalte mit einem regulären Ausdruck (JavaScript-RegExp). output_mode: "content" (Zeilen mit Nummern + Kontext), "files" (nur Dateinamen, Standard), "count". Optional per Glob filtern. Für Definitionen, Aufrufe, Fehlertexte, TODOs usw.',
      schema: z.object({
        pattern: z.string(), path: z.string().optional(), glob: z.string().optional().describe('z. B. "*.py" oder "src/**/*.ts"'),
        case_insensitive: z.boolean().optional(), output_mode: z.enum(['content', 'files', 'count']).optional(),
        context: z.number().int().min(0).max(10).optional(), max_results: z.number().int().min(1).max(2000).optional(),
      }),
      async run(inp, ctx) {
        const root = await ctx.perms.checkPath(inp.path || '.', 'read', projectDir(ctx));
        let re; try { re = new RegExp(inp.pattern, inp.case_insensitive ? 'i' : ''); } catch (e) { throw new Error('Ungültiger regulärer Ausdruck: ' + e.message); }
        const gre = inp.glob ? globToRegex(inp.glob) : null;
        const st = await fsp.stat(root);
        const files = st.isFile() ? [root] : await walk(root, { signal: ctx.signal });
        const mode = inp.output_mode || 'files', ctxN = inp.context ?? 0, max = inp.max_results || (mode === 'content' ? 300 : 200);
        const out = []; const fileHits = []; let total = 0;
        for (const f of files) {
          if (ctx.signal.aborted) break;
          const r = st.isFile() ? path.basename(f) : rel(root, f);
          if (gre && !gre.test(r)) continue;
          let buf; try { const s = await fsp.stat(f); if (s.size > MAX_FILE) continue; buf = await fsp.readFile(f); } catch { continue; }
          if (isBinary(buf)) continue;
          const lines = buf.toString('utf8').split('\n');
          let n = 0; const shown = new Set();
          for (let i = 0; i < lines.length; i++) {
            if (!re.test(lines[i])) continue;
            n++; total++;
            if (mode === 'content' && out.length < max) {
              for (let k = Math.max(0, i - ctxN); k <= Math.min(lines.length - 1, i + ctxN); k++) {
                if (shown.has(k)) continue; shown.add(k);
                out.push(`${r}:${k + 1}${k === i ? ':' : '-'} ${lines[k].slice(0, 400)}`);
              }
            }
          }
          if (n) fileHits.push([r, n]);
          if (mode !== 'content' && fileHits.length >= max) break;
        }
        let text;
        if (mode === 'count') text = fileHits.map(([r, n]) => `${r}: ${n}`).join('\n');
        else if (mode === 'files') text = fileHits.map(([r]) => r).join('\n');
        else text = out.join('\n') + (total > out.length ? `\n… (${total} Treffer insgesamt, Ausgabe gekürzt)` : '');
        return { text: `${total} Treffer in ${fileHits.length} Dateien${gre ? ` (Filter ${inp.glob})` : ''}:\n${text || '(keine)'}`, display: { type: 'search', mode: 'grep', query: inp.pattern, count: total, files: fileHits.length, items: (mode === 'content' ? out : fileHits.map(([r, n]) => `${r} (${n})`)).slice(0, 60) } };
      },
    },
    {
      name: 'multi_edit', kind: 'code', permission: 'files', eager: true, mutating: true,
      description: 'Mehrere Ersetzungen in EINER Datei atomar: entweder alle gelingen oder keine. Jede old_text muss eindeutig sein (oder replace_all setzen). Die Ersetzungen werden nacheinander angewendet.',
      schema: z.object({ path: z.string(), edits: z.array(z.object({ old_text: z.string().min(1), new_text: z.string(), replace_all: z.boolean().optional() })).min(1).max(100) }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path, 'write', projectDir(ctx));
        const before = await fsp.readFile(abs, 'utf8');
        let src = before;
        inp.edits.forEach((e, i) => {
          const n = src.split(e.old_text).length - 1;
          if (n === 0) throw new Error(`Änderung ${i + 1}: old_text nicht gefunden – nichts wurde geändert.`);
          if (n > 1 && !e.replace_all) throw new Error(`Änderung ${i + 1}: old_text kommt ${n}-mal vor – mehr Kontext angeben oder replace_all setzen. Nichts wurde geändert.`);
          src = e.replace_all ? src.split(e.old_text).join(e.new_text) : src.replace(e.old_text, () => e.new_text);
        });
        await trackBefore(ctx, abs);
        await fsp.writeFile(abs, src, 'utf8');
        const d = unifiedDiff(before, src);
        ctx.perms.log({ type: 'file-edit', path: abs, edits: inp.edits.length });
        const r = path.relative(projectDir(ctx), abs);
        return { text: `Bearbeitet: ${abs} (${inp.edits.length} Änderungen, +${d.added} / -${d.removed} Zeilen)`, display: { type: 'file-diff', path: abs, rel: r, diff: diffText(d, r).slice(0, 60000), added: d.added, removed: d.removed } };
      },
    },
    {
      name: 'todo_write', kind: 'todo', permission: null, eager: true,
      description: 'Pflegt die sichtbare Aufgabenliste für die aktuelle Arbeit (immer die VOLLSTÄNDIGE Liste übergeben). Für mehrstufige Aufgaben (3+ Schritte) zu Beginn anlegen, genau eine Aufgabe "in_progress", erledigte sofort auf "completed" setzen.',
      schema: z.object({ todos: z.array(z.object({ content: z.string(), status: z.enum(['pending', 'in_progress', 'completed']), active_form: z.string().optional().describe('Verlaufsform, z. B. "Schreibe Tests"') })).max(60) }),
      async run(inp, ctx) {
        ctx.conv.todos = inp.todos;
        const done = inp.todos.filter((t) => t.status === 'completed').length;
        return { text: `Aufgabenliste aktualisiert (${done}/${inp.todos.length} erledigt).`, display: { type: 'todos', todos: inp.todos } };
      },
    },
    {
      name: 'git', kind: 'code', permission: 'terminal',
      description: `Git im aktiven Projekt. action: ${GIT_ACTIONS.join(', ')}; args = zusätzliche Argumente (Array, ohne Shell). Lesende Aktionen (status, diff, log, show, blame) laufen direkt; commit/add/branch nach Berechtigung; push, pull, reset, restore, checkout, stash erfordern immer Bestätigung. Commits nur, wenn der Nutzer es wünscht.`,
      schema: z.object({ action: z.enum(GIT_ACTIONS), args: z.array(z.string()).optional(), message: z.string().optional().describe('Commit-Nachricht für action=commit') }),
      async run(inp, ctx) {
        const cwd = projectDir(ctx);
        const args = [inp.action];
        if (inp.action === 'status' && !inp.args) args.push('--short', '--branch');
        if (inp.action === 'log' && !inp.args) args.push('--oneline', '--decorate', '-n', '25');
        if (inp.action === 'commit') { if (!inp.message) throw new Error('message fehlt'); args.push('-m', inp.message); }
        if (inp.args) args.push(...inp.args);
        const forceLike = (inp.args || []).some((a) => /^(--force|-f|--hard|-D|--delete)$/.test(a));
        if (!GIT_READONLY.has(inp.action) || forceLike) {
          if (ctx.conv && ctx.conv.planMode && !ctx.conv.planApproved) throw new Error('Planmodus: Änderungen erst nach Freigabe des Plans (present_plan).');
          await ctx.perms.require('terminal', { title: `git ${inp.action}`, detail: `git ${args.join(' ')}\nOrdner: ${cwd}`, critical: GIT_CRITICAL.has(inp.action) || forceLike, grantKey: 'git:' + inp.action });
        } else await ctx.perms.require('terminal', { title: 'git (lesen)', detail: `git ${args.join(' ')}`, grantKey: 'git:read' });
        ctx.perms.log({ type: 'git', args, cwd });
        const r = await runGit(args, cwd, ctx.signal);
        const out = r.out.length > 40000 ? r.out.slice(0, 40000) + '\n… (gekürzt)' : r.out;
        return { text: `git ${args.join(' ')} → Exit ${r.code}\n${out || '(keine Ausgabe)'}`, display: { type: 'terminal', command: 'git ' + args.join(' '), cwd, code: r.code, output: out.slice(-12000), git: true } };
      },
    },
    {
      name: 'present_plan', kind: 'plan', permission: null, eager: true,
      description: 'Legt dem Nutzer einen Umsetzungsplan (Markdown: Ziel, betroffene Dateien, Schritte, Risiken, Tests) zur Freigabe vor und wartet auf seine Entscheidung. Im Planmodus PFLICHT vor jeder Änderung. Bei Ablehnung das Feedback einarbeiten und einen neuen Plan vorlegen.',
      schema: z.object({ title: z.string(), plan: z.string() }),
      async run(inp, ctx) {
        ctx.progress({ phase: 'review', message: 'Warte auf Freigabe des Plans' });
        const abort = new Promise((_, rej) => ctx.signal.addEventListener('abort', () => rej(Object.assign(new Error('Abgebrochen'), { name: 'AbortError' })), { once: true }));
        const res = await Promise.race([ctx.renderer('plan:review', { toolId: ctx.toolId, title: inp.title, plan: inp.plan }, 6 * 3600 * 1000), abort]);
        ctx.perms.log({ type: 'plan', title: inp.title, approved: !!(res && res.approved) });
        if (res && res.approved) {
          ctx.conv.planApproved = true;
          return { text: `Plan freigegeben.${res.feedback ? ' Anmerkung des Nutzers: ' + res.feedback : ''} Setze ihn jetzt um.`, display: { type: 'plan', title: inp.title, approved: true, feedback: res.feedback || '' } };
        }
        return { text: `Plan NICHT freigegeben. Feedback: ${(res && res.feedback) || '(keins)'} – überarbeite den Plan und lege ihn erneut vor, keine Änderungen vornehmen.`, display: { type: 'plan', title: inp.title, approved: false, feedback: (res && res.feedback) || '' } };
      },
    },
    {
      name: 'delegate_task', kind: 'agent', permission: null,
      description: 'Startet einen Sub-Agenten mit eigenem Kontext, der NUR LESEND arbeitet (Dateien finden, durchsuchen, lesen, Web-Recherche) und einen kompakten Bericht zurückgibt. Ideal, um große Codebasen zu erkunden oder mehrere Fragen zu klären, ohne den Hauptkontext zu füllen. Gib eine präzise, eigenständige Aufgabenbeschreibung mit.',
      schema: z.object({ description: z.string().describe('Kurztitel, 3–6 Wörter'), prompt: z.string().describe('Vollständige Aufgabe für den Sub-Agenten') }),
      async run(inp, ctx) {
        const report = await ctx.agent.runSubAgent(inp, ctx);
        return { text: report.text, display: { type: 'subagent', description: inp.description, steps: report.steps, model: report.model } };
      },
    },
  ];
}

module.exports = { tools, globToRegex, walk };
