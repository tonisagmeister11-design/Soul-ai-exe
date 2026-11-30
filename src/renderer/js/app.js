// SOUL AI – renderer entry: intro, central chat, workspaces, voice, model switching, panels.
import { Brain } from './brain.js';
import { markdown, esc } from './markdown.js';
import { Voice } from './voice.js';
import { sfx, setSfx } from './sfx.js';
import { CodeCard, ModelCard, DesignCard, BlueprintCard, PcCard, ResearchCard, BuildCard, TodoCard, PlanCard, SubAgentCard, changesChip, chipFor, setCardApi, h } from './cards.js';
import { openPanel, openModelMenu, openConfirm } from './panels.js';

const $ = (s) => document.querySelector(s);
const S = { settings: null, models: [], active: null, busy: false, conv: null, halted: false, mic: 'off', attachments: [], secrets: {} };
window.__soulState = S;

// ------------------------------------------------------------------ helpers
export function toast(text, kind = '') { const t = h(`<div class="toast ${kind}">${esc(text)}</div>`); $('#toasts').appendChild(t); setTimeout(() => t.remove(), kind === 'err' ? 6000 : 3500); }
function lightbox(src) { const b = h(`<div class="lightbox"><img></div>`); b.querySelector('img').src = src; b.onclick = () => b.remove(); document.body.appendChild(b); }
const openLink = (url) => window.soul.openLink(url);
setCardApi({ toast, lightbox, openLink });
const modelName = (id) => (S.models.find((m) => m.id === id) || {}).name || id;

// ------------------------------------------------------------------ brain + state
let brain;
const STATE_TXT = { standby: ['STANDBY', 'ALLE SYSTEME BEREIT'], listening: ['LISTENING', 'ICH HÖRE ZU'], thinking: ['THINKING', 'CLAUDE VERARBEITET'], speaking: ['SPEAKING', 'ANTWORT'], working: ['WORKING', 'AUFGABE WIRD AUSGEFÜHRT'], error: ['ERROR', 'STÖRUNG ERKANNT'] };
let uiState = 'standby', errorTimer = null;
function setState(st) {
  if (S.halted && st !== 'error') st = 'error';
  uiState = st;
  brain && brain.setState(st);
  const [a, b] = STATE_TXT[st] || STATE_TXT.standby;
  $('#hudState').textContent = a; $('#hudSub').textContent = S.halted ? 'NOT-AUS AKTIV' : b;
  $('#hudState').classList.toggle('err', st === 'error');
  $('#stateText').textContent = a;
  $('#stateDot').className = 'dot ' + (st === 'error' ? 'err' : st === 'standby' ? 'ok' : 'busy');
}
function baseState() { if (S.halted) return 'error'; if (voice && voice.speaking) return 'speaking'; if (S.busy) return 'thinking'; if (S.mic !== 'off') return 'listening'; return 'standby'; }
function flashError(ms = 3500) { setState('error'); clearTimeout(errorTimer); errorTimer = setTimeout(() => setState(baseState()), ms); }

function updateHud() {
  const u = (S.conv && S.conv.usage) || {};
  const prj = S.activeProject;
  $('#hudLines').innerHTML = [
    `MODELL&nbsp;&nbsp;<span>${esc(modelName(S.active))}</span>`,
    `PROJEKT&nbsp;<span>${esc(prj ? prj.name : '–')}</span>`,
    `TOKENS&nbsp;&nbsp;<span>${((u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0)).toLocaleString('de-DE')} ein · ${(u.output || 0).toLocaleString('de-DE')} aus</span>`,
    `KOSTEN&nbsp;&nbsp;<span>≈ $${(u.costUsd || 0).toFixed(3)} (Sitzung)</span>`,
  ].join('<br>');
  $('#modelName').textContent = modelName(S.active);
  $('#metaRight').textContent = `${modelName(S.active)} · ≈ $${(u.costUsd || 0).toFixed(3)}`;
}

