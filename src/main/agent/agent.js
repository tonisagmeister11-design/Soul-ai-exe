'use strict';
// Main chat agent: owns the visible conversation, turns loop events into UI events and tracks file changes for "undo".
const { runLoop, Cancelled, toolDefs, asSent } = require('./loop');
const { chat } = require('../brain/client');
const { thinkingBudget, thinkingParams } = require('../brain/thinking');
const { systemPrompt, contextBlock, justAsking } = require('./prompt');
const { guessPacks, BASE } = require('./toolpacks');
const H = require('./history');

class Agent {
  constructor(ctx) { this.ctx = ctx; this.abort = null; this.busy = false; this.speed = 0; }
  emit(type, data) { this.ctx.emit('agent', { type, ...data }); }
  cancel() { if (this.abort) this.abort.abort(); }

  /** Lets the engine read the instructions, tools and the conversation so far ahead of time; the next answer then only has to process the new message. */
  async warm(ep, profile) {
    if (this.warming) this.warming.ctl.abort();
    const c = this.ctx.conv, past = (c && c.messages && c.messages.length && c.format === 2 && c.messages) || [], packs = new Set([...BASE, ...((c && c.packs) || []), ...((profile && profile.packs) || [])]);
    const system = (c && c.system && c.profileId === (profile ? profile.id : null) && c.system) || systemPrompt(this.ctx.store.get(), profile);
    const chosen = this.ctx.store.get().brain.thinking, setting = profile && profile.thinking !== 'auto' ? profile.thinking : chosen; // the same level as the next turn, otherwise reading ahead would be in vain
    const own = this.warming = { ctl: new AbortController(), conv: c, packs, system, sink: null }, t0 = Date.now(); let over; own.done = new Promise((r) => { over = r; });
    try { const r = await chat(ep, { messages: [{ role: 'system', content: system }, ...asSent(past), { role: 'user', content: 'Hallo' }], tools: toolDefs(this.ctx.registry, packs), max_tokens: 1, cache_prompt: true, ...thinkingParams(ep, setting, thinkingBudget(setting, this.speed, ep.fast)) }, { signal: own.ctl.signal, on: { progress: (p) => { if (own.sink) own.sink.progress(p); } } }); this.ctx.emit('brain-state', { state: 'warm', ms: Date.now() - t0, tokens: r.usage && r.usage.prompt_tokens }); return r; } finally { if (this.warming === own) this.warming = null; over(); }
  }
  /**
   * A message arrives while Soul is still reading ahead. If it is reading exactly what this turn needs, let it finish: the
   * engine would otherwise throw the work away and start from the beginning. Anything else is stopped at once.
   */
  async joinWarm(conv, packs, sink) {
    const w = this.warming; if (!w) return false;
    if (w.conv !== conv || w.system !== conv.system || [...packs].some((p) => !w.packs.has(p))) { w.ctl.abort(); return false; }
    w.sink = sink; const stop = () => w.ctl.abort(); this.abort.signal.addEventListener('abort', stop, { once: true });
    await w.done; this.abort.signal.removeEventListener('abort', stop); return true;
  }

