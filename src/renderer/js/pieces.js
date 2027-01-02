// Results that stay visible in the chat: previews, 3D models, designs, programs, plans, agents.
import { esc, base, num, bytes, took, icon, h, toast, oops, lightbox, links } from './ui.js';
import { markdown } from './markdown.js';
import { Viewer } from './viewer.js';

const save = async (p, name) => { try { const r = await window.soul.saveAs(p, name); if (!r.canceled) toast('Gespeichert: ' + r.path); } catch (e) { oops(e); } };
const reveal = (p) => window.soul.reveal(p).catch(oops);
const ext = (p) => ((/\.(\w+)$/.exec(p) || [])[1] || '').toUpperCase();
function frame(title, info, { big = true } = {}) {
  const el = h(`<section class="piece"><header><b>${esc(title)}</b><span>${esc(info || '')}</span></header></section>`);
  if (big) { const b = h(`<button class="btn ico" title="Groß ansehen">${icon('max')}</button>`); b.onclick = () => { const on = el.classList.toggle('big'); b.innerHTML = icon(on ? 'x' : 'max'); b.title = on ? 'Schließen' : 'Groß ansehen'; if (on) { const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); removeEventListener('keydown', k, true); if (el.classList.contains('big')) b.click(); } }; addEventListener('keydown', k, true); } }; el.firstElementChild.append(b); }
  return el;
}
const btn = (label, fn, cls = '') => { const b = h(`<button class="btn ${cls}">${esc(label)}</button>`); b.onclick = fn; return b; };
const foot = (...b) => { const f = h('<footer></footer>'); f.append(...b.filter(Boolean)); return f; };

/** Identity of a result: a new version of the same thing replaces the old card. */
export function keyOf(d) { if (!d) return null; switch (d.type) { case 'preview': return 'p:' + (d.root || '') + (d.rel || d.url); case 'model3d': return 'm:' + d.modelId; case 'model-file': return 'f:' + (d.path || d.file); case 'design': return 'd:' + d.title; case 'blueprint': return 'b:' + (d.blueprint && d.blueprint.id); case 'build': return 'x:' + d.name; case 'image': return 'i:' + d.path; case 'images': return 'I:' + d.path + (d.count || ''); case 'todos': return 'todos'; case 'agents': return 'a:' + (d.agents || []).map((a) => a.id).join(); case 'own-model': return 'o:' + (d.model && d.model.id); case 'plan': return null; default: return undefined; } }
export const isPiece = (d) => !!d && keyOf(d) !== undefined;

