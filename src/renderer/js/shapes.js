// Every form the being can take, as point clouds with the same number of points. Points are paired left-to-right between
// forms so a change reads as a flow, and shuffled with one fixed permutation so that any prefix is a fair sample.
import { noise3, fbm3, mulberry32 } from './noise.js';

const TAU = Math.PI * 2;
const sphere = (r) => { const u = r() * TAU, c = 2 * r() - 1, s = Math.sqrt(1 - c * c); return [s * Math.cos(u), c, s * Math.sin(u)]; };

function brainPoint(r) {
  const q = r();
  if (q < 0.1) { const d = sphere(r); if (d[1] > 0.35) d[1] *= 0.4; const f = 1 + 0.04 * Math.sin(d[1] * 38 + noise3(d[0] * 3, d[1] * 3, d[2] * 3) * 2); return [d[0] * 0.62 * f, d[1] * 0.32 * f - 0.5, d[2] * 0.42 * f - 0.72]; }
  if (q < 0.13) { const a = r() * TAU, h = r(), w = 0.13 + 0.03 * (1 - h); return [Math.cos(a) * w, -0.42 - h * 0.62, -0.32 - h * 0.18 + Math.sin(a) * w * 0.8]; }
  const d = sphere(r), side = Math.sign(d[0]) || 1; let x = d[0] * 0.98, y = d[1] * 0.8, z = d[2] * 1.22;
  if (y < -0.2) y = -0.2 + (y + 0.2) * 0.55;
  x += side * Math.exp(-((y + 0.28) ** 2) * 14) * Math.exp(-((z - 0.05) ** 2) * 2.5) * 0.12; z += 0.08 * Math.max(0, d[2]) * (1 - Math.abs(d[1]));
  y -= Math.exp(-(d[0] * d[0]) * 90) * Math.max(0, d[1]) * 0.16;
  const ridge = 1 - Math.abs(noise3(x * 4.2 + side * 7, y * 4.2, z * 4.2)); if (ridge < 0.72 && r() < 0.62) return brainPoint(r); // folds stay darker than ridges
  const lat = Math.exp(-((y + 0.02 - z * 0.35) ** 2) * 60) * Math.exp(-((Math.abs(x) - 0.9) ** 2) * 12), s = (1 + 0.075 * Math.pow(ridge, 2.4) + 0.025 * fbm3(x * 2.2, y * 2.2, z * 2.2, 3) - lat * 0.05) * (r() < 0.12 ? 0.55 + r() * 0.4 : 1);
  return [x * s + side * 0.035, y * s + 0.1, z * s];
}

