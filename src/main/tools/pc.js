'use strict';
// Using the PC like a person: open things, look at the screen, click, type, draw, manage windows.
const os = require('os');
const fs = require('fs');
const path = require('path');
const { z } = require('zod/v4');
const { parseKeys } = require('../helpers/pc');
const { projectDir } = require('./files');

const num = z.number();
const RUNNABLE = /\.(exe|bat|cmd|ps1|vbs|msi|scr|com|js|jse|wsf|hta|reg)$/i;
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

async function wait(ms) { await new Promise((r) => setTimeout(r, ms)); }
async function readElements(ctx) {
  if (process.platform !== 'win32') { lastElements = []; return null; }
  try { const r = await ctx.pc.call('elements', { max: 220 }, 15000); lastElements = pickElements(r.items || []); return r.window; } catch (e) { lastElements = []; return { title: '', error: e.message }; }
}
function describe(ctx, win) {
  const lines = [];
  if (win && win.title) lines.push(`Aktives Fenster: "${win.title}" (${win.process})`);
  if (lastElements.length) lines.push('Elemente (Nummer für mouse benutzen):', ...lastElements.map((e) => { const [x, y] = ctx.screen.toRel(e.x + e.w / 2, e.y + e.h / 2); return `[${e.n}] ${TYPE_DE[e.type] || e.type} "${e.name || e.autoId}"${e.value ? ` = "${e.value}"` : ''}${e.state ? ` (${e.state === 'On' ? 'an' : 'aus'})` : ''}${e.enabled ? '' : ' (gesperrt)'} @${x},${y}`; }));
  return lines.join('\n');
}

