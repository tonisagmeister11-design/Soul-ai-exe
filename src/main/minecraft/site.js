'use strict';
// Keeps the parts of one building together and measures what stands. A small brain sends its house row by row and believes it is
// finished when only the lowest row of the walls is there. This file never builds anything itself, it only says what is missing.
const plan = require('./plan');

const THIN = /torch|lantern$|carpet$|rail$|sign$|ladder$|button$|^lever$|pressure_plate$|_tulip$|^(poppy|dandelion|cornflower|allium|azure_bluet|oxeye_daisy|lily_of_the_valley|blue_orchid|short_grass|fern|vine|flower_pot|redstone_wire|campfire|air)$|fence(_gate)?$|_wall$|banner$|chain$|candle$|_bed$|^potted_/, LIGHT = /torch|lantern|glowstone|lamp|candle|campfire|shroomlight|froglight|end_rod|copper_bulb/, PANE = /glass|^iron_bars$/;
const HOME = /haus|häus|hütte|villa|bungalow|cottage|house|\bhome\b|cabin|hof\b/i, BUILDING = new RegExp(`${HOME.source}|turm|türm|burg|schloss|schlösser|tempel|kirche|stall|scheune|laden|tower|castle`, 'i'), ANOTHER = new RegExp(`(zweite[nrs]?|weitere[nrs]?|neue[nrs]?|andere[nrs]?|noch (ein|eine|einen)|another|second|new)\\s+(\\S+\\s+){0,2}\\S*(${BUILDING.source}|brücke|statue|mauer)`, 'i');
const key = (x, y, z) => `${x} ${y} ${z}`, bare = (s) => s.replace(/\[.*/, ''), textOf = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((b) => b.text || '').join(' '));
/** What the user said last, without what Soul adds to it. */
const wish = (conv) => { const m = ((conv && conv.messages) || []).filter((x) => x.role === 'user' && !/^\s*(\[(System|Selbstkontrolle)|<tool_response>)/.test(textOf(x))).pop(); return m ? textOf(m).replace(/<(bisheriger_verlauf|kontext)>[\s\S]*?<\/\1>/g, '').trim() : ''; };

/** blocks: Map "x y z" -> name. The heights count from the corner of the plan. */
function survey(blocks, { home = true } = {}) {
  const all = [...blocks].map(([k, v]) => [...k.split(' ').map(Number), bare(v)]).filter((b) => b[3] !== 'air'); if (!all.length) return null;
  const lo = [0, 1, 2].map((i) => Math.min(...all.map((b) => b[i]))), hi = [0, 1, 2].map((i) => Math.max(...all.map((b) => b[i]))), name = new Map(all.map((b) => [key(b[0], b[1], b[2]), b[3]])), full = (x, y, z) => { const n = name.get(key(x, y, z)); return !!n && !THIN.test(n); };
  /** The places of one height that lie behind walls. A gap of one block between two walls counts as a doorway. */
  const room = (y, plug) => {
    const shut = (x, z) => full(x, y, z) || (plug && ((full(x - 1, y, z) && full(x + 1, y, z)) || (full(x, y, z - 1) && full(x, y, z + 1)))), out = new Set(), go = [[lo[0] - 1, lo[2] - 1]]; out.add(`${lo[0] - 1} ${lo[2] - 1}`);
    while (go.length) { const [x, z] = go.pop(); for (const [a, b] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) { const k = `${a} ${b}`; if (a < lo[0] - 1 || a > hi[0] + 1 || b < lo[2] - 1 || b > hi[2] + 1 || out.has(k) || shut(a, b)) continue; out.add(k); go.push([a, b]); } }
    const ins = []; for (let x = lo[0]; x <= hi[0]; x++) for (let z = lo[2]; z <= hi[2]; z++) if (!shut(x, z) && !out.has(`${x} ${z}`)) ins.push([x, z]); return ins;
  };
  const sized = () => { const rows = []; for (let y = lo[1]; y <= hi[1] && rows.length < 14; y++) rows.push(`${y}: ${all.filter((b) => b[1] === y).length || 'leer'}`); return { size: lo.map((v, i) => hi[i] - v + 1), rows: rows.join(', ') }; };
  const lacks = [], rooms = new Map(); for (let y = lo[1]; y <= hi[1]; y++) { const r = room(y, true); if (r.length > 1) rooms.set(y, r); }
  const first = rooms.size ? Math.min(...rooms.keys()) : null;
  // Walls stand all around, but the room is filled or has windows and doors in its middle: one exact line clears it, everything else comes later
  const edge = []; for (let x = lo[0]; x <= hi[0]; x++) for (let z = lo[2]; z <= hi[2]; z++) if (x === lo[0] || x === hi[0] || z === lo[2] || z === hi[2]) edge.push([x, z]);
  const ring = (y) => edge.filter(([x, z]) => full(x, y, z)).length >= edge.length * 0.8, ground = lo[1] + 1, upto = Math.min(ground + 2, hi[1] > ground + 2 ? hi[1] - 1 : hi[1]), space = (hi[0] - lo[0] - 1) * (hi[2] - lo[2] - 1);
  if (space >= 4 && upto >= ground && ring(ground)) {
    const inner = all.filter(([x, y, z, n]) => x > lo[0] && x < hi[0] && z > lo[2] && z < hi[2] && y >= ground && y <= upto && !THIN.test(n)), odd = inner.filter((b) => PANE.test(b[3]) || /_door$/.test(b[3]));
    if (odd.length > 1 || inner.filter((b) => b[1] > ground).length > space * (upto - ground) * 0.5 || (upto === ground && inner.length > space * 0.5)) {
      const b = odd[0] || inner[0]; return { ...sized(), lacks: [`ein freier Raum: Innen stehen ${inner.length} Blöcke im Weg, zum Beispiel ${b[3]} bei ${b.slice(0, 3).join(' ')}. „fill ${lo[0] + 1} ${ground} ${lo[2] + 1} ${hi[0] - 1} ${upto} ${hi[2] - 1} air“ macht innen frei, Wände und Dach bleiben stehen.${odd.length ? ` Fenster und Tür gehören in die Wände, also an x ${lo[0]}, x ${hi[0]}, z ${lo[2]} oder z ${hi[2]}` : ''}`] };
    }
  }
  if (first === null) { const mass = all.filter((b) => b[1] === lo[1] + 1).length, area = (hi[0] - lo[0] + 1) * (hi[2] - lo[2] + 1); lacks.push(mass > area * 0.8 && area > 9 ? `ein Raum: Innen ist alles ausgefüllt. „fill ${lo[0] + 1} ${lo[1] + 1} ${lo[2] + 1} ${hi[0] - 1} ${Math.max(hi[1], lo[1] + 1)} ${hi[2] - 1} air“ macht innen frei und lässt die Wände stehen` : 'Wände, die rundherum geschlossen sind'); } else {
    const range = (i) => `${'xz'[i]} ${Math.min(...rooms.get(first).map((c) => c[i]))} bis ${Math.max(...rooms.get(first).map((c) => c[i]))}`;
    let top = first; while (rooms.has(top + 1)) top++; const cells = rooms.get(first), over = cells.map(([x, z]) => { for (let y = first + 1; y <= hi[1]; y++) if (full(x, y, z)) return y; return null; }), holes = cells.filter((c, i) => over[i] === null), low = Math.min(...over.filter((v) => v !== null));
    if (top - first + 1 < 3 && !(holes.length < cells.length && low - first >= 3)) lacks.push(`höhere Wände: Sie gehen nur von Höhe ${first} bis ${top}, ein Raum braucht mindestens 3`); else if (Number.isFinite(low) && low > top + 1) lacks.push(`die Wand zwischen Höhe ${top} und dem Dach auf Höhe ${low}, dort ist es ringsum offen`);
    if (holes.length === cells.length) lacks.push(`ein Dach über dem Raum, ab Höhe ${top + 1}: Über ${range(0)} und ${range(1)} ist alles offen`); else if (holes.length) lacks.push(`Dach an ${holes.length} Stellen, zum Beispiel über ${holes[0][0]} ${holes[0][1]} (x z)`);
    const doors = all.filter((b) => /_door$/.test(b[3]) && !/_door$/.test(name.get(key(b[0], b[1] - 1, b[2])) || '')), free = (x, y, z) => !full(x, y, z) && !full(x, y + 1, z);
    if (doors.length) { const stuck = doors.find(([x, y, z]) => !(free(x - 1, y, z) && free(x + 1, y, z)) && !(free(x, y, z - 1) && free(x, y, z + 1))); if (stuck) { // in a corner nobody gets in: name the wall where the door belongs
        const [x, y, z] = stuck, ex = x === lo[0] || x === hi[0], ez = z === lo[2] || z === hi[2], wall = (all.find((b) => b[1] === y && (b[0] === x || b[2] === z) && !THIN.test(b[3]) && !/_door$/.test(b[3]) && !PANE.test(b[3])) || [])[3] || 'stone';
        lacks.push(ex && ez ? `ein Eingang: Die Tür bei ${x} ${y} ${z} steht in der Ecke, da kommt niemand hinein. Setze dort wieder ${wall} (auf Höhe ${y} und ${y + 1}) und die Tür in die Wand z ${z}, mit x zwischen ${lo[0] + 1} und ${hi[0] - 1}` : `freier Platz vor und hinter der Tür bei ${x} ${y} ${z}`);
      } const high = doors.every((d) => d[1] !== first); if (high) lacks.push(`eine Tür auf Höhe ${first}: Die jetzige steht auf Höhe ${doors[0][1]}`); }
    else if (room(first, false).length > 1 || (rooms.has(first + 1) && room(first + 1, false).length > 1)) lacks.push('ein Eingang: eine Tür, 2 hoch');
    // a torch or a lantern needs something to hold on to, otherwise it falls off in the game
    const held = ([x, y, z, n]) => { if (y <= 1 && !/wall_torch$/.test(n)) return true; const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => full(x + a, y, z + b)); return /wall_torch$/.test(n) ? side : /torch$/.test(n) ? full(x, y - 1, z) : /lantern$/.test(n) && !/^(sea_|jack_o_)/.test(n) ? full(x, y - 1, z) || full(x, y + 1, z) || name.has(key(x, y + 1, z)) || name.has(key(x, y - 1, z)) : true; };
    const lights = all.filter((b) => LIGHT.test(b[3])), loose = lights.find((b) => !held(b)), down = ([x, y, z]) => { let h = y; while (h > lo[1] && !full(x, h - 1, z)) h--; return h; };
    if (home) { if (!all.some((b) => PANE.test(b[3]))) lacks.push('Fenster'); if (!lights.some(held)) lacks.push(loose ? `Licht, das hält: ${loose[3]} bei ${loose.slice(0, 3).join(' ')} schwebt und fällt ab. Richtig ist „setblock ${loose[0]} ${down(loose)} ${loose[2]} ${loose[3].replace('wall_', '')}“` : 'Licht'); }
  }
  return { ...sized(), lacks };
}

