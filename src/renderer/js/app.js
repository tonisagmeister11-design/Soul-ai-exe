// Soul's window: connects the being, the conversation, the side sheets and the voice with the main process.
import { $, h, esc, num, bytes, base, icon, ask, toast, oops } from './ui.js';
import { Being } from './being.js';
import * as Logo from './logo.js';
import { Chat } from './chat.js';
import { Sheet, SHEETS, brainCard, cardsOf, setHeretic, accessPicker, voiceBox, progressText } from './sheets.js';
import { Voice } from './voice.js';
import { sfx, setSfx } from './sfx.js';
import { sentence, plain, formOf, agentAction } from './steps.js';
import { planReview } from './pieces.js';
import { Code } from './code.js';

const S = window.soul, body = document.body;
const WORD = { standby: 'Bereit', thinking: 'Denkt nach', reading: 'Liest', speaking: 'Spricht', working: 'Arbeitet', listening: 'Hört zu', checking: 'Prüft', sleeping: 'Schläft', error: 'Stockt', loading: 'Wacht auf', halted: 'Angehalten', waiting: 'Fragt dich' };
const IDEAS = ['Öffne Paint und male einen Sonnenuntergang', 'Modelliere ein Raumschiff in 3D', 'Erstelle 5 Agenten für mein Projekt', 'Programmiere ein Spiel und bau eine EXE daraus']; // only filled into the input field

class App {
  async boot() {
    this.init = await S.init(); this.settings = this.init.settings; this.brain = this.init.brain; this.voiceInfo = this.init.voice; this.conv = this.init.conversation; this.agents = new Map(this.init.agents.map((a) => [a.id, a])); this.atts = []; this.plan = false; this.busy = false; this.forms = []; this.dl = null;
    this.reduced(); setSfx(this.settings.ui.introSound); await Promise.all([document.fonts.load('800 40px Unbounded'), document.fonts.load('400 15px "Instrument Sans"')]);
    try { this.being = new Being($('#stage'), { reduced: this.settings.ui.reducedMotion, quality: this.settings.ui.quality, onSatellites: (l) => this.labels(l) }); } catch (e) { console.warn('3D nicht verfügbar', e); this.being = new Proxy({}, { get: () => () => {}, set: () => true }); body.classList.add('no3d'); }
    Logo.ensureSprite(); $('#markLogo').innerHTML = Logo.mark(); this.chat = new Chat($('#log'), this); this.sheets = new Sheet(this); this.code = new Code(this); this.makeVoice(); this.wire(); S.on((ch, p) => { try { this.event(ch, p); } catch (e) { console.error(ch, e); } });
    this.show(this.conv); this.refreshBrain(); this.sats(); if (this.init.halted) this.halted(true); await this.intro(); if (!this.settings.ui.setupDone || !this.brain.base) this.setup();
  }
  reduced() { body.classList.toggle('reduced', !!this.settings.ui.reducedMotion); if (this.being) this.being.reduced = this.settings.ui.reducedMotion; }

  /** The logo weaves itself out of golden threads and keeps flowing until everything is checked; then the window opens. */
  async intro() {
    const list = $('#boot'), el = $('#intro'), nap = (ms) => new Promise((r) => setTimeout(r, ms)); this.bootLine = (r) => { const li = h(`<li class="${r.ok ? '' : 'bad'}"><b>${esc(r.label)}</b><span>${esc(r.detail)}</span><i>${r.ms > 0 ? num(r.ms) + ' ms' : ''}</i></li>`); list.append(li); };
    const still = !this.settings.ui.introEnabled || this.settings.ui.reducedMotion; $('#bootLogo').innerHTML = Logo.svg({ threads: !still }); const logo = Logo.animate($('#bootLogo'), still ? 'rest' : 'flow'); el.classList.add('on');
    let skip; const skipped = new Promise((r) => { skip = (e) => { if (e.type === 'click' || e.key === 'Escape' || e.key === ' ') { e.preventDefault(); r(); } }; }); $('#skip').onclick = skip; addEventListener('keydown', skip);
    if (!still) { logo.intro(); sfx.boot(); setTimeout(() => sfx.title(), 1300); } const boot = S.boot().catch(oops);
    await Promise.race([Promise.all([boot, still || Promise.race([logo.ready.then(() => nap(1500)), nap(8000)])]), skipped]); removeEventListener('keydown', skip); if (!still) { logo.set('rest'); sfx.success(); }
    this.being.morph('brain', 1.6); this.being.setMood('standby'); el.classList.add('gone'); body.classList.remove('booting'); setTimeout(() => { logo.stop(); el.remove(); }, 900); this.layout(); await boot;
  }

