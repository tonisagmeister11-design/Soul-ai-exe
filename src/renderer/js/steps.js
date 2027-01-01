// What each tool looks like in the work log: an icon, one plain sentence, and what can be unfolded below it.
import { esc, base, num, bytes, icon, h, lightbox, links } from './ui.js';
import { highlight, markdown } from './markdown.js';

const q = (s, n = 90) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return esc(s.length > n ? s.slice(0, n - 1) + '…' : s); };
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const MOUSE = { click: 'Klickt', double: 'Doppelklickt', right: 'Rechtsklick', middle: 'Mittelklick', move: 'Bewegt die Maus', drag: 'Zieht', scroll: 'Scrollt' };
// [icon, form of the being, sentence]
const T = {
  open: ['win', 'cursor', (i) => `Öffnet <b>${q(i.target, 70)}</b>`], screen_look: ['eye', 'eye', () => 'Sieht sich den Bildschirm an'], mouse: ['mouse', 'cursor', (i) => `${MOUSE[i.action] || 'Maus'}${i.element ? ` auf <b>${q(i.element, 60)}</b>` : i.x != null ? ` bei ${Math.round(i.x)}, ${Math.round(i.y)}` : ''}`],
  keyboard: ['keys', 'cursor', (i) => (i.keys ? `Drückt <b>${q(i.keys, 40)}</b>` : 'Tippt') + (i.text ? ` „${q(i.text, 60)}“` : '')], draw: ['pen', 'ribbon', () => 'Zeichnet mit der Maus'], window: ['win', 'cursor', (i) => ({ list: 'Sieht nach, welche Fenster offen sind', focus: 'Holt ein Fenster nach vorn', minimize: 'Minimiert ein Fenster', maximize: 'Vergrößert ein Fenster', restore: 'Stellt ein Fenster wieder her', close: 'Schließt ein Fenster' }[i.action] || 'Fenster') + (i.title ? `: <b>${q(i.title, 50)}</b>` : '')], system_info: ['gear', 'cursor', () => 'Liest die Daten dieses PCs'],
  browser_open: ['globe', 'globe', (i) => `Öffnet <b>${q(host(i.url), 60)}</b> im Soul-Browser`], browser_look: ['eye', 'globe', () => 'Liest die offene Seite'], browser_click: ['mouse', 'globe', (i) => `Klickt im Browser auf <b>${q(i.element, 50)}</b>`], browser_type: ['keys', 'globe', (i) => `Tippt im Browser „${q(i.text, 60)}“`], browser_scroll: ['globe', 'globe', () => 'Scrollt auf der Seite'], browser_back: ['globe', 'globe', () => 'Geht eine Seite zurück'],
  web_search: ['search', 'globe', (i) => `Sucht im Internet nach „${q(i.query, 70)}“`], web_read: ['globe', 'globe', (i) => `Liest <b>${q(host(i.url), 60)}</b>`],
  project_open: ['folder', 'code', (i) => `Öffnet das Projekt <b>${q(i.name || i.existing_path, 50)}</b>`], list_files: ['folder', 'code', (i) => `Sieht sich die Dateien an${i.path ? ` in <b>${q(i.path, 50)}</b>` : ''}`], read_file: ['file', 'code', (i) => `Liest <b>${q(base(i.path), 60)}</b>`], write_file: ['code', 'code', (i) => `Schreibt <b>${q(base(i.path), 60)}</b>`], edit_file: ['edit', 'code', (i) => `Ändert <b>${q(base(i.path), 60)}</b>`], multi_edit: ['edit', 'code', (i) => `Ändert mehrere Stellen in <b>${q(base(i.path), 60)}</b>`], delete_path: ['x', 'code', (i) => `Löscht <b>${q(base(i.path), 60)}</b>`], file_versions: ['clock', 'code', (i) => `Frühere Fassungen von <b>${q(base(i.path), 60)}</b>`],
  run_command: ['term', 'code', (i) => (i.purpose ? q(i.purpose, 80) + ' ' : '') + `<code>${q(i.command, i.purpose ? 50 : 90)}</code>`], start_process: ['term', 'code', (i) => `Startet <code>${q(i.command, 70)}</code>`], process_control: ['term', 'code', (i) => ({ output: 'Liest die Ausgabe von', stop: 'Beendet', list: 'Zeigt laufende Prozesse' }[i.action] || 'Prozess') + (i.name ? ` <b>${q(i.name, 40)}</b>` : '')], show_preview: ['eye', 'code', (i) => `Testet <b>${q(i.title || base(i.file) || i.url || 'die Vorschau', 60)}</b>`], glob_files: ['search', 'code', (i) => `Sucht Dateien <code>${q(i.pattern, 60)}</code>`], grep_search: ['search', 'code', (i) => `Durchsucht den Code nach <code>${q(i.pattern, 60)}</code>`], git: ['code', 'code', (i) => `<code>git ${q([i.action, i.args].filter(Boolean).join(' '), 70)}</code>`],
  detect_toolchains: ['gear', 'gear', () => 'Prüft, welche Compiler da sind'], install_toolchain: ['gear', 'gear', (i) => (i.search ? `Sucht das Programm „${q(i.search, 40)}“` : `Installiert <b>${q(i.toolchain || i.winget_id, 50)}</b>`)], build_executable: ['box', 'gear', (i) => `Baut <b>${q(i.name || 'das Programm', 50)}</b>${i.output_type ? ` als ${q(i.output_type.toUpperCase(), 14)}` : ''}`], compress_exe: ['box', 'gear', (i) => `Komprimiert <b>${q(base(i.path), 60)}</b>`], create_archive: ['box', 'gear', (i) => `Packt <b>${q(base(i.output), 60)}</b>`], extract_archive: ['box', 'gear', (i) => `Entpackt <b>${q(base(i.archive), 60)}</b>`],
  java_project: ['cube', 'gear', (i) => `Legt das Projekt <b>${q(i.name, 50)}</b> an${i.kind && i.kind !== 'programm' ? ` (${q({ fabric: 'Fabric-Mod', neoforge: 'NeoForge-Mod', paper: 'Paper-Plugin' }[i.kind] || i.kind, 20)})` : ''}`], java_api: ['search', 'code', (i) => `${i.source ? 'Liest den Quelltext von' : 'Schlägt nach:'} <code>${q(i.query, 60)}</code>`], java_build: ['box', 'gear', (i) => ({ test: 'Führt die Tests aus', run: 'Startet das Programm', server: 'Testet auf einem echten Minecraft-Server', client: 'Öffnet Minecraft mit der Mod' }[i.task] || 'Baut das Projekt')], java_setup: ['gear', 'gear', (i) => (i.version ? `Richtet Java ${q(i.version, 4)} ein` : 'Sieht nach, welches Java da ist')], pixel_image: ['pen', 'ribbon', (i) => `Malt <b>${q(base(i.path), 50)}</b>`],
  model3d_code: ['cube', 'cube', (i) => `Programmiert das 3D-Modell <b>${q(i.name, 50)}</b>`], model3d_get: ['cube', 'cube', () => 'Holt ein 3D-Modell hervor'], blender_run_script: ['cube', 'cube', () => 'Arbeitet in Blender'], create_svg_design: ['pen', 'ribbon', (i) => `Zeichnet <b>${q(i.title, 50)}</b>`], create_blueprint: ['list', 'ribbon', (i) => `Entwirft den Bauplan <b>${q(i.title, 50)}</b>`], update_blueprint: ['list', 'ribbon', () => 'Aktualisiert den Bauplan'],
  agents_start: ['team', 'team', () => 'Startet Agenten'], agents_status: ['team', 'team', () => 'Fragt den Stand der Agenten ab'], agent_message: ['chat', 'team', (i) => `Schreibt an <b>${q(i.name, 40)}</b>`], agent_stop: ['team', 'team', (i) => `Beendet <b>${q(i.name, 40)}</b>`], model_create: ['brain', 'team', (i) => `Baut das Modell <b>${q(i.name, 40)}</b>`], model_list: ['brain', 'team', () => 'Sieht die eigenen Modelle durch'], model_delete: ['brain', 'team', (i) => `Löscht das Modell <b>${q(i.name, 40)}</b>`], switch_model: ['brain', 'team', (i) => `Wechselt zu <b>${q(i.model, 40)}</b>`],
  memory_save: ['note', 'helix', (i) => `Merkt sich „${q(i.content, 70)}“`], memory_search: ['note', 'helix', () => 'Sucht in den Erinnerungen'], memory_forget: ['note', 'helix', () => 'Löscht eine Erinnerung'], list_projects: ['folder', 'helix', () => 'Sieht die Projekte durch'], knowledge_add: ['book', 'helix', (i) => `Liest <b>${q(base(i.path), 50)}</b> ins Wissen ein`], knowledge_search: ['book', 'helix', (i) => `Sucht im eigenen Wissen nach „${q(i.query, 60)}“`], skill_search: ['bolt', 'helix', (i) => `Sucht passende Skills zu „${q(i.query, 60)}“`], skill_read: ['bolt', 'helix', (i) => `Liest den Skill <b>${q(i.id, 50)}</b>`], skill_install: ['bolt', 'helix', (i) => `Installiert Skills von <b>${q(i.github, 50)}</b>`],
  todo_write: ['list', null, () => 'Plant die Schritte'], present_plan: ['list', null, () => 'Legt einen Plan vor'], load_tools: ['spark', null, () => 'Holt sich weitere Werkzeuge'],
};
export const formOf = (name) => (T[name] || [])[1] || null;
export const iconOf = (name) => (T[name] || ['spark'])[0];
export const sentence = (name, input) => { const t = T[name]; try { return t ? t[2](input || {}) : q(name); } catch { return q(name); } };
/** Agents report "tool: detail"; show it as a sentence. */
export function agentAction(a) { const m = /^(\w+)(?:: ([\s\S]*))?$/.exec(a || ''); if (!m || !T[m[1]]) return a || ''; const d = m[2]; return plain(sentence(m[1], d == null ? {} : { path: d, command: d, url: d, query: d, target: d, name: d, title: d, pattern: d, id: d, text: d, element: d, content: d })); }
export const plain = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent; };

