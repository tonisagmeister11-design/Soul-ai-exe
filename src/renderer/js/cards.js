// Visual workspaces shown inside the chat. Every visible step is driven by real tool events from SOUL's
// main process (tool_pending / tool_input / tool_start / tool_progress / tool_end) – nothing is simulated.
import { esc, highlight, markdown } from './markdown.js';
import { Studio, buildInStudio } from './studio3d.js';
import { sfx } from './sfx.js';

export const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const fmtBytes = (n) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
const base = (p) => String(p || '').split(/[\\/]/).pop();
const langOf = (p) => (String(p).split('.').pop() || '').toLowerCase();
let api = null; // { toast, lightbox, openLink }
export function diffHtml(text) {
  return String(text || '').split('\n').map((l) => {
    const cls = l.startsWith('@@') ? 'hunk' : l.startsWith('+++') || l.startsWith('---') ? 'meta' : l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : '';
    return `<span class="dl-${cls || 'ctx'}">${esc(l) || ' '}</span>`;
  }).join('');
}
export function setCardApi(a) { api = a; }

class Card {
  constructor(kind, label, title) {
    this.kind = kind;
    this.el = h(`<div class="card ${kind}"><div class="scan"></div><div class="ch"><span class="k">${esc(label)}</span><span class="t">${esc(title || '')}</span><span class="st"></span><span class="acts"></span></div></div>`);
    this.tEl = this.el.querySelector('.t'); this.stEl = this.el.querySelector('.st'); this.acts = this.el.querySelector('.acts');
  }
  title(t) { this.tEl.textContent = t; }
  status(text, busy = false) { this.stEl.innerHTML = (busy ? '<span class="spinner"></span>' : '') + esc(text || ''); this.el.classList.toggle('active', !!busy); }
  action(label, fn, title) { const b = h(`<button title="${esc(title || label)}">${esc(label)}</button>`); b.onclick = fn; this.acts.appendChild(b); return b; }
  expandable() {
    const b = this.action('⤢', () => { this.el.classList.toggle('expanded'); b.textContent = this.el.classList.contains('expanded') ? '✕' : '⤢'; setTimeout(() => dispatchEvent(new Event('resize')), 50); }, 'Groß anzeigen');
  }
}

