'use strict';
// Narrow, explicit bridge between the UI and the main process.
const { contextBridge, ipcRenderer } = require('electron');

async function call(ch, ...args) {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (r && typeof r === 'object' && r.__error) throw new Error(r.__error);
  return r;
}

contextBridge.exposeInMainWorld('soul', {
  init: () => call('app:init'),
  boot: () => call('app:boot'),
  updateSettings: (patch) => call('settings:update', patch),
  setSecret: (name, value) => call('secret:set', name, value),
  secretStatus: () => call('secret:status'),
  testClaude: () => call('claude:test'),
  listModels: () => call('models:list'),
  refreshModels: () => call('models:refresh'),
  setModel: (id, opts) => call('models:set', id, opts),
  resolveModel: (q) => call('models:resolve', q),
  send: (text, attachments, opts) => call('chat:send', text, attachments, opts),
  revertChanges: (turnId) => call('changes:revert', turnId),
  cancel: () => call('chat:cancel'),
  conversations: () => call('conv:list'),
  newConversation: () => call('conv:new'),
  loadConversation: (id) => call('conv:load', id),
  deleteConversation: (id) => call('conv:delete', id),
  memoryList: () => call('memory:list'),
  memoryAdd: (m) => call('memory:add', m),
  memoryUpdate: (id, p) => call('memory:update', id, p),
  memoryDelete: (id) => call('memory:delete', id),
  memoryClear: () => call('memory:clear'),
  projects: () => call('projects:list'),
  activateProject: (id) => call('projects:activate', id),
  removeProject: (id) => call('projects:remove', id),
  activity: () => call('activity:list'),
  clearActivity: () => call('activity:clear'),
  killSwitch: (on) => call('perm:kill', on),
  resetGrants: () => call('perm:grantsReset'),
  confirmReply: (id, answer) => ipcRenderer.send('confirm:reply', id, answer),
  rendererReply: (reqId, payload) => ipcRenderer.send('renderer:reply', reqId, payload),
  readFile: (p) => call('file:read', p),
  saveAs: (src, name) => call('file:saveAs', src, name),
  saveData: (data, name) => call('file:saveData', data, name),
  reveal: (p) => call('file:reveal', p),
  openFile: (p) => call('file:open', p),
  pickFolder: () => call('dialog:folder'),
  openLink: (url) => call('link:open', url),
  servePreview: (root, rel) => call('preview:serve', root, rel),
  sttStart: (c) => call('voice:sttStart', c),
  sttStop: () => call('voice:sttStop'),
  whisper: (buf, mime) => call('voice:whisper', buf, mime),
  tts: (text) => call('voice:tts', text),
  compact: (on) => call('window:compact', on),
  on: (fn) => {
    const l = (_e, msg) => fn(msg.channel, msg.payload);
    ipcRenderer.on('soul:event', l);
    return () => ipcRenderer.removeListener('soul:event', l);
  },
});
