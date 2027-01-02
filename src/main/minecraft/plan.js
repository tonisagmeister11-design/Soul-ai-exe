'use strict';
// A building plan as the brain writes it, in the words of Minecraft's own commands: "fill 0 0 0 6 0 6 oak_planks" and
// "setblock 3 1 0 oak_door[facing=south]". The brain invents the building, this file only turns the lines into single blocks.

const MOST = 20000, WIDE = 200, MODES = { hollow: 'hollow', hohl: 'hollow', outline: 'outline', walls: 'walls', wände: 'walls', waende: 'walls', wand: 'walls', replace: '', keep: 'keep', destroy: '', solid: '', voll: '' };
const TWO_HIGH = /_door$|^(trowsgrass|large_fern|sunflower|lilac|rose_bush|peony)$/, state = (s) => Object.fromEntries((/\[(.*)\]/.exec(s) || ['', ''])[1].split(',').map((x) => x.split('=').map((y) => y.trim())).filter((x) => x[1]));

const list = (text) => { if (typeof text === 'string' && /^\s*\[\s*["[]/.test(text)) try { text = JSON.parse(text); } catch { text = text.replace(/^\s*\[|\]\s*$/g, '').replace(/"\s*,?\s*(?="|$)/g, '\n').replace(/"/g, ''); } return (Array.isArray(text) ? text.map((l) => (typeof l === 'string' ? l : Array.isArray(l) ? l.join(' ') : JSON.stringify(l))) : String(text || '').split(/\r?\n|;/)).map((l) => l.replace(/```\w*|^\s*[-*•]\s+|^\s*\d+[.)]\s+(?=\/?[a-z])/g, '').replace(/(^|\s)(#|\/\/).*$/, '').trim()).filter(Boolean); };

/** One line: { lo, hi, block, mode }, or what is wrong with it as a text. */
function line(raw) {
  const m = /^\/?(?:execute .* run )?(fill|setblock|block|set)\b\s*(.*)$/i.exec(raw.replace(/^((?:-?\d+[\s,]+){3})(fill|setblock)\s+/i, '$2 $1')); if (!m) return `Zeile „${raw.slice(0, 60)}“ beginnt nicht mit fill oder setblock`;
  const rest = m[2].replace(/\s*([[\]=,])\s*/g, '$1').replace(/(-?\d+)\s*,\s*(?=-?\d)/g, '$1 ').replace(/\b[xyz]\s*[=:]\s*(?=-?\d)/gi, '').replace(/\[(hollow|walls|outline|keep)\]/i, ' $1').replace(/(^|\s)block\s+(?=[a-z])/i, '$1').split(/\s+/), nums = []; while (rest.length && /^[~^]?-?\d*(\.\d+)?$/.test(rest[0]) && rest[0] !== '') nums.push(Math.floor(Number(rest.shift().replace(/[~^]/, '') || 0)));
  const fill = /^fill$/i.test(m[1]), want = fill ? 6 : 3; if (nums.length !== want) { if (fill && nums.length === 3) nums.push(...nums); else return `„${raw.slice(0, 60)}“ braucht ${want} Zahlen vor dem Block`; }
  const block = (rest.shift() || '').toLowerCase().replace(/^minecraft:/, ''); if (!/^[a-z0-9_]+(\[[a-z0-9_=,]*\])?$/.test(block)) return `In „${raw.slice(0, 60)}“ fehlt der Name des Blocks`;
  const word = (rest.shift() || '').toLowerCase(), mode = MODES[word]; if (word && mode === undefined) return `„${word}“ kenne ich nicht, erlaubt sind hollow, outline und walls`;
  const [a, b, c, d = a, e = b, f = c] = nums, lo = [Math.min(a, d), Math.min(b, e), Math.min(c, f)], hi = [Math.max(a, d), Math.max(b, e), Math.max(c, f)];
  if ([...lo, ...hi].some((v) => Math.abs(v) > WIDE)) return `„${raw.slice(0, 60)}“ liegt zu weit weg. Die Zahlen zählen ab der Ecke des Baus (0 0 0), nicht ab der Mitte der Welt`;
  if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > MOST * 3) return `„${raw.slice(0, 60)}“ ist zu groß`;
  if (fill && !word && /(_fence|_wall|^iron_bars)(\[|$)/.test(block) && hi[0] - lo[0] > 1 && hi[2] - lo[2] > 1) return { lo, hi, block, mode: 'walls', fill }; // nobody wants a field full of fence posts
  return { lo, hi, block, mode, fill };
}
/** The same fill again and again, only with other numbers: the brain has lost itself and would go on like this for a long time. */
const SAME = 16; function circling(lines) { let n = 0, was = ''; for (const l of lines) { const k = l.fill ? `${l.block} ${l.mode}` : ''; n = k && k === was ? n + 1 : 1; was = k; if (k && n >= SAME) return `Der Plan dreht sich im Kreis: ${SAME} Zeilen fill … ${l.block} hintereinander. Ein fill deckt eine ganze Fläche oder alle vier Wände auf einmal ab, ein Haus braucht davon nur wenige: für den Boden, für die Wände (walls) und für das Dach. Tür, Fenster und Licht kommen mit setblock dazu. ${/^air/.test(l.block) ? 'Der Platz ist schon frei, air brauchst du nur für Öffnungen. ' : ''}Schreibe jetzt einen neuen plan mit höchstens 4 Zeilen, nur für Boden und Wände, das Dach kommt im nächsten Aufruf`; } return ''; }
/** While the plan is still being written: can it only fail? */
function stuck(text) { const l = list(/\n[^\n]*$/.test(String(text || '')) ? String(text).replace(/\n[^\n]*$/, '') : '').map(line); return (l.length >= 3 && l.slice(0, 3).every((x) => typeof x === 'string')) || !!circling(l); }

/** Turns the text into [[x, y, z, 'name[state]'], …] around 0 0 0. Later lines replace earlier ones, as in the game. */
function expand(text) {
  const at = new Map(), bad = [], rows = list(text).map(line), n = rows.length, round = circling(rows); if (round) bad.push(round);
  for (const l of rows) {
    if (typeof l === 'string') { bad.push(l); continue; } const { lo, hi, block, mode } = l; if (round) continue;
    for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) for (let z = lo[2]; z <= hi[2]; z++) {
      const side = x === lo[0] || x === hi[0] || z === lo[2] || z === hi[2], shell = side || y === lo[1] || y === hi[1], k = `${x} ${y} ${z}`; if ((mode === 'walls' && !side) || (mode === 'outline' && !shell) || (mode === 'keep' && at.has(k))) continue;
      at.delete(k); at.set(k, [x, y, z, mode === 'hollow' && !shell ? 'air' : block]);
    }
  }
  const blocks = [...at.values()], name = (b) => b[3].replace(/\[.*/, '');
  // the game itself adds the upper half of a door and the second half of a bed when one puts them down by hand
  for (const b of blocks) { const s = state(b[3]), id = name(b); if (TWO_HIGH.test(id) && s.half !== 'upper') { const up = at.get(`${b[0]} ${b[1] + 1} ${b[2]}`), t = `${id}[${Object.entries({ ...s, half: 'upper' }).map((x) => x.join('=')).join(',')}]`; if (!up) at.set(`${b[0]} ${b[1] + 1} ${b[2]}`, [b[0], b[1] + 1, b[2], t]); else if (name(up) !== id || state(up[3]).half !== 'upper') up[3] = t; } }
  const all = [...at.values()]; if (all.length > MOST) throw new Error(`Der Bauplan hat ${all.length} Blöcke, höchstens ${MOST} gehen auf einmal. Teile ihn auf.`);
  if (bad.length) throw new Error(`Im Bauplan stimmt etwas nicht, es wurde noch nichts gebaut:\n${bad.slice(0, 8).join('\n')}\nSo sehen richtige Zeilen aus, erst die Zahlen, dann der Block:\nfill 2 0 1 7 0 5 stone_bricks\nfill 2 1 1 7 4 5 bricks walls\nsetblock 4 1 5 oak_door[facing=south]`); if (!all.length) throw new Error('Der Bauplan ist leer. Schreibe in plan Zeilen wie: fill 2 0 1 7 0 5 stone_bricks');
  const box = [0, 1, 2].map((i) => [Math.min(...all.map((b) => b[i])), Math.max(...all.map((b) => b[i]))]); return { blocks: all, box, lines: n };
}

/** What the building needs, biggest first: for the question to the user and for collecting. Upper halves do not count twice. */
function needs(blocks) { const m = new Map(); for (const b of blocks) { const id = b[3].replace(/\[.*/, ''); if (id === 'air' || state(b[3]).half === 'upper' && TWO_HIGH.test(id) || state(b[3]).part === 'head') continue; m.set(id, (m.get(id) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); }

/** Where 0 0 0 lies when the user names no place: the whole building in front of the figure, its floor level with the ground. */
function spot({ x, y, z, facing }, box) {
  const wide = box[0][1] - box[0][0], deep = box[2][1] - box[2][0], mid = (c, w, lo) => c - Math.floor(w / 2) - lo;
  const ox = facing === 'east' ? x + 3 - box[0][0] : facing === 'west' ? x - 3 - box[0][1] : mid(x, wide, box[0][0]), oz = facing === 'south' ? z + 3 - box[2][0] : facing === 'north' ? z - 3 - box[2][1] : mid(z, deep, box[2][0]); return [ox, y - 1, oz];
}

module.exports = { expand, needs, spot, stuck };