// ---------------------------------------------------------------- code workspace
export class CodeCard extends Card {
  constructor() {
    super('code', 'DEV WORKSPACE', 'Entwicklung');
    this.steps = h(`<div class="steps">${['PROJEKT', 'DATEIEN', 'CODE', 'BEFEHLE', 'TESTS', 'VORSCHAU'].map((s) => `<span class="s" data-s="${s}">${s}</span>`).join('')}</div>`);
    this.ws = h(`<div class="devws"><div class="tree"></div><div class="code"><div class="path">–</div><pre></pre></div></div>`);
    this.term = h(`<div class="terminal hidden"></div>`);
    this.el.append(this.steps, this.ws, this.term);
    this.tree = this.ws.querySelector('.tree'); this.pathEl = this.ws.querySelector('.path'); this.pre = this.ws.querySelector('pre');
    this.files = new Map(); this.tools = new Map(); this.cur = null;
    this.expandable();
  }
  step(name, state = 'on') {
    for (const s of this.steps.children) if (s.classList.contains('on')) { s.classList.remove('on'); s.classList.add('done'); }
    const e = this.steps.querySelector(`[data-s="${name}"]`); if (!e) return;
    e.classList.remove('done', 'fail'); e.classList.add(state);
  }
  fileEntry(rel, isNew) {
    let e = this.files.get(rel);
    if (!e) {
      e = { el: h(`<div class="f${isNew ? ' new' : ''}" title="${esc(rel)}">${esc(rel)}</div>`), content: '' };
      e.el.onclick = () => this.show(rel);
      this.files.set(rel, e); this.tree.appendChild(e.el);
    }
    return e;
  }
  show(rel) {
    const e = this.files.get(rel); if (!e) return;
    this.cur = rel;
    for (const x of this.files.values()) x.el.classList.toggle('cur', x === e);
    this.pathEl.textContent = rel + (e.diff ? `  ·  Diff +${e.added || 0} / -${e.removed || 0}` : '');
    if (e.diff) { this.pre.innerHTML = diffHtml(e.diff); this.pre.classList.add('diff'); }
    else { this.pre.classList.remove('diff'); this.renderCode(e.content, langOf(rel)); }
  }
  setDiff(rel, d) { const e = this.fileEntry(rel, false); e.diff = d.diff; e.added = d.added; e.removed = d.removed; this.show(rel); }
  logLine(html) { this.term.classList.remove('hidden'); this.term.appendChild(h(`<div>${html}</div>`)); this.term.scrollTop = this.term.scrollHeight; }
  renderCode(text, lang) {
    const lines = highlight(text, lang).split('\n');
    this.pre.innerHTML = lines.map((l) => `<span class="ln">${l || ' '}</span>`).join('');
    const box = this.ws.querySelector('.code'); box.scrollTop = box.scrollHeight;
  }
  pending(toolId, name) {
    this.tools.set(toolId, { name });
    if (name === 'project_open') { this.step('PROJEKT'); this.status('Projekt wird vorbereitet', true); }
    else if (name === 'write_file' || name === 'edit_file') { this.step('CODE'); this.status('SOUL schreibt Code …', true); }
    else if (name === 'run_command' || name === 'start_process') { this.step('BEFEHLE'); this.status('Befehl wird vorbereitet', true); }
    else if (name === 'show_preview') { this.step('VORSCHAU'); this.status('Vorschau wird geöffnet', true); }
    else if (name === 'glob_files' || name === 'grep_search' || name === 'read_file' || name === 'list_files') this.status('analysiert den Code …', true);
    else if (name === 'multi_edit') { this.step('CODE'); this.status('bearbeitet Code …', true); }
    else if (name === 'git') { this.step('BEFEHLE'); this.status('Git …', true); }
    else this.status(name, true);
  }
  input(toolId, pv) {
    const t = this.tools.get(toolId); if (!t) return;
    if ((t.name === 'write_file' || t.name === 'edit_file') && pv.path) {
      const field = t.name === 'write_file' ? 'content' : 'new_text';
      const e = this.fileEntry(pv.path, t.name === 'write_file');
      if (pv[field + 'Delta'] !== undefined) {
        if (pv[field + 'Offset'] === 0) { e.content = ''; e.diff = null; }
        e.content = e.content + pv[field + 'Delta'];
        if (this.cur !== pv.path) this.show(pv.path); else this.renderCode(e.content, langOf(pv.path));
        this.status(`schreibt ${base(pv.path)} · ${e.content.split('\n').length} Zeilen`, true);
      }
      t.path = pv.path;
    }
    if (t.name === 'run_command' && pv.commandDelta !== undefined) { t.cmd = (pv.commandOffset ? (t.cmd || '') : '') + pv.commandDelta; }
  }
  start(toolId, name, inp) {
    const t = this.tools.get(toolId) || {}; this.tools.set(toolId, { ...t, name });
    if (name === 'run_command' || name === 'start_process') {
      this.term.classList.remove('hidden');
      const isTest = /\b(test|pytest|jest|vitest|mocha|unittest|gradle\w*\s+test|mvn\s+test|cargo test|go test)\b/i.test(inp.command || '');
      this.tools.get(toolId).isTest = isTest;
      this.step(isTest ? 'TESTS' : 'BEFEHLE');
      this.term.appendChild(h(`<div class="cmd">${esc(inp.command)}</div>`));
      this.status(isTest ? 'Tests laufen …' : 'Befehl läuft …', true);
      this.term.scrollTop = this.term.scrollHeight;
    }
    if (name === 'write_file' || name === 'edit_file') this.step('DATEIEN');
    if (name === 'read_file' || name === 'list_files') { this.status(name === 'read_file' ? 'liest ' + base(inp.path) : 'analysiert Struktur', true); if (name === 'read_file') this.logLine(`<span class="ex">📄 liest ${esc(inp.path || '')}${inp.start_line ? ` (Zeilen ${inp.start_line}–${inp.end_line || ''})` : ''}</span>`); }
    if (name === 'git') { this.term.classList.remove('hidden'); this.term.appendChild(h(`<div class="cmd">git ${esc(inp.action)} ${esc((inp.args || []).join(' '))}</div>`)); }
  }
  progress(toolId, p) {
    if (p.phase === 'output' && p.chunk) {
      const span = document.createElement('span'); span.textContent = p.chunk.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
      if (p.stream === 'stderr') span.style.color = '#ffb3c0';
      this.term.appendChild(span);
      if (this.term.childNodes.length > 1500) this.term.removeChild(this.term.firstChild);
      this.term.scrollTop = this.term.scrollHeight;
    }
  }
  end(toolId, name, ok, text, d) {
    const t = this.tools.get(toolId) || {};
    if (!ok) { this.status('Fehler: ' + String(text).slice(0, 90)); if (t.isTest) this.step('TESTS', 'fail'); return; }
    if (!d) { this.status('bereit'); return; }
    if (d.type === 'project') {
      this.title(`${d.project.name} · ${d.project.type}`); this.step('PROJEKT', 'done');
      for (const it of (d.tree || []).filter((x) => !x.dir).slice(0, 60)) this.fileEntry(it.path, false);
      this.status('Projekt aktiv');
    }
    if (d.type === 'tree') { for (const it of (d.items || []).filter((x) => !x.dir).slice(0, 120)) this.fileEntry(it.path, false); this.status('Struktur gelesen'); }
    if (d.type === 'file-write') { const r = d.rel || base(d.path); const e = this.fileEntry(r, !d.existed); e.saved = d.path; if (d.diff) this.setDiff(r, d); this.status(`${d.existed ? 'aktualisiert' : 'erstellt'}: ${r} (${d.lines} Zeilen${d.existed ? `, +${d.added} / -${d.removed}` : ''})`); }
    if (d.type === 'file-edit') { const e = this.fileEntry(d.rel || base(d.path), false); e.content = `--- vorher\n${d.old}\n+++ nachher\n${d.new}`; this.show(d.rel || base(d.path)); this.status('bearbeitet: ' + (d.rel || base(d.path))); }
    if (d.type === 'file-diff') { const r = d.rel || base(d.path); this.setDiff(r, d); this.status(`bearbeitet: ${r} (+${d.added} / -${d.removed})`); }
    if (d.type === 'search') {
      this.logLine(`<span class="cmd">${d.mode === 'grep' ? 'grep' : 'glob'} ${esc(d.query)}</span>`);
      this.logLine(`<span class="ex">${d.count} Treffer${d.files != null ? ` in ${d.files} Dateien` : ''}</span>`);
      for (const it of (d.items || []).slice(0, 12)) this.logLine(`<span style="color:#7fb7c9">${esc(it)}</span>`);
      this.status(`${d.count} Treffer für „${String(d.query).slice(0, 30)}“`);
    }
    if (d.type === 'file-delete') this.status('gelöscht: ' + base(d.path));
    if (d.type === 'terminal') {
      if (d.git && d.output) { const o = h(`<div class="gitout"></div>`); o.innerHTML = /^(diff --git|@@)/m.test(d.output) ? diffHtml(d.output) : esc(d.output); this.term.appendChild(o); }
      this.term.appendChild(h(`<div class="ex ${d.code === 0 ? '' : 'bad'}">exit ${d.code}</div>`));
      this.term.scrollTop = this.term.scrollHeight;
      if (t.isTest) this.step('TESTS', d.code === 0 ? 'done' : 'fail');
      this.status(`${t.isTest ? 'Tests' : 'Befehl'} beendet (Code ${d.code})`);
    }
    if (d.type === 'process') { this.status(`Prozess ${d.name} ${d.running ? 'läuft' : 'beendet'}${d.urls && d.urls.length ? ' · ' + d.urls[0] : ''}`); }
    if (d.type === 'preview') this.showPreview(d.url, d.title);
  }
  showPreview(url, title) {
    this.step('VORSCHAU', 'done');
    if (this.preview) this.preview.remove();
    this.preview = h(`<div><iframe class="preview-frame" sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-modals allow-popups" allow="autoplay; fullscreen; gamepad"></iframe><div class="preview-bar"><span class="dot ok"></span><span class="u">${esc(url)}</span><button class="btn sm ghost rl">Neu laden</button><button class="btn sm ghost ob">Im Browser</button></div></div>`);
    const fr = this.preview.querySelector('iframe'); fr.src = url;
    this.preview.querySelector('.rl').onclick = () => { fr.src = url; };
    this.preview.querySelector('.ob').onclick = () => api.openLink(url);
    this.el.appendChild(this.preview);
    this.status('Live-Vorschau bereit – direkt hier testen'); sfx.done();
  }
  restore(seg) {
    const d = seg.display;
    if (d && d.type === 'preview') {
      // the local preview server of an earlier session is gone: restart it on demand
      this.step('VORSCHAU', 'done');
      const bar = h(`<div class="preview-bar"><span class="dot"></span><span class="u">${esc(d.rel || d.url)}</span><button class="btn sm primary">Vorschau starten</button></div>`);
      bar.querySelector('button').onclick = async () => {
        try { const url = d.root ? await window.soul.servePreview(d.root, d.rel) : d.url; bar.remove(); this.showPreview(url, d.title); }
        catch (e) { api.toast(e.message, 'err'); }
      };
      this.el.appendChild(bar); this.status('Vorschau verfügbar'); return;
    }
    if (d) this.end('r' + Math.random(), seg.name, seg.ok, seg.text, d); else this.status(seg.ok ? seg.name : 'Fehler');
  }
}