/** Short remark on the right-hand side once the step is done. */
export function remark(d) {
  if (!d) return ''; switch (d.type) {
    case 'file-write': return `${num(d.lines)} Zeilen`; case 'file-diff': return `+${d.added || 0} −${d.removed || 0}`; case 'file-read': return d.lines ? `${num(d.lines)} Zeilen` : ''; case 'search': return `${num(d.count)} Treffer`; case 'research': return d.results && d.results.length > 1 ? `${d.results.length} Treffer` : ''; case 'drawing': return `${num(d.strokes)} Striche`; case 'terminal': return d.code ? `Code ${d.code}` : ''; case 'todos': return ''; default: return '';
  }
}
const LANG = { js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'ts', tsx: 'ts', java: 'java', kt: 'java', gradle: 'java', cs: 'java', c: 'java', cpp: 'java', h: 'java', rs: 'java', go: 'java', py: 'python', html: 'html', svg: 'html', xml: 'html', css: 'css', json: 'json' };
export const langOf = (p) => LANG[(/\.(\w+)$/.exec(p || '') || [])[1]] || '';
export function diffHtml(diff) { return `<pre class="code diff">${String(diff || '').replace(/^--- .*\n\+\+\+ .*\n/, '').split('\n').slice(0, 500).map((l) => `<span class="${/^(\+\+\+|---)/.test(l) ? 'meta' : l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : l.startsWith('@@') ? 'hunk' : ''}">${esc(l) || ' '}</span>`).join('')}</pre>`; }
export const termHtml = (cmd, out, bad) => `<pre class="term">${cmd ? `<span class="c">❯ ${esc(cmd)}</span>\n` : ''}${bad ? `<span class="e">${esc(out)}</span>` : esc(out)}</pre>`;

