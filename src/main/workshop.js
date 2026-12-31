'use strict';
// Isolated helper windows: 3D code and SVG run in a window without network or file access; websites and games are
// tested in a second one that may only load the local preview server and HTTPS resources. A hung script is killed.
const { BrowserWindow, session, nativeImage } = require('electron');
const path = require('path');
const PAGE = path.join(__dirname, '..', '..', 'dist', 'renderer', 'workshop.html');

class Workshop {
  constructor() { this.win = null; this.queue = Promise.resolve(); }
  async page() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const ses = session.fromPartition('soul-workshop'); ses.setPermissionRequestHandler((_w, _p, cb) => cb(false)); ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|data|blob|devtools):/.test(d.url) || (d.url.startsWith('file:') && !/\/dist\/renderer\/workshop\.(html|js)$/.test(d.url)) }));
    const win = new BrowserWindow({ width: 1100, height: 1100, show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', (e) => e.preventDefault());
    this.win = win; await win.loadFile(PAGE); return win;
  }
  /** One job at a time; a job that hangs or crashes takes its window with it and the next one gets a fresh one. */
  job(expr, { timeout = 90000, signal } = {}) {
    const run = async () => {
      if (signal && signal.aborted) throw Object.assign(new Error('Abgebrochen'), { name: 'AbortError' });
      const win = await this.page(); let timer, off;
      const guard = new Promise((_, rej) => { const kill = (m, name) => { if (this.win === win) this.win = null; if (!win.isDestroyed()) win.destroy(); rej(Object.assign(new Error(m), name ? { name } : {})); }; timer = setTimeout(() => kill('Der Code lief länger als ' + timeout / 1000 + ' Sekunden und wurde angehalten. Vermutlich eine Endlosschleife oder zu viele Teile.'), timeout); if (signal) { const f = () => kill('Abgebrochen', 'AbortError'); signal.addEventListener('abort', f, { once: true }); off = () => signal.removeEventListener('abort', f); } win.webContents.once('render-process-gone', () => kill('Der Code hat zu viel Speicher gebraucht und wurde beendet. Bitte sparsamer bauen.')); });
      guard.catch(() => {});
      try { return await Promise.race([win.webContents.executeJavaScript(expr, true), guard]); } finally { clearTimeout(timer); if (off) off(); if (!win.isDestroyed()) win.webContents.removeAllListeners('render-process-gone'); }
    };
    const p = this.queue.then(run, run); this.queue = p.catch(() => {}); return p;
  }
  model3d(code, { formats, signal }) { return this.job(`window.runModel(${JSON.stringify(String(code))}, ${JSON.stringify(formats)})`, { signal }); }
  svgStrokes(svg, signal, opts = {}) { return this.job(`window.svgStrokes(${JSON.stringify(String(svg))}, ${JSON.stringify(opts)})`, { timeout: 30000, signal }); }
  svgImage(svg, signal) { return this.job(`window.svgImage(${JSON.stringify(String(svg))})`, { timeout: 30000, signal }); }

  /** Opens a local page invisibly, collects errors, optionally operates it, and takes a picture. */
  async preview(url, { keys, clickText, signal, wait = 1800 } = {}) {
    const ses = session.fromPartition('soul-preview'); ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    const win = new BrowserWindow({ width: 1280, height: 800, show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false } });
    const wc = win.webContents, errors = [], logs = []; wc.setAudioMuted(true); wc.setFrameRate(30); wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    const add = (l, t) => { t = String(t).replace(/\s+/g, ' ').slice(0, 300); if (l.length < 12 && !l.includes(t)) l.push(t); };
    wc.on('console-message', (e) => { const lv = e.level, m = `${e.message}${e.lineNumber ? ` (${String(e.sourceId || '').split('/').pop()}:${e.lineNumber})` : ''}`; if (/Electron Security Warning/.test(m)) return; if (lv === 'error') add(errors, m); else if (lv === 'warning') add(logs, 'Warnung: ' + m); else add(logs, m); });
    wc.on('did-fail-load', (_e, _c, d, u, main) => { if (main) add(errors, `Seite lädt nicht: ${d}`); else add(errors, `Nicht geladen: ${u} (${d})`); });
    const nap = (ms) => new Promise((r) => setTimeout(r, ms)); const done = new Promise((r) => { if (signal) signal.addEventListener('abort', r, { once: true }); });
    // A busy PC answers slowly too, so a page only counts as hung after it stayed silent for a long time.
    let hung = false; const js = (c, t = 15000) => (hung ? Promise.reject(new Error('keine Antwort')) : Promise.race([wc.executeJavaScript(c, true), nap(t).then(() => { hung = true; throw new Error('keine Antwort'); })]));
    try {
      ses.webRequest.onCompleted((d) => { if (d.statusCode >= 400 && !/favicon\.ico/.test(d.url)) add(errors, `Datei fehlt (${d.statusCode}): ${d.url}`); });
      await Promise.race([wc.loadURL(url).catch(() => {}), nap(15000), done]); await Promise.race([nap(wait), done]); if (signal && signal.aborted) throw Object.assign(new Error('Abgebrochen'), { name: 'AbortError' });
      let clicked = null;
      try {
        if (clickText) { const p = await js(`(() => { const t=${JSON.stringify(clickText.toLowerCase())}; const el=[...document.querySelectorAll('button,a,[role=button],input[type=button],input[type=submit],summary,label,canvas')].find((e)=>(e.innerText||e.value||'').toLowerCase().includes(t)); if(!el) return null; el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`); clicked = !!p; if (p) { for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: p.x, y: p.y, button: 'left', clickCount: 1 }); await nap(700); } }
        const KEY = { left: 'Left', right: 'Right', up: 'Up', down: 'Down', space: 'Space', enter: 'Return', esc: 'Escape', escape: 'Escape' };
        for (const k of String(keys || '').trim().split(/\s+/).filter(Boolean).slice(0, 60)) { const keyCode = KEY[k.toLowerCase()] || k; wc.sendInputEvent({ type: 'keyDown', keyCode }); await nap(90); wc.sendInputEvent({ type: 'keyUp', keyCode }); await nap(40); }
        if (keys) await nap(400);
      } catch (e) { if (!hung) add(errors, 'Bedienung nicht möglich: ' + e.message); }
      if (clickText && clicked === false) add(logs, `Kein Knopf mit „${clickText}“ gefunden`);
      const text = hung ? '' : await js(`(document.body?document.body.innerText:'').replace(/\\s+/g,' ').trim().slice(0,700)`).catch(() => '');
      const buttons = hung || clickText || keys ? [] : await js(`[...document.querySelectorAll('button,[role=button],input[type=button],input[type=submit]')].filter((e)=>e.offsetParent).map((e)=>(e.innerText||e.value||'').trim().slice(0,30)).filter(Boolean).slice(0,8)`).catch(() => []);
      let image = null; if (!hung) { const im = await Promise.race([wc.capturePage(), nap(15000).then(() => null)]); if (im && !im.isEmpty()) { const small = nativeImage.createFromBuffer(im.toPNG()).resize({ width: 960, quality: 'good' }); image = small.toJPEG(80).toString('base64'); if (blank(small)) add(errors, 'Das Bild ist einfarbig, es wird offenbar nichts gezeichnet'); } }
      if (hung) add(errors, 'Die Seite hängt, vermutlich eine Endlosschleife');
      return { errors, logs, text, image, buttons };
    } finally { if (!win.isDestroyed()) win.destroy(); }
  }
  close() { if (this.win && !this.win.isDestroyed()) this.win.destroy(); this.win = null; }
}
function blank(img) { const b = img.resize({ width: 48, height: 30 }).toBitmap(); let min = 255, max = 0; for (let i = 0; i < b.length; i += 4) { const l = (b[i] + b[i + 1] * 2 + b[i + 2]) / 4; if (l < min) min = l; if (l > max) max = l; } return max - min < 3; }
module.exports = { Workshop };
