'use strict';
// Builds and wires all services of Soul. No window code here, so it can also run headless in tests.
const fs = require('fs');
const path = require('path');
const { Store } = require('./store');
const { Memory, Conversations, Projects } = require('./memory');
const { Permissions } = require('./permissions');
const { buildRegistry } = require('./tools');
const { Engine } = require('./brain/engine');
const { Brains } = require('./agent/brains');
const { Profiles } = require('./agent/profiles');
const { Agent } = require('./agent/agent');
const { AgentManager, PcLock } = require('./agent/manager');
const { Knowledge } = require('./knowledge');
const { Skills } = require('./skills');
const { SoulBrowser } = require('./browser');
const { Workshop } = require('./workshop');
const { PcHelper } = require('./helpers/pc');
const { ScreenService } = require('./screen');
const { VoiceService, WindowsStt } = require('./voice');
const { CodeSpace } = require('./code/space');
const { Mail } = require('./mail');
const files = require('./tools/files');

/** host: { dataDir, docsDir, skillsDir, localDir, icon, emit, confirm, rendererCall, compact, isCompact, getWindow, focus, notify, shell, fork } */
function createServices(host) {
  const { dataDir, emit } = host;
  const store = new Store(dataDir, host.docsDir);
  fs.mkdirSync(store.get().workspaceDir, { recursive: true });
  const localDir = host.localDir || dataDir; // models are huge, so they never go into the roaming profile
  const modelsDir = () => store.get().brain.modelsDir || path.join(localDir, 'models');
  const s = {
    dataDir, store, emit, shell: host.shell, memory: new Memory(dataDir), conversations: new Conversations(dataDir), projects: new Projects(dataDir),
    profiles: new Profiles(dataDir), skills: new Skills({ bundledDir: host.skillsDir, userDir: path.join(dataDir, 'skills') }), knowledge: new Knowledge(localDir),
    registry: buildRegistry(), pc: new PcHelper(), pcLock: new PcLock(), workshop: new Workshop(), known: new Set(), mail: new Mail({ dir: dataDir, vault: host.vault }),
  };
  s.perms = new Permissions({ store, logDir: dataDir, confirmFn: host.confirm, emit });
  s.engine = new Engine({ modelsDir: modelsDir(), settings: () => store.get().brain, emit, logDir: path.join(localDir, 'logs') });
  s.modelsDir = modelsDir; s.toolsDir = path.join(localDir, 'tools'); // programs Soul sets up itself, for example Java
  try { require('./java/setup').adopt(s.toolsDir); } catch { /* without it Java is looked up again when it is needed */ }
  s.brains = new Brains({ engine: s.engine, store, profiles: s.profiles });
  s.browser = new SoulBrowser({ icon: host.icon, log: (e) => s.perms.log({ type: 'browser', ...e }), ask: (q) => s.perms.require('web', q), ...(host.downloads ? { downloads: host.downloads } : {}) });
  s.screen = new ScreenService(host.getWindow || (() => null));
  s.voice = new VoiceService({ dir: () => path.join(modelsDir(), 'voice'), emit, fork: host.fork });
  s.stt = new WindowsStt((ev) => emit('stt', ev));

  s.makeToolCtx = ({ toolId, signal, conv, progress, recordChange, actor = 'main', actorName = null, projects = s.projects, perms = s.perms }) => ({
    toolId, signal, conv, progress, actor, actorName, projects, emit, dataDir, store, shell: host.shell,
    known: (p) => s.known.add(path.resolve(p).toLowerCase()), recordChange: (c) => { s.known.add(path.resolve(c.path).toLowerCase()); if (recordChange) recordChange(c); },
    perms: actorName ? s.perms.forActor(actorName) : perms, tools: s.toolsDir,
    memory: s.memory, conversations: s.conversations, profiles: s.profiles, engine: s.engine, brains: s.brains, manager: s.manager, skills: s.skills, knowledge: s.knowledge,
    pc: s.pc, pcLock: s.pcLock, screen: s.screen, browser: s.browser, workshop: s.workshop, mail: s.mail,
    previewTest: (url, o) => s.workshop.preview(url, o),
    projectDir: () => files.projectDir({ store, projects }),
    renderer: host.rendererCall,
    ui: { compact: (on, avoid) => { if (actor === 'main') host.compact(on, avoid); }, through: (on) => { if (host.through) host.through(on); } },
  });
  s.onAgentFinished = (view, pending) => {
    if (host.notify && !view.every) host.notify(`${view.name} ist ${view.status === 'failed' ? 'gescheitert' : view.status === 'stopped' ? 'angehalten' : 'fertig'}`, String(view.result || '').slice(0, 180));
    if (!pending) s.deliverReports();
  };
  s.onTurnFinished = (conv) => { if (host.isCompact && host.isCompact()) { host.compact(false); if (host.focus) host.focus(); } s.pcLock.release('main'); if (s.manager.hasReports(conv.id)) setTimeout(() => s.deliverReports(), 400); else s.readAhead(1500); };
  /** Reads the open conversation while nothing else is going on, so the next answer starts at once. */
  s.readAhead = (ms = 600) => { clearTimeout(s.aheadTimer); s.aheadTimer = setTimeout(() => { if (!s.agent.busy && !s.perms.halted && !s.manager.activeCount() && (process.env.SOUL_ENGINE_URL || s.brains.status().loaded)) s.preload().catch(() => {}); }, ms); };
  s.manager = new AgentManager(s);
  s.agent = new Agent(s);
  s.code = new CodeSpace(s);

  /** When background agents are done, Soul reads their reports and sums them up in the chat they came from. */
  s.deliverReports = () => {
    const c = s.conv; if (!c || s.agent.busy || s.perms.halted || !s.manager.hasReports(c.id) || s.manager.pendingFor(c.id)) return;
    const reports = s.manager.takeReports(c.id); const names = reports.map((r) => (/Agent „([^“]+)“/.exec(r) || [])[1]).filter(Boolean);
    s.agent.send(c, reports.join('\n\n') + '\n\nFasse dem Nutzer kurz zusammen, was die Agenten geschafft haben, wo die Ergebnisse liegen und was noch offen ist.', [], { auto: true, label: `Fertig: ${names.join(', ')}` }).catch(() => {});
  };
  s.touch = Date.now();
  s.skills.missing = () => (require('./tools/creative').hasBlender() ? [] : ['blender']);
  /** Loads the brain and lets it read its instructions, so the first answer starts quickly. */
  s.preload = async () => {
    const p = s.brains.activeProfile(); if (!process.env.SOUL_ENGINE_URL && !s.brains.baseFor(p)) return null;
    const ep = await s.brains.endpoint(p); s.touch = Date.now(); if (!s.agent.busy) s.agent.warm(ep, p).catch(() => {}); return ep;
  };
  /** Frees the memory when nobody has used the brain for a while. */
  s.idleTimer = setInterval(() => { if (s.agent.busy || s.manager.activeCount()) { s.touch = Date.now(); return; } if (s.engine.running.size && Date.now() - s.touch > 40 * 60000) { s.engine.stopAll(); emit('brain-state', { state: 'sleeping', name: s.brains.label(s.brains.activeProfile()) }); } }, 60000);
  if (s.idleTimer.unref) s.idleTimer.unref();

  const last = s.conversations.list().find((c) => c.kind !== 'code'); // sessions of the code workspace are opened there
  s.conv = (last && s.conversations.load(last.id)) || s.conversations.create('Soul');
  s.halt = () => { s.perms.halt(); s.agent.cancel(); s.manager.stopAll(); files.stopAllProcesses(); s.pc.stop(); s.pcLock.release(); s.stt.stop(); s.workshop.close(); s.browser.closeAll(); s.code.halt(); };
  s.shutdown = () => { clearTimeout(s.aheadTimer); clearInterval(s.idleTimer); try { if (s.conv) s.conversations.save(s.conv); } catch {} s.agent.cancel(); s.manager.shutdown(); s.code.halt(); files.stopAllProcesses(); s.pc.stop(); s.stt.stop(); s.voice.stop(); s.workshop.close(); s.knowledge.close(); s.engine.cancelDownload(); s.voice.cancel(); s.engine.killNow(); };
  return s;
}
module.exports = { createServices };