  // ---- layout and state
  layout() {
    if (this.code.on) { body.classList.toggle('chatting', !this.chat.empty() || this.busy); return this.code.sizes(this.code.w.l, this.code.w.r); }
    const chatting = !this.chat.empty() || this.busy; body.classList.toggle('chatting', chatting); const w = innerWidth, k = innerHeight; if (body.classList.contains('compact')) return this.being.place(0.5, 0.24, 0.62);
    if (!chatting) { const room = Math.max(150, k - 361); return this.being.place(0.5 + 32 / w, (46 + room / 2) / k, Math.min(1.1, room / 500, w / k * 0.6)); } const stage = (w > 1080 ? 0.42 : 0.34) * w; this.being.place((64 + stage / 2) / w, 0.42, Math.min(1.12, stage / k * 1.12));
  }
  state(s, line) {
    if (this.haltedNow && s !== 'halted') return; if (this.voice.speaking && s === 'standby') s = 'speaking'; if (this.voice.mic === 'active' && s === 'standby') s = 'listening'; const w = WORD[s] || s; if (this.word !== w) { this.word = w; $('#stateWord').innerHTML = `<span>${esc(w)}</span>`; } if (line !== undefined || s !== this.cur) $('#stateLine').textContent = line || ''; this.cur = s;
    this.being.setMood({ reading: 'thinking', checking: 'thinking', loading: 'thinking', halted: 'error', waiting: 'listening' }[s] || s); if (s === 'listening' || s === 'waiting') this.form('ring'); else if (s === 'error' || s === 'halted') this.form('broken'); else if (s !== 'working') this.form('brain');
  }
  form(f, hold = 0) { // a form stays long enough to be recognised
    const now = performance.now(); clearTimeout(this.formT); const wait = Math.max(0, (this.formUntil || 0) - now); const go = () => { this.being.morph(f, 1.3); this.formUntil = performance.now() + (hold || (f === 'brain' ? 0 : 2400)); }; if (wait && f !== 'broken') this.formT = setTimeout(go, wait); else if (f === 'brain') this.formT = setTimeout(go, 500); else go();
  }
  rest() { if (this.haltedNow) return; if (this.busy) return; const n = [...this.agents.values()].filter((a) => a.status === 'running').length; if (this.dl) return this.state('standby', this.dl); this.state(this.asleep ? 'sleeping' : 'standby', n ? `${n} ${n === 1 ? 'Agent arbeitet' : 'Agenten arbeiten'} im Hintergrund` : ''); }
  bar(v) { const b = $('#stateBar'); b.classList.toggle('on', v != null); if (v != null) b.firstChild.style.transform = `scaleX(${v})`; }

  refreshBrain() { S.brain().then((i) => { this.brainInfo = i; this.brain = i.status; this.led(); if (this.chat.empty()) this.hello(); }).catch(() => {}); }
  led() {
    const i = this.brainInfo, t = i && i.bases.find((x) => x.of), on = !!t && this.brain.base === t.id, two = !!t && (on || this.brain.base === t.of), box = $('#hereticBox'), c = box.querySelector('input'); box.hidden = !two; c.checked = on; c.disabled = !!this.dl || this.busy;
    $('#brainName').textContent = this.brain.base ? (on && !this.brain.profile ? i.bases.find((x) => x.id === t.of).name : this.brain.name) : 'Kein Gehirn geladen'; const l = $('#brainBtn .led'); l.className = 'led ' + (this.loading ? 'load' : this.brain.base ? 'ok' : 'err');
  }
  async heretic(on) { try { await setHeretic(on, await S.brain(), (x) => this.install(x.id)); } catch (e) { oops(e); } this.refreshBrain(); if (this.sheets.cur === 'brain') this.sheet('brain'); }

