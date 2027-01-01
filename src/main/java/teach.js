'use strict';
// Hands the Minecraft guide to whichever brain is working: the chapters that fit the request go in front of the message,
// each one only once as long as it is still part of the conversation.
const fs = require('fs');
const path = require('path');
const G = require('./guide');

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
/** Loader and Minecraft version of a project folder, empty when it is none. */
function projectOf(folder) {
  if (!folder) return {}; const g = read(path.join(folder, 'build.gradle')) + read(path.join(folder, 'build.gradle.kts')), pom = g ? '' : read(path.join(folder, 'pom.xml')); if (!g && !pom) return {};
  const kind = /fabric-loom|fabricmc/.test(g) ? 'fabric' : /legacyforge|minecraftforge|retrofuturagradle|gg\.essential\.loom/.test(g) ? 'forge' : /net\.neoforged/.test(g) ? 'neoforge' : /paper-api|paperweight|spigot-api/.test(g + pom) ? 'paper' : '';
  return { kind, version: (/^(?:minecraft_version|minecraftVersion)\s*=\s*(\S+)/m.exec(read(path.join(folder, 'gradle.properties'))) || [])[1] || '' };
}
const textOf = (m) => (typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((b) => b.text || '').join('\n') : '');
/** Which chapters the brain can still see. Older messages get cut, then a chapter may come again. */
function shown(messages) { const seen = (messages || []).map(textOf).join('\n'); return seen.includes('\n## ') ? G.all().map((c) => c.title).filter((t) => seen.includes(`## ${t}\n`)) : []; }

/** messages: the conversation so far · ctx: size of the brain's memory in tokens */
function minecraftFor(text, { folder = '', messages = [], ctx = 16384 } = {}) {
  try { const p = projectOf(folder), r = G.forPrompt(String(text || ''), { ...p, shown: shown(messages), budget: ctx >= 32768 ? 14000 : 9000 }); return r ? r.text : ''; } catch { return ''; }
}
module.exports = { minecraftFor, projectOf, shown };