/** Points on a drawing: outlines dense, surface loose, with some thickness. */
function drawn(n, r, draw, { size = 2.6, depth = 0.22, w = 640, h = 640 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = g.strokeStyle = '#fff'; g.lineCap = g.lineJoin = 'round'; draw(g, w, h);
  const a = g.getImageData(0, 0, w, h).data, on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && a[(y * w + x) * 4 + 3] > 120, edge = [], fill = [];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (on(x, y)) (on(x - 3, y) && on(x + 3, y) && on(x, y - 3) && on(x, y + 3) ? fill : edge).push(x, y);
  const out = new Array(n), k = size / h;
  for (let i = 0; i < n; i++) { const e = r() < 0.62 || !fill.length, l = e ? edge : fill, j = (r() * (l.length / 2) | 0) * 2, z = e ? (r() - 0.5) : (r() < 0.5 ? -0.5 : 0.5); out[i] = [(l[j] + r() - w / 2) * k, -(l[j + 1] + r() - h / 2) * k, z * depth]; }
  return out;
}
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const onLine = (a, b, t, j, r) => [a[0] + (b[0] - a[0]) * t + (r() - 0.5) * j, a[1] + (b[1] - a[1]) * t + (r() - 0.5) * j, a[2] + (b[2] - a[2]) * t + (r() - 0.5) * j];

const FORMS = {
  brain: (n, r) => many(n, () => brainPoint(r).map((v) => v * 1.12)),
  spark: (n, r) => many(n, () => sphere(r).map((v) => v * 0.05 * r())),
  galaxy: (n, r) => many(n, () => { const arm = (r() * 3 | 0) / 3 * TAU, q = Math.pow(r(), 0.6), a = arm + q * 5.4 + (r() - 0.5) * (0.9 - q * 0.45), R = q * 3.1; return [Math.cos(a) * R, (r() - 0.5) * 0.34 * (1.25 - q), Math.sin(a) * R]; }),
  word: (n, r) => drawn(n, r, (g, w, h) => { g.font = '800 200px Unbounded'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SOUL', w / 2, h / 2); }, { size: 1.55, depth: 0.2, w: 1000, h: 300 }),
  globe: (n, r) => many(n, () => { const q = r(); if (q < 0.24) { const lat = ((r() * 9 | 0) - 4) / 5 * 1.3, a = r() * TAU; return [Math.cos(lat) * Math.cos(a) * 1.18, Math.sin(lat) * 1.18, Math.cos(lat) * Math.sin(a) * 1.18]; } if (q < 0.44) { const lon = (r() * 12 | 0) / 12 * TAU, b = (r() - 0.5) * Math.PI; return [Math.cos(b) * Math.cos(lon) * 1.18, Math.sin(b) * 1.18, Math.cos(b) * Math.sin(lon) * 1.18]; } for (let k = 0; k < 24; k++) { const d = sphere(r); if (fbm3(d[0] * 1.7 + 3, d[1] * 1.7, d[2] * 1.7, 4) > 0.07) return d.map((v) => v * 1.2); } return sphere(r).map((v) => v * 1.17); }),
  code: (n, r) => drawn(n, r, (g, w, h) => { g.lineWidth = 46; g.beginPath(); g.moveTo(190, 190); g.lineTo(62, 320); g.lineTo(190, 450); g.moveTo(450, 190); g.lineTo(578, 320); g.lineTo(450, 450); g.moveTo(368, 150); g.lineTo(272, 490); g.stroke(); void w; void h; }, { size: 2.9, depth: 0.42 }),
  cursor: (n, r) => { const m = Math.round(n * 0.7); return [...drawn(m, r, (g) => { g.beginPath(); g.moveTo(210, 110); g.lineTo(210, 480); g.lineTo(300, 398); g.lineTo(362, 534); g.lineTo(428, 504); g.lineTo(368, 372); g.lineTo(490, 366); g.closePath(); g.fill(); }, { size: 2.7, depth: 0.34 }), ...many(n - m, () => { const a = r() * TAU, R = [0.55, 0.95, 1.4][r() * 3 | 0]; return [-0.42 + Math.cos(a) * R, 0.84 + Math.sin(a) * R * 0.32, Math.sin(a) * R]; })]; },
  eye: (n, r) => { const m = Math.round(n * 0.62); return [...many(m, () => { const q = r(); if (q < 0.2) return sphere(r).map((v, i) => v * 0.17 + (i === 2 ? 0.2 : 0)); const a = r() * TAU, R = 0.24 + Math.pow(r(), 0.7) * 0.36, wob = Math.sin(a * 42) * 0.02; return [Math.cos(a) * (R + wob), Math.sin(a) * (R + wob), 0.24 - R * R * 0.4]; }), ...many(n - m, () => { const t = r() * 2 - 1, up = r() < 0.5 ? 1 : -1, ly = (r() < 0.75 ? 0 : (r() - 0.5) * 0.24); return [t * 1.4, up * (0.72 + ly) * (1 - t * t) + ly * 0.2, -Math.abs(t) * 0.35 + (r() - 0.5) * 0.05]; })]; },
  cube: (n, r) => { const C = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z]))), E = []; for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if (C[i].filter((v, k) => v !== C[j][k]).length === 1) E.push([C[i], C[j]]); return many(n, () => { const q = r(), k = q < 0.5 ? 0.92 : q < 0.72 ? 0.46 : 0, e = E[r() * 12 | 0]; if (k) return onLine(e[0], e[1], r(), 0.03, r).map((v) => v * k); if (q < 0.86) { const c = C[r() * 8 | 0]; return onLine(c.map((v) => v * 0.46), c.map((v) => v * 0.92), r(), 0.02, r); } const f = r() * 3 | 0, s = r() < 0.5 ? -1 : 1, p = [(r() * 9 | 0) / 4.5 - 1, (r() * 9 | 0) / 4.5 - 1]; const o = []; let u = 0; for (let i = 0; i < 3; i++) o.push(i === f ? s * 0.92 : (p[u++] + 0.11) * 0.92); return o; }); },
  gear: (n, r) => drawn(n, r, (g, w, h) => { g.translate(w / 2, h / 2); g.beginPath(); const T = 10; for (let i = 0; i <= T * 4; i++) { const a = (i + 0.5) / (T * 4) * TAU, R = i % 4 < 2 ? 262 : 206; g.lineTo(Math.cos(a) * R, Math.sin(a) * R); } g.closePath(); g.moveTo(104, 0); g.arc(0, 0, 104, 0, TAU, true); g.fill('evenodd'); }, { size: 2.8, depth: 0.5 }),
  ribbon: (n, r) => many(n, () => { const t = r() * TAU, w = (r() - 0.5) * 0.34, x = Math.sin(t) + 2 * Math.sin(2 * t), y = Math.cos(t) - 2 * Math.cos(2 * t), z = -Math.sin(3 * t); return [x * 0.42 + w * Math.cos(t * 1.5), y * 0.42 + w * Math.sin(t * 1.5), z * 0.42 + w * 0.6]; }),
  team: (n, r) => { const P = [[0, 0, 0], ...many(6, (i) => { const a = i / 6 * TAU + 0.3; return [Math.cos(a) * 1.18, Math.sin(a * 2) * 0.26, Math.sin(a) * 1.18]; })]; return many(n, () => { const q = r(); if (q < 0.3) return sphere(r).map((v) => v * 0.4); if (q < 0.86) { const c = P[1 + (r() * 6 | 0)], R = 0.21 * (r() < 0.8 ? 1 : r()); return sphere(r).map((v, i) => v * R + c[i]); } const i = 1 + (r() * 6 | 0); return onLine(P[0], r() < 0.7 ? P[i] : P[1 + (i % 6)], r(), 0.02, r); }); },
  helix: (n, r) => many(n, () => { const q = r(), t = (r() - 0.5) * 2, a = t * 5.2; if (q < 0.74) { const s = q < 0.37 ? 0 : Math.PI; return [Math.cos(a + s) * 0.62 + (r() - 0.5) * 0.09, t * 1.45, Math.sin(a + s) * 0.62 + (r() - 0.5) * 0.09]; } const k = Math.round(t * 11) / 11, b = k * 5.2, m = r() * 2 - 1; return [Math.cos(b) * 0.62 * m, k * 1.45 + (r() - 0.5) * 0.02, Math.sin(b) * 0.62 * m]; }),
  ring: (n, r) => many(n, () => { const a = r() * TAU, l = r() * 5 | 0, R = 0.62 + l * 0.17; return [Math.cos(a) * R, Math.sin(a) * R, (r() - 0.5) * 0.05 + (l % 2 ? 0.05 : -0.05)]; }),
  broken: (n, r) => many(n, () => { const p = brainPoint(r), k = 1.25 + 0.9 * Math.max(0, noise3(p[0] * 2.4 + 9, p[1] * 2.4, p[2] * 2.4) + 0.25); return p.map((v) => v * k); }),
};
let perm = null;
export function form(name, n) {
  const r = mulberry32(name.length * 7919 + name.charCodeAt(0)); const pts = FORMS[name](n, r), key = pts.map((p) => p[0] * 0.8 + p[1] * 0.25 + r() * 0.55), order = key.map((_, i) => i).sort((a, b) => key[a] - key[b]);
  if (!perm || perm.length !== n) { const q = mulberry32(99); perm = Uint32Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = q() * (i + 1) | 0; [perm[i], perm[j]] = [perm[j], perm[i]]; } }
  const out = new Float32Array(n * 3); for (let i = 0; i < n; i++) out.set(pts[order[i]], perm[i] * 3); return out;
}
export const FORM_NAMES = Object.keys(FORMS);
