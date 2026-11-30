'use strict';
// 3D studio, vector designs, external image generation, Blender scripting and blueprints.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');
const { z } = require('zod/v4');
const { projectDir, safeName, killTree, trimOutput } = require('./files');

const vec3 = z.array(z.number()).length(3);
const SHAPES = ['box', 'rounded_box', 'sphere', 'hemisphere', 'cylinder', 'cone', 'torus', 'capsule', 'plane', 'ring', 'lathe', 'extrude', 'tube', 'icosahedron', 'octahedron', 'dodecahedron', 'tetrahedron', 'torus_knot'];
const TEXTURES = ['none', 'brushed_metal', 'carbon', 'grid', 'noise', 'panels', 'hex', 'stripes', 'circuit', 'wood', 'fabric'];

const MaterialSchema = z.object({
  id: z.string(), color: z.string().describe('Hex, z. B. "#1a1f2b"'),
  metalness: z.number().min(0).max(1).optional(), roughness: z.number().min(0).max(1).optional(),
  emissive: z.string().optional(), emissive_intensity: z.number().min(0).max(20).optional(),
  opacity: z.number().min(0).max(1).optional(), transmission: z.number().min(0).max(1).optional(),
  texture: z.enum(TEXTURES).optional(), texture_scale: z.number().optional(), flat_shading: z.boolean().optional(),
});
const PartSchema = z.object({
  name: z.string(), shape: z.enum(SHAPES),
  size: z.array(z.number()).optional().describe('box:[b,h,t] rounded_box:[b,h,t,radius] sphere/hemisphere/ico/octa/dodeca/tetra:[r] cylinder:[rOben,rUnten,h] cone:[r,h] torus:[r,rohr] torus_knot:[r,rohr] capsule:[r,länge] plane:[b,h] ring:[innen,außen] tube:[radius]'),
  position: vec3.optional(), rotation: vec3.optional().describe('Grad'), scale: vec3.optional(),
  material: z.string().describe('Material-id'), parent: z.string().optional().describe('Name eines übergeordneten Teils (Transformationen relativ dazu)'),
  points: z.array(z.array(z.number()).length(2)).optional().describe('lathe: [[radius,y],…] Profil; extrude: [[x,y],…] Umriss'),
  path: z.array(vec3).optional().describe('tube: Pfadpunkte'),
  depth: z.number().optional(), bevel: z.number().optional(), segments: z.number().int().min(3).max(256).optional(),
  repeat: z.object({ count: z.number().int().min(2).max(200), offset: vec3.optional(), rotate: vec3.optional().describe('Grad pro Schritt'), around: vec3.optional().describe('Drehzentrum für radiale Anordnung') }).optional(),
});
const ModelSpec = z.object({
  name: z.string(), description: z.string().optional(),
  units: z.string().optional().describe('Maßeinheit, Standard Meter'),
  materials: z.array(MaterialSchema).min(1),
  parts: z.array(PartSchema).min(1).max(600),
  lights: z.array(z.object({ type: z.enum(['point', 'spot', 'directional', 'ambient', 'hemisphere']), color: z.string().optional(), intensity: z.number().optional(), position: vec3.optional() })).optional(),
  animations: z.array(z.object({ part: z.string(), type: z.enum(['rotate', 'bob', 'pulse', 'blink']), axis: z.enum(['x', 'y', 'z']).optional(), speed: z.number().optional() })).optional(),
  background: z.string().optional(),
});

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

