'use strict';
// Plays Minecraft for the user: moves their figure in the running game through the companion mod "Soul Spieler". What to do,
// and what a building looks like, is decided by the brain; the mod only walks, digs, crafts and builds step by step.
const fs = require('fs');
const path = require('path');
const { z } = require('zod/v4');
const L = require('../java/launcher');
const G = require('./launcher');
const M = require('../minecraft/spieler');
const plan = require('../minecraft/plan');
const S = require('../minecraft/site');
const line = require('../minecraft/play');

const ACTIONS = ['look', 'go', 'follow', 'mine', 'tunnel', 'craft', 'smelt', 'build', 'place', 'use', 'take', 'store', 'attack', 'eat', 'sleep', 'hold', 'drop', 'chat', 'wait', 'worlds', 'open', 'respawn', 'stop', 'setup'];
const DOES = { look: 'sieht sich um', go: 'geht', follow: 'geht mit', mine: 'baut ab', tunnel: 'gräbt einen Stollen', craft: 'craftet', smelt: 'schmilzt', build: 'baut', place: 'setzt', use: 'benutzt', take: 'nimmt aus der Truhe', store: 'legt in die Truhe', attack: 'kämpft', eat: 'isst', sleep: 'schläft', hold: 'nimmt in die Hand', drop: 'lässt fallen', chat: 'schreibt', wait: 'wartet', worlds: 'sieht nach Welten', open: 'öffnet die Welt', respawn: 'steht wieder auf' };
const nap = (ms, signal) => new Promise((ok) => { const t = setTimeout(ok, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); }), say = (text, isError = false) => ({ text, isError, display: { type: 'text', text } });
/** "oak_planks 5", "3x stone": small brains put the number into the name. */
const WAYS = { n: 'north', nord: 'north', norden: 'north', s: 'south', süd: 'south', süden: 'south', sued: 'south', sueden: 'south', o: 'east', e: 'east', ost: 'east', osten: 'east', w: 'west', west: 'west', westen: 'west', north: 'north', south: 'south', east: 'east' }, way = (v) => WAYS[String(v || '').trim().toLowerCase()];
function amount(inp) {
  if (['go', 'tunnel'].includes(inp.action) && !inp.direction && way(inp.what)) { const { what, ...rest } = inp; return { ...rest, direction: way(what) }; } // „go, what = north“
  if (!inp.what || !['mine', 'craft', 'smelt', 'take', 'store', 'attack', 'drop'].includes(inp.action)) return inp; const s = String(inp.what).trim(), m = /^(\D.*?)[\s;,:]+x?(\d{1,4})x?$/i.exec(s), f = !m && /^(\d{1,4})\s*(?:x\s+|x(?=[a-z_]{3})|×\s*|\s)(.+)$/i.exec(s);
  return m || f ? { ...inp, what: (m ? m[1] : f[2]).trim(), count: inp.count > 1 ? inp.count : Math.max(1, +(m ? m[2] : f[1])) } : inp;
}
const servers = new Set(); // where the user has agreed to a computer playing, until Soul is closed
const has = (i) => L.mods(i.dir).some((m) => m.on && m.id === M.ID), HOWTO = 'Öffne den Launcher mit minecraft_launcher (action open), wähle dort das Profil und drücke Spielen. Anmelden macht der Nutzer selbst. Danach minecraft_play noch einmal, es wartet auf das Spiel.';

