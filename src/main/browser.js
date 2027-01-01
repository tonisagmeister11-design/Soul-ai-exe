'use strict';
// Soul's own browser. The chat uses a visible window with its own profile; background agents and research use
// invisible windows. Pages are read as text with numbered controls and operated with real input events.
const { BrowserWindow, session, shell } = require('electron');
const PARTITION = 'persist:soul-browser';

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
            put(`[${i}] ${role} "${name}"${v}${h}`);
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
  return { title: document.title, url: location.href, text: out.join('\n'), more: more || (!opts.all && scrollY + H < de.scrollHeight - 80), at: Math.round(scrollY / Math.max(1, de.scrollHeight - H) * 100), w: innerWidth, h: innerHeight };
}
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
  return { title: document.title, url: location.href, text: t.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim() };
}

class SoulBrowser {
  constructor({ icon, log = () => {} } = {}) { this.icon = icon; this.log = log; this.wins = new Map(); this.sess = null; this.cursor = new Map(); }
  session() {
    if (this.sess) return this.sess;
    const s = session.fromPartition(PARTITION);
    s.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen')); s.setPermissionCheckHandler((_wc, perm) => perm === 'fullscreen');
    s.setUserAgent(s.getUserAgent().replace(/\s(Electron|soul-ai|Soul|SOUL AI)\/\S+/gi, ''), 'de-DE,de,en-US,en');
    this.sess = s; return s;
  }
  onDownload(fn) { this.session().on('will-download', fn); }
  create(key, { visible = false, owner = '' } = {}) {
    this.session();
    const win = new BrowserWindow({
      width: 1280, height: 860, show: false, title: 'Soul-Browser', icon: this.icon, backgroundColor: '#ffffff', autoHideMenuBar: true, skipTaskbar: !visible,
      webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: !visible, backgroundThrottling: false, spellcheck: false },
    });
    const wc = win.webContents; wc.setAudioMuted(!visible);
    wc.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) setImmediate(() => { if (!win.isDestroyed()) wc.loadURL(url).catch(() => {}); }); return { action: 'deny' }; });
    const guard = (e, url) => { if (!/^(https?:|about:blank)/i.test(url)) e.preventDefault(); }; wc.on('will-navigate', (e) => guard(e, e.url)); wc.on('will-redirect', (e) => guard(e, e.url));
    win.on('page-title-updated', (e, t) => { e.preventDefault(); win.setTitle('Soul-Browser · ' + t); });
    win.on('closed', () => this.wins.delete(key));
    if (visible) win.showInactive();
    const entry = { win, wc, visible, owner }; this.wins.set(key, entry); return entry;
  }
  get(actor) { const e = this.wins.get(actor); if (!e || e.win.isDestroyed()) return null; return e; }
  ensure(actor) { return this.get(actor) || this.create(actor, { visible: actor === 'main' }); }
  closeFor(actor) { const e = this.get(actor); if (e) e.win.destroy(); }
  closeAll() { for (const e of this.wins.values()) if (!e.win.isDestroyed()) e.win.destroy(); }
  async cdp(e, method, params) { if (!e.wc.debugger.isAttached()) e.wc.debugger.attach('1.3'); return e.wc.debugger.sendCommand(method, params); }
  run(e, fn, ...args) { return e.wc.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`, true); }

  async goto(e, url, signal) {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
    if (!/^https?:\/\//i.test(url)) throw new Error('Nur Internetadressen mit http oder https sind möglich.');
    this.log({ type: 'browser', url });
    let failed = null;
    const load = e.wc.loadURL(url).catch((err) => { if (!/ERR_ABORTED/.test(err.message)) failed = err; });
    await Promise.race([load, new Promise((r) => setTimeout(r, 20000)), aborted(signal)]);
    if (failed) throw new Error('Seite nicht erreichbar: ' + (failed.code || failed.message));
    await this.settle(e, signal);
  }
  async settle(e, signal, max = 7000) {
    const t0 = Date.now(); let last = -1, quiet = 0;
    while (Date.now() - t0 < max && !(signal && signal.aborted)) {
      await new Promise((r) => setTimeout(r, 250));
      let n; try { n = await Promise.race([e.wc.executeJavaScript('(document.readyState==="loading"?-Math.random():1)*((document.body||{}).innerText||"").length+location.href.length'), new Promise((r) => setTimeout(() => r(-1), 1500))]); } catch { n = Math.random(); }
      if (n === last && !e.wc.isLoadingMainFrame()) { if (++quiet >= 3) return; } else quiet = 0; last = n;
    }
  }
  async look(e, { all = false, max = 9000 } = {}) { return this.run(e, pageScan, { all, max }); }
  async target(e, n) { const t = await this.run(e, pageTarget, n); if (!t) throw new Error(`Element ${n} gibt es auf dieser Seite nicht mehr. Bitte browser_look aufrufen.`); return t; }
  async clickAt(e, x, y, count = 1) {
    const b = { x, y, button: 'left', clickCount: count };
    await this.cdp(e, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await this.cdp(e, 'Input.dispatchMouseEvent', { type: 'mousePressed', ...b }); await this.cdp(e, 'Input.dispatchMouseEvent', { type: 'mouseReleased', ...b });
  }
  async key(e, key) {
    const K = { enter: ['Enter', 13, '\r'], tab: ['Tab', 9], escape: ['Escape', 27], backspace: ['Backspace', 8], arrowdown: ['ArrowDown', 40], arrowup: ['ArrowUp', 38], space: [' ', 32, ' '] }[String(key).toLowerCase()];
    if (!K) throw new Error('Unbekannte Taste: ' + key);
    const p = { key: K[0], code: K[0] === ' ' ? 'Space' : K[0], windowsVirtualKeyCode: K[1], ...(K[2] ? { text: K[2] } : {}) };
    await this.cdp(e, 'Input.dispatchKeyEvent', { type: K[2] ? 'keyDown' : 'rawKeyDown', ...p }); await this.cdp(e, 'Input.dispatchKeyEvent', { type: 'keyUp', ...p });
  }
  async insert(e, text) { await this.cdp(e, 'Input.insertText', { text }); }
  async shot(e, maxW = 1100) {
    const r = await this.cdp(e, 'Page.captureScreenshot', { format: 'jpeg', quality: 78, captureBeyondViewport: false }); const { nativeImage } = require('electron');
    let img = nativeImage.createFromBuffer(Buffer.from(r.data, 'base64')); if (img.getSize().width > maxW) img = img.resize({ width: maxW, quality: 'good' });
    return { base64: img.toJPEG(78).toString('base64'), ...img.getSize() };
  }
  async back(e, signal) { if (!e.wc.navigationHistory.canGoBack()) throw new Error('Es gibt keine vorherige Seite.'); e.wc.navigationHistory.goBack(); await this.settle(e, signal); }

  /** Research windows are reused, one per caller. */
  async article(actor, url, signal) { const e = this.get('r:' + actor) || this.create('r:' + actor); await this.goto(e, url, signal); return this.run(e, pageArticle); }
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
function aborted(signal) { return new Promise((r) => { if (signal) signal.addEventListener('abort', r, { once: true }); }); }

module.exports = { SoulBrowser, pageScan, pageTarget };
