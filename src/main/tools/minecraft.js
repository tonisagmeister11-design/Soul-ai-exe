'use strict';
// Minecraft itself as a reference book: every version since 1.7.10 with real names, the files of the game, what changed between
// two versions, and a guide that explains how things are done. The mod itself is always written by the brain.
const { z } = require('zod/v4');
const V = require('../java/versions');
const G = require('../java/guide');
const J = require('./java');
const { trimOutput } = require('./files');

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
  ];
}
module.exports = { tools, isFile };