async function buildModel(ctx, inp, modelId, version) {
  const formats = inp.formats && inp.formats.length ? inp.formats : ['glb', 'obj', 'stl'];
  const spec = inp.spec;
  const result = await ctx.renderer('model3d:build', { toolId: ctx.toolId, modelId, version, spec, formats }, 10 * 60 * 1000);
  if (!result || result.error) throw new Error('3D-Aufbau fehlgeschlagen: ' + ((result && result.error) || 'keine Antwort'));
  const dir = path.join(projectDir(ctx), 'models', safeName(spec.name), 'v' + version);
  await ctx.perms.checkPath(dir, 'write');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, 'spec.json'), JSON.stringify(spec, null, 2));
  const files = [];
  for (const [fmt, data] of Object.entries(result.files || {})) {
    const buf = Buffer.isBuffer(data) ? data : typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
    const file = path.join(dir, `${safeName(spec.name).replace(/\s+/g, '_')}.${fmt}`);
    await fsp.writeFile(file, buf);
    const back = await fsp.readFile(file);
    const problem = verifyFile(fmt, back);
    files.push({ format: fmt, path: file, size: back.length, verified: !problem, problem });
  }
  if (result.preview) await fsp.writeFile(path.join(dir, 'preview.png'), Buffer.from(result.preview.split(',')[1], 'base64'));
  const reg = loadReg(ctx);
  reg[modelId] = reg[modelId] || { id: modelId, name: spec.name, versions: [] };
  reg[modelId].versions.push({ version, dir, files, stats: result.stats, ts: Date.now() });
  saveReg(ctx, reg);
  const p = ctx.projects.active(); if (p) ctx.projects.addArtifact(p.id, { kind: '3d', name: spec.name, path: dir });
  ctx.perms.log({ type: 'model3d', modelId, version, files: files.map((f) => f.path) });
  ctx.renderer('model3d:files', { toolId: ctx.toolId, files }).catch(() => {});
  const s = result.stats || {};
  return {
    text: `3D-Modell "${spec.name}" (ID ${modelId}, Version ${version}) erstellt: ${s.parts} Bauteile, ${s.vertices} Vertices, ${s.triangles} Dreiecke.\nDateien:\n${files.map((f) => `- ${f.format.toUpperCase()} ${f.path} (${f.size} B) ${f.verified ? '✓ geprüft' : '✗ ' + f.problem}`).join('\n')}`,
    display: { type: 'model3d', modelId, version, files, stats: s, name: spec.name },
  };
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
  if (process.platform !== 'win32') return 'blender';
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map((r) => path.join(r, 'Blender Foundation'));
  for (const r of roots) {
    try {
      const dirs = fs.readdirSync(r).filter((d) => /blender/i.test(d)).sort().reverse();
      for (const d of dirs) { const exe = path.join(r, d, 'blender.exe'); if (fs.existsSync(exe)) return exe; }
    } catch {}
  }
  const steam = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Blender\\blender.exe';
  return fs.existsSync(steam) ? steam : null;
}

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
      name: 'create_3d_model', kind: '3d', permission: 'files', eager: true,
      description: 'Erstellt ein echtes 3D-Modell aus Bauteilen (Primitive, Lathe-Profile, Extrusionen, Rohre, Wiederholungen) mit PBR-Materialien und prozeduralen Texturen. Es wird im Chat live aufgebaut, interaktiv angezeigt und als GLB/OBJ/STL exportiert und geprüft. Für detaillierte Modelle viele Bauteile (30–300) verwenden, Einheiten in Metern, Y ist oben, Modell auf dem Boden (y>=0) zentriert.',
      schema: z.object({ spec: ModelSpec, formats: z.array(z.enum(['glb', 'gltf', 'obj', 'stl'])).optional() }),
      async run(inp, ctx) {
        const modelId = 'm' + Date.now().toString(36);
        return buildModel(ctx, inp, modelId, 1);
      },
    },
    {
      name: 'update_3d_model', kind: '3d', permission: 'files', eager: true,
      description: 'Erstellt eine neue Version eines bestehenden 3D-Modells. Zuerst get_3d_model aufrufen, dann die vollständige geänderte Spezifikation übergeben.',
      schema: z.object({ model_id: z.string(), change_summary: z.string(), spec: ModelSpec, formats: z.array(z.enum(['glb', 'gltf', 'obj', 'stl'])).optional() }),
      async run(inp, ctx) {
        const reg = loadReg(ctx); const m = reg[inp.model_id];
        if (!m) throw new Error('Unbekannte Modell-ID. Verfügbar: ' + Object.keys(reg).join(', '));
        return buildModel(ctx, inp, inp.model_id, m.versions.length + 1);
      },
    },
    {
      name: 'get_3d_model', kind: '3d', permission: 'files',
      description: 'Liefert die Spezifikation (JSON) der neuesten (oder einer bestimmten) Version eines 3D-Modells, oder listet alle Modelle ohne model_id.',
      schema: z.object({ model_id: z.string().optional(), version: z.number().int().optional() }),
      async run(inp, ctx) {
        const reg = loadReg(ctx);
        if (!inp.model_id) return { text: Object.values(reg).map((m) => `${m.id}: ${m.name} (${m.versions.length} Versionen)`).join('\n') || 'Noch keine Modelle.' };
        const m = reg[inp.model_id]; if (!m) throw new Error('Unbekannte Modell-ID');
        const v = inp.version ? m.versions.find((x) => x.version === inp.version) : m.versions[m.versions.length - 1];
        const spec = await fsp.readFile(path.join(v.dir, 'spec.json'), 'utf8');
        return { text: `Modell ${m.id} "${m.name}" Version ${v.version}:\n${spec}` };
      },
    },
    {
      name: 'create_svg_design', kind: 'design', permission: 'files', eager: true,
      description: 'Erstellt eine Vektorgrafik (Logo, Icon, UI-Entwurf, Poster, Diagramm, Illustration) als vollständiges SVG. Wird im Chat angezeigt, gespeichert und kann als SVG/PNG exportiert werden. Hinweis: Das ist von Claude geschriebener Vektorcode, keine KI-Rasterbildgenerierung.',
      schema: z.object({ title: z.string(), width: z.number().int().min(16).max(8192), height: z.number().int().min(16).max(8192), svg: z.string() }),
      async run(inp, ctx) {
        const svg = sanitizeSvg(inp.svg);
        const file = path.join(projectDir(ctx), 'designs', safeName(inp.title).replace(/\s+/g, '_') + '.svg');
        await ctx.perms.checkPath(file, 'write');
        await fsp.mkdir(path.dirname(file), { recursive: true });
        await fsp.writeFile(file, svg, 'utf8');
        const p = ctx.projects.active(); if (p) ctx.projects.addArtifact(p.id, { kind: 'design', name: inp.title, path: file });
        return { text: `Design gespeichert: ${file}`, display: { type: 'design', title: inp.title, path: file, svg, width: inp.width, height: inp.height } };
      },
    },
    {
      name: 'generate_image', kind: 'design', permission: 'imageApi',
      description: 'Erzeugt ein fotorealistisches oder gemaltes Rasterbild über den externen Bilddienst (OpenAI Images), sofern der Nutzer einen OpenAI-Key hinterlegt hat. Claude selbst kann keine Rasterbilder erzeugen.',
      schema: z.object({ prompt: z.string(), size: z.enum(['1024x1024', '1536x1024', '1024x1536']).optional(), title: z.string().optional() }),
      async run(inp, ctx) {
        const key = ctx.store.getSecret('openai');
        if (!key) throw new Error('Kein OpenAI-API-Key hinterlegt. Der Nutzer kann ihn unter Einstellungen → Dienste eintragen. Alternativ create_svg_design für Vektorgrafiken verwenden.');
        await ctx.perms.require('imageApi', { title: 'Bild über OpenAI generieren', detail: inp.prompt.slice(0, 300), grantKey: 'imageapi' });
        ctx.progress({ phase: 'request', message: 'Anfrage an OpenAI Images gesendet' });
        const model = ctx.store.get().images.model || 'gpt-image-1';
        const res = await fetch('https://api.openai.com/v1/images/generations', {
          method: 'POST', signal: ctx.signal,
          headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, prompt: inp.prompt, size: inp.size || '1024x1024', n: 1 }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error('OpenAI Images Fehler ' + res.status + ': ' + ((j.error && j.error.message) || ''));
        const b64 = j.data && j.data[0] && j.data[0].b64_json;
        if (!b64) throw new Error('Keine Bilddaten erhalten');
        const file = path.join(projectDir(ctx), 'images', safeName(inp.title || inp.prompt.slice(0, 40)).replace(/\s+/g, '_') + '_' + Date.now().toString(36) + '.png');
        await fsp.mkdir(path.dirname(file), { recursive: true });
        await fsp.writeFile(file, Buffer.from(b64, 'base64'));
        ctx.perms.log({ type: 'image-generated', file, model });
        return { text: `Bild erzeugt (${model}) und gespeichert: ${file}`, display: { type: 'image', title: inp.title || 'Generiertes Bild', path: file, dataUrl: 'data:image/png;base64,' + b64, provider: 'OpenAI ' + model } };
      },
    },
    {
      name: 'blender_run_script', kind: '3d', permission: 'blender',
      description: 'Führt ein Blender-Python-Skript (bpy) im Hintergrundmodus der lokal installierten Blender-Version aus, z. B. für komplexe Modelle, Modifier, Rendering. Exportierte .glb-Dateien werden im Chat angezeigt. Setze output_file auf den Pfad, den das Skript exportiert.',
      schema: z.object({ script: z.string(), output_file: z.string().optional().describe('relativ zum Projekt, z. B. models/schiff.glb'), timeout_sec: z.number().int().max(1800).optional() }),
      async run(inp, ctx) {
        const exe = blenderPath();
        if (!exe) throw new Error('Blender wurde nicht gefunden. Bitte Blender von blender.org installieren (Standardpfad Program Files\\Blender Foundation).');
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
          const t = setTimeout(() => killTree(child), (inp.timeout_sec || 600) * 1000);
          ctx.signal.addEventListener('abort', () => killTree(child), { once: true });
          child.stdout.on('data', (d) => { log += d; ctx.progress({ phase: 'output', chunk: d.toString() }); });
          child.stderr.on('data', (d) => { log += d; });
          child.on('error', (e) => { clearTimeout(t); resolve({ code: -1, log: log + e.message }); });
          child.on('close', (code) => { clearTimeout(t); resolve({ code, log }); });
        });
        let display = { type: 'terminal', command: 'blender --background --python ' + path.basename(scriptFile), code: res.code, output: trimOutput(res.log, 8000) };
        if (out && fs.existsSync(out)) {
          const buf = await fsp.readFile(out);
          const fmt = path.extname(out).slice(1).toLowerCase();
          const problem = verifyFile(fmt, buf);
          display = { type: 'model-file', path: out, format: fmt, size: buf.length, verified: !problem, data: fmt === 'glb' ? buf.toString('base64') : null };
        }
        return { text: `Blender Exit-Code ${res.code}${out ? (fs.existsSync(out) ? `\nExport: ${out}` : '\nExport-Datei wurde NICHT erstellt.') : ''}\n${trimOutput(res.log, 10000)}`, display };
      },
    },
    {
      name: 'create_blueprint', kind: 'blueprint', permission: 'files', eager: true,
      description: 'Erstellt einen visuellen Projektbauplan: Ziel, Technologie, Architekturdiagramm (Knoten/Verbindungen), Entwicklungsphasen mit Aufgaben und Abhängigkeiten, Risiken. Wird im Chat aufgebaut und als JSON/Markdown im Projekt gespeichert.',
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
      name: 'update_blueprint', kind: 'blueprint', permission: 'files',
      description: 'Aktualisiert den Status von Aufgaben eines Bauplans (Fortschrittsverfolgung) und zeigt den aktualisierten Plan.',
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

module.exports = { tools, sanitizeSvg, verifyFile, blueprintMarkdown, ModelSpec };
