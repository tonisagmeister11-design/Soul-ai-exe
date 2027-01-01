'use strict';
// Using the PC like a person: open things, look at the screen, click, type, draw, manage windows.
const os = require('os');
const fs = require('fs');
const path = require('path');
const { z } = require('zod/v4');
const { parseKeys } = require('../helpers/pc');
const { projectDir } = require('./files');
const { findCanvas, findPalette, assign, overlap } = require('../canvas');

const num = z.number();
const RUNNABLE = /\.(exe|bat|cmd|ps1|vbs|msi|scr|com|js|jse|wsf|hta|reg)$/i;
const PAINTS = /^(mspaint|paintdotnet|paintstudio.*|krita|gimp.*|photoshop|affinity.*|inkscape|mypaint|sketchbook.*|clipstudiopaint)$/i; // here a whole drawing works better than single strokes
let lastElements = []; // numbered controls from the latest screen_look

const TYPE_DE = { Button: 'Knopf', Edit: 'Eingabefeld', ComboBox: 'Auswahl', CheckBox: 'Kästchen', RadioButton: 'Option', MenuItem: 'Menü', TabItem: 'Reiter', ListItem: 'Eintrag', Hyperlink: 'Link', TreeItem: 'Baumeintrag', Slider: 'Regler', Document: 'Dokument', SplitButton: 'Knopf', Pane: 'Bereich', Image: 'Bild', Text: 'Text', Custom: 'Element' };
const ACTIVE_TYPES = new Set(['Button', 'Edit', 'ComboBox', 'CheckBox', 'RadioButton', 'MenuItem', 'TabItem', 'ListItem', 'Hyperlink', 'TreeItem', 'Slider', 'Document', 'SplitButton', 'DataItem', 'Spinner']);

/** Keep what a person could use: controls first, then named texts and pictures; drop unnamed containers. */
function pickElements(raw, max = 70) {
  const items = raw.map((e) => ({ type: e[0], name: String(e[1] || '').trim(), x: e[2], y: e[3], w: e[4], h: e[5], enabled: e[6], value: e[7] || '', state: e[8] || '', autoId: e[9] || '' }));
  const good = items.filter((e) => ACTIVE_TYPES.has(e.type) && (e.name || e.type === 'Edit' || e.type === 'Document' || e.autoId));
  const seen = new Set(good.map((e) => e.name + '|' + e.x + '|' + e.y));
  const rest = items.filter((e) => !ACTIVE_TYPES.has(e.type) && e.name && ['Text', 'Image', 'Pane', 'Custom', 'Group'].includes(e.type) && !seen.has(e.name + '|' + e.x + '|' + e.y));
  return [...good, ...rest].slice(0, max).map((e, i) => ({ n: i + 1, ...e }));
}