  hello() {
    this.chat.reset(); if (this.code.on && this.code.st.folder && this.brain.base) { this.code.hello(this.chat.el); return this.layout(); } const p = this.settings.persona, t = new Date().getHours(), g = t < 5 ? 'Gute Nacht' : t < 11 ? 'Guten Morgen' : t < 18 ? 'Guten Tag' : 'Guten Abend'; const el = h(`<div class="hello"><h1>${esc(g)}${p.address ? ', ' + esc(p.address) : ''}.</h1><div class="ideas"></div></div>`); const box = el.lastChild;
    if (!this.brain.base) { box.className = ''; box.style.maxWidth = '460px'; box.style.margin = '0 auto'; const d = this.dlP; box.append(h(`<div><div class="bar"><i style="transform:scaleX(${d && d.total ? d.done / d.total : 0})"></i></div><div>${d ? esc(progressText(d)) : 'Soul braucht noch ein Gehirn, das auf diesem PC läuft.'}</div></div>`)); if (!d) { const b = h('<button class="btn go" style="margin-top:14px">Gehirn auswählen</button>'); b.onclick = () => this.setup(); box.append(b); } }
    else for (const i of IDEAS) { const b = h(`<button>${esc(i)}</button>`); b.onclick = () => { const x = $('#input'); x.value = i; this.grow(); x.focus(); }; box.append(b); }
    this.chat.add(el); this.layout();
  }
  show(c) { if (this.code.on && c.kind !== 'code') return this.code.leave(c); this.conv = c; this.voice && this.voice.hush(); this.ctxTokens = c.contextTokens; if (c.ui && c.ui.length) { this.chat.load(c.ui); this.layout(); } else this.hello(); this.stats(); this.rest(); }
  async newChat() { if (this.code.on && this.code.st.folder) return this.code.clear(); try { this.show(await S.newConversation()); this.sheet(null); $('#input').focus(); } catch (e) { oops(e); } }
  sheet(id, focus) { this.sheets.open(id, focus); if (this.code.on) return; if (id) this.being.place(id && innerWidth > 1500 ? 0.3 : 0.21, 0.42, 0.7); else this.layout(); }
  async set(patch) { this.settings = await S.updateSettings(patch); this.reduced(); setSfx(this.settings.ui.introSound); return this.settings; }
  stats() { const e = this.usage || {}, max = this.ctxMax; $('#hint').textContent = [this.plan ? 'Planmodus: erst der Plan, dann die Arbeit' : '', e.speed ? `${num(e.speed, e.speed < 10 ? 1 : 0)} Tokens/s` : '', max && this.ctxTokens ? `Gespräch zu ${num(Math.min(100, this.ctxTokens / max * 100))} % voll` : ''].filter(Boolean).join('   '); }

  // ---- agents around the being
  sats() { const l = [...this.agents.values()].filter((a) => ['running', 'waiting', 'scheduled'].includes(a.status)).slice(0, 12); this.being.setSatellites(l.map((a) => ({ id: a.id, name: a.name, color: a.color, busy: a.status === 'running' }))); const n = l.filter((a) => a.status === 'running').length, b = $('#rail [data-id="agents"]'); if (b) { const o = b.querySelector('.n'); if (o) o.remove(); if (n) b.append(h(`<span class="n">${n}</span>`)); } }
  /** Name tags of the agents: beside their light, never outside the stage and never on top of each other. */
  labels(l) {
    const box = $('#satlabels'), seen = new Set(), items = []; this.lab = this.lab || new Map();
    const right = document.body.classList.contains('chatting') ? $('#talk').offsetLeft - 14 : innerWidth - 14;
    for (const s of l) {
      const a = this.agents.get(s.id); if (!a) continue; seen.add(s.id); let e = this.lab.get(s.id); if (!e) { e = h('<div><span></span><small></small></div>'); box.append(e); this.lab.set(s.id, e); e.dy = 0; }
      const d = a.status === 'running' ? agentAction(a.action) || 'arbeitet' : ''; if (e.t !== a.name + d) { e.t = a.name + d; e.firstChild.textContent = a.name; e.lastChild.textContent = d; e.style.color = a.color; e.w = e.offsetWidth; e.hh = e.offsetHeight; }
      const x = s.x + 13 + e.w > right ? Math.max(72, Math.min(s.x - 13, right) - e.w) : s.x + 13; items.push({ e, x, y: s.y - 9, k: s.k * (s.front ? 1 : 0.62) });
    }
    items.sort((p, q) => p.y - q.y); const done = [];
    for (const i of items) { let y = i.y; for (const o of done) if (i.x < o.x + o.e.w + 6 && o.x < i.x + i.e.w + 6 && y < o.at + o.e.hh + 5 && y + i.e.hh + 5 > o.at) y = o.at + o.e.hh + 5; i.at = y; done.push(i); i.e.dy += (y - i.y - i.e.dy) * 0.18; i.e.style.transform = `translate(${i.x.toFixed(1)}px,${(i.y + i.e.dy).toFixed(1)}px)`; i.e.style.opacity = i.k; }
    for (const [id, e] of this.lab) if (!seen.has(id)) { e.remove(); this.lab.delete(id); }
  }

