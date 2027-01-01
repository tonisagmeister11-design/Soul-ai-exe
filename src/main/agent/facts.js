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
module.exports = { askedTerm, unsupported };
