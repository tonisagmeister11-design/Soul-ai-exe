// Settings, model manager, memory, activity log, conversations, projects, confirmations.
import { esc } from './markdown.js';
import { h } from './cards.js';

const CATS = [
  ['files', 'Dateien im Arbeitsordner', 'Projekte anlegen, Dateien lesen und schreiben (Löschen fragt immer)'],
  ['filesOutside', 'Dateien außerhalb des Arbeitsordners', 'Lesen/Schreiben in anderen Ordnern (Schreiben fragt immer)'],
  ['terminal', 'Terminal / PowerShell', 'Builds, Tests, Skripte – Installationen und Systemänderungen fragen immer'],
  ['apps', 'Programme & Browser öffnen', 'VS Code, Blender, Explorer, URLs …'],
  ['input', 'Maus & Tastatur', 'Klicken, Tippen, Fenster wechseln'],
  ['screen', 'Bildschirm erfassen', 'Screenshots zur Analyse an Claude senden'],
  ['web', 'Internetrecherche', 'Websuche & Webseiten lesen (läuft über die Claude API)'],
  ['system', 'Systeminformationen', 'Hardware, Fensterliste'],
  ['imageApi', 'Externe Bildgenerierung', 'OpenAI Images (benötigt OpenAI-Key)'],
  ['blender', 'Blender-Skripte', 'Lokales Blender im Hintergrund ausführen'],
];
const MODES = [['off', 'Aus'], ['ask', 'Fragen'], ['auto', 'Auto']];

