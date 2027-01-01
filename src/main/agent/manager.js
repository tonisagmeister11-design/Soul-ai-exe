'use strict';
// Background agents: each has its own role, own model, own conversation and own project, and runs in parallel to the chat.
const path = require('path');
const crypto = require('crypto');
const { runLoop, Cancelled } = require('./loop');
const { systemPrompt, contextBlock } = require('./prompt');
const { guessPacks, PACKS } = require('./toolpacks');
const { readJson, writeJsonAtomic } = require('../store');
const { minecraftFor } = require('../java/teach');

const MAX_ACTIVE = 12, MAX_KEEP = 60;
const FORBIDDEN = new Set(['agents_start', 'model_delete', 'switch_model', 'present_plan']); // agents do not start more agents or switch the user's brain

class AgentManager {
  constructor(ctx) {
    this.ctx = ctx; this.file = path.join(ctx.dataDir, 'agents.json');
    this.agents = new Map(); this.reports = new Map(); this.queue = [];
    for (const a of readJson(this.file, [])) { if (a.status === 'running' || a.status === 'waiting') a.status = a.every ? 'scheduled' : 'stopped'; this.agents.set(a.id, a); }
    this.timer = setInterval(() => this.tick(), 20000); if (this.timer.unref) this.timer.unref();
  }
  save() {
    const all = [...this.agents.values()].sort((a, b) => b.created - a.created).slice(0, MAX_KEEP);
    writeJsonAtomic(this.file, all.map(({ _run, ...a }) => ({ ...a, log: a.log.slice(-40) })));
  }
  view(a) { return { id: a.id, name: a.name, role: a.role, task: a.task, status: a.status, step: a.step, action: a.action, color: a.color, modelName: a.modelName, created: a.created, started: a.started, ended: a.ended, result: a.result, every: a.every, next: a.next, runs: a.runs, log: a.log.slice(-60), tokens: a.tokens || 0 }; }
  list() { return [...this.agents.values()].sort((a, b) => b.created - a.created).map((a) => this.view(a)); }
  changed(a) { this.ctx.emit('agents', { agent: this.view(a), active: this.activeCount() }); }
  activeCount() { return [...this.agents.values()].filter((a) => a.status === 'running').length; }
  brief() { return [...this.agents.values()].filter((a) => ['running', 'waiting', 'scheduled'].includes(a.status)).map((a) => `${a.name} (${a.status === 'running' ? 'arbeitet: ' + (a.action || '…') : a.status === 'scheduled' ? 'alle ' + a.every + ' min' : 'wartet'})`).join(', '); }
  find(q) { const s = String(q || '').toLowerCase().trim(); return this.agents.get(q) || [...this.agents.values()].reverse().find((a) => a.name.toLowerCase() === s) || [...this.agents.values()].reverse().find((a) => a.name.toLowerCase().includes(s)) || null; }

  start({ name, role, task, model, every, convId, projectId }) {
    if ([...this.agents.values()].filter((a) => ['running', 'waiting'].includes(a.status)).length >= MAX_ACTIVE) throw new Error(`Es arbeiten schon ${MAX_ACTIVE} Agenten. Bitte erst einige beenden.`);
    const profile = model ? this.ctx.profiles.find(model) : null;
    if (model && !profile && !/^(auto|standard|soul)$/i.test(model)) throw new Error(`Das Modell „${model}“ gibt es nicht. Vorhanden: ${this.ctx.profiles.list().map((m) => m.name).join(', ') || 'noch keine eigenen Modelle'}.`);
    const palette = ['#7df9ff', '#ffb86b', '#b388ff', '#69f0ae', '#ff7597', '#ffe66d', '#82b1ff', '#ff9e80'];
    const a = { id: 'ag_' + crypto.randomBytes(5).toString('hex'), name: String(name || role || 'Agent').slice(0, 40), role: String(role || '').slice(0, 1500), task: String(task || '').slice(0, 12000), profileId: profile ? profile.id : null, modelName: profile ? profile.name : 'Soul',
      status: 'waiting', step: 0, action: '', color: profile ? profile.color : palette[this.agents.size % palette.length], created: Date.now(), every: every ? Math.max(5, Math.round(every)) : null, runs: 0, log: [], result: '', convId: convId || null, projectId: projectId || null, inbox: [] };
    this.agents.set(a.id, a); this.changed(a); this.save(); this.pump(); return a;
  }
  pump() {
    const limit = Math.max(1, (this.ctx.store.get().brain.parallelAgents || 4) - 1);
    for (const a of this.agents.values()) { if (this.activeCount() >= limit) return; if (a.status === 'waiting') this.run(a); }
  }
  tick() { const now = Date.now(); for (const a of this.agents.values()) if (a.status === 'scheduled' && a.next && a.next <= now) { a.status = 'waiting'; this.changed(a); } this.pump(); }

