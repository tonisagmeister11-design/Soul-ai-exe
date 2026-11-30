'use strict';
// Claude model catalog: official IDs, pricing (USD per 1M tokens), dynamic refresh via the Models API,
// and natural-language resolution ("wechsle auf Fable 5.2", "das stärkste Modell", "wieder Opus").

// Official API model IDs (Anthropic docs, Nov 2026). Never invent IDs: unknown future models come from the Models API.
const KNOWN = [
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', price: [8, 40], note: 'Anthropics leistungsstärkstes allgemein verfügbares Modell' },
  { id: 'claude-mythos-5-2', name: 'Claude Mythos 5.2', price: [8, 40], note: 'nur für verifizierte Organisationen' },
  { id: 'claude-fable-5-1', name: 'Claude Fable 5.1', price: [10, 50] },
  { id: 'claude-mythos-5-1', name: 'Claude Mythos 5.1', price: [10, 50], note: 'nur für verifizierte Organisationen' },
  { id: 'claude-fable-5', name: 'Claude Fable 5', price: [10, 50] },
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', price: [4, 20], note: 'Standard – sehr stark, gutes Preis-Leistungs-Verhältnis' },
  { id: 'claude-opus-5', name: 'Claude Opus 5', price: [5, 25] },
  { id: 'claude-opus-4-8', name: 'Claude Opus 4.8', price: [5, 25] },
  { id: 'claude-opus-4-7', name: 'Claude Opus 4.7', price: [5, 25] },
  { id: 'claude-opus-4-6', name: 'Claude Opus 4.6', price: [5, 25] },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', price: [2, 10], note: 'schnell und stark für den Alltag' },
  { id: 'claude-sonnet-5', name: 'Claude Sonnet 5', price: [2, 10] },
  { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', price: [3, 15] },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', price: [0.1, 0.5], note: 'sehr schnell und günstig' },
  { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', price: [1, 5] },
];

const FAMILY_BASE = { mythos: 1000, fable: 1000, opus: 800, sonnet: 600, haiku: 300 };

function parseId(id) {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-(\d{8}))?$/.exec(id || '');
  if (!m) return { family: null, version: 0 };
  return { family: m[1], version: Number(m[2]) + (m[3] ? Number(m[3]) / 10 : 0) };
}
function rank(id) {
  const { family, version } = parseId(id);
  return (FAMILY_BASE[family] || 100) + version * 10 - (family === 'mythos' ? 1 : 0);
}
function prettyName(id) {
  const k = KNOWN.find((x) => x.id === id);
  if (k) return k.name;
  const { family, version } = parseId(id);
  if (!family) return id;
  return 'Claude ' + family[0].toUpperCase() + family.slice(1) + ' ' + version;
}
function pricing(id) {
  const k = KNOWN.find((x) => x.id === id);
  return k ? { input: k.price[0], output: k.price[1] } : null;
}
// Which request features a model supports (adaptive thinking/effort, newest server tools ...).
function capabilities(id) {
  const { family, version } = parseId(id);
  const modern = (family === 'fable' || family === 'mythos') ||
    (family === 'opus' && version >= 4.6) || (family === 'sonnet' && version >= 4.6) || (family === 'haiku' && version >= 5.5);
  const newWebTools = (family === 'fable' || family === 'mythos') || (family === 'opus' && version >= 4.6) || (family === 'sonnet' && version >= 4.6);
  const fallbacks = ['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5'].includes(id);
  return { adaptiveThinking: modern, effort: modern, newWebTools, fallbacks, maxTokens: modern ? 64000 : 16000 };
}

const NUM_WORDS = { eins: 1, zwei: 2, drei: 3, vier: 4, fuenf: 5, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };

/**
 * Resolve free text to a model id.
 * @param {string} query e.g. "Fable 5.2", "opus", "leistungsstärkste", "claude-sonnet-5-5"
 * @param {string[]} available ids known to be available (may be empty if unknown)
 */