// ------------------------------------------------------------------ voice
let voice;
function initVoice() {
  voice = new Voice({
    getSettings: () => S.settings,
    onLevel: (v) => { brain && brain.setLevel(v); $('#micMeter').style.width = Math.round(v * 100) + '%'; },
    onSpeakLevel: (v) => brain && brain.setSpeak(v),
    onSpeakingChange: (on) => { setState(on ? 'speaking' : baseState()); $('#metaLeft').innerHTML = on ? '<span id="ttsStop">■ Sprachausgabe stoppen</span>' : micLabel(); const b = $('#ttsStop'); if (b) b.onclick = () => voice.stopSpeaking(); },
    onTranscript: (text) => handleSpoken(text),
    onPartial: (t) => { if (t) { $('#input').placeholder = '🎙 ' + t.trim(); } },
    onMicState: (m) => { S.mic = m; renderMic(); if (!S.busy && !voice.speaking) setState(m === 'off' ? 'standby' : 'listening'); },
    onError: (msg) => { toast(msg, 'err'); },
  });
  voice.onWake = () => { sfx.wake(); brain.pulse(0.8); };
}
function micLabel() { return S.mic === 'active' ? '<span class="mic-live">Mikrofon aktiv – ich höre zu</span>' : S.mic === 'wake' ? `<span class="mic-live">Wake-Word aktiv („${esc(S.settings.voice.wakeWordPhrase)}“)</span>` : `Not-Aus: ${esc(S.killShortcut || 'Strg+Alt+Q')}`; }
function renderMic() {
  const b = $('#micBtn'); b.classList.toggle('on', S.mic === 'active'); b.classList.toggle('wake', S.mic === 'wake');
  b.title = S.mic === 'off' ? 'Mikrofon einschalten (Strg+Leertaste)' : 'Mikrofon ausschalten';
  if (!voice.speaking) $('#metaLeft').innerHTML = micLabel();
  if (S.mic === 'off') $('#input').placeholder = 'Sprich mit SOUL … (Enter senden · Shift+Enter neue Zeile)';
}
async function toggleMic() {
  if (S.halted) return toast('Not-Aus ist aktiv.', 'warn');
  if (S.mic !== 'off') { sfx.micOff(); await voice.stopMic(); return; }
  sfx.micOn(); voice.stopSpeaking();
  await voice.startMic(S.settings.voice.wakeWord ? 'wake' : 'active').catch((e) => toast(e.message, 'err'));
}
function handleSpoken(text) {
  const t = text.trim(); if (!t) return;
  if (/^(stopp?|halt|abbrechen|ruhe|sei still|beende (diese|die) aufgabe)[.!]?$/i.test(t)) { voice.stopSpeaking(); if (S.busy) window.soul.cancel(); toast('Abgebrochen'); return; }
  $('#input').value = ''; send(t, true);
}