  async run(a) {
    const { ctx } = this; const abort = new AbortController();
    a._run = { abort }; a.status = 'running'; a.started = Date.now(); a.ended = null; a.step = 0; a.action = 'startet'; a.runs++;
    const profile = a.profileId ? ctx.profiles.get(a.profileId) : null;
    const note = (kind, text) => { a.log.push({ t: Date.now(), kind, text: String(text).slice(0, 500) }); if (a.log.length > 400) a.log.splice(0, 100); };
    note('start', a.task); this.changed(a);
    const own = Object.create(ctx.projects); let projectId = a.projectId;
    own.active = () => (projectId ? ctx.projects.get(projectId) : null) || ctx.projects.active(); own.setActive = (id) => { projectId = a.projectId = id; return ctx.projects.get(id); };
    const settings = ctx.store.get();
    const role = [a.role, `Du bist der Hintergrund-Agent „${a.name}“ und arbeitest selbstständig an genau einer Aufgabe, während der Nutzer weiter mit Soul spricht. Stelle keine Rückfragen, triff vernünftige Entscheidungen. Lege für eigene Dateien ein eigenes Projekt an. Dein letzter Text ist dein Bericht an Soul: was du erledigt hast, wo die Ergebnisse liegen, was offen ist.`, profile && profile.instructions].filter(Boolean).join('\n');
    const packs = new Set([...guessPacks(a.task + ' ' + a.role).filter((p) => p !== 'agents' && p !== 'models'), ...((profile && profile.packs) || [])]);
    const allow = new Set(Object.values(PACKS).flatMap((p) => p.tools).filter((t) => !FORBIDDEN.has(t)));
    const conv = { id: a.id, messages: [], packs, system: systemPrompt(settings, { name: a.name, instructions: role }), usage: {}, todos: [] };
    const agentCtx = Object.assign(Object.create(ctx), { projects: own });
    conv.messages.push({ role: 'user', content: contextBlock(agentCtx, a.task, { skills: ctx.skills.suggest(a.task, profile), knowledge: ctx.knowledge.forPrompt(a.task, profile), minecraft: minecraftFor(a.task, { folder: (own.active() || {}).path, ctx: ctx.brains.ctxSize ? ctx.brains.ctxSize() : undefined }) }) + '\n\nDeine Aufgabe:\n' + a.task });
    let lastEmit = 0; const soft = () => { const n = Date.now(); if (n - lastEmit > 400) { lastEmit = n; this.changed(a); } };
    let text = '';
    const sink = {
      start: () => { a.step++; a.action = 'denkt nach'; text = ''; this.changed(a); }, progress: () => {}, reasoning: soft,
      text: (_m, d) => { text += d; a.action = 'schreibt'; soft(); }, toolPending: (_m, t) => { a.action = t.name; soft(); }, toolInput: () => {},
      toolStart: (_m, t) => { a.action = label(t); note('tool', a.action); this.changed(a); }, toolProgress: () => {},
      toolEnd: (_m, t) => { if (!t.ok) note('error', t.name + ': ' + t.text); if (t.display && ['preview', 'model3d', 'design', 'screenshot'].includes(t.display.type)) ctx.emit('agent-display', { agentId: a.id, name: a.name, toolId: t.id, tool: t.name, display: t.display }); this.changed(a); },
      end: () => { if (text.trim()) note('text', text.trim()); this.changed(a); }, save: () => {}, discard: () => {}, state: () => {}, notice: (_l, t) => note('info', t),
      usage: (u) => { a.tokens = (u.usage.input || 0) + (u.usage.output || 0); a.speed = u.speed; },
    };
    try {
      a.result = await runLoop({
        conv, registry: ctx.registry, signal: abort.signal, sink, allow, maxSteps: 90, share: 0.45, selfCheck: settings.brain.selfCheck, speed: () => a.speed,
        endpoint: () => ctx.brains.endpoint(profile, { background: true }), restart: () => ctx.brains.restart(profile),
        params: { temperature: profile ? profile.temperature : settings.brain.temperature, thinking: profile && profile.thinking !== 'auto' ? profile.thinking : settings.brain.thinking },
        halted: () => ctx.perms.halted, inbox: () => a.inbox.splice(0).map((m) => 'Nachricht von Soul: ' + m), log: (e) => ctx.perms.log({ type: 'tool', agent: a.name, ...e }),
        makeCtx: (c) => { const t = ctx.makeToolCtx({ ...c, toolId: c.id, conv, actor: a.id, actorName: a.name, projects: own, recordChange: () => {} }); return t; },
      });
      a.status = 'done'; note('done', a.result);
    } catch (e) {
      const cancelled = e instanceof Cancelled || abort.signal.aborted;
      a.status = cancelled ? 'stopped' : 'failed'; a.result = cancelled ? 'Angehalten.' : 'Fehler: ' + (e.message || e); note(cancelled ? 'info' : 'error', a.result);
    } finally {
      ctx.pcLock.release(a.id); if (ctx.browser) ctx.browser.closeFor(a.id);
      a.ended = Date.now(); a.action = ''; delete a._run;
      if (a.every && a.status !== 'stopped') { a.next = Date.now() + a.every * 60000; a.lastStatus = a.status; a.status = 'scheduled'; }
      this.changed(a); this.save();
      if (a.convId && !(abort.signal.aborted)) { const l = this.reports.get(a.convId) || []; l.push(`[Bericht von Agent „${a.name}“${a.status === 'failed' ? ' (fehlgeschlagen)' : ''}]\n${a.result || '(kein Text)'}`); this.reports.set(a.convId, l); }
      if (ctx.onAgentFinished) ctx.onAgentFinished(this.view(a), this.pendingFor(a.convId));
      this.pump();
    }
  }
  pendingFor(convId) { return [...this.agents.values()].filter((a) => a.convId === convId && !a.every && ['running', 'waiting'].includes(a.status)).length; }
  takeReports(convId) { const l = this.reports.get(convId) || []; this.reports.delete(convId); return l; }
  hasReports(convId) { return (this.reports.get(convId) || []).length > 0; }
  message(q, text) { const a = this.find(q); if (!a) throw new Error('Agent nicht gefunden: ' + q); if (a.status !== 'running') throw new Error(`${a.name} arbeitet gerade nicht (${a.status}).`); a.inbox.push(text); a.log.push({ t: Date.now(), kind: 'message', text }); this.changed(a); return a; }
  stop(q) { const a = this.find(q); if (!a) throw new Error('Agent nicht gefunden: ' + q); a.every = null; if (a._run) a._run.abort.abort(); else { a.status = 'stopped'; this.changed(a); } this.save(); return a; }
  stopAll() { for (const a of this.agents.values()) if (a._run) a._run.abort.abort(); else if (a.status === 'waiting') { a.status = 'stopped'; this.changed(a); } }
  remove(id) { const a = this.agents.get(id); if (!a) return; if (a._run) a._run.abort.abort(); this.agents.delete(id); this.save(); this.ctx.emit('agents', { removed: id, active: this.activeCount() }); }
  shutdown() { clearInterval(this.timer); this.save(); this.stopAll(); }
}
function label(t) { const i = t.input || {}; const d = i.path || i.command || i.url || i.query || i.target || i.name || i.title || i.pattern || ''; return t.name + (d ? ': ' + String(d).slice(0, 90) : ''); }

/** Mouse and keyboard can only serve one agent at a time. */
class PcLock {
  constructor() { this.owner = null; this.name = null; this.at = 0; }
  take(id, name) { if (this.owner && this.owner !== id && Date.now() - this.at < 90000) throw new Error(`Maus und Tastatur benutzt gerade „${this.name}“. Arbeite solange an etwas anderem weiter oder versuche es gleich noch einmal.`); this.owner = id; this.name = name; this.at = Date.now(); }
  release(id) { if (!id || this.owner === id) this.owner = null; }
}

module.exports = { AgentManager, PcLock };
