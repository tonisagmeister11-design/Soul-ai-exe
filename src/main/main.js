'use strict';
// SOUL AI – Electron main process: window, services, IPC bridge.
const { app, BrowserWindow, ipcMain, safeStorage, shell, dialog, globalShortcut, screen, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Test hooks only work in development builds; the installed app always talks to api.anthropic.com.
if (app.isPackaged) { delete process.env.SOUL_API_BASE_URL; delete process.env.SOUL_USER_DATA; }
if (process.env.SOUL_USER_DATA) app.setPath('userData', process.env.SOUL_USER_DATA);
if (process.env.SOUL_SOFTWARE_GL) { app.commandLine.appendSwitch('use-angle', 'swiftshader'); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); }
app.setAppUserModelId('ai.soul.desktop');

const { Store } = require('./store');
const { Memory, Conversations, Projects } = require('./memory');
const { ModelCatalog, prettyName, pricing } = require('./models');
const { Permissions, isInside } = require('./permissions');
const { buildRegistry } = require('./tools');
const { Agent, describeError } = require('./agent');
const { PcHelper } = require('./helpers/pc');
const { ScreenService } = require('./screen');
const { WindowsStt, whisperTranscribe, openaiSpeech } = require('./voice');
const files = require('./tools/files');

let win = null;
let svc = null;
const pendingConfirms = new Map();
const pendingRenderer = new Map();
let compactState = null;

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send('soul:event', { channel, payload });
}

function rendererCall(method, data, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    if (!win || win.isDestroyed()) return reject(new Error('Benutzeroberfläche nicht verfügbar'));
    const reqId = crypto.randomUUID();
    const timer = setTimeout(() => { pendingRenderer.delete(reqId); reject(new Error('Zeitüberschreitung der Oberfläche: ' + method)); }, timeoutMs);
    pendingRenderer.set(reqId, { resolve, reject, timer });
    send('rreq', { reqId, method, data });
  });
}

function confirmViaUi(req) {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve(false);
    pendingConfirms.set(req.id, resolve);
    if (win.isMinimized()) win.restore();
    win.flashFrame(true);
    send('confirm', req);
  });
}

function setCompact(on) {
  if (!win || win.isDestroyed()) return;
  if (on && !compactState) {
    const wa = screen.getDisplayMatching(win.getBounds()).workArea;
    compactState = { bounds: win.getBounds(), maximized: win.isMaximized() };
    if (win.isMaximized()) win.unmaximize();
    win.setBounds({ x: wa.x + wa.width - 420, y: wa.y + wa.height - 600, width: 400, height: 580 });
    win.setAlwaysOnTop(true, 'floating');
    send('compact', true);
  } else if (!on && compactState) {
    win.setAlwaysOnTop(false);
    win.setBounds(compactState.bounds);
    if (compactState.maximized) win.maximize();
    compactState = null;
    send('compact', false);
  }
}

function initServices() {
  const dataDir = app.getPath('userData');
  const store = new Store(dataDir, safeStorage, app.getPath('documents'));
  fs.mkdirSync(store.get().workspaceDir, { recursive: true });
  const memory = new Memory(dataDir);
  const conversations = new Conversations(dataDir);
  const projects = new Projects(dataDir);
  const catalog = new ModelCatalog(store);
  const perms = new Permissions({ store, logDir: dataDir, confirmFn: confirmViaUi, emit: (ch, p) => send(ch, p) });
  const registry = buildRegistry();
  const pc = new PcHelper();
  const screenSvc = new ScreenService(() => win);
  const stt = new WindowsStt((ev) => send('stt', ev));
  const emit = (ch, p) => send(ch, p);

  const s = { dataDir, store, memory, conversations, projects, catalog, perms, registry, pc, screenSvc, stt, emit };
  s.agent = new Agent({
    store, memory, conversations, projects, catalog, perms, registry, emit,
    onTurnFinished: () => { if (compactState) { setCompact(false); if (win) win.focus(); } },
    makeToolCtx: ({ toolId, signal, conv, progress, recordChange }) => ({
      toolId, signal, conv, progress, recordChange, agent: s.agent, store, memory, conversations, projects, catalog, perms, dataDir, pc, emit,
      screen: screenSvc, shell,
      client: () => s.agent.client(),
      projectDir: () => files.projectDir({ store, projects }),
      renderer: (method, data, timeout) => rendererCall(method, data, timeout),
      ui: { compact: (on) => setCompact(on) },
    }),
  });
  // Load last conversation (or new)
  const last = conversations.list()[0];
  s.conv = (last && conversations.load(last.id)) || conversations.create(store.activeModel());
  return s;
}

