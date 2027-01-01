'use strict';
// Small pictures, as used for textures: from characters or, easier for small brains, from lines and areas with coordinates.
const path = require('path');
const zlib = require('zlib');
const fsp = require('fs/promises');
const { z } = require('zod/v4');
const { crc32 } = require('../zip');

function png(w, h, rgba) { const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; }, ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6; const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]); }
function color(c) { const s = String(c).trim(); if (/^(transparent|none|)$/i.test(s)) return [0, 0, 0, 0]; const m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s); if (!m) throw new Error(`Die Farbe ${s} verstehe ich nicht. Schreibe sie als #rrggbb.`); let x = m[1]; if (x.length < 6) x = [...x].map((y) => y + y).join(''); if (x.length === 6) x += 'ff'; return [0, 2, 4, 6].map((i) => parseInt(x.slice(i, i + 2), 16)); }

const TEXTURE = /[\\/]textures[\\/](item|items|block|blocks)[\\/]/;
/** Puts a drawing into a square picture, as the game wants it: cuts off empty edges, then centres it. */
function square(rows) {
  const empty = (c) => c === '.' || c === ' ' || c === undefined; let w = Math.max(...rows.map((r) => r.length)); let g = rows.map((r) => [...r, ...Array(w - r.length).fill('.')]);
  for (const size of [16, 32, 64, 128]) {
    if (w <= size && g.length <= size) { const dx = (size - w) >> 1, dy = (size - g.length) >> 1; return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => { const c = (g[y - dy] || [])[x - dx]; return c === undefined ? '.' : c; })); }
    while (w > size && g.every((r) => empty(r[w - 1]))) { g = g.map((r) => r.slice(0, -1)); w--; } while (w > size && g.every((r) => empty(r[0]))) { g = g.map((r) => r.slice(1)); w--; } while (g.length > size && g[g.length - 1].every(empty)) g.pop(); while (g.length > size && g[0].every(empty)) g.shift();
    const over = size + size / 5; if (w <= over && g.length <= over) return square(g.slice(0, size).map((r) => r.slice(0, size))); // miscounted by a few
  }
  return g;
}
/** Draws shapes into size x size points, each one a colour or null. */
function draw(size, shapes, outline) {
  const px = new Array(size * size).fill(null), set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < size && y < size) px[y * size + x] = c[3] ? c : null; }; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [i, s] of shapes.entries()) {
    const c = color(s.color || (s.colors || [])[0] || ''), [x, y] = s.at, [x2, y2] = s.to || s.at, l = Math.min(x, x2), r = Math.max(x, x2), t = Math.min(y, y2), b = Math.max(y, y2);
    if (!s.color && !s.colors) throw new Error(`Form ${i + 1} hat keine Farbe (color).`);
    if (s.type === 'line') { const n = Math.max(Math.abs(x2 - x), Math.abs(y2 - y), 1), steep = Math.abs(y2 - y) > Math.abs(x2 - x), w = s.width || 1; for (let k = 0; k <= n; k++) for (let j = 0; j < w; j++) { const o = j - ((w - 1) >> 1); set(x + ((x2 - x) * k) / n + (steep ? o : 0), y + ((y2 - y) * k) / n + (steep ? 0 : o), c); } }
    else if (s.type === 'circle') { const R = s.radius || 3; for (let j = Math.floor(y - R); j <= y + R; j++) for (let k = Math.floor(x - R); k <= x + R; k++) if ((k - x) ** 2 + (j - y) ** 2 <= (R + 0.3) ** 2) set(k, j, c); }
    else if (s.type === 'noise') { const cs = (s.colors || [s.color]).map(color); for (let j = t; j <= b; j++) for (let k = l; k <= r; k++) set(k, j, cs[Math.floor(rnd() * cs.length)]); }
    else for (let j = t; j <= b; j++) for (let k = l; k <= r; k++) set(k, j, c); // rect, pixel
  }
  if (outline) { const o = color(outline), was = px.slice(), on = (x, y) => x >= 0 && y >= 0 && x < size && y < size && was[y * size + x]; for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!was[y * size + x] && (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1))) px[y * size + x] = o; }
  return px;
}
/** The picture as characters, so that a brain without eyes can check it too. */
function asText(w, h, px) { const names = new Map(), sign = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'; let out = ''; for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) { const c = px[y * w + x]; if (!c || !c[3]) { out += '.'; continue; } const k = c.join(); if (!names.has(k)) names.set(k, sign[names.size % sign.length]); out += names.get(k); } out += '\n'; } return out; }

const pixelTool = (projectDir, trackBefore) => ({
  name: 'pixel_image', kind: 'design', mutating: true,
  description: 'Malt ein kleines PNG, zum Beispiel eine 16x16-Textur für Minecraft. Am leichtesten mit shapes: Formen mit Koordinaten von 0,0 (oben links) bis 15,15, spätere liegen oben. line und rect gehen von at bis to, circle hat radius, noise streut colors (für Stein und Erz). outline zieht einen Rand um alles. Oder rows: je Bildzeile eine Zeichenkette, jedes Zeichen ein Pixel, Farben in palette, "." ist durchsichtig.',
  schema: z.object({
    path: z.string().describe('endet auf .png'), size: z.number().int().min(8).max(128).optional().describe('Kantenlänge, sonst 16'),
    shapes: z.array(z.object({ type: z.enum(['line', 'rect', 'circle', 'pixel', 'noise']), at: z.array(z.number()).length(2), to: z.array(z.number()).length(2).optional(), radius: z.number().optional(), width: z.number().int().min(1).max(64).optional(), color: z.string().optional(), colors: z.array(z.string()).optional() })).max(200).optional().describe('z. B. [{"type":"line","at":[4,11],"to":[13,2],"width":2,"color":"#e0115f"}]'),
    outline: z.string().optional(), rows: z.array(z.string()).min(1).max(128).optional(), palette: z.record(z.string(), z.string()).optional().describe('nur zu rows, z. B. {"a":"#7a0014"}'),
  }),
  async run(inp, ctx) {
    const abs = await ctx.perms.checkPath(inp.path, 'write', projectDir(ctx)); if (!/\.png$/i.test(abs)) throw new Error('Der Dateiname muss auf .png enden.'); const texture = TEXTURE.test(abs); let w, h, px, note = '';
    if (inp.shapes && inp.shapes.length) { w = h = inp.size || 16; px = draw(w, inp.shapes, inp.outline); if (!px.some(Boolean)) throw new Error(`Das Bild wäre leer: Keine Form liegt zwischen 0,0 und ${w - 1},${h - 1}.`); }
    else if (inp.rows) {
      let rows = inp.rows.map((r) => [...r]); w = Math.max(...rows.map((r) => r.length)); h = rows.length; if (w > 128) throw new Error('Höchstens 128 Pixel breit.'); const uneven = rows.some((r) => r.length !== w);
      if (texture && h < 8 && w >= 2 * h) throw new Error(`Das sind nur ${h} Zeilen, eine Textur ist 16 breit und 16 hoch. Nimm shapes statt rows, das ist leichter: Formen mit Koordinaten von 0,0 bis 15,15, zum Beispiel {"type":"line","at":[4,11],"to":[13,2],"width":2,"color":"#e0115f"}.`);
      if (texture && (uneven || (w !== h && h % w))) { rows = square(rows); note = ' Die Zeilen waren nicht gleich lang oder das Bild nicht quadratisch, ich habe es eingepasst.'; } else if (uneven) { rows = rows.map((r) => [...r, ...Array(w - r.length).fill('.')]); note = ' Kurze Zeilen habe ich durchsichtig aufgefüllt.'; }
      h = rows.length; w = rows[0].length; const pal = new Map([['.', null], [' ', null], ...Object.entries(inp.palette || {}).map(([k, c]) => [k, color(c)])]); px = []; for (const [y, r] of rows.entries()) for (const ch of r) { if (!pal.has(ch)) throw new Error(`Für das Zeichen „${ch}“ (Zeile ${y + 1}) fehlt die Farbe in palette.`); px.push(pal.get(ch)); }
    } else throw new Error('Gib shapes an (Formen mit Koordinaten) oder rows mit palette.');
    const buf = Buffer.alloc(w * h * 4); px.forEach((c, i) => c && buf.set(c, i * 4)); const data = png(w, h, buf); if (ctx.perms.approvePlan) await ctx.perms.approvePlan({ title: 'Bild speichern', detail: abs }); await trackBefore(ctx, abs); await fsp.mkdir(path.dirname(abs), { recursive: true }); await fsp.writeFile(abs, data); ctx.perms.log({ type: 'file-write', path: abs, bytes: data.length });
    return { text: `${w}x${h} Pixel gespeichert: ${abs}${note}${w <= 32 && h <= 32 ? `\nSo sieht es aus (gleiche Buchstaben, gleiche Farbe):\n${asText(w, h, px)}` : ''}`, display: { type: 'pixel', path: abs, width: w, height: h, url: 'data:image/png;base64,' + data.toString('base64') } };
  },
});
module.exports = { png, color, pixelTool, draw, square };