  // ---- everything the main process reports
  event(ch, p) {
    this.sheets.event(ch, p); this.code.event(ch, p); const c = this.chat;
    if (ch === 'agent') return this.agent(p);
    if (ch === 'boot-step') return this.bootLine && this.bootLine(p);
    if (ch === 'agents') { if (p.removed) this.agents.delete(p.removed); else { const o = this.agents.get(p.agent.id); this.agents.set(p.agent.id, p.agent); if (o && o.action !== p.agent.action) this.being.spark(p.agent.id); if (o && o.status === 'running' && p.agent.status === 'done') { sfx.done(); toast(`${p.agent.name} ist fertig.`); } document.querySelectorAll(`.mate[data-agent="${p.agent.id}"]`).forEach((m) => { m.classList.toggle('busy', p.agent.status === 'running'); m.lastElementChild.textContent = p.agent.status === 'running' ? agentAction(p.agent.action) || 'arbeitet' : p.agent.status === 'done' ? 'fertig' : p.agent.role; }); } this.sats(); if (!this.busy) this.rest(); return; }
    if (ch === 'agent-display') { if (['preview', 'model3d', 'design'].includes(p.display.type)) { const t = c.turn; if (!t) c.begin(); c.result(p.display, { by: p.name }); if (!t) c.finish(); this.layout(); } return; }
    if (ch === 'brain-state') return this.brainState(p);
    if (ch === 'brain-download') { if (p.phase === 'installed') { this.dl = this.dlP = null; toast('Das Gehirn ist da und bleibt auf diesem PC.'); sfx.success(); this.refreshBrain(); } else if (p.phase === 'paused' || p.phase === 'error') { this.dl = this.dlP = null; if (p.phase === 'error') toast('Download: ' + p.error, 'err'); this.refreshBrain(); } else { this.dlP = p; this.dl = `Gehirn lädt: ${progressText(p)}`; if (!this.busy) { $('#stateLine').textContent = this.dl; this.bar(p.total ? p.done / p.total : 0); } const b = $('.hello .bar'); if (b) { b.firstChild.style.transform = `scaleX(${p.total ? p.done / p.total : 0})`; b.nextElementSibling.textContent = progressText(p); } } if (!this.dl) this.bar(null); if (this.setupProgress) this.setupProgress(p); return; }
    if (ch === 'voice-download') { this.voiceInfo.progress = p; if (p.phase === 'installed') { S.voiceStatus().then((v) => { this.voiceInfo = v; toast('Die Stimme ist bereit.'); if (this.onVoiceDone) this.onVoiceDone(); }); } else if (this.onVoiceProgress) this.onVoiceProgress(p); return; }
    if (ch === 'confirm') return this.confirm(p); if (ch === 'open-sheet') return this.sheets.cur === p.id ? null : this.sheet(p.id);
    if (ch === 'rreq') { if (p.method === 'plan:review') { this.state('waiting', 'Der Plan wartet auf deine Freigabe'); sfx.alert(); const el = planReview(p.data, (r) => { S.rendererReply(p.reqId, r); this.state('thinking'); }); (c.turn || c.begin()).el.append(el); c.down(true); this.planEl = el; } else S.rendererReply(p.reqId, null); return; }
    if (ch === 'killswitch') return this.halted(p.halted);
    if (ch === 'compact') { body.classList.toggle('compact', p); this.layout(); return; }
    if (ch === 'stt') return this.voice.windowsEvent(p);
  }
  brainState(p) {
    if (p.state === 'loading' || p.state === 'retry') { this.loading = true; this.asleep = false; if (!this.busy) this.state('loading', `${p.name} wird in den Speicher geladen`); else $('#stateLine').textContent = `${p.name} wird in den Speicher geladen`; }
    else { const was = this.loading; this.loading = false; if (p.state === 'ready') { this.ctxMax = p.ctx; } if (p.state === 'sleeping') this.asleep = true; if (p.state === 'warm') this.asleep = false; if (p.state === 'error') toast(p.error, 'err'); if (p.state === 'crashed') toast('Das Gehirn wurde neu gestartet.', 'warn'); if (p.state === 'selected') this.brain = { ...this.brain, ...p }; if (was || ['sleeping', 'stopped', 'selected'].includes(p.state)) this.rest(); if (p.state !== 'warm') S.brain().then((i) => { this.brainInfo = i; this.brain = i.status; this.led(); }).catch(() => {}); }
    this.led();
  }
  agent(e) {
    this.code.agent(e);
    const c = this.chat; switch (e.type) {
      case 'turn_start': this.setBusy(true); if (e.auto) { c.finish(); } this.layout(); this.state('thinking'); break;
      case 'assistant_start': if (!c.turn) c.begin(e.modelName); if (!c.turn.work && !c.turn.text) c.dots(true); this.being.pulse(); break;
      case 'prompt_progress': { const l = Math.max(0, e.total - (e.cached || 0)), d = Math.max(0, e.done - (e.cached || 0)); if (l > 400) { this.state('reading', `${num(d)} von ${num(l)} Tokens`); this.bar(l ? d / l : 0); } break; }
      case 'thinking': this.bar(null); if (this.cur !== 'thinking') this.state('thinking'); c.thinking(e.delta); if (Math.random() < 0.05) this.being.pulse(); break;
      case 'text': this.bar(null); if (this.cur !== 'speaking') this.state('speaking'); c.text(e.delta); this.voice.feed(e.delta); if (Math.random() < 0.06) this.being.pulse(); break;
      case 'tool_pending': this.bar(null); this.voice.flush(); c.pending(e.toolId, e.name); this.work(e.name, {}); break;
      case 'tool_input': { const o = c.input(e.toolId, e.name, e.preview); if (o.buf) $('#stateLine').textContent = `${plain(sentence(e.name, o.input))}, ${num(o.buf.split('\n').length)} Zeilen`; if (Math.random() < 0.04) this.being.pulse(); break; }
      case 'tool_start': { const o = c.start(e.toolId, e.name, e.input); this.work(e.name, o.input); this.being.pulse([0, 0, 0]); break; }
      case 'tool_progress': c.progress(e.toolId, e); if (e.message) $('#stateLine').textContent = e.message; break;
      case 'tool_end': c.end(e.toolId, e); this.being.pulse(); if (e.ok && ['model3d', 'design'].includes(e.display && e.display.type)) sfx.done(); if (e.ok && e.display && e.display.type === 'build') { sfx.success(); this.being.burst(); } if (e.display && e.display.type === 'project') this.init.activeProject = e.display.project; break;
      case 'assistant_end': c.endText(); this.voice.flush(); if (e.stopReason === 'tool_calls') c.dots(true); break;
      case 'assistant_discard': c.discard(); this.voice.hush(); break;
      case 'state': if (e.state === 'checking') this.state('checking', 'Schaut nach, ob wirklich alles erledigt ist'); else if (e.state === 'thinking') { if (this.cur !== 'reading') this.state('thinking'); } break;
      case 'notice': if (e.level === 'warn' || e.level === 'error') toast(e.text, e.level === 'error' ? 'err' : 'warn'); else $('#stateLine').textContent = e.text; break;
      case 'usage': this.usage = e; if (e.contextTokens) this.ctxTokens = e.contextTokens; if (e.ctx) this.ctxMax = e.ctx; this.stats(); break;
      case 'changes': this.late = e; break;
      case 'turn_end': this.code.dropCard(); this.bar(null); this.voice.flush(); c.finish(); if (this.late) { c.changes(this.late); this.late = null; } if (this.planEl) { this.planEl.remove(); this.planEl = null; } this.setBusy(false); if (!e.ok) { this.voice.hush(); c.sys(e.error, !e.cancelled); if (!e.cancelled) { sfx.error(); this.state('error', e.error); setTimeout(() => this.rest(), 4200); } else this.rest(); if (e.code === 'NO_BRAIN') this.setup(); } else { sfx.done(); this.rest(); } this.code.ready(); break;
    }
  }
  work(name, input) { this.state('working', plain(sentence(name, input))); const f = formOf(name); if (f) this.form(f); else this.form('brain'); }
  setBusy(b) { this.busy = b; $('#hereticBox input').disabled = b || !!this.dl; body.classList.toggle('busy', b); $('#sendBtn').title = b ? 'Abbrechen (Esc)' : 'Senden'; }
  halted(on) { this.haltedNow = on; body.classList.toggle('halted', on); $('#killText').textContent = on ? 'Wieder freigeben' : 'Not-Aus'; if (on) { this.code.dropCard(); $('#ask').replaceChildren(); this.voice.hush(); this.voice.stop(); this.state('halted', 'Alles ist gestoppt. Soul tut nichts, bis du es freigibst.'); } else { this.cur = null; this.rest(); } }

