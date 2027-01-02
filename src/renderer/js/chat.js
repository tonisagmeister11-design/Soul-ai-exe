// The conversation: messages, the live work log and the results.
import * as Logo from './logo.js';
import { $, h, esc, num, took, icon, links, oops, base } from './ui.js';
import { markdown, highlight } from './markdown.js';
import { iconOf, sentence, remark, details, langOf } from './steps.js';
import { piece, keyOf, isPiece } from './pieces.js';

export class Chat {
  constructor(el, app) { this.el = el; this.app = app; this.stick = true; el.addEventListener('scroll', () => { this.stick = el.scrollHeight - el.scrollTop - el.clientHeight < 90; }); this.pieces = new Map(); this.reset(); }
  reset() { this.el.innerHTML = ''; this.pieces.clear(); this.turn = null; }
  down(force) { if (force) this.stick = true; if (this.stick && !this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.el.scrollTop = this.el.scrollHeight; }); }
  add(x) { this.el.append(x); this.down(); return x; }

  user(text, atts = []) { const m = h(`<div class="me"><div>${esc(text)}${atts.length ? `<small>${atts.map((a) => esc(a.name)).join(', ')}</small>` : ''}</div></div>`); this.add(m); this.down(true); }
  sys(text, err) { this.add(h(`<div class="sys ${err ? 'err' : ''}">${esc(text)}</div>`)); }

  // ---- one answer
  begin(name) { const el = h(`<div class="soul">${name && name !== 'Soul' ? `<div class="by">${esc(name)}</div>` : ''}</div>`); this.add(el); this.turn = { el, work: null, steps: new Map(), n: 0, t0: Date.now(), text: null, think: null, last: null }; return this.turn; }
  t(name) { return this.turn || this.begin(name); }
  dots(on, label) { const t = this.turn; if (!t) return; if (t.dots) { t.dots.remove(); t.dots = null; } if (on) { t.dots = h(`<div class="dots">${Logo.svg({ glow: false })}</div>`); Logo.animate(t.dots, document.body.classList.contains('reduced') ? 'rest' : 'think'); if (label) t.dots.title = label; t.el.append(t.dots); this.down(); } }
  work() {
    const t = this.t(); if (t.work) return t.work; this.endText(); const d = h('<details class="work live" open><summary><span>Arbeitet</span></summary><div></div></details>'); t.el.append(d); t.work = { el: d, list: d.lastChild, n: 0, t0: Date.now(), bad: 0 }; return t.work;
  }
  closeWork() { const t = this.turn, w = t && t.work; if (!w) return; t.work = null; this.endThink(); w.el.classList.remove('live'); const n = w.n; if (!n && !w.list.children.length) return w.el.remove(); w.el.querySelector('summary span').textContent = n ? `${num(n)} ${n === 1 ? 'Schritt' : 'Schritte'}, ${took(Date.now() - w.t0)}${w.bad ? `, ${w.bad} mit Fehler` : ''}` : `Nachgedacht, ${took(Date.now() - w.t0)}`; if ((n > 1 || !n) && !this.app.code.on) w.el.open = false; }
  step(ic, html, cls = '') { const s = h(`<div class="step ${cls}">${icon(ic)}<div class="t">${html}</div><div class="m"></div><div class="x" hidden></div></div>`); this.work().list.append(s); this.down(); return s; }
  unfold(s, node, open) { const x = s.lastElementChild; x.replaceChildren(node); x.hidden = !open; s.classList.add('can'); s.querySelector('.t').onclick = () => { x.hidden = !x.hidden; }; }

  thinking(delta) { const t = this.t(); this.dots(false); if (!t.think) { const s = this.step('think', 'Denkt nach', 'run'); const b = h('<div class="think"></div>'); this.unfold(s, b, true); t.think = { s, b, t0: Date.now() }; } t.think.b.append(delta); t.think.b.scrollTop = 1e6; this.down(); }
  endThink() { const t = this.turn; if (!t || !t.think) return; const { s, t0 } = t.think; t.think = null; s.classList.remove('run'); s.querySelector('.t').textContent = 'Nachgedacht'; s.querySelector('.m').textContent = took(Date.now() - t0); s.lastElementChild.hidden = true; }

  text(delta) {
    const t = this.t(); this.dots(false); if (!t.text) { if (!delta.trim()) return; delta = delta.replace(/^\s+/, ''); this.closeWork(); t.text = { el: h('<div class="text live"></div>'), raw: '' }; t.el.append(t.text.el); }
    t.text.raw += delta; if (!t.text.raf) t.text.raf = requestAnimationFrame(() => { if (!t.text) return; t.text.raf = 0; t.text.el.innerHTML = markdown(t.text.raw); this.down(); });
  }
  endText() { const t = this.turn, x = t && t.text; if (!x) return; cancelAnimationFrame(x.raf); x.el.innerHTML = markdown(x.raw); x.el.classList.remove('live'); links(x.el); this.app.code.links(t.el); t.text = null; }

  // ---- tools
  pending(id, name) { const t = this.t(); this.dots(false); this.endThink(); if (t.steps.has(id)) return t.steps.get(id); const s = this.step(iconOf(name), sentence(name, {}), 'run'); s.querySelector('.m').innerHTML = '<span class="spin"></span>'; const o = { s, name, buf: '', input: {}, t0: Date.now() }; t.steps.set(id, o); t.work.n++; return o; }
  input(id, name, p) { // code appears while it is being written
    const o = this.pending(id, name); if (p.action && p.action !== o.input.action) { o.input.action = p.action; this.label(o); } if (p.path && p.path !== o.input.path) { o.input.path = p.path; this.label(o); } if (p.title && !o.input.name) { o.input.name = o.input.title = p.title; this.label(o); } if (p.agents) { o.s.querySelector('.t').innerHTML = `Startet Agenten: <b>${p.agents.map(esc).join(', ')}</b>`; }
    for (const f of ['content', 'new_text', 'code', 'script', 'svg', 'plan']) if (p[f + 'Delta'] != null) { o.buf = (p[f + 'Offset'] ? o.buf : '') + p[f + 'Delta']; if (!o.code) { o.code = h('<pre class="code live"><code></code></pre>'); this.unfold(o.s, o.code, true); } o.lang = f === 'svg' ? 'html' : f === 'script' ? 'python' : f === 'code' ? 'js' : langOf(o.input.path); }
    if (p.commandDelta != null) { o.cmd = (p.commandOffset ? o.cmd || '' : '') + p.commandDelta; o.input.command = o.cmd; this.label(o); }
    if (o.code && !o.raf) o.raf = requestAnimationFrame(() => { o.raf = 0; if (o.done) return; const lines = o.buf.split('\n'), tail = lines.slice(-60); o.code.firstChild.innerHTML = highlight(tail.join('\n'), o.lang); o.code.scrollTop = 1e6; o.s.querySelector('.m').innerHTML = `${num(lines.length)} Zeilen <span class="spin"></span>`; this.down(); }); return o;
  }
  label(o) { o.s.querySelector('.t').innerHTML = sentence(o.name, o.input); }
  start(id, name, input) { const o = this.pending(id, name); o.input = { ...o.input, ...input }; this.label(o); o.s.querySelector('.m').innerHTML = '<span class="spin"></span>'; o.t0 = Date.now(); return o; }
  progress(id, p) {
    const t = this.turn, o = t && t.steps.get(id); if (!o || o.done) return;
    if (p.phase === 'output') { o.out = ((o.out || '') + p.chunk).slice(-9000); if (!o.term) { o.term = h('<pre class="term"></pre>'); const b = h('<div></div>'); if (o.code) o.code.remove(); b.append(o.term); this.unfold(o.s, b, true); if (o.phases) b.prepend(o.phases); } o.term.textContent = o.out; o.term.scrollTop = 1e6; }
    else if (p.phase === 'step') { if (!o.phases) { o.phases = h('<div class="steps" style="padding:0 0 8px"></div>'); if (o.term) o.term.before(o.phases); else this.unfold(o.s, h('<div></div>'), true), o.s.lastElementChild.firstChild.append(o.phases); } let e = [...o.phases.children].find((c) => c.dataset.l === p.label); if (!e) { e = h('<span></span>'); e.dataset.l = p.label; o.phases.append(e); } e.className = p.state; e.innerHTML = `${p.state === 'on' ? '<span class="spin"></span>' : ''}${esc(p.label)}`; }
    else if (p.message) { let d = o.s.querySelector('.d'); if (!d) { d = h('<div class="d"></div>'); o.s.lastElementChild.before(d); } d.textContent = p.message; } this.down();
  }
  end(id, r, { fresh = true } = {}) {
    const o = this.pending(id, r.name); o.done = true; const t = this.turn, d = r.display; if (r.input) { o.input = r.input; this.label(o); } o.s.classList.remove('run'); const dd = o.s.querySelector('.d'); if (dd) dd.remove();
    if (d && !Object.keys(o.input).length) { o.input = { path: d.path, query: d.query, url: d.url, name: d.name || d.title, title: d.title, command: d.command, content: d.content, target: d.detail, id: d.id }; for (const k in o.input) if (o.input[k] == null) delete o.input[k]; if (Object.keys(o.input).length) this.label(o); }
    o.s.querySelector('.m').textContent = [remark(d), r.ms > 1500 ? took(r.ms) : ''].filter(Boolean).join(', ');
    if (!r.ok) { o.s.classList.add('bad'); t.work.bad++; const e = h(`<div class="d">${esc(String(r.text || '').split('\n').find((l) => l.trim()) || 'Fehler').slice(0, 240)}</div>`); o.s.lastElementChild.before(e); }
    if (d && d.path) o.s.dataset.path = d.path; const coding = this.app.code.on, x = details(r.name, d, r); if (x && coding && d && d.type === 'file-diff') x.open = (d.added || 0) + (d.removed || 0) <= 40; this.app.code.links(t.el); if (x) { if (x.open) { if (t.last && !coding) t.last.hidden = true; t.last = o.s.lastElementChild; } this.unfold(o.s, x.el, x.open && fresh); } else { o.s.lastElementChild.hidden = true; if (!o.term) { o.s.classList.remove('can'); o.s.querySelector('.t').onclick = null; } }
    if (r.ok && isPiece(d)) this.result(d, { fresh }); this.down();
  }
  result(d, { fresh = true, by = '' } = {}) {
    if (this.app.code.on && d.type === 'preview') return; const k = keyOf(d), old = k && this.pieces.get(k), el = piece(d, { fresh, app: this.app }); if (!el) return; if (by) el.querySelector('header span').textContent = [by, el.querySelector('header span').textContent].filter(Boolean).join(', ');
    if (k) this.pieces.set(k, el); if (old && old.isConnected && this.turn && this.turn.el.contains(old)) { el.style.animation = 'none'; old.replaceWith(el); return; } if (old && d.type === 'todos') old.remove(); const t = this.turn; if (t) t.el.append(el); else this.add(el); this.down();
  }
  finish() { const t = this.turn; if (!t) return; this.dots(false); this.endText(); this.closeWork(); if (!t.el.querySelector(':scope > :not(.by)')) t.el.remove(); this.turn = null; }
  discard() { const t = this.turn; if (!t) return; this.dots(false); if (t.text) { t.text.el.remove(); t.text = null; } if (t.think) { t.think.s.remove(); t.think = null; } for (const [id, o] of t.steps) if (!o.done) { o.s.remove(); t.steps.delete(id); if (t.work) t.work.n--; } }
  changes(c) {
    const n = c.files.length; const u = h(`<div class="undo"><span>${n} ${n === 1 ? 'Datei' : 'Dateien'} geändert: ${esc(c.files.slice(0, 3).map((f) => base(f.path)).join(', '))}${n > 3 ? ' …' : ''}</span></div>`); if (!c.reverted) { const b = h('<button class="btn sm">Rückgängig</button>'); b.onclick = async () => { b.disabled = true; try { const r = await window.soul.revertChanges(c.turnId); this.sys(`Rückgängig gemacht: ${r.restored.length} wiederhergestellt, ${r.removed.length} neue Dateien entfernt${r.skipped.length ? `, ${r.skipped.length} übersprungen` : ''}.`); b.remove(); } catch (e) { b.disabled = false; oops(e); } }; u.append(b); } this.add(u);
  }
  /** Shows a stored conversation again. */
  load(ui) {
    this.reset(); for (const m of ui || []) {
      if (m.role === 'user') { this.finish(); this.user(m.text, m.attachments || []); } else if (m.role === 'system') { this.finish(); this.sys(m.text, m.error); } else if (m.role === 'changes') { this.finish(); this.changes(m); }
      else if (m.role === 'assistant') { this.t(m.model); for (const s of m.segments || []) { if (s.type === 'text') { this.text(s.text); this.endText(); } else if (s.type === 'thinking') { this.thinking(s.text); this.endThink(); } else if (s.type === 'tool') { this.pending(s.toolId, s.name); try { this.end(s.toolId, { ...s }, { fresh: false }); } catch {} } } }
    } this.finish(); this.el.querySelectorAll('.work').forEach((w) => { const s = w.querySelector('summary span'); s.textContent = s.textContent.replace(/, [\d,.]+ ?(ms|s)(?=,|$)/, ''); w.open = false; }); this.el.querySelectorAll('.step .m').forEach((m) => { if (/^\d+ ms$/.test(m.textContent)) m.textContent = ''; }); this.down(true);
  }
  empty() { return !this.el.children.length || !!$('.hello', this.el); }
}
