'use strict';
// 3D models from the model's own code, vector designs, Blender scripting and project plans.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');
const { z } = require('zod/v4');
const { projectDir, safeName, killTree, ended, trimOutput, swap } = require('./files');

function registryFile(ctx) { return path.join(ctx.dataDir, 'models3d.json'); }
function loadReg(ctx) { try { return JSON.parse(fs.readFileSync(registryFile(ctx), 'utf8')); } catch { return {}; } }
function saveReg(ctx, reg) { fs.writeFileSync(registryFile(ctx), JSON.stringify(reg, null, 1)); }

function verifyFile(format, buf) {
  if (format === 'glb') {
    if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') return 'GLB-Header fehlt';
    if (buf.readUInt32LE(4) !== 2) return 'GLB-Version ist nicht 2';
    if (buf.readUInt32LE(8) !== buf.length) return 'GLB-Länge stimmt nicht';
    return null;
  }
  if (format === 'gltf') { try { const j = JSON.parse(buf.toString('utf8')); return j.asset && j.asset.version === '2.0' ? null : 'glTF-Asset fehlt'; } catch { return 'ungültiges JSON'; } }
  if (format === 'obj') return /^v\s+-?\d/m.test(buf.toString('utf8', 0, Math.min(buf.length, 200000))) && /^f\s+\d/m.test(buf.toString('utf8')) ? null : 'OBJ enthält keine Vertices/Flächen';
  if (format === 'stl') { if (buf.length < 84) return 'STL zu klein'; const n = buf.readUInt32LE(80); return buf.length === 84 + n * 50 ? null : 'STL-Länge stimmt nicht'; }
  return null;
}

/** What the measuring found out, in words a small model can act on. */
function fitText(fit) {
  if (!fit) return ''; const l = fit.loose || []; const same = new Map(); for (const x of l) same.set(x.text, (same.get(x.text) || 0) + 1);
  return `${fit.list ? '\nTeile:\n' + fit.list : ''}${fit.nothing ? `\nACHTUNG, unsichtbar, weil die Größe 0 ist: ${fit.nothing}. Die Zahlen in den Klammern stimmen nicht, korrigiere sie zuerst.` : ''}${l.length ? `\nACHTUNG: ${l.length} ${l.length === 1 ? 'Gruppe schwebt' : 'Gruppen schweben'} frei und ${l.length === 1 ? 'berührt' : 'berühren'} den Hauptkörper (${fit.main}) nicht: ${[...same].slice(0, 8).map(([t, n]) => (n > 1 ? `${n}-mal ` : '') + t).join('; ')}${same.size > 8 ? ' …' : ''}. Wenn das zusammengehört, ist das Modell noch falsch: ändere genau diese Positionen und sonst nichts, rufe model3d_code dafür mit model_id und edits auf.` : ''}${list(fit.buried, 'NICHT zu sehen, weil es im Inneren steckt. Soll es sichtbar sein, schiebe es genau so weit')}${list(fit.stacked, 'Mehrere gleiche Teile an genau derselben Stelle, sollten sie verteilt sein')}`;
}
/** What got lost while the model was being changed. Only counts parts, a new colour is no loss. */
function lostParts(before, now) {
  const sum = (c) => Object.values(c).reduce((a, b) => a + b, 0); if (!before || !now || sum(now) >= sum(before)) return '';
  const l = Object.entries(before).map(([k, v]) => [k, v - (now[k] || 0)]).filter(([, d]) => d > 0); return l.length ? `\nGegenüber der vorigen Version fehlen: ${l.slice(0, 6).map(([k, d]) => `${d}-mal ${k}`).join(', ')}${l.length > 6 ? ' …' : ''}. War das keine Absicht, füge sie mit edits wieder ein.` : '';
}
const list = (l, title) => (l && l.length ? `\n${title}: ${l.slice(0, 6).join('; ')}${l.length > 6 ? ' …' : ''}.` : '');

const draftFile = (ctx, name) => path.join(projectDir(ctx), 'models', name, 'entwurf.js');