function modal(title, { wide = true } = {}) {
  const bd = h(`<div class="backdrop"><div class="modal" ${wide ? '' : 'style="width:min(560px,calc(100vw - 40px))"'}><div class="mh"><h2>${esc(title)}</h2><button class="iconbtn cl" title="Schließen">✕</button></div><div class="mb"></div></div></div>`);
  const close = () => bd.remove();
  bd.querySelector('.cl').onclick = close;
  bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });
  document.body.appendChild(bd);
  const onKey = (e) => { if (e.key === 'Escape') { close(); removeEventListener('keydown', onKey); } };
  addEventListener('keydown', onKey);
  return { bd, body: bd.querySelector('.mb'), modal: bd.querySelector('.modal'), close };
}
const field = (label, inner, hint) => `<div class="field"><label>${esc(label)}</label>${inner}${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
const toggle = (id, on) => `<label class="toggle"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></label>`;
const seg = (name, cur, opts) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${v === cur ? 'on' : ''} ${v === 'off' ? 'off' : ''}">${esc(l)}</button>`).join('')}</div>`;
function bindSeg(root, fn) { root.querySelectorAll('.seg').forEach((sg) => sg.querySelectorAll('button').forEach((b) => { b.onclick = () => { sg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); fn(sg.dataset.seg, b.dataset.v); }; })); }
const fmtDate = (t) => new Date(t).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

export function openPanel(name, ctx, tab) {
  if (name === 'settings') return settingsPanel(ctx, tab);
  if (name === 'memory') return memoryPanel(ctx);
  if (name === 'activity') return activityPanel(ctx);
  if (name === 'conversations') return conversationsPanel(ctx);
  if (name === 'projects') return projectsPanel(ctx);
}

// ---------------------------------------------------------------- settings
function settingsPanel(ctx, startTab = 'general') {
  const { S, toast } = ctx;
  const m = modal('EINSTELLUNGEN');
  const tabs = [['general', 'Allgemein'], ['claude', 'Claude & Modelle'], ['voice', 'Stimme & Sprache'], ['perms', 'Berechtigungen'], ['services', 'Dienste'], ['display', 'Darstellung'], ['about', 'Über']];
  const tabBar = h(`<div class="tabs">${tabs.map(([k, l]) => `<button data-t="${k}">${l}</button>`).join('')}</div>`);
  m.modal.insertBefore(tabBar, m.body);
  const save = async (patch) => { S.settings = await window.soul.updateSettings(patch); };
  const show = async (t) => {
    tabBar.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    const st = S.settings; const b = m.body; b.innerHTML = '';
    if (t === 'general') {
      b.innerHTML = `<div class="form">
        <div class="row2">${field('Anrede', `<input type="text" id="addr" value="${esc(st.persona.address)}" placeholder="z. B. Master">`, 'So spricht SOUL Sie an. Leer = keine Anrede.')}
        ${field('Höflichkeitsform', `<div class="inline">${toggle('formal', st.persona.formal)}<span class="hint">Siezen</span></div>`)}</div>
        ${field('Persönlichkeit', `<textarea id="pers" rows="5">${esc(st.persona.personality)}</textarea>`, 'Gilt für neue Gespräche (Systemanweisung bleibt pro Gespräch stabil – das spart Kosten durch Prompt-Caching).')}
        ${field('Arbeitsordner (SOUL-Projekte)', `<div class="inline"><input type="text" id="ws" value="${esc(st.workspaceDir)}" style="flex:1"><button class="btn sm" id="pickWs">Auswählen</button></div>`, 'Hier legt SOUL Projekte, Modelle und Designs an.')}
      </div>`;
      b.querySelector('#addr').onchange = (e) => save({ persona: { address: e.target.value.trim() } });
      b.querySelector('#formal').onchange = (e) => save({ persona: { formal: e.target.checked } });
      b.querySelector('#pers').onchange = (e) => save({ persona: { personality: e.target.value } });
      b.querySelector('#ws').onchange = (e) => save({ workspaceDir: e.target.value.trim() }).catch((x) => toast(x.message, 'err'));
      b.querySelector('#pickWs').onclick = async () => { const d = await window.soul.pickFolder(); if (d) { b.querySelector('#ws').value = d; save({ workspaceDir: d }); } };
    }
    if (t === 'claude') {
      const sec = await window.soul.secretStatus(); S.secrets = sec;
      b.innerHTML = `<div class="form">
        ${field('Claude API Key (Anthropic)', `<div class="inline"><input type="password" id="key" placeholder="${sec.anthropic ? '•••••••••• gespeichert' : 'sk-ant-…'}" style="flex:1" autocomplete="off"><button class="btn sm primary" id="saveKey">Speichern</button>${sec.anthropic ? '<button class="btn sm danger" id="delKey">Löschen</button>' : ''}</div>`,
          `Erhältlich unter console.anthropic.com. Der Schlüssel wird mit der Windows-Datenschutz-API (DPAPI) verschlüsselt im Benutzerprofil gespeichert – nie im Programmcode. ${sec.encryption ? '' : '<b style="color:var(--warn)">Verschlüsselung nicht verfügbar: der Key gilt nur für diese Sitzung.</b>'}`)}
        <div class="inline"><button class="btn sm" id="test">Verbindung testen</button><span class="status-line" id="testRes"></span></div>
        <div class="row2">
          ${field('Standardmodell', `<select id="defModel">${S.models.map((x) => `<option value="${x.id}" ${x.id === st.claude.defaultModel ? 'selected' : ''} ${x.available === false ? 'disabled' : ''}>${esc(x.name)}${x.available === false ? ' (nicht verfügbar)' : ''}</option>`).join('')}</select>`, 'Wird bei jedem Start und in neuen Gesprächen genutzt, solange kein anderes aktiv gewählt ist.')}
          ${field('Denktiefe (effort)', `<select id="effort">${['low', 'medium', 'high', 'xhigh', 'max'].map((e) => `<option ${e === st.claude.effort ? 'selected' : ''}>${e}</option>`).join('')}</select>`, 'Höher = gründlicher, aber langsamer und teurer.')}
        </div>
        <div class="row2">
          ${field('Gedankengang anzeigen', `<div class="inline">${toggle('thinking', st.claude.showThinking)}<span class="hint">Zusammenfassung von Claudes Überlegungen</span></div>`)}
          ${field('Ausweichmodell bei Ablehnung', `<div class="inline">${toggle('fallbacks', st.claude.useFallbacks)}<span class="hint">Server-seitiger Fallback (Anthropic)</span></div>`)}
        </div>
        ${field('Kontext zusammenfassen ab (Tokens)', `<input type="number" id="compact" value="${st.claude.compactAtTokens}" min="30000" step="10000">`, 'Lange Gespräche werden automatisch zusammengefasst, um Kosten zu begrenzen.')}
        <div><div class="inline" style="justify-content:space-between;margin-bottom:8px"><b style="font:600 11px var(--display);letter-spacing:.2em;color:var(--muted)">MODELLVERWALTUNG</b><button class="btn sm" id="refresh">Liste von Anthropic aktualisieren</button></div>
        <table class="mtable" id="mt"></table></div>
      </div>`;
      const renderTable = () => {
        b.querySelector('#mt').innerHTML = `<tr><th>Modell</th><th>API-ID</th><th>Status</th><th>Preis / 1M Tokens</th><th></th></tr>` + S.models.map((x) => `<tr class="${x.id === S.active ? 'cur' : ''} ${x.available === false ? 'na' : ''}"><td>${esc(x.name)}${x.note ? `<div class="hint" style="font-size:11px;color:var(--dim)">${esc(x.note)}</div>` : ''}</td><td><code>${esc(x.id)}</code></td><td>${x.id === S.active ? '▶ aktiv' : x.available === true ? 'verfügbar' : x.available === false ? 'kein Zugriff' : 'unbekannt'}</td><td>${x.price ? `$${x.price.input} / $${x.price.output}` : '–'}</td><td><button class="btn sm" data-act="${x.id}" ${x.available === false ? 'disabled' : ''}>Aktivieren</button></td></tr>`).join('');
        b.querySelectorAll('[data-act]').forEach((bt) => { bt.onclick = async () => { await ctx.setModel(bt.dataset.act); renderTable(); }; });
      };
      renderTable();
      b.querySelector('#saveKey').onclick = async () => {
        const v = b.querySelector('#key').value.trim(); if (!v) return;
        if (!/^sk-ant-/.test(v)) toast('Hinweis: Anthropic-Keys beginnen normalerweise mit „sk-ant-“.', 'warn');
        const r = await window.soul.setSecret('anthropic', v);
        toast(r.stored === 'encrypted' ? 'API-Key verschlüsselt gespeichert.' : 'API-Key nur für diese Sitzung gespeichert.');
        await ctx.reloadSettings(); show('claude'); testConn();
      };
      const del = b.querySelector('#delKey'); if (del) del.onclick = async () => { await window.soul.setSecret('anthropic', ''); toast('API-Key gelöscht.'); await ctx.reloadSettings(); show('claude'); };
      const testConn = async () => {
        const res = b.querySelector('#testRes'); if (!res) return; res.className = 'status-line'; res.textContent = 'teste …';
        try { const r = await window.soul.testClaude(); res.className = 'status-line ok'; res.textContent = `✓ Verbunden · ${r.models} Modelle verfügbar · ${r.latencyMs} ms`; S.apiOk = true; const l = await window.soul.listModels(); S.models = l.models; renderTable(); ctx.updateHud(); document.querySelector('#apiDot').className = 'dot ok'; document.querySelector('#apiText').textContent = 'CLAUDE ONLINE'; }
        catch (e) { res.className = 'status-line err'; res.textContent = '✗ ' + e.message; }
      };
      b.querySelector('#test').onclick = testConn;
      b.querySelector('#refresh').onclick = async () => { try { const r = await window.soul.refreshModels(); S.models = r.models; renderTable(); toast('Modellliste aktualisiert.'); } catch (e) { toast(e.message, 'err'); } };
      b.querySelector('#defModel').onchange = async (e) => { await save({ claude: { defaultModel: e.target.value } }); toast('Standardmodell: ' + e.target.selectedOptions[0].text); };
      b.querySelector('#effort').onchange = (e) => save({ claude: { effort: e.target.value } });
      b.querySelector('#thinking').onchange = (e) => save({ claude: { showThinking: e.target.checked } });
      b.querySelector('#fallbacks').onchange = (e) => save({ claude: { useFallbacks: e.target.checked } });
      b.querySelector('#compact').onchange = (e) => save({ claude: { compactAtTokens: Math.max(30000, +e.target.value || 180000) } });
    }
    if (t === 'voice') {
      const v = st.voice; const voices = ctx.voice.listVoices();
      b.innerHTML = `<div class="form">
        <div class="row2">${field('Antworten vorlesen', `<div class="inline">${toggle('auto', v.autoSpeak)}<span class="hint">Sprachausgabe für alle Antworten</span></div>`)}
        ${field('Stimme – Anbieter', seg('ttsProvider', v.ttsProvider, [['system', 'Windows-Stimmen'], ['openai', 'OpenAI (natürlich)']]), 'OpenAI-Stimmen klingen deutlich natürlicher, benötigen aber einen OpenAI-Key (Dienste).')}</div>
        <div class="row2">${field('Windows-Stimme', `<select id="vname"><option value="">Automatisch (beste deutsche Stimme)</option>${voices.map((x) => `<option value="${esc(x.name)}" ${x.name === v.voiceName ? 'selected' : ''}>${esc(x.name)} (${esc(x.lang)})</option>`).join('')}</select>`, 'Tipp: Unter Windows → Einstellungen → Zeit & Sprache → Sprache können weitere (natürliche) Stimmen installiert werden.')}
        ${field('OpenAI-Stimme', `<div class="inline"><select id="ovoice">${['onyx', 'ash', 'echo', 'sage', 'alloy', 'ballad', 'coral', 'fable', 'nova', 'shimmer', 'verse'].map((x) => `<option ${x === v.openaiTtsVoice ? 'selected' : ''}>${x}</option>`).join('')}</select><input type="text" id="otts" value="${esc(v.openaiTtsModel)}" style="width:160px" title="TTS-Modell"></div>`, '„onyx“ ist tief und ruhig.')}</div>
        <div class="row2">${field('Geschwindigkeit: ' + v.rate.toFixed(2), `<input type="range" id="rate" min="0.6" max="1.6" step="0.05" value="${v.rate}">`)}
        ${field('Tonhöhe: ' + v.pitch.toFixed(2), `<input type="range" id="pitch" min="0.3" max="1.5" step="0.05" value="${v.pitch}">`, 'Nur Windows-Stimmen. Niedriger = tiefer.')}</div>
        <div class="row2">${field('Lautstärke: ' + Math.round(v.volume * 100) + '%', `<input type="range" id="vol" min="0" max="1" step="0.05" value="${v.volume}">`)}
        ${field('Test', `<button class="btn sm" id="testVoice">Stimme testen</button>`)}</div>
        <hr style="border:0;border-top:1px solid var(--line);width:100%">
        <div class="row2">${field('Spracherkennung', seg('sttProvider', v.sttProvider, [['windows', 'Windows (offline)'], ['whisper', 'Whisper (OpenAI)']]), 'Windows-Erkennung läuft lokal, braucht aber das Sprachpaket mit Spracherkennung. Whisper ist deutlich genauer (OpenAI-Key nötig).')}
        ${field('Sprache', `<select id="lang">${[['de-DE', 'Deutsch'], ['en-US', 'Englisch (US)'], ['en-GB', 'Englisch (UK)'], ['fr-FR', 'Französisch'], ['es-ES', 'Spanisch']].map(([k, l]) => `<option value="${k}" ${k === v.sttLanguage ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}</div>
        <div class="row2">${field('Wake-Word', `<div class="inline">${toggle('wake', v.wakeWord)}<input type="text" id="wakeP" value="${esc(v.wakeWordPhrase)}" style="width:140px"></div>`, 'Wenn aktiv, hört SOUL nach Einschalten des Mikrofons dauerhaft auf das Wort (Mikrofon-Anzeige bleibt sichtbar).')}
        ${field('Gesprächsmodus', `<div class="inline">${toggle('cont', v.continuous)}<span class="hint">Mikrofon bleibt nach jeder Antwort an</span></div>`)}</div>
        ${field('Pausenerkennung (ms Stille bis Senden): ' + v.silenceMs, `<input type="range" id="sil" min="600" max="3000" step="100" value="${v.silenceMs}">`)}
        <div class="hint">Das Mikrofon wird ausschließlich aktiv, wenn Sie den Mikrofon-Knopf drücken (oder Strg+Leertaste). Ein roter Hinweis zeigt jederzeit, dass es aktiv ist.</div>
      </div>`;
      const sv = (patch) => save({ voice: patch });
      b.querySelector('#auto').onchange = (e) => sv({ autoSpeak: e.target.checked });
      b.querySelector('#vname').onchange = (e) => sv({ voiceName: e.target.value });
      b.querySelector('#ovoice').onchange = (e) => sv({ openaiTtsVoice: e.target.value });
      b.querySelector('#otts').onchange = (e) => sv({ openaiTtsModel: e.target.value.trim() });
      const rng = (id, key, fmt) => { const el = b.querySelector('#' + id); el.oninput = () => { el.previousElementSibling.textContent = fmt(+el.value); }; el.onchange = () => sv({ [key]: +el.value }); };
      rng('rate', 'rate', (x) => 'Geschwindigkeit: ' + x.toFixed(2)); rng('pitch', 'pitch', (x) => 'Tonhöhe: ' + x.toFixed(2)); rng('vol', 'volume', (x) => 'Lautstärke: ' + Math.round(x * 100) + '%'); rng('sil', 'silenceMs', (x) => 'Pausenerkennung (ms Stille bis Senden): ' + x);
      b.querySelector('#lang').onchange = (e) => sv({ sttLanguage: e.target.value });
      b.querySelector('#wake').onchange = (e) => sv({ wakeWord: e.target.checked });
      b.querySelector('#wakeP').onchange = (e) => sv({ wakeWordPhrase: e.target.value.trim().toLowerCase() || 'soul' });
      b.querySelector('#cont').onchange = (e) => sv({ continuous: e.target.checked });
      b.querySelector('#testVoice').onclick = () => { ctx.voice.stopSpeaking(); const was = S.settings.voice.autoSpeak; S.settings.voice.autoSpeak = true; ctx.voice.say(`Guten Tag${S.settings.persona.address ? ', ' + S.settings.persona.address : ''}. Alle Systeme sind einsatzbereit. Was können wir heute entwickeln?`); S.settings.voice.autoSpeak = was; };
      bindSeg(b, (k, val) => sv({ [k]: val }));
    }
    if (t === 'perms') {
      b.innerHTML = `<div class="hint" style="margin-bottom:10px">„Auto“: SOUL handelt selbstständig. „Fragen“: SOUL bittet vor jeder Aktion um Erlaubnis. Installationen, Löschungen, Systemänderungen und kritische Befehle erfordern <b>immer</b> Ihre Bestätigung. Geschützte Systemordner und Zugangsdaten (Passwörter, SSH-Keys, Browserprofile) sind gesperrt.</div>
        ${CATS.map(([k, l, d]) => `<div class="permrow"><div><div class="pl">${esc(l)}</div><div class="pd">${esc(d)}</div></div>${seg(k, st.permissions[k], MODES)}</div>`).join('')}
        <div class="field" style="margin-top:16px"><label>Zusätzlich freigegebene Ordner</label><div class="list" id="dirs"></div><div class="inline" style="margin-top:8px"><button class="btn sm" id="addDir">Ordner hinzufügen</button><button class="btn sm ghost" id="resetGrants">„Für diese Sitzung erlaubt“ zurücksetzen</button></div></div>`;
      bindSeg(b, (k, v) => save({ permissions: { [k]: v } }));
      const renderDirs = () => { const box = b.querySelector('#dirs'); box.innerHTML = [st.workspaceDir, ...(S.settings.allowedDirs || [])].map((d, i) => `<div class="it"><div>${esc(d)}<div class="m">${i === 0 ? 'Arbeitsordner' : 'freigegeben'}</div></div>${i ? `<button class="btn sm danger" data-rm="${i - 1}">Entfernen</button>` : ''}</div>`).join(''); box.querySelectorAll('[data-rm]').forEach((x) => { x.onclick = async () => { const a = [...S.settings.allowedDirs]; a.splice(+x.dataset.rm, 1); await save({ allowedDirs: a }); renderDirs(); }; }); };
      renderDirs();
      b.querySelector('#addDir').onclick = async () => { const d = await window.soul.pickFolder(); if (d) { await save({ allowedDirs: [...(S.settings.allowedDirs || []), d] }); renderDirs(); } };
      b.querySelector('#resetGrants').onclick = async () => { await window.soul.resetGrants(); toast('Sitzungsfreigaben zurückgesetzt.'); };
    }
    if (t === 'services') {
      const sec = await window.soul.secretStatus();
      b.innerHTML = `<div class="form">
        ${field('OpenAI API Key (optional)', `<div class="inline"><input type="password" id="okey" placeholder="${sec.openai ? '•••••••• gespeichert' : 'sk-…'}" style="flex:1" autocomplete="off"><button class="btn sm primary" id="saveO">Speichern</button>${sec.openai ? '<button class="btn sm danger" id="delO">Löschen</button>' : ''}</div>`, 'Wird nur für Whisper-Spracherkennung, natürliche OpenAI-Stimmen und Rasterbild-Generierung genutzt. Verschlüsselt gespeichert (DPAPI).')}
        ${field('Bildmodell', `<input type="text" id="imgModel" value="${esc(st.images.model)}">`, 'Standard: gpt-image-1')}
        ${field('Whisper-Modell', `<input type="text" id="stt" value="${esc(st.voice.openaiSttModel)}">`, 'Standard: whisper-1')}
        <div class="hint">Claude (Anthropic) ist SOULs Intelligenz. Externe Dienste werden nur für Aufgaben genutzt, die Claude selbst nicht ausführt (Audio, Rasterbilder), und nur, wenn Sie hier einen Schlüssel hinterlegen.</div>
      </div>`;
      b.querySelector('#saveO').onclick = async () => { const v = b.querySelector('#okey').value.trim(); if (!v) return; const r = await window.soul.setSecret('openai', v); toast(r.stored === 'encrypted' ? 'OpenAI-Key verschlüsselt gespeichert.' : 'Nur für diese Sitzung gespeichert.'); show('services'); };
      const d = b.querySelector('#delO'); if (d) d.onclick = async () => { await window.soul.setSecret('openai', ''); show('services'); };
      b.querySelector('#imgModel').onchange = (e) => save({ images: { model: e.target.value.trim() } });
      b.querySelector('#stt').onchange = (e) => save({ voice: { openaiSttModel: e.target.value.trim() } });
    }
    if (t === 'display') {
      b.innerHTML = `<div class="form">
        ${field('Reduzierte Animationen', `<div class="inline">${toggle('red', st.ui.reducedMotion)}<span class="hint">Weniger Partikel, kein Bloom – schont schwächere Laptops (Neustart empfohlen)</span></div>`)}
        ${field('Cinematische Startanimation', `<div class="inline">${toggle('intro', st.ui.introEnabled)}<span class="hint">Jederzeit mit Esc/Leertaste überspringbar</span></div>`)}
        ${field('Soundeffekte', `<div class="inline">${toggle('snd', st.ui.introSound)}<span class="hint">Dezente Interface-Klänge</span></div>`)}
      </div>`;
      b.querySelector('#red').onchange = async (e) => { await save({ ui: { reducedMotion: e.target.checked } }); document.body.classList.toggle('reduced', e.target.checked); };
      b.querySelector('#intro').onchange = (e) => save({ ui: { introEnabled: e.target.checked } });
      b.querySelector('#snd').onchange = (e) => { save({ ui: { introSound: e.target.checked } }); ctx.setSfx(e.target.checked); };
    }
    if (t === 'about') {
      b.innerHTML = `<div class="form"><div><b style="font:900 18px var(--display);letter-spacing:.3em">SOUL AI</b><div class="hint">Persönlicher KI-Desktop-Assistent · Intelligenz: Claude von Anthropic</div></div>
        <div class="hint">Tastenkürzel: <b>Strg+Alt+Q</b> Not-Aus (global) · <b>Strg+Leertaste</b> Mikrofon · <b>Esc</b> Sprachausgabe stoppen · <b>/model &lt;Name&gt;</b> Modell wechseln · <b>/neu</b> neues Gespräch</div>
        <div class="hint">Alle Daten (Einstellungen, verschlüsselte Schlüssel, Gedächtnis, Gespräche, Aktivitätsprotokoll) liegen lokal in Ihrem Windows-Benutzerprofil (%APPDATA%\\SOUL AI). Projekte liegen im Arbeitsordner.</div></div>`;
    }
  };
  tabBar.querySelectorAll('button').forEach((bt) => { bt.onclick = () => show(bt.dataset.t); });
  show(startTab || 'general');
  const prevClose = m.close; m.close = () => { prevClose(); ctx.reloadSettings(); };
  m.bd.querySelector('.cl').onclick = m.close;
}

// ---------------------------------------------------------------- model menu
export async function openModelMenu(anchor, ctx) {
  document.querySelector('.menu')?.remove();
  const { S } = ctx;
  const r = anchor.getBoundingClientRect();
  const menu = h(`<div class="menu" style="top:${r.bottom + 6}px;right:${innerWidth - r.right}px"><div class="hdr"><span>CLAUDE-MODELL</span><button class="btn sm ghost" id="mm">Verwalten</button></div></div>`);
  const items = S.models.filter((x) => x.available !== false);
  for (const x of items) {
    const it = h(`<div class="mi ${x.id === S.active ? 'cur' : ''}"><span class="n">${x.id === S.active ? '▶ ' : ''}${esc(x.name)}</span><span class="p">${x.price ? `$${x.price.input}/$${x.price.output}` : ''}</span>${x.note ? `<span class="d">${esc(x.note)}${x.id === S.settings.claude.defaultModel ? ' · Standard' : ''}</span>` : x.id === S.settings.claude.defaultModel ? '<span class="d">Standard</span>' : ''}</div>`);
    it.onclick = () => { menu.remove(); if (x.id !== S.active) ctx.setModel(x.id); };
    it.oncontextmenu = (e) => { e.preventDefault(); menu.remove(); ctx.setModel(x.id, true); };
    menu.appendChild(it);
  }
  menu.appendChild(h(`<div class="sep"></div>`));
  menu.appendChild(h(`<div class="hdr" style="letter-spacing:0;font:11px var(--font)">Preise in USD pro 1 Mio. Input/Output-Tokens · Rechtsklick = als Standard</div>`));
  document.body.appendChild(menu);
  menu.querySelector('#mm').onclick = () => { menu.remove(); openPanel('settings', ctx, 'claude'); };
  setTimeout(() => addEventListener('mousedown', function off(e) { if (!menu.contains(e.target)) { menu.remove(); removeEventListener('mousedown', off); } }), 0);
}

// ---------------------------------------------------------------- confirm
export function openConfirm(req, reply) {
  const bd = h(`<div class="backdrop" style="z-index:85"><div class="modal confirm"><div class="mh"><h2>BESTÄTIGUNG ERFORDERLICH</h2></div><div class="mb">
    <span class="crit ${req.critical ? 'hard' : ''}">${req.critical ? 'KRITISCHE AKTION' : esc(req.categoryLabel || 'BERECHTIGUNG')}</span>
    <div style="font-size:15px;margin-bottom:10px">${esc(req.title || '')}</div>${req.detail ? `<pre>${esc(req.detail)}</pre>` : ''}
    <div class="hint" style="font-size:12px;color:var(--dim);margin-top:10px">SOUL führt diese Aktion nur nach Ihrer Zustimmung aus. Jede Entscheidung wird im Aktivitätsprotokoll festgehalten.</div></div>
    <div class="mf"><button class="btn danger" data-a="no">Ablehnen</button>${req.allowRemember ? '<button class="btn" data-a="remember">Für diese Sitzung erlauben</button>' : ''}<button class="btn primary" data-a="yes">${req.critical ? 'Ausführen' : 'Einmal erlauben'}</button></div></div></div>`);
  const done = (a) => { bd.remove(); reply(a === 'yes' ? true : a === 'remember' ? 'remember' : false); };
  bd.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => done(b.dataset.a); });
  document.body.appendChild(bd);
  bd.querySelector('[data-a="no"]').focus();
}

// ---------------------------------------------------------------- memory
async function memoryPanel(ctx) {
  const m = modal('GEDÄCHTNIS');
  m.body.innerHTML = `<div class="inline" style="margin-bottom:12px"><input type="text" id="q" placeholder="Durchsuchen …" style="flex:1;padding:8px 10px;border-radius:9px;border:1px solid var(--line-strong);background:rgba(2,8,16,.7)"><button class="btn sm primary" id="add">+ Erinnerung</button><button class="btn sm danger" id="clr">Alles löschen</button></div><div class="list" id="ml"></div>`;
  let items = await window.soul.memoryList();
  const render = () => {
    const q = m.body.querySelector('#q').value.toLowerCase();
    const list = m.body.querySelector('#ml');
    const f = items.filter((x) => !q || (x.content + ' ' + (x.tags || []).join(' ')).toLowerCase().includes(q));
    list.innerHTML = f.length ? '' : '<div class="hint">Keine Erinnerungen. SOUL speichert wichtige Informationen automatisch oder Sie fügen sie hier hinzu.</div>';
    for (const x of f) {
      const it = h(`<div class="it"><div><textarea></textarea><div class="m">${esc(x.type)}${x.project ? ' · ' + esc(x.project) : ''}${x.pinned ? ' · 📌 immer aktiv' : ''} · ${fmtDate(x.updated)} · ${esc(x.id)}</div></div><div class="inline" style="flex-direction:column"><button class="btn sm" data-p>${x.pinned ? 'Lösen' : 'Anheften'}</button><button class="btn sm danger" data-d>Löschen</button></div></div>`);
      const ta = it.querySelector('textarea'); ta.value = x.content;
      ta.onchange = async () => { await window.soul.memoryUpdate(x.id, { content: ta.value }); ctx.toast('Gespeichert'); };
      it.querySelector('[data-d]').onclick = async () => { await window.soul.memoryDelete(x.id); items = items.filter((y) => y.id !== x.id); render(); };
      it.querySelector('[data-p]').onclick = async () => { const u = await window.soul.memoryUpdate(x.id, { pinned: !x.pinned }); Object.assign(x, u); render(); };
      list.appendChild(it);
    }
  };
  m.body.querySelector('#q').oninput = render;
  m.body.querySelector('#add').onclick = () => {
    if (m.body.querySelector('#newMem')) return;
    const box = h(`<div class="it" id="newMem"><div><textarea placeholder="Neue Erinnerung, z. B. „Ich programmiere Minecraft-Plugins mit Java 21 und Paper.“"></textarea></div><div class="inline" style="flex-direction:column"><button class="btn sm primary">Speichern</button><button class="btn sm ghost">Abbrechen</button></div></div>`);
    const [ok, cancel] = box.querySelectorAll('button');
    cancel.onclick = () => box.remove();
    ok.onclick = async () => { const c = box.querySelector('textarea').value.trim(); if (!c) return; await window.soul.memoryAdd({ content: c, type: 'note' }); items = await window.soul.memoryList(); box.remove(); render(); };
    m.body.querySelector('#ml').before(box); box.querySelector('textarea').focus();
  };
  m.body.querySelector('#clr').onclick = async () => { if (confirm('Wirklich das gesamte Gedächtnis löschen? Das kann nicht rückgängig gemacht werden.')) { await window.soul.memoryClear(); items = []; render(); } };
  render();
}

// ---------------------------------------------------------------- activity
async function activityPanel(ctx) {
  const m = modal('AKTIVITÄTSPROTOKOLL');
  const load = async () => {
    const log = await window.soul.activity();
    m.body.innerHTML = `<div class="inline" style="margin-bottom:10px"><span class="hint" style="flex:1">Jede tatsächliche Aktion von SOUL auf Ihrem PC wird hier lückenlos protokolliert.</span><button class="btn sm" id="rl">Aktualisieren</button><button class="btn sm danger" id="cl">Protokoll leeren</button></div><div class="log">${log.map((l) => `<div class="l ${l.approved === false || l.ok === false ? 'deny' : ''}"><span class="t">${esc(new Date(l.ts).toLocaleString('de-DE'))}</span><span class="y">${esc(l.type)}${l.tool ? ':' + esc(l.tool) : ''}</span><span class="d">${esc(describe(l))}</span></div>`).join('') || '<div class="hint">Noch keine Aktivitäten.</div>'}</div>`;
    m.body.querySelector('#rl').onclick = load;
    m.body.querySelector('#cl').onclick = async () => { if (confirm('Protokoll leeren?')) { await window.soul.clearActivity(); load(); } };
  };
  const describe = (l) => { const { ts, type, ...rest } = l; return Object.entries(rest).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join('  '); };
  load();
}

// ---------------------------------------------------------------- conversations
async function conversationsPanel(ctx) {
  const m = modal('GESPRÄCHE');
  const load = async () => {
    const list = await window.soul.conversations();
    m.body.innerHTML = `<div class="inline" style="margin-bottom:12px"><button class="btn sm primary" id="nw">+ Neues Gespräch</button></div><div class="list">${list.map((c) => `<div class="it ${ctx.S.conv && c.id === ctx.S.conv.id ? 'cur' : ''}"><div><div>${esc(c.title)}</div><div class="m">${fmtDate(c.updated)} · ${c.turns} Nachrichten</div></div><div class="inline"><button class="btn sm" data-o="${c.id}">Öffnen</button><button class="btn sm danger" data-d="${c.id}">Löschen</button></div></div>`).join('') || '<div class="hint">Noch keine Gespräche.</div>'}</div>`;
    m.body.querySelector('#nw').onclick = () => { m.close(); ctx.newConversation(); };
    m.body.querySelectorAll('[data-o]').forEach((b) => { b.onclick = async () => { try { const c = await window.soul.loadConversation(b.dataset.o); m.close(); ctx.renderConversation(c); } catch (e) { ctx.toast(e.message, 'err'); } }; });
    m.body.querySelectorAll('[data-d]').forEach((b) => { b.onclick = async () => { if (!confirm('Gespräch löschen?')) return; const r = await window.soul.deleteConversation(b.dataset.d); if (ctx.S.conv && b.dataset.d === ctx.S.conv.id) ctx.renderConversation(r.current); load(); }; });
  };
  load();
}

// ---------------------------------------------------------------- projects
async function projectsPanel(ctx) {
  const m = modal('PROJEKTE');
  const load = async () => {
    const r = await window.soul.projects();
    m.body.innerHTML = `<div class="hint" style="margin-bottom:10px">Alle Projekte, die SOUL angelegt oder geöffnet hat. Sagen Sie z. B. „Öffne mein Projekt Neon Racer“, um daran weiterzuarbeiten.</div><div class="list">${r.items.map((p) => `<div class="it ${r.active && r.active.id === p.id ? 'cur' : ''}"><div><div>${esc(p.name)} <span style="color:var(--dim);font-size:11px">${esc(p.type)}</span></div><div class="m">${esc(p.path)}</div>${p.notes ? `<div class="m">${esc(p.notes)}</div>` : ''}${p.artifacts && p.artifacts.length ? `<div class="m">Ergebnisse: ${p.artifacts.map((a) => esc(a.kind + ': ' + a.name)).join(' · ')}</div>` : ''}</div><div class="inline"><button class="btn sm" data-a="${p.id}">Aktivieren</button><button class="btn sm ghost" data-f="${esc(p.path)}">Ordner</button><button class="btn sm danger" data-r="${p.id}" title="Nur aus der Liste entfernen – Dateien bleiben erhalten">✕</button></div></div>`).join('') || '<div class="hint">Noch keine Projekte.</div>'}</div>`;
    m.body.querySelectorAll('[data-a]').forEach((b) => { b.onclick = async () => { const p = await window.soul.activateProject(b.dataset.a); ctx.S.activeProject = p; ctx.updateHud(); ctx.toast('Aktives Projekt: ' + p.name); load(); }; });
    m.body.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => window.soul.openFile(b.dataset.f).catch((e) => ctx.toast(e.message, 'err')); });
    m.body.querySelectorAll('[data-r]').forEach((b) => { b.onclick = async () => { await window.soul.removeProject(b.dataset.r); load(); }; });
  };
  load();
}
