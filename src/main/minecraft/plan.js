'use strict';
// A building plan as the brain writes it, in the words of Minecraft's own commands: "fill 0 0 0 6 0 6 oak_planks" and
// "setblock 3 1 0 oak_door[facing=south]". The brain invents the building, this file only turns the lines into single blocks.

const MOST = 20000, WIDE = 200, MODES = { hollow: 'hollow', hohl: 'hollow', outline: 'outline', walls: 'walls', wände: 'walls', waende: 'walls', wand: 'walls', replace: '', keep: 'keep', destroy: '', solid: '', voll: '' };
const TWO_HIGH = /_door$|^(tall_grass|large_fern|sunflower|lilac|rose_bush|peony)$/, state = (s) => Object.fromEntries((/\[(.*)\]/.exec(s) || ['', ''])[1].split(',').map((x) => x.split('=').map((y) => y.trim())).filter((x) => x[1]));

/** Turns the text into [[x, y, z, 'name[state]'], …] around 0 0 0. Later lines replace earlier ones, as in the game. */
function expand(text) {
  const at = new Map(), bad = []; let n = 0; if (typeof text === 'string' && /^\s*\[\s*["[]/.test(text)) try { text = JSON.parse(text); } catch { text = text.replace(/^\s*\[|\]\s*$/g, '').replace(/"\s*,?\s*(?="|$)/g, '\n').replace(/"/g, ''); }
  const lines = (Array.isArray(text) ? text.map((l) => (typeof l === 'string' ? l : Array.isArray(l) ? l.join(' ') : JSON.stringify(l))) : String(text || '').split(/\r?\n|;/)).map((l) => l.replace(/```\w*|^\s*[-*•]\s+|^\s*\d+[.)]\s+(?=\/?[a-z])/g, '').replace(/(^|\s)(#|\/\/).*$/, '').trim()).filter(Boolean);
  for (const raw of lines) {
    n++; const m = /^\/?(?:execute .* run )?(fill|setblock|block|set)\b\s*(.*)$/i.exec(raw); if (!m) { bad.push(`Zeile „${raw.slice(0, 60)}“ beginnt nicht mit fill oder setblock`); continue; }
    const rest = m[2].replace(/\s*([[\]=,])\s*/g, '$1').replace(/(-?\d+)\s*,\s*(?=-?\d)/g, '$1 ').replace(/\b[xyz]\s*[=:]\s*(?=-?\d)/gi, '').split(/\s+/), nums = []; while (rest.length && /^[~^]?-?\d*(\.\d+)?$/.test(rest[0]) && rest[0] !== '') nums.push(Math.floor(Number(rest.shift().replace(/[~^]/, '') || 0)));
    const fill = /^fill$/i.test(m[1]), want = fill ? 6 : 3; if (nums.length !== want) { if (fill && nums.length === 3) nums.push(...nums); else { bad.push(`„${raw.slice(0, 60)}“ braucht ${want} Zahlen vor dem Block`); continue; } }
    const block = (rest.shift() || '').toLowerCase().replace(/^minecraft:/, ''); if (!/^[a-z0-9_]+(\[[a-z0-9_=,]*\])?$/.test(block)) { bad.push(`In „${raw.slice(0, 60)}“ fehlt der Name des Blocks`); continue; }
    const word = (rest.shift() || '').toLowerCase(), mode = MODES[word]; if (word && mode === undefined) { bad.push(`„${word}“ kenne ich nicht, erlaubt sind hollow, outline und walls`); continue; }
    const [a, b, c, d = a, e = b, f = c] = nums, lo = [Math.min(a, d), Math.min(b, e), Math.min(c, f)], hi = [Math.max(a, d), Math.max(b, e), Math.max(c, f)];
    if ([...lo, ...hi].some((v) => Math.abs(v) > WIDE)) { bad.push(`„${raw.slice(0, 60)}“ liegt zu weit weg. Die Zahlen zählen ab der Ecke des Baus (0 0 0), nicht ab der Mitte der Welt`); continue; }
    if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > MOST * 3) { bad.push(`„${raw.slice(0, 60)}“ ist zu groß`); continue; }
    for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) for (let z = lo[2]; z <= hi[2]; z++) {
      const side = x === lo[0] || x === hi[0] || z === lo[2] || z === hi[2], shell = side || y === lo[1] || y === hi[1], k = `${x} ${y} ${z}`; if ((mode === 'walls' && !side) || (mode === 'outline' && !shell) || (mode === 'keep' && at.has(k))) continue;
      at.delete(k); at.set(k, [x, y, z, mode === 'hollow' && !shell ? 'air' : block]);
    }
  }
  const blocks = [...at.values()], name = (b) => b[3].replace(/\[.*/, '');
  // the game itself adds the upper half of a door and the second half of a bed when one puts them down by hand
  for (const b of blocks) { const s = state(b[3]), id = name(b); if (TWO_HIGH.test(id) && s.half !== 'upper') { const up = at.get(`${b[0]} ${b[1] + 1} ${b[2]}`), t = `${id}[${Object.entries({ ...s, half: 'upper' }).map((x) => x.join('=')).join(',')}]`; if (!up) at.set(`${b[0]} ${b[1] + 1} ${b[2]}`, [b[0], b[1] + 1, b[2], t]); else if (name(up) !== id || state(up[3]).half !== 'upper') up[3] = t; } }
  const all = [...at.values()]; if (all.length > MOST) throw new Error(`Der Bauplan hat ${all.length} Blöcke, höchstens ${MOST} gehen auf einmal. Teile ihn auf.`);
  if (bad.length) throw new Error(`Im Bauplan stimmt etwas nicht, es wurde noch nichts gebaut:\n${bad.slice(0, 8).join('\n')}\nSo sieht eine Zeile aus: fill 0 0 0 6 0 6 oak_planks   oder   setblock 3 1 0 oak_door[facing=south]`); if (!all.some((b) => b[3] !== 'air')) throw new Error('Der Bauplan ist leer. Schreibe in plan jede Zeile wie: fill 0 0 0 6 0 6 oak_planks');
  const box = [0, 1, 2].map((i) => [Math.min(...all.map((b) => b[i])), Math.max(...all.map((b) => b[i]))]); return { blocks: all, box, lines: n };
}

/** What the building needs, biggest first: for the question to the user and for collecting. Upper halves do not count twice. */
function needs(blocks) { const m = new Map(); for (const b of blocks) { const id = b[3].replace(/\[.*/, ''); if (id === 'air' || state(b[3]).half === 'upper' && TWO_HIGH.test(id) || state(b[3]).part === 'head') continue; m.set(id, (m.get(id) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); }

/** Where 0 0 0 lies when the user names no place: the whole building in front of the figure, its floor level with the ground. */
function spot({ x, y, z, facing }, box) {
  const wide = box[0][1] - box[0][0], deep = box[2][1] - box[2][0], mid = (c, w, lo) => c - Math.floor(w / 2) - lo;
  const ox = facing === 'east' ? x + 3 - box[0][0] : facing === 'west' ? x - 3 - box[0][1] : mid(x, wide, box[0][0]), oz = facing === 'south' ? z + 3 - box[2][0] : facing === 'north' ? z - 3 - box[2][1] : mid(z, deep, box[2][0]); return [ox, y - 1 - (box[1][0] > 4 ? box[1][0] : 0), oz]; // some brains count the height from the sea, as the game does
}

module.exports = { expand, needs, spot };