/** Runs the model's own Three.js code in the isolated workshop window, saves and verifies the exported files. */
async function buildModel(ctx, inp, modelId, version) {
  const name = safeName(inp.name), formats = inp.formats && inp.formats.length ? inp.formats : ['glb', 'stl'];
  ctx.progress({ phase: 'build', message: 'Code wird ausgeführt' });
  const r = await ctx.workshop.model3d(inp.code, { formats, signal: ctx.signal }), draft = draftFile(ctx, name);
  if (r.error) { // the code is kept, so only the wrong passage has to be written again
    await ctx.perms.checkPath(draft, 'write'); await fsp.mkdir(path.dirname(draft), { recursive: true }); await fsp.writeFile(draft, inp.code, 'utf8');
    throw new Error(`Der 3D-Code läuft noch nicht: ${r.error}${r.line ? ` (Zeile ${r.line}: ${r.source || ''})` : ''}\nDein Code ist gespeichert, schreibe ihn nicht noch einmal. Rufe model3d_code mit name "${inp.name}"${inp.model_id ? `, model_id "${inp.model_id}"` : ''} und edits auf: old_text ist die falsche Stelle, new_text die richtige.`);
  }
  await fsp.rm(draft, { force: true });
  const dir = path.join(projectDir(ctx), 'models', name, 'v' + version);
  await ctx.perms.checkPath(dir, 'write'); await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, 'model.js'), inp.code, 'utf8');
  const files = [];
  for (const [fmt, b64] of Object.entries(r.files)) {
    const file = path.join(dir, `${name.replace(/\s+/g, '_')}.${fmt}`); await fsp.writeFile(file, Buffer.from(b64, 'base64'));
    const back = await fsp.readFile(file), problem = verifyFile(fmt, back); files.push({ format: fmt, path: file, size: back.length, verified: !problem, problem });
  }
  await fsp.writeFile(path.join(dir, 'preview.jpg'), Buffer.from(r.preview, 'base64'));
  const reg = loadReg(ctx); reg[modelId] = reg[modelId] || { id: modelId, name, versions: [] }; const last = reg[modelId].versions[reg[modelId].versions.length - 1], count = r.fit && r.fit.count;
  reg[modelId].versions.push({ version, dir, files, stats: r.stats, count, ts: Date.now() }); saveReg(ctx, reg);
  const p = ctx.projects.active(); if (p) ctx.projects.addArtifact(p.id, { kind: '3d', name, path: dir });
  ctx.perms.log({ type: 'model3d', modelId, version, files: files.map((f) => f.path) });
  const s = r.stats, text = `3D-Modell "${name}" (ID ${modelId}, Version ${version}): ${s.meshes} Teile, ${s.triangles} Dreiecke, Größe ${s.size.join(' × ')} m, Unterkante bei y=${s.minY}.${fitText(r.fit)}${lostParts(last && last.count, count)}${r.warnings.length ? '\nHinweise: ' + r.warnings.join('; ') : ''}\nDateien: ${files.map((f) => `${f.path} ${f.verified ? '(geprüft)' : '(FEHLER: ' + f.problem + ')'}`).join(', ')}\nDas Bild zeigt vorne, Seite, hinten und oben. Vergleiche es Teil für Teil mit dem echten Vorbild: Sitzt jedes Teil auf der richtigen Höhe und Seite, stimmt die Größe, fehlt etwas? Was nicht stimmt, verbesserst du mit model_id und edits, sonst bist du fertig.`;
  const { withImage } = require('./index');
  return { content: withImage(r.preview, text), text, display: { type: 'model3d', modelId, version, files, stats: s, name, code: inp.code.slice(0, 60000), preview: r.poster || 'data:image/jpeg;base64,' + r.preview } };
}