/** What can be unfolded below a finished step, or null. open = shown right away. */
export function details(name, d, { ok, text }) {
  const wrap = (html, open = false) => { const el = h(`<div>${html}</div>`); links(el); el.querySelectorAll('img').forEach((i) => { i.onclick = () => lightbox(i.src); }); return { el, open }; };
  if (!ok) return wrap(termHtml('', String(text || '').slice(0, 3000), true), false); if (!d) return null;
  switch (d.type) {
    case 'file-write': case 'file-diff': return d.diff ? wrap(diffHtml(d.diff)) : null;
    case 'terminal': return d.output || d.command ? wrap(termHtml(d.command, d.output || '(keine Ausgabe)')) : null;
    case 'process': return wrap(termHtml(d.command, d.output || 'läuft') + (d.urls || []).map((u) => `<a data-href="${esc(u)}">${esc(u)}</a>`).join(' '));
    case 'screenshot': return d.dataUrl ? wrap(`<img class="shot" src="${d.dataUrl}" alt="Bildschirm">`, true) : null;
    case 'browser': return d.dataUrl ? wrap(`<img class="shot" src="${d.dataUrl}" alt="${esc(d.title || 'Webseite')}">`, true) : d.title ? wrap(`<div class="srcs"><a data-href="${esc(d.url)}">${esc(d.title)}</a></div>`, true) : null;
    case 'research': return d.results && d.results.length ? wrap(`<div class="srcs">${d.results.slice(0, 10).map((r) => `<a data-href="${esc(r.url)}" title="${esc(r.url)}">${esc(r.title || host(r.url))}</a>`).join('')}</div>`, true) : null;
    case 'drawing': return d.svg ? wrap(`<img class="shot" style="background:#fff;padding:10px" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(d.svg.includes('xmlns=') ? d.svg : d.svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))}" alt="Zeichnung">`, true) : null;
    case 'search': return (d.items || []).length ? wrap(`<pre class="term">${d.items.slice(0, 80).map((x) => esc(typeof x === 'string' ? x : [x.path || x.file || x.id || x.name, x.line, x.text || x.description].filter((v) => v != null).join(': '))).join('\n')}</pre>`) : null;
    case 'toolchains': return wrap(`<div class="steps" style="padding:0">${d.items.map((t) => `<span class="${t.found ? 'done' : ''}">${esc(t.label)}${t.version ? ' ' + esc(String(t.version).slice(0, 24)) : t.found ? '' : ' fehlt'}</span>`).join('')}</div>`);
    case 'tree': return wrap(`<pre class="term">${(d.items || []).slice(0, 200).map((x) => esc(x.path) + (x.dir ? '/' : x.size != null ? '  ' + bytes(x.size) : '')).join('\n')}</pre>`);
    case 'text': return d.text ? wrap(`<pre class="code"><code>${highlight(d.text, 'java')}</code></pre>`) : null;
    case 'pixel': return wrap(`<img class="pixels" src="${d.url}" alt="${esc(base(d.path))}"><small>${d.width} × ${d.height} Pixel</small>`, true);
    case 'memory': return d.content ? wrap(`<div class="think">${esc(d.content)}</div>`) : null;
    default: return null;
  }
}
export { highlight, markdown };
