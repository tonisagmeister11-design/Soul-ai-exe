'use strict';
// Text out of documents without external programs: Word, PowerPoint, Excel, OpenDocument, EPUB (ZIP + XML), RTF and PDF.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const { readZip } = require('./zip');

const ent = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const strip = (x) => ent(x.replace(/<[^>]+>/g, ''));

function office(buf, ext) {
  const files = readZip(buf); const get = (n) => { const e = files.find((f) => f.name === n); return e ? e.read().toString('utf8') : ''; };
  const order = (re) => files.filter((f) => re.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  if (ext === '.docx') return strip(get('word/document.xml').replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n').replace(/<\/w:p>/g, '\n'));
  if (ext === '.pptx') return order(/^ppt\/slides\/slide\d+\.xml$/).map((f, i) => `Folie ${i + 1}\n` + strip(f.read().toString('utf8').replace(/<\/a:p>/g, '\n'))).join('\n\n');
  if (ext === '.xlsx') {
    const shared = (get('xl/sharedStrings.xml').match(/<si>[\s\S]*?<\/si>/g) || []).map(strip);
    return order(/^xl\/worksheets\/sheet\d+\.xml$/).map((f, i) => `Tabelle ${i + 1}\n` + (f.read().toString('utf8').match(/<row[\s\S]*?<\/row>/g) || []).map((r) => (r.match(/<c[^>]*?(\/>|>[\s\S]*?<\/c>)/g) || []).map((c) => { const v = (/<v>([\s\S]*?)<\/v>/.exec(c) || [])[1]; if (/t="s"/.test(c)) return shared[+v] || ''; if (/t="inlineStr"/.test(c)) return strip(c); return v ? ent(v) : ''; }).join('\t')).join('\n')).join('\n\n');
  }
  if (/^\.od[tps]$/.test(ext)) return strip(get('content.xml').replace(/<text:tab\/>/g, '\t').replace(/<\/(text:p|text:h|table:table-row)>/g, '\n'));
  if (ext === '.epub') return order(/\.x?html?$/i).map((f) => strip(f.read().toString('utf8').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<\/(p|h\d|li|div)>/gi, '\n'))).join('\n\n');
  return null;
}

// --------------------------------------------------------------- PDF (text layer only, no OCR)
function pdfText(buf) {
  const raw = buf.toString('latin1'); if (!raw.startsWith('%PDF')) return null;
  if (/\/Encrypt\s/.test(raw)) return '(Dieses PDF ist verschlüsselt und kann nicht gelesen werden.)';
  const objs = new Map(); const re = /(\d+)\s+(\d+)\s+obj\b/g; let m;
  const a85 = (d) => { let t = d.toString('latin1').replace(/\s/g, ''); const e = t.indexOf('~>'); if (e >= 0) t = t.slice(0, e); t = t.replace(/^<~/, '').replace(/z/g, '!!!!!'); const out = []; for (let i = 0; i < t.length; i += 5) { const c = t.slice(i, i + 5), n = c.length; let v = 0; for (const ch of c.padEnd(5, 'u')) v = v * 85 + ch.charCodeAt(0) - 33; const q = [v / 16777216 & 255, v / 65536 & 255, v / 256 & 255, v & 255]; out.push(...q.slice(0, n - 1)); } return Buffer.from(out); };
  const inflate = (dict, data) => { if (/\/ASCII85Decode/.test(dict)) { data = a85(data); dict = dict.replace(/\/ASCII85Decode/, ''); if (!/\/FlateDecode/.test(dict)) dict = dict.replace(/\/Filter/, ''); } if (/\/FlateDecode/.test(dict)) { try { data = zlib.inflateSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch { return null; } const pr = +(/\/Predictor\s+(\d+)/.exec(dict) || [])[1] || 1; if (pr >= 10) { const col = +(/\/Columns\s+(\d+)/.exec(dict) || [])[1] || 1; const out = Buffer.alloc(Math.floor(data.length / (col + 1)) * col); let prev = Buffer.alloc(col); for (let i = 0, o = 0; i + col < data.length; i += col + 1, o += col) { const t = data[i]; const row = Buffer.from(data.subarray(i + 1, i + 1 + col)); for (let k = 0; k < col; k++) row[k] = (row[k] + (t === 2 ? prev[k] : t === 1 ? (k ? row[k - 1] : 0) : 0)) & 255; row.copy(out, o); prev = row; } data = out; } return data; } return /\/Filter/.test(dict) ? null : data; };
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length; const end = raw.indexOf('endobj', start); if (end < 0) continue;
    const st = raw.indexOf('stream', start); let dict = raw.slice(start, end), data = null;
    if (st > 0 && st < end) { dict = raw.slice(start, st); let b = st + 6; if (raw[b] === '\r') b++; if (raw[b] === '\n') b++; let e = raw.indexOf('endstream', b); const len = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict); if (len && raw.slice(b + +len[1], b + +len[1] + 20).includes('endstream')) e = b + +len[1]; data = { dict, bytes: buf.subarray(b, e) }; re.lastIndex = e; }
    objs.set(+m[1], { dict, stream: data });
  }
  for (const o of [...objs.values()]) if (o.stream && /\/ObjStm/.test(o.dict)) { // compressed object streams
    const d = inflate(o.dict, o.stream.bytes); if (!d) continue; const t = d.toString('latin1'); const first = +(/\/First\s+(\d+)/.exec(o.dict) || [])[1] || 0; const nums = t.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < nums.length; i += 2) { const s = first + nums[i + 1], e = i + 3 < nums.length ? first + nums[i + 3] : t.length; if (!objs.has(nums[i])) objs.set(nums[i], { dict: t.slice(s, e), stream: null }); }
  }
  const ref = (dict, key) => { const r = new RegExp('/' + key + '\\s+(\\d+)\\s+\\d+\\s+R').exec(dict); return r ? objs.get(+r[1]) : null; };
  const hexU = (h) => { let s = ''; for (let i = 0; i + 3 < h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); return s; };
  const cmaps = new Map();
  const cmapOf = (font) => {
    if (cmaps.has(font)) return cmaps.get(font); const map = new Map(); let bytes = /\/Type0/.test(font.dict) ? 2 : 1; const tu = ref(font.dict, 'ToUnicode');
    if (tu && tu.stream) { const d = inflate(tu.dict, tu.stream.bytes); if (d) { const t = d.toString('latin1'); let x;
      const cs = /begincodespacerange\s*<([0-9a-f]+)>/i.exec(t); if (cs) bytes = cs[1].length / 2;
      for (const blk of t.match(/beginbfchar[\s\S]*?endbfchar/g) || []) { const r = /<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi; while ((x = r.exec(blk))) map.set(parseInt(x[1], 16), hexU(x[2])); }
      for (const blk of t.match(/beginbfrange[\s\S]*?endbfrange/g) || []) { const r = /<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]*)\])/gi; while ((x = r.exec(blk))) { const a = parseInt(x[1], 16), b = Math.min(parseInt(x[2], 16), a + 65535); if (x[3]) { const base = hexU(x[3]); for (let c = a; c <= b; c++) map.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + c - a)); } else (x[4].match(/<[0-9a-f]+>/gi) || []).forEach((h, i) => map.set(a + i, hexU(h.slice(1, -1)))); } } } }
    const r = { map, bytes }; cmaps.set(font, r); return r;
  };
  const win = new TextDecoder('windows-1252');
  const decode = (b, f) => { if (!f || (!f.map.size && f.bytes === 1)) return win.decode(b); let s = ''; for (let i = 0; i + f.bytes <= b.length; i += f.bytes) { const c = f.bytes === 2 ? b[i] * 256 + b[i + 1] : b[i]; s += f.map.has(c) ? f.map.get(c) : f.bytes === 1 ? win.decode(b.subarray(i, i + 1)) : ''; } return s; };
  const pages = [...objs.entries()].filter(([, o]) => /\/Type\s*\/Page\b(?!s)/.test(o.dict));
  const seen = new Set(), ordered = [];
  const walk = (o) => { if (!o || seen.has(o)) return; seen.add(o); if (/\/Type\s*\/Page\b(?!s)/.test(o.dict)) { ordered.push(o); return; } const k = /\/Kids\s*\[([^\]]*)\]/.exec(o.dict); if (k) for (const r of k[1].match(/\d+\s+\d+\s+R/g) || []) walk(objs.get(parseInt(r, 10))); };
  const root = [...objs.values()].find((o) => /\/Type\s*\/Catalog/.test(o.dict)); if (root) walk(ref(root.dict, 'Pages')); for (const [, o] of pages) if (!seen.has(o)) ordered.push(o);
  const out = [];
  for (const pg of ordered.slice(0, 2000)) {
    let res = pg.dict, up = pg; for (let i = 0; i < 6 && !/\/Resources/.test(up.dict); i++) { up = ref(up.dict, 'Parent'); if (!up) break; res = up.dict; }
    const rr = ref(res, 'Resources'); if (rr) res = rr.dict; const fr = ref(res, 'Font'); const fdict = fr ? fr.dict : (/\/Font\s*<<([\s\S]*?)>>/.exec(res) || [])[1] || '';
    const fonts = {}; let x; const frx = /\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g; while ((x = frx.exec(fdict))) { const o = objs.get(+x[2]); if (o) fonts[x[1]] = o; }
    const c = /\/Contents\s*(?:\[([^\]]*)\]|(\d+)\s+\d+\s+R)/.exec(pg.dict); if (!c) continue; let ids = c[1] ? (c[1].match(/\d+(?=\s+\d+\s+R)/g) || []).map(Number) : [+c[2]];
    if (ids.length === 1 && objs.get(ids[0]) && !objs.get(ids[0]).stream) ids = (objs.get(ids[0]).dict.match(/\d+(?=\s+\d+\s+R)/g) || []).map(Number);
    const parts = ids.map((i) => { const o = objs.get(i); return o && o.stream ? inflate(o.dict, o.stream.bytes) : null; }).filter(Boolean);
    out.push(content(Buffer.concat(parts.flatMap((p) => [p, Buffer.from('\n')])), (n) => (fonts[n] ? cmapOf(fonts[n]) : null), decode));
  }
  return out.map((t) => t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()).filter(Boolean).join('\n\n');
}
function content(b, fontOf, decode) {
  let s = '', font = null, i = 0, lastY = null, lastX = 0, run = 0, size = 10; const n = b.length, stack = [];
  const gap = (f) => { if (!f) return true; if (f.space === undefined) f.space = [...f.map.values()].includes(' '); return !f.space; }; // fonts with a real space glyph need no guessed gaps
  const str = () => { const o = []; let d = 1; i++; while (i < n && d) { let c = b[i++]; if (c === 92) { c = b[i++]; const e = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 }[c]; if (e) o.push(e); else if (c >= 48 && c <= 55) { let v = c - 48; for (let k = 0; k < 2 && b[i] >= 48 && b[i] <= 55; k++) v = v * 8 + b[i++] - 48; o.push(v & 255); } else if (c === 13) { if (b[i] === 10) i++; } else if (c !== 10) o.push(c); } else if (c === 40) { d++; o.push(c); } else if (c === 41) { if (--d) o.push(c); } else o.push(c); } return Buffer.from(o); };
  const hex = () => { const e = b.indexOf(62, i); const h = b.toString('latin1', i + 1, e).replace(/\s/g, ''); i = e + 1; return Buffer.from(h.length % 2 ? h + '0' : h, 'hex'); };
  while (i < n) {
    const c = b[i];
    if (c <= 32) { i++; continue; }
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; }
    if (c === 40) { stack.push(str()); continue; }
    if (c === 60 && b[i + 1] !== 60) { stack.push(hex()); continue; }
    if (c === 91) { i++; stack.push('['); continue; } if (c === 93) { i++; const a = []; let v; while (stack.length && (v = stack.pop()) !== '[') a.unshift(v); stack.push(a); continue; }
    if (c === 60 || c === 62) { i += 2; continue; }
    let e = i + 1; while (e < n && b[e] > 32 && !'()<>[]/%'.includes(String.fromCharCode(b[e]))) e++;
    const w = b.toString('latin1', i, e); i = e;
    if (/^[-+.\d]/.test(w)) { stack.push(parseFloat(w)); continue; } if (w[0] === '/') { stack.push(w); continue; }
    const top = stack[stack.length - 1];
    if (w === 'Tf') { size = Math.abs(top) || 10; font = fontOf(String(stack[stack.length - 2] || '').slice(1)); }
    else if (w === 'Tj') { if (Buffer.isBuffer(top)) { const t = decode(top, font); run += t.length; s += t; } }
    else if (w === "'" || w === '"') { s += '\n'; if (Buffer.isBuffer(top)) s += decode(top, font); }
    else if (w === 'TJ') { if (Array.isArray(top)) for (const v of top) { if (Buffer.isBuffer(v)) { const t = decode(v, font); run += t.length; s += t; } else if (typeof v === 'number' && v < -240 && gap(font)) s += ' '; } }
    else if (w === 'T*') s += '\n';
    else if (w === 'Td' || w === 'TD') { const dy = stack[stack.length - 1], dx = stack[stack.length - 2]; if (Math.abs(dy) > 0.5) s += '\n'; else if (dx > run * 0.62 * size + (gap(font) ? 0.12 : 0.9) * size && !/\s$/.test(s)) s += ' '; run = 0; }
    else if (w === 'Tm') { const y = stack[stack.length - 1]; if (lastY !== null && Math.abs(y - lastY) > 1) s += '\n'; else if (s && !/\s$/.test(s) && (gap(font) || stack[stack.length - 2] - lastX > run * 0.62 * size + size)) s += ' '; lastY = y; lastX = stack[stack.length - 2]; run = 0; }
    else if (w === 'BI') { const k = b.indexOf('EI', i); i = k < 0 ? n : k + 2; }
    else if (w === 'ET') { if (gap(font) && !/\s$/.test(s)) s += ' '; }
    stack.length = 0;
  }
  return s;
}
function rtf(t) { return t.replace(/\{\\\*[^{}]*\}/g, '').replace(/\\'([0-9a-f]{2})/gi, (_m, h) => new TextDecoder('windows-1252').decode(Buffer.from(h, 'hex'))).replace(/\\u(-?\d+)\??/g, (_m, n) => String.fromCharCode((+n + 65536) % 65536)).replace(/\\par[d]?\b/g, '\n').replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, ''); }

const DOC = new Set(['.docx', '.pptx', '.xlsx', '.odt', '.odp', '.ods', '.epub', '.pdf', '.rtf']);
/** Text of a document, or null when the file is not a known document type. */
async function extractText(file) {
  const ext = path.extname(file).toLowerCase(); if (!DOC.has(ext)) return null;
  const buf = await fsp.readFile(file);
  const t = ext === '.pdf' ? pdfText(buf) : ext === '.rtf' ? rtf(buf.toString('latin1')) : office(buf, ext);
  if (t && t.trim()) return t;
  return ext === '.pdf' ? '(In diesem PDF ist kein lesbarer Text, vermutlich ist es eingescannt.)' : '(Kein Text gefunden.)';
}
module.exports = { extractText, pdfText, DOC };