export function piece(d, { fresh = true, app }) {
  switch (d.type) {
    case 'preview': {
      const el = frame(d.title || 'Vorschau', d.errors && d.errors.length ? `${d.errors.length} Fehler` : fresh && d.errors ? 'läuft ohne Fehlermeldung' : ''); const v = h('<div class="view" style="height:auto"></div>'); el.append(v);
      const show = (url) => { v.innerHTML = ''; const f = h('<iframe sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms allow-modals"></iframe>'); f.src = url; v.append(f); url_ = url; }; let url_ = d.url;
      const start = async () => { try { show(d.root ? await window.soul.servePreview(d.root, d.rel) : d.url); } catch (e) { oops(e); } };
      if (fresh) show(d.url); else { v.style.height = '120px'; v.append(btn('Vorschau starten', () => { v.style.height = 'auto'; start(); }, 'go')); }
      if (d.errors && d.errors.length) el.append(h(`<ul class="issues">${d.errors.slice(0, 5).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`));
      el.append(foot(btn('Neu laden', start), btn('Im Browser öffnen', async () => { if (d.root) url_ = await window.soul.servePreview(d.root, d.rel).catch(() => url_); window.soul.openLink(url_); }), d.root && btn('Ordner zeigen', () => reveal(d.root)))); return el;
    }
    case 'model3d': case 'model-file': {
      const files = d.files ? (Array.isArray(d.files) ? d.files : Object.values(d.files)).map((f) => (typeof f === 'string' ? f : f.path)) : [d.path || d.file].filter(Boolean), glb = files.find((f) => /\.glb$/i.test(f)), s = d.stats || {};
      const el = frame(d.name || base(glb || files[0]), d.version > 1 ? 'Fassung ' + d.version : ''); const v = h(`<div class="view"><div class="stat">${s.triangles ? `${num(s.triangles)} Dreiecke in ${num(s.meshes)} Teilen` : ''}</div></div>`); el.append(v); let live = null;
      const still = (src) => { v.querySelectorAll('img,.btn').forEach((x) => x.remove()); if (src) v.prepend(h(`<img src="${src}" alt="">`)); if (glb) v.append(btn('In 3D ansehen', run, 'go')); };
      const run = async () => { v.querySelectorAll('img,.btn').forEach((x) => x.remove()); try { const buf = await window.soul.readFile(glb); live = new Viewer(v, { onFreeze: still }); await live.load(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { build: fresh }); } catch (e) { if (live) live.dispose(); still(d.preview || null); oops(e); } };
      if (fresh && glb) requestAnimationFrame(run); else still(d.preview || null);
      const act = files.map((f) => btn(ext(f), () => save(f, base(f)))); el.append(foot(...act, btn('Bild speichern', async () => { const p = live && !live.dead ? live.picture() : v.querySelector('img') && v.querySelector('img').src; if (p) { const r = await window.soul.saveData(p, (d.name || 'modell') + '.png').catch(oops); if (r && !r.canceled) toast('Gespeichert: ' + r.path); } }), files[0] && btn('Ordner zeigen', () => reveal(files[0])))); return el;
    }
    case 'design': {
      const el = frame(d.title || 'Entwurf', d.width ? `${d.width} × ${d.height}` : ''); const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(/xmlns=/.test(d.svg || '') ? d.svg : String(d.svg || '').replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')); const v = h(`<div class="view"><img src="${src}" alt=""></div>`); v.firstChild.onclick = () => lightbox(src); el.append(v);
      el.append(foot(d.path && btn('SVG speichern', () => save(d.path, base(d.path))), btn('PNG speichern', async () => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'), k = Math.min(4, 2400 / (i.naturalWidth || 800)); c.width = (i.naturalWidth || 800) * k; c.height = (i.naturalHeight || 800) * k; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); const r = await window.soul.saveData(c.toDataURL('image/png'), (d.title || 'entwurf') + '.png').catch(oops); if (r && !r.canceled) toast('Gespeichert: ' + r.path); }), d.path && btn('Ordner zeigen', () => reveal(d.path)))); return el;
    }
    case 'images': { const el = frame(d.count === 1 ? base(d.path) : `${d.count} Bilder`, ''); if (d.dataUrl) { const v = h(`<div class="view"><img src="${d.dataUrl}" alt=""></div>`); v.firstChild.onclick = () => lightbox(d.dataUrl); el.append(v); } el.append(foot(btn('Ordner zeigen', () => reveal(d.path)))); return el; }
    case 'image': { const el = frame(d.title || base(d.path), ''); if (d.dataUrl) { const v = h(`<div class="view"><img src="${d.dataUrl}" alt=""></div>`); v.firstChild.onclick = () => lightbox(d.dataUrl); el.append(v); } if (d.path) el.append(foot(btn('Speichern', () => save(d.path, base(d.path))), btn('Ordner zeigen', () => reveal(d.path)))); return el; }
    case 'build': {
      const el = frame(d.name || 'Programm', [d.language, d.ms ? took(d.ms) : ''].filter(Boolean).join(', '), { big: false });
      for (const f of d.files || []) {
        const info = [bytes(f.size), f.arch, f.subsystem, f.classes ? f.classes + ' Klassen' : ''].filter(Boolean).join(', '); const r = h(`<div class="file"><span class="k">${esc(ext(f.path) || '?')}</span><div><div class="f" title="${esc(f.path)}">${esc(base(f.path))}</div><small>${esc(info)}</small><small class="${f.verified ? 'g' : 'b'}">${f.verified ? 'geprüft: gültige Datei' : esc(f.problem || 'nicht geprüft')}</small>${f.note ? `<small>${esc(f.note)}</small>` : ''}</div><div class="a"></div></div>`);
        if (f.size) r.lastChild.append(btn('Speichern', () => save(f.path, base(f.path)), 'go sm'), btn('Ordner', () => reveal(f.path), 'sm')); el.append(r);
      }
      if (d.test) el.append(h(`<div class="pad" style="padding-top:10px">${d.test.ok === false ? 'Testlauf mit Fehler' : 'Testlauf'}${d.test.code != null ? ` (Code ${esc(d.test.code)})` : ''}${d.test.output ? `<pre class="term">${esc(String(d.test.output).slice(0, 2000))}</pre>` : ''}</div>`)); return el;
    }
    case 'blueprint': { const b = d.blueprint || {}; const el = frame(b.title || 'Bauplan', '', {}); el.append(h(`<div class="pad">${b.goal ? `<p>${esc(b.goal)}</p>` : ''}${b.tech_stack && b.tech_stack.length ? `<p>${esc([].concat(b.tech_stack).map((t) => t.name || t).join(', '))}</p>` : ''}</div>`)); for (const p of b.phases || []) el.append(h(`<div class="phase"><h4>${esc(p.title || p.name)}</h4><ul>${(p.tasks || []).map((t) => `<li class="${esc(t.status || '')}">${esc(t.title || t.name || t)}</li>`).join('')}</ul></div>`)); if (d.files) el.append(foot(...[].concat(d.files).map((f) => btn(ext(f), () => save(f, base(f)))))); return el; }
    case 'todos': { const l = d.todos || [], n = l.filter((t) => t.status === 'completed').length; const el = frame('Schritte', `${n} von ${l.length}`, { big: false }); el.append(h(`<div class="pad"><div class="todo">${l.map((t) => `<div class="${esc(t.status)}"><i></i><span>${esc(t.status === 'in_progress' ? t.active_form || t.content : t.content)}</span></div>`).join('')}</div></div>`)); return el; }
    case 'plan': { const el = frame(d.title || 'Plan', d.approved ? 'freigegeben' : 'nicht freigegeben', { big: false }); if (d.feedback) el.append(h(`<div class="pad">${esc(d.feedback)}</div>`)); return el; }
    case 'agents': { const el = frame(d.agents.length === 1 ? 'Ein Agent arbeitet' : `${d.agents.length} Agenten arbeiten`, '', { big: false }); const c = h('<div class="crew"></div>'); for (const a of d.agents) { const m = h(`<button class="mate" data-agent="${esc(a.id)}"><b>${esc(a.name)}</b><small>${esc(a.role || a.modelName || '')}</small></button>`); m.style.setProperty('--c', a.color); m.onclick = () => app.sheet('agents', a.id); c.append(m); } el.append(c); return el; }
    case 'own-model': { const m = d.model || {}; const el = frame(m.name, 'eigenes Modell', { big: false }); el.append(h(`<div class="pad">${esc(String(m.instructions || '').slice(0, 320))}</div>`), foot(btn('Im Chat benutzen', async () => { try { await window.soul.activateModel(m.id); toast(m.name + ' antwortet ab jetzt.'); } catch (e) { oops(e); } }, 'go'), btn('Bearbeiten', () => app.sheet('brain', m.id)))); return el; }
    default: return null;
  }
}

/** Plan waiting for approval. */
export function planReview({ title, plan }, reply) {
  const el = frame(title || 'Plan', 'wartet auf dich', { big: false }); const body = h(`<div class="pad"><div class="text">${markdown(plan)}</div><textarea class="in" placeholder="Was soll anders sein? (freiwillig)" style="margin-top:12px;min-height:56px"></textarea></div>`); links(body); el.append(body);
  const done = (approved) => { const feedback = body.querySelector('textarea').value.trim(); el.remove(); reply({ approved, feedback }); }; el.append(foot(btn('So machen', () => done(true), 'go'), btn('Überarbeiten', () => done(false)))); return el;
}