let lastDraw = null; // { key, boxes }: what Soul itself drew last, to take away a wrong shape when it draws the picture again
/** The shapes of the previous drawing that are not in the new one, if the new one is a corrected version of it and not just an addition. */
const kind = (b) => String(b.id).split(',').slice(0, 2).join(), hull = (l) => ({ x0: Math.min(...l.map((b) => b.x0)), y0: Math.min(...l.map((b) => b.y0)), x1: Math.max(...l.map((b) => b.x1)), y1: Math.max(...l.map((b) => b.y1)) }), size = (b) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
/** The whole picture once more, only moved or resized: the same kinds of shapes in the same place. A second house next to the first is not. */
function redrawn(prev, boxes) {
  if (boxes.length < 3 || boxes.length < prev.length * 0.6) return false; const left = prev.map(kind); let same = 0; for (const b of boxes) { const i = left.indexOf(kind(b)); if (i >= 0) { left.splice(i, 1); same++; } } if (same < prev.length * 0.6) return false;
  const a = hull(prev), b = hull(boxes), both = size({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) }); return both >= 0.5 * (size(a) + size(b) - both);
}
function outdated(prev, key, boxes) {
  if (!prev || prev.key !== key) return []; if (redrawn(prev.boxes, boxes)) { const now = new Set(boxes.map((b) => b.id)); return prev.boxes.filter((b) => !now.has(b.id)); } const now = new Set(boxes.map((b) => b.id)), gone = prev.boxes.filter((b) => !now.has(b.id)), kept = prev.boxes.length - gone.length; return kept >= 2 && kept >= gone.length ? gone : [];
}
let lastCanvas = null; // { key, box }: the drawing area stays known once there is a picture on it
// Windows Soul has opened, chosen, clicked or looked at. Nothing is ever typed or drawn into another one just because it happens to lie behind the chat.
const known = new Set();
const meet = (w) => { if (w && w.handle && w.pid !== process.pid) { known.delete(w.handle); known.add(w.handle); if (known.size > 200) known.delete(known.values().next().value); } return w; };
const foreign = (x) => x.pid !== process.pid && x.title !== 'Program Manager' && !/^(TextInputHost|ShellExperienceHost|SystemSettings)$/i.test(x.process || '');
/** The program Soul works in. If Soul's own window is in front, the last window it worked with comes forward, so nothing is typed into the chat. */
async function otherWindow(ctx) {
  const w = await ctx.pc.call('active').catch(() => null); if (!w || w.pid !== process.pid) return w;
  const open = [].concat(await ctx.pc.call('windows')).filter((x) => foreign(x) && !x.minimized), next = open.find((x) => known.has(x.handle));
  if (!next) throw new Error(`Es wurde nichts getan: Vorne ist mein eigenes Fenster, und es steht nicht fest, welches Programm gemeint ist. Öffne es mit open${open.length ? `, oder wähle ein schon offenes mit window, action focus (offen: ${open.slice(0, 5).map((x) => `"${x.title}"`).join(', ')})` : ''}.`);
  await ctx.pc.call('focus', { title: next.title }); await wait(250); return next;
}
async function wait(ms) { await new Promise((r) => setTimeout(r, ms)); }
async function readElements(ctx) {
  if (process.platform !== 'win32') { lastElements = []; return null; }
  try { const r = await ctx.pc.call('elements', { max: 220 }, 15000); lastElements = pickElements(r.items || []); return meet(r.window); } catch (e) { lastElements = []; return { title: '', error: e.message }; }
}
const SAVE_WINDOW = /^(save|speichern|save .*as|speichern unter|.* speichern( unter)?)$/i, isSaveWindow = (w) => SAVE_WINDOW.test(String((w && w.title) || '').trim());
/** A save window whose name field is empty or holds only a placeholder like *.txt: its Save button does nothing until there is a real name. */
function nameless(win, list) { if (!isSaveWindow(win)) return false; const f = list.find((e) => /^(file ?name|dateiname)\b/i.test(e.name || '')); return !!f && (!String(f.value || '').trim() || /[*?]/.test(f.value)); }
const TYPE_NAME = 'Tippe jetzt mit keyboard den Dateinamen in text und dazu keys "enter". Das Namensfeld ist schon ausgewählt.';
function describe(ctx, win) {
  const lines = [];
  if (win && win.title) lines.push(`Aktives Fenster: "${win.title}" (${win.process})`);
  if (lastElements.length) lines.push('Elemente (Nummer für mouse benutzen):', ...lastElements.map((e) => { const [x, y] = ctx.screen.toRel(e.x + e.w / 2, e.y + e.h / 2); return `[${e.n}] ${TYPE_DE[e.type] || e.type} "${e.name || e.autoId}"${e.value ? ` = "${e.value}"` : ''}${e.state ? ` (${e.state === 'On' ? 'an' : 'aus'})` : ''}${e.enabled ? '' : ' (gesperrt)'} @${x},${y}`; }));
  if (nameless(win, lastElements)) lines.push(`ACHTUNG: Noch nicht gespeichert, es fehlt der Dateiname. Auf Speichern klicken bewirkt so nichts. ${TYPE_NAME.replace(' Das Namensfeld ist schon ausgewählt.', ' Ist das Namensfeld nicht ausgewählt, klicke es vorher an.')}`);
  return lines.join('\n');
}

