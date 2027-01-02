'use strict';
// Soul: window, tray and life cycle. Services live in services.js, requests from the window in ipc.js.
const { app, safeStorage, BrowserWindow, ipcMain, shell, globalShortcut, screen, Menu, nativeImage, Tray, Notification, utilityProcess } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

if (app.isPackaged) { for (const k of ['SOUL_USER_DATA', 'SOUL_ENGINE_URL', 'SOUL_ENGINE_KEY', 'SOUL_ENGINE_CTX', 'SOUL_LLAMA_DIR']) delete process.env[k]; app.setPath('userData', path.join(app.getPath('appData'), 'SOUL AI')); } // same folder as earlier versions: chats and projects stay
if (process.env.SOUL_USER_DATA) app.setPath('userData', process.env.SOUL_USER_DATA);
if (process.env.SOUL_SOFTWARE_GL) { app.commandLine.appendSwitch('use-angle', 'swiftshader'); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); }
app.disableDomainBlockingFor3DAPIs(); // after a second graphics driver crash the being would otherwise stay away until the next start
app.on('child-process-gone', (_e, d) => { if (!quitting && svc && d.reason !== 'clean-exit') svc.perms.log({ type: 'process-gone', process: d.type, name: d.name || '', reason: d.reason, code: d.exitCode }); });
app.setAppUserModelId('ai.soul.desktop');
const { createServices } = require('./services');
const { registerIpc } = require('./ipc');

const { freeCorner, overlap } = require('./canvas');
let win = null, tray = null, svc = null, quitting = false, compact = null, told = false;
const confirms = new Map(), calls = new Map();
const iconFile = path.join(__dirname, '..', '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const icon = () => (fs.existsSync(iconFile) ? nativeImage.createFromPath(iconFile) : undefined);
const send = (channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send('soul:event', { channel, payload }); };
const show = () => { if (!win || win.isDestroyed()) createWindow(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); };

function rendererCall(method, data, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    if (!win || win.isDestroyed()) return reject(new Error('Das Fenster ist geschlossen.'));
    const reqId = crypto.randomUUID(), timer = setTimeout(() => { calls.delete(reqId); reject(new Error('Keine Antwort vom Fenster: ' + method)); }, timeoutMs);
    calls.set(reqId, { resolve, timer }); send('rreq', { reqId, method, data });
  });
}
function confirmInWindow(req) { return new Promise((resolve) => { confirms.set(req.id, { resolve, req }); show(); win.flashFrame(true); send('confirm', req); }); }

