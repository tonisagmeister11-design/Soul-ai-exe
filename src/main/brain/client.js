'use strict';
// Minimal streaming client for the local llama-server (chat completions with tools, images and reasoning).
const http = require('http');
const { parsePartial } = require('./partial-json');

class EngineError extends Error { constructor(m, status, type) { super(m); this.name = 'EngineError'; this.status = status; this.type = type; } }

async function* sse(body) {
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
      if (line.startsWith('data:')) { const d = line.slice(5).trim(); if (d && d !== '[DONE]') yield JSON.parse(d); }
      else if (line.startsWith('error:')) { let m = line.slice(6).trim(); try { m = JSON.parse(m).message || m; } catch {} throw new EngineError(m, 500); }
    }
  }
}

// A cancelled request keeps its place in the engine until the current bite is read. A new one that arrives in between would get an
// empty place and read the whole conversation again. So it waits those few seconds: until no more places are busy than we use.
const open = new Map(), cut = new Set();
async function settled(ep, signal) {
  const end = Date.now() + 90000;
  while (cut.has(ep.url) && Date.now() < end) {
    try {
      const r = await fetch(ep.url + '/slots', { headers: { Authorization: 'Bearer ' + ep.key }, signal: AbortSignal.any([AbortSignal.timeout(60000), ...(signal ? [signal] : [])]) });
      if ((await r.json()).filter((x) => x.is_processing).length <= (open.get(ep.url) || 0)) break;
    } catch (e) { if (signal && signal.aborted) throw e; break; }
    await new Promise((ok) => setTimeout(ok, 120));
  }
  cut.delete(ep.url);
}
async function chat(ep, body, o = {}) {
  await settled(ep, o.signal); open.set(ep.url, (open.get(ep.url) || 0) + 1);
  try { return await turn(ep, body, o); } finally { open.set(ep.url, open.get(ep.url) - 1); if (o.signal && o.signal.aborted) cut.add(ep.url); }
}

/** fetch gives up when nothing comes for five minutes. On a slow PC a long plan or file takes longer, and the engine sends it in one piece. */
function post(url, key, body, signal) {
  return new Promise((ok, fail) => {
    const gone = () => { const e = new Error('Abgebrochen'); e.name = 'AbortError'; return e; }; if (signal && signal.aborted) return fail(gone());
    const q = http.request(url, { method: 'POST', agent: false, signal, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Authorization: 'Bearer ' + key } }, ok);
    q.on('error', (e) => fail(signal && signal.aborted ? gone() : e)); q.end(body);
  });
}

/**
 * One model turn. on: { reasoning(delta), text(delta), toolStart({index,id,name}), toolInput({index,id,name,input}), progress({done,total}) }
 * Returns { text, reasoning, toolCalls:[{id,name,args(string)}], finish, usage, timings }
 */
async function turn(endpoint, body, { signal, on = {} } = {}) {
  const res = await post(endpoint.url + '/v1/chat/completions', endpoint.key, JSON.stringify({ ...body, stream: true, stream_options: { include_usage: true }, return_progress: true, timings_per_token: false }), signal);
  if (res.statusCode !== 200) {
    let msg = 'Fehler ' + res.statusCode, type; try { const all = []; for await (const c of res) all.push(c); const j = JSON.parse(Buffer.concat(all).toString('utf8')); msg = (j.error && j.error.message) || msg; type = j.error && j.error.type; } catch {}
    throw new EngineError(msg, res.statusCode, type);
  }
  const out = { text: '', reasoning: '', toolCalls: [], finish: null, usage: null, timings: null };
  const last = new Map();
  try { for await (const ev of sse(res)) {
    if (ev.error) throw new EngineError(ev.error.message || 'Fehler im Modell', ev.error.code, ev.error.type);
    if (ev.usage) out.usage = ev.usage;
    if (ev.timings) out.timings = ev.timings;
    if (ev.prompt_progress && on.progress) on.progress({ done: ev.prompt_progress.processed, total: ev.prompt_progress.total, cached: ev.prompt_progress.cache || 0 });
    const c = ev.choices && ev.choices[0]; if (!c) continue;
    const d = c.delta || {};
    if (d.reasoning_content) { out.reasoning += d.reasoning_content; if (on.reasoning) on.reasoning(d.reasoning_content); }
    if (d.content) { out.text += d.content; if (on.text) on.text(d.content); }
    for (const t of d.tool_calls || []) {
      let tc = out.toolCalls[t.index];
      if (!tc) { tc = out.toolCalls[t.index] = { id: t.id || 'call_' + Date.now().toString(36) + t.index, name: '', args: '' }; }
      if (t.function && t.function.name && !tc.name) { tc.name = t.function.name; if (on.toolStart) on.toolStart({ index: t.index, id: tc.id, name: tc.name }); }
      if (t.function && t.function.arguments) {
        tc.args += t.function.arguments;
        const now = Date.now();
        if (on.toolInput && now - (last.get(t.index) || 0) > 90) { last.set(t.index, now); const input = parsePartial(tc.args); if (input && typeof input === 'object') on.toolInput({ index: t.index, id: tc.id, name: tc.name, input }); }
      }
    }
    if (c.finish_reason) out.finish = c.finish_reason;
  } } catch (e) { e.partial = out; throw e; } // what has come so far
  out.toolCalls = out.toolCalls.filter(Boolean);
  return out;
}

module.exports = { chat, EngineError };
