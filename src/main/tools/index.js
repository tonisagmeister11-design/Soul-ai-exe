'use strict';
// Tool registry: JSON-schema definitions for the API (deterministic order for prompt caching),
// input validation (required with eager input streaming) and execution with permission errors as tool results.
const { z } = require('zod/v4');
const { PermissionError } = require('../permissions');

class ToolRegistry {
  constructor(lists) {
    this.tools = new Map();
    for (const t of lists.flat()) this.tools.set(t.name, t);
    this._defs = null;
  }
  get(name) { return this.tools.get(name); }
  kind(name) { const t = this.tools.get(name); return t ? t.kind : 'other'; }
  definitions() {
    if (this._defs) return this._defs;
    this._defs = [...this.tools.values()].map((t) => {
      const schema = z.toJSONSchema(t.schema, { io: 'input' });
      delete schema.$schema;
      return { name: t.name, description: t.description, input_schema: schema, eager_input_streaming: true };
    });
    return this._defs;
  }
  async execute(block, ctx) {
    const tool = this.tools.get(block.name);
    if (!tool) return { content: `Unbekanntes Tool: ${block.name}`, isError: true };
    const parsed = tool.schema.safeParse(block.input);
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 8).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
      return { content: JSON.stringify({ INVALID_INPUT: issues, received: JSON.stringify(block.input).slice(0, 2000) }), isError: true };
    }
    if (tool.mutating && ctx.conv && ctx.conv.planMode && !ctx.conv.planApproved) {
      return { content: 'Planmodus aktiv: Erst mit present_plan einen Plan vorlegen und die Freigabe abwarten. Bis dahin nur lesen/suchen.', isError: true };
    }
    try {
      const r = await tool.run(parsed.data, ctx);
      if (typeof r === 'string') return { content: r, isError: false };
      return { content: r.content || r.text || 'OK', isError: !!r.isError, display: r.display, summary: r.text };
    } catch (e) {
      const msg = e instanceof PermissionError ? e.message : (e && e.name === 'AbortError') ? 'Abgebrochen vom Nutzer.' : `Fehler: ${e && e.message ? e.message : e}`;
      return { content: msg, isError: true, permission: e instanceof PermissionError };
    }
  }
}

function buildRegistry() {
  return new ToolRegistry([
    require('./meta').tools(),
    require('./files').tools(),
    require('./code').tools(),
    require('./build').tools(),
    require('./creative').tools(),
    require('./pc').tools(),
  ]);
}

module.exports = { ToolRegistry, buildRegistry };
