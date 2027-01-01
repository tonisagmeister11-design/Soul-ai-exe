'use strict';
// Background agents and the user's own models.
const { z } = require('zod/v4');
const catalog = require('../brain/catalog');
const { ORDER } = require('../agent/toolpacks');
const packs = z.array(z.enum(ORDER.filter((p) => p !== 'core')));

// An agent only repeats its work when the user asked for that, otherwise it would go on writing the same poem forever.
const REPEAT = /\balle\s+(?:\d+|paar|zwei|drei|vier|fünf|zehn|fünfzehn|zwanzig|dreißig|halbe)\b|\bjede[nrs]?\s+(?:\d+\s+)?(?:halbe\s+|viertel)?(?:minute|stunde|tag|morgen|abend|nacht|woche)|(?:täg|stünd|wöchent|minüt)lich|regelmäßig|ständig|dauernd|laufend|fortlaufend|immer wieder|wiederhol|überwach|im auge|beobacht|\bevery\b/i;
function wantsRepeat(conv) { return REPEAT.test(((conv && conv.ui) || []).filter((m) => m.role === 'user').slice(-3).map((m) => m.text || '').join('\n')); }

/** Small brains sometimes list the same job twice. Two agents with one name writing the same thing only slow each other down. */
function distinct(list) {
  const words = (t) => new Set(String(t || '').toLowerCase().match(/[\p{L}\p{N}.]{4,}/gu) || []), out = [];
  for (const a of list) { const mine = words(a.task); if (!out.some((b) => { if (String(a.name).trim().toLowerCase() !== String(b.name).trim().toLowerCase()) return false; const other = words(b.task), both = [...mine].filter((w) => other.has(w)).length; return both >= 0.6 * Math.min(mine.size, other.size); })) out.push(a); }
  return out;
}