function tools() {
  return [
    {
      name: 'open', kind: 'pc',
      description: 'Öffnet ein Programm ("paint", "word", "spotify", Pfad zu einer .exe), eine Datei, einen Ordner oder eine Internetadresse im normalen Browser des Nutzers.',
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
        let r = 'Gestartet: ' + t;
        const ALIAS = { paint: 'mspaint', editor: 'notepad', rechner: 'calc', 'taschenrechner': 'calc', 'explorer': 'explorer', 'eingabeaufforderung': 'cmd', word: 'winword', excel: 'excel', powerpoint: 'powerpnt' };
        if (process.platform === 'win32') {
          const target = ALIAS[t.toLowerCase()] || t;
          try { r = await ctx.pc.call('open', { target, args: inp.args || null }, 30000); } catch (e) { if (target === t) throw e; r = await ctx.pc.call('open', { target: t, args: inp.args || null }, 30000); }
          await wait(1800);
          const w = await ctx.pc.call('active').catch(() => null); if (w && w.title) r += `\nAktives Fenster jetzt: "${w.title}" (${w.process})`;
        } else { const { spawn } = require('child_process'); await new Promise((res, rej) => { const c = spawn(t, inp.args || [], { detached: true, stdio: 'ignore' }); c.on('error', () => rej(new Error('Programm nicht gefunden: ' + t))); c.on('spawn', () => { c.unref(); res(); }); }); }
        return { text: String(r) + '\nZum Bedienen: screen_look.', display: { type: 'pc-action', action: 'Programm geöffnet', detail: t } };
      },
    },
    {
      name: 'screen_look', kind: 'pc', acts: false,
      description: 'Sieht sich den Bildschirm an: Bild plus nummerierte Bedienelemente des aktiven Fensters. area [x0,y0,x1,y1] (0–1000) zeigt einen Ausschnitt vergrößert.',
      schema: z.object({ area: z.array(num).length(4).optional() }),
      async run(inp, ctx) {
        await ctx.perms.require('screen', { title: 'Bildschirm ansehen', detail: 'Das Bild bleibt auf diesem PC und wird nur vom lokalen Modell gelesen.', grantKey: 'screenshot' });
        const { withImage } = require('./index');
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
        const mod = inp.keys ? parseKeys(inp.keys) : null;
        if (mod) await ctx.pc.call('keydown', mod);
        try {
          if (inp.action === 'move') await ctx.pc.call('move', p);
          else if (inp.action === 'drag') { const q = ctx.screen.toScreen(inp.x2, inp.y2); await ctx.pc.call('drag', { ...p, x2: q.x, y2: q.y }); }
          else if (inp.action === 'scroll') await ctx.pc.call('scroll', { ...(p || {}), amount: Math.round(inp.amount || -4) });
          else await ctx.pc.call('click', { ...p, button: inp.action === 'right' ? 'right' : inp.action === 'middle' ? 'middle' : 'left', double: inp.action === 'double' });
        } finally { if (mod) await ctx.pc.call('keyup', mod); }
        ctx.perms.log({ type: 'mouse', action: inp.action, ...p }); await wait(450);
        const w = await ctx.pc.call('active').catch(() => null);
        return { text: `Maus: ${inp.action}${name}. Aktives Fenster: "${w ? w.title : '?'}". Mit screen_look prüfen.`, display: { type: 'pc-action', action: 'Maus: ' + inp.action, detail: name.trim() || (inp.x != null ? `${Math.round(inp.x)}, ${Math.round(inp.y)}` : '') } };
      },
    },
    {
      name: 'keyboard', kind: 'pc',
      description: 'Tippt text in das aktive Fenster und/oder drückt keys wie "enter", "ctrl+s", "alt+tab", "win+r" (mehrere mit Leerzeichen getrennt).',
      schema: z.object({ text: z.string().optional(), keys: z.string().optional() }),
      async run(inp, ctx) {
        if (!inp.text && !inp.keys) throw new Error('Gib text oder keys an.');
        await ctx.perms.require('input', { title: 'Tastatur benutzen', detail: [inp.text && 'Text: ' + inp.text.slice(0, 200), inp.keys && 'Tasten: ' + inp.keys].filter(Boolean).join('\n'), grantKey: 'keyboard' });
        ctx.pcLock.take(ctx.actor, ctx.actorName); ctx.ui.compact(true);
        if (inp.text) await ctx.pc.call('type', { text: inp.text, delay: 3 }, 180000);
        for (const k of (inp.keys || '').trim().split(/\s+/).filter(Boolean)) { await ctx.pc.call('keys', parseKeys(k)); await wait(90); }
        ctx.perms.log({ type: 'keyboard', keys: inp.keys, chars: inp.text ? inp.text.length : 0 }); await wait(250);
        const w = await ctx.pc.call('active').catch(() => null);
        return { text: `${inp.text ? inp.text.length + ' Zeichen getippt. ' : ''}${inp.keys ? 'Tasten gedrückt: ' + inp.keys + '. ' : ''}Aktives Fenster: "${w ? w.title : '?'}".`, display: { type: 'pc-action', action: inp.keys ? 'Tasten: ' + inp.keys : 'Text getippt', detail: inp.text ? inp.text.slice(0, 160) : '' } };
      },
    },
    {
      name: 'draw', kind: 'pc', eager: true,
      description: 'Malt mit der Maus im aktiven Zeichenprogramm. svg ist deine eigene Zeichnung aus Linien, Pfaden und Formen (viewBox angeben, Details zeichnen, Schraffuren für Flächen). area [x0,y0,x1,y1] (0–1000) ist die Malfläche auf dem Bildschirm. Es wird die gerade gewählte Farbe benutzt: für mehrere Farben Farbe anklicken und draw je Farbe einmal aufrufen.',
      schema: z.object({ svg: z.string(), area: z.array(num).length(4).optional(), speed: z.enum(['slow', 'normal', 'fast']).optional() }),
      async run(inp, ctx) {
        await ctx.perms.require('input', { title: 'Mit der Maus zeichnen', detail: 'Zeichnung im aktiven Fenster', grantKey: 'mouse' });
        const r = await ctx.workshop.svgStrokes(require('./creative').sanitizeSvg(inp.svg), ctx.signal);
        if (!r || r.error || !r.strokes.length) throw new Error((r && r.error) || 'In der Zeichnung sind keine Linien.');
        ctx.pcLock.take(ctx.actor, ctx.actorName); ctx.ui.compact(true); await wait(200);
        let box;
        if (inp.area) { const a = ctx.screen.toScreen(inp.area[0], inp.area[1]), b = ctx.screen.toScreen(inp.area[2], inp.area[3]); box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }; }
        else { const w = await ctx.pc.call('active'); box = { x: w.x + w.width * 0.12, y: w.y + w.height * 0.3, w: w.width * 0.6, h: w.height * 0.55 }; }
        if (box.w < 30 || box.h < 30) throw new Error('Die Malfläche ist zu klein.');
        const k = Math.min(box.w / r.width, box.h / r.height), ox = box.x + (box.w - r.width * k) / 2, oy = box.y + (box.h - r.height * k) / 2;
        const strokes = r.strokes.map((s) => { const out = []; let lx = null, ly = null; for (const [x, y] of s) { const X = Math.round(ox + (x - r.x) * k), Y = Math.round(oy + (y - r.y) * k); if (X !== lx || Y !== ly) { out.push(X, Y); lx = X; ly = Y; } } return out; }).filter((s) => s.length >= 2);
        const delay = { slow: 6, normal: 2, fast: 0 }[inp.speed || 'normal'];
        for (let i = 0; i < strokes.length; i += 12) {
          if (ctx.signal.aborted) break;
          await ctx.pc.call('stroke', { strokes: strokes.slice(i, i + 12), delay }, 120000);
          ctx.progress({ phase: 'draw', message: `Strich ${Math.min(strokes.length, i + 12)} von ${strokes.length}` });
        }
        ctx.perms.log({ type: 'draw', strokes: strokes.length });
        return { text: `${strokes.length} Striche gezeichnet. Mit screen_look das Bild prüfen und bei Bedarf ergänzen.`, display: { type: 'drawing', svg: r.clean, strokes: strokes.length } };
      },
    },
    {
      name: 'window', kind: 'pc',
      description: 'Fenster verwalten: list, focus, minimize, maximize, restore, close. title = Teil des Fenstertitels oder Programmname.',
      schema: z.object({ action: z.enum(['list', 'focus', 'minimize', 'maximize', 'restore', 'close']), title: z.string().optional() }),
      async run(inp, ctx) {
        if (inp.action === 'list') { await ctx.perms.require('system', { title: 'Fensterliste lesen' }); const l = [].concat(await ctx.pc.call('windows')); return { text: l.map((w) => `- "${w.title}" [${w.process}]${w.minimized ? ' (minimiert)' : ''}`).join('\n') || 'Keine Fenster offen.' }; }
        await ctx.perms.require('input', { title: 'Fenster steuern', detail: `${inp.action}: ${inp.title || 'aktives Fenster'}`, grantKey: 'focus' });
        ctx.pcLock.take(ctx.actor, ctx.actorName); if (inp.action !== 'close') ctx.ui.compact(true);
        const w = inp.action === 'focus' ? await ctx.pc.call('focus', { title: inp.title || '' }) : await ctx.pc.call('window', { action: inp.action, title: inp.title || null });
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

module.exports = { tools, pickElements, resetElements: () => { lastElements = []; } };
