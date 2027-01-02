'use strict';
// How each brain is asked to think. The level stands at the very top of most models' prompts, so it has to stay the same
// during a conversation: a change would make the engine read everything again. Only the budget may vary from turn to turn.
const catalog = require('./catalog');

const THINK = { off: 0, short: 400, normal: 1800, deep: 8000, max: 24000 };
/** Tokens for thinking. Automatic: as many as this PC writes in a reasonable time. fast: the brain runs on a graphics card. */
function thinkingBudget(setting, speed, fast = false) {
  if (setting && setting !== 'auto' && setting in THINK) return THINK[setting];
  if (!speed) return fast ? THINK.normal : THINK.short;
  return speed < 12 ? THINK.short : speed < 30 ? THINK.normal : 4000;
}
function thinkingLevel(setting, fast) { return setting && setting !== 'auto' && setting in THINK ? setting : fast ? 'normal' : 'short'; }

const ENOUGH = '\nGenug überlegt, ich handle jetzt.\n';
/** Request fields for thinking. ep: engine endpoint. budget 0 switches thinking off. */
function thinkingParams(ep, setting, budget, message = ENOUGH) {
  const b = catalog.get(ep.base) || {}, level = b.effort && b.effort[thinkingLevel(setting, ep.fast)], on = budget > 0 && setting !== 'off';
  return {
    chat_template_kwargs: { enable_thinking: on, ...(b.kwargs ? b.kwargs(on, level || (b.effort && b.effort.short)) : {}) }, // kwargs: for templates that call these things by other names
    ...(b.effort && (on || b.alwaysThinks) ? { reasoning_effort: level || b.effort.short } : {}),
    ...(on ? { reasoning_budget_tokens: budget, reasoning_budget_message: message } : b.alwaysThinks ? { reasoning_budget_tokens: 0 } : {}),
  };
}
/** The makers' sampling values. Only a creativity the user has changed on purpose goes before them. */
function sampling(ep, temperature, exact = false) {
  const b = catalog.get(ep.base) || {}, s = b.sampling || {};
  if (exact && !b.sampling && (temperature == null || temperature === 0.6)) return { temperature: 0.2, top_p: 0.95, top_k: 20, min_p: 0.05 }; // writing a letter: measured with Soul Mini, 7 of 9 good texts instead of 4
  return { temperature: temperature != null && temperature !== 0.6 ? temperature : s.temperature ?? 0.6, top_p: s.top_p ?? 0.95, top_k: s.top_k ?? 20, min_p: s.min_p ?? 0.02 };
}
module.exports = { THINK, thinkingBudget, thinkingLevel, thinkingParams, sampling };
