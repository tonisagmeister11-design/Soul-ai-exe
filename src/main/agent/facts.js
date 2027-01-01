'use strict';
// Small brains decorate a correct answer with dates they made up. What came from the internet can be compared with what was found there.
const { taskOf } = require('./review');
const WEB = /^(web_|browser_)/;
const MONTH = 'januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember';
const NUM = { januar: 1, februar: 2, 'märz': 3, april: 4, mai: 5, juni: 6, juli: 7, august: 8, september: 9, oktober: 10, november: 11, dezember: 12 };
const plain = (c) => (typeof c === 'string' ? c : (c || []).map((b) => (b.type === 'text' ? b.text : '')).join('\n'));

/** „Was ist ein X?“: the one word the question is about, otherwise null. */
function askedTerm(text) {
  const m = /^\s*(?:(?:hey|hallo|soul|und|sag mal)[\s,]+)*was\s+(?:ist|sind|heißt|heisst|bedeutet|bedeuten)\s+(?:(?:eigentlich|das wort|der begriff|ein|eine|einen|der|die|das)\s+)*[„"'‚]?([\p{L}][\p{L}\p{N}-]{3,})[“"'‘]?\s*(?:auf deutsch)?\s*[?.!]*\s*$/iu.exec(String(text || '')); return m ? m[1] : null;
}

/** Years, dates and ordinal numbers of the answer that were in none of the texts found for this question. What an earlier question found does not count: a year always turns up somewhere. Empty when nothing was looked up in this turn. */
function unsupported(messages, answer) {
  const from = taskOf(messages).index; if (!messages.slice(from + 1).some((m) => (m.tool_calls || []).some((c) => WEB.test(c.function.name)))) return [];
  const last = messages[messages.length - 1], src = messages.filter((m, i) => m !== last && m.role !== 'assistant' && (m.role !== 'tool' || i > from) && !/^\[(System|Selbstkontrolle)\]/.test(plain(m.content))).map((m) => plain(m.content)).join('\n').toLowerCase().replace(/\u00a0/g, ' ');
  const has = (n) => new RegExp(`(?<!\\d)0?${n}(?!\\d)`).test(src), text = String(answer).replace(/https?:\/\/\S+/g, ' ').replace(/\*\*|__/g, ''), out = new Set();
  let rest = text.replace(new RegExp(`(?<!\\d)(\\d{1,2})\\.\\s*(${MONTH})(?:\\s+(\\d{4}))?`, 'gi'), (all, d, mon, y) => {
    const k = mon.toLowerCase(), day = new RegExp(`(?<!\\d)0?${+d}\\.\\s*${k.slice(0, 3)}|(?<!\\d)0?${+d}\\.\\s*0?${NUM[k]}\\.|\\d{4}-0?${NUM[k]}-0?${+d}(?!\\d)`); if (!day.test(src) || (y && !has(y))) out.add(all.replace(/\s+/g, ' ')); return ' ';
  });
  for (const m of rest.matchAll(/(?<![\d.,])(1[5-9]\d\d|20\d\d)(?![\d.,]*\d)/g)) if (!has(m[1])) out.add(m[1]);
  for (const m of rest.matchAll(/(?<=[\p{L},] )(\d{1,3})\.(?= \p{Lu})/gu)) if (!has(m[1])) out.add(m[1] + '.');
  return [...out].slice(0, 6);
}
/** Text files the task asks for by name that no successful step of this turn has touched. Small brains sometimes write the text into the answer and call it done. */
const WRITES = /(^|[^\p{L}])(schreib|speicher|erstell|erzeug|leg|mach|generier|programmier|bau|write|save|create)/iu, FILE = /(?<![\p{L}\p{N}_.\/@-])([\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.(?:txt|md|csv|json|xml|ya?ml|ini|html?|css|[cm]?js|jsx|tsx?|py|java|kt|cs|cpp|cc|c|h|hpp|go|rs|rb|php|lua|sql|sh|bat|ps1|svg))(?![\p{L}\p{N}_])/giu;
function missingFiles(messages) {
  const { index, text } = taskOf(messages); if (index < 0 || !WRITES.test(text) || /(öffne|lies|erklär|was macht|was steht|zusammenfass|analysier|\bexe\b|kompilier|komprimier|konvertier|umwandel|führe|starte |lösch|umbenenn|verschieb|kopier)/i.test(text)) return [];
  const names = [...new Set([...text.replace(/https?:\/\/\S+/g, ' ').replace(/[\\/]/g, ' ').matchAll(FILE)].map((m) => m[1]))]; if (!names.length) return [];
  const bad = new Set(messages.filter((m) => m.role === 'tool' && /^Fehler/.test(plain(m.content))).map((m) => m.tool_call_id));
  const done = messages.slice(index + 1).flatMap((m) => m.tool_calls || []).filter((c) => !bad.has(c.id) && !/^(todo_write|load_tools|web_|browser_|read_file|list_files|agents_status)/.test(c.function.name)).map((c) => c.function.arguments || '').join('\n').toLowerCase();
  return names.filter((n) => !done.includes(n.toLowerCase()));
}
module.exports = { askedTerm, unsupported, missingFiles };