// ---------------------------------------------------------------- 3D model
export class ModelCard extends Card {
  constructor() {
    super('model3d', '3D STUDIO', '3D-Modell');
    this.view = h(`<div class="viewport3d"><div class="overlay"></div><div class="stream"></div><div class="phase"></div><div class="success">SOUL – 3D MODEL<br>SUCCESSFULLY CREATED</div><div class="hint"></div></div>`);
    this.steps = h(`<div class="steps">${['WORKSPACE', 'GEOMETRY', 'MESH', 'MATERIALS', 'LIGHTING', 'FINAL', 'EXPORT'].map((s) => `<span class="s" data-s="${s}">${s}</span>`).join('')}</div>`);
    this.dl = h(`<div class="downloads"></div>`);
    this.el.append(this.steps, this.view, this.dl);
    this.overlay = this.view.querySelector('.overlay'); this.phaseEl = this.view.querySelector('.phase'); this.streamEl = this.view.querySelector('.stream');
    this.expandable();
    this.status('wartet auf Modellbeschreibung', true);
  }
  setStep(name, state = 'on') {
    for (const s of this.steps.children) if (s.classList.contains('on')) { s.classList.remove('on'); s.classList.add('done'); }
    const e = this.steps.querySelector(`[data-s="${name}"]`); if (e) { e.classList.remove('done'); e.classList.add(state); }
  }
  pending() { this.status('SOUL entwirft die Bauteile …', true); this.phaseEl.textContent = 'MODELLBESCHREIBUNG WIRD GENERIERT'; }
  input(toolId, pv) {
    if (pv.spec) {
      if (pv.spec.name) this.title(pv.spec.name);
      this.streamEl.innerHTML = `<div>Materialien: <b>${pv.spec.materials}</b></div><div>Bauteile empfangen: <b>${pv.spec.parts}</b></div>${(pv.spec.recent || []).map((n) => `<div>+ ${esc(n)}</div>`).join('')}`;
      this.status(`Spezifikation wird empfangen · ${pv.spec.parts} Bauteile`, true);
    }
  }
  start(toolId, name) { if (name === 'blender_run_script') { this.phaseEl.textContent = 'BLENDER ARBEITET IM HINTERGRUND'; this.status('Blender läuft', true); } }
  progress(toolId, p) { if (p.phase === 'output' && p.chunk) { this.overlay.textContent = p.chunk.slice(-300); } }
  async build({ spec, formats, version }) {
    this.title(`${spec.name}${version > 1 ? ' · v' + version : ''}`);
    this.streamEl.innerHTML = '';
    this.status('Aufbau läuft', true);
    const phaseMap = { workspace: 'WORKSPACE', geometry: 'GEOMETRY', mesh: 'MESH', materials: 'MATERIALS', lighting: 'LIGHTING', final: 'FINAL', export: 'EXPORT' };
    this.studio = new Studio(this.view, {
      onPhase: (k, label) => { this.setStep(phaseMap[k]); this.phaseEl.textContent = label; },
      onStats: (s) => { if (s.warn) { this.streamEl.innerHTML += `<div style="color:#ffb547">⚠ ${esc(s.warn)}</div>`; return; } this.overlay.innerHTML = `<div>Bauteile <b>${s.parts}/${s.total}</b></div><div>Vertices <b>${s.vertices.toLocaleString('de-DE')}</b></div><div>Dreiecke <b>${s.triangles.toLocaleString('de-DE')}</b></div>`; },
    });
    this.view.addEventListener('frozen', () => this.addActivate(), { once: true });
    const res = await buildInStudio(this.studio, spec, formats, { beforePresentation: () => { this.view.querySelector('.success').classList.add('show'); sfx.success(); setTimeout(() => this.view.querySelector('.success').classList.remove('show'), 2600); } });
    this.overlay.innerHTML += `<div>Aufbauzeit <b>${(res.stats.buildMs / 1000).toFixed(1)} s</b></div>`;
    this.view.querySelector('.hint').textContent = 'Ziehen: drehen · Scrollen: zoomen · Rechts: verschieben';
    this.status('Export wird geschrieben und geprüft …', true);
    this.dl.innerHTML = formats.map((f) => `<div class="dl"><div class="fmt">${f.toUpperCase()}</div><div><div class="nm">${esc(spec.name)}.${f}</div><div class="sz">wird gespeichert & geprüft …</div></div><button class="btn sm" disabled>Download</button><div class="dlbar"><i style="width:40%"></i></div></div>`).join('');
    return res;
  }
  setFiles(files, previewSrc) {
    this.setStep('EXPORT', 'done');
    this.phaseEl.textContent = '';
    this.dl.innerHTML = '';
    for (const f of files) {
      const row = h(`<div class="dl"><div class="fmt">${f.format.toUpperCase()}</div><div><div class="nm" title="${esc(f.path)}">${esc(base(f.path))}</div><div class="sz">${fmtBytes(f.size)} · ${f.verified ? '<span class="v">✓ geprüft</span>' : `<span class="x">✗ ${esc(f.problem || 'fehlerhaft')}</span>`}</div></div><div class="inline"><button class="btn sm ghost rv" title="Im Ordner zeigen">Ordner</button><button class="btn sm primary dlb" ${f.verified ? '' : 'disabled'}>Download</button></div><div class="dlbar"><i style="width:100%"></i></div></div>`);
      row.querySelector('.dlb').onclick = async () => { try { const r = await window.soul.saveAs(f.path); if (!r.canceled) api.toast('Gespeichert: ' + r.path); } catch (e) { api.toast(e.message, 'err'); } };
      row.querySelector('.rv').onclick = () => window.soul.reveal(f.path).catch((e) => api.toast(e.message, 'err'));
      this.dl.appendChild(row);
    }
    const ok = files.filter((f) => f.verified).length;
    this.status(`${ok}/${files.length} Dateien erstellt und geprüft`);
    this.files = files;
    if (previewSrc && !this.studio) this.showSnapshot(previewSrc);
  }
  showSnapshot(src) {
    const img = h(`<img class="snap" src="${src}">`); this.view.appendChild(img); this.addActivate();
  }
  addActivate() {
    const glb = (this.files || []).find((f) => f.format === 'glb' && f.verified);
    if (!glb || this.view.querySelector('.activate')) return;
    const b = h(`<button class="btn activate">Interaktiv ansehen</button>`);
    b.onclick = async () => {
      b.remove(); this.view.querySelectorAll('.snap').forEach((x) => x.remove());
      try { const buf = await window.soul.readFile(glb.path); this.studio = new Studio(this.view, {}); this.view.addEventListener('frozen', () => this.addActivate(), { once: true }); await this.studio.loadGlb(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)); }
      catch (e) { api.toast('Modell konnte nicht geladen werden: ' + e.message, 'err'); }
    };
    this.view.appendChild(b);
  }
  end(toolId, name, ok, text, d) {
    if (!ok) { this.status('Fehler: ' + String(text).slice(0, 120)); this.phaseEl.textContent = ''; for (const s of this.steps.children) if (s.classList.contains('on')) s.classList.replace('on', 'fail'); return; }
    if (d && d.type === 'model-file') { // Blender export
      this.title(base(d.path));
      this.setFiles([{ format: d.format, path: d.path, size: d.size, verified: d.verified }]);
      if (d.data && d.format === 'glb') {
        const bin = Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0));
        this.studio = new Studio(this.view, {}); this.studio.loadGlb(bin.buffer).catch((e) => api.toast(e.message, 'err'));
        this.phaseEl.textContent = '';
      }
    }
    if (d && d.type === 'terminal') { this.status(`Blender beendet (Code ${d.code}) – keine Exportdatei`); this.overlay.textContent = d.output.slice(-400); }
  }
  async restore(seg) {
    const d = seg.display;
    if (!seg.ok || !d) { this.status(seg.ok ? 'abgeschlossen' : 'Fehler: ' + String(seg.text).slice(0, 100)); return; }
    this.title(d.name ? `${d.name}${d.version > 1 ? ' · v' + d.version : ''}` : base(d.path));
    for (const s of this.steps.children) s.classList.add('done');
    const files = d.files || (d.path ? [{ format: d.format, path: d.path, size: d.size, verified: d.verified }] : []);
    let src = null;
    if (files[0]) { try { const dir = files[0].path.replace(/[\\/][^\\/]+$/, ''); const buf = await window.soul.readFile(dir + '/preview.png'); src = URL.createObjectURL(new Blob([buf], { type: 'image/png' })); } catch {} }
    this.files = files; this.setFiles(files, null);
    if (src) this.showSnapshot(src); else this.addActivate();
    if (d.stats) this.overlay.innerHTML = `<div>Bauteile <b>${d.stats.parts}</b></div><div>Vertices <b>${(d.stats.vertices || 0).toLocaleString('de-DE')}</b></div><div>Dreiecke <b>${(d.stats.triangles || 0).toLocaleString('de-DE')}</b></div>`;
  }
}

