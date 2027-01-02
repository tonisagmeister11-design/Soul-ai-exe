'use strict';
// The agent loop shared by the main chat and every background agent:
// model turn -> validated tool calls -> results -> next turn, with context budget, loop detection and self-check.
const { chat, EngineError } = require('../brain/client');
const { thinkingBudget, thinkingParams, sampling } = require('../brain/thinking');
const H = require('./history');
const { toolNames, packOf } = require('./toolpacks');
const { review, taskOf } = require('./review');
const { Proof, changes, honest, WRITES } = require('./proof');
const { unsupported, missingFiles } = require('./facts');
const { open: buildingLacks } = require('../minecraft/site');

class Cancelled extends Error { constructor() { super('Abgebrochen'); this.name = 'AbortError'; } }

/**
 * Notes from the program itself look like tool results to the model's chat template. As ordinary user messages they would
 * make the template drop all earlier thoughts, and the engine would have to read the whole task again.
 */
const BEFORE = /(?<!\p{L})(ihm|ihr|ihnen|ihn|darauf|drauf|dazu|davon|damit|dies\p{L}*|nochmal|noch (ein)?mal|gleiche\p{L}*|derselbe\p{L}*|auch|obige\p{L}*|vorhin|eben|wie (gesagt|besprochen)|(erste|zweite|dritte|letzte)[rsnm]?|nummer \d)(?!\p{L})/iu; // leans on what was said before
/** The smallest brains copy what they wrote last. While they write a mail, the earlier ones are therefore left out. */
function withoutMails(messages) {
  const says = (m) => m.role === 'user' && !/^\[(System|Selbstkontrolle)\]/.test(textOf(m.content)), now = messages.findLastIndex(says), gone = new Set(), out = []; let cut = false; const done = () => { if (cut) out.push({ role: 'assistant', content: 'Erledigt.' }); cut = false; };
  const text = now < 0 ? '' : textOf(messages[now].content).replace(/<kontext>[\s\S]*?<\/kontext>/, ''); if (now > 0 && text.trim() && !BEFORE.test(text)) return messages.slice(now); // the request says everything by itself
  messages.forEach((m, i) => { if (i >= now) { done(); return out.push(m); } if (m.role === 'assistant' && (m.tool_calls || []).some((c) => c.function.name === 'mail_send')) { m.tool_calls.forEach((c) => gone.add(c.id)); cut = true; return; } if (m.role === 'tool' && gone.has(m.tool_call_id)) return; if (cut && m.role === 'assistant' && !(m.tool_calls || []).length) return done(); if (cut && says(m)) done(); if (!cut) out.push(m); });
  return out;
}
function asSent(messages) { return messages.map((x) => { if (x.turn === undefined) return x; const { turn, ...m } = x; return m; }).map((m) => (m.role === 'user' && typeof m.content === 'string' && /^\[(System|Selbstkontrolle)\]/.test(m.content) ? { ...m, content: `<tool_response>\n${m.content}\n</tool_response>` } : m)); }
const usable = (t) => !t || !t.available || t.available(); // tools that need a program which is not installed
function toolDefs(registry, packs, allow) {
  const all = new Map(registry.definitions().map((d) => [d.function.name, d]));
  return [...toolNames(packs)].filter((n) => all.has(n) && (!allow || allow.has(n)) && usable(registry.get(n))).map((n) => all.get(n));
}

/** Calls that may well be the same several times, and calls that change nothing more after the third time. */
const FREE = /^(browser_scroll|keyboard|mouse|process_control|agents_status)$/, CIRCLE = /^(window|open|draw|browser_open)$/;
/** Tools whose result is worth a second look. Opening a page or a program is not: there the answer should simply come fast. */
const MAKES = /^(write_file|edit_file|multi_edit|model3d_code|blender_run_script|build_executable)$/;

