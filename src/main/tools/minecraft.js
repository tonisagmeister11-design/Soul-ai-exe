'use strict';
// Minecraft itself as a reference book: every version since 1.7.10 with real names, the files of the game, what changed between
// two versions, and a guide that explains how things are done. The mod itself is always written by the brain.
const { z } = require('zod/v4');
const V = require('../java/versions');
const G = require('../java/guide');
const J = require('./java');
const P = require('../java/project');
const U = require('../java/upgrade');
const fs = require('fs');
const path = require('path');
const { trimOutput, trackBefore } = require('./files');

const isFile = (q) => /[/:]|\.(json|png|mcfunction|nbt|fsh|vsh|glsl)$/.test(q) || /^[a-z0-9]+(_[a-z0-9]+)+$/.test(q) || (/^[a-z][a-z0-9 ]+$/.test(q) && !/^[a-z]+\.[a-z]/.test(q));
const out = (text) => ({ text, display: { type: 'text', text: text.slice(0, 6000) } });
async function version(ctx, want) { if (want) return want; try { const p = await J.look(ctx); if (p.mc) return p.mc; } catch {} return ''; }
const loader = (ctx) => (v) => V.load(ctx.tools, v, { signal: ctx.signal, step: (label, state) => ctx.progress({ phase: 'step', label, state }), ask: (id, mb) => ctx.perms.require('web', { title: `Minecraft ${id} zum Nachschlagen laden`, detail: `Etwa ${mb} MB direkt von Mojang${V.OLD[id] ? ' und Forge' : ''}. Bleibt auf diesem PC, damit Soul Klassen und Spieldateien dieser Version lesen kann.`, grantKey: 'minecraft-nachschlagen' }) });