// ---------------------------------------------------------------- design / images
export class DesignCard extends Card {
  constructor() {
    super('design', 'DESIGN STUDIO', 'Design');
    this.canvas = h(`<div class="design-canvas"><div class="live"></div></div>`);
    this.foot = h(`<div class="foot"><span class="info"></span></div>`);
    this.el.append(this.canvas, this.foot); this.live = this.canvas.querySelector('.live'); this.svgText = '';
    this.expandable();
  }
  pending(toolId, name) { this.status(name === 'generate_image' ? 'Bildauftrag wird formuliert' : 'Leinwand vorbereitet – Komposition entsteht', true); }
  input(toolId, pv) {
    if (pv.title) this.title(pv.title);
    if (pv.svgDelta !== undefined) { this.svgText = (pv.svgOffset ? this.svgText : '') + pv.svgDelta; this.live.textContent = this.svgText.slice(-1800); this.status(`Vektorelemente entstehen · ${(this.svgText.match(/<(path|rect|circle|ellipse|polygon|line|text|g)\b/g) || []).length} Elemente`, true); }
  }
  start(toolId, name, inp) { if (name === 'generate_image') { this.title(inp.title || 'Bild'); this.live.textContent = 'Prompt: ' + inp.prompt; this.status('Externer Bilddienst (OpenAI) arbeitet …', true); } }
  progress(toolId, p) { if (p.message) this.status(p.message, true); }
  end(toolId, name, ok, text, d) {
    if (!ok) { this.status('Fehler'); this.live.textContent = text; return; }
    this.show(d);
  }
  show(d) {
    if (!d) return;
    this.canvas.innerHTML = '';
    const src = d.type === 'design' ? 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(d.svg))) : d.dataUrl;
    if (!src) { this.canvas.innerHTML = '<div class="live">Vorschau nicht im Verlauf gespeichert – Datei im Ordner öffnen.</div>'; }
    else { const img = h(`<img alt="">`); img.src = src; img.onclick = () => api.lightbox(src); this.canvas.appendChild(img); }
    this.title(d.title);
    this.status(d.type === 'design' ? `SVG ${d.width}×${d.height}` : d.provider);
    this.foot.querySelector('.info').textContent = d.path;
    const mk = (label, fn, primary) => { const b = h(`<button class="btn sm ${primary ? 'primary' : ''}">${label}</button>`); b.onclick = fn; this.foot.appendChild(b); };
    mk('Ordner', () => window.soul.reveal(d.path));
    if (d.type === 'design') mk('PNG exportieren', () => this.exportPng(src, d), false);
    mk('Download', async () => { const r = await window.soul.saveAs(d.path); if (!r.canceled) api.toast('Gespeichert: ' + r.path); }, true);
  }
  async exportPng(src, d) {
    const img = new Image(); img.src = src; await img.decode();
    const scale = Math.min(4, 2048 / Math.max(d.width, d.height));
    const c = document.createElement('canvas'); c.width = Math.round(d.width * scale); c.height = Math.round(d.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const r = await window.soul.saveData(c.toDataURL('image/png'), (d.title || 'design').replace(/[^\w-]+/g, '_') + '.png');
    if (!r.canceled) api.toast('PNG gespeichert: ' + r.path);
  }
  restore(seg) { if (seg.ok && seg.display) this.show(seg.display); else this.status(seg.ok ? '' : 'Fehler'); }
}

