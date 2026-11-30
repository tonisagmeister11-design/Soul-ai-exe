'use strict';
// Model switching and long-term memory tools.
const { z } = require('zod/v4');
const models = require('../models');

function tools() {
  return [
    {
      name: 'switch_model', kind: 'model', permission: null,
      description: 'Wechselt das aktive Claude-Modell für alle folgenden Antworten (wirkt sofort, das Gespräch wird fortgesetzt). Akzeptiert Namen wie "Fable 5.2", "Sonnet 5.5", "Opus", "Haiku", eine exakte Modell-ID oder "most_capable"/"cheapest". Prüft die Verfügbarkeit über die Anthropic API. Nach Erfolg informierst du den Nutzer kurz (und bei teureren Modellen über die Kosten).',
      schema: z.object({ model: z.string(), make_default: z.boolean().optional().describe('auch als Standardmodell speichern'), reason: z.string().optional() }),
      async run(inp, ctx) {
        const q = inp.model === 'most_capable' ? 'leistungsstärkste' : inp.model === 'cheapest' ? 'günstigste' : inp.model;
        const r = models.resolve(q, ctx.catalog.availableIds());
        if (!r.id) {
          const avail = ctx.catalog.list().filter((m) => m.available !== false).map((m) => `${m.name} (${m.id})`).join(', ');
          throw new Error(`Modell "${inp.model}" nicht erkannt${r.suggestion ? ' – meintest du ' + models.prettyName(r.suggestion) + '?' : ''}. Verfügbar: ${avail}`);
        }
        ctx.progress({ phase: 'verify', message: 'Prüfe Verfügbarkeit von ' + models.prettyName(r.id) });
        const check = await ctx.catalog.verify(ctx.client(), r.id);
        if (!check.ok) throw new Error(`${models.prettyName(r.id)} (${r.id}) ist für diesen API-Key nicht verfügbar (${check.status || ''} ${check.message}).`);
        const before = ctx.store.activeModel();
        ctx.store.update({ claude: { activeModel: r.id, ...(inp.make_default ? { defaultModel: r.id } : {}) } });
        const p = models.pricing(r.id), pb = models.pricing(before);
        ctx.emit('model', { id: r.id, name: models.prettyName(r.id), previous: before });
        ctx.perms.log({ type: 'model-switch', from: before, to: r.id });
        const costNote = p ? `Preis: $${p.input} / $${p.output} pro 1 Mio. Input-/Output-Tokens${pb ? ` (vorher ${models.prettyName(before)}: $${pb.input} / $${pb.output})` : ''}.` : 'Preis unbekannt.';
        return {
          text: `Modell gewechselt: ${models.prettyName(before)} → ${check.name || models.prettyName(r.id)} (${r.id}). Verfügbarkeit über die API bestätigt. Ab der nächsten Antwort arbeitest du als dieses Modell.${inp.make_default ? ' Als Standard gespeichert.' : ''} ${costNote}${p && pb && p.output > pb.output * 1.5 ? ' Hinweis an den Nutzer: deutlich teurer als vorher.' : ''}`,
          display: { type: 'model-switch', from: before, to: r.id, name: check.name || models.prettyName(r.id), price: p },
        };
      },
    },
    {
      name: 'list_models', kind: 'model', permission: null,
      description: 'Listet die Claude-Modelle, die für den API-Key verfügbar sind (live von der Anthropic API), inkl. Preise.',
      schema: z.object({ refresh: z.boolean().optional() }),
      async run(inp, ctx) {
        if (inp.refresh || !ctx.catalog.availableIds().length) { try { await ctx.catalog.refresh(ctx.client()); } catch (e) { /* show cached */ } }
        const active = ctx.store.activeModel();
        return { text: ctx.catalog.list().map((m) => `${m.id === active ? '▶ ' : '  '}${m.name} – ${m.id}${m.available === false ? ' (nicht verfügbar)' : m.available ? ' (verfügbar)' : ''}${m.price ? ` – $${m.price.input}/$${m.price.output} pro 1M Tokens` : ''}${m.note ? ' – ' + m.note : ''}`).join('\n') };
      },
    },
    {
      name: 'memory_save', kind: 'memory', permission: null,
      description: 'Speichert eine dauerhafte Erinnerung (Fakten über den Nutzer, Vorlieben, Projektentscheidungen, wichtige Ergebnisse). Nur Wichtiges speichern, keine Passwörter oder Zugangsdaten.',
      schema: z.object({ content: z.string().min(3), type: z.enum(['fact', 'preference', 'project', 'note', 'task']).optional(), tags: z.array(z.string()).optional(), pinned: z.boolean().optional() }),
      async run(inp, ctx) {
        if (/(passwort|password|api[-_ ]?key|sk-ant-|token|pin\b|iban|kreditkarte)/i.test(inp.content)) throw new Error('Sensible Zugangsdaten werden nicht im Gedächtnis gespeichert.');
        const p = ctx.projects.active();
        const m = ctx.memory.add({ ...inp, project: p ? p.name : null });
        ctx.emit('memory', { action: 'add', item: m });
        return { text: 'Gespeichert (' + m.id + ').', display: { type: 'memory', action: 'gespeichert', content: m.content } };
      },
    },
    {
      name: 'memory_search', kind: 'memory', permission: null,
      description: 'Durchsucht das Langzeitgedächtnis (frühere Gespräche, Projekte, Vorlieben).',
      schema: z.object({ query: z.string(), limit: z.number().int().min(1).max(30).optional() }),
      async run(inp, ctx) {
        const found = ctx.memory.search(inp.query, inp.limit || 10);
        const convs = ctx.conversations.list().filter((c) => c.title.toLowerCase().includes(inp.query.toLowerCase())).slice(0, 5);
        const projects = ctx.projects.list().filter((p) => (p.name + ' ' + p.notes).toLowerCase().includes(inp.query.toLowerCase())).slice(0, 5);
        return { text: [found.length ? 'Erinnerungen:\n' + found.map((m) => `- [${m.id}] (${m.type}${m.project ? ', ' + m.project : ''}) ${m.content}`).join('\n') : 'Keine passenden Erinnerungen.', projects.length ? 'Projekte:\n' + projects.map((p) => `- ${p.name}: ${p.path}`).join('\n') : '', convs.length ? 'Gespräche:\n' + convs.map((c) => `- ${c.title} (${new Date(c.updated).toLocaleDateString('de-DE')})`).join('\n') : ''].filter(Boolean).join('\n\n') };
      },
    },
    {
      name: 'memory_forget', kind: 'memory', permission: null,
      description: 'Löscht eine Erinnerung anhand ihrer ID (wenn der Nutzer das wünscht oder sie veraltet ist).',
      schema: z.object({ id: z.string() }),
      async run(inp, ctx) {
        const ok = ctx.memory.remove(inp.id);
        ctx.emit('memory', { action: 'remove', id: inp.id });
        return { text: ok ? 'Erinnerung gelöscht.' : 'Nicht gefunden.' };
      },
    },
    {
      name: 'list_projects', kind: 'memory', permission: null,
      description: 'Listet alle bekannten SOUL-Projekte mit Pfad, Typ, Notizen und erstellten Ergebnissen.',
      schema: z.object({}),
      async run(inp, ctx) {
        const a = ctx.projects.active();
        return { text: ctx.projects.list().map((p) => `${a && a.id === p.id ? '▶ ' : '- '}${p.name} [${p.type}] ${p.path}${p.notes ? ' – ' + p.notes : ''}${p.artifacts && p.artifacts.length ? '\n    Ergebnisse: ' + p.artifacts.map((x) => x.kind + ':' + x.name).join(', ') : ''}`).join('\n') || 'Noch keine Projekte.' };
      },
    },
  ];
}
module.exports = { tools };
