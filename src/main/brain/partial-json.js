'use strict';
// Best-effort parse of a JSON prefix (tool arguments while they are still being generated) – only used for previews.
function parsePartial(src) {
  try { return JSON.parse(src); } catch {}
  let s = src, inStr = false, esc = false; const stack = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') stack.push('}'); else if (c === '[') stack.push(']');
    else if (c === '}' || c === ']') stack.pop();
  }
  if (inStr) { if (esc) s = s.slice(0, -1); s = s.replace(/\\u[0-9a-fA-F]{0,3}$/, '') + '"'; }
  const close = stack.reverse().join('');
  const tries = [s + close, s.replace(/,\s*$/, '') + close, s.replace(/,?\s*"(?:[^"\\]|\\.)*"\s*:?\s*$/, '') + close, s.replace(/:\s*[^,{}\[\]"]*$/, ':null') + close];
  for (const t of tries) { try { return JSON.parse(t); } catch {} }
  return null;
}
module.exports = { parsePartial };