function tools() {
  return [
    {
      name: 'agents_start', kind: 'agent',
      description: 'Startet einen oder mehrere Agenten, die parallel im Hintergrund arbeiten. Jeder bekommt Namen, Rolle und eine vollständige, eigenständige Aufgabe (er kennt dieses Gespräch nicht). Ihre Berichte kommen automatisch zu dir zurück, du musst nicht warten.',
      schema: z.object({ agents: z.array(z.object({
        name: z.string(), role: z.string().default('').describe('Wofür er zuständig ist, Fachgebiet, Stil'), task: z.string().describe('Genaue Aufgabe mit allen nötigen Angaben und dem gewünschten Ergebnis'),
        model: z.string().optional().describe('Name eines eigenen Modells des Nutzers, sonst weglassen'), every_minutes: z.number().optional().describe('Weglassen. Nur angeben, wenn der Nutzer ausdrücklich eine Wiederholung will, mindestens 5'),
      })).min(1).max(12) }),
      async run(inp, ctx) {
        if ((ctx.conv.autoRounds || 0) > 2) throw new Error('Seit der letzten Nachricht des Nutzers liefen schon mehrere Runden Agenten. Fasse jetzt die Ergebnisse zusammen und frage den Nutzer, ob es weitergehen soll.');
        const p = ctx.projects.active(), again = wantsRepeat(ctx.conv), own = ctx.profiles.list().length > 0; // without own models there is only Soul, whatever name was made up
        const made = distinct(inp.agents).map((a) => ctx.manager.start({ name: a.name, role: a.role, task: a.task, model: own ? a.model : undefined, every: again ? a.every_minutes : undefined, convId: ctx.conv.id, projectId: p ? p.id : null }));
        return { text: `${made.length} Agent${made.length > 1 ? 'en' : ''} gestartet: ${made.map((a) => `${a.name} (${a.id}, Modell ${a.modelName}${a.every ? ', alle ' + a.every + ' Minuten' : ''})`).join('; ')}. Sage dem Nutzer kurz, wer was macht. Die Berichte kommen von selbst.`, display: { type: 'agents', agents: made.map((a) => ({ id: a.id, name: a.name, role: a.role, color: a.color, modelName: a.modelName, every: a.every })) } };
      },
    },
    {
      name: 'agents_status', kind: 'agent', acts: false, description: 'Zeigt, was die Agenten gerade tun, und ihre Ergebnisse.', schema: z.object({ name: z.string().optional() }),
      async run(inp, ctx) {
        const list = inp.name ? [ctx.manager.find(inp.name)].filter(Boolean).map((a) => ctx.manager.view(a)) : ctx.manager.list().slice(0, 15);
        return { text: list.map((a) => `${a.name} [${a.status}] Schritt ${a.step}${a.action ? ', ' + a.action : ''}${a.result ? '\n  Ergebnis: ' + a.result.slice(0, inp.name ? 6000 : 300) : ''}${inp.name ? '\n  Verlauf: ' + a.log.slice(-12).map((l) => l.text.slice(0, 120)).join(' | ') : ''}`).join('\n') || 'Es gibt noch keine Agenten.' };
      },
    },
    { name: 'agent_message', kind: 'agent', description: 'Schickt einem laufenden Agenten eine Anweisung oder Information.', schema: z.object({ name: z.string(), message: z.string() }), async run(inp, ctx) { const a = ctx.manager.message(inp.name, inp.message); return { text: 'Nachricht an ' + a.name + ' übergeben.' }; } },
    { name: 'agent_stop', kind: 'agent', description: 'Hält einen Agenten an (name) oder alle (name = "alle"). Beendet auch wiederkehrende Aufgaben.', schema: z.object({ name: z.string() }), async run(inp, ctx) { if (/^(alle|all)$/i.test(inp.name)) { for (const a of ctx.manager.list()) if (['running', 'waiting', 'scheduled'].includes(a.status)) ctx.manager.stop(a.id); return { text: 'Alle Agenten angehalten.' }; } const a = ctx.manager.stop(inp.name); return { text: a.name + ' angehalten.' }; } },
    {
      name: 'model_create', kind: 'model',
      description: 'Erstellt oder ändert ein eigenes Modell des Nutzers: eine Spezialisierung mit eigener Rolle, eigenem Wissen, Skills und Werkzeugen, die im Chat oder von Agenten benutzt werden kann.',
      schema: z.object({
        name: z.string(), instructions: z.string().describe('Ausführlich: Fachgebiet, Arbeitsweise, Stil, Regeln, Qualitätsmaßstab'),
        base: z.enum(['auto', ...catalog.BASES.map((b) => b.id)]).optional().describe('Basis-Gehirn, normal auto'), temperature: z.number().min(0).max(1.5).optional().describe('0.2 genau bis 1.0 kreativ'),
        thinking: z.enum(['auto', 'off', 'short', 'normal', 'deep', 'max']).optional(), tool_packs: packs.optional(), skills: z.array(z.string()).optional().describe('Skill-IDs aus skill_search'), knowledge_folders: z.array(z.string()).optional().describe('Ordner oder Dateien, die es kennen soll'),
      }),
      async run(inp, ctx) {
        const skills = (inp.skills || []).filter((s) => ctx.skills.get(s)); const folders = [];
        for (const f of inp.knowledge_folders || []) { const abs = await ctx.perms.checkPath(f, 'read', ctx.projectDir()); await ctx.knowledge.addPath(abs, { signal: ctx.signal, progress: ctx.progress }); folders.push(abs); }
        const m = ctx.profiles.upsert({ name: inp.name, instructions: inp.instructions, base: inp.base, temperature: inp.temperature, thinking: inp.thinking, packs: inp.tool_packs, skills, knowledge: folders });
        ctx.emit('models', { action: 'saved', model: m });
        return { text: `Eigenes Modell „${m.name}“ gespeichert (Basis ${m.base}, ${skills.length} Skills, ${folders.length} Wissensquellen). Es kann jetzt mit switch_model im Chat oder über agents_start im Hintergrund arbeiten.`, display: { type: 'own-model', model: m } };
      },
    },
    { name: 'model_list', kind: 'model', acts: false, description: 'Listet eigene Modelle und die Basis-Gehirne dieses PCs.', schema: z.object({}), async run(_i, ctx) {
      const hw = await ctx.engine.hardware(), st = ctx.brains.status();
      return { text: `Aktiv: ${st.name}\nEigene Modelle:\n${ctx.profiles.list().map((m) => `- ${m.name} (Basis ${m.base}): ${m.instructions.slice(0, 120)}`).join('\n') || '- noch keine'}\nBasis-Gehirne:\n${catalog.BASES.map((b) => `- ${b.name} = ${b.engine}${ctx.engine.installed(b.id) ? ' [installiert]' : ` [${(catalog.totalBytes(b) / 1e9).toFixed(1)} GB Download]`}${catalog.fits(b, hw) ? '' : ' [zu groß für diesen PC]'}`).join('\n')}` };
    } },
    { name: 'model_delete', kind: 'model', description: 'Löscht ein eigenes Modell des Nutzers.', schema: z.object({ name: z.string() }), async run(inp, ctx) {
      const m = ctx.profiles.find(inp.name); if (!m) throw new Error('Dieses Modell gibt es nicht.');
      if (!(await ctx.perms.confirm({ title: 'Eigenes Modell löschen', detail: m.name, critical: true }))) throw new Error('Vom Nutzer abgelehnt.');
      ctx.profiles.remove(m.id); if (ctx.store.get().brain.activeModel === m.id) ctx.store.update({ brain: { activeModel: null } }); ctx.emit('models', { action: 'removed', id: m.id }); return { text: m.name + ' gelöscht.' };
    } },
    {
      name: 'switch_model', kind: 'model',
      description: 'Wechselt, wer im Chat antwortet: ein eigenes Modell, "soul" für das normale Soul, oder ein anderes Basis-Gehirn wie "Soul Plus" oder "das stärkste". Soul Ultra gibt es mit und ohne Heretic: "Heretic an", "Heretic aus".',
      schema: z.object({ model: z.string() }),
      async run(inp, ctx) {
        const q = inp.model.trim(), own = ctx.profiles.find(q);
        if (own) { ctx.store.update({ brain: { activeModel: own.id } }); ctx.emit('brain-state', { state: 'selected', ...ctx.brains.status() }); return { text: `Ab der nächsten Nachricht antwortet „${own.name}“.`, display: { type: 'model-switch', name: own.name } }; }
        if (/^(soul|standard|normal)$/i.test(q)) { ctx.store.update({ brain: { activeModel: null } }); ctx.emit('brain-state', { state: 'selected', ...ctx.brains.status() }); return { text: 'Ab der nächsten Nachricht antwortet wieder das normale Soul.', display: { type: 'model-switch', name: 'Soul' } }; }
        const off = /heretic/i.test(q) && /\b(aus|ohne|off|weg)\b/i.test(q), now = ctx.brains.mainBase(), id = off ? (catalog.twin(now) ? 'soul-ultra-2' : 'auto') : catalog.resolve(q, await ctx.engine.hardware(), (x) => ctx.engine.installed(x)); if (!id) throw new Error('Das kenne ich nicht. Mit model_list siehst du alle Modelle.');
        if (id === 'auto') { ctx.store.update({ brain: { base: id, heretic: false } }); ctx.emit('brain-state', { state: 'selected', ...ctx.brains.status() }); return { text: `Heretic ist aus. Ab der nächsten Nachricht denkt ${ctx.brains.label(null)}.`, display: { type: 'model-switch', name: ctx.brains.label(null) } }; }
        const b = catalog.get(id); if (!ctx.engine.installed(id)) throw new Error(`${b.name} ist noch nicht auf diesem PC (${(catalog.totalBytes(b) / 1e9).toFixed(1)} GB). Der Nutzer kann es unter „Gehirn“ herunterladen.`);
        ctx.store.update({ brain: catalog.twin(id) ? { base: id, heretic: !!b.special } : { base: id } }); ctx.emit('brain-state', { state: 'selected', ...ctx.brains.status() });
        return { text: `Gehirn gewechselt zu ${b.name} (${b.engine}). Es wird mit der nächsten Nachricht geladen.`, display: { type: 'model-switch', name: b.name } };
      },
    },
  ];
}
module.exports = { wantsRepeat, distinct, tools };
