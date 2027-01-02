'use strict';
// Narrow bridge between the window and the main process: only the listed calls exist.
const { contextBridge, ipcRenderer, webUtils } = require('electron');
async function call(ch, ...args) { const r = await ipcRenderer.invoke(ch, ...args); if (r && typeof r === 'object' && r.__error) throw Object.assign(new Error(r.__error), { code: r.code }); return r; }
const api = {}; const map = {
  init: 'app:init', boot: 'app:boot', updateSettings: 'settings:update', setAccess: 'access:set', deleteOldKeys: 'keys:deleteOld',
  brain: 'brain:info', installBrain: 'brain:install', cancelBrain: 'brain:cancel', removeBrain: 'brain:remove', selectBrain: 'brain:select', hereticBrain: 'brain:heretic', brainFolder: 'brain:folder',
  models: 'models:list', saveModel: 'models:save', removeModel: 'models:remove', activateModel: 'models:activate',
  agents: 'agents:list', startAgent: 'agents:start', stopAgent: 'agents:stop', stopAgents: 'agents:stopAll', removeAgent: 'agents:remove', messageAgent: 'agents:message',
  knowledge: 'knowledge:stats', addKnowledge: 'knowledge:add', cancelKnowledge: 'knowledge:cancel', removeKnowledge: 'knowledge:remove', skills: 'skills:list', readSkill: 'skills:read', removeSkill: 'skills:remove',
  send: 'chat:send', cancel: 'chat:cancel', revertChanges: 'changes:revert', conversations: 'conv:list', newConversation: 'conv:new', loadConversation: 'conv:load', deleteConversation: 'conv:delete',
  memoryList: 'memory:list', memoryAdd: 'memory:add', memoryUpdate: 'memory:update', memoryDelete: 'memory:delete', memoryClear: 'memory:clear', projects: 'projects:list', activateProject: 'projects:activate', removeProject: 'projects:remove',
  mails: 'mail:list', mailFind: 'mail:find', addMail: 'mail:add', removeMail: 'mail:remove', mailWeb: 'mail:web',
  activity: 'activity:list', clearActivity: 'activity:clear', killSwitch: 'perm:kill', resetGrants: 'perm:grantsReset',
  readFile: 'file:read', saveAs: 'file:saveAs', saveData: 'file:saveData', reveal: 'file:reveal', openFile: 'file:open', pickFolder: 'dialog:folder', openLink: 'link:open', servePreview: 'preview:serve',
  voiceStatus: 'voice:status', installVoice: 'voice:install', cancelVoice: 'voice:cancel', removeVoice: 'voice:remove', speak: 'voice:speak', listen: 'voice:listen', sttStart: 'voice:sttStart', sttStop: 'voice:sttStop', compact: 'window:compact',
};
api.code = Object.fromEntries(['enter', 'leave', 'open', 'pick', 'create', 'forget', 'state', 'send', 'mode', 'clear', 'compact', 'sessions', 'resume', 'points', 'rewind', 'tree', 'read', 'save', 'make', 'rename', 'trash', 'find', 'search', 'changes', 'revert', 'reveal', 'shell', 'shellInput', 'shellStop', 'remember', 'processes', 'processStop'].map((k) => [k, (...a) => call('code:' + k, ...a)]));
for (const [k, ch] of Object.entries(map)) api[k] = (...a) => call(ch, ...a);
api.extractFile = (file) => call('file:extract', webUtils.getPathForFile(file)); // only works with a real file object the user picked or dropped
api.confirmReply = (id, answer) => ipcRenderer.send('confirm:reply', id, answer);
api.rendererReply = (id, payload) => ipcRenderer.send('renderer:reply', id, payload);
api.on = (fn) => { const l = (_e, m) => fn(m.channel, m.payload); ipcRenderer.on('soul:event', l); return () => ipcRenderer.removeListener('soul:event', l); };
contextBridge.exposeInMainWorld('soul', api);