// every message works on a fresh copy of the conversation, so its id counts, not the object
const sites = new Map(), who = (conv) => (conv && conv.id) || conv, keep = (conv, s) => { const k = who(conv); sites.delete(k); sites.set(k, s); if (sites.size > 40) sites.delete(sites.keys().next().value); };
/** Where the plan goes: to the place the brain names, to the building it has begun, or in front of the figure. */
function anchor(conv, now, box, given) {
  const old = conv && sites.get(who(conv)), want = wish(conv), near = old && old.world === (now.name || '') && Math.hypot(now.x - old.at[0], now.z - old.at[2]) < 90, other = near && want !== old.want && ANOTHER.test(want);
  if (given) { const same = near && !other && given.every((v, i) => v + box[i][0] <= old.hi[i] + 6 && v + box[i][1] >= old.lo[i] - 6); return { given: true, at: given, site: same ? old : null, same: same && given.every((v, i) => v === old.at[i]) }; }
  // some brains count the height from the sea, as the game does: 60 is then their floor
  const low = box[1][0], put = (base, lift) => ({ base, lift, at: [base[0], base[1] - lift, base[2]] });
  if (near && !other) return { ...put(old.at, old.lift && low > old.lift - 4 ? old.lift : 0), site: old, same: true };
  const at = plan.spot(now, box); if (other) while ([0, 2].every((i) => at[i] + box[i][0] <= old.hi[i] + 2 && at[i] + box[i][1] >= old.lo[i] - 2)) at[0]++; return { ...put(at, low > 4 ? low : 0), site: null, same: false };
}
/** The building itself, without a fence around it or flowers in front: [from, to] for x y z, counted from its corner. */
const core = (s) => { const l = [...s.map].filter(([, n]) => !THIN.test(bare(n))).map(([k]) => k.split(' ').map(Number)); return [0, 1, 2].map((i) => (l.length ? [Math.min(...l.map((p) => p[i])), Math.max(...l.map((p) => p[i]))] : [0, 0])); };
const reach = (s) => { const [x, , z] = core(s); return `x ${x[0]} bis ${x[1]}, z ${z[0]} bis ${z[1]}`; };
/** A fence or a path goes around the building, not through its walls. Returns what is wrong, or ''. */
const AROUND = /zaun|zäun|hecke|fence|\bweg\b|garten|beet|pool|teich/i, GATE = /_fence_gate$/;
function clash(conv, a, blocks) {
  const s = a.site, want = wish(conv); if (!s || !AROUND.test(want) || want === s.want) return ''; const rel = (b) => [0, 1, 2].map((i) => b[i] + a.at[i] - s.at[i]), was = (b) => s.map.get(key(...rel(b))) || '', fence = [...s.map].filter(([, n]) => /_fence$/.test(bare(n))).map(([k, n]) => [...k.split(' ').map(Number), bare(n)]);
  const gate = blocks.find((b) => GATE.test(bare(b[3])) && !/_fence(_gate)?$/.test(bare(was(b))));
  if (gate && fence.length && blocks.every((b) => GATE.test(bare(b[3])))) { // the gate belongs into the fence, as near to the door as possible, but not into a corner
    const g = rel(gate), d = [...s.map].filter(([, n]) => /_door$/.test(bare(n))).map(([k]) => k.split(' ').map(Number))[0] || g, line = fence.filter(([x, y, z]) => ['1 0', '0 1'].some((v) => { const [p, q] = v.split(' ').map(Number); return [1, -1].every((m) => fence.some((f) => f[1] === y && f[0] === x + p * m && f[2] === z + q * m)); })).sort((p, q) => Math.hypot(p[0] - d[0], p[2] - d[2]) - Math.hypot(q[0] - d[0], q[2] - d[2]))[0];
    const has = [...s.map].find(([, n]) => GATE.test(bare(n))); if (has) return `Es wurde nichts gebaut: Der Zaun hat schon ein Tor bei ${has[0]}. Er ist fertig.`;
    return line ? `Es wurde nichts gebaut: Bei ${g.join(' ')} ist kein Zaun. Das Tor ersetzt einen Pfosten im Zaun, am nächsten an der Tür ist „setblock ${line.slice(0, 3).join(' ')} ${bare(gate[3])}“.` : '';
  }
  const hit = blocks.filter((b) => { const n = was(b); return n && !THIN.test(bare(n)) && rel(b)[1] > 0 && bare(n) !== bare(b[3]); }), [x, , z] = core(s);
  return hit.length ? `Es wurde nichts gebaut: Diese Zeilen würden ${hit.length} Blöcke vom Bau ersetzen. Der Bau reicht von ${reach(s)}, ab seiner Ecke 0 0 0 gezählt. Bleib mit den Zahlen außerhalb davon. Rundherum geht so: „fill ${x[0] - 2} 1 ${z[0] - 2} ${x[1] + 2} 1 ${z[1] + 2} ${bare((blocks.find((b) => b[3] !== 'air' && !GATE.test(bare(b[3]))) || [])[3] || 'oak_fence')} walls“.` : '';
}
/** A torch in mid-air falls off in the game. It is put on the next block below it, and the answer says so. Changes the blocks. */
function settle(a, blocks) {
  const s = a.site, rel = (b) => [0, 1, 2].map((i) => b[i] + a.at[i] - (s ? s.at : a.base || a.at)[i]), here = new Map(s ? s.map : []), moved = []; for (const b of blocks) { const k = key(...rel(b)); if (b[3] === 'air') here.delete(k); else here.set(k, b[3]); }
  const solid = (x, y, z) => { const n = here.get(key(x, y, z)); return !!n && !THIN.test(bare(n)); };
  for (const b of blocks) {
    if (!/^(\w+_)?torch$/.test(bare(b[3])) || /wall_torch/.test(b[3])) continue; const [x, y, z] = rel(b); if (y <= 1 || solid(x, y - 1, z)) continue; let h = y - 1; while (h > 1 && !solid(x, h - 1, z)) h--; // y 0 is the ground itself
    if (here.has(key(x, h, z))) continue; here.delete(key(x, y, z)); here.set(key(x, h, z), b[3]); b[1] -= y - h; moved.push(`${bare(b[3])} von ${x} ${y} ${z} auf ${x} ${h} ${z}`);
  }
  return moved.length ? `\nFackeln halten nicht in der Luft, Soul hat sie auf den Boden gestellt: ${moved.slice(0, 4).join(', ')}.` : '';
}
/** said: the answer of the game. It names blocks that could not be set („torch bei 1 2 3“), these do not count.
 * Notes what now stands and says what the building still lacks. */