/** What is still to do: the next open item of the to-do list, or the build of Java code that was written and never built. */
function nextStep(conv) {
  const calls = conv.messages.slice(conv.messages.findLastIndex((m) => m.role === 'user' && !/^\[(System|Selbstkontrolle)\]/.test(String(m.content))) + 1).flatMap((m) => m.tool_calls || []), last = (re) => calls.findLastIndex((c) => re.test(c.function.name + ' ' + c.function.arguments));
  const t = (conv.todos || []).find((x) => x.status === 'in_progress') || (conv.todos || []).find((x) => x.status === 'pending'); if (t) return `„${String(t.content).slice(0, 200)}“. Ist er schon erledigt, hake ihn mit todo_write ab und nimm den danach.`;
  const wrote = last(/^(write_file|edit_file|multi_edit) .*\.java\b/); return wrote >= 0 && last(/^java_build /) < wrote ? 'Baue das Projekt mit java_build und behebe, was dabei gemeldet wird.' : '';
}

/** The tool that the last refused call named as the right one, as long as it has not been used since. A small brain reads „take pixel_image“, agrees and then does something else. */
function advised(conv, has) {
  const m = conv.messages; for (let i = m.length - 1, used = new Set(); i >= 0 && m.length - i < 24; i--) {
    for (const c of m[i].tool_calls || []) used.add(c.function.name); if (m[i].role === 'user' && !/^\[(System|Selbstkontrolle)\]/.test(String(m[i].content))) return null;
    if (m[i].role !== 'tool' || typeof m[i].content !== 'string' || !/^Fehler:|nicht auffällt:/.test(m[i].content)) continue;
    for (const line of m[i].content.split('\n')) { const at = /(?:mit|Nimm(?: dafür)?|Rufe|Benutze) ([a-z]\w*_\w+)/.exec(line); if (at && has(at[1])) return used.has(at[1]) ? null : { tool: at[1], text: line.replace(/^(Fehler:|-)\s*/, '').slice(0, 600) }; }
    return null;
  }
  return null;
}

/**
 * o: { endpoint(), registry, conv {system, messages, packs:Set, usage}, params {temperature, thinking}, signal, sink, makeCtx(call), log(entry),
 *      halted(), inbox() -> string[], allow?:Set, maxSteps, share, selfCheck, speed }
 */