function sanitizeSvg(svg) {
  let s = String(svg);
  const start = s.indexOf('<svg'); if (start < 0) throw new Error('Kein <svg>-Element gefunden');
  s = s.slice(start, s.lastIndexOf('</svg>') + 6);
  s = s.replace(/<script[\s\S]*?<\/script\s*>/gi, '').replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*("|')\s*(javascript|https?|file):[^"']*\2/gi, '$1=$2#$2');
  if (!/xmlns=/.test(s.slice(0, 300))) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

function blenderPath() {
  if (process.platform !== 'win32') return require('./build').resolveCmd('blender');
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map((r) => path.join(r, 'Blender Foundation'));
  for (const r of roots) {
    try {
      const dirs = fs.readdirSync(r).filter((d) => /blender/i.test(d)).sort().reverse();
      for (const d of dirs) { const exe = path.join(r, d, 'blender.exe'); if (fs.existsSync(exe)) return exe; }
    } catch {}
  }
  const found = require('./build').resolveCmd('blender'); if (found) return found;
  const steam = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Blender\\blender.exe';
  return fs.existsSync(steam) ? steam : null;
}

/** Soul is only offered Blender when it is really there; looked up at most once a minute. */
let blenderSeen = { at: 0, ok: false };
function hasBlender() { if (Date.now() - blenderSeen.at > 60000) blenderSeen = { at: Date.now(), ok: !!blenderPath() }; return blenderSeen.ok; }

function blueprintMarkdown(b) {
  const out = [`# ${b.title}`, '', b.goal || '', ''];
  if (b.tech_stack && b.tech_stack.length) out.push('## Technologie', ...b.tech_stack.map((t) => `- ${t}`), '');
  if (b.architecture) {
    out.push('## Architektur', ...b.architecture.nodes.map((n) => `- **${n.label}** (${n.kind || 'Modul'})${n.detail ? ': ' + n.detail : ''}`), '');
    out.push('### Verbindungen', ...b.architecture.edges.map((e) => `- ${e.from} → ${e.to}${e.label ? ' (' + e.label + ')' : ''}`), '');
  }
  for (const ph of b.phases) {
    out.push(`## ${ph.name}`, ph.goal ? `_${ph.goal}_` : '', '');
    for (const t of ph.tasks) out.push(`- [${t.status === 'done' ? 'x' : ' '}] **${t.id}** ${t.title}${t.estimate ? ` (${t.estimate})` : ''}${t.depends_on && t.depends_on.length ? ` – abhängig von ${t.depends_on.join(', ')}` : ''}${t.detail ? `\n  ${t.detail}` : ''}`);
    out.push('');
  }
  if (b.risks && b.risks.length) out.push('## Risiken', ...b.risks.map((r) => `- ${r}`), '');
  return out.join('\n');
}

const BlueprintSchema = z.object({
  title: z.string(), goal: z.string().optional(), tech_stack: z.array(z.string()).optional(),
  architecture: z.object({
    nodes: z.array(z.object({ id: z.string(), label: z.string(), kind: z.string().optional(), detail: z.string().optional() })),
    edges: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().optional() })),
  }).optional(),
  phases: z.array(z.object({
    id: z.string(), name: z.string(), goal: z.string().optional(),
    tasks: z.array(z.object({ id: z.string(), title: z.string(), detail: z.string().optional(), estimate: z.string().optional(), depends_on: z.array(z.string()).optional(), status: z.enum(['todo', 'doing', 'done']).optional() })),
  })).min(1),
  risks: z.array(z.string()).optional(),
});

