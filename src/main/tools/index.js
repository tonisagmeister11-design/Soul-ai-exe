'use strict';
// Tool registry: function definitions for the local model, forgiving input validation and execution.
const { z } = require('zod/v4');
const { PermissionError } = require('../permissions');

/** Small models sometimes send "5" for 5, "true" for true or a JSON string for a list. Repair exactly the fields that failed. */
function repair(input, issues) {
  const out = structuredClone(input); let changed = false;
  for (const is of issues) {
    let o = out; const pth = is.path; if (!pth.length) continue;
    for (const k of pth.slice(0, -1)) o = o && o[k];
    if (!o || typeof o !== 'object') continue;
    const k = pth[pth.length - 1], v = o[k];
    if (v === undefined) continue; // a missing field cannot be guessed
    if (v === null || v === '') { delete o[k]; changed = true; }
    else if (typeof v === 'string' && is.expected !== 'string') { try { o[k] = JSON.parse(v); changed = true; } catch { if (is.expected === 'array') { o[k] = v.split(/\s*,\s*/).filter(Boolean); changed = true; } } }
    else if (is.expected === 'string' && typeof v !== 'string') { o[k] = typeof v === 'object' ? JSON.stringify(v) : String(v); changed = true; }
    else if (is.expected === 'array' && !Array.isArray(v)) { o[k] = [v]; changed = true; }
  }
  return changed ? out : null;
}

class ToolRegistry {
  constructor(lists) {
    this.tools = new Map();
    for (const t of lists.flat()) this.tools.set(t.name, t);
    this._defs = null;
  }
  get(name) { return this.tools.get(name); }
  count() { return this.tools.size; }
  kind(name) { const t = this.tools.get(name); return t ? t.kind : 'other'; }
  definitions() {
    if (this._defs) return this._defs;
    this._defs = [...this.tools.values()].map((t) => {
      const schema = z.toJSONSchema(t.schema, { io: 'input' });
      delete schema.$schema; delete schema.additionalProperties;
      return { type: 'function', function: { name: t.name, description: t.description, parameters: schema } };
    });
    return this._defs;
  }
  async execute(call, ctx) {
    const tool = this.tools.get(call.name);
    if (!tool) return { content: `Dieses Werkzeug gibt es nicht: ${call.name}`, isError: true };
    let parsed = tool.schema.safeParse(call.input);
    for (let i = 0, now = call.input; i < 3 && !parsed.success; i++) { now = repair(now, parsed.error.issues); if (!now) break; parsed = tool.schema.safeParse(now); } // "[2]" becomes [2] and then ["2"]
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 6).map((i) => `${i.path.join('.') || 'Eingabe'}: ${i.message}`).join('; ');
      return { content: `Ungültige Eingabe für ${call.name}: ${issues}`, isError: true };
    }
    if (tool.mutating && ctx.conv && ctx.conv.planMode && !ctx.conv.planApproved) {
      return { content: 'Planmodus: Lege zuerst mit present_plan einen Plan vor und warte auf die Freigabe. Bis dahin nur lesen und suchen.', isError: true };
    }
    try {
      await require('./mail').guard(call.name, parsed.data, ctx); // links out of mails
      const r = await stoppable(tool.run(parsed.data, ctx), ctx.signal);
      if (typeof r === 'string') return { content: r, isError: false };
      return { content: r.content || r.text || 'OK', isError: !!r.isError, display: r.display, summary: r.text };
    } catch (e) {
      const msg = e instanceof PermissionError ? e.message : (e && e.name === 'AbortError') ? 'Abgebrochen vom Nutzer.' : `Fehler: ${e && e.message ? e.message : e}`;
      return { content: msg, isError: true, permission: e instanceof PermissionError };
    }
  }
}

/** Stopping must always work: a tool that does not react to it is left behind after a moment, whatever it is waiting for. */
const GRACE = 8000;
function stoppable(work, signal, grace = GRACE) {
  if (!signal) return work; let timer = null, stop;
  const late = new Promise((_, no) => { stop = () => { timer = setTimeout(() => no(Object.assign(new Error('Abgebrochen'), { name: 'AbortError' })), grace); }; if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true }); });
  return Promise.race([work, late]).finally(() => { clearTimeout(timer); signal.removeEventListener('abort', stop); });
}

/** Tool result with an image the model can see. */
function withImage(base64, text, mime = 'image/jpeg') { return [{ type: 'image_url', image_url: { url: `data:${mime};base64,${base64}` } }, { type: 'text', text }]; }

function buildRegistry() {
  return new ToolRegistry([
    require('./meta').tools(), require('./files').tools(), require('./code').tools(), require('./build').tools(), require('./java').tools(), require('./minecraft').tools(), require('./launcher').tools(), require('./play').tools(), require('./creative').tools(),
    require('./pc').tools(), require('./web').tools(), require('./agents').tools(), require('./knowledge').tools(), require('./skills').tools(), require('./mail').tools(),
  ]);
}

module.exports = { ToolRegistry, buildRegistry, withImage, stoppable };