  /** A finished mail before it is sent: everything can still be changed here. */
  async confirmMail(r) {
    const before = [this.cur, $('#stateLine').textContent]; this.state('waiting', r.title); sfx.alert(); const box = h('<div class="mailform"></div>'), f = {};
    for (const [k, label] of [['to', 'An'], ['subject', 'Betreff']]) { const i = h('<input type="text">'); i.value = r.form[k] || ''; f[k] = i; const l = h(`<label class="field"><span>${label}</span></label>`); l.append(i); box.append(l); }
    const t = h('<textarea class="in" aria-label="Text der E-Mail"></textarea>'); t.value = r.form.text || ''; t.rows = Math.max(7, Math.min(16, t.value.split('\n').length + Math.ceil(t.value.length / 90) + 1)); f.text = t; box.append(t);
    const v = await ask({ title: r.title, text: r.actor ? `Der Agent „${r.actor}“ möchte sie senden.` : 'Du kannst alles noch ändern. Gesendet wird erst, wenn du auf Senden klickst.', detail: r.detail, extra: box, critical: true, buttons: [{ label: 'Nicht senden', value: false }, { label: 'Senden', cls: 'go', value: () => ({ ok: true, edited: { to: f.to.value, subject: f.subject.value, text: f.text.value } }) }] });
    S.confirmReply(r.id, v || false); if (this.busy) this.state(before[0] || 'thinking', before[1]); else this.rest();
  }