// ---------------------------------------------------------------- blueprint
export class BlueprintCard extends Card {
  constructor() {
    super('blueprint', 'BLUEPRINT STUDIO', 'Bauplan');
    this.body = h(`<div class="bp"><div class="live" style="font:12px var(--mono);color:var(--muted)">Bauplan wird entworfen …</div></div>`);
    this.foot = h(`<div class="foot"><span class="info"></span></div>`);
    this.el.append(this.body, this.foot); this.expandable();
  }
  pending() { this.status('Architektur wird analysiert', true); }
  input(toolId, pv) {
    if (pv.blueprint) {
      if (pv.blueprint.title) this.title(pv.blueprint.title);
      this.body.querySelector('.live') && (this.body.querySelector('.live').innerHTML = `Phasen: <b>${pv.blueprint.phases}</b> · Aufgaben: <b>${pv.blueprint.tasks}</b><br>${(pv.blueprint.recent || []).map((t) => '+ ' + esc(t)).join('<br>')}`);
      this.status(`entsteht · ${pv.blueprint.phases} Phasen / ${pv.blueprint.tasks} Aufgaben`, true);
    }
  }
  end(toolId, name, ok, text, d) { if (!ok) { this.status('Fehler'); this.body.textContent = text; return; } this.render(d); }
  render(d) {
    if (!d || !d.blueprint) return;
    const b = d.blueprint; this.title(b.title);
    const all = b.phases.flatMap((p) => p.tasks); const done = all.filter((t) => t.status === 'done').length;
    this.body.innerHTML = '';
    this.body.appendChild(h(`<div><div class="goal">${esc(b.goal || '')}</div><div class="prog" title="${done}/${all.length} erledigt"><i style="width:${all.length ? (done / all.length) * 100 : 0}%"></i></div></div>`));
    if (b.tech_stack && b.tech_stack.length) this.body.appendChild(h(`<div class="tech">${b.tech_stack.map((t, i) => `<span style="animation-delay:${i * 60}ms">${esc(t)}</span>`).join('')}</div>`));
    if (b.architecture && b.architecture.nodes.length) this.body.appendChild(this.archSvg(b.architecture));
    const ph = h(`<div class="phases"></div>`);
    b.phases.forEach((p, i) => {
      const col = h(`<div class="ph" style="animation-delay:${300 + i * 180}ms"><h4>${esc(p.name)}</h4><div class="pg">${esc(p.goal || '')}</div></div>`);
      p.tasks.forEach((t, j) => col.appendChild(h(`<div class="task ${t.status || ''}" style="animation-delay:${400 + i * 180 + j * 70}ms"><div class="id">${esc(t.id)}${t.estimate ? ' · <span class="est">' + esc(t.estimate) + '</span>' : ''}</div><div class="tt">${esc(t.title)}</div>${t.depends_on && t.depends_on.length ? `<div class="dep">← ${t.depends_on.map(esc).join(', ')}</div>` : ''}</div>`)));
      ph.appendChild(col);
    });
    this.body.appendChild(ph);
    if (b.risks && b.risks.length) this.body.appendChild(h(`<div class="risks"><b>Risiken:</b> ${b.risks.map(esc).join(' · ')}</div>`));
    this.status(`${b.phases.length} Phasen · ${all.length} Aufgaben · ${done} erledigt`);
    this.foot.innerHTML = '<span class="info"></span>';
    this.foot.querySelector('.info').textContent = (d.files || [])[0] || '';
    for (const f of d.files || []) { const bt = h(`<button class="btn sm">${f.endsWith('.md') ? 'Markdown' : 'JSON'}</button>`); bt.onclick = async () => { const r = await window.soul.saveAs(f); if (!r.canceled) api.toast('Gespeichert: ' + r.path); }; this.foot.appendChild(bt); }
    const sv = h(`<button class="btn sm primary">Diagramm (SVG)</button>`);
    sv.onclick = async () => { const svg = this.body.querySelector('svg.arch'); if (!svg) return; const r = await window.soul.saveData(new XMLSerializer().serializeToString(svg), (b.title || 'bauplan').replace(/[^\w-]+/g, '_') + '.svg'); if (!r.canceled) api.toast('Gespeichert: ' + r.path); };
    this.foot.appendChild(sv);
  }
  archSvg(arch) {
    const nodes = arch.nodes, edges = arch.edges.filter((e) => nodes.find((n) => n.id === e.from) && nodes.find((n) => n.id === e.to));
    const rank = new Map(nodes.map((n) => [n.id, 0]));
    for (let k = 0; k < nodes.length; k++) for (const e of edges) if (rank.get(e.to) <= rank.get(e.from) && e.from !== e.to) rank.set(e.to, Math.min(rank.get(e.from) + 1, 8));
    const cols = new Map(); for (const n of nodes) { const r = rank.get(n.id); if (!cols.has(r)) cols.set(r, []); cols.get(r).push(n); }
    const NW = 150, NH = 46, GX = 70, GY = 22;
    const ncol = Math.max(...cols.keys()) + 1, maxRows = Math.max(...[...cols.values()].map((c) => c.length));
    const W = ncol * NW + (ncol - 1) * GX + 40, H = maxRows * NH + (maxRows - 1) * GY + 40;
    const pos = new Map();
    for (const [r, list] of cols) list.forEach((n, i) => { const colH = list.length * NH + (list.length - 1) * GY; pos.set(n.id, { x: 20 + r * (NW + GX), y: (H - colH) / 2 + i * (NH + GY) }); });
    const colorOf = (k) => ({ ui: '#4ff3ff', frontend: '#4ff3ff', backend: '#3a8bff', api: '#3a8bff', service: '#3a8bff', db: '#19e6c1', database: '#19e6c1', storage: '#19e6c1', external: '#ffb547', ai: '#8a7dff' }[String(k || '').toLowerCase()] || '#7fdcff');
    let s = `<svg class="arch" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" style="max-height:${Math.min(420, H + 20)}px"><defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="#4ff3ff"/></marker><style>.e{fill:none;stroke:#4ff3ff;stroke-width:1.4;stroke-opacity:.55;stroke-dasharray:6 5;animation:flow 1.2s linear infinite}@keyframes flow{to{stroke-dashoffset:-22}}.n{animation:nin .5s ease both}@keyframes nin{from{opacity:0;transform:translateY(6px)}}.el{font:10px Segoe UI,sans-serif;fill:#7b98ab}</style></defs><rect width="100%" height="100%" fill="#050d18"/>`;
    edges.forEach((e, i) => {
      const a = pos.get(e.from), b = pos.get(e.to); const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2;
      const back = x2 <= x1; const mx = (x1 + x2) / 2;
      const d = back ? `M${a.x + NW / 2},${a.y + NH} C${a.x + NW / 2},${a.y + NH + 40} ${b.x + NW / 2},${b.y + NH + 40} ${b.x + NW / 2},${b.y + NH}` : `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
      s += `<path class="e" d="${d}" marker-end="url(#ah)" style="animation-delay:${i * 80}ms"/>`;
      if (e.label) s += `<text class="el" x="${back ? (a.x + b.x + NW) / 2 : mx}" y="${back ? Math.max(a.y, b.y) + NH + 34 : (y1 + y2) / 2 - 5}" text-anchor="middle">${esc(e.label)}</text>`;
    });
    nodes.forEach((n, i) => {
      const p = pos.get(n.id), c = colorOf(n.kind);
      s += `<g class="n" style="animation-delay:${i * 90}ms"><rect x="${p.x}" y="${p.y}" width="${NW}" height="${NH}" rx="9" fill="#0a1a2c" stroke="${c}" stroke-opacity=".8"/><rect x="${p.x}" y="${p.y}" width="4" height="${NH}" rx="2" fill="${c}"/><text x="${p.x + 14}" y="${p.y + 20}" font-family="Segoe UI,sans-serif" font-size="12" font-weight="600" fill="#e6fbff">${esc(n.label.slice(0, 20))}</text><text x="${p.x + 14}" y="${p.y + 36}" font-family="Segoe UI,sans-serif" font-size="10" fill="${c}">${esc(n.kind || 'Modul')}</text><title>${esc(n.detail || n.label)}</title></g>`;
    });
    return h(s + '</svg>');
  }
  restore(seg) { if (seg.ok && seg.display) this.render(seg.display); else this.status(seg.ok ? '' : 'Fehler'); }
}

// ---------------------------------------------------------------- PC control timeline
const PC_ICONS = { open_application: '▣', open_url: '⌁', open_path: '▤', list_windows: '☰', focus_window: '◎', take_screenshot: '◩', mouse_action: '➚', keyboard_action: '⌨', system_info: 'ⓘ' };
export class PcCard extends Card {
  constructor() { super('pc', 'PC CONTROL', 'Aktionen auf Ihrem PC'); this.tl = h(`<div class="timeline"></div>`); this.el.appendChild(this.tl); this.evs = new Map(); }
  pending(toolId, name) { this.status('bereitet Aktion vor', true); }
  start(toolId, name, inp) {
    const detail = inp.target || inp.url || inp.path || inp.title || (inp.action ? `${inp.action} ${inp.x ?? ''} ${inp.y ?? ''}` : '') || inp.keys || (inp.text ? '„' + inp.text.slice(0, 80) + '“' : '');
    const ev = h(`<div class="ev"><div class="i">${PC_ICONS[name] || '•'}</div><div><div>${esc(labelPc(name))}</div><div class="d">${esc(detail)}</div></div><div class="ms"><span class="spinner"></span></div></div>`);
    this.tl.appendChild(ev); this.evs.set(toolId, ev); this.status(labelPc(name), true);
  }
  end(toolId, name, ok, text, d) {
    let ev = this.evs.get(toolId);
    if (!ev) { this.start(toolId, name, {}); ev = this.evs.get(toolId); }
    ev.querySelector('.ms').textContent = ok ? '✓' : '✗';
    if (!ok) { ev.classList.add('bad'); ev.querySelector('.d').textContent = text; }
    if (d && d.type === 'screenshot' && d.dataUrl) { const img = h(`<img class="shot" alt="Screenshot">`); img.src = d.dataUrl; img.onclick = () => api.lightbox(d.dataUrl); ev.children[1].appendChild(img); }
    else if (ok && name === 'list_windows') ev.querySelector('.d').textContent = text.split('\n').length + ' Fenster gefunden';
    else if (ok && name === 'system_info') ev.querySelector('.d').textContent = 'Systeminformationen gelesen';
    this.status(ok ? 'Aktion ausgeführt' : 'Aktion fehlgeschlagen');
  }
  restore(seg) { this.start(seg.toolId, seg.name, {}); this.end(seg.toolId, seg.name, seg.ok, seg.text, seg.display); }
}
function labelPc(n) { return ({ open_application: 'Programm öffnen', open_url: 'URL im Browser öffnen', open_path: 'Datei/Ordner öffnen', list_windows: 'Fenster erfassen', focus_window: 'Fenster aktivieren', take_screenshot: 'Bildschirm analysieren', mouse_action: 'Maus', keyboard_action: 'Tastatur', system_info: 'Systeminformationen' })[n] || n; }

// ---------------------------------------------------------------- research
export class ResearchCard extends Card {
  constructor() { super('research', 'RESEARCH', 'Internetrecherche'); this.tl = h(`<div class="timeline"></div>`); this.el.appendChild(this.tl); this.qs = new Map(); this.nSrc = 0; }
  query(id, name, input) {
    const q = name === 'web_fetch' ? input.url : input.query;
    const ev = h(`<div class="ev"><div class="i">${name === 'web_fetch' ? '⇣' : '⌕'}</div><div><div>${esc(name === 'web_fetch' ? 'Seite lesen' : 'Suche')}: ${esc(q || '')}</div><div class="sources"></div></div><div class="ms"><span class="spinner"></span></div></div>`);
    this.tl.appendChild(ev); this.qs.set(id, ev); this.status('recherchiert', true);
  }
  results(id, results) {
    const ev = this.qs.get(id); if (!ev) return;
    ev.querySelector('.ms').textContent = '✓';
    const box = ev.querySelector('.sources');
    for (const r of (results || []).slice(0, 8)) {
      if (r.error) { box.appendChild(h(`<div class="d">Fehler: ${esc(r.error)}</div>`)); continue; }
      let host = ''; try { host = new URL(r.url).hostname.replace(/^www\./, ''); } catch {}
      const a = h(`<a data-href="${esc(r.url)}" title="${esc(r.url)}"><span class="fav">${esc(host.slice(0, 2).toUpperCase())}</span><span><span>${esc(r.title || host)}</span><span class="u">${esc(host)}${r.age ? ' · ' + esc(r.age) : ''}</span></span></a>`);
      box.appendChild(a); this.nSrc++;
    }
    this.status(`${this.qs.size} Abfragen · ${this.nSrc} Quellen`);
  }
  restore(seg) { this.query(seg.id, seg.name, seg.input || {}); if (seg.results) this.results(seg.id, seg.results); }
}

// ---------------------------------------------------------------- build / compile
const LANG_LABEL = { java: 'Java', maven: 'Java · Maven', gradle: 'Java · Gradle', python: 'Python', csharp: 'C# / .NET', c: 'C', cpp: 'C++', rust: 'Rust', go: 'Go', node: 'Node.js', electron: 'Electron' };
export class BuildCard extends Card {
  constructor() {
    super('build', 'BUILD STUDIO', 'Programm kompilieren');
    this.steps = h(`<div class="steps"></div>`);
    this.term = h(`<div class="terminal"></div>`);
    this.dl = h(`<div class="downloads"></div>`);
    this.el.append(this.steps, this.term, this.dl);
    this.stepEls = new Map(); this.expandable();
  }
  pending(toolId, name) { this.status(name === 'detect_toolchains' ? 'prüft Entwicklungswerkzeuge' : name === 'install_toolchain' ? 'bereitet Installation vor' : 'bereitet Build vor', true); }
  start(toolId, name, inp) {
    if (name === 'build_executable') this.status(`baut ${inp.language && inp.language !== 'auto' ? LANG_LABEL[inp.language] || inp.language : 'Projekt'} → ${inp.output_type || 'exe'}`, true);
    if (name === 'install_toolchain') this.status('Installation: ' + (inp.toolchain || inp.winget_id || inp.search), true);
    if (name === 'create_archive') this.status('komprimiert …', true);
  }
  step(label, state) {
    let e = this.stepEls.get(label);
    if (!e) { e = h(`<span class="s">${esc(label.toUpperCase())}</span>`); this.stepEls.set(label, e); this.steps.appendChild(e); }
    e.classList.remove('on', 'done', 'fail'); e.classList.add(state);
  }
  progress(toolId, p) {
    if (p.phase === 'step') { this.step(p.label, p.state); if (p.state === 'on') this.status(p.label + ' …', true); }
    if (p.phase === 'meta') this.title(`${p.name} · ${LANG_LABEL[p.language] || p.language} → ${p.output_type.toUpperCase()}`);
    if (p.phase === 'output' && p.chunk) {
      const span = document.createElement('span'); span.textContent = p.chunk.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
      if (p.stream === 'stderr') span.style.color = '#ffb3c0'; if (p.stream === 'cmd') span.className = 'cmdl';
      this.term.appendChild(span); if (this.term.childNodes.length > 2000) this.term.firstChild.remove();
      this.term.scrollTop = this.term.scrollHeight;
    }
  }
  end(toolId, name, ok, text, d) {
    if (d && d.type === 'toolchains') { this.renderToolchains(d.items); this.status(`${d.items.filter((x) => x.found).length}/${d.items.length} Werkzeuge vorhanden`); return; }
    if (d && d.type === 'build') { this.renderFiles(d); return; }
    if (!ok) { this.status('Fehler'); this.term.appendChild(h(`<div class="ex bad">${esc(String(text).slice(0, 3000))}</div>`)); this.term.scrollTop = this.term.scrollHeight; for (const e of this.stepEls.values()) if (e.classList.contains('on')) { e.classList.replace('on', 'fail'); } sfx.error(); }
    else this.status('fertig');
  }
  renderToolchains(items) {
    const box = h(`<div class="toolchains">${items.map((t) => `<div class="tc ${t.found ? 'ok' : ''}"><span class="mk">${t.found ? '✓' : '–'}</span><span class="nm">${esc(t.label)}</span><span class="vs">${esc(t.found ? t.version : 'nicht installiert')}</span></div>`).join('')}</div>`);
    this.el.querySelector('.toolchains')?.remove();
    this.steps.after(box);
  }
  renderFiles(d) {
    const ok = d.files.length && d.files[0].verified;
    this.status(ok ? `erfolgreich${d.ms ? ' in ' + (d.ms / 1000).toFixed(1) + ' s' : ''}` : 'Build mit Problemen');
    if (ok) sfx.success();
    for (const f of d.files) {
      const meta = f.kind === 'exe' ? `${f.format} · ${f.arch} · ${f.subsystem}` : f.kind === 'jar' ? `${f.classes} Klassen${f.mainClass ? ' · Main-Class ' + f.mainClass : ''}${f.plugin ? ' · ' + f.plugin : ''}` : f.kind === 'zip' ? (f.note || 'ZIP-Archiv') : f.kind;
      const runnable = (f.kind === 'exe' || f.kind === 'jar') && f.verified;
      const row = h(`<div class="dl"><div class="fmt">${esc((f.kind === 'elf' ? 'BIN' : f.kind || '?').toUpperCase())}</div><div><div class="nm" title="${esc(f.path)}">${esc(base(f.path))}</div><div class="sz">${fmtBytes(f.size)} · ${f.verified ? '<span class="v">✓ geprüft</span>' : `<span class="x">✗ ${esc(f.problem || '')}</span>`} · ${esc(meta || '')}</div></div><div class="inline">${runnable ? '<button class="btn sm ghost run">Starten</button>' : ''}<button class="btn sm ghost rv">Ordner</button><button class="btn sm primary dlb" ${f.verified ? '' : 'disabled'}>Download</button></div></div>`);
      row.querySelector('.dlb').onclick = async () => { try { const r = await window.soul.saveAs(f.path); if (!r.canceled) api.toast('Gespeichert: ' + r.path); } catch (e) { api.toast(e.message, 'err'); } };
      row.querySelector('.rv').onclick = () => window.soul.reveal(f.path).catch((e) => api.toast(e.message, 'err'));
      const run = row.querySelector('.run'); if (run) run.onclick = () => window.soul.openFile(f.path).then((err) => err && api.toast(err, 'err')).catch((e) => api.toast(e.message, 'err'));
      this.dl.appendChild(row);
    }
    if (d.test) this.dl.appendChild(h(`<div class="test-run">${d.test.skipped ? 'Testlauf: ' + esc(d.test.skipped) : `<b>Testlauf</b> · Exit ${d.test.code}${d.test.timedOut ? ' (lief bis zum Zeitlimit)' : ''}<pre>${esc(d.test.output || '(keine Ausgabe)')}</pre>`}</div>`));
  }
  restore(seg) {
    const d = seg.display;
    if (d && d.type === 'toolchains') this.renderToolchains(d.items);
    else if (d && d.type === 'build') { this.title(`${d.name}${d.language ? ' · ' + (LANG_LABEL[d.language] || d.language) : ''}`); this.term.remove(); this.renderFiles(d); }
    else if (!seg.ok) { this.term.textContent = String(seg.text).slice(0, 2000); }
    this.status(seg.ok ? 'abgeschlossen' : 'Fehler');
  }
}

// ---------------------------------------------------------------- todo list
export class TodoCard extends Card {
  constructor() { super('todo', 'AUFGABEN', 'Arbeitsplan'); this.list = h(`<div class="todos"></div>`); this.el.appendChild(this.list); }
  input(toolId, pv) { /* full list arrives on end */ }
  render(todos) {
    const done = todos.filter((t) => t.status === 'completed').length;
    this.list.innerHTML = todos.map((t) => `<div class="td ${t.status}"><span class="box">${t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '<span class="spinner"></span>' : ''}</span><span>${esc(t.status === 'in_progress' && t.active_form ? t.active_form : t.content)}</span></div>`).join('');
    this.status(`${done}/${todos.length} erledigt`, done < todos.length && todos.some((t) => t.status === 'in_progress'));
  }
  end(toolId, name, ok, text, d) { if (ok && d && d.todos) this.render(d.todos); }
  restore(seg) { if (seg.display && seg.display.todos) { this.render(seg.display.todos); this.el.classList.remove('active'); } }
}

// ---------------------------------------------------------------- plan approval
export class PlanCard extends Card {
  constructor() { super('plan', 'PLAN', 'Umsetzungsplan'); this.body = h(`<div class="plan-body text">Plan wird ausgearbeitet …</div>`); this.foot = h(`<div class="foot"></div>`); this.el.append(this.body, this.foot); this.raw = ''; }
  pending() { this.status('SOUL plant …', true); }
  input(toolId, pv) { if (pv.title) this.title(pv.title); }
  review({ title, plan }) {
    this.title(title); this.body.innerHTML = markdown(plan); this.status('wartet auf Ihre Freigabe'); this.el.classList.add('await');
    sfx.alert();
    return new Promise((resolve) => {
      this.foot.innerHTML = `<input type="text" class="fb" placeholder="Optional: Anmerkungen oder Änderungswünsche …" style="flex:1;min-width:200px;padding:7px 10px;border-radius:9px;border:1px solid var(--line-strong);background:rgba(2,8,16,.7)"><button class="btn danger no">Überarbeiten</button><button class="btn primary yes">Plan freigeben</button>`;
      const fb = () => this.foot.querySelector('.fb').value.trim();
      const decide = (approved) => { const feedback = fb(); this.done(approved, feedback); resolve({ approved, feedback }); };
      this.foot.querySelector('.yes').onclick = () => decide(true);
      this.foot.querySelector('.no').onclick = () => decide(false);
      this.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }
  done(ok, fb) { this.el.classList.remove('await'); this.foot.innerHTML = `<span class="info">${ok ? '✓ Freigegeben' : '✗ Zur Überarbeitung zurückgegeben'}${fb ? ' – „' + esc(fb) + '“' : ''}</span>`; this.status(ok ? 'freigegeben' : 'abgelehnt'); }
  end(toolId, name, ok, text, d) { if (!ok) this.status('abgebrochen'); }
  restore(seg) { const d = seg.display || {}; this.title(d.title || 'Plan'); this.body.innerHTML = '<span style="color:var(--muted)">Plan siehe Verlauf.</span>'; this.done(!!d.approved, d.feedback); }
}

// ---------------------------------------------------------------- sub-agent
export class SubAgentCard extends Card {
  constructor() { super('subagent', 'SUB-AGENT', 'Erkundung'); this.tl = h(`<div class="timeline"></div>`); this.el.appendChild(this.tl); this.n = 0; }
  start(toolId, name, inp) { this.title(inp.description || 'Erkundung'); this.status('arbeitet eigenständig (nur lesend)', true); }
  progress(toolId, p) { if (p.phase !== 'sub') return; this.n++; this.tl.appendChild(h(`<div class="ev"><div class="i">${this.n}</div><div class="d">${esc(p.message)}</div><div></div></div>`)); if (this.tl.children.length > 40) this.tl.firstChild.remove(); }
  end(toolId, name, ok, text) {
    this.status(ok ? `Bericht fertig · ${this.n} Schritte` : 'Fehler');
    const det = h(`<details class="thinking" style="margin:0 12px 10px"><summary>Bericht anzeigen</summary><div class="tbody text"></div></details>`);
    det.querySelector('.tbody').innerHTML = markdown(String(text || '')); this.el.appendChild(det);
  }
  restore(seg) { const d = seg.display || {}; this.title(d.description || 'Erkundung'); (d.steps || []).slice(-15).forEach((s) => this.progress(null, { phase: 'sub', message: s })); this.end(null, null, seg.ok, seg.text); }
}

export function changesChip(entry, onRevert) {
  const n = entry.files.length;
  const created = entry.files.filter((f) => f.existed === false).length;
  const el = h(`<div class="chip changes"><span class="ic">⟲</span><span>${n} Datei${n === 1 ? '' : 'en'} geändert${created ? ` (${created} neu)` : ''}</span><button class="btn sm ghost" ${entry.reverted ? 'disabled' : ''}>${entry.reverted ? 'Rückgängig gemacht' : 'Änderungen rückgängig machen'}</button></div>`);
  el.title = entry.files.map((f) => f.path).join('\n');
  const b = el.querySelector('button');
  b.onclick = async () => {
    if (!confirm(`Alle ${n} Dateiänderungen dieses Auftrags rückgängig machen?\n\nGeänderte Dateien werden aus der Sicherung wiederhergestellt, neu erstellte Dateien gelöscht.`)) return;
    try { const r = await onRevert(entry.turnId); b.textContent = 'Rückgängig gemacht'; b.disabled = true; api.toast(`${r.restored.length} wiederhergestellt, ${r.removed.length} entfernt${r.skipped.length ? ', ' + r.skipped.length + ' übersprungen' : ''}`); }
    catch (e) { api.toast(e.message, 'err'); }
  };
  return el;
}

export function chipFor(name, ok, text, d) {
  if (d && d.type === 'model-switch') return h(`<div class="chip"><span class="ic">⇄</span> Modell gewechselt: <b>${esc(d.name)}</b>${d.price ? ` <span style="color:var(--dim)">· $${d.price.input}/$${d.price.output} pro 1M Tokens</span>` : ''}</div>`);
  if (d && d.type === 'memory') return h(`<div class="chip"><span class="ic">◈</span> Gedächtnis ${esc(d.action)}: ${esc(String(d.content).slice(0, 120))}</div>`);
  if (!ok) return h(`<div class="chip err"><span class="ic">!</span> ${esc(name)}: ${esc(String(text).slice(0, 220))}</div>`);
  const labels = { memory_search: 'Gedächtnis durchsucht', memory_forget: 'Erinnerung gelöscht', list_projects: 'Projekte geprüft', list_models: 'Modelle geprüft', get_3d_model: '3D-Spezifikation geladen', file_versions: 'Versionen geprüft' };
  return h(`<div class="chip"><span class="ic">◇</span> ${esc(labels[name] || name)}</div>`);
}

export function markdownInto(el, text) { el.innerHTML = markdown(text); }