function resolve(query, available) {
  const pool = (available && available.length ? available : KNOWN.map((k) => k.id)).filter((id) => id.startsWith('claude-'));
  let q = String(query || '').toLowerCase().trim();
  if (pool.includes(q)) return { id: q, how: 'exact' };
  for (const [w, n] of Object.entries(NUM_WORDS)) q = q.replace(new RegExp('\\b' + w + '\\b', 'g'), String(n));
  q = q.replace(/\s*(punkt|point|komma)\s*/g, '.').replace(/(\d)\s*[,]\s*(\d)/g, '$1.$2');

  const bestOf = (ids) => ids.sort((a, b) => rank(b) - rank(a))[0];
  if (/(leistungsst|stärkste|staerkste|beste|intelligenteste|klügste|kluegste|most capable|smartest|strongest|best|maximal|top)/.test(q)) {
    const generallyAvailable = pool.filter((id) => !id.includes('mythos') || (available && available.includes(id)));
    return { id: bestOf(generallyAvailable), how: 'most-capable' };
  }
  if (/(günstigste|guenstigste|billigste|schnellste|cheapest|fastest)/.test(q)) {
    return { id: bestOf(pool.filter((id) => parseId(id).family === 'haiku')) || bestOf(pool), how: 'cheapest' };
  }
  const fam = ['fable', 'mythos', 'opus', 'sonnet', 'haiku'].find((f) => q.includes(f));
  if (!fam) return { id: null, how: 'unknown' };
  const ver = /(\d+)(?:[.\s-](\d))?/.exec(q.slice(q.indexOf(fam)));
  const famIds = pool.filter((id) => parseId(id).family === fam);
  if (ver) {
    const v = Number(ver[1]) + (ver[2] ? Number(ver[2]) / 10 : 0);
    const exact = famIds.find((id) => Math.abs(parseId(id).version - v) < 1e-9);
    if (exact) return { id: exact, how: 'family+version' };
    return { id: null, how: 'version-not-found', suggestion: bestOf(famIds) || null };
  }
  return { id: bestOf(famIds) || null, how: 'family-latest' };
}

class ModelCatalog {
  constructor(store) { this.store = store; this.apiModels = (store.get().modelCache && store.get().modelCache.items) || []; }
  list() {
    const apiIds = new Set(this.apiModels.map((m) => m.id));
    const ids = new Set([...KNOWN.map((k) => k.id), ...apiIds]);
    return [...ids].map((id) => {
      const api = this.apiModels.find((m) => m.id === id);
      const k = KNOWN.find((x) => x.id === id);
      return {
        id, name: (api && api.display_name) || prettyName(id), price: pricing(id), note: k ? k.note || '' : '',
        available: this.apiModels.length ? apiIds.has(id) : null,
        maxInput: api && api.max_input_tokens, maxOutput: api && api.max_tokens,
      };
    }).sort((a, b) => rank(b.id) - rank(a.id));
  }
  availableIds() { return this.apiModels.map((m) => m.id); }
  async refresh(client) {
    const items = [];
    for await (const m of client.models.list({ limit: 100 })) {
      items.push({ id: m.id, display_name: m.display_name, created_at: m.created_at, max_input_tokens: m.max_input_tokens, max_tokens: m.max_tokens });
    }
    this.apiModels = items;
    this.store.update({ modelCache: { items, fetchedAt: Date.now() } });
    return this.list();
  }
  async verify(client, id) {
    try {
      const m = await client.models.retrieve(id);
      return { ok: true, id: m.id, name: m.display_name };
    } catch (e) {
      return { ok: false, status: e && e.status, message: (e && e.message) || String(e) };
    }
  }
}

function costUsd(id, usage) {
  const p = pricing(id); if (!p || !usage) return 0;
  const inTok = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25 + (usage.cache_read_input_tokens || 0) * 0.1;
  return (inTok * p.input + (usage.output_tokens || 0) * p.output) / 1e6;
}

module.exports = { KNOWN, ModelCatalog, resolve, rank, parseId, prettyName, pricing, capabilities, costUsd };
