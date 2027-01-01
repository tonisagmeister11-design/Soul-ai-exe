'use strict';
// Finds the drawing area and the colour palette of any painting program by looking at the picture of the screen, as a person would.
// img: { data: BGRA bytes, width, height }, all rectangles in screen pixels.

const at = (img, x, y) => { const i = (y * img.width + x) * 4; return [img.data[i + 2], img.data[i + 1], img.data[i]]; };
const clampBox = (b, img) => { const x = Math.max(0, Math.round(b.x)), y = Math.max(0, Math.round(b.y)); return { x, y, w: Math.min(img.width, Math.round(b.x + b.w)) - x, h: Math.min(img.height, Math.round(b.y + b.h)) - y }; };

/** The largest blank rectangle inside the window. */
function findCanvas(img, win, cell = 6) {
  const b = clampBox(win, img), cols = Math.floor(b.w / cell), rows = Math.floor(b.h / cell); if (cols < 12 || rows < 10) return null;
  const h = new Array(cols).fill(0); let best = null;
  const blank = (c, r) => { for (const [dx, dy] of [[0, 0], [cell - 1, 0], [cell >> 1, cell >> 1], [0, cell - 1], [cell - 1, cell - 1]]) { const p = at(img, b.x + c * cell + dx, b.y + r * cell + dy); if (p[0] < 250 || p[1] < 250 || p[2] < 250) return false; } return true; };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) h[c] = blank(c, r) ? h[c] + 1 : 0;
    const st = []; // largest rectangle under the skyline
    for (let c = 0; c <= cols; c++) { const v = c < cols ? h[c] : 0; let s = c; while (st.length && st[st.length - 1][1] >= v) { const [p, q] = st.pop(); s = p; const area = q * (c - p); if (q && (!best || area > best.area)) best = { area, x: b.x + p * cell, y: b.y + (r - q + 1) * cell, w: (c - p) * cell, h: q * cell }; } st.push([s, v]); }
  }
  return best && best.w >= 120 && best.h >= 90 ? { x: best.x, y: best.y, w: best.w, h: best.h } : null;
}

