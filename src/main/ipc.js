'use strict';
// All requests the window may send. Each handler returns data or { __error }.
const { ipcMain, dialog, app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const catalog = require('./brain/catalog');
const { ACCESS, CATEGORIES, isInside, SECRET_FILE } = require('./permissions');
const { describeError } = require('./agent/agent');
const { PACKS } = require('./agent/toolpacks');
const { extractText } = require('./documents');
const files = require('./tools/files');

function registerIpc(svc, ui) {
  const { send, win, setCompact, isCompact, killSwitch } = ui;
  const h = (ch, fn) => ipcMain.handle(ch, async (e0, ...args) => { if (e0.senderFrame && e0.senderFrame.parent) return { __error: 'Nicht erlaubt' }; try { return await fn(...args); } catch (e) { return { __error: describeError(e), code: e && e.code }; } });
  const convPayload = (c) => ({ id: c.id, title: c.title, ui: c.ui, usage: c.usage, compactions: c.compactions || 0, contextTokens: c.lastContextTokens || 0, kind: c.kind || 'chat', folder: c.folder || null, mode: c.mode || null });
  const chats = () => svc.conversations.list().filter((c) => c.kind !== 'code');
  const brainInfo = async (force) => {
    const hw = await svc.engine.hardware(force), rec = catalog.recommend(hw), cfg = svc.store.get().brain;
    return { hw, recommended: rec, selected: cfg.base, heretic: !!cfg.heretic, dir: svc.engine.modelsDir, status: svc.brains.status(), download: svc.engine.download ? { id: svc.engine.download.id, ...svc.engine.download.progress } : null,
      bases: catalog.offered((id) => svc.engine.installed(id)).map((b) => ({ id: b.id, name: b.name, engine: b.engine, license: b.license, note: b.note, stars: b.stars, needRam: b.needRam, needVram: b.needVram || 0, score: b.score || 0, warn: b.warn || '', of: b.of || '', nativeCtx: b.nativeCtx, bytes: catalog.totalBytes(b), need: svc.engine.need(b), installed: svc.engine.installed(b.id), slow: catalog.slow(b, hw), fits: catalog.fits(b, hw), partial: partial(b) })), voice: svc.voice.status() };
  };
  const partial = (b) => { let n = 0; for (const f of b.files) { const p = svc.engine.fileFor(b, f); for (const x of [p, p + '.part']) try { n += fs.statSync(x).size; } catch {} } return n; };
  const notBusy = () => { if (svc.agent.busy) throw new Error('Bitte zuerst die laufende Aufgabe beenden.'); };

  h('app:init', () => ({
    version: app.getVersion(), platform: process.platform, settings: svc.store.get(), access: svc.perms.access(), categories: CATEGORIES,
    conversation: convPayload(svc.conv), conversations: chats(), projects: svc.projects.list(), activeProject: svc.projects.active(),
    models: svc.profiles.list(), agents: svc.manager.list(), brain: svc.brains.status(), installed: svc.engine.installedIds(), external: !!process.env.SOUL_ENGINE_URL,
    memoryCount: svc.memory.list().length, skillCount: svc.skills.list().length, toolCount: svc.registry.count(), oldKeys: svc.store.hasOldKeys(), halted: svc.perms.halted, killShortcut: 'Strg+Alt+Q', voice: svc.voice.status(),
    user: os.userInfo().username, packs: Object.fromEntries(Object.entries(PACKS).filter(([k, v]) => k !== 'core' && !v.hidden).map(([k, v]) => [k, v.label])),
  }));
  // Real start-up checks; every line in the intro is one of these results.
  h('app:boot', async () => {
    const steps = []; const step = async (label, fn) => { const t0 = Date.now(); let r; try { r = { label, ok: true, detail: await fn(), ms: Date.now() - t0 }; } catch (e) { r = { label, ok: false, detail: describeError(e), ms: Date.now() - t0 }; } steps.push(r); send('boot-step', r); };
    await step('Arbeitsordner', () => { fs.accessSync(svc.store.get().workspaceDir, fs.constants.W_OK); return svc.store.get().workspaceDir; });
    await step('Gedächtnis', () => { const k = svc.knowledge.exists() ? svc.knowledge.stats() : null; return `${svc.memory.list().length} ${svc.memory.list().length === 1 ? 'Erinnerung' : 'Erinnerungen'}, ${svc.projects.list().length} ${svc.projects.list().length === 1 ? 'Projekt' : 'Projekte'}${k && k.tokens ? ', Wissen mit ' + (k.tokens / 1e6).toFixed(1) + ' Mio. Tokens' : ''}`; });
    await step('Fähigkeiten', () => `${svc.registry.count()} Werkzeuge, ${svc.skills.list().length} Skills`);
    await step('Hardware', async () => { const w = await svc.engine.hardware(); if (!w.engine) throw new Error('KI-Engine fehlt'); const g = w.gpus.find((x) => !x.integrated) || w.gpus[0]; return `${Math.round(w.ramGB)} GB RAM${g ? ', ' + g.name : ''}, ${w.threads} Threads`; });
    await step('Gehirn', () => { const b = svc.brains.status(); if (!b.base) throw Object.assign(new Error('Noch nicht geladen'), { code: 'SETUP' }); return `${b.name} (${b.engine || 'lokal'}), läuft auf diesem PC`; });
    await step('Agenten', () => { const l = svc.manager.list(), n = l.filter((a) => a.status === 'scheduled').length; const m = svc.profiles.list().length; return `${m === 1 ? 'Ein eigenes Modell' : m + ' eigene Modelle'}, ${n === 1 ? 'ein geplanter Agent' : n ? n + ' geplante Agenten' : 'bereit'}`; });
    svc.preload().catch((e) => send('brain-state', { state: 'error', error: describeError(e) }));
    return steps;
  });

  h('settings:update', async (patch) => {
    const before = JSON.stringify([svc.store.get().brain.contextTokens, svc.store.get().brain.useGpu, svc.store.get().brain.parallelAgents, svc.store.get().brain.threads, svc.store.get().brain.base]);
    if (patch && patch.workspaceDir) fs.mkdirSync(patch.workspaceDir, { recursive: true });
    if (patch && patch.permissions) patch = { ...patch, access: 'custom' };
    const s = svc.store.update(patch);
    if (patch && (patch.persona || patch.workspaceDir)) for (const c of [svc.conv]) c.system = null; // rebuilt with the next message
    if (before !== JSON.stringify([s.brain.contextTokens, s.brain.useGpu, s.brain.parallelAgents, s.brain.threads, s.brain.base]) && !svc.agent.busy && !svc.manager.activeCount()) { await svc.engine.stopAll(); svc.preload().catch(() => {}); }
    return s;
  });
  h('access:set', (level) => { if (!ACCESS[level]) throw new Error('Unbekannte Stufe'); svc.store.update({ access: level, permissions: { ...ACCESS[level] } }); svc.perms.sessionGrants.clear(); svc.perms.log({ type: 'access', level }); return svc.store.get(); });
  h('keys:deleteOld', () => { svc.store.deleteOldKeys(); svc.perms.log({ type: 'secret', action: 'alte API-Keys gelöscht' }); return true; });

  h('brain:info', (force) => brainInfo(force));
  h('brain:install', async (id) => { await svc.engine.install(id); const t = catalog.twin(id), c = svc.store.get().brain; if (t && !!catalog.get(id).special === !!c.heretic && (catalog.get(id).special || svc.brains.mainBase() === t.id)) svc.store.update({ brain: { base: id } }); else if (c.base !== 'auto' && !svc.engine.installed(c.base)) svc.store.update({ brain: { base: 'auto' } }); if (!svc.agent.busy) svc.preload().catch((e) => send('brain-state', { state: 'error', error: describeError(e) })); return brainInfo(); });
  h('brain:cancel', () => { svc.engine.cancelDownload(); return true; });
  h('brain:remove', async (id) => { notBusy(); await svc.engine.remove(id); if (svc.store.get().brain.base === id) svc.store.update({ brain: { base: 'auto' } }); return brainInfo(); });
  h('brain:select', async (id) => { notBusy(); if (id !== 'auto' && !svc.engine.installed(id)) throw new Error('Dieses Gehirn ist noch nicht geladen.'); svc.store.update({ brain: { base: id } }); svc.perms.log({ type: 'brain', to: id }); if (!svc.manager.activeCount()) await svc.engine.stopAll(); svc.preload().catch((e) => send('brain-state', { state: 'error', error: describeError(e) })); return brainInfo(); });
  h('brain:heretic', async (on) => { notBusy(); const r = svc.brains.heretic(on); svc.perms.log({ type: 'brain', to: on ? 'Soul Ultra mit Heretic' : 'Soul Ultra ohne Heretic' }); if (r.changed) { if (!svc.manager.activeCount()) await svc.engine.stopAll(); svc.preload().catch((e) => send('brain-state', { state: 'error', error: describeError(e) })); } return brainInfo(); });
  h('brain:folder', async () => {
    notBusy(); if (svc.engine.download) throw new Error('Bitte erst den Download beenden.'); const r = await dialog.showOpenDialog(win(), { title: 'Ordner für die Gehirne', properties: ['openDirectory', 'createDirectory'] }); if (r.canceled) return brainInfo();
    await svc.engine.stopAll(); svc.voice.stop(); svc.store.update({ brain: { modelsDir: path.join(r.filePaths[0], 'Soul Gehirne') } }); svc.engine.modelsDir = svc.modelsDir(); return brainInfo();
  });

  h('models:list', () => svc.profiles.list());
  h('models:save', (p) => { const m = svc.profiles.upsert(p); send('models', svc.profiles.list()); return m; });
  h('models:remove', (id) => { svc.profiles.remove(id); if (svc.store.get().brain.activeModel === id) svc.store.update({ brain: { activeModel: null } }); send('models', svc.profiles.list()); return true; });
  h('models:activate', (id) => { notBusy(); const m = id ? svc.profiles.get(id) : null; svc.store.update({ brain: { activeModel: m ? m.id : null } }); if (svc.conv.messages.length) { svc.conv.ui.push({ role: 'system', text: `Jetzt antwortet ${m ? m.name : 'Soul'}`, ts: Date.now() }); svc.conversations.save(svc.conv); } svc.preload().catch(() => {}); send('brain-state', { state: 'selected', ...svc.brains.status() }); return svc.brains.status(); });

  h('agents:list', () => svc.manager.list());
  h('agents:start', (a) => svc.manager.view(svc.manager.start({ ...a, convId: svc.conv.id, projectId: (svc.projects.active() || {}).id })));
  h('agents:stop', (id) => svc.manager.view(svc.manager.stop(id)));
  h('agents:stopAll', () => { svc.manager.stopAll(); return true; });
  h('agents:remove', (id) => { svc.manager.remove(id); return true; });
  h('agents:message', (id, text) => svc.manager.view(svc.manager.message(id, text)));

  let learning = null;
  h('knowledge:stats', () => (svc.knowledge.exists() ? svc.knowledge.stats() : { docs: 0, chunks: 0, tokens: 0, sources: [] }));
  h('knowledge:add', async (kind) => {
    if (learning) throw new Error('Es wird gerade schon etwas eingelesen.');
    const r = await dialog.showOpenDialog(win(), { title: 'Was soll Soul lernen?', properties: kind === 'files' ? ['openFile', 'multiSelections'] : ['openDirectory'] }); if (r.canceled) return null;
    learning = new AbortController(); try { for (const p of r.filePaths) await svc.knowledge.addPath(p, { signal: learning.signal, progress: (x) => send('knowledge-progress', { root: p, ...(typeof x === 'object' ? x : { text: x }) }) }); return svc.knowledge.stats(); } finally { learning = null; send('knowledge-progress', { done: true }); }
  });
  h('knowledge:cancel', () => { if (learning) learning.abort(); return true; });
  h('knowledge:remove', (root) => { svc.knowledge.removeSource(root); return svc.knowledge.stats(); });
  h('skills:list', () => svc.skills.list());
  h('skills:read', (id) => svc.skills.read(id));
  h('skills:remove', (id) => { svc.skills.remove(id); return svc.skills.list(); });

  h('chat:send', (text, attachments, opts) => { if (svc.agent.busy) throw new Error('Soul arbeitet noch. Warte kurz oder brich ab.'); svc.touch = Date.now(); svc.agent.send(svc.conv, String(text || ''), attachments || [], opts || {}).catch(() => {}); return { started: true }; });
  h('chat:cancel', () => { svc.agent.cancel(); return true; });
  // Undo all file changes of one task: restore backups, remove files that were new.
  h('changes:revert', async (turnId) => {
    if (svc.agent.busy) throw new Error('Bitte warten, bis Soul fertig ist.');
    const set = svc.conv.changeSets && svc.conv.changeSets[turnId]; if (!set) throw new Error('Keine Änderungen zu diesem Auftrag gefunden.');
    const res = { restored: [], removed: [], skipped: [] };
    for (const c of [...set].reverse()) try {
      if (c.existed === true && c.backup && fs.existsSync(c.backup)) { fs.mkdirSync(path.dirname(c.path), { recursive: true }); fs.copyFileSync(c.backup, c.path); res.restored.push(c.path); }
      else if (c.existed === false) { if (fs.existsSync(c.path) && fs.statSync(c.path).isFile()) { fs.rmSync(c.path, { force: true }); res.removed.push(c.path); } } else res.skipped.push(c.path);
    } catch (e) { res.skipped.push(c.path + ' (' + e.message + ')'); }
    delete svc.conv.changeSets[turnId]; const u = svc.conv.ui.find((x) => x.role === 'changes' && x.turnId === turnId); if (u) u.reverted = true;
    svc.conv.ui.push({ role: 'system', text: `Rückgängig gemacht: ${res.restored.length} wiederhergestellt, ${res.removed.length} neue Dateien entfernt${res.skipped.length ? ', ' + res.skipped.length + ' übersprungen' : ''}.`, ts: Date.now() });
    svc.conversations.save(svc.conv); svc.perms.log({ type: 'revert', turnId, ...res }); return res;
  });
  h('conv:list', () => chats());
  h('conv:new', () => { notBusy(); svc.conv = svc.conversations.create(svc.brains.status().name); svc.readAhead(); return convPayload(svc.conv); });
  h('conv:load', (id) => { notBusy(); const c = svc.conversations.load(id); if (!c) throw new Error('Gespräch nicht gefunden'); svc.conv = c; setTimeout(() => svc.deliverReports(), 500); svc.readAhead(); return convPayload(c); });
  h('conv:delete', (id) => { if (svc.conv.id === id) notBusy(); svc.conversations.remove(id); if (svc.conv.id === id) svc.conv = svc.conversations.create('Soul'); return { list: chats(), current: convPayload(svc.conv) }; });

  // ---- code workspace
  const code = svc.code, view = async () => ({ state: await code.state(), conversation: convPayload(svc.conv) });
  h('code:enter', async () => { notBusy(); await code.enter(); return view(); });
  h('code:leave', () => { notBusy(); return convPayload(code.leave()); });
  h('code:open', async (dir) => { notBusy(); await code.open(dir); return view(); });
  h('code:pick', async () => { notBusy(); const r = await dialog.showOpenDialog(win(), { title: 'Projektordner öffnen', properties: ['openDirectory', 'createDirectory'], defaultPath: code.folder || svc.store.get().workspaceDir }); if (r.canceled) return null; await code.open(r.filePaths[0]); return view(); });
  h('code:create', async (name) => { notBusy(); await code.create(name); return view(); });
  h('code:forget', (dir) => code.forget(dir));
  h('code:state', () => code.state());
  h('code:send', async (text, attachments, open) => {
    text = String(text || ''); if (svc.conv.kind !== 'code') throw new Error('Es ist kein Ordner offen.'); if (svc.agent.busy) { if ((attachments || []).length || /^\//.test(text)) throw new Error('Soul arbeitet noch. Befehle und Anhänge gehen erst danach.'); svc.agent.enqueue(text); return { queued: true }; }
    const p = await code.prepare(text, attachments || []); svc.touch = Date.now(); svc.agent.send(svc.conv, p.task || 'Sieh dir die angehängten Dateien an.', p.atts, { shown: text, open, planMode: p.plan || svc.conv.mode === 'plan' }).catch(() => {}); return { started: true };
  });
  h('code:mode', (m) => code.setMode(m)); h('code:clear', () => { notBusy(); return convPayload(code.clear()); }); h('code:compact', () => svc.agent.compact(svc.conv));
  h('code:sessions', () => code.sessions()); h('code:resume', (id) => { notBusy(); return convPayload(code.resume(id)); });
  h('code:points', () => code.points()); h('code:rewind', async (id, o) => { notBusy(); return { ...(await code.rewind(id, o)), conversation: convPayload(svc.conv) }; });
  h('code:tree', (rel) => code.tree(rel)); h('code:read', (rel) => code.read(rel)); h('code:save', (rel, text, mtime) => code.save(rel, text, mtime)); h('code:make', (rel, dir) => code.make(rel, dir)); h('code:rename', (a, b) => code.rename(a, b)); h('code:trash', (rel) => code.trash(rel));
  h('code:find', (q) => code.find(q)); h('code:search', (q) => code.search(q)); h('code:changes', (src) => code.changes(src)); h('code:revert', (rel) => { notBusy(); return code.revert(rel); }); h('code:reveal', (rel) => { svc.shell.showItemInFolder(code.at(rel)); return true; });
  h('code:shell', (cmd, share) => code.shell(cmd, share)); h('code:shellInput', (t) => { code.term.input(String(t)); return true; }); h('code:shellStop', () => { code.term.stop(); return true; }); h('code:remember', (line) => code.remember(line));
  h('code:processes', () => files.listProcesses()); h('code:processStop', (name) => files.stopProcess(name));

  h('memory:list', () => svc.memory.list()); h('memory:add', (m) => svc.memory.add(m)); h('memory:update', (id, p) => svc.memory.update(id, p)); h('memory:delete', (id) => svc.memory.remove(id));
  h('memory:clear', () => { svc.memory.clear(); svc.perms.log({ type: 'memory', action: 'geleert' }); return true; });
  h('mail:list', () => svc.mail.list()); h('mail:find', (address) => svc.mail.find(address));
  h('mail:add', async (a) => { const r = await svc.mail.add(a || {}); svc.perms.log({ type: 'mail-account', action: 'verbunden', name: r.address }); return svc.mail.list(); });
  h('mail:remove', (id) => { const was = svc.mail.list().find((x) => x.id === String(id)); const l = svc.mail.remove(id); if (was) svc.perms.log({ type: 'mail-account', action: 'entfernt', name: was.address }); return l; });
  h('mail:web', async () => { const e = svc.browser.ensure('main'); await svc.browser.goto(e, 'https://outlook.live.com/mail/'); return true; });
  h('projects:list', () => ({ items: svc.projects.list(), active: svc.projects.active() }));
  h('projects:activate', (id) => { const p = svc.projects.setActive(id); send('project', p); return p; });
  h('projects:remove', (id) => { svc.projects.remove(id); return svc.projects.list(); });
  h('activity:list', () => svc.perms.readLog(400)); h('activity:clear', () => { svc.perms.clearLog(); return true; });
  h('perm:kill', (on) => killSwitch(!!on)); h('perm:grantsReset', () => { svc.perms.sessionGrants.clear(); return true; });

  // The window may open files from Soul's own folders and files Soul changed; never credential stores.
  const readable = (p) => {
    const abs = path.resolve(String(p)), s = svc.store.get(); if (SECRET_FILE.test(abs)) throw new Error('Geschützte Datei');
    if (svc.known.has(abs.toLowerCase()) || svc.perms.access() === 'full' || [s.workspaceDir, ...(s.allowedDirs || []), ...svc.projects.list().map((x) => x.path)].some((d) => isInside(abs, d))) return abs;
    throw new Error('Diese Datei liegt außerhalb der freigegebenen Ordner.');
  };
  h('file:read', (p) => fs.readFileSync(readable(p)));
  h('file:saveAs', async (src, name) => { const abs = readable(src); if (!fs.existsSync(abs)) throw new Error('Die Datei gibt es nicht mehr.'); const r = await dialog.showSaveDialog(win(), { defaultPath: path.join(app.getPath('downloads'), name || path.basename(abs)) }); if (r.canceled || !r.filePath) return { canceled: true }; fs.copyFileSync(abs, r.filePath); svc.perms.log({ type: 'download', from: abs, to: r.filePath }); return { path: r.filePath, size: fs.statSync(r.filePath).size }; });
  h('file:saveData', async (data, name) => { const r = await dialog.showSaveDialog(win(), { defaultPath: path.join(app.getPath('downloads'), name) }); if (r.canceled || !r.filePath) return { canceled: true }; const m = /^data:[^;]+;base64,(.*)$/.exec(data); fs.writeFileSync(r.filePath, m ? Buffer.from(m[1], 'base64') : String(data)); svc.perms.log({ type: 'download', to: r.filePath }); return { path: r.filePath }; });
  h('file:reveal', (p) => { svc.shell.showItemInFolder(readable(p)); return true; });
  h('file:open', (p) => svc.shell.openPath(readable(p)));
  h('file:extract', async (p) => { const st = fs.statSync(p); if (!st.isFile() || st.size > 200e6) throw new Error('Die Datei ist zu groß.'); if (SECRET_FILE.test(p)) throw new Error('Geschützte Datei'); const t = await extractText(p); return { name: path.basename(p), text: typeof t === 'string' ? t : (t && t.text) || '' }; }); // only for files the user drops or picks
  h('dialog:folder', async () => { const r = await dialog.showOpenDialog(win(), { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
  h('preview:serve', async (root, rel) => { const port = await files.serveStatic(readable(root)); return `http://127.0.0.1:${port}/${String(rel || 'index.html').split(/[\\/]/).map(encodeURIComponent).join('/')}`; });
  h('link:open', (url) => { if (/^https?:\/\//.test(url)) svc.shell.openExternal(url); return true; });

  h('voice:status', () => svc.voice.status());
  h('voice:install', async () => { await svc.voice.install(); return svc.voice.status(); });
  h('voice:cancel', () => { svc.voice.cancel(); return true; });
  h('voice:remove', () => { svc.voice.remove(); return svc.voice.status(); });
  h('voice:speak', (text) => { const v = svc.store.get().voice; return svc.voice.speak(text, { voice: v.voiceId, speed: v.rate, lang: v.sttLanguage }); });
  h('voice:listen', (samples, rate) => svc.voice.listen(samples, rate, svc.store.get().voice.sttLanguage));
  h('voice:sttStart', (c) => { svc.stt.start(c || svc.store.get().voice.sttLanguage); return true; }); h('voice:sttStop', () => { svc.stt.stop(); return true; });
  h('window:compact', (on) => { setCompact(!!on); return isCompact(); });
}
module.exports = { registerIpc };