/** Puts the companion mod into the profile the user plays with; a profile without Fabric gets one of its own. */
async function setup(ctx, want) {
  const all = G.places(ctx), fabric = (i) => ['fabric', 'quilt'].includes(i.loader); let inst = want ? G.pick(all, want, false) : all.find((i) => fabric(i) && M.can(i.mc)) || null, made = false;
  if (!inst || !fabric(inst)) {
    const mc = (inst && inst.mc) || (all.find((i) => M.can(i.mc)) || {}).mc || M.BUILDS[0].mc; if (!M.can(mc)) throw new Error(`Für Minecraft ${mc} gibt es den Mitspieler nicht, er läuft mit ${M.KNOWN}. Richte ein neues Profil ein: minecraft_launcher, action setup, loader fabric.`);
    inst = await G.setup(ctx, { loader: 'fabric', mc, note: 'Dazu kommt die kleine Mod „Soul Spieler“, mit der Soul deine Figur steuern kann. Sie hört nur auf diesen PC.' }); made = true;
  } if (!M.can(inst.mc)) throw new Error(`${G.title(inst)}: Dafür gibt es den Mitspieler nicht, er läuft mit ${M.KNOWN}. Richte ein neues Profil ein: minecraft_launcher, action setup, loader fabric.`);
  if (!made) await G.ask(ctx, `„Soul Spieler“ in ${G.title(inst)} einbauen`, `Eine kleine Mod, mit der Soul deine Figur steuern kann. Sie hört nur auf diesen PC und tut nur etwas, wenn du Soul darum bittest. Mit einer Lauftaste übernimmst du sofort wieder selbst.\n→ ${path.join(inst.dir, 'mods')}`);
  const jar = await M.jarFor(ctx, inst.mc), info = L.modInfo(fs.readFileSync(jar), 'soul-spieler.jar'); await G.place(ctx, inst, [{ kind: 'mods', file: 'soul-spieler.jar', buf: fs.readFileSync(jar), title: info.name, version: info.version, info }]); return { inst, made };
}

/** The line to the game. Without a game, or without the mod in it, the answer says what to do next. */
async function reach(ctx, inp) {
  const dirs = () => G.places(ctx).map((i) => i.dir); let l = await line.connect(dirs()); if (l) return { l };
  const all = G.places(ctx), ready = all.filter(has), on = await G.running(), up = on.game;
  if (!ready.length || (inp.profile && !has(G.pick(all, inp.profile, false)))) { const s = await setup(ctx, inp.profile); return { text: `„Soul Spieler“ ist eingebaut in ${G.title(s.inst)}.${up ? ' Minecraft läuft gerade noch ohne die Mod: Der Nutzer muss es beenden und mit diesem Profil neu starten.' : ''} ${HOWTO}` }; }
  if (up || on.launcher) { const label = 'Auf Minecraft warten'; ctx.progress({ phase: 'step', label, state: 'on' }); for (let i = 0; i < (up ? 60 : 14) && !l && !ctx.signal.aborted; i++) { await nap(1500, ctx.signal); l = await line.connect(dirs()); } ctx.progress({ phase: 'step', label, state: l ? 'done' : 'fail' }); if (l) return { l }; if (up) return { text: `Minecraft läuft, aber ohne „Soul Spieler“. Es wurde mit einem anderen Profil gestartet oder schon vor dem Einbauen. Der Nutzer muss es beenden und mit ${G.title(ready[0])} neu starten.`, isError: true }; }
  return { text: `Minecraft ist nicht offen. Gebraucht wird das Profil ${G.title(ready[0])}. ${HOWTO}`, isError: true };
}