  async confirm(r) {
    if (r.form) return this.confirmMail(r); if (this.code.on && this.code.st.folder && this.busy && !r.actor) { const was = [this.cur, $('#stateLine').textContent]; this.state('waiting', r.title); sfx.alert(); const v = await this.code.confirm(r); S.confirmReply(r.id, v); return this.busy ? this.state(was[0] || 'thinking', was[1]) : this.rest(); }
    const before = [this.cur, $('#stateLine').textContent]; this.state('waiting', r.title); sfx.alert(); let keep = null; if (r.allowRemember) { keep = h('<label class="row" style="border:0;padding:4px 0"><span>In dieser Sitzung nicht mehr fragen</span></label>'); const i = h('<input type="checkbox" class="switch">'); keep.append(i); }
    const v = await ask({ title: r.title, text: [r.actor ? `Der Agent „${r.actor}“ fragt.` : '', r.critical ? 'Das ist ein größerer Eingriff, bitte kurz prüfen.' : ''].filter(Boolean).join(' '), detail: r.detail, extra: keep, critical: r.critical, buttons: [{ label: 'Nicht erlauben', value: false }, { label: 'Erlauben', cls: 'go', value: () => (keep && keep.querySelector('input').checked ? 'remember' : true) }] }); S.confirmReply(r.id, v || false); if (this.busy) this.state(before[0] || 'thinking', before[1]); else this.rest();
  }

  // ---- voice
  makeVoice() {
    this.voice = new Voice({
      settings: () => this.settings, hasLocal: () => !!this.voiceInfo.installed, onError: (t) => toast(t, 'err'), onSpeaking: (on) => { if (!this.busy) on ? this.state('speaking', '') : this.rest(); }, onSpeakLevel: (l) => { this.being.speak = l; },
      onLevel: (l) => { this.being.level = l; $('#meter').style.transform = `scaleX(${l})`; }, onPartial: (t) => { $('#input').placeholder = t || (this.code.on ? 'Was soll Soul programmieren?' : 'Sag oder schreib, was du brauchst'); }, onWake: () => { sfx.wake(); this.being.burst(); }, onText: (t) => this.send(t),
      onMic: (m) => { $('#micBtn').classList.toggle('on', m !== 'off'); $('#micBtn').title = m === 'off' ? 'Mikrofon (Strg+Leertaste)' : m === 'wake' ? `Wartet auf „${this.settings.voice.wakeWordPhrase}“. Klicken zum Ausschalten` : 'Hört zu. Klicken zum Ausschalten'; body.classList.toggle('listening', m === 'active'); m === 'off' ? sfx.micOff() : sfx.micOn(); this.rest(); },
    });
  }
  mic() { if (this.voice.mic !== 'off') return this.voice.stop(); this.voice.hush(); if (this.haltedNow) return toast('Not-Aus ist aktiv.', 'warn'); this.voice.start(this.settings.voice.wakeWord ? 'wake' : 'active').catch(oops); }
  async install(id) { this.dlP = { done: 0, total: 1 }; this.dl = 'Gehirn lädt'; try { await S.installBrain(id); } catch (e) { if (!/abort|angehalten|abgebrochen/i.test(e.message)) oops(e); } this.refreshBrain(); }
  async installVoice() { this.voiceInfo = { ...this.voiceInfo, downloading: true }; try { this.voiceInfo = await S.installVoice(); } catch (e) { this.voiceInfo = await S.voiceStatus(); if (!/abort/i.test(e.message)) oops(e); } if (this.onVoiceDone) this.onVoiceDone(); }