async function runLoop(o) {
  const { registry, conv, sink, signal } = o;
  const recent = []; let nudges = 0, checks = 0, sourced = 0, unwritten = 0, unbuilt = 0, refused = 0, made = 0, blocked = 0, rescued = 0, stopping = false, finalText = '', untrue = 0, unsent = 0, drafted = false, force = ''; const count = new Map(), proof = new Proof();
  for (let step = 0; step < (o.maxSteps || 120); step++) {
    if (signal.aborted) throw new Cancelled();
    if (o.halted && o.halted()) throw new Cancelled();
    const inbox = o.inbox ? o.inbox() : [];
    if (inbox.length) conv.messages.push({ role: 'user', content: inbox.join('\n\n') });
    const ep = await o.endpoint();
    const budget = Math.floor(ep.ctx * (o.share || 0.8));
    const think = thinkingBudget(o.params.thinking, o.speed && o.speed(), ep.fast);
    const maxOut = Math.max(2048, Math.min(think > 8000 ? 40000 : 16384, Math.floor(budget * 0.45)));
    await fitContext(o, ep, budget - maxOut);

    const msgId = 'a' + Date.now().toString(36) + step;
    sink.start({ msgId, step });
    const body = {
      messages: [{ role: 'system', content: conv.system }, ...asSent(o.params.exact && /mini/.test(ep.base || '') ? withoutMails(conv.messages) : conv.messages)],
      tools: toolDefs(registry, conv.packs, o.allow), parallel_tool_calls: true,
      ...sampling(ep, o.params.temperature, o.params.exact), max_tokens: maxOut, cache_prompt: true, ...thinkingParams(ep, o.params.thinking, Math.min(think, Math.floor(maxOut * 0.7))),
    };
    if (force) { body.tool_choice = { type: 'function', function: { name: force } }; force = ''; } // for this one step
    let r, early = null; const halt = new AbortController();
    try {
      r = await chat(ep, body, { signal: AbortSignal.any([signal, halt.signal]), on: {
        progress: (p) => sink.progress(p), reasoning: (d) => sink.reasoning(msgId, d), text: (d) => sink.text(msgId, d),
        toolStart: (t) => sink.toolPending(msgId, t), toolInput: (t) => { sink.toolInput(msgId, t); const k = registry.get(t.name); if (!early && k && k.peek && k.peek(t.input)) { early = t; halt.abort(); } }, // what can only fail is not written to the end: on a slow PC that takes a quarter of an hour
      } });
    } catch (e) {
      if (signal.aborted) throw new Cancelled();
      if (early && e.partial) { const p = e.partial; r = { ...p, finish: 'tool_calls', usage: p.usage || { prompt_tokens: conv.lastContextTokens || 0 }, toolCalls: p.toolCalls.filter(Boolean).map((c) => (c.id === early.id ? { ...c, args: JSON.stringify(early.input) } : c)) }; } else {
      if (e instanceof EngineError && /context|exceed/i.test(e.message) && nudges++ < 3) { H.trimOld(conv.messages, { keep: 2, maxChars: 400, keepImages: 0 }); await summarize(o, ep, Math.floor(budget * 0.3)); sink.discard(msgId); continue; }
      if (!(e instanceof EngineError) && nudges++ < 3) { sink.notice('warn', 'Verbindung zum Gehirn unterbrochen, ich versuche es erneut …'); sink.discard(msgId); await new Promise((res) => setTimeout(res, 1500)); if (o.restart) await o.restart(); continue; }
      throw e; }
    }
    account(o, conv, r);
    const calls = r.toolCalls.map((c) => { let input = null; try { input = JSON.parse(c.args || '{}'); } catch {} return { id: c.id, name: c.name, input, raw: c.args }; }).filter((c, i, l) => { const t = registry.get(c.name); return !(t && t.acts === false && l.findIndex((x) => x.name === c.name && x.raw === c.raw) < i); }); // small brains ask for the same mail seven times at once
    const text = r.text.trim();
    const msg = { role: 'assistant', content: r.text || '' };
    if (r.reasoning) msg.reasoning_content = r.reasoning;
    if (calls.length) msg.tool_calls = calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify((early && early.id === c.id && registry.get(c.name).short ? registry.get(c.name).short(c.input) : c.input) || {}) } }));

    if (!calls.length) {
      if (!text && nudges++ < 2) { sink.discard(msgId); conv.messages.push({ role: 'user', content: '[System] Deine letzte Antwort war leer. Rufe jetzt das nächste Werkzeug auf oder antworte dem Nutzer.' }); continue; }
      if (r.finish === 'length' && nudges++ < 3) { conv.messages.push(msg, { role: 'user', content: '[System] Deine Antwort wurde abgeschnitten. Mach genau dort weiter.' }); sink.end(msgId, 'length'); continue; }
      const checking = checks > 0 && /^\W*(ok|fertig|erledigt|alles erledigt)\W*$/i.test(text);
      if (checking) { sink.discard(msgId); conv.messages.pop(); return finalText; }
      const gone = stopping ? [] : missingFiles(conv.messages);
      if (gone.length && unwritten++ < 2) { // the text is there, the file is not: saying „done“ now would be untrue
        if (o.log) o.log({ tool: 'dateien-pruefung', ok: false, ms: 0, summary: 'fehlt: ' + gone.join(', ') }); sink.discard(msgId);
        conv.messages.push(msg, { role: 'user', content: `[System] Verlangt war die Datei ${gone.join(', ')}, du hast sie aber noch nicht geschrieben. Rufe jetzt write_file mit dem vollständigen Inhalt auf. Antworte erst danach.` }); continue;
      }
      if (gone.length) sink.notice('warn', 'Nicht angelegt: ' + gone.join(', '));
      const rest = stopping ? [] : buildingLacks(conv);
      if (rest.length && unbuilt++ < 2) { if (o.log) o.log({ tool: 'bau-pruefung', ok: false, ms: 0, summary: 'fehlt: ' + rest.join('; ') }); sink.discard(msgId); conv.messages.push(msg, { role: 'user', content: `[System] Der Bau ist noch nicht fertig, gemessen fehlt: ${rest.join('; ')}. Baue genau das jetzt mit minecraft_play, action build. Antworte erst danach.` }); continue; }
      if (rest.length) sink.notice('warn', 'Am Bau fehlt noch: ' + rest.join('; '));
      const wrong = proof.problem(text, stopping);
      if (wrong && untrue++ < (stopping ? 1 : 2)) { // „the JAR is ready“ after a failed build: the user never gets to see that
        if (o.log) o.log({ tool: 'bau-pruefung', ok: false, ms: 0, summary: wrong.slice(9, 200) }); sink.discard(msgId); conv.messages.push(msg, { role: 'user', content: wrong }); continue;
      }
      if (!stopping && !drafted && conv.packs.has('mail') && proof.onlyText(text, taskOf(conv.messages).text, o.params.exact)) { drafted = true; sink.discard(msgId); conv.messages.push(msg, { role: 'user', content: '[System] Zeige die E-Mail nicht nur im Chat, sondern rufe jetzt mail_send mit dem Text auf. Dort sieht der Nutzer sie, kann sie ändern und entscheidet über das Senden. Fehlt dir die Adresse, gib bei to den Namen an.' }); continue; }
      if (proof.unsent(text, taskOf(conv.messages).text)) { // „I have sent the mail“ without having done it
        if (!stopping && unsent++ < 2) { if (o.log) o.log({ tool: 'mail-pruefung', ok: false, ms: 0, summary: 'nicht gesendet' }); sink.discard(msgId); conv.packs.add('mail'); conv.messages.push(msg, { role: 'user', content: '[System] Es ist keine E-Mail gesendet worden, deine Antwort stimmt also nicht. Rufe jetzt mail_send auf. Geht das nicht oder hat der Nutzer das Senden abgelehnt, sage ihm ehrlich, dass nichts gesendet wurde.' }); continue; }
        sink.notice('warn', 'Achtung: Es ist keine E-Mail gesendet worden.');
      }
      if (proof.warning && !honest(text)) sink.notice('warn', proof.warning); if (proof.rest) sink.notice('warn', proof.rest.trim());
      conv.messages.push(msg); const loose = made || stopping ? [] : unsupported(conv.messages, text);
      if (loose.length && !sourced++) { // looked up, but with dates that stand nowhere: once more without them, before the user gets it
        if (o.log) o.log({ tool: 'quellenabgleich', ok: false, ms: 0, summary: loose.join(', ') }); sink.discard(msgId); sink.state('checking');
        conv.messages.push({ role: 'user', content: `[System] Diese Angaben aus deiner Antwort stehen in keinem Suchergebnis: ${loose.join(', ')}. Hat der Nutzer ausdrücklich danach gefragt, lies jetzt mit web_read die passende Seite aus den Treffern und antworte mit dem Wert, der dort steht. Sonst schreibe die Antwort noch einmal vollständig, aber ohne die Sätze mit diesen Angaben und ohne neue Zahlen. Erwähne diesen Hinweis nicht.` }); continue;
      }
      sink.end(msgId, 'stop'); finalText = text; if (loose.length) sink.notice('info', 'Nicht in den gefundenen Quellen: ' + loose.join(', '));
      // Self-check: after something was written or built, a second, unbiased look at the result. Only a concrete problem sends Soul back to work.
      if (o.selfCheck && !stopping && made && checks < 2) {
        checks++; made = 0; sink.state('checking'); let problem = null;
        try { problem = await review(ep, conv.messages, text, { signal, budget: thinkingBudget('auto', o.speed && o.speed(), ep.fast) }); } catch (e) { if (signal.aborted) throw new Cancelled(); }
        if (o.log) o.log({ tool: 'selbstkontrolle', ok: !problem, ms: 0, summary: problem || 'OK' });
        if (problem) {
          sink.notice('info', 'Selbstkontrolle: ' + problem.slice(0, 200));
          conv.messages.push({ role: 'user', content: `[Selbstkontrolle] Ein unabhängiger Prüfer meldet: ${problem}\nSieh nach, ob das stimmt. Wenn ja, behebe es jetzt mit Werkzeugen, teste das Ergebnis und nenne dem Nutzer danach das neue Ergebnis. Wenn nein, antworte nur mit: OK` });
          continue;
        }
      }
      return finalText;
    }

    conv.messages.push(msg); sink.end(msgId, 'tool_calls');
    for (const c of calls) {
      if (signal.aborted || (o.halted && o.halted())) { conv.messages.push({ role: 'tool', tool_call_id: c.id, content: 'Abgebrochen vom Nutzer.' }); continue; }
      const kind = registry.kind(c.name);
      sink.toolStart(msgId, { id: c.id, name: c.name, kind, input: c.input || {} });
      const t0 = Date.now(); let res;
      const sig = c.name + ' ' + c.raw;
      recent.push(sig); if (recent.length > 8) recent.shift();
      const times = (count.get(sig) || 0) + 1; count.set(sig, times);
      const again = (recent.filter((x) => x === sig).length >= 3 && !FREE.test(c.name)) || (CIRCLE.test(c.name) && times > 3);
      if (!c.input) res = { content: r.finish === 'length' ? 'Die Eingabe war zu lang und wurde abgeschnitten. Teile sie auf: schreibe erst einen kleineren Teil der Datei und ergänze den Rest mit edit_file.' : 'Die Eingabe war kein gültiges JSON. Bitte erneut aufrufen.', isError: true };
      else if (again) { blocked++; const tip = advised(conv, (n) => !!registry.get(n)); res = { content: H.REPEATED + (tip ? `, das bringt nichts Neues. Rufe stattdessen jetzt ${tip.tool} auf.` : ', ohne weiterzukommen. Wähle einen anderen Weg oder sage dem Nutzer ehrlich, woran es hängt.'), isError: true }; }
      else if (Object.values(c.input).some((v) => typeof v === 'string' && v.includes(H.CUT))) res = { content: 'Dein Text enthält den Platzhalter einer gekürzten Anzeige. Schreibe den Inhalt vollständig aus, lies dafür bei Bedarf die Datei mit read_file.', isError: true };
      else {
        const pack = packOf(c.name); if (pack && pack !== 'core') conv.packs.add(pack);
        const no = o.refuse && o.refuse(c.name);
        if (no) { if (++refused > 3) blocked++; res = { content: no, isError: true }; } else if (o.allow && !o.allow.has(c.name)) res = { content: 'Dieses Werkzeug steht dir nicht zur Verfügung.', isError: true };
        else res = await registry.execute({ id: c.id, name: c.name, input: c.input }, o.makeCtx({ id: c.id, name: c.name, conv, signal, progress: (d) => sink.toolProgress(c.id, d) }));
        if (c.name === 'agents_status' && times > 2 && !/\[(done|stopped|scheduled|failed)/.test(textOf(res.content))) { blocked++; res = { content: textOf(res.content) + '\nSie arbeiten noch. Nachfragen macht sie nicht schneller, der Bericht kommt von selbst. Sag dem Nutzer jetzt in einem Satz, dass sie daran arbeiten, und höre damit auf.', isError: true }; }
        const changed = changes(c.name, res, times); if (changed) for (let i = recent.length - 2; i >= 0; i--) { const n = recent[i].split(' ')[0], t = registry.get(n); if (t && /^(code|build)$/.test(t.kind) && !WRITES.test(n)) recent.splice(i, 1); } // other files: building, testing and running again is no repetition
        const more = proof.add(c.name, c.input, res, textOf(res.content), changed); if (more && typeof res.content === 'string') res = { ...res, content: res.content + more }; if (more && proof.stuck) blocked = 2;
        if (!res.isError && registry.get(c.name) && registry.get(c.name).acts !== false) { if (times === 1) blocked = 0; if (MAKES.test(c.name)) made++; for (let i = recent.length - 2; i >= 0; i--) { const t = registry.get(recent[i].split(' ')[0]); if (t && t.acts === false) recent.splice(i, 1); } } // something changed: looking again makes sense
      }
      const ms = Date.now() - t0, maxChars = Math.floor(ep.ctx * 0.22 * 3);
      const content = clip(res.content, maxChars);
      if (o.log) o.log({ tool: c.name, ok: !res.isError, ms, summary: textOf(content).slice(0, 300) });
      sink.toolEnd(msgId, { id: c.id, name: c.name, kind, ok: !res.isError, ms, text: res.summary || textOf(content), display: res.display || null });
      conv.messages.push({ role: 'tool', tool_call_id: c.id, content });
    }
    sink.save(msgId);
    if (signal.aborted) throw new Cancelled();
    // Going round in circles: one request to sum up honestly, then the turn ends in any case.
    if (stopping) { sink.notice('warn', 'Soul hat sich wiederholt und deshalb hier aufgehört.' + proof.rest); return finalText; }
    const names = blocked >= 2 && rescued < 2 ? new Set(body.tools.map((t) => t.function.name)) : null, tip = names && advised(conv, (n) => names.has(n));
    if (tip) { rescued++; blocked = 0; recent.length = 0; force = tip.tool; conv.messages.push({ role: 'user', content: `[System] Du wiederholst dich. Rufe jetzt ${tip.tool} auf: ${tip.text}` }); continue; }
    const open = blocked >= 2 && !rescued ? nextStep(conv) : '';
    if (open) { rescued++; blocked = 0; recent.length = 0; conv.messages.push({ role: 'user', content: `[System] Du wiederholst dich, das Ergebnis dieses Aufrufs kennst du schon. Lass es hinter dir und mach jetzt den nächsten offenen Schritt: ${open}` }); continue; } // once; going round again ends the turn
    if (blocked >= 2) { stopping = true; conv.messages.push({ role: 'user', content: '[System] Du drehst dich im Kreis. Rufe kein Werkzeug mehr auf. Sage dem Nutzer jetzt kurz und ehrlich, was geschafft ist und was nicht.' }); }
  }
  throw new Error('Sehr viele Arbeitsschritte erreicht. Sage „weiter“, dann mache ich weiter.');
}