/** Small always-on-top window while Soul works in other programs, so the desktop stays visible. */
function setCompact(on, avoid = null) {
  if (!win || win.isDestroyed()) return;
  const place = () => { // avoid: rectangle in screen pixels that Soul must not cover
    const a = avoid && (process.platform === 'win32' ? screen.screenToDipRect(null, { x: avoid.x, y: avoid.y, width: avoid.w, height: avoid.h }) : { x: avoid.x, y: avoid.y, width: avoid.w, height: avoid.h }), box = a && { x: a.x, y: a.y, w: a.width, h: a.height }, now = win.getBounds();
    if (compact.placed && (!box || !overlap({ x: now.x, y: now.y, w: now.width, h: now.height }, box))) return;
    const wa = screen.getDisplayMatching(now).workArea, c = freeCorner({ x: wa.x, y: wa.y, w: wa.width, h: wa.height }, box); compact.placed = true; win.setBounds({ x: c.x, y: c.y, width: c.w, height: c.h });
  };
  if (on && compact) { place(); return; }
  if (on && !compact) {
    compact = { bounds: win.getNormalBounds(), maximized: win.isMaximized() };
    if (win.isMaximized()) win.unmaximize(); win.setMinimumSize(320, 300); place(); win.setAlwaysOnTop(true, 'floating'); send('compact', true);
  } else if (!on && compact) { win.setAlwaysOnTop(false); win.setMinimumSize(940, 620); win.setBounds(compact.bounds); if (compact.maximized) win.maximize(); compact = null; send('compact', false); }
}
function killSwitch(on) {
  if (on) { svc.halt(); for (const [id, c] of confirms) { c.resolve(false); confirms.delete(id); } setCompact(false); show(); } else svc.perms.resume();
  send('killswitch', { halted: svc.perms.halted }); return { halted: svc.perms.halted };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 940, minHeight: 620, backgroundColor: '#050608', show: false, title: 'Soul', icon: icon(), titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin' ? undefined : { color: '#00000000', symbolColor: '#d9d4c9', height: 40 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  Menu.setApplicationMenu(null); win.loadFile(path.join(__dirname, '..', '..', 'dist', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { win.show(); if (!process.env.SOUL_NO_MAXIMIZE) win.maximize(); });
  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.on('render-process-gone', (_e, d) => { if (!quitting && d.reason !== 'clean-exit') wc.reload(); });
  // The microphone is only granted to Soul's own window, which asks for it when the user presses the microphone button.
  wc.session.setPermissionRequestHandler((w, permission, cb, details) => cb(!!win && w === win.webContents && (permission === 'media' ? (details.mediaTypes || []).every((t) => t === 'audio') : permission === 'clipboard-sanitized-write')));
  wc.on('did-finish-load', () => { for (const c of confirms.values()) send('confirm', c.req); });
  win.on('close', (e) => {
    const busy = svc.manager.list().some((a) => ['running', 'waiting', 'scheduled'].includes(a.status)) || svc.agent.busy || !!svc.engine.download;
    if (quitting || !busy || !svc.store.get().background.keepRunning) return;
    e.preventDefault(); win.hide(); // agents and downloads keep working, visible in the tray
    if (!told) { told = true; notify('Soul arbeitet im Hintergrund weiter', 'Agenten und Downloads laufen. Beenden: Rechtsklick auf das Symbol neben der Uhr.'); }
  });
  win.on('closed', () => { win = null; });
}
function notify(title, body) { if (win && !win.isDestroyed() && win.isFocused()) return; if (!Notification.isSupported()) return; const n = new Notification({ title, body, icon: icon(), silent: true }); n.on('click', show); n.show(); }
function createTray() {
  const i = icon(); if (!i || i.isEmpty()) return; tray = new Tray(i.resize({ width: 16, height: 16 })); tray.setToolTip('Soul'); tray.on('click', show);
  const menu = () => { const n = svc.manager.activeCount(); tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Soul öffnen', click: show }, { label: n ? `${n} Agent${n > 1 ? 'en' : ''} bei der Arbeit` : 'Keine Agenten aktiv', enabled: false }, { type: 'separator' }, { label: 'Not-Aus: alles anhalten', click: () => killSwitch(true) }, { label: 'Soul beenden', click: () => { quitting = true; app.quit(); } }])); tray.setToolTip(n ? `Soul: ${n} Agent${n > 1 ? 'en' : ''} aktiv` : 'Soul'); };
  menu(); createTray.refresh = menu;
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', show);
  app.whenReady().then(() => {
    const root = path.join(__dirname, '..', '..');
    svc = createServices({
      dataDir: app.getPath('userData'), docsDir: app.getPath('documents'), skillsDir: app.isPackaged ? path.join(process.resourcesPath, 'skills') : path.join(root, 'skills'),
      localDir: app.isPackaged && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Soul') : app.getPath('userData'), icon: icon(), downloads: () => app.getPath('downloads'), shell,
      emit: (ch, p) => { send(ch, p); if (ch === 'agents' && createTray.refresh) createTray.refresh(); }, confirm: confirmInWindow, rendererCall, compact: setCompact, through: (on) => { if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(!!on); }, isCompact: () => !!compact, getWindow: () => win, focus: show, notify,
      vault: { available: () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'), seal: (t) => safeStorage.encryptString(t).toString('base64'), open: (s) => safeStorage.decryptString(Buffer.from(s, 'base64')) }, // Windows encrypts for this user only
      fork: (file) => utilityProcess.fork(file, [], { serviceName: 'Soul Stimme', stdio: 'ignore' }),
    });
    registerIpc(svc, { send, win: () => win, setCompact, isCompact: () => !!compact, killSwitch });
    ipcMain.on('confirm:reply', (_e, id, answer) => { const c = confirms.get(id); if (c) { confirms.delete(id); if (answer && typeof answer === 'object' && answer.ok === true) { c.req.edited = answer.edited && typeof answer.edited === 'object' ? answer.edited : null; answer = true; } else if (answer && typeof answer === 'object') { c.req.said = String(answer.said || '').slice(0, 2000); answer = false; } c.resolve(answer === 'remember' ? 'remember' : answer === true); } if (win) win.flashFrame(false); });
    ipcMain.on('renderer:reply', (_e, id, payload) => { const p = calls.get(id); if (!p) return; calls.delete(id); clearTimeout(p.timer); p.resolve(payload); });
    createWindow(); createTray();
    if (!globalShortcut.register('CommandOrControl+Alt+Q', () => killSwitch(true))) console.warn('Tastenkürzel für den Not-Aus ist belegt');
    if (process.env.SOUL_TEST_HOOK && !app.isPackaged) require(process.env.SOUL_TEST_HOOK)({ svc, app, win: () => win, killSwitch });
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); if (svc) { svc.browser.closeAll(); svc.shutdown(); } if (tray) tray.destroy(); });
  // helper windows (browser, workshop) must not keep the app alive once the main window is gone
  app.on('window-all-closed', () => app.quit());
  app.on('browser-window-created', (_e, w) => w.on('closed', () => { if (!quitting && !win) setTimeout(() => { if (!win) app.quit(); }, 50); }));
}
