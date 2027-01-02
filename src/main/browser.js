'use strict';
// Soul's own browser. The chat uses a visible window with its own profile; background agents and research use
// invisible windows. Pages are read as text with numbered controls and operated with real input events.
const fs = require('fs'), os = require('os'), path = require('path');
const { BrowserWindow, session } = require('electron');
const { extractText, DOC } = require('./documents');
const PARTITION = 'persist:soul-browser';
const CAPTCHA = /(recaptcha|hcaptcha|challenges\.cloudflare|arkoselabs|funcaptcha|geetest|captcha-delivery)/i; // „Ich bin kein Roboter“ is for the person in front of the PC
const ADS = /(doubleclick|googlesyndication|adservice|amazon-adsystem|adnxs|criteo|taboola|outbrain|teads|pubmatic|rubiconproject|smartadserver|yieldlab|2mdn|googletagmanager|safeframe)/i;
const WALL = /(just a moment|nur einen moment|einen moment,? bitte|attention required|verify(ing)? (that )?you are (a )?human|are you a (human|robot)|robot or human|bestätigen sie,? dass sie (ein mensch|kein roboter)|ungewöhnlichen datenverkehr|unusual traffic|checking your browser|pardon our interruption|press & hold)/i;
const READABLE = { 'application/pdf': '.pdf', 'text/csv': '.txt', 'text/markdown': '.txt', 'text/plain': '.txt', 'application/rtf': '.rtf', 'application/epub+zip': '.epub', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx', 'application/vnd.oasis.opendocument.text': '.odt' };
const RISKY = /\.(exe|msi|msix|appx|bat|cmd|ps1|vbs|js|jse|wsf|scr|com|pif|reg|lnk|hta|jar|dll|iso|img|apk|dmg|sh)$/i;
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms, other = null) => Promise.race([p.catch(() => other), nap(ms).then(() => other)]);