const tools = () => [{
  name: 'minecraft_play', kind: 'pc', mutating: true,
  description: 'Spielt Minecraft für den Nutzer: steuert seine Figur im offenen Spiel. Beginne mit look (Ort, Leben, Gepäck, Umgebung mit Koordinaten). Jede Aktion läuft, bis sie fertig ist, und sagt, was wirklich passiert ist. Namen englisch wie im Spiel (oak_log, iron_ore, cow). go: zu x y z, zu what (Block, Tier, Spieler) oder direction + count. mine: count mal what abbauen, oder den Block bei x y z. tunnel: Stollen graben (direction, count, to_y = Zielhöhe). craft: what = was am Ende herauskommen soll (stone_pickaxe), count; Bretter, Stöcke und Werkbank entstehen dabei von selbst. smelt: what, count. build: bauen nach plan. place, use: what, auch bei x y z. take, store: Truhe, ohne what nur ansehen. attack: what = monster oder Tier. eat, sleep, hold, drop, follow. chat: text, mit / ein Befehl. wait: seconds. worlds, open (what = Name der Welt), respawn, stop. setup: Soul ins Spiel einbauen, geschieht sonst von selbst.',
  schema: z.object({
    action: z.enum(ACTIONS), what: z.string().max(80).optional(), count: z.number().min(1).max(2304).optional(), x: z.number().optional(), y: z.number().optional(), z: z.number().optional(), direction: z.preprocess(way, z.enum(['north', 'south', 'east', 'west']).optional()).optional(), to_y: z.number().optional(), seconds: z.number().min(1).max(3600).optional(),
    with: z.string().max(60).optional().describe('nur use: Gegenstand in der Hand'), text: z.string().max(250).optional().describe('nur chat'),
    plan: z.preprocess((v) => (Array.isArray(v) ? v.map((l) => (typeof l === 'string' ? l : Array.isArray(l) ? l.join(' ') : JSON.stringify(l))).join('\n') : v), z.string()).optional().describe('nur build: dein eigener Entwurf, je Aufruf höchstens 8 Zeilen wie „fill 2 0 1 7 0 5 stone_bricks“ (von Ecke bis Ecke), „fill 2 1 1 7 4 5 bricks walls“ (nur die vier Wände, auch hollow) und „setblock 4 1 5 oak_door[facing=south]“. 0 0 0 ist die Ecke des Baus, y 0 der Fußboden, y 1 die erste Reihe der Wände. Spätere Zeilen ersetzen frühere, air macht Öffnungen. x y z daneben = Ort der Ecke, leer = vor der Figur'),
    partly: z.boolean().optional().describe('nur build: auch anfangen, wenn Material fehlt'), profile: z.string().optional().describe('nur setup'),
  }),
  short: (i) => ({ ...i, plan: [...new Set(String(i.plan).split('\n').filter((l) => l.trim()))].slice(0, 2).join('\n') + '\n…' }), // what stays in the conversation: a brain copies its own endless lines again
  peek: (i) => !!i && typeof i.plan === 'string' && plan.stuck(i.plan),
  async run(given, ctx) {
    const inp = amount(given), a = inp.action; let design = null, place = null; if (a === 'build') { if (!inp.plan) throw new Error('Für build fehlt plan: Entwirf den Bau und schreibe ihn Zeile für Zeile, zum Beispiel „fill 0 0 0 6 0 6 oak_planks“.'); design = plan.expand(inp.plan); } // before anything else: a wrong plan is corrected without the game
    if (a === 'setup') { await ctx.perms.require('system', { title: 'Minecraft-Profile nachsehen', detail: 'Liest Profile, Versionen und Mods, keine Anmeldedaten.', grantKey: 'minecraft-status' }); if (!inp.profile && await line.connect(G.places(ctx).map((i) => i.dir))) return say('„Soul Spieler“ ist schon eingebaut, das Spiel ist offen und mit Soul verbunden. Mach jetzt weiter mit minecraft_play, action look.'); const s = await setup(ctx, inp.profile); return say(`„Soul Spieler“ ist eingebaut in ${G.title(s.inst)}. ${HOWTO}`); }
    await ctx.perms.require('input', { title: 'Minecraft spielen', detail: 'Soul steuert deine Figur im offenen Spiel. Mit einer Lauftaste, Stopp oder Not-Aus spielst du sofort selbst weiter.', grantKey: 'minecraft-play' });
    const r = await reach(ctx, inp); if (!r.l) return say(r.text, r.isError); const l = r.l, now = await line.hello(l), args = {};
    if (!now.world && !['worlds', 'open', 'stop'].includes(a)) { const w = await l.ask('worlds', {}, { limit: 8000 }); return say(`Minecraft ist offen, aber noch keine Welt. ${w.text} Öffne eine mit action open und what = Name.`, true); }
    if (now.world && !now.alone && a !== 'stop') {
      const where = now.server || 'ein fremder Server'; if (!servers.has(where)) { await ctx.perms.require('input', { title: 'Auf diesem Server für dich spielen?', detail: `${where}\n\nDas ist nicht deine eigene Welt. Viele Server verbieten, dass ein Programm die Figur steuert, und sperren Spieler dafür. Erlaube es nur, wenn es dort in Ordnung ist.`, consent: true }); servers.add(where); }
      if (a === 'chat') await ctx.perms.require('input', { title: inp.text && inp.text.startsWith('/') ? 'Befehl auf dem Server geben?' : 'Auf dem Server schreiben?', detail: `${inp.text || ''}\n\nServer: ${where}`, consent: true });
    }
    for (const k of ['what', 'count', 'x', 'y', 'z', 'direction', 'to_y', 'seconds', 'with', 'text', 'partly']) if (inp[k] !== undefined && inp[k] !== '') args[k] = inp[k]; let after = '', label = `Soul ${DOES[a] || a}${inp.what ? `: ${inp.what}` : ''}`;
    if (design) {
      place = S.anchor(ctx.conv, now, design.box, inp.x !== undefined && inp.y !== undefined && inp.z !== undefined ? [inp.x, inp.y, inp.z].map(Math.floor) : null); if (!place.site && design.blocks.every((b) => b[3] === 'air') && !place.given) throw new Error('Hier steht noch nichts von dir, und der Platz ist schon frei. Schreibe in plan, was gebaut werden soll, zum Beispiel Boden und Wände.'); const wrong = S.clash(ctx.conv, place, design.blocks); if (wrong) throw new Error(wrong); const put = S.settle(place, design.blocks); const at = place.at; for (const k of ['x', 'y', 'z', 'what', 'count']) delete args[k]; args.blocks = design.blocks.map((b) => [b[0] + at[0], b[1] + at[1], b[2] + at[2], b[3]]);
      const s = design.box.map((d) => d[1] - d[0] + 1); label = `Soul baut: ${design.blocks.length} Blöcke`; after = `\nDiese Zeilen: ${s[0]} breit, ${s[2]} tief, ${s[1]} hoch. ${place.same ? `Gleicher Bau wie eben, die Ecke 0 0 0 bleibt bei ${(place.base || at).join(' ')}. Für einen anderen Platz gib x, y, z an.` : `Die Ecke 0 0 0 liegt bei ${(place.base || at).join(' ')}. Weitere Teile desselben Baus zählen wieder ab dieser Ecke.`}` + put;
    }
    let step = ''; const show = (t) => { if (step && step !== t) ctx.progress({ phase: 'step', label: step, state: 'done' }); step = t; ctx.progress({ phase: 'step', label: t, state: 'on' }); }; let last = 0;
    const res = await l.ask(a, args, { label, signal: ctx.signal, limit: ((a === 'wait' || a === 'follow' ? inp.seconds || 60 : 0) + 900) * 1000, say: (t) => { if (!step || Date.now() - last > 4000) { last = Date.now(); show(t); } } }).catch((e) => { if (step) ctx.progress({ phase: 'step', label: step, state: 'fail' }); throw e; });
    if (step) ctx.progress({ phase: 'step', label: step, state: res.ok ? 'done' : 'fail' }); ctx.perms.log({ type: 'minecraft-play', action: a, detail: [inp.what, inp.text, design && `${design.blocks.length} Blöcke`].filter(Boolean).join(' '), result: res.text.slice(0, 200) }); if (place && res.ok) after += S.built(ctx.conv, now, place, design.blocks, res.text); if (res.ok && ['mine', 'craft', 'smelt'].includes(a) && inp.what) after += `\nWollte der Nutzer genau ${inp.count ? inp.count + 'x ' : ''}${inp.what}, dann ist das erledigt: Antworte ihm jetzt, ohne weiterzuspielen.`; return say(res.text + (res.ok ? after : ''), !res.ok);
  },
}];

module.exports = { tools, setup, servers, amount };