function showFiles(ix, q) {
  const l = ix.find(q); if (!l.length) return ''; const exact = l.filter((x) => x.exact), texts = exact.filter((x) => /\.(json|mcfunction|mcmeta|fsh|vsh|glsl|txt)$/.test(x.e.name)), L = [`Dateien aus Minecraft ${ix.version}:`, ...l.slice(0, exact.length > 3 ? 25 : 15).map((x) => '- ' + x.e.name)]; let room = 7000;
  for (const x of texts.slice(0, 6)) { let t = x.e.read().toString('utf8').trim(); if (t.length > 3200) t = t.slice(0, 3000) + '\n… gekürzt'; if (t.length > room) break; room -= t.length; L.push('', x.e.name, t); }
  const id = q.split('/').pop().replace(/\.\w+$/, '').replace(/^minecraft:/, '').replace(/\s+/g, '_'), tags = exact.length ? ix.tagsOf(id) : []; if (tags.length) L.push('', `${id} steht in den Tags: ${tags.slice(0, 40).join(', ')}`); return L.join('\n');
}
async function showClass(ix, query) {
  const raw = query.trim().replace(/^(import|class|new)\s+/, '').replace(/[;()]+$/g, '').replace(/#|::/g, '.').replace(/\(.*$/, ''), parts = raw.split('.'); let hit = ix.rank(ix.lookup(raw)), member = ''; if (!hit.length && parts.length > 1) { const l = ix.rank(ix.lookup(parts.slice(0, -1).join('.'))); if (l.length) { hit = l; member = parts.pop(); } }
  if (!hit.length) return J.missing(ix, raw); const d = ix.describe(hit[0], { filter: member }); if (!d) return ''; if (member && !d.found) return J.noMember(ix, hit[0], member); return trimOutput(d.text, 8500);
}

function tools() {
  return [
    {
      name: 'minecraft_guide', kind: 'code',
      description: 'Lehrbuch: wie etwas in Minecraft funktioniert und wie man es programmiert, für die neueste und für ältere Versionen (Fabric, NeoForge, Forge, Paper, Datenpakete). topic in Stichworten: "Block mit Inventar", "eigenes Wesen", "Erz in der Welt", "Mixin", "1.12.2". Immer zuerst hier nachsehen, bevor du Code schreibst.',
      schema: z.object({ topic: z.string().min(2).max(300), loader: z.enum(['fabric', 'neoforge', 'forge', 'paper', 'datapack']).optional(), version: z.string().optional() }),
      async run(inp, ctx) {
        let p = {}; try { p = await J.look(ctx); } catch {} const r = G.find(inp.topic, { loader: inp.loader || (['fabric', 'neoforge', 'forge', 'paper'].includes(p.kind) ? p.kind : ''), version: inp.version || p.mc || '', budget: 14000 });
        if (!r.length) return { text: `Dazu gibt es kein Kapitel. Vorhanden:\n${G.contents()}`, isError: true }; return out(`${r.map((c) => c.text).join('\n\n')}\n\nWeitere Kapitel: ${G.titles().filter((t) => !r.some((c) => c.title === t)).join(', ')}`);
      },
    },
    {
      name: 'minecraft_lookup', kind: 'code',
      description: 'Schlägt im echten Spiel nach, jede Version ab 1.7.10, auch ohne Projekt. query: Klasse oder Methode ("Item.use", "ServerLevel"), oder Datei des Spiels ("recipe/diamond_sword", "blockstates/oak_door", "diamond_ore" zeigt Modell, Beute, Rezept und Tags). compare_with: zweite Version, zeigt was sich an der Klasse geändert hat.',
      schema: z.object({ query: z.string().min(2).max(200), version: z.string().optional().describe('leer = Version des Projekts, sonst neueste'), compare_with: z.string().optional() }),
      async run(inp, ctx) {
        const load = loader(ctx), q = inp.query.trim(), ix = await load(await version(ctx, inp.version)); const head = `Minecraft ${ix.version} (Java ${ix.java})`;
        if (inp.compare_with) { const b = await load(inp.compare_with), up = require('../java/project').cmp(ix.version, b.version) <= 0, t = V.compare(up ? ix : b, up ? b : ix, q.replace(/\(.*$/, '')); return t ? out(trimOutput(t, 9000)) : { text: `${q} gibt es weder in ${ix.version} noch in ${b.version}. Ohne compare_with zeige ich ähnliche Namen.`, isError: true }; }
        const many = isFile(q) ? [q] : q.split(/[\s,;]+/).filter((x) => x.length > 1).slice(0, 4), parts = [];
        for (const one of many) { const t = isFile(one) ? showFiles(ix, one) || await showClass(ix, one) : await showClass(ix, one) || showFiles(ix, one); parts.push(t || `Zu „${one}“ gibt es nichts.`); } const text = parts.map((t) => trimOutput(t, Math.floor(9000 / parts.length))).join('\n\n');
        return parts.every((t) => /^Zu „.*gibt es nichts\.$/.test(t)) ? { text: `${head}: ${text}`, isError: true } : out(`${head}\n${text}`);
      },
    },
    {
      name: 'minecraft_upgrade', kind: 'build', mutating: true,
      description: 'Stellt das offene Mod- oder Plugin-Projekt auf eine andere Minecraft-Version um (leer = neueste, wird im Internet nachgesehen). Passt Baudateien, Importe und Ordner an und zeigt, was sich an genau den benutzten Klassen und Dateien geändert hat. Danach Code anpassen und mit java_build bauen. check_only: nur nachsehen, ob es etwas Neues gibt.',
      schema: z.object({ version: z.string().optional(), check_only: z.boolean().optional(), folder: z.string().optional() }),
      async run(inp, ctx) {
        const p = await J.look(ctx, inp.folder), want = inp.version && !/^(latest|neueste?|aktuell|newest)/i.test(inp.version) ? inp.version.trim() : undefined, step = (label, state) => ctx.progress({ phase: 'step', label, state });
        if (!['fabric', 'neoforge', 'paper'].includes(p.kind) || !p.mc) { const m = await P.minecraft(want, ctx.signal); return { text: `Die neueste Minecraft-Version ist ${m.latest}. ${p.kind === 'forge' ? 'Alte Forge-Projekte lassen sich nicht einfach umstellen: lege mit java_project ein neues an und übertrage die Klassen nacheinander, minecraft_lookup mit compare_with zeigt die Unterschiede.' : 'Hier ist kein Mod- oder Plugin-Projekt offen, das sich umstellen lässt.'}`, isError: !inp.check_only }; }
        step('Neueste Versionen suchen', 'on'); const v = await P.versions(p.kind, want, ctx.signal); step('Neueste Versionen suchen', 'done'); const files = U.buildFiles(p.dir, p.kind, v), list = Object.keys(files), same = P.cmp(v.mc, p.mc) === 0, wait = v.waiting ? ` Minecraft ${v.waiting} ist schon draußen, aber für ${P.LABEL[p.kind].split('-')[0]} ist ${v.mc} die neueste.` : '';
        if (same && !list.length) return out(`Das Projekt ist schon auf dem neuesten Stand: Minecraft ${v.mc}.${wait}`); const title = same ? `Lader und Bibliotheken für Minecraft ${v.mc} erneuern` : `Projekt von Minecraft ${p.mc} auf ${v.mc} umstellen`; if (inp.check_only) return out(`Möglich: ${title}.${wait}\nGeändert würden zuerst: ${list.join(', ')}`);
        let code = { moved: new Map(), text: '' }, forms = { renames: [], text: '' }; const src = U.walk(path.join(p.dir, 'src'), (f) => f.endsWith('.java')).map((f) => ({ f, rel: path.relative(p.dir, f).replace(/\\/g, '/'), text: fs.readFileSync(f, 'utf8') }));
        if (!same) { const load = loader(ctx), a = await load(p.mc), b = await load(v.mc); step('Beide Versionen vergleichen', 'on'); await new Promise((r) => setImmediate(r)); code = await U.compareCode(a, b, src); forms = U.compareFormats(a, b, p.dir); step('Beide Versionen vergleichen', 'done'); }
        for (const s of src) { let t = s.text; for (const [x, y] of code.moved) t = t.replace(new RegExp(`\\b${x.replace(/\./g, '\\.')}\\b`, 'g'), y); if (t !== s.text) files[s.rel] = t; }
        const root = path.join(p.dir, 'src', 'main', 'resources'), moves = []; for (const [from, to] of forms.renames) { const [side, , ...rest] = from.split('/'), goal = to.split('/').slice(2).join('/'); let ids = []; try { ids = fs.readdirSync(path.join(root, side)); } catch {} for (const id of ids) { const x = path.join(root, side, id, ...rest), y = path.join(root, side, id, goal); if (fs.existsSync(x) && !fs.existsSync(y)) moves.push([x, y]); } }
        if (ctx.perms.approvePlan) await ctx.perms.approvePlan({ title, detail: [...Object.keys(files), ...moves.map(([x, y]) => `${path.relative(p.dir, x)} → ${path.relative(p.dir, y)}`)].join('\n') }); await ctx.perms.checkPath(p.dir, 'write');
        for (const [rel, t] of Object.entries(files)) { const abs = path.join(p.dir, rel); await trackBefore(ctx, abs); fs.writeFileSync(abs, t); } for (const [x, y] of moves) { fs.mkdirSync(path.dirname(y), { recursive: true }); fs.renameSync(x, y); } require('../java/keep').forget(p.dir); ctx.perms.log({ type: 'minecraft-upgrade', path: p.dir, from: p.mc, to: v.mc });
        const yarn = /net\.fabricmc:yarn/.test(fs.existsSync(path.join(p.dir, 'build.gradle')) ? fs.readFileSync(path.join(p.dir, 'build.gradle'), 'utf8') : '') ? '\nDas Projekt benutzte die Yarn-Namen. Seit 26.1 gelten nur Mojangs Namen, die Klassen heißen also anders (World ist Level, PlayerEntity ist Player).' : '';
        return out(trimOutput([`${title}: erledigt für ${Object.keys(files).join(', ')}${moves.length ? `; verschoben: ${moves.map(([x, y]) => `${path.relative(root, x)} → ${path.relative(root, y)}`).join(', ')}` : ''}.${wait}${yarn}`, `Versionen: ${Object.entries(v).filter(([k]) => k !== 'waiting').map(([k, x]) => `${k} ${x}`).join(', ')}`, code.text && `\nDas ist an den benutzten Klassen anders, passe den Code an:\n${code.text}`, forms.text && `\nDateiformate, die sich geändert haben, passe deine Dateien an:\n${forms.text}`, !same && v.mc !== G.CHECKED && P.cmp(v.mc, G.CHECKED) > 0 ? `\nDas Lehrbuch ist für ${G.CHECKED} geprüft. Bei Namen zählt ab jetzt, was java_api zeigt.` : '', '\nAls Nächstes: java_build, Fehler beheben, bis es baut, dann mit task server prüfen.'].filter(Boolean).join('\n'), 14000));
      },
    },
  ];
}
module.exports = { tools, isFile };