function createWindow() {
  const s = svc.store.get();
  const iconPath = path.join(__dirname, '..', '..', 'build', 'icon.png');
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 980, minHeight: 640,
    backgroundColor: '#02040a', show: false, title: 'SOUL AI',
    icon: fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined,
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin' ? undefined : { color: '#00000000', symbolColor: '#8fefff', height: 38 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
      backgroundThrottling: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '..', '..', 'dist', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { win.show(); if (!process.env.SOUL_NO_MAXIMIZE) win.maximize(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Microphone only when SOUL's own UI requests it (user pressed the mic button); everything else denied.
  win.webContents.session.setPermissionRequestHandler((wc, permission, cb, details) => {
    const own = wc === win.webContents;
    cb(own && (permission === 'media' ? (details.mediaTypes || []).every((t) => t === 'audio') : permission === 'clipboard-sanitized-write'));
  });
  win.on('closed', () => { win = null; });
  void s;
}

function killSwitch(on) {
  if (on) {
    svc.perms.halt();
    svc.agent.cancel();
    files.stopAllProcesses();
    svc.pc.stop();
    svc.stt.stop();
    for (const [id, resolve] of pendingConfirms) { resolve(false); pendingConfirms.delete(id); }
    setCompact(false);
    if (win) { win.show(); win.focus(); }
  } else svc.perms.resume();
  send('killswitch', { halted: svc.perms.halted });
  return { halted: svc.perms.halted };
}

function publicSettings() { return svc.store.get(); }

function convPayload(c) {
  return { id: c.id, title: c.title, ui: c.ui, usage: c.usage, compactions: c.compactions || 0, contextTokens: c.lastContextTokens || 0 };
}

function registerIpc() {
  const h = (ch, fn) => ipcMain.handle(ch, async (_e, ...args) => {
    try { return await fn(...args); } catch (e) { return { __error: describeError(e) }; }
  });

  h('app:init', () => ({
    version: app.getVersion(), platform: process.platform,
    settings: publicSettings(),
    secrets: { anthropic: svc.store.hasSecret('anthropic'), openai: svc.store.hasSecret('openai') },
    encryption: svc.store.encryptionAvailable(),
    models: svc.catalog.list(), activeModel: svc.store.activeModel(),
    conversation: convPayload(svc.conv),
    conversations: svc.conversations.list(),
    projects: svc.projects.list(), activeProject: svc.projects.active(),
    memoryCount: svc.memory.list().length,
    halted: svc.perms.halted,
    killShortcut: 'Strg+Alt+Q',
  }));

  // Real boot checks for the intro screen (each step timed honestly).
  h('app:boot', async () => {
    const steps = [];
    const step = async (label, fn) => {
      const t0 = Date.now();
      try { const detail = await fn(); steps.push({ label, ok: true, detail, ms: Date.now() - t0 }); }
      catch (e) { steps.push({ label, ok: false, detail: describeError(e), ms: Date.now() - t0 }); }
      send('boot-step', steps[steps.length - 1]);
    };
    await step('Einstellungen & Arbeitsordner', () => { fs.accessSync(svc.store.get().workspaceDir); return svc.store.get().workspaceDir; });
    await step('Sichere Schlüsselablage', () => { if (!svc.store.encryptionAvailable()) throw new Error('Windows-Verschlüsselung nicht verfügbar'); return 'DPAPI aktiv'; });
    await step('Neuronales Gedächtnis', () => `${svc.memory.list().length} Erinnerungen · ${svc.projects.list().length} Projekte · ${svc.conversations.list().length} Gespräche`);
    await step('Claude-Verbindung', async () => {
      if (!svc.store.hasSecret('anthropic')) throw new Error('Kein API-Key – bitte in den Einstellungen eintragen');
      const r = await svc.agent.testConnection();
      return `verbunden · ${r.models} Modelle · ${r.latencyMs} ms`;
    });
    await step('Aktives Modell', () => `${prettyName(svc.store.activeModel())}`);
    await step('Berechtigungsmanager', () => Object.entries(svc.store.get().permissions).filter(([, v]) => v !== 'off').length + ' Fähigkeiten freigegeben');
    return steps;
  });

  h('settings:update', (patch) => {
    if (patch && patch.workspaceDir) fs.mkdirSync(patch.workspaceDir, { recursive: true });
    return svc.store.update(patch);
  });
  h('secret:set', (name, value) => {
    if (!['anthropic', 'openai'].includes(name)) throw new Error('Unbekannter Schlüssel');
    const r = svc.store.setSecret(name, String(value || '').trim());
    svc.perms.log({ type: 'secret', name, action: value ? 'gespeichert' : 'gelöscht', storage: r.stored });
    return r;
  });
  h('secret:status', () => ({ anthropic: svc.store.hasSecret('anthropic'), openai: svc.store.hasSecret('openai'), encryption: svc.store.encryptionAvailable() }));
  h('claude:test', () => svc.agent.testConnection());

  h('models:list', () => ({ models: svc.catalog.list(), active: svc.store.activeModel(), default: svc.store.get().claude.defaultModel }));
  h('models:resolve', (q) => require('./models').resolve(q, svc.catalog.availableIds()));
  h('models:refresh', async () => { await svc.catalog.refresh(svc.agent.client()); return { models: svc.catalog.list(), active: svc.store.activeModel() }; });
  h('models:set', async (id, opts = {}) => {
    const v = await svc.catalog.verify(svc.agent.client(), id);
    if (!v.ok) throw new Error(`${prettyName(id)} ist nicht verfügbar: ${v.message}`);
    const before = svc.store.activeModel();
    svc.store.update({ claude: { activeModel: id, ...(opts.makeDefault ? { defaultModel: id } : {}) } });
    svc.perms.log({ type: 'model-switch', from: before, to: id, via: 'ui' });
    send('model', { id, name: prettyName(id), previous: before });
    if (svc.conv && svc.conv.messages.length) {
      svc.conv.ui.push({ role: 'system', text: `Modell gewechselt: ${prettyName(before)} → ${prettyName(id)}`, ts: Date.now() });
      svc.conversations.save(svc.conv);
    }
    return { id, name: prettyName(id), price: pricing(id) };
  });

  h('chat:send', (text, attachments, opts) => {
    if (svc.agent.busy) throw new Error('SOUL arbeitet bereits – bitte warten oder abbrechen.');
    svc.agent.send(svc.conv, String(text || ''), attachments || [], opts || {}).catch(() => {});
    return { started: true };
  });
  // Undo all file changes SOUL made during one task (restores backups, removes newly created files).
  h('changes:revert', async (turnId) => {
    if (svc.agent.busy) throw new Error('Bitte warten, bis SOUL fertig ist.');
    const set = svc.conv.changeSets && svc.conv.changeSets[turnId];
    if (!set) throw new Error('Keine Änderungen zu diesem Auftrag gefunden.');
    const allowed = [svc.store.get().workspaceDir, ...(svc.store.get().allowedDirs || [])];
    const res = { restored: [], removed: [], skipped: [] };
    for (const c of [...set].reverse()) {
      try {
        if (c.existed === true && c.backup && fs.existsSync(c.backup)) {
          fs.mkdirSync(path.dirname(c.path), { recursive: true }); fs.copyFileSync(c.backup, c.path); res.restored.push(c.path);
        } else if (c.existed === false) {
          if (fs.existsSync(c.path) && allowed.some((d) => isInside(c.path, d))) { fs.rmSync(c.path, { force: true }); res.removed.push(c.path); }
        } else res.skipped.push(c.path);
      } catch (e) { res.skipped.push(c.path + ' (' + e.message + ')'); }
    }
    delete svc.conv.changeSets[turnId];
    const ui = svc.conv.ui.find((u) => u.role === 'changes' && u.turnId === turnId); if (ui) ui.reverted = true;
    svc.conv.ui.push({ role: 'system', text: `Änderungen rückgängig gemacht: ${res.restored.length} wiederhergestellt, ${res.removed.length} neue Dateien entfernt${res.skipped.length ? ', ' + res.skipped.length + ' übersprungen' : ''}.`, ts: Date.now() });
    svc.conversations.save(svc.conv);
    svc.perms.log({ type: 'revert', turnId, ...res });
    return res;
  });
  h('chat:cancel', () => { svc.agent.cancel(); return true; });

  h('conv:list', () => svc.conversations.list());
  h('conv:new', () => {
    if (svc.agent.busy) throw new Error('Bitte zuerst die laufende Aufgabe beenden.');
    svc.conv = svc.conversations.create(svc.store.activeModel());
    return convPayload(svc.conv);
  });
  h('conv:load', (id) => {
    if (svc.agent.busy) throw new Error('Bitte zuerst die laufende Aufgabe beenden.');
    const c = svc.conversations.load(id); if (!c) throw new Error('Gespräch nicht gefunden');
    svc.conv = c; return convPayload(c);
  });
  h('conv:delete', (id) => {
    svc.conversations.remove(id);
    if (svc.conv && svc.conv.id === id) svc.conv = svc.conversations.create(svc.store.activeModel());
    return { list: svc.conversations.list(), current: convPayload(svc.conv) };
  });

  h('memory:list', () => svc.memory.list());
  h('memory:add', (m) => svc.memory.add(m));
  h('memory:update', (id, patch) => svc.memory.update(id, patch));
  h('memory:delete', (id) => svc.memory.remove(id));
  h('memory:clear', () => { svc.memory.clear(); svc.perms.log({ type: 'memory', action: 'cleared' }); return true; });

  h('projects:list', () => ({ items: svc.projects.list(), active: svc.projects.active() }));
  h('projects:activate', (id) => { const p = svc.projects.setActive(id); send('project', p); return p; });
  h('projects:remove', (id) => { svc.projects.remove(id); return svc.projects.list(); });

  h('activity:list', () => svc.perms.readLog(400));
  h('activity:clear', () => { svc.perms.clearLog(); return true; });
  h('perm:kill', (on) => killSwitch(!!on));
  h('perm:grantsReset', () => { svc.perms.sessionGrants.clear(); return true; });

  ipcMain.on('confirm:reply', (_e, id, answer) => {
    const r = pendingConfirms.get(id);
    if (r) { pendingConfirms.delete(id); r(answer === 'remember' ? 'remember' : !!answer); }
    if (win) win.flashFrame(false);
  });
  ipcMain.on('renderer:reply', (_e, reqId, payload) => {
    const p = pendingRenderer.get(reqId); if (!p) return;
    pendingRenderer.delete(reqId); clearTimeout(p.timer);
    p.resolve(payload);
  });

  const readableFile = (p) => {
    const abs = path.resolve(String(p));
    const ok = [svc.store.get().workspaceDir, ...(svc.store.get().allowedDirs || [])].some((d) => isInside(abs, d));
    if (!ok) throw new Error('Datei liegt außerhalb der freigegebenen Ordner');
    return abs;
  };
  h('file:read', (p) => fs.readFileSync(readableFile(p)));
  h('file:saveAs', async (src, defaultName) => {
    const abs = readableFile(src);
    if (!fs.existsSync(abs)) throw new Error('Datei existiert nicht mehr');
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), defaultName || path.basename(abs)) });
    if (r.canceled || !r.filePath) return { canceled: true };
    fs.copyFileSync(abs, r.filePath);
    svc.perms.log({ type: 'download', from: abs, to: r.filePath });
    return { path: r.filePath, size: fs.statSync(r.filePath).size };
  });
  h('file:saveData', async (dataUrlOrText, defaultName) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), defaultName) });
    if (r.canceled || !r.filePath) return { canceled: true };
    const m = /^data:[^;]+;base64,(.*)$/.exec(dataUrlOrText);
    fs.writeFileSync(r.filePath, m ? Buffer.from(m[1], 'base64') : String(dataUrlOrText));
    svc.perms.log({ type: 'download', to: r.filePath });
    return { path: r.filePath };
  });
  h('file:reveal', (p) => { shell.showItemInFolder(readableFile(p)); return true; });
  h('file:open', (p) => shell.openPath(readableFile(p)));
  h('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  h('preview:serve', async (root, rel) => {
    const base = readableFile(root);
    const port = await files.serveStatic(base);
    return `http://127.0.0.1:${port}/${String(rel || 'index.html').split(/[\\/]/).map(encodeURIComponent).join('/')}`;
  });
  h('link:open', (url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return true; });

  h('voice:sttStart', (culture) => { svc.stt.start(culture || svc.store.get().voice.sttLanguage); return true; });
  h('voice:sttStop', () => { svc.stt.stop(); return true; });
  h('voice:whisper', async (buf, mime) => {
    const key = svc.store.getSecret('openai'); if (!key) throw new Error('Für Whisper wird ein OpenAI-API-Key benötigt (Einstellungen → Dienste).');
    const v = svc.store.get().voice;
    return whisperTranscribe(key, v.openaiSttModel, Buffer.from(buf), mime, v.sttLanguage);
  });
  h('voice:tts', async (text) => {
    const key = svc.store.getSecret('openai'); if (!key) throw new Error('Für OpenAI-Stimmen wird ein OpenAI-API-Key benötigt.');
    const v = svc.store.get().voice;
    return openaiSpeech(key, { model: v.openaiTtsModel, voice: v.openaiTtsVoice, text, speed: v.rate });
  });

  h('window:compact', (on) => { setCompact(!!on); return !!compactState; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    svc = initServices();
    registerIpc();
    createWindow();
    const ok = globalShortcut.register('CommandOrControl+Alt+Q', () => killSwitch(true));
    if (!ok) console.warn('Not-Aus-Tastenkürzel konnte nicht registriert werden');
  });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    files.stopAllProcesses();
    if (svc) { svc.pc.stop(); svc.stt.stop(); if (svc.conv) svc.conversations.save(svc.conv); }
  });
  app.on('window-all-closed', () => app.quit());
}