function tools() {
  return [
    {
      name: 'model3d_code', kind: '3d', eager: true, mutating: true,
      description: 'Baut ein 3D-Modell aus deinem eigenen JavaScript-Code mit Three.js, zeigt es dem Nutzer interaktiv und speichert GLB und STL. Im Code gibt es: THREE, scene (hier mit scene.add alles einfügen), RoundedBoxGeometry, ConvexGeometry, mergeGeometries, CSG(a, b, "subtract"|"union"|"intersect") für Aussparungen, canvasTexture(breite, höhe, (g) => {...}) für eigene Texturen, noise(x, y, z), random(). Einheit Meter, y ist oben, x rechts, z vorne, das Modell steht auf y = 0. Zylinder, Kegel und Kapseln stehen von selbst aufrecht (Kegelspitze oben) und werden nur gedreht, wenn sie liegen sollen; Kreise und Flächen schauen nach vorne. Beginne den Code mit deinem Bauplan als Kommentar: jedes Teil von unten nach oben mit Aufgabe, Unterkante, Oberkante und dem Teil, an dem es anliegt. Überlege bei jedem Teil, ob es beim echten Vorbild unten, in der Mitte oder oben sitzt. Daraus folgt die Lage: position.y = (Unterkante + Oberkante) / 2. Verbundene Teile überlappen sich leicht. Was seitlich sitzt, ist keine eigene Schicht: es liegt auf der Höhe seines Trägers und steckt mit der Innenkante darin. Baue zuerst die Grundform aus allen wichtigen Teilen in höchstens 100 Zeilen und sieh sie dir an, Details ergänzt du danach. Nutze Schleifen und MeshStandardMaterial. Du bekommst danach Bilder aus vier Richtungen. Zum Ändern und für Details nur edits schicken, nicht den ganzen Code.',
      schema: z.object({ name: z.string(), code: z.string().optional().describe('kompletter Code beim ersten Mal: Bauplan als Kommentar, dann nur das Modell, ohne import, Renderer, Kamera, Licht und Animation'), model_id: z.string().optional().describe('bestehendes Modell verbessern (neue Version)'), edits: z.array(z.object({ old_text: z.string(), new_text: z.string(), replace_all: z.boolean().optional() })).optional().describe('statt code: einzelne Stellen im gespeicherten Code ersetzen'), formats: z.array(z.enum(['glb', 'gltf', 'obj', 'stl'])).optional() }),
      async run(inp, ctx) {
        const reg = loadReg(ctx); if (inp.model_id && !reg[inp.model_id]) throw new Error('Unbekannte model_id. Vorhanden: ' + Object.keys(reg).filter((k) => !k.startsWith('__')).join(', '));
        const old = inp.model_id && reg[inp.model_id], edits = inp.edits || []; if (old) inp = { ...inp, name: old.name };
        if (!inp.code) {
          const last = old && old.versions[old.versions.length - 1], files = [draftFile(ctx, safeName(inp.name)), last && path.join(last.dir, 'model.js')].filter((f) => f && fs.existsSync(f));
          if (!edits.length || !files.length) throw new Error(files.length ? 'Es fehlt code oder edits.' : `Zu "${inp.name}" gibt es noch keinen Code. Schicke ihn vollständig in code.`);
          // The saved draft with the mistake comes first. If the edits do not fit there, they are meant for the last version that worked.
          let src = null, wrong = null; for (const f of files) { let t = await fsp.readFile(f, 'utf8'); try { edits.forEach((e, i) => { try { t = swap(t, e, 'old_text steht so nicht im Code, übernimm die Stelle genau.'); } catch (x) { throw new Error(`Änderung ${i + 1}: ${x.message} Es wurde nichts geändert.`); } }); src = t; break; } catch (x) { wrong ??= x; } }
          if (src === null) throw wrong;
          inp = { ...inp, code: src };
        }
        return buildModel(ctx, inp, inp.model_id || 'm' + Date.now().toString(36), inp.model_id ? reg[inp.model_id].versions.length + 1 : 1);
      },
    },
    {
      name: 'model3d_get', kind: '3d', acts: false,
      description: 'Holt den Code eines früheren 3D-Modells, um es zu ändern, oder listet alle Modelle.',
      schema: z.object({ model_id: z.string().optional(), version: z.number().int().optional() }),
      async run(inp, ctx) {
        const reg = loadReg(ctx); if (!inp.model_id) return { text: Object.values(reg).filter((m) => m.versions).map((m) => `${m.id}: ${m.name} (${m.versions.length} Versionen)`).join('\n') || 'Noch keine Modelle.' };
        const m = reg[inp.model_id]; if (!m) throw new Error('Unbekannte Modell-ID'); const v = inp.version ? m.versions.find((x) => x.version === inp.version) : m.versions[m.versions.length - 1]; if (!v) throw new Error('Diese Version gibt es nicht.');
        const f = ['model.js', 'spec.json'].map((n) => path.join(v.dir, n)).find((x) => fs.existsSync(x)); if (!f) throw new Error('Der Code dieser Version wurde gelöscht.');
        return { text: `Modell ${m.id} "${m.name}" Version ${v.version}:\n${await fsp.readFile(f, 'utf8')}\n\nZum Ändern: model3d_code mit model_id "${m.id}" und edits.` };
      },
    },
    {
      name: 'create_svg_design', kind: 'design', eager: true,
      description: 'Zeichnet eine Vektorgrafik (Logo, Icon, Illustration, Poster, Oberfläche) aus deinem eigenen SVG-Code, speichert sie und zeigt dir das Ergebnis als Bild.',
      schema: z.object({ title: z.string(), svg: z.string().describe('vollständiges <svg> mit viewBox') }),
      async run(inp, ctx) {
        let svg = sanitizeSvg(inp.svg);
        const file = path.join(projectDir(ctx), 'designs', safeName(inp.title).replace(/\s+/g, '_') + '.svg');
        await ctx.perms.checkPath(file, 'write');
        await fsp.mkdir(path.dirname(file), { recursive: true });
        const r = ctx.workshop ? await ctx.workshop.svgImage(svg).catch((e) => ({ error: e.message })) : null; if (r && r.clean) svg = r.clean;
        await fsp.writeFile(file, svg, 'utf8');
        const p = ctx.projects.active(); if (p) ctx.projects.addArtifact(p.id, { kind: 'design', name: inp.title, path: file });
        const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(svg) || [0, 1024, 1024];
        const display = { type: 'design', title: inp.title, path: file, svg, width: Math.round(+vb[1]), height: Math.round(+vb[2]) }, text = `Grafik gespeichert: ${file}. So sieht sie aus. Verbessere sie, wenn etwas nicht stimmt.`;
        if (r && r.error) throw new Error('Das SVG lässt sich nicht darstellen: ' + r.error);
        const { withImage } = require('./index'); return { content: r ? withImage(r.image, text) : text, text, display };
      },
    },
    {
      name: 'blender_run_script', kind: '3d', available: hasBlender,
      description: 'Führt dein eigenes Blender-Python-Skript (bpy) unsichtbar in Blender aus, für komplexe Modelle, Modifier und gerenderte Bilder. output_file = Datei, die das Skript erzeugt (z. B. models/schiff.glb oder render.png).',
      schema: z.object({ script: z.string(), output_file: z.string().optional().describe('relativ zum Projekt, z. B. models/schiff.glb'), timeout_sec: z.number().int().max(1800).optional() }),
      async run(inp, ctx) {
        const exe = blenderPath();
        if (!exe) throw new Error('Blender wurde nicht gefunden. Installiere es mit install_toolchain("blender") oder baue das Modell mit model3d_code.');
        await ctx.perms.require('blender', { title: 'Blender-Skript ausführen', detail: inp.script.slice(0, 1200), grantKey: 'blender' });
        const dir = path.join(projectDir(ctx), 'blender'); await fsp.mkdir(dir, { recursive: true });
        const scriptFile = path.join(dir, 'soul_' + Date.now().toString(36) + '.py');
        await fsp.writeFile(scriptFile, inp.script, 'utf8');
        const out = inp.output_file ? path.resolve(projectDir(ctx), inp.output_file) : null;
        if (out) { await ctx.perms.checkPath(out, 'write'); await fsp.mkdir(path.dirname(out), { recursive: true }); }
        ctx.progress({ phase: 'blender', message: 'Blender läuft im Hintergrund …' });
        const res = await new Promise((resolve) => {
          const child = spawn(exe, ['--background', '--factory-startup', '--python', scriptFile], { cwd: projectDir(ctx), windowsHide: true });
          let log = '';
          const t = setTimeout(() => { killTree(child); force(); }, (inp.timeout_sec || 600) * 1000);
          ctx.signal.addEventListener('abort', () => { killTree(child); force(); }, { once: true });
          child.stdout.on('data', (d) => { log += d; ctx.progress({ phase: 'output', chunk: d.toString() }); });
          child.stderr.on('data', (d) => { log += d; });
          child.on('error', (e) => { clearTimeout(t); resolve({ code: -1, log: log + e.message }); });
          const force = ended(child, (code) => { clearTimeout(t); resolve({ code, log }); });
        });
        let display = { type: 'terminal', command: 'blender --background --python ' + path.basename(scriptFile), code: res.code, output: trimOutput(res.log, 8000) };
        if (out && fs.existsSync(out)) {
          const buf = await fsp.readFile(out);
          const fmt = path.extname(out).slice(1).toLowerCase();
          const problem = verifyFile(fmt, buf);
          display = { type: 'model-file', path: out, format: fmt, size: buf.length, verified: !problem, data: fmt === 'glb' ? buf.toString('base64') : null };
        }
        if (out && fs.existsSync(out) && /\.(png|jpe?g|webp)$/i.test(out)) return require('./files').tools().find((t) => t.name === 'read_file').run({ path: out }, ctx);
        return { isError: res.code !== 0 || !!(out && !fs.existsSync(out)), text: `Blender Exit-Code ${res.code}${out ? (fs.existsSync(out) ? `\nExport: ${out}` : '\nExport-Datei wurde NICHT erstellt.') : ''}\n${trimOutput(res.log, 10000)}`, display };
      },
    },
    {
      name: 'create_blueprint', kind: 'blueprint', eager: true,
      description: 'Erstellt einen sichtbaren Projektplan mit Architektur, Phasen und Aufgaben. Für größere Projekte vor dem Programmieren.',
      schema: BlueprintSchema,
      async run(inp, ctx) {
        const id = 'bp_' + Date.now().toString(36);
        const bp = { id, ...inp, created: Date.now() };
        const dir = path.join(projectDir(ctx), 'blueprints');
        await ctx.perms.checkPath(dir, 'write');
        await fsp.mkdir(dir, { recursive: true });
        const base = path.join(dir, safeName(inp.title).replace(/\s+/g, '_'));
        await fsp.writeFile(base + '.json', JSON.stringify(bp, null, 2));
        await fsp.writeFile(base + '.md', blueprintMarkdown(bp));
        const reg = loadReg({ dataDir: ctx.dataDir });
        reg.__blueprints = reg.__blueprints || {}; reg.__blueprints[id] = base + '.json'; saveReg(ctx, reg);
        const p = ctx.projects.active(); if (p) ctx.projects.addArtifact(p.id, { kind: 'blueprint', name: inp.title, path: base + '.json' });
        const taskCount = inp.phases.reduce((n, ph) => n + ph.tasks.length, 0);
        return { text: `Bauplan "${inp.title}" (ID ${id}) erstellt: ${inp.phases.length} Phasen, ${taskCount} Aufgaben.\nGespeichert: ${base}.json / .md`, display: { type: 'blueprint', blueprint: bp, files: [base + '.json', base + '.md'] } };
      },
    },
    {
      name: 'update_blueprint', kind: 'blueprint',
      description: 'Aktualisiert den Status von Aufgaben eines Projektplans.',
      schema: z.object({ blueprint_id: z.string(), updates: z.array(z.object({ task_id: z.string(), status: z.enum(['todo', 'doing', 'done']) })) }),
      async run(inp, ctx) {
        const reg = loadReg(ctx); const file = reg.__blueprints && reg.__blueprints[inp.blueprint_id];
        if (!file || !fs.existsSync(file)) throw new Error('Bauplan nicht gefunden');
        const bp = JSON.parse(await fsp.readFile(file, 'utf8'));
        for (const u of inp.updates) for (const ph of bp.phases) for (const t of ph.tasks) if (t.id === u.task_id) t.status = u.status;
        await fsp.writeFile(file, JSON.stringify(bp, null, 2));
        await fsp.writeFile(file.replace(/\.json$/, '.md'), blueprintMarkdown(bp));
        const all = bp.phases.flatMap((p) => p.tasks); const done = all.filter((t) => t.status === 'done').length;
        return { text: `Bauplan aktualisiert: ${done}/${all.length} Aufgaben erledigt.`, display: { type: 'blueprint', blueprint: bp, files: [file] } };
      },
    },
  ];
}

module.exports = { lostParts, hasBlender, tools, sanitizeSvg, verifyFile, blueprintMarkdown };