/* Runs inside the page: serialises what is visible as text and numbers everything a person could click or fill in. */
function pageScan(opts) {
  const S = (window.__soul = window.__soul || {}); S.refs = []; const out = []; let chars = 0, more = false;
  const H = innerHeight, top = opts.all ? -1e9 : -40, bottom = opts.all ? 1e9 : H * 1.6;
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return null; const c = getComputedStyle(el); if (c.visibility === 'hidden' || c.display === 'none' || +c.opacity < 0.05) return null; return r; };
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const nameOf = (el) => { const lb = el.getAttribute('aria-labelledby'); const l = lb && lb.split(' ').map((i) => (el.ownerDocument.getElementById(i) || {}).textContent || '').join(' '); return clean(el.getAttribute('aria-label') || l || el.innerText || el.getAttribute('title') || el.getAttribute('alt') || (el.querySelector && el.querySelector('img[alt]') && el.querySelector('img[alt]').alt) || el.getAttribute('placeholder') || (el.labels && el.labels[0] && el.labels[0].innerText) || el.name || el.id).slice(0, 140); };
  const ROLE = { A: 'Link', BUTTON: 'Knopf', SELECT: 'Auswahl', TEXTAREA: 'Eingabefeld', SUMMARY: 'Aufklappen', VIDEO: 'Video' };
  const roles = { button: 'Knopf', link: 'Link', tab: 'Reiter', menuitem: 'Menüpunkt', option: 'Option', checkbox: 'Kästchen', radio: 'Option', switch: 'Schalter', combobox: 'Eingabefeld', searchbox: 'Eingabefeld', textbox: 'Eingabefeld' };
  const interactive = (el) => { const t = el.tagName, r = el.getAttribute('role'); if (t === 'INPUT') return el.type !== 'hidden'; if (t === 'A') return !!el.href; return !!(ROLE[t] || (r && roles[r]) || el.isContentEditable && !(el.parentElement && el.parentElement.isContentEditable) || el.hasAttribute('onclick')); };
  const put = (s) => { if (chars > opts.max) { more = true; return; } if (!s || out[out.length - 1] === s) return; out.push(s); chars += s.length; };
  const seen = new Set();
  (function walk(node) {
    if (chars > opts.max) { more = true; return; }
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { const t = clean(n.nodeValue); if (t.length > 1) { const p = n.parentElement; const r = p && vis(p); if (r && r.bottom > top && r.top < bottom) put(t.slice(0, 600)); else if (r && r.top >= bottom) more = true; } continue; }
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|PATH)$/i.test(n.tagName) || n.getAttribute('aria-hidden') === 'true') continue;
      if (n.tagName === 'IFRAME') { try { if (n.contentDocument && vis(n)) walk(n.contentDocument.body); } catch {} continue; }
      if (interactive(n)) {
        const r = vis(n); if (r && r.bottom > top && r.top < bottom) {
          const role = n.tagName === 'INPUT' ? (/^(checkbox|radio)$/.test(n.type) ? 'Kästchen' : /^(submit|button|image|reset)$/.test(n.type) ? 'Knopf' : 'Eingabefeld') : roles[n.getAttribute('role')] || ROLE[n.tagName] || 'Element';
          const name = nameOf(n) || (n.tagName === 'INPUT' && n.value) || ''; const key = role + name + (n.href || '') + Math.round(r.top / 8);
          if ((name || role === 'Eingabefeld') && !seen.has(key)) {
            seen.add(key); const i = S.refs.push(n); let h = ''; if (n.href) { try { const u = new URL(n.href); h = ' → ' + (u.host === location.host ? u.pathname + u.search : u.host + u.pathname).slice(0, 80); } catch {} }
            const v = role === 'Eingabefeld' ? (n.type === 'password' ? ' (Passwort)' : n.value ? ` = "${clean(n.value).slice(0, 80)}"` : ' (leer)') : n.checked ? ' (an)' : '';
            put(`[${i + (opts.base || 0)}] ${role} "${name}"${v}${h}`);
          }
        } else if (r && r.top >= bottom) more = true;
        if (n.tagName !== 'A' && n.tagName !== 'BUTTON' && !/^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName) && n.children.length > 3) walk(n);
        continue;
      }
      const al = clean(n.getAttribute('aria-label')); // short figures such as "5,04 Mio." are often only explained in the label
      if (al && al.length < 140 && n.children.length < 6) { const tx = clean(n.innerText); if (/\d/.test(tx) && tx.length < 60 && al.length > tx.length + 3) { const r = vis(n); if (r) { if (r.bottom > top && r.top < bottom) put(al.includes(tx) ? al : `${tx} (${al})`); continue; } } }
      if (n.tagName === 'IMG' && n.alt && clean(n.alt).length > 3) { const r = vis(n); if (r && r.width > 40 && r.bottom > top && r.top < bottom) put(`(Bild: ${clean(n.alt).slice(0, 80)})`); }
      if (n.shadowRoot) walk(n.shadowRoot);
      walk(n);
    }
  })(document.body || document.documentElement);
  const de = document.documentElement;
  return { title: document.title, url: location.href, text: out.join('\n'), more: more || (!opts.all && scrollY + H < de.scrollHeight - 80), at: Math.round(scrollY / Math.max(1, de.scrollHeight - H) * 100), w: innerWidth, h: innerHeight, n: S.refs.length, type: document.contentType };
}
/* Runs in the page around a frame from another address: says where that frame sits. Nobody but the browser may look from one into the other, so the frame calls and the page sees who it was. */
function pageWhere(tok) {
  return new Promise((done) => {
    const end = (v) => { clearTimeout(t); removeEventListener('message', on, true); done(v); }, t = setTimeout(() => end(null), 900);
    const find = (root, win) => { for (const f of root.querySelectorAll('iframe,frame')) if (f.contentWindow === win) return f; for (const x of root.querySelectorAll('*')) if (x.shadowRoot) { const f = find(x.shadowRoot, win); if (f) return f; } return null; };
    function on(ev) {
      if (ev.data !== tok) return; ev.stopImmediatePropagation(); const f = find(document, ev.source); if (!f) return end(null); const r = f.getBoundingClientRect(), c = getComputedStyle(f); let fixed = false;
      for (let p = f; p && p.nodeType === 1; p = p.parentElement || (p.getRootNode() || {}).host) if (/fixed|sticky/.test(getComputedStyle(p).position)) fixed = true;
      end({ x: r.left + f.clientLeft, y: r.top + f.clientTop, w: r.width, h: r.height, fixed, seen: r.width > 60 && r.height > 30 && c.visibility !== 'hidden' && +c.opacity > 0.05, H: innerHeight });
    }
    addEventListener('message', on, true);
  });
}
function frameCalls(tok) { let n = 0; const t = setInterval(() => { parent.postMessage(tok, '*'); if (++n > 12) clearInterval(t); }, 40); parent.postMessage(tok, '*'); }
/* What a click at this place would hit. */
function pageUnder(x, y) { let d = document, el = d.elementFromPoint(x, y); while (el && el.shadowRoot && el.shadowRoot.elementFromPoint(x, y) && el.shadowRoot.elementFromPoint(x, y) !== el) el = el.shadowRoot.elementFromPoint(x, y); if (!el) return { name: '' }; const c = el.closest('a,button,input,select,textarea,summary,[role=button],[role=link],[onclick]') || el; return { name: String(c.getAttribute('aria-label') || c.innerText || c.value || c.title || c.alt || '').replace(/\s+/g, ' ').trim().slice(0, 120), frame: /^I?FRAME$/.test(el.tagName) }; }
/* Scrolls once through the page, because many pages load their pictures only then. */
async function pageWalk() { const y = scrollY, h = innerHeight * 0.8; for (let i = 0; i < 30 && scrollY + innerHeight < document.documentElement.scrollHeight - 5; i++) { scrollBy({ top: h, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 130)); } scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 250)); }
/* All pictures of a page in the largest version it offers. */
function pageImages() {
  const out = new Map(), clean = (s) => String(s || '').replace(/\s+/g, ' ').trim(), abs = (u) => { try { return new URL(u, document.baseURI).href; } catch { return ''; } }, PIC = /\.(jpe?g|png|gif|webp|avif|svg|bmp)(\?|$)/i;
  const best = (set) => { let u = '', m = 0; for (const c of String(set || '').matchAll(/(\S+?)(?:\s+([\d.]+)([wx]))?(?:,\s+|,?\s*$)/g)) { const v = +(c[2] || 1) * (c[3] === 'x' ? 1000 : 1); if (c[1] && v > m) { m = v; u = c[1]; } } return { u, w: m > 1 && /\d+w/.test(String(set)) ? m : 0, x: m > 1000 && !/\d+w/.test(String(set)) ? m / 1000 : 0 }; };
  const named = (el) => { const f = el.closest('figure'), cap = f && f.querySelector('figcaption'), a = el.closest('a'); return clean(el.alt || el.getAttribute('aria-label') || el.title || (cap && cap.innerText) || (a && (a.getAttribute('aria-label') || a.title || a.innerText)) || '').slice(0, 120); };
  const add = (url, o) => { url = /^(data|blob):/.test(url) ? url : abs(url); if (!url || !/^(https?|data:image|blob):?/.test(url)) return; const old = out.get(url); if (old) { if (!old.name) old.name = o.name || ''; return; } out.set(url, { url, w: 0, h: 0, name: '', ...o }); };
  (function walk(root) {
    for (const el of root.querySelectorAll('*')) {
      const t = el.tagName.toLowerCase(); if (el.shadowRoot) walk(el.shadowRoot);
      if (t === 'img') {
        const D = el.dataset, set = best(el.srcset || D.srcset || D.lazySrcset), pic = el.parentElement && el.parentElement.tagName === 'PICTURE' ? [...el.parentElement.querySelectorAll('source')].map((s) => best(s.srcset || s.dataset.srcset)).sort((a, b) => b.w - a.w)[0] : null, lazy = D.src || D.lazySrc || D.original || D.lazy, empty = !el.currentSrc || el.naturalWidth < 3 || /^data:/.test(el.currentSrc) && lazy;
        const big = pic && pic.w > set.w ? pic : set, a = el.closest('a[href]'), full = a && PIC.test(a.href) ? a.href : '', W = el.naturalWidth || el.width, H = el.naturalHeight || el.height, r = el.getBoundingClientRect(); const url = full || (big.u && (big.x || big.w >= W) ? big.u : '') || (empty ? lazy : '') || el.currentSrc || el.src; if (!url) continue;
        const k = big.x || (big.w > W && W ? big.w / W : 1); add(url, { w: full ? 0 : Math.round(W * k), h: full ? 0 : Math.round(H * k), shown: Math.round(Math.max(r.width, r.height)), name: named(el), full: !!full, small: !empty && el.currentSrc && abs(el.currentSrc) !== abs(url) ? abs(el.currentSrc) : '' });
      } else if (t === 'video' && el.poster) add(el.poster, { name: clean(el.title || el.getAttribute('aria-label')) || 'Videobild', shown: el.clientWidth });
      else if (t === 'canvas' && el.width > 99 && el.height > 99) { try { add(el.toDataURL('image/png'), { w: el.width, h: el.height, name: named(el) || 'Zeichenfläche', shown: el.clientWidth }); } catch {} }
      else if (t === 'svg' && el.clientWidth > 90 && el.clientHeight > 60) { try { const c = el.cloneNode(true); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); add('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(c.outerHTML), { w: el.clientWidth, h: el.clientHeight, name: clean(el.getAttribute('aria-label') || (el.querySelector('title') || {}).textContent) || 'Grafik', shown: el.clientWidth }); } catch {} }
      else if (el.clientWidth > 90 && el.clientHeight > 60) { const m = /url\("?([^")]+)"?\)/.exec(getComputedStyle(el).backgroundImage || ''); if (m) add(m[1], { name: clean(el.getAttribute('aria-label') || el.title) || 'Hintergrundbild', shown: Math.max(el.clientWidth, el.clientHeight) }); }
    }
  })(document);
  const og = document.querySelector('meta[property="og:image"],meta[name="twitter:image"]'); if (og && og.content) add(og.content, { name: 'Vorschaubild der Seite', shown: 300 });
  if (/^image\//.test(document.contentType)) add(location.href, { name: decodeURIComponent(location.pathname.split('/').pop()), shown: 999 });
  const all = [...out.values()], real = all.filter((i) => i.full || Math.max(i.w, i.h, i.shown || 0) >= 90); return { title: document.title, url: location.href, items: (real.length ? real : all).slice(0, 200), small: real.length ? all.length - real.length : 0 };
}
/* The picture search: every hit carries its original address and the page it stands on. */
function pageHits() { return [...document.querySelectorAll('a.iusc')].map((a) => { try { const m = JSON.parse(a.getAttribute('m')); return { url: m.murl, from: m.purl, name: String(m.t || '').replace(/[\ue000\ue001]/g, '').trim().slice(0, 120), small: m.turl, w: 0, h: 0 }; } catch { return null; } }).filter((x) => x && /^https?:/.test(x.url)).slice(0, 40); }
function pageTarget(n) {
  const el = window.__soul && window.__soul.refs[n - 1]; if (!el || !el.isConnected) return null;
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  let r = el.getBoundingClientRect(); const rects = [...el.getClientRects()].filter((q) => q.width > 3 && q.height > 3); if (rects.length) r = rects[0];
  let x = r.left + r.width / 2, y = r.top + r.height / 2, doc = el.ownerDocument;
  const hit = doc.elementFromPoint(x, y); const ok = !!hit && (hit === el || el.contains(hit) || hit.contains(el) || (el.getRootNode() instanceof ShadowRoot));
  let w = doc.defaultView; while (w && w !== w.parent && w.frameElement) { const f = w.frameElement.getBoundingClientRect(); x += f.left; y += f.top; w = w.parent; }
  return { x, y, ok, tag: el.tagName, type: el.type || '', name: String(el.getAttribute('aria-label') || el.innerText || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 120), editable: el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName) };
}
function pageArticle() {
  const pick = [...document.querySelectorAll('article, main, [role=main], #content, #mw-content-text, .content')].map((e) => [e, (e.innerText || '').length]).sort((a, b) => b[1] - a[1])[0];
  const body = (document.body && document.body.innerText) || ''; const t = pick && pick[1] > Math.min(800, body.length * 0.35) ? pick[0].innerText : body;
  return { title: document.title, url: location.href, type: document.contentType, text: t.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim() };
}

/** What a browser tells another site about where it comes from: only the site, not the page. Chromium refuses anything else. */
function referer(from, to) { try { const a = new URL(from), b = new URL(to); return !/^http/.test(a.protocol) || (a.protocol === 'https:' && b.protocol === 'http:') ? '' : a.origin === b.origin ? a.href.replace(/#.*$/, '') : a.origin + '/'; } catch { return ''; } }
class SoulBrowser {
  constructor({ icon, log = () => {}, ask = async () => true, downloads = () => path.join(os.homedir(), 'Downloads') } = {}) { Object.assign(this, { icon, log, ask, downloads }); this.wins = new Map(); this.sess = null; this.pics = new Map(); }
  session() {
    if (this.sess) return this.sess;
    const s = session.fromPartition(PARTITION);
    s.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen')); s.setPermissionCheckHandler((_wc, perm) => perm === 'fullscreen');
    s.setUserAgent(s.getUserAgent().replace(/\s(Electron|soul-ai|Soul|SOUL AI)\/\S+/gi, ''), 'de-DE,de,en-US,en');
    s.on('will-download', (ev, item, wc) => this.download(ev, item, wc)); this.sess = s; return s;
  }
  /** A page hands over a file. Invisible windows only read documents, the visible one saves into the download folder; programs are asked about first. */
  download(ev, item, wc) {
    const e = [...this.wins.values()].find((x) => x.win.webContents === wc || x.pops.some((p) => p.webContents === wc)), url = item.getURL(), mime = item.getMimeType().split(';')[0], ext = path.extname(item.getFilename()).toLowerCase(); if (!e) return ev.preventDefault();
    const kind = READABLE[mime] || (DOC.has(ext) ? ext : ''); if (!e.visible) { ev.preventDefault(); e.file = { url, ext: kind, name: item.getFilename() }; return; }
    const name = item.getFilename().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(-120) || 'Datei', dir = this.downloads(), to = free(path.join(dir, name)); fs.mkdirSync(dir, { recursive: true }); item.setSavePath(to); item.pause();
    const d = e.down = { name, path: to, url, state: 'ask', got: 0, all: item.getTotalBytes() }; item.on('updated', () => { d.got = item.getReceivedBytes(); }); item.once('done', (_e, st) => { d.state = st === 'completed' ? 'done' : st === 'cancelled' ? d.state === 'no' ? 'no' : 'stop' : 'broken'; this.log({ type: 'download', path: to, url, state: d.state }); });
    Promise.resolve(this.ask({ title: 'Datei herunterladen', detail: `${name}${d.all ? `, ${(d.all / 1e6).toFixed(1).replace('.', ',')} MB` : ''}\nvon ${new URL(url.replace(/^blob:/, '')).host}\nnach ${to}`, critical: RISKY.test(name) })).then(() => { if (d.state === 'ask') d.state = 'run'; item.resume(); }, () => { d.state = 'no'; item.cancel(); });
  }
  /** Text of a PDF or another document behind an address, with the sign-ins of the Soul browser. */
  async document(url, ext) {
    const r = await this.session().fetch(url, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`Die Datei ist nicht erreichbar (Fehler ${r.status}).`); const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 80e6) throw new Error('Die Datei ist zu groß zum Lesen.');
    if (ext === '.txt') return buf.toString('utf8'); const f = path.join(os.tmpdir(), `soul-${Date.now()}${ext}`); try { await fs.promises.writeFile(f, buf); return await extractText(f); } finally { fs.promises.rm(f, { force: true }).catch(() => {}); }
  }
  create(key, { visible = false, owner = '' } = {}) {
    this.session();
    const win = new BrowserWindow({
      width: 1280, height: 860, show: false, title: 'Soul-Browser', icon: this.icon, backgroundColor: '#ffffff', autoHideMenuBar: true, skipTaskbar: !visible,
      webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: !visible, backgroundThrottling: false, spellcheck: false, plugins: visible }, // plugins: the built-in PDF view
    });
    const entry = { win, pops: [], visible, owner, map: [], get wc() { const p = this.pops.filter((x) => !x.isDestroyed()).pop(); return (p || win).webContents; } }; this.prepare(entry, win);
    win.on('page-title-updated', (e, t) => { e.preventDefault(); win.setTitle('Soul-Browser · ' + t); });
    win.on('closed', () => this.wins.delete(key));
    if (visible) win.showInactive();
    this.wins.set(key, entry); return entry;
  }
  /** Rules for a window. Small extra windows (signing in with another account) really open and count as the current page until they close; ordinary new tabs stay in the same window. */
  prepare(entry, win) {
    const wc = win.webContents; wc.setAudioMuted(!entry.visible);
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (entry.visible && disposition === 'new-window' && /^(https?:|about:blank|$)/i.test(url)) return { action: 'allow', overrideBrowserWindowOptions: { parent: entry.win, autoHideMenuBar: true, icon: this.icon, title: 'Soul-Browser', webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } } };
      if (/^https?:/i.test(url)) setImmediate(() => { if (!win.isDestroyed()) wc.loadURL(url).catch(() => {}); }); return { action: 'deny' };
    });
    wc.on('did-create-window', (w) => { entry.pops.push(w); w.on('closed', () => { entry.pops = entry.pops.filter((x) => x !== w); }); this.prepare(entry, w); });
    const guard = (e, url) => { if (!/^(https?:|about:blank)/i.test(url)) e.preventDefault(); }; wc.on('will-navigate', (e) => guard(e, e.url)); wc.on('will-redirect', (e) => guard(e, e.url));
    wc.on('did-navigate', (_e, _url, code) => { entry.code = code; });
  }
  get(actor) { const e = this.wins.get(actor); if (!e || e.win.isDestroyed()) return null; return e; }
  ensure(actor) { return this.get(actor) || this.create(actor, { visible: actor === 'main' }); }
  closeFor(actor) { const e = this.get(actor); if (e) e.win.destroy(); }
  closeAll() { for (const e of this.wins.values()) if (!e.win.isDestroyed()) e.win.destroy(); }
  async cdp(e, method, params) { if (!e.wc.debugger.isAttached()) e.wc.debugger.attach('1.3'); return e.wc.debugger.sendCommand(method, params); }
  run(e, fn, ...args) { return e.wc.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`, true); }

  async goto(e, url, signal) {
    url = String(url).trim(); const bare = !/^[a-z][a-z0-9+.-]*:\/\//i.test(url), home = /^(localhost|[\w-]+\.(box|local|lan|home)|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/|$)/i.test(url); // devices at home have no certificate
    if (bare && !/^(about|data|file|javascript|blob|mailto):/i.test(url)) url = (home ? 'http://' : 'https://') + url;
    if (!/^https?:\/\//i.test(url)) throw new Error('Nur Internetadressen mit http oder https sind möglich.');
    for (const p of e.pops || []) if (!p.isDestroyed()) p.destroy();
    this.log({ type: 'browser', url }); e.file = null; e.code = 0;
    const open = async (u) => { let failed = null; const load = e.wc.loadURL(u).catch((err) => { if (!/ERR_ABORTED/.test(err.message)) failed = err; }); await Promise.race([load, nap(20000), aborted(signal)]); return failed; };
    let failed = await open(url); if (failed && bare && !home && /SSL|CERT|REFUSED|TIMED_OUT|CLOSED|RESET/.test(failed.code || failed.message)) failed = await open(url.replace(/^https/, 'http')); // old pages without encryption
    if (failed && !e.file) throw new Error('Seite nicht erreichbar: ' + why(failed.code || failed.message));
    if (!e.file) await this.settle(e, signal);
  }
  async settle(e, signal, max = 7000) {
    const t0 = Date.now(); let last = -1, quiet = 0;
    while (Date.now() - t0 < max && !(signal && signal.aborted)) {
      await new Promise((r) => setTimeout(r, 250));
      let n; try { n = await Promise.race([e.wc.executeJavaScript('(document.readyState==="loading"?-Math.random():1)*((document.body||{}).innerText||"").length+location.href.length'), new Promise((r) => setTimeout(() => r(-1), 1500))]); } catch { n = Math.random(); }
      if (n === last && !e.wc.isLoadingMainFrame()) { if (++quiet >= 3) return; } else quiet = 0; last = n;
    }
  }
  /** Frames from other addresses, such as cookie windows, sign-ins and players. They are closed to the page around them, but not to the browser. */
  outer(e) { const main = e.wc.mainFrame; return main.framesInSubtree.filter((f) => f !== main && f.parent && /^https?:/i.test(f.url) && f.origin !== f.parent.origin && !ADS.test(f.url)).slice(0, 14); }
  inFrame(f, fn, ...args) { return f.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`, true); }
  async where(e, f) {
    let x = 0, y = 0, first = null, fixed = false;
    for (let c = f; c.parent; c = c.parent) { if (c.parent.origin === c.origin && c !== f) { /* same address: still ask the page around it */ } const tok = 'soul' + Math.random().toString(36).slice(2), ask = this.inFrame(c.parent, pageWhere, tok); this.inFrame(c, frameCalls, tok).catch(() => {}); const r = await within(ask, 1300); if (!r) return null; x += r.x; y += r.y; fixed = fixed || r.fixed; first = first || r; if (!r.seen) first = { ...first, seen: false }; if (c.parent === e.wc.mainFrame) first = { ...first, H: r.H }; }
    return { ...first, x, y, fixed };
  }
  async look(e, { all = false, max = 9000 } = {}) {
    const r = await this.run(e, pageScan, { all, max, base: 0 }); e.map = [{ f: null, from: 0, n: r.n }]; r.code = e.code; if (r.type === 'application/pdf') { if (!e.doc || e.doc.url !== r.url) e.doc = { url: r.url, text: await this.document(r.url, '.pdf').catch((x) => '(' + x.message + ')') }; return { ...r, title: r.title || nameOf(r.url), text: e.doc.text.slice(0, max), more: false, cut: e.doc.text.length > max }; }
    let base = r.n, left = 5000; const over = [], rest = [], list = this.outer(e), spots = await Promise.all(list.map((f) => this.where(e, f).catch(() => null)));
    for (const [i, f] of list.entries()) {
      const p = spots[i]; if (!p || !p.seen || left < 200 || (!all && (p.y + p.h < -40 || p.y > p.H * 1.6))) continue; const host = (() => { try { return new URL(f.url).host; } catch { return ''; } })();
      if (CAPTCHA.test(f.url)) { if (p.w > 150 && p.h > 50) { rest.push('Sicherheitsabfrage „Ich bin kein Roboter“: Steht sie dir im Weg, löst sie nur der Nutzer selbst im Soul-Browser. Bitte ihn dann darum und warte.'); } continue; }
      const s = await within(this.inFrame(f, pageScan, { all, max: Math.min(left, 3000), base }), 2500); if (!s || !s.text) continue; e.map.push({ f, from: base, n: s.n }); base += s.n; left -= s.text.length;
      (p.fixed ? over : rest).push(`${p.fixed ? 'Fenster über der Seite' : 'Eingebettet'} (${host}):\n${s.text}`);
    }
    r.text = [...over, over.length && r.text ? 'Die Seite selbst:\n' + r.text : r.text, ...rest].filter(Boolean).join('\n\n'); if (WALL.test(r.title) || (WALL.test(r.text) && r.text.length < 1500)) r.human = true; return r;
  }
  part(e, n) { const m = (e.map || []).find((x) => n > x.from && n <= x.from + x.n); return m ? { f: m.f, n: n - m.from } : { f: null, n }; }
  /** Runs fn(number inside its frame, ...args) where the numbered element lives. */
  at(e, n, fn, ...args) { const p = this.part(e, n); return p.f ? this.inFrame(p.f, fn, p.n, ...args) : this.run(e, fn, p.n, ...args); }
  async target(e, n) {
    const t = await this.at(e, n, pageTarget).catch(() => null); if (!t) throw new Error(`Element ${n} gibt es auf dieser Seite nicht mehr. Bitte browser_look aufrufen.`);
    const { f } = this.part(e, n); if (f) { await nap(120); const p = await this.where(e, f).catch(() => null); if (p) { t.x += p.x; t.y += p.y; } else t.ok = false; } return t;
  }
  /** The name of what lies at a place of the window, also inside of frames. */
  async under(e, x, y) { const u = await this.run(e, pageUnder, x, y); if (!u.frame) return u.name; for (const f of this.outer(e)) { const p = await this.where(e, f).catch(() => null); if (p && x >= p.x && y >= p.y && x <= p.x + p.w && y <= p.y + p.h) { if (CAPTCHA.test(f.url)) throw new Error('Das ist eine Sicherheitsabfrage. Die löst der Nutzer selbst, bitte ihn darum.'); const r = await within(this.inFrame(f, pageUnder, x - p.x, y - p.y), 1500); return r ? r.name : ''; } } return ''; }
  size(e) { return this.run(e, () => ({ w: innerWidth, h: innerHeight })); }
  async mouse(e, kind, x, y, x2, y2) {
    const m = (type, px, py, o = {}) => this.cdp(e, 'Input.dispatchMouseEvent', { type, x: px, y: py, ...o });
    if (kind === 'double') { await this.clickAt(e, x, y, 1); return this.clickAt(e, x, y, 2); } await m('mouseMoved', x, y); if (kind === 'hover') return;
    if (kind === 'right') { await m('mousePressed', x, y, { button: 'right', clickCount: 1 }); return m('mouseReleased', x, y, { button: 'right', clickCount: 1 }); }
    await m('mousePressed', x, y, { button: 'left', clickCount: 1 }); for (let i = 1; i <= 12; i++) { await m('mouseMoved', x + (x2 - x) * i / 12, y + (y2 - y) * i / 12, { button: 'left', buttons: 1 }); await nap(16); } await m('mouseReleased', x2, y2, { button: 'left', clickCount: 1 });
  }
  async clickAt(e, x, y, count = 1) {
    const b = { x, y, button: 'left', clickCount: count };
    await this.cdp(e, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await this.cdp(e, 'Input.dispatchMouseEvent', { type: 'mousePressed', ...b }); await this.cdp(e, 'Input.dispatchMouseEvent', { type: 'mouseReleased', ...b });
  }
  async key(e, key, hold = 0) {
    const one = /^[a-z0-9]$/i.test(key) ? [key.toLowerCase(), key.toUpperCase().charCodeAt(0), key.toLowerCase()] : null; const K = one || { arrowleft: ['ArrowLeft', 37], arrowright: ['ArrowRight', 39], left: ['ArrowLeft', 37], right: ['ArrowRight', 39], up: ['ArrowUp', 38], down: ['ArrowDown', 40], pageup: ['PageUp', 33], pagedown: ['PageDown', 34], home: ['Home', 36], end: ['End', 35], delete: ['Delete', 46], shift: ['Shift', 16], esc: ['Escape', 27], enter: ['Enter', 13, '\r'], tab: ['Tab', 9], escape: ['Escape', 27], backspace: ['Backspace', 8], arrowdown: ['ArrowDown', 40], arrowup: ['ArrowUp', 38], space: [' ', 32, ' '] }[String(key).toLowerCase()];
    if (!K) throw new Error('Unbekannte Taste: ' + key);
    const p = { key: K[0], code: K[0] === ' ' ? 'Space' : one ? (/\d/.test(key) ? 'Digit' : 'Key') + key.toUpperCase() : K[0], windowsVirtualKeyCode: K[1], ...(K[2] ? { text: K[2] } : {}) };
    await this.cdp(e, 'Input.dispatchKeyEvent', { type: K[2] ? 'keyDown' : 'rawKeyDown', ...p }); if (hold) await nap(Math.min(hold, 10) * 1000); await this.cdp(e, 'Input.dispatchKeyEvent', { type: 'keyUp', ...p });
  }
  async insert(e, text) { await this.cdp(e, 'Input.insertText', { text }); }
  async shot(e, maxW = 1100) {
    const r = await this.cdp(e, 'Page.captureScreenshot', { format: 'jpeg', quality: 78, captureBeyondViewport: false }); const { nativeImage } = require('electron');
    let img = nativeImage.createFromBuffer(Buffer.from(r.data, 'base64')); if (img.getSize().width > maxW) img = img.resize({ width: maxW, quality: 'good' });
    return { base64: img.toJPEG(78).toString('base64'), ...img.getSize() };
  }
  async back(e, signal) { if (!e.wc.navigationHistory.canGoBack()) throw new Error('Es gibt keine vorherige Seite.'); e.wc.navigationHistory.goBack(); await this.settle(e, signal); }

  /** Research windows are reused, one per caller. */
  async article(actor, url, signal) {
    const e = this.get('r:' + actor) || this.create('r:' + actor); await this.goto(e, url, signal);
    if (e.file) { const f = e.file; if (!f.ext) throw new Error(`Hinter dieser Adresse liegt eine Datei (${f.name}), keine Seite.`); return { title: f.name, url: f.url, text: (await this.document(f.url, f.ext)) || '(leer)' }; }
    let r = await this.run(e, pageArticle); if (r.type === 'application/pdf') return { title: r.title || nameOf(r.url), url: r.url, text: (await this.document(r.url, '.pdf')) || '(leer)' }; for (let i = 0; i < 4 && (WALL.test(r.title) || (r.text.length < 1500 && WALL.test(r.text))) && !(signal && signal.aborted); i++) { r.human = true; await nap(2000); r = { ...(await this.run(e, pageArticle)) }; } // some of these checks pass on their own
    if (WALL.test(r.title) || (r.text.length < 1500 && WALL.test(r.text))) r.human = true; else r.human = false; r.code = e.code; return r;
  }
  /** Pictures of a page (own hidden window for an address, otherwise the open page) or of the picture search. */
  async images(actor, { url, search }, signal) {
    let e, r; if (search) { e = this.get('r:' + actor) || this.create('r:' + actor); await this.goto(e, 'https://www.bing.com/images/search?setlang=de&q=' + encodeURIComponent(search), signal); r = { title: 'Bildersuche: ' + search, url: e.wc.getURL(), items: await this.run(e, pageHits), small: 0, found: true }; }
    else {
      const open = this.get(actor); if (!url && !open) throw new Error('Es ist keine Seite offen. Gib url an oder search für die Bildersuche.'); if (url) { e = this.get('r:' + actor) || this.create('r:' + actor); await this.goto(e, url, signal); } else e = open;
      await within(this.run(e, pageWalk), 9000); r = await this.run(e, pageImages); for (const f of this.outer(e).filter((x) => !CAPTCHA.test(x.url)).slice(0, 6)) { const s = await within(this.inFrame(f, pageImages), 2500); if (s) r.items.push(...s.items.filter((i) => i.name !== 'Vorschaubild der Seite' && !r.items.some((o) => o.url === i.url)).map((i) => ({ ...i, from: f.url }))); }
    }
    r.items = r.items.slice(0, 120).map((i) => ({ from: r.url, ...i })); r.e = e; r.code = e.code; this.pics.set(actor, r); return r;
  }
  /** The bytes of a picture. First like a browser would fetch it, then from inside the page, last the small preview of the search. */
  async picture(e, it) {
    const ok = (b) => (b && b.length > 60 && imageType(b) ? { buf: b, ext: imageType(b) } : null), get = async (u) => { for (let n = 0; ; n++) { const r = await this.session().fetch(u, { headers: { Referer: referer(it.from, u), Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8' }, signal: AbortSignal.timeout(25000) }); if (r.ok) return ok(Buffer.from(await r.arrayBuffer())); if (![429, 503].includes(r.status) || n > 1) return null; await nap(Math.min(8000, (+r.headers.get('retry-after') || 2 + n * 2) * 1000)); } };
    if (/^data:/.test(it.url)) { const m = /^data:([^,]*),([\s\S]*)$/.exec(it.url); return ok(/;base64/i.test(m[1]) ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]))); }
    let r = /^blob:/.test(it.url) ? null : await get(it.url).catch(() => null); if (r) return r;
    const kept = async (u) => (/^http/.test(u || '') && e && !e.win.isDestroyed() ? ok((await within(this.loaded(e, u), 6000)) || Buffer.alloc(0)) : null); if ((r = await kept(it.url))) return r;
    if (e && !e.win.isDestroyed()) { const b = await within(this.run(e, async (u) => { const x = await fetch(u); if (!x.ok) return ''; const d = new Uint8Array(await x.arrayBuffer()); let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768)); return btoa(s); }, it.url), 20000); if ((r = b ? ok(Buffer.from(b, 'base64')) : null)) return r; }
    if ((r = await kept(it.small))) return { ...r, preview: true };
    return it.small ? get(it.small).then((x) => x && { ...x, preview: true }).catch(() => null) : null;
  }
  /** What the page itself has already loaded, for pictures a site hands out only once. */
  async loaded(e, url) {
    try { await this.cdp(e, 'Page.enable'); const { frameTree } = await this.cdp(e, 'Page.getFrameTree'), r = await this.cdp(e, 'Page.getResourceContent', { frameId: frameTree.frame.id, url }); return Buffer.from(r.content, r.base64Encoded ? 'base64' : 'utf8'); } catch { return null; } finally { await this.cdp(e, 'Page.disable').catch(() => {}); }
  }
  /** One sheet with all pictures and their numbers, for the user and for a brain that wants to see them. */
  async sheet(pics) {
    const e = this.get('sheet') || this.create('sheet'), cell = (p) => `<figure><img src="${p.src.replace(/"/g, '%22')}"><b>${p.n}</b></figure>`, cols = pics.length < 3 ? pics.length : pics.length < 7 ? 3 : 4, rows = Math.ceil(pics.length / cols), file = path.join(os.tmpdir(), `soul-bilder-${process.pid}.html`);
    await fs.promises.writeFile(file, `<!doctype html><meta charset=utf-8><style>body{margin:0;background:#17120f;display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px;padding:8px;width:1000px;box-sizing:border-box}figure{margin:0;position:relative;height:${cols < 3 ? 460 : 230}px;background:#241d19;border-radius:8px;overflow:hidden}img{width:100%;height:100%;object-fit:contain}b{position:absolute;left:6px;top:6px;background:#ffb454;color:#17120f;font:700 18px system-ui;border-radius:6px;padding:1px 8px}</style>${pics.map(cell).join('')}`);
    try { await within(e.wc.loadFile(file), 8000); await within(this.run(e, () => Promise.all([...document.images].map((i) => i.complete || new Promise((r) => { i.onload = i.onerror = r; })))), 7000); const r = await this.cdp(e, 'Page.captureScreenshot', { format: 'jpeg', quality: 80, captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1000, height: rows * ((cols < 3 ? 460 : 230) + 8) + 8, scale: 1 } }); return r.data; } finally { fs.promises.rm(file, { force: true }).catch(() => {}); if (!e.win.isDestroyed()) e.win.destroy(); }
  }
  /** Tries the next engine when the hits are not about the question; if none fits, the first ones are returned marked as such. */
  async search(actor, query, signal, { fitting = () => 1, keywords = () => [] } = {}) {
    const e = this.get('r:' + actor) || this.create('r:' + actor); const q = encodeURIComponent(query), key = keywords(query), lean = key.length > 1 ? encodeURIComponent(key.join(' ')) : q; const errors = []; let poor = null;
    const engines = [
      ['DuckDuckGo', 'https://html.duckduckgo.com/html/?kl=de-de&q=' + q, () => [...document.querySelectorAll('.result:not(.result--ad)')].map((r) => { const a = r.querySelector('.result__a'); let u = a && a.href; try { const x = new URL(u); if (x.searchParams.get('uddg')) u = x.searchParams.get('uddg'); } catch {} return a && { title: a.innerText.trim(), url: u, snippet: ((r.querySelector('.result__snippet') || {}).innerText || '').trim() }; }).filter(Boolean)],
      ['Bing', 'https://www.bing.com/search?setlang=de&q=' + lean, () => [...document.querySelectorAll('li.b_algo')].map((r) => { const a = r.querySelector('h2 a'); let u = a && a.href; try { const p = new URL(u).searchParams.get('u'); if (p && p.startsWith('a1')) u = atob(p.slice(2).replace(/-/g, '+').replace(/_/g, '/')); } catch {} return a && { title: a.innerText.trim(), url: u, snippet: ((r.querySelector('.b_caption p, p') || {}).innerText || '').trim() }; }).filter(Boolean)],
      ['Brave', 'https://search.brave.com/search?q=' + q, () => [...document.querySelectorAll('.snippet[data-type="web"]')].map((r) => { const a = r.querySelector('a'); return a && { title: ((r.querySelector('.title') || a).innerText || '').trim(), url: a.href, snippet: ((r.querySelector('.generic-snippet, .snippet-description') || {}).innerText || '').trim() }; }).filter(Boolean)],
    ];
    for (const [name, url, fn] of engines) { try { await this.goto(e, url, signal); const r = await this.run(e, fn); if (r.length && fitting(query, r)) return { engine: name, results: r.slice(0, 8), fits: true }; if (r.length && !poor) poor = { engine: name, results: r.slice(0, 8), fits: false }; errors.push(name + ': keine passenden Treffer'); } catch (err) { errors.push(name + ': ' + err.message); } if (signal && signal.aborted) break; }
    if (poor) return poor;
    throw new Error('Die Websuche hat nichts geliefert (' + errors.join('; ') + ').');
  }
}
/** A name that is not taken yet: „Bild (2).png“. */
function free(p) { const x = path.parse(p); let q = p; for (let i = 2; fs.existsSync(q); i++) q = path.join(x.dir, `${x.name} (${i})${x.ext}`); return q; }
function nameOf(u) { try { return decodeURIComponent(new URL(u).pathname.split('/').pop()) || u; } catch { return u; } }
function why(c) { const t = { NAME_NOT_RESOLVED: 'Diese Adresse gibt es nicht. Suche die richtige mit web_search.', INTERNET_DISCONNECTED: 'Der PC ist nicht mit dem Internet verbunden.', CONNECTION_REFUSED: 'Dort antwortet niemand.', CONNECTION_TIMED_OUT: 'Die Seite antwortet nicht.', TUNNEL_CONNECTION_FAILED: 'Der Proxy dieses Netzwerks lässt die Seite nicht durch, oder es gibt sie nicht.', BLOCKED_BY: 'Die Seite wird auf diesem PC blockiert.', TOO_MANY_REDIRECTS: 'Die Seite leitet im Kreis weiter.' }; const k = Object.keys(t).find((x) => String(c).includes(x)); return k ? t[k] : /CERT|SSL/.test(c) ? `Das Sicherheitszertifikat der Seite ist ungültig (${c}).` : String(c); }
function imageType(b) { const h = b.subarray(0, 16).toString('latin1'), t = b.subarray(0, 600).toString('utf8'); return h.startsWith('\x89PNG') ? '.png' : h.startsWith('\xff\xd8\xff') ? '.jpg' : h.startsWith('GIF8') ? '.gif' : h.startsWith('RIFF') && h.slice(8, 12) === 'WEBP' ? '.webp' : /^....ftypavi[fs]/s.test(h) ? '.avif' : h.startsWith('BM') ? '.bmp' : h.startsWith('\0\0\x01\0') ? '.ico' : /<svg[\s>]/i.test(t) && !/<html/i.test(t) ? '.svg' : ''; }
function aborted(signal) { return new Promise((r) => { if (signal) signal.addEventListener('abort', r, { once: true }); }); }

module.exports = { SoulBrowser, pageScan, pageTarget, imageType, free, referer, WALL, RISKY };
