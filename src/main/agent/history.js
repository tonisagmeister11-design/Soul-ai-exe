'use strict';
// Conversation history helpers: token estimates, trimming old tool output and images, summarising.
const IMG_TOKENS = 1100;

function estimate(messages) {
  let n = 0;
  for (const m of messages) {
    n += 6;
    if (typeof m.content === 'string') n += m.content.length / 3.2;
    else for (const b of m.content || []) n += b.type === 'text' ? b.text.length / 3.2 : IMG_TOKENS;
    for (const t of m.tool_calls || []) n += (t.function.arguments || '').length / 3 + 12;
  }
  return Math.round(n);
}

/** Shorten old tool results and drop old screenshots. Keeps the last `keep` messages untouched. Returns true when something changed. */
function trimOld(messages, { keep = 6, maxChars = 900, keepImages = 1 } = {}) {
  let changed = false, images = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (Array.isArray(m.content)) {
      m.content = m.content.map((b) => { if (b.type !== 'image_url') return b; images++; if (images <= keepImages) return b; changed = true; return { type: 'text', text: '[älteres Bild entfernt]' }; });
    }
    if (i >= messages.length - keep) continue;
    if (m.role === 'tool') {
      const t = typeof m.content === 'string' ? m.content : null;
      if (t && t.length > maxChars) { m.content = t.slice(0, maxChars * 0.7) + `\n[… ${t.length - maxChars} Zeichen gekürzt …]\n` + t.slice(-maxChars * 0.3); changed = true; }
    }
    for (const c of m.tool_calls || []) {
      if ((c.function.arguments || '').length > 4000) {
        try { const a = JSON.parse(c.function.arguments); let hit = false; for (const k of Object.keys(a)) if (typeof a[k] === 'string' && a[k].length > 1500) { a[k] = a[k].slice(0, 400) + `\n[… ${a[k].length - 400} Zeichen gekürzt, vollständiger Inhalt steht in der Datei …]`; hit = true; } if (hit) { c.function.arguments = JSON.stringify(a); changed = true; } } catch {}
      }
    }
  }
  return changed;
}

function render(messages, max) {
  const out = [];
  for (const m of messages) {
    const text = typeof m.content === 'string' ? m.content : (m.content || []).map((b) => (b.type === 'text' ? b.text : '[Bild]')).join('\n');
    if (m.role === 'tool') out.push('ERGEBNIS: ' + text.slice(0, 500));
    else {
      if (text) out.push((m.role === 'user' ? 'NUTZER: ' : 'SOUL: ') + text.replace(/<kontext>[\s\S]*?<\/kontext>/, '').trim().slice(0, 2500));
      for (const c of m.tool_calls || []) out.push(`WERKZEUG ${c.function.name}: ${(c.function.arguments || '').slice(0, 300)}`);
    }
  }
  const s = out.join('\n'); return s.length > max ? s.slice(0, max * 0.3) + '\n[…]\n' + s.slice(-max * 0.7) : s;
}

/** Index where a kept tail may start: never between a tool call and its result. */
function tailStart(messages, budget) {
  let sum = 0, best = messages.length;
  for (let i = messages.length - 1; i > 0; i--) {
    sum += estimate([messages[i]]);
    if (sum > budget) break;
    if (messages[i].role !== 'tool') best = i;
  }
  return best;
}

/** Old (cloud) conversations were stored in another format: rebuild plain text turns from the visible transcript. */
function migrate(conv) {
  if (conv.format === 2) return conv;
  const messages = [];
  for (const u of conv.ui || []) {
    if (u.role === 'user' && u.text) messages.push({ role: 'user', content: u.text });
    else if (u.role === 'assistant') { const t = (u.segments || []).filter((s) => s.type === 'text').map((s) => s.text).join('\n').trim(); if (t) { const l = messages[messages.length - 1]; if (l && l.role === 'assistant') l.content += '\n' + t; else messages.push({ role: 'assistant', content: t }); } }
  }
  while (messages.length && messages[0].role !== 'user') messages.shift();
  const keep = messages.slice(-12); while (keep.length && keep[0].role !== 'user') keep.shift();
  conv.messages = keep; conv.system = null; conv.format = 2; conv.packs = [];
  return conv;
}

module.exports = { estimate, trimOld, render, tailStart, migrate, IMG_TOKENS };