  /** One user turn. attachments: [{kind:'image',mediaType,data,name} | {kind:'text',name,text}] · opts: { planMode, auto } */
  async send(conv, userText, attachments = [], opts = {}) {
    if (this.busy) throw new Error('Soul arbeitet bereits an einer Aufgabe.');
    this.busy = true; this.abort = new AbortController(); this.conv = conv;
    const { store, conversations, brains } = this.ctx;
    try {
      this.ctx.perms.assertRunning();
      H.migrate(conv);
      conv.autoRounds = opts.auto ? (conv.autoRounds || 0) + 1 : 0; // turns started by agent reports since the user last wrote
      const profile = brains.activeProfile();
      if (!conv.system || conv.profileId !== (profile ? profile.id : null)) { conv.system = systemPrompt(store.get(), profile); conv.profileId = profile ? profile.id : null; conv.lastContextTokens = 0; }
      const packs = new Set([...BASE, ...(conv.packs || [])]);
      if (!justAsking(userText)) for (const p of guessPacks(userText)) packs.add(p); // new tools mean reading everything again: not for a question that only mentions Python
      for (const p of (profile && profile.packs) || []) packs.add(p);
      if (opts.planMode) packs.add('plan'); else packs.delete('plan');
      this.repairDangling(conv);
      conv.planMode = !!opts.planMode; conv.planApproved = false;
      this.turnId = 't' + Date.now().toString(36); this.turnChanges = new Map();

      const q = opts.auto ? '' : userText;
      const block = contextBlock(this.ctx, q, { planMode: conv.planMode, skills: this.ctx.skills.suggest(q, profile), knowledge: this.ctx.knowledge.forPrompt(q, profile), agents: this.ctx.manager.brief() });
      const text = [block, ...attachments.filter((a) => a.kind === 'text').map((a) => `<datei name="${a.name}">\n${a.text}\n</datei>`), userText].join('\n\n');
      const images = attachments.filter((a) => a.kind === 'image');
      conv.messages.push({ role: 'user', content: images.length ? [...images.map((a) => ({ type: 'image_url', image_url: { url: `data:${a.mediaType};base64,${a.data}` } })), { type: 'text', text }] : text });
      if (opts.auto) conv.ui.push({ role: 'system', text: opts.label || 'Agenten haben berichtet.', ts: Date.now() });
      else {
        conv.ui.push({ role: 'user', text: userText, attachments: attachments.map((a) => ({ name: a.name, kind: a.kind })), ts: Date.now() });
        if (conv.title === 'Neue Unterhaltung') conv.title = userText.replace(/\s+/g, ' ').slice(0, 60);
      }
      conv.packs = [...packs]; conversations.save(conv);
      this.emit('turn_start', { convId: conv.id, auto: !!opts.auto });
      const s = store.get();
      const live = { ...conv, packs }, sink = this.sink(conv, profile);
      try {
        await this.joinWarm(conv, packs, sink);
        await runLoop({
          conv: live, registry: this.ctx.registry, signal: this.abort.signal, sink,
          endpoint: () => brains.endpoint(profile), restart: () => brains.restart(profile), speed: () => this.speed,
          params: { temperature: profile ? profile.temperature : s.brain.temperature, thinking: profile && profile.thinking !== 'auto' ? profile.thinking : s.brain.thinking },
          selfCheck: s.brain.selfCheck, share: this.ctx.manager.activeCount() ? 0.55 : 0.82,
          halted: () => this.ctx.perms.halted, inbox: () => this.ctx.manager.takeReports(conv.id),
          log: (e) => this.ctx.perms.log({ type: 'tool', ...e }),
          makeCtx: (c) => this.ctx.makeToolCtx({ ...c, toolId: c.id, conv: live, actor: 'main', recordChange: (x) => this.recordChange(x) }),
        });
      } finally { Object.assign(conv, live, { packs: [...packs], planMode: false }); H.settle(conv.messages, !this.speed || this.speed < 15); conv.lastContextTokens = H.estimate(conv.messages) + 3500; conv.lastCount = conv.messages.length; }
      this.finishChanges(conv);
      this.emit('turn_end', { convId: conv.id, ok: true });
    } catch (e) {
      const cancelled = e instanceof Cancelled || (e && e.name === 'AbortError') || (this.abort && this.abort.signal.aborted);
      const msg = cancelled ? 'Aufgabe abgebrochen.' : describeError(e);
      this.finishChanges(conv);
      conv.ui.push({ role: 'system', text: msg, error: !cancelled, ts: Date.now() });
      this.emit('turn_end', { convId: conv.id, ok: false, cancelled, error: msg, code: e && e.code });
    } finally {
      this.busy = false; this.abort = null; conversations.save(conv);
      if (this.ctx.onTurnFinished) this.ctx.onTurnFinished(conv);
    }
  }

  sink(conv, profile) {
    const E = (t, d) => this.emit(t, d); let ui = null, cur = null; const label = this.ctx.brains.label(profile);
    const save = () => { if (!ui || ui.saved) return; ui.segments = ui.segments.filter((s) => s.type !== 'text' || s.text.trim()); if (!ui.segments.length) return; ui.saved = true; conv.ui.push(ui); this.ctx.conversations.save(conv); };
    this._flush = save;
    return {
      start: ({ msgId }) => { ui = { role: 'assistant', id: msgId, model: label, segments: [], ts: Date.now() }; cur = null; E('assistant_start', { msgId, modelName: label }); E('state', { state: 'thinking' }); },
      progress: (p) => E('prompt_progress', p),
      reasoning: (msgId, delta) => { if (!cur || cur.type !== 'thinking') { cur = { type: 'thinking', text: '' }; ui.segments.push(cur); E('state', { state: 'thinking' }); } cur.text += delta; E('thinking', { msgId, delta }); },
      text: (msgId, delta) => { if (!cur || cur.type !== 'text') { cur = { type: 'text', text: '' }; ui.segments.push(cur); E('state', { state: 'speaking' }); } cur.text += delta; E('text', { msgId, delta }); },
      toolPending: (msgId, t) => { cur = null; E('state', { state: 'working' }); E('tool_pending', { msgId, toolId: t.id, name: t.name, kind: this.ctx.registry.kind(t.name) }); },
      toolInput: (msgId, t) => { t.prev = this._prev = this._prev && this._prev.id === t.id ? this._prev : { id: t.id, lastLen: {} }; E('tool_input', { msgId, toolId: t.id, name: t.name, preview: inputPreview(t.prev, t.input) }); },
      toolStart: (msgId, t) => { E('tool_start', { msgId, toolId: t.id, name: t.name, kind: t.kind, input: summarizeInput(t.input) }); E('state', { state: 'working', tool: t.name, kind: t.kind }); },
      toolProgress: (id, d) => E('tool_progress', { toolId: id, ...d }),
      toolEnd: (msgId, t) => { E('tool_end', { msgId, toolId: t.id, name: t.name, kind: t.kind, ok: t.ok, ms: t.ms, text: String(t.text).slice(0, 4000), display: t.display }); ui.segments.push({ type: 'tool', toolId: t.id, name: t.name, kind: t.kind, ok: t.ok, text: String(t.text).slice(0, 2000), display: compactDisplay(t.display) }); },
      end: (msgId, reason) => { E('assistant_end', { msgId, stopReason: reason }); if (reason !== 'tool_calls') save(); },
      save, discard: (msgId) => { ui = null; E('assistant_discard', { msgId }); },
      state: (state) => E('state', { state }), notice: (level, text) => E('notice', { level, text }),
      usage: (u) => { if (u.speed) this.speed = this.speed ? this.speed * 0.6 + u.speed * 0.4 : u.speed; E('usage', u); },
    };
  }