// ------------------------------------------------------------------ chat rendering
const msgsEl = () => $('#messages');
let turn = null; // { el, body, cards: {}, tools: Map, texts: Map }
function scrollDown(force) { const m = msgsEl(); if (force || m.scrollHeight - m.scrollTop - m.clientHeight < 240) m.scrollTop = m.scrollHeight; }
function linkify(root) { root.querySelectorAll('a[data-href]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); openLink(a.dataset.href); }; }); root.querySelectorAll('pre .copy').forEach((b) => { b.onclick = () => { navigator.clipboard.writeText(b.parentElement.querySelector('code').innerText); b.textContent = 'Kopiert ✓'; }; }); }

function addUser(text, atts) {
  const el = h(`<div class="msg user"><div><div class="bubble"></div>${atts && atts.length ? `<div class="att">📎 ${atts.map((a) => esc(a.name)).join(', ')}</div>` : ''}</div></div>`);
  el.querySelector('.bubble').textContent = text; msgsEl().appendChild(el); scrollDown(true);
}
function addSystem(text, error) { const el = h(`<div class="msg system ${error ? 'error' : ''}"><span class="sys"></span></div>`); el.querySelector('.sys').textContent = text; msgsEl().appendChild(el); scrollDown(); }
function newAssistant(model) {
  const el = h(`<div class="msg assistant"><div class="who"><span class="orb"></span>SOUL<span class="mdl"></span></div><div class="body"></div></div>`);
  el.querySelector('.mdl').textContent = '· ' + modelName(model);
  msgsEl().appendChild(el);
  return { el, body: el.querySelector('.body'), cards: {}, tools: new Map(), curText: null, texts: [], thinking: null, model };
}
function ensureTurn(model) { if (!turn) turn = newAssistant(model || S.active); else if (model && model !== turn.model) { turn.model = model; turn.el.querySelector('.mdl').textContent = '· ' + modelName(model); } return turn; }
function append(t, node) { const typing = t.body.querySelector('.typing'); if (typing) typing.remove(); t.body.appendChild(node); t.curText = null; t.thinking = null; scrollDown(); }

const GROUPED = { code: CodeCard, pc: PcCard, todo: TodoCard, build: BuildCard };
const SINGLE = { '3d': ModelCard, design: DesignCard, blueprint: BlueprintCard, plan: PlanCard, agent: SubAgentCard };
function cardFor(t, toolId, kind) {
  if (t.tools.has(toolId)) return t.tools.get(toolId);
  let card = null;
  if (GROUPED[kind]) { card = t.cards[kind]; if (!card) { card = new GROUPED[kind](); t.cards[kind] = card; append(t, card.el); } }
  else if (SINGLE[kind]) { card = new SINGLE[kind](); append(t, card.el); }
  if (card) t.tools.set(toolId, card);
  return card;
}

let renderQueued = new Set();
function scheduleRender(seg) { renderQueued.add(seg); if (renderQueued.size === 1) requestAnimationFrame(() => { for (const s of renderQueued) { s.el.innerHTML = markdown(s.text); s.el.classList.toggle('caret', !s.done); linkify(s.el); } renderQueued.clear(); scrollDown(); }); }

function onAgent(ev) {
  switch (ev.type) {
    case 'turn_start': S.busy = true; setBusyUi(); turn = null; ensureTurn(S.active); turn.body.appendChild(h('<div class="typing"><i></i><i></i><i></i></div>')); setState('thinking'); brain.pulse(0.6); break;
    case 'assistant_start': ensureTurn(ev.model); turn.iter = ev.msgId; break;
    case 'assistant_discard': if (turn) { turn.body.querySelectorAll(`[data-msg="${ev.msgId}"]`).forEach((e) => e.remove()); turn.curText = null; } break;
    case 'state': if (!(voice.speaking && ev.state === 'thinking')) setState(ev.state === 'speaking' && !S.settings.voice.autoSpeak ? 'thinking' : ev.state); if (ev.state === 'working') brain.pulse(0.3); break;
    case 'thinking': {
      const t = ensureTurn(); if (!S.settings.claude.showThinking) break;
      if (!t.thinking) { const d = h(`<details class="thinking" data-msg="${ev.msgId}"><summary>Gedankengang</summary><div class="tbody"></div></details>`); append(t, d); t.thinking = d.querySelector('.tbody'); }
      t.thinking.textContent += ev.delta; break;
    }
    case 'text': {
      const t = ensureTurn();
      if (!t.curText) { const el = h(`<div class="text" data-msg="${ev.msgId}"></div>`); append(t, el); t.curText = { el, text: '' }; t.texts.push(t.curText); }
      t.curText.text += ev.delta; scheduleRender(t.curText);
      voice.feed(ev.delta);
      break;
    }
    case 'tool_pending': { const t = ensureTurn(); const c = cardFor(t, ev.toolId, ev.kind); if (c && c.pending) c.pending(ev.toolId, ev.name); $('#hudTask').textContent = '▸ ' + ev.name; break; }
    case 'tool_input': { const c = turn && turn.tools.get(ev.toolId); if (c && c.input) c.input(ev.toolId, ev.preview); break; }
    case 'tool_start': { const t = ensureTurn(); const c = cardFor(t, ev.toolId, ev.kind); if (c && c.start) c.start(ev.toolId, ev.name, ev.input || {}); $('#hudTask').textContent = '▸ ' + ev.name; break; }
    case 'tool_progress': { const c = turn && turn.tools.get(ev.toolId); if (c && c.progress) c.progress(ev.toolId, ev); if (ev.message) $('#hudTask').textContent = '▸ ' + ev.message; break; }
    case 'tool_end': {
      const t = ensureTurn(); const c = t.tools.get(ev.toolId);
      if (c) c.end(ev.toolId, ev.name, ev.ok, ev.text, ev.display);
      else append(t, chipFor(ev.name, ev.ok, ev.text, ev.display));
      if (!ev.ok) brain.pulse(0.2);
      $('#hudTask').textContent = '';
      break;
    }
    case 'server_tool': { const t = ensureTurn(); if (!t.cards.research) { t.cards.research = new ResearchCard(); append(t, t.cards.research.el); } t.cards.research.query(ev.id, ev.name, ev.input || {}); linkify(t.cards.research.el); break; }
    case 'server_result': { if (turn && turn.cards.research) { turn.cards.research.results(ev.id, ev.results); turn.cards.research.el.querySelectorAll('a[data-href]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); openLink(a.dataset.href); }; }); } break; }
    case 'assistant_end': if (turn) turn.texts.forEach((s) => { s.done = true; s.el.classList.remove('caret'); }); if (ev.stopReason === 'refusal') append(turn, h(`<div class="notice">Claude hat diese Anfrage abgelehnt.${ev.explanation ? ' ' + esc(ev.explanation) : ''}</div>`)); break;
    case 'changes': { const t = ensureTurn(); append(t, changesChip(ev, (id) => window.soul.revertChanges(id))); break; }
    case 'usage': if (S.conv) { S.conv.usage = ev.usage; updateHud(); } break;
    case 'notice': toast(ev.text, ev.level === 'warn' ? 'warn' : ''); break;
    case 'turn_end': {
      S.busy = false; setBusyUi();
      if (turn) { turn.body.querySelector('.typing')?.remove(); turn.texts.forEach((s) => { s.done = true; s.el.classList.remove('caret'); }); if (!turn.body.children.length) turn.el.remove(); }
      turn = null;
      voice.flush();
      if (!ev.ok) { addSystem(ev.error || 'Fehler', !ev.cancelled); if (!ev.cancelled) { flashError(); sfx.error(); if (S.settings.voice.autoSpeak) voice.say(ev.error); } }
      else { sfx.done(); if (!S.apiOk) { S.apiOk = true; checkSetup(); } }
      setState(baseState());
      $('#hudTask').textContent = '';
      refreshConvTitle();
      break;
    }
  }
}
function setBusyUi() { const b = $('#sendBtn'); b.classList.toggle('stop', S.busy); b.title = S.busy ? 'Aufgabe abbrechen' : 'Senden'; b.innerHTML = S.busy ? '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>' : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 20l18-8L3 4l3 8-3 8zm3-8h8"/></svg>'; }
async function refreshConvTitle() { try { const list = await window.soul.conversations(); const c = list.find((x) => S.conv && x.id === S.conv.id); if (c) { S.conv.title = c.title; $('#convTitle').textContent = c.title; } } catch {} }

// render stored transcript
function renderConversation(conv) {
  msgsEl().innerHTML = ''; turn = null;
  S.conv = conv; $('#convTitle').textContent = conv.title;
  if (!conv.ui.length) return welcome();
  for (const m of conv.ui) {
    if (m.role === 'user') addUser(m.text, m.attachments);
    else if (m.role === 'system') addSystem(m.text, m.error);
    else if (m.role === 'changes') { const last = msgsEl().lastElementChild; const host = last && last.classList.contains('assistant') ? last.querySelector('.body') : msgsEl(); host.appendChild(changesChip(m, (id) => window.soul.revertChanges(id))); }
    else if (m.role === 'assistant') {
      let t = msgsEl().lastElementChild && msgsEl().lastElementChild.__turn;
      if (!t) { t = newAssistant(m.model); t.el.__turn = t; }
      t.model = m.model; t.el.querySelector('.mdl').textContent = '· ' + modelName(m.model);
      for (const seg of m.segments) {
        if (seg.type === 'text') { const el = h('<div class="text"></div>'); el.innerHTML = markdown(seg.text); linkify(el); append(t, el); }
        else if (seg.type === 'thinking' && S.settings.claude.showThinking) { const d = h(`<details class="thinking"><summary>Gedankengang</summary><div class="tbody"></div></details>`); d.querySelector('.tbody').textContent = seg.text; append(t, d); }
        else if (seg.type === 'notice') append(t, h(`<div class="notice">${esc(seg.text)}</div>`));
        else if (seg.type === 'research') { if (!t.cards.research) { t.cards.research = new ResearchCard(); append(t, t.cards.research.el); } t.cards.research.restore(seg); }
        else if (seg.type === 'tool') {
          const kind = seg.kind;
          if (GROUPED[kind]) { if (!t.cards[kind]) { t.cards[kind] = new GROUPED[kind](); append(t, t.cards[kind].el); } t.cards[kind].restore(seg); }
          else if (SINGLE[kind]) { const c = new SINGLE[kind](); append(t, c.el); c.restore(seg); }
          else append(t, chipFor(seg.name, seg.ok, seg.text, seg.display));
        }
      }
    }
    // user messages break assistant grouping
    if (m.role !== 'assistant' && m.role !== 'changes' && msgsEl().lastElementChild) msgsEl().lastElementChild.__turn = null;
  }
  msgsEl().querySelectorAll('.card.active').forEach((c) => c.classList.remove('active'));
  linkify(msgsEl());
  scrollDown(true);
  updateHud();
}
function welcome() {
  const addr = S.settings.persona.address;
  const hour = new Date().getHours();
  const greet = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
  const el = h(`<div class="welcome"><h3>${esc(greet)}${addr ? ', ' + esc(addr) : ''}.</h3><div>SOUL ist einsatzbereit. Sagen oder schreiben Sie einfach, was Sie benötigen.</div><div class="sugg"></div></div>`);
  const ex = ['Erstelle ein detailliertes 3D-Modell eines futuristischen Gaming-PCs', 'Programmiere ein vollständiges Browsergame im Neon-Stil', 'Plane mir ein komplettes Minecraft-Plugin-Projekt', 'Recherchiere die neuesten Entwicklungen bei KI-Agenten', 'Entwirf ein Logo für SOUL Industries', 'Welche Claude-Modelle kann ich nutzen?'];
  for (const x of ex) { const b = h(`<button>${esc(x)}</button>`); b.onclick = () => { $('#input').value = x; send(x); }; el.querySelector('.sugg').appendChild(b); }
  msgsEl().appendChild(el);
}

// ------------------------------------------------------------------ sending
async function send(text, spoken = false) {
  text = (text ?? $('#input').value).trim();
  if (!text && !S.attachments.length) return;
  if (S.busy) return toast('SOUL arbeitet noch – zum Abbrechen ■ drücken.', 'warn');
  if (!S.secrets.anthropic) { toast('Bitte zuerst den Claude-API-Key eintragen.', 'warn'); openPanel('settings', ctx(), 'claude'); return; }
  // local commands
  const mm = /^\/(model|modell)\s+(.+)$/i.exec(text);
  if (mm) { $('#input').value = ''; return switchModelLocal(mm[2]); }
  if (/^\/(neu|new)$/i.test(text)) { $('#input').value = ''; return newConversation(); }
  if (/^\/plan$/i.test(text)) { $('#input').value = ''; togglePlan(); return; }
  if (/^\/init$/i.test(text)) text = 'Analysiere das aktive Projekt gründlich (Struktur, Build-/Test-/Start-Befehle, Architektur, Konventionen, Abhängigkeiten) und lege eine SOUL.md im Projektordner an bzw. aktualisiere sie, damit du künftig sofort produktiv daran arbeiten kannst.';
  msgsEl().querySelector('.welcome')?.remove();
  const atts = S.attachments; S.attachments = []; renderAtts();
  addUser(text, atts);
  $('#input').value = ''; autosize();
  voice.stopSpeaking();
  sfx.send(); brain.pulse(0.5);
  try { await window.soul.send(text, atts, { planMode: S.planMode }); }
  catch (e) { addSystem(e.message, true); flashError(); }
  void spoken;
}
async function switchModelLocal(q) {
  const r = await window.soul.resolveModel(q).catch(() => ({}));
  const id = r.id;
  if (!id) return toast(`Modell „${q}“ nicht erkannt.`, 'warn');
  await setModel(id);
}
async function setModel(id, makeDefault = false) {
  try {
    toast('Prüfe Verfügbarkeit von ' + modelName(id) + ' …');
    const r = await window.soul.setModel(id, { makeDefault });
    S.active = r.id; updateHud(); brain.pulse(1);
    addSystem(`Modell aktiv: ${r.name}${r.price ? ` · $${r.price.input}/$${r.price.output} pro 1M Tokens` : ''}`);
    if (makeDefault) S.settings.claude.defaultModel = id;
  } catch (e) { toast(e.message, 'err'); }
}
async function newConversation() {
  try { const c = await window.soul.newConversation(); renderConversation(c); updateHud(); } catch (e) { toast(e.message, 'err'); }
}

function togglePlan() {
  S.planMode = !S.planMode;
  $('#planBtn').classList.toggle('on', S.planMode);
  toast(S.planMode ? 'Planmodus an: SOUL legt erst einen Plan zur Freigabe vor.' : 'Planmodus aus.');
}

// ------------------------------------------------------------------ attachments
function renderAtts() { const box = $('#atts'); box.innerHTML = ''; S.attachments.forEach((a, i) => { const e = h(`<span class="a" title="Entfernen">📎 ${esc(a.name)} ✕</span>`); e.onclick = () => { S.attachments.splice(i, 1); renderAtts(); }; box.appendChild(e); }); }
async function addFiles(files) {
  for (const f of files) {
    if (f.size > 20 * 1024 * 1024) { toast(f.name + ' ist zu groß (max. 20 MB)', 'warn'); continue; }
    const b64 = async () => { const buf = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); };
    if (/^image\/(png|jpeg|gif|webp)$/.test(f.type)) S.attachments.push({ kind: 'image', name: f.name, mediaType: f.type, data: await b64() });
    else if (f.type === 'application/pdf') S.attachments.push({ kind: 'pdf', name: f.name, data: await b64() });
    else S.attachments.push({ kind: 'text', name: f.name, text: (await f.text()).slice(0, 400000) });
  }
  renderAtts();
}

// ------------------------------------------------------------------ renderer requests from main (3D build)
async function onRendererRequest({ reqId, method, data }) {
  try {
    if (method === 'model3d:build') {
      let t = ensureTurn();
      let card = t.tools.get(data.toolId);
      if (!card) { card = cardFor(t, data.toolId, '3d'); }
      setState('working');
      const res = await card.build(data);
      window.soul.rendererReply(reqId, res);
    } else if (method === 'plan:review') {
      const t = ensureTurn();
      const card = t.tools.get(data.toolId) || cardFor(t, data.toolId, 'plan');
      setState('standby');
      if (S.settings.voice.autoSpeak) voice.say('Der Plan ist bereit. Bitte prüfen und freigeben.');
      const res = await card.review(data);
      setState('working');
      window.soul.rendererReply(reqId, res);
    } else if (method === 'model3d:files') {
      const card = turn && turn.tools.get(data.toolId);
      if (card && card.setFiles) card.setFiles(data.files);
      window.soul.rendererReply(reqId, { ok: true });
    } else window.soul.rendererReply(reqId, { error: 'unbekannt: ' + method });
  } catch (e) { console.error(e); window.soul.rendererReply(reqId, { error: e.message }); }
}

// ------------------------------------------------------------------ kill switch / compact
async function kill() {
  const on = !S.halted;
  const r = await window.soul.killSwitch(on);
  applyHalt(r.halted);
}
function applyHalt(halted, quiet) {
  const changed = S.halted !== halted;
  S.halted = halted; document.body.classList.toggle('halted', halted);
  $('#killText').textContent = halted ? 'FREIGEBEN' : 'NOT-AUS';
  $('#killBtn').title = halted ? 'Not-Aus aufheben' : 'NOT-AUS: stoppt sofort alle Aktionen (Strg+Alt+Q)';
  if (halted) { voice.stopSpeaking(); voice.stopMic(); if (changed && !quiet) { sfx.alert(); toast('NOT-AUS: Alle Aktionen gestoppt. Mikrofon aus, Prozesse beendet.', 'err'); } }
  else if (changed && !quiet) toast('SOUL ist wieder freigegeben.');
  setState(baseState());
}

// ------------------------------------------------------------------ intro
async function runIntro(init) {
  const introOn = init.settings.ui.introEnabled;
  const t0 = performance.now();
  const bootEl = $('#boot');
  const timer = setInterval(() => { $('#bootTimer').textContent = `LADEZEIT ${((performance.now() - t0) / 1000).toFixed(2)} s`; }, 50);
  const rows = [];
  const unsub = window.soul.on((ch, p) => { if (ch === 'boot-step') { rows.push(p); bootEl.appendChild(h(`<div class="row ${p.ok ? '' : 'fail'}"><span class="st">${p.ok ? '[ OK ]' : '[ !! ]'}</span><span class="lb">${esc(p.label)}</span><span class="dt">${esc(p.detail || '')}</span><span class="ms">${p.ms} ms</span></div>`)); } });
  const bootP = window.soul.boot().catch((e) => [{ label: 'Start', ok: false, detail: e.message }]);
  let ctl = null;
  if (introOn) {
    if (init.settings.ui.introSound) sfx.boot();
    ctl = brain.playIntro({ onTitle: () => { $('#introTitle').classList.add('show'); $('#introTag').classList.add('show'); if (init.settings.ui.introSound) sfx.title(); } });
    const skip = () => ctl.skip();
    $('#skipHint').onclick = skip;
    addEventListener('keydown', function k(e) { if (e.key === 'Escape' || e.key === ' ') { skip(); removeEventListener('keydown', k); } });
    $('#intro').addEventListener('dblclick', skip);
  } else { const c = brain.playIntro({}); c.skip(); ctl = c; $('#introTitle').classList.add('show'); }
  const steps = await bootP;
  await ctl.done;
  clearInterval(timer); unsub();
  $('#bootTimer').textContent = `SYSTEMSTART ${((performance.now() - t0) / 1000).toFixed(2)} s`;
  await new Promise((r) => setTimeout(r, introOn ? 650 : 50));
  $('#intro').classList.add('fade');
  setTimeout(() => $('#intro').remove(), 1000);
  document.body.classList.add('ready');
  applyChatWidth();
  return steps;
}

function applyChatWidth() {
  const w = Math.max(420, Math.min(innerWidth - 420, S.settings.ui.chatWidth || 640));
  document.documentElement.style.setProperty('--chat-w', w + 'px');
  if (brain) brain.setFocusOffset(document.body.classList.contains('compact') ? 0 : (w + 14) / 2);
}

// ------------------------------------------------------------------ panel context
function ctx() {
  return {
    S, toast, voice, brain, setModel, applyChatWidth, renderConversation, updateHud, setSfx, newConversation,
    reloadSettings: async () => { const init = await window.soul.init(); Object.assign(S, { settings: init.settings, models: init.models, active: init.activeModel, secrets: init.secrets }); updateHud(); checkSetup(); document.body.classList.toggle('reduced', !!S.settings.ui.reducedMotion); setSfx(S.settings.ui.introSound); },
  };
}
function checkSetup() { $('#setupBanner').classList.toggle('hidden', !!S.secrets.anthropic); $('#apiDot').className = 'dot ' + (S.secrets.anthropic ? (S.apiOk ? 'ok' : 'warn') : 'err'); $('#apiText').textContent = S.secrets.anthropic ? (S.apiOk ? 'CLAUDE ONLINE' : 'CLAUDE ?') : 'KEIN KEY'; }

// ------------------------------------------------------------------ boot
function autosize() { const i = $('#input'); i.style.height = 'auto'; i.style.height = Math.min(200, i.scrollHeight) + 'px'; }

async function main() {
  const init = await window.soul.init();
  Object.assign(S, { settings: init.settings, models: init.models, active: init.activeModel, secrets: init.secrets, conv: init.conversation, halted: init.halted, activeProject: init.activeProject, killShortcut: init.killShortcut });
  document.body.classList.toggle('reduced', !!S.settings.ui.reducedMotion);
  setSfx(S.settings.ui.introSound);
  try { brain = new Brain($('#stage'), { reduced: !!S.settings.ui.reducedMotion }); }
  catch (e) {
    console.error('WebGL nicht verfügbar', e);
    $('#stage').innerHTML = '<div style="position:absolute;inset:0;background:radial-gradient(circle at 35% 50%,rgba(79,243,255,.25),transparent 35%),#02040a"></div>';
    const noop = () => {}; let introDone;
    brain = { setState: noop, setLevel: noop, setSpeak: noop, pulse: noop, setFocusOffset: noop, playIntro: ({ onTitle } = {}) => { setTimeout(() => onTitle && onTitle(), 300); introDone = new Promise((r) => setTimeout(r, 1200)); return { skip: noop, done: introDone }; } };
    setTimeout(() => toast('3D-Grafik (WebGL) ist nicht verfügbar – Grafiktreiber prüfen. Alle anderen Funktionen arbeiten normal.', 'warn'), 4000);
  }
  initVoice();
  window.soul.on((ch, p) => {
    if (ch === 'agent') onAgent(p);
    else if (ch === 'rreq') onRendererRequest(p);
    else if (ch === 'confirm') { sfx.alert(); if (S.settings.voice.autoSpeak && p.critical) voice.say(`${S.settings.persona.address || ''}, ich benötige Ihre Bestätigung: ${p.title}.`); openConfirm(p, (ans) => window.soul.confirmReply(p.id, ans)); }
    else if (ch === 'stt') voice.handleStt(p);
    else if (ch === 'model') { S.active = p.id; updateHud(); brain.pulse(1.1); }
    else if (ch === 'project') { S.activeProject = p; updateHud(); }
    else if (ch === 'killswitch') applyHalt(p.halted);
    else if (ch === 'compact') { document.body.classList.toggle('compact', p); applyChatWidth(); setTimeout(() => dispatchEvent(new Event('resize')), 60); }
  });

  const steps = await runIntro(init);
  const api = steps.find((s) => s.label === 'Claude-Verbindung');
  S.apiOk = !!(api && api.ok);
  if (S.apiOk) { const r = await window.soul.listModels().catch(() => null); if (r) { S.models = r.models; S.active = r.active; } }
  checkSetup(); applyHalt(S.halted, true); setState(S.halted ? 'error' : 'standby');
  renderConversation(S.conv); updateHud();
  renderMic();
  if (!S.secrets.anthropic) setTimeout(() => openPanel('settings', ctx(), 'claude'), 600);
  else if (!S.apiOk && api) { toast('Claude-Verbindung: ' + api.detail, 'warn'); flashError(2500); }
  else if (!S.conv.ui.length && S.settings.voice.autoSpeak && S.settings.ui.introEnabled) {
    const hour = new Date().getHours(); const g = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
    voice.say(`${g}${S.settings.persona.address ? ', ' + S.settings.persona.address : ''}. SOUL ist einsatzbereit.`);
  }

  // events
  $('#input').addEventListener('input', autosize);
  $('#input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  $('#sendBtn').onclick = () => (S.busy ? window.soul.cancel() : send());
  $('#micBtn').onclick = toggleMic;
  $('#planBtn').onclick = togglePlan;
  $('#attachBtn').onclick = () => $('#fileInput').click();
  $('#fileInput').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
  $('#chat').addEventListener('dragover', (e) => e.preventDefault());
  $('#chat').addEventListener('drop', (e) => { e.preventDefault(); addFiles([...e.dataTransfer.files]); });
  $('#input').addEventListener('paste', (e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); addFiles(f); } });
  $('#killBtn').onclick = kill;
  $('#newChat').onclick = newConversation;
  $('#setupBtn').onclick = () => openPanel('settings', ctx(), 'claude');
  $('#modelChip').onclick = (e) => openModelMenu(e.currentTarget, ctx());
  $('#compactExit').onclick = () => window.soul.compact(false);
  document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openPanel(b.dataset.open, ctx()); });
  addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.code === 'Space') { e.preventDefault(); toggleMic(); }
    if (e.key === 'Escape') { if (voice.speaking) voice.stopSpeaking(); document.querySelector('.card.expanded .acts button')?.click(); }
  });
  // chat resizer
  let drag = null;
  $('#resizer').addEventListener('pointerdown', (e) => { drag = { x: e.clientX, w: S.settings.ui.chatWidth || 640 }; e.target.setPointerCapture(e.pointerId); });
  $('#resizer').addEventListener('pointermove', (e) => { if (!drag) return; S.settings.ui.chatWidth = Math.round(drag.w + (drag.x - e.clientX)); applyChatWidth(); });
  $('#resizer').addEventListener('pointerup', () => { if (drag) { drag = null; window.soul.updateSettings({ ui: { chatWidth: S.settings.ui.chatWidth } }); } });
  addEventListener('resize', applyChatWidth);
}

main().catch((e) => { console.error(e); document.body.innerHTML = `<pre style="color:#ff8ea1;padding:30px">SOUL konnte nicht starten:\n${esc(e.stack || e.message)}</pre>`; });