  // ---- first start
  async setup() {
    if (this.setupOpen) return; this.setupOpen = true; const info = await S.brain(true); this.brainInfo = info; const hw = info.hw, g = hw.gpus && (hw.gpus.find((x) => !x.integrated) || hw.gpus[0]);
    const el = h(`<div class="dialog" style="width:min(720px,calc(100vw - 40px))"><h2>Soul läuft ganz auf deinem PC</h2><p>Kein Konto, kein API-Key, keine Kosten. Dafür lädt Soul einmal sein Gehirn herunter. Gefunden: ${num(hw.ramGB)} GB Arbeitsspeicher${g ? ', ' + esc(g.name) : ''}.</p><div class="brains"></div><h3 style="margin:24px 0 10px">Was darf Soul auf diesem PC?</h3><div class="acc"></div><h3 style="margin:24px 0 10px">Stimme</h3><div class="voi"></div><h3 style="margin:24px 0 10px">Wie soll Soul dich nennen?</h3><div style="display:grid;grid-template-columns:1fr 130px;gap:10px"><input type="text" class="nam"><select class="frm"><option value="1">Sie</option><option value="">du</option></select></div><div class="a"><button class="btn go" data-done>Fertig</button></div></div>`);
    const box = $('.brains', el); let all = false; const draw = (i) => { box.innerHTML = ''; const list = cardsOf(i).filter(({ b, twin }) => all || b.id === i.recommended || [b, twin].some((x) => x && (x.installed || (i.download && i.download.id === x.id)))); this.cards = {}; for (const { b, twin } of list) { const c = brainCard(b, i, { twin, act: async (f) => { await f(); redraw(); }, pick: (x) => { this.install(x.id); setTimeout(redraw, 300); } }); this.cards[b.id] = c; if (twin) this.cards[twin.id] = c; box.append(c); } if (!all) { const m = h('<button class="btn sm">Andere Größen zeigen</button>'); m.onclick = () => { all = true; draw(i); }; box.append(m); } }; const redraw = async () => { if (el.isConnected) draw(await S.brain()); };
    this.setupProgress = (p) => { if (!el.isConnected) return; const c = this.cards[p.id]; if (['installed', 'paused', 'error'].includes(p.phase)) redraw(); else if (c && c.prog) c.prog.set(p); }; draw(info); $('.acc', el).append(accessPicker(this)); $('.voi', el).append(voiceBox(this)); $('.nam', el).value = this.settings.persona.address; $('.frm', el).value = this.settings.persona.formal ? '1' : '';
    const wrap = h('<div></div>'); wrap.append(el); $('#ask').append(wrap); $('[data-done]', el).onclick = async () => { await this.set({ persona: { address: $('.nam', el).value.trim(), formal: !!$('.frm', el).value }, ui: { setupDone: true } }); wrap.remove(); this.setupOpen = false; this.setupProgress = null; if (this.chat.empty()) this.hello(); };
  }

