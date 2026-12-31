'use strict';
// Tool packs and long-term memory.
const { z } = require('zod/v4');
const { PACKS, ORDER } = require('../agent/toolpacks');

const SENSITIVE = /(passwort|password|kennwort|api[-_ ]?key|token\b|\bpin\b|\btan\b|iban|kreditkarte|sozialversicherungsnummer)/i;

function tools() {
  return [
    {
      name: 'load_tools', kind: 'meta', acts: false,
      description: 'Lädt weitere Werkzeuge dazu, wenn dir für die Aufgabe etwas fehlt.',
      schema: z.object({ packs: z.array(z.enum(ORDER.filter((p) => p !== 'core' && !PACKS[p].hidden))).min(1) }),
      async run(inp, ctx) {
        for (const p of inp.packs) ctx.conv.packs.add(p);
        return { text: inp.packs.map((p) => `${p}: ${PACKS[p].tools.join(', ')}`).join('\n') + '\nDiese Werkzeuge stehen dir jetzt zur Verfügung.' };
      },
    },
    {
      name: 'memory_save', kind: 'memory', acts: false,
      description: 'Merkt sich dauerhaft etwas Wichtiges über den Nutzer oder ein Projekt (nie Passwörter).',
      schema: z.object({ content: z.string().min(3), type: z.enum(['fact', 'preference', 'project', 'note', 'task']).optional() }),
      async run(inp, ctx) {
        if (SENSITIVE.test(inp.content)) throw new Error('Zugangsdaten und sensible Nummern speichere ich nicht im Gedächtnis.');
        const p = ctx.projects.active(), m = ctx.memory.add({ ...inp, project: p ? p.name : null });
        ctx.emit('memory', { action: 'add', item: m });
        return { text: 'Gemerkt (' + m.id + ').', display: { type: 'memory', action: 'gemerkt', content: m.content } };
      },
    },
    {
      name: 'memory_search', kind: 'memory', acts: false,
      description: 'Durchsucht Erinnerungen, frühere Gespräche und Projekte.',
      schema: z.object({ query: z.string() }),
      async run(inp, ctx) {
        const q = inp.query.toLowerCase(), found = ctx.memory.search(inp.query, 12);
        const convs = ctx.conversations.list().filter((c) => c.title.toLowerCase().includes(q)).slice(0, 5), projects = ctx.projects.list().filter((p) => (p.name + ' ' + p.notes).toLowerCase().includes(q)).slice(0, 5);
        return { text: [found.length ? 'Erinnerungen:\n' + found.map((m) => `- [${m.id}] ${m.content}`).join('\n') : 'Keine passenden Erinnerungen.', projects.length ? 'Projekte:\n' + projects.map((p) => `- ${p.name}: ${p.path}`).join('\n') : '', convs.length ? 'Gespräche:\n' + convs.map((c) => `- ${c.title} (${new Date(c.updated).toLocaleDateString('de-DE')})`).join('\n') : ''].filter(Boolean).join('\n\n') };
      },
    },
    {
      name: 'memory_forget', kind: 'memory', acts: false, description: 'Löscht eine Erinnerung anhand ihrer ID.', schema: z.object({ id: z.string() }),
      async run(inp, ctx) { const ok = ctx.memory.remove(inp.id); ctx.emit('memory', { action: 'remove', id: inp.id }); return { text: ok ? 'Vergessen.' : 'Nicht gefunden.' }; },
    },
    {
      name: 'list_projects', kind: 'memory', acts: false, description: 'Listet alle bekannten Projekte mit Pfad und Ergebnissen.', schema: z.object({}),
      async run(_i, ctx) { const a = ctx.projects.active(); return { text: ctx.projects.list().slice(0, 40).map((p) => `${a && a.id === p.id ? '▶ ' : '- '}${p.name} [${p.type}] ${p.path}${p.notes ? ', ' + p.notes : ''}`).join('\n') || 'Noch keine Projekte.' }; },
    },
  ];
}
module.exports = { tools };