/** Colour fields: many small, evenly filled squares or circles of the same size, mostly in different colours. */
function findPalette(img, win) {
  const k = win.w * win.h > 9e6 ? 3 : win.w * win.h > 2.6e6 ? 2 : 1; // large screens: every second or third pixel is enough
  if (k > 1) { const w = Math.floor(img.width / k), h = Math.floor(img.height / k), data = Buffer.alloc(w * h * 4); for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { const i = (y * k * img.width + x * k) * 4; data[o] = img.data[i]; data[o + 1] = img.data[i + 1]; data[o + 2] = img.data[i + 2]; } return palette({ data, width: w, height: h }, { x: win.x / k, y: win.y / k, w: win.w / k, h: win.h / k }).map((p) => ({ ...p, x: Math.round(p.x * k), y: Math.round(p.y * k), w: p.w * k, h: p.h * k })); }
  return palette(img, win);
}
function palette(img, win) {
  const b = clampBox(win, img); if (b.w < 80 || b.h < 60) return [];
  const seen = new Uint8Array(b.w * b.h), found = [], stack = [];
  for (let y = 0; y < b.h; y += 3) for (let x = 0; x < b.w; x += 3) {
    if (seen[y * b.w + x]) continue; const c = at(img, b.x + x, b.y + y); let n = 0, x0 = x, x1 = x, y0 = y, y1 = y, big = false; stack.length = 0; stack.push(x, y); seen[y * b.w + x] = 1;
    while (stack.length) {
      const v = stack.pop(), u = stack.pop(); n++; if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; if (x1 - x0 > 52 || y1 - y0 > 52) big = true;
      for (const [p, q] of [[u + 1, v], [u - 1, v], [u, v + 1], [u, v - 1]]) { if (p < 0 || q < 0 || p >= b.w || q >= b.h || seen[q * b.w + p]) continue; const d = at(img, b.x + p, b.y + q); if (Math.abs(d[0] - c[0]) + Math.abs(d[1] - c[1]) + Math.abs(d[2] - c[2]) > 9) continue; seen[q * b.w + p] = 1; stack.push(p, q); }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1; if (!big && w >= 8 && h >= 8 && w / h > 0.7 && w / h < 1.43 && n / (w * h) > 0.68) found.push({ x: b.x + ((x0 + x1) >> 1), y: b.y + ((y0 + y1) >> 1), w, h, rgb: c });
  }
  let best = [], score = 0;
  for (const f of found) {
    const same = found.filter((g) => Math.abs(g.w - f.w) <= 2 && Math.abs(g.h - f.h) <= 2 && found.some((o) => o !== g && Math.abs(o.w - g.w) <= 2 && Math.abs(o.h - g.h) <= 2 && ((Math.abs(o.y - g.y) <= 2 && Math.abs(o.x - g.x) < g.w * 2.2) || (Math.abs(o.x - g.x) <= 2 && Math.abs(o.y - g.y) < g.h * 2.2))));
    const count = new Map(); for (const g of same) { const k = g.rgb.join(); count.set(k, (count.get(k) || 0) + 1); }
    const real = same.filter((g) => count.get(g.rgb.join()) < 3); // the same tone many times over: empty slots
    const distinct = new Set(real.map((g) => g.rgb.join())).size; if (distinct > score) { score = distinct; best = real; }
  }
  return score >= 6 ? best.sort((p, q) => p.y - q.y || p.x - q.x) : [];
}

function lab([r, g, b]) {
  const f = (v) => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; }, R = f(r), G = f(g), B = f(b), t = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const X = t((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), Y = t(0.2126 * R + 0.7152 * G + 0.0722 * B), Z = t((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
/** The field that looks most like the wanted colour. */
function nearest(rgb, palette) { const a = lab(rgb); let best = null, d = Infinity; for (const p of palette) { const q = lab(p.rgb), e = (a[0] - q[0]) ** 2 + (a[1] - q[1]) ** 2 + (a[2] - q[2]) ** 2; if (e < d) { d = e; best = p; } } return best; }

const far = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
/** Gives every wanted colour a field. Two clearly different colours do not end up in the same field when another one fits almost as well, otherwise a door vanishes in its wall. Returns { pick: Map, same: [[rgb, rgb], …] }. */
function assign(wanted, palette) {
  const list = new Map(); for (const c of wanted) list.set(c.join(), c); const pick = new Map(), same = [], order = [...list.values()].map((c) => ({ c, fits: palette.map((p) => ({ p, d: far(c, p.rgb) })).sort((a, b) => a.d - b.d) })).filter((o) => o.fits.length).sort((a, b) => a.fits[0].d - b.fits[0].d);
  const clash = (c, p) => order.find((o) => pick.get(o.c.join()) === p && far(o.c, c) > 9);
  for (const { c, fits } of order) { const f = fits.find((x) => x.d <= fits[0].d + 32 && !clash(c, x.p)) || fits[0], other = clash(c, f.p); if (other) same.push([other.c, c]); pick.set(c.join(), f.p); }
  return { pick, same };
}

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/** Where Soul's small window covers the least of what is being worked on. */
function freeCorner(area, avoid, sizes = [[380, 488], [340, 380], [320, 300]], gap = 12) {
  let best = null;
  for (const [w, h] of sizes) for (const [r, d] of [[1, 1], [1, 0], [0, 1], [0, 0]]) { const box = { x: r ? area.x + area.w - w - gap : area.x + gap, y: d ? area.y + area.h - h - gap : area.y + gap, w, h }, cost = avoid ? overlap(box, avoid) : 0; if (!best || cost < best.cost) best = { ...box, cost }; if (!cost) return best; }
  return best;
}
module.exports = { findCanvas, findPalette, nearest, assign, overlap, freeCorner };