function textOf(c) { return typeof c === 'string' ? c : c.filter((b) => b.type === 'text').map((b) => b.text).join('\n'); }
function clip(c, max) {
  const cut = (t) => (t.length > max ? t.slice(0, max * 0.65) + `\n[… ${t.length - max} Zeichen gekürzt …]\n` + t.slice(-max * 0.35) : t);
  return typeof c === 'string' ? cut(c) : c.map((b) => (b.type === 'text' ? { type: 'text', text: cut(b.text) } : b));
}

function account(o, conv, r) {
  const u = r.usage || {}, t = r.timings || {};
  conv.usage = conv.usage || {}; conv.usage.input = (conv.usage.input || 0) + (u.prompt_tokens || 0); conv.usage.output = (conv.usage.output || 0) + (u.completion_tokens || 0);
  conv.lastContextTokens = (u.prompt_tokens || 0) + (u.completion_tokens || 0);
  conv.lastCount = conv.messages.length;
  o.sink.usage({ usage: conv.usage, contextTokens: conv.lastContextTokens, speed: t.predicted_per_second ? +t.predicted_per_second.toFixed(1) : null });
}

function currentSize(o) {
  const c = o.conv;
  if (c.lastContextTokens && c.lastCount <= c.messages.length) return c.lastContextTokens + H.estimate(c.messages.slice(c.lastCount + 1));
  return H.estimate(c.messages) + 3500;
}