function built(conv, now, a, blocks, said = '') {
  const n = /(\d+) von (\d+)/.exec(said), gone = new Set([...(/Nicht geklappt([\s\S]*)/.exec(said) || ['', ''])[1].matchAll(/ bei (-?\d+) (-?\d+) (-?\d+)/g)].map((m) => m.slice(1).join(' '))); if (n && n[1] === '0') return '';
  const s = a.site || { at: a.base || a.at, lift: a.lift || 0, world: now.name || '', want: wish(conv), map: new Map(), lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
  for (const b of blocks) { const p = [0, 1, 2].map((i) => b[i] + a.at[i]), k = key(p[0] - s.at[0], p[1] - s.at[1], p[2] - s.at[2]); if (gone.has(p.join(' '))) continue; if (b[3] === 'air') s.map.delete(k); else s.map.set(k, b[3]); p.forEach((v, i) => { s.lo[i] = Math.min(s.lo[i], v); s.hi[i] = Math.max(s.hi[i], v); }); } if (n && n[2] - n[1] > gone.size) s.torn = true; if (conv) keep(conv, s);
  const want = wish(conv) || '', about = BUILDING.test(want) ? want : ''; s.open = null; if (!about) return ''; const m = survey(s.map, { home: HOME.test(about) }); if (!m) return ''; if (m.lacks.length) s.open = { want, lacks: m.lacks };
  return `\n${s.torn ? 'Nach deinen Plänen, nicht alle Blöcke ließen sich setzen' : 'Gemessen'}: Der ganze Bau ist bisher ${m.size[0]} breit, ${m.size[2]} tief, ${m.size[1]} hoch, ${reach(s)}. Blöcke je Höhe: ${m.rows}. ${m.lacks.length ? `Es fehlt noch: ${m.lacks.join('; ')}. Baue das gleich weiter, ab derselben Ecke, mit höchstens 8 Zeilen.` : 'Wände, Dach und Eingang sind da, der Bau ist fertig. Setze nichts mehr in den Raum oder an die Tür. Fehlt nichts, was der Nutzer verlangt hat, dann sag ihm jetzt kurz, was da steht.'}`;
}

/** What the building of this message still lacks: saying „fertig“ now would be untrue. */
const open = (conv) => { const s = conv && sites.get(who(conv)); return s && s.open && s.open.want === wish(conv) ? s.open.lacks : []; };

module.exports = { survey, anchor, built, clash, settle, wish, open };