  recordChange(c) { if (this.turnChanges && !this.turnChanges.has(c.path)) this.turnChanges.set(c.path, c); }
  finishChanges(conv) {
    if (this._flush) this._flush();
    if (!this.turnChanges || !this.turnChanges.size) return;
    const files = [...this.turnChanges.values()];
    conv.changeSets = conv.changeSets || {}; conv.changeSets[this.turnId] = files;
    const keys = Object.keys(conv.changeSets); if (keys.length > 30) delete conv.changeSets[keys[0]];
    const summary = files.map((f) => ({ path: f.path, existed: f.existed }));
    conv.ui.push({ role: 'changes', turnId: this.turnId, files: summary, ts: Date.now() });
    this.emit('changes', { turnId: this.turnId, files: summary });
    this.turnChanges = null;
  }
  /** The app was closed in the middle of a tool round: answer the open calls so the history stays valid. */
  repairDangling(conv) {
    for (let i = conv.messages.length - 1; i >= 0; i--) {
      const m = conv.messages[i]; if (m.role === 'tool') continue;
      if (m.role !== 'assistant' || !m.tool_calls) return;
      const have = new Set(conv.messages.slice(i + 1).map((x) => x.tool_call_id));
      for (const c of m.tool_calls) if (!have.has(c.id)) conv.messages.push({ role: 'tool', tool_call_id: c.id, content: 'Unterbrochen (Aufgabe wurde abgebrochen oder Soul beendet).' });
      return;
    }
  }
}

function inputPreview(p, snap) {
  const out = {};
  if (typeof snap.path === 'string') out.path = snap.path;
  for (const field of ['content', 'new_text', 'svg', 'script', 'code', 'command']) {
    if (typeof snap[field] !== 'string') continue;
    const prev = p.lastLen[field] || 0;
    if (snap[field].length >= prev) { out[field + 'Delta'] = snap[field].slice(prev); out[field + 'Offset'] = prev; } else { out[field + 'Delta'] = snap[field]; out[field + 'Offset'] = 0; }
    p.lastLen[field] = snap[field].length;
  }
  if (Array.isArray(snap.phases)) out.blueprint = { title: snap.title, phases: snap.phases.length, tasks: snap.phases.reduce((n, ph) => n + ((ph && ph.tasks) || []).length, 0), recent: [] };
  if (Array.isArray(snap.agents)) out.agents = snap.agents.map((a) => a && a.name).filter(Boolean);
  if (typeof snap.title === 'string') out.title = snap.title;
  if (typeof snap.name === 'string') out.title = out.title || snap.name;
  return out;
}
function summarizeInput(input) {
  const o = {};
  for (const [k, v] of Object.entries(input || {})) o[k] = typeof v === 'string' ? (v.length > 300 ? v.slice(0, 300) + '…' : v) : Array.isArray(v) ? `[${v.length}]` : v && typeof v === 'object' ? '{…}' : v;
  return o;
}
function compactDisplay(d) {
  if (!d) return null;
  const c = { ...d };
  if (c.dataUrl && c.dataUrl.length > 400000) delete c.dataUrl;
  if (c.data && c.data.length > 400000) delete c.data;
  if (c.output) c.output = String(c.output).slice(-4000);
  return c;
}
function describeError(e) {
  if (!e) return 'Unbekannter Fehler';
  if (e.code === 'NO_BRAIN') return 'Soul hat noch kein Gehirn auf diesem PC. Öffne „Gehirn“ und lade eins herunter, danach läuft alles ohne Internet und ohne Konto.';
  if (e.name === 'EngineError') return 'Das lokale Modell meldet einen Fehler: ' + e.message;
  if (/fetch failed|ECONNREFUSED|ECONNRESET/.test(String(e.message))) return 'Die lokale KI-Engine antwortet nicht. Ich starte sie bei der nächsten Nachricht neu.';
  return e.message || String(e);
}

module.exports = { Agent, describeError, inputPreview, summarizeInput };
