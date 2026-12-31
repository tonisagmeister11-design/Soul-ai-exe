'use strict';
const { z } = require('zod/v4');
function tools() {
  return [
    {
      name: 'knowledge_add', kind: 'memory',
      description: 'Macht einen Ordner oder eine Datei des Nutzers dauerhaft durchsuchbar (Texte, PDF, Word, Excel, Code; auch riesige Mengen). Danach mit knowledge_search fragen.',
      schema: z.object({ path: z.string() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path, 'read', ctx.projectDir()); const r = await ctx.knowledge.addPath(abs, { signal: ctx.signal, progress: ctx.progress }), s = ctx.knowledge.stats();
        ctx.perms.log({ type: 'knowledge', path: abs, files: r.files }); ctx.emit('knowledge', s);
        return { text: `Aufgenommen: ${r.files} Dateien (${(r.chars / 3.6 / 1000).toFixed(0)} Tausend Tokens), ${r.unchanged} unverändert, ${r.skipped} übersprungen (Bilder, Programme, unlesbar). Wissensspeicher insgesamt: ${s.docs} Dokumente, etwa ${(s.tokens / 1e6).toFixed(2)} Mio. Tokens.`, display: { type: 'knowledge', path: abs, ...r, total: s.tokens, docs: s.docs } };
      },
    },
    {
      name: 'knowledge_search', kind: 'memory', acts: false, description: 'Durchsucht die Dokumente im Wissensspeicher und liefert die passendsten Stellen mit Quelle.',
      schema: z.object({ query: z.string(), limit: z.number().int().min(1).max(15).optional() }),
      async run(inp, ctx) { const r = ctx.knowledge.search(inp.query, { limit: inp.limit || 6 }); return { text: r.length ? r.map((x, i) => `[${i + 1}] ${x.path} (Teil ${x.part + 1})\n${x.text}`).join('\n\n') : 'Keine passende Stelle gefunden. Andere Stichwörter probieren.', display: { type: 'search', mode: 'wissen', query: inp.query, count: r.length, items: r.map((x) => x.source + ': ' + x.text.slice(0, 120)) } }; },
    },
  ];
}
module.exports = { tools };
