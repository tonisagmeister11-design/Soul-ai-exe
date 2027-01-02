// Small shared helpers: elements, icons, formats, messages.
import { esc } from './markdown.js';
export { esc };
export const $ = (s, r = document) => r.querySelector(s);
export const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
export const base = (p) => String(p || '').split(/[\\/]/).pop();
export const num = (n, d = 0) => Number(n || 0).toLocaleString('de-DE', { maximumFractionDigits: d });
export const bytes = (n) => (n < 1000 ? num(n) + ' B' : n < 1e6 ? num(n / 1e3, 1) + ' KB' : n < 1e9 ? num(n / 1e6, 1) + ' MB' : num(n / 1e9, 1) + ' GB');
export const took = (ms) => (ms < 950 ? num(ms) + ' ms' : ms < 60000 ? num(ms / 1000, ms < 10000 ? 1 : 0) + ' s' : ((s) => `${Math.floor(s / 60)} min ${s % 60} s`)(Math.round(ms / 1000)));
export const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'gerade eben' : s < 3600 ? `vor ${Math.floor(s / 60)} min` : s < 86400 ? `vor ${Math.floor(s / 3600)} h` : new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }); };
const P = {
  chat: 'M4 5h16v11H9l-5 4z', team: 'M12 8a3 3 0 1 0 0-.01M5 14a2.4 2.4 0 1 0 0-.01M19 14a2.4 2.4 0 1 0 0-.01M7 20c.4-3 2.3-5 5-5s4.6 2 5 5', brain: 'M12 5a3 3 0 0 0-5.6-1.300A3.2 3.2 0 0 0 4 9a3.5 3.5 0 0 0 .3 6A3.3 3.3 0 0 0 9 20a3 3 0 0 0 3-2zM12 5a3 3 0 0 1 5.6-1.300A3.2 3.2 0 0 1 20 9a3.5 3.5 0 0 1-.3 6A3.3 3.3 0 0 1 15 20a3 3 0 0 1-3-2M8 10c1 0 2 .6 2 2M16 10c-1 0-2 .6-2 2',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6', book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11', bolt: 'M13 3 5 14h6l-1 7 8-11h-6z', folder: 'M3 7V5h7l2 3h9v11H3z', clock: 'M12 3a9 9 0 1 0 .01 0M12 7v5l3.5 2', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', gear: 'M12 8.500a3.5 3.5 0 1 0 .01 0M12 3v2.500M12 18.500V21M4.2 7.500l2.2 1.300M17.6 15.200l2.2 1.300M4.2 16.500l2.2-1.300M17.6 8.800l2.2-1.3', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6 6 18', max: 'M4 10V4h6M20 14v6h-6M4 4l7 7M20 20l-7-7',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14', file: 'M6 3h8l4 4v14H6zM14 3v4h4', edit: 'M4 20h4L19 9l-4-4L4 16z', search: 'M10.5 4a6.5 6.5 0 1 0 .01 0M20 20l-4.8-4.8', term: 'M4 6l6 6-6 6M12 18h8', globe: 'M12 3a9 9 0 1 0 .01 0M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18', eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12M12 9.300a2.7 2.7 0 1 0 .01 0', mouse: 'M5 3l14 8-6 2-2 6z', keys: 'M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M8 14h8', pen: 'M4 20c3 0 4-1 4-3a2.5 2.5 0 0 0-4 0c0 1.5-.5 3-2 3M8.5 15 19 4.500a1.8 1.8 0 0 1 2.5 2.500L11 17.5', cube: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.5 8-4.500M12 12v9', win: 'M3 5h18v14H3zM3 9h18', box: 'M4 8l8-4 8 4v9l-8 4-8-4zM8 6l8 4', spark: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z', think: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 11c.5.5.5 1 .5 1.500h6c0-.5 0-1 .5-1.500A6 6 0 0 0 12 3', note: 'M5 4h14v12l-4 4H5zM15 20v-4h4M8 9h8M8 13h5',
};
export const icon = (n) => `<svg viewBox="0 0 24 24"><path d="${P[n] || P.spark}"/></svg>`;
export function toast(text, kind = '') { const t = h(`<div class="toast ${kind}">${esc(text)}</div>`); $('#toasts').append(t); setTimeout(() => { t.classList.add('bye'); setTimeout(() => t.remove(), 220); }, kind ? 7000 : 3600); while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove(); }
export const oops = (e) => toast(e.message || String(e), 'err');
export function lightbox(src) { const b = h('<div class="lightbox"><img alt=""></div>'); b.firstChild.src = src; b.onclick = () => b.remove(); document.body.append(b); }
export function links(root) { root.querySelectorAll('a[data-href]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); window.soul.openLink(a.dataset.href); }; }); root.querySelectorAll('pre .copy').forEach((b) => { b.onclick = () => { navigator.clipboard.writeText(b.parentElement.querySelector('code').innerText); b.textContent = 'Kopiert'; }; }); }
/** Question in the middle of the window. buttons: [{label, value, cls}] */
export function ask({ title, text = '', detail = '', extra = null, buttons, critical = false }) {
  return new Promise((resolve) => {
    const d = h(`<div class="dialog ${critical ? 'crit' : ''}" role="dialog" aria-modal="true"><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${detail ? `<pre>${esc(detail)}</pre>` : ''}<div class="a"></div></div>`); if (extra) d.querySelector('.a').before(extra);
    const host = $('#ask'), wrap = h('<div></div>'); const close = (v) => { wrap.remove(); removeEventListener('keydown', key, true); resolve(v); }; const key = (e) => { if (e.key === 'Escape' && host.lastElementChild === wrap) { e.stopPropagation(); close(null); } };
    for (const b of buttons) { const x = h(`<button class="btn ${b.cls || ''}">${esc(b.label)}</button>`); x.onclick = () => close(typeof b.value === 'function' ? b.value() : b.value); d.querySelector('.a').append(x); }
    wrap.append(d); host.append(wrap); addEventListener('keydown', key, true); const first = d.querySelector('input,textarea') || (critical ? d.querySelector('.btn') : d.querySelector('.btn.go')); if (first) first.focus();
  });
}