async function fitContext(o, ep, limit) {
  if (currentSize(o) < limit) return;
  const size = currentSize(o); if (!ep.fast && size < ep.ctx - 3000) return summarize(o, ep, Math.floor(limit * 0.2), true); // shortening old results would mean reading everything behind them again
  if (H.trimOld(o.conv.messages)) { o.conv.lastContextTokens = 0; if (currentSize(o) < limit * 0.75) return; }
  await summarize(o, ep, Math.floor(limit * (ep.fast ? 0.35 : 0.2))); // what is kept is read again, without a graphics card that takes minutes
}

/** The notes are written at the end of the conversation itself. The engine has all of it in its memory, so nothing has to be read again. '' when that did not work. */
async function notesInside(o, ep) {
  const { conv, signal } = o; if (!conv.system || !o.registry) return '';
  const ask = { role: 'user', content: '[System] Dieses Gespräch wird gleich gekürzt. Schreibe jetzt Arbeitsnotizen, mit denen du danach nahtlos weitermachst: Ziel, Entscheidungen, erstellte und geänderte Dateien mit Pfaden, was funktioniert, was noch offen ist, genaue Namen und die letzte Fehlermeldung. Höchstens 250 Wörter. Rufe kein Werkzeug auf, antworte nur mit den Notizen.' };
  const r = await chat(ep, { messages: [{ role: 'system', content: conv.system }, ...asSent([...conv.messages, ask])], tools: toolDefs(o.registry, conv.packs, o.allow), temperature: 0.2, max_tokens: 1600, cache_prompt: true, ...thinkingParams(ep, 'off', 0) }, { signal });
  const t = r.text.trim(); return r.toolCalls.length || t.length < 80 || /<tool_call>|<function=/.test(t) ? '' : t;
}