  // ---- input
  grow() { const i = $('#input'); i.style.height = 'auto'; i.style.height = Math.min(210, i.scrollHeight) + 'px'; }
  async attach(files) {
    for (const f of files) try {
      if (/^image\/(png|jpe?g|webp|gif|bmp)$/.test(f.type)) { const b = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = b.width * k; c.height = b.height * k; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); const d = c.toDataURL('image/jpeg', 0.9); this.atts.push({ kind: 'image', name: f.name || 'Bild', mediaType: 'image/jpeg', data: d.split(',')[1], url: d }); }
      else { const r = await S.extractFile(f); if (!r.text.trim()) throw new Error(`${f.name}: kein lesbarer Text gefunden.`); if (r.text.length > 240000) toast(`${f.name} ist sehr lang. Ich nehme den Anfang mit. Für ganze Bücher ist „Wissen“ besser.`, 'warn'); this.atts.push({ kind: 'text', name: r.name, text: r.text.slice(0, 240000) }); }
    } catch (e) { oops(e); } this.drawAtts();
  }
  drawAtts() { const b = $('#atts'); b.innerHTML = ''; this.atts.forEach((a, i) => { const e = h(`<button class="att" title="Entfernen">${a.url ? `<img src="${a.url}" alt="">` : icon('file')}<span>${esc(a.name)}</span></button>`); e.onclick = () => { this.atts.splice(i, 1); this.drawAtts(); }; b.append(e); }); }
  setPlan(on) { this.plan = on; $('#planBtn').classList.toggle('on', on); this.stats(); }
  async send(text) {
    text = (text ?? $('#input').value).trim(); if (!text && !this.atts.length) return; if (this.code.on) return this.code.send(text); if (this.busy) { toast('Soul arbeitet noch. Mit Esc abbrechen.'); return; } if (this.haltedNow) return toast('Not-Aus ist aktiv. Erst oben rechts wieder freigeben.', 'warn');
    if (/^\/(neu|new)$/i.test(text)) { $('#input').value = ''; this.grow(); return this.newChat(); } let plan = this.plan; const m = /^\/plan\s+([\s\S]+)/i.exec(text); if (m) { plan = true; text = m[1]; } if (/^\/init$/i.test(text)) text = 'Sieh dir das offene Projekt gründlich an und schreibe eine SOUL.md mit Aufbau, Befehlen und wichtigen Regeln, damit du später sofort weiterarbeiten kannst.';
    const atts = this.atts; this.atts = []; this.drawAtts(); $('#input').value = ''; this.grow(); this.voice.hush(); if ($('.hello')) this.chat.reset(); this.chat.finish(); this.chat.user(text, atts); this.setBusy(true); this.layout(); this.state('thinking'); this.chat.begin(this.brain.name); this.chat.dots(true); sfx.send(); this.being.burst(); if (this.sheets.cur && innerWidth < 1180) this.sheet(null);
    try { await S.send(text, atts.map(({ url, ...a }) => a), { planMode: plan }); if (plan) this.setPlan(false); } catch (e) { this.chat.finish(); this.setBusy(false); this.chat.sys(e.message, true); this.rest(); }
  }
  wire() {
    const i = $('#input'); i.oninput = () => this.grow(); i.onkeydown = (e) => { if (this.code.inputKey(e)) return; if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.send(); } }; $('#sendBtn').onclick = () => (this.busy && !(this.code.on && i.value.trim()) ? S.cancel() : this.send()); $('#micBtn').onclick = () => this.mic(); $('#planBtn').onclick = () => this.setPlan(!this.plan); $('#attachBtn').onclick = () => $('#fileInput').click(); $('#hereticBox input').onchange = (e) => this.heretic(e.target.checked); $('#fileInput').onchange = (e) => { this.attach([...e.target.files]); e.target.value = ''; }; $('#brainBtn').onclick = () => this.sheet(this.sheets.cur === 'brain' ? null : 'brain'); $('#killBtn').onclick = () => S.killSwitch(!this.haltedNow).catch(oops);
    addEventListener('keydown', (e) => { if (e.key === 'Escape') { if ($('#ask').children.length) return; if (this.voice.speaking) this.voice.hush(); if (this.busy) S.cancel(); else if (this.sheets.cur) this.sheet(null); } if (e.ctrlKey && e.code === 'Space') { e.preventDefault(); this.mic(); } if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); this.newChat(); } if (e.ctrlKey && /^[1-9]$/.test(e.key)) { const s = SHEETS[+e.key - 1]; if (s) this.sheet(this.sheets.cur === s[0] ? null : s[0]); } });
    addEventListener('resize', () => (this.sheets.cur ? this.sheet(this.sheets.cur) : this.layout())); addEventListener('dragover', (e) => e.preventDefault()); addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) this.attach([...e.dataTransfer.files]); }); addEventListener('paste', (e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); this.attach(f); } });
  }
}
const app = window.app = new App(); app.boot().catch((e) => { console.error(e); body.classList.remove('booting'); $('#intro').remove(); oops(e); });