function tools() {
  return [
    {
      name: 'open', kind: 'pc',
      description: 'Öffnet ein Programm ("editor" = Notepad, "paint", "rechner", "word", "spotify", Pfad zu einer .exe), eine Datei, einen Ordner oder eine Internetadresse im normalen Browser des Nutzers.',
      schema: z.object({ target: z.string(), args: z.array(z.string()).optional() }),
      async run(inp, ctx) {
        const t = inp.target.trim();
        if (/^(https?:\/\/|www\.)/i.test(t)) {
          const url = /^www\./i.test(t) ? 'https://' + t : t;
          await ctx.perms.require('apps', { title: 'Internetadresse öffnen', detail: url, grantKey: 'url' });
          await ctx.shell.openExternal(url); ctx.perms.log({ type: 'open-url', url });
          return { text: 'Im Browser des Nutzers geöffnet: ' + url, display: { type: 'pc-action', action: 'Browser geöffnet', detail: url } };
        }
        const local = path.isAbsolute(t) ? t : path.join(projectDir(ctx), t);
        if (!inp.args && fs.existsSync(local) && !/\.lnk$/i.test(local) && !(path.isAbsolute(t) && RUNNABLE.test(t) && /program files|windowsapps/i.test(t))) {
          const abs = await ctx.perms.checkPath(local, 'read', projectDir(ctx));
          if (RUNNABLE.test(abs)) await ctx.perms.require('apps', { title: 'Ausführbare Datei starten', detail: abs, critical: true });
          else await ctx.perms.require('apps', { title: 'Datei oder Ordner öffnen', detail: abs, grantKey: 'openpath' });
          const err = await ctx.shell.openPath(abs); if (err) throw new Error(err);
          ctx.perms.log({ type: 'open-path', path: abs });
          return { text: 'Geöffnet: ' + abs, display: { type: 'pc-action', action: 'Geöffnet', detail: abs } };
        }
        await ctx.perms.require('apps', { title: 'Programm öffnen', detail: t + (inp.args ? ' ' + inp.args.join(' ') : ''), grantKey: 'app:' + t.toLowerCase() });
        ctx.perms.log({ type: 'open-app', target: t, args: inp.args });
        let r = 'Gestartet: ' + t, paints = false;
        const ALIAS = { paint: 'mspaint', editor: 'notepad', rechner: 'calc', 'taschenrechner': 'calc', 'explorer': 'explorer', 'eingabeaufforderung': 'cmd', word: 'winword', excel: 'excel', powerpoint: 'powerpnt' };
        if (process.platform === 'win32') {
          const target = ALIAS[t.toLowerCase()] || t, same = (a, b) => !!a && !!b && a.title === b.title && a.process === b.process, was = await ctx.pc.call('active').catch(() => null);
          try { r = await ctx.pc.call('open', { target, args: inp.args || null }, 30000); } catch (e) {
            const web = (x) => new Error(x.message + (/nicht gefunden/i.test(x.message) && /^[\w-]{2,30}$/.test(t) ? `. Ist die Webseite gemeint, nimm browser_open, zum Beispiel mit https://www.${t.toLowerCase()}.com` : ''));
            if (target === t) throw web(e); r = await ctx.pc.call('open', { target: t, args: inp.args || null }, 30000).catch((x) => { throw web(x); });
          }
          await wait(1800);
          const exe = (/([\w-]+)\.exe/i.exec(String(r)) || [])[1] || target, here = (x) => !!x && String(x.process || '').toLowerCase() === exe.toLowerCase(); let w = await ctx.pc.call('active').catch(() => null);
          for (let i = 0; i < 8 && same(w, was) && !here(w); i++) { await wait(800); w = await ctx.pc.call('active').catch(() => null); } // slow PCs need a moment until the window is there
          const late = same(w, was) && !here(w); w = meet(w); if (late && w && w.title) r += `\nDas neue Fenster ist noch nicht vorn, aktiv ist weiter "${w.title}" (${w.process}). Hole es mit window nach vorn, bevor du tippst oder malst.`;
          else if (w && w.title) { r += `\nAktives Fenster jetzt: "${w.title}" (${w.process})`; paints = PAINTS.test(w.process || ''); }
        } else { const { spawn } = require('child_process'); await new Promise((res, rej) => { const c = spawn(t, inp.args || [], { detached: true, stdio: 'ignore' }); c.on('error', () => rej(new Error('Programm nicht gefunden: ' + t))); c.on('spawn', () => { c.unref(); res(); }); }); }
        return { text: String(r) + (paints ? '\nZum Malen: draw mit deiner ganzen Zeichnung als SVG, es findet Malfläche und Farben selbst.' : '\nZum Bedienen: screen_look.'), display: { type: 'pc-action', action: 'Programm geöffnet', detail: t } };
      },
    },
    {
      name: 'screen_look', kind: 'pc', acts: false,
      description: 'Sieht sich den Bildschirm an: Bild plus nummerierte Bedienelemente des aktiven Fensters. area [x0,y0,x1,y1] (0–1000) zeigt einen Ausschnitt vergrößert.',
      schema: z.object({ area: z.array(num).length(4).optional() }),
      async run(inp, ctx) {
        await ctx.perms.require('screen', { title: 'Bildschirm ansehen', detail: 'Das Bild bleibt auf diesem PC und wird nur vom lokalen Modell gelesen.', grantKey: 'screenshot' });
        const { withImage } = require('./index');
        const A = inp.area; if (A && (Math.max(...A) > 1010 || Math.min(...A) < 0 || A[2] - A[0] < 10 || A[3] - A[1] < 10 || (A[2] - A[0]) * (A[3] - A[1]) > 700000)) inp = {}; // no real detail: show everything with its numbered elements
        const win = inp.area ? null : await readElements(ctx);
        const shot = await ctx.screen.capture({ hideSoul: true, region: inp.area || null });
        ctx.perms.log({ type: 'screenshot', width: shot.width, height: shot.height });
        const text = inp.area ? `Vergrößerter Ausschnitt ${inp.area.join(',')}. Klickpositionen gelten weiter für den ganzen Bildschirm.` : `Bildschirm. Positionen: x und y von 0 bis 1000 über Breite und Höhe.\n${describe(ctx, win)}`;
        return { content: withImage(shot.base64, text), text, display: { type: 'screenshot', dataUrl: 'data:image/jpeg;base64,' + shot.base64, width: shot.width, height: shot.height } };
      },
    },
    {
      name: 'mouse', kind: 'pc',
      description: 'Bedient die Maus. Ziel ist element (Nummer aus screen_look) oder x und y von 0 bis 1000. drag zieht von x,y nach x2,y2. scroll: amount positiv = nach oben.',
      schema: z.object({ action: z.enum(['click', 'double', 'right', 'middle', 'move', 'drag', 'scroll']), element: z.number().int().optional(), x: num.optional(), y: num.optional(), x2: num.optional(), y2: num.optional(), amount: num.optional(), keys: z.string().optional().describe('Taste dabei halten, z. B. "ctrl"') }),
      async run(inp, ctx) {
        await ctx.perms.require('input', { title: 'Maus steuern', detail: `${inp.action} ${inp.element ? 'Element ' + inp.element : `${inp.x ?? ''},${inp.y ?? ''}`}`, grantKey: 'mouse' });
        ctx.pcLock.take(ctx.actor, ctx.actorName); ctx.ui.compact(true);
        let p = null, name = '';
        if (inp.element != null) { const e = lastElements.find((x) => x.n === inp.element); if (!e) throw new Error(`Element ${inp.element} gibt es nicht (mehr). Bitte neu mit screen_look ansehen.`); p = { x: Math.round(e.x + e.w / 2), y: Math.round(e.y + e.h / 2) }; name = ` "${e.name}"`; }
        else if (inp.x != null && inp.y != null) p = ctx.screen.toScreen(inp.x, inp.y);
        if (!p && inp.action !== 'scroll') throw new Error('Gib element oder x und y an.');
        if (p) ctx.ui.compact(true, { x: p.x - 50, y: p.y - 40, w: 100, h: 80 });
        const mod = inp.keys ? parseKeys(inp.keys) : null;
        if (mod) await ctx.pc.call('keydown', mod);
        try {
          if (inp.action === 'move') await ctx.pc.call('move', p);
          else if (inp.action === 'drag') { const q = ctx.screen.toScreen(inp.x2, inp.y2); await ctx.pc.call('drag', { ...p, x2: q.x, y2: q.y }); }
          else if (inp.action === 'scroll') await ctx.pc.call('scroll', { ...(p || {}), amount: Math.round(inp.amount || -4) });
          else await ctx.pc.call('click', { ...p, button: inp.action === 'right' ? 'right' : inp.action === 'middle' ? 'middle' : 'left', double: inp.action === 'double' });
        } finally { if (mod) await ctx.pc.call('keyup', mod); }
        ctx.perms.log({ type: 'mouse', action: inp.action, ...p }); await wait(450);
        const w = meet(await ctx.pc.call('active').catch(() => null)), stuck = inp.action === 'click' && /^(save|speichern)$/i.test(name.replace(/["&]/g, '').trim()) && isSaveWindow(w);
        return { text: `Maus: ${inp.action}${name}. Aktives Fenster: "${w ? w.title : '?'}". ${inp.action === 'drag' && w && PAINTS.test(w.process || '') ? 'Für ein Bild nimm statt einzelner Striche draw mit der ganzen Zeichnung als SVG.' : stuck ? 'Das Speichern-Fenster ist noch offen, es wurde also NICHT gespeichert. Meist fehlt der Dateiname: Klicke das Namensfeld an, tippe mit keyboard den Namen und drücke enter.' : 'Mit screen_look prüfen.'}`, display: { type: 'pc-action', action: 'Maus: ' + inp.action, detail: name.trim() || (inp.x != null ? `${Math.round(inp.x)}, ${Math.round(inp.y)}` : '') } };
      },
    },
    {
      name: 'keyboard', kind: 'pc',
      description: 'Tippt text in das aktive Fenster und/oder drückt keys wie "enter", "ctrl+s", "alt+tab", "win+r" (mehrere mit Leerzeichen getrennt).',
      schema: z.object({ text: z.string().optional(), keys: z.string().optional() }),
      async run(inp, ctx) {
        if (!inp.text && !inp.keys) throw new Error('Gib text oder keys an.');
        await ctx.perms.require('input', { title: 'Tastatur benutzen', detail: [inp.text && 'Text: ' + inp.text.slice(0, 200), inp.keys && 'Tasten: ' + inp.keys].filter(Boolean).join('\n'), grantKey: 'keyboard' });
        ctx.pcLock.take(ctx.actor, ctx.actorName); ctx.ui.compact(true); await otherWindow(ctx);
        if (inp.text) await ctx.pc.call('type', { text: inp.text, delay: 3 }, 180000);
        for (const k of (inp.keys || '').trim().split(/\s+/).filter(Boolean)) { await ctx.pc.call('keys', parseKeys(k)); await wait(90); }
        ctx.perms.log({ type: 'keyboard', keys: inp.keys, chars: inp.text ? inp.text.length : 0 }); const saves = /(^|\s)(ctrl|strg)\+(shift\+|umschalt\+)?s(\s|$)/i.test(inp.keys || ''); await wait(saves ? 1200 : 250);
        let w = meet(await ctx.pc.call('active').catch(() => null)); for (let i = 0; saves && i < 8 && w && /^\*/.test(w.title); i++) { await wait(500); w = meet(await ctx.pc.call('active').catch(() => null)) || w; } // on a slow PC a save window needs several seconds to open
        return { text: `${inp.text ? inp.text.length + ' Zeichen getippt. ' : ''}${inp.keys ? 'Tasten gedrückt: ' + inp.keys + '. ' : ''}Aktives Fenster: "${w ? w.title : '?'}".${saves && isSaveWindow(w) ? ` Das Speichern-Fenster ist offen, gespeichert ist noch NICHT. ${TYPE_NAME}` : saves ? w && /^\*/.test(w.title) ? ' Das Sternchen im Titel heißt: noch NICHT gespeichert. Sieh mit screen_look nach, ob ein Speichern-Fenster offen ist.' : ' Ob wirklich gespeichert wurde, steht damit noch nicht fest: Ist ein Speichern-Fenster offen, tippe dort den Dateinamen und drücke enter.' : ''}`, display: { type: 'pc-action', action: inp.keys ? 'Tasten: ' + inp.keys : 'Text getippt', detail: inp.text ? inp.text.slice(0, 160) : '' } };
      },
    },
    {
      name: 'draw', kind: 'pc', eager: true,
      description: 'Malt mit der Maus im offenen Zeichenprogramm, zum Beispiel Paint. svg ist deine eigene Zeichnung: viewBox angeben, aus vielen Formen und Pfaden aufbauen, von hinten nach vorne, mit fill und stroke in Farbe. y wächst nach unten: was oben ist, hat kleine y-Werte, eine Spitze nach oben hat das kleinste y. Flächen werden ausgemalt und die Farben in der Palette des Programms selbst gewählt. Malfläche und Farben findet Soul selbst; area [x0,y0,x1,y1] (0–1000) nur angeben, wenn du einen bestimmten Bereich willst.',
      schema: z.object({ svg: z.string(), area: z.array(num).length(4).optional(), speed: z.enum(['slow', 'normal', 'fast']).optional() }),
      async run(inp, ctx) {
        await ctx.perms.require('input', { title: 'Mit der Maus zeichnen', detail: 'Zeichnung im aktiven Fenster', grantKey: 'mouse' });
        ctx.pcLock.take(ctx.actor, ctx.actorName); ctx.ui.compact(true); await wait(200);
        const w = (await otherWindow(ctx)) || {}, win = { x: w.x || 0, y: w.y || 0, w: w.width || ctx.screen.size().w, h: w.height || ctx.screen.size().h }, img = await ctx.screen.raw().catch(() => null), key = [w.handle, win.x, win.y, win.w, win.h].join();
        let sheet = img && findCanvas(img, win); if (lastCanvas && lastCanvas.key === key && (!sheet || sheet.w * sheet.h < lastCanvas.box.w * lastCanvas.box.h)) sheet = lastCanvas.box; if (sheet) lastCanvas = { key, box: sheet };
        let box = sheet;
        if (inp.area) { const a = ctx.screen.toScreen(inp.area[0], inp.area[1]), b = ctx.screen.toScreen(inp.area[2], inp.area[3]), want = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }; if (!sheet) box = want; else if (overlap(want, sheet) > want.w * want.h * 0.5) { const x = Math.max(want.x, sheet.x), y = Math.max(want.y, sheet.y); box = { x, y, w: Math.min(want.x + want.w, sheet.x + sheet.w) - x, h: Math.min(want.y + want.h, sheet.y + sheet.h) - y }; } }
        if (!box) box = { x: win.x + win.w * 0.12, y: win.y + win.h * 0.3, w: win.w * 0.6, h: win.h * 0.55 };
        if (box.w < 30 || box.h < 30) throw new Error('Die Malfläche ist zu klein.');
        box = { x: box.x + box.w * 0.02, y: box.y + box.h * 0.02, w: box.w * 0.96, h: box.h * 0.96 };
        const strokesOf = (svg) => ctx.workshop.svgStrokes(svg, ctx.signal, { w: Math.round(box.w), h: Math.round(box.h), pitch: 3 });
        let r = await strokesOf(require('./creative').sanitizeSvg(inp.svg)); if (!r || r.error || !r.strokes.length) throw new Error((r && r.error) || 'In der Zeichnung sind keine Linien.');
        const view = r.viewBox || [], drawKey = [key, (inp.area || []).join(), view.join()].join('|'), boxes = r.boxes || [], colours = img ? findPalette(img, win) : [], gone = colours.some((c) => Math.min(...c.rgb) > 245) ? outdated(lastDraw, drawKey, boxes) : []; // without white nothing can be painted away
        if (gone.length) { // the corrected picture is drawn over the old one: first the shapes that were wrong are painted white, and only those
          const pad = Math.max(view[2], view[3]) * 0.008, rects = gone.map((b) => { const x = Math.max(view[0], b.x0 - pad), y = Math.max(view[1], b.y0 - pad); return `<rect x="${x}" y="${y}" width="${Math.min(view[0] + view[2], b.x1 + pad) - x}" height="${Math.min(view[1] + view[3], b.y1 + pad) - y}" fill="#ffffff"/>`; }).join('');
          const again = await strokesOf(r.clean.replace(/<svg[^>]*>/, (t) => t + rects)); if (again && !again.error && again.strokes.length) r = { ...again, shapes: r.shapes, flips: r.flips };
        }
        const before = !gone.length && lastDraw && lastDraw.key === drawKey ? lastDraw.boxes.filter((b) => !boxes.some((x) => x.id === b.id)) : []; lastDraw = { key: drawKey, boxes: [...before, ...boxes].slice(-300) };
        const k = Math.min(box.w / r.width, box.h / r.height), ox = box.x + (box.w - r.width * k) / 2, oy = box.y + (box.h - r.height * k) / 2, jobs = [], match = assign(r.colors, colours);
        r.strokes.forEach((s, i) => { const out = []; let lx = null, ly = null; for (const [x, y] of s) { const X = Math.round(ox + (x - r.x) * k), Y = Math.round(oy + (y - r.y) * k); if (X !== lx || Y !== ly) { out.push(X, Y); lx = X; ly = Y; } } if (out.length < 2) return; const c = match.pick.get(r.colors[i].join()) || null, last = jobs[jobs.length - 1]; if (last && last.c === c) last.s.push(out); else jobs.push({ c, s: [out] }); });
        const total = jobs.reduce((n, j) => n + j.s.length, 0), delay = { slow: 6, normal: 2, fast: 2 }[inp.speed || 'normal']; let done = 0;
        ctx.ui.compact(true, colours.length ? { x: win.x, y: win.y, w: Math.max(...colours.map((c) => c.x + c.w), box.x + box.w) - win.x, h: box.y + box.h - win.y } : box); ctx.ui.through(true); await wait(120); // Soul's window neither hides the picture nor catches the pen
        try {
          for (const j of jobs) {
            if (ctx.signal.aborted) break;
            if (j.c) { await ctx.pc.call('click', { x: j.c.x, y: j.c.y, button: 'left' }); await wait(90); }
            for (let i = 0; i < j.s.length; i += 12) { if (ctx.signal.aborted) break; ctx.perms.assertRunning(); await ctx.pc.call('stroke', { strokes: j.s.slice(i, i + 12), delay }, 120000); done += Math.min(12, j.s.length - i); ctx.progress({ phase: 'draw', message: `Strich ${done} von ${total}` }); }
          }
        } finally { ctx.ui.through(false); }
        ctx.perms.log({ type: 'draw', strokes: done }); await wait(250);
        const used = new Set(jobs.filter((j) => j.c).map((j) => j.c.rgb.join())).size, text = `${gone.length ? `Die alte Fassung von ${gone.length} ${gone.length === 1 ? 'Form' : 'Formen'} wurde vorher weggemalt. ` : ''}${done} Striche gezeichnet${used ? ` in ${used} Farben` : ', alles in der gerade gewählten Farbe, denn eine Farbpalette war nicht zu sehen'}. ${r.shapes && r.shapes.length ? `\nSo sitzen die Flächen:\n${r.shapes.join('\n')}\n` : ''}${(r.flips || []).length ? `ACHTUNG, steht auf der Spitze: ${r.flips.map((x) => x.name).join(', ')}. Gehört die Spitze nach oben, wie bei einem Dach, ist das Bild noch falsch. Dann rufe draw noch einmal auf, entweder mit deiner ganzen verbesserten Zeichnung (die falsche Form wird dabei weggemalt) oder nur mit svg = <svg xmlns="http://www.w3.org/2000/svg" viewBox="${r.viewBox.map((v) => +v.toFixed(1)).join(' ')}">${r.flips.map((x) => x.svg).join('')}</svg>${inp.area ? ` und area = [${inp.area.join(',')}]` : ''}.\n` : ''}${match.same.length ? `Im Programm sehen diese Farben gleich aus: ${match.same.slice(0, 4).map(([a, b]) => `rgb ${a.join('/')} und rgb ${b.join('/')}`).join('; ')}. Was davon aufeinander liegt, ist nicht zu unterscheiden, nimm dort eine deutlich andere Farbe.\n` : ''}Vergleiche Liste und Bild mit dem echten Vorbild: Steht etwas auf dem Kopf, fehlt etwas, verdeckt sich etwas? Zum Verbessern nur die betroffenen Teile neu zeichnen, was später kommt, übermalt das Frühere (mit Weiß lässt sich etwas wegmalen).`, display = { type: 'drawing', svg: r.clean, strokes: done };
        try { const a = ctx.screen.toRel(box.x, box.y), b = ctx.screen.toRel(box.x + box.w, box.y + box.h), shot = await ctx.screen.capture({ hideSoul: true, region: [...a, ...b] }), { withImage } = require('./index'); return { content: withImage(shot.base64, text), text, display }; } catch { return { text, display }; }
      },
    },
    {
      name: 'window', kind: 'pc',
      description: 'Verwaltet Fenster, die schon offen sind (Programme startest du mit open): list, focus, minimize, maximize, restore, close. title = Teil des Fenstertitels oder Programmname.',
      schema: z.object({ action: z.enum(['list', 'focus', 'minimize', 'maximize', 'restore', 'close']), title: z.string().optional() }),
      async run(inp, ctx) {
        if (inp.action === 'list') { await ctx.perms.require('system', { title: 'Fensterliste lesen' }); const l = [].concat(await ctx.pc.call('windows')).filter((w) => w.pid !== process.pid); return { text: l.map((w) => `- "${w.title}" [${w.process}]${w.minimized ? ' (minimiert)' : ''}`).join('\n') || 'Keine Fenster offen.' }; }
        await ctx.perms.require('input', { title: 'Fenster steuern', detail: `${inp.action}: ${inp.title || 'aktives Fenster'}`, grantKey: 'focus' });
        ctx.pcLock.take(ctx.actor, ctx.actorName); if (inp.action !== 'close') ctx.ui.compact(true);
        if (inp.action === 'focus') { // "Soul" is this chat itself: there is nothing to type or draw in it
          const q = (inp.title || '').toLowerCase(), hits = [].concat(await ctx.pc.call('windows')).filter((x) => `${x.title}\n${x.process}`.toLowerCase().includes(q)), others = hits.filter((x) => x.pid !== process.pid);
          if (hits.length && !others.length) throw new Error('Das ist mein eigenes Fenster. Ein Programm öffnest du mit open, zum Beispiel target "editor".'); if (hits.length > others.length) inp = { ...inp, title: others[0].title };
        }
        const w = inp.action === 'focus' ? meet(await ctx.pc.call('focus', { title: inp.title || '' })) : await ctx.pc.call('window', { action: inp.action, title: inp.title || null });
        ctx.perms.log({ type: 'window', action: inp.action, title: w.title });
        return { text: `Fenster "${w.title}": ${inp.action}.`, display: { type: 'pc-action', action: 'Fenster: ' + inp.action, detail: w.title } };
      },
    },
    {
      name: 'system_info', kind: 'pc', acts: false, description: 'Zeigt Windows-Version, Prozessor, Grafikkarte, Speicher und Laufwerke.', schema: z.object({}),
      async run(_i, ctx) {
        await ctx.perms.require('system', { title: 'Systeminformationen lesen' });
        let extra = {}; if (process.platform === 'win32') { try { extra = await ctx.pc.call('sysinfo', {}, 30000); } catch (e) { extra = { error: e.message }; } }
        return { text: JSON.stringify({ system: `${os.type()} ${os.release()}`, cpu: (os.cpus()[0] || {}).model, threads: os.cpus().length, ramGB: +(os.totalmem() / 2 ** 30).toFixed(1), freeRamGB: +(os.freemem() / 2 ** 30).toFixed(1), displays: ctx.screen.displays(), ...extra }, null, 1) };
      },
    },
  ];
}

module.exports = { tools, outdated, nameless, isSaveWindow, pickElements, resetElements: () => { lastElements = []; } };