async function summarize(o, ep, tailBudget, room = false) {
  const { conv, sink, signal } = o;
  const start = H.tailStart(conv.messages, tailBudget);
  const old = conv.messages.slice(0, start), tail = conv.messages.slice(start);
  if (old.length < 2) return;
  sink.notice('info', 'Ich fasse den bisherigen Verlauf zusammen, damit ich weiter Platz zum Denken habe.');
  const lastUser = [...old].reverse().find((m) => m.role === 'user' && !/^\[/.test(typeof m.content === 'string' ? m.content : ''));
  const goal = lastUser ? String(typeof lastUser.content === 'string' ? lastUser.content : lastUser.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n')).replace(/^<bisheriger_verlauf>[\s\S]*Aktueller Auftrag des Nutzers:\n/, '').replace(/<kontext>[\s\S]*?<\/kontext>/, '').trim().slice(0, 3000) : ''; // shortened twice: the task itself, not the old notes again
  let summary = '';
  if (room) try { summary = await notesInside(o, ep); } catch (e) { if (signal.aborted) throw new Cancelled(); }
  if (!summary) try {
    const r = await chat(ep, { messages: [{ role: 'system', content: 'Du schreibst Arbeitsnotizen. Fasse den Verlauf so zusammen, dass jemand die Arbeit nahtlos fortsetzen kann: Ziel, Entscheidungen, erstellte Dateien mit Pfaden, was funktioniert, was offen ist, wichtige Fakten. Höchstens ' + (ep.fast ? 500 : 250) + ' Wörter, nur die Notizen.' }, { role: 'user', content: H.render(old, Math.floor(ep.ctx * 1.4)) }], temperature: 0.2, max_tokens: 1600, ...thinkingParams(ep, 'off', 0) }, { signal });
    summary = r.text.trim();
  } catch (e) { if (signal.aborted) throw new Cancelled(); summary = H.render(old, 4000); }
  if (!ep.fast) H.trimOld(tail); // is read again anyway
  conv.messages = [{ role: 'user', content: `<bisheriger_verlauf>\n${summary}\n</bisheriger_verlauf>\n\nAktueller Auftrag des Nutzers:\n${goal}` }, ...tail];
  conv.compactions = (conv.compactions || 0) + 1; conv.lastContextTokens = 0;
}

module.exports = { runLoop, asSent, withoutMails, Cancelled, thinkingBudget, thinkingParams, sampling, summarize, toolDefs, clip, textOf };
