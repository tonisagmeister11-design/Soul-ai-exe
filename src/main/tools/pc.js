'use strict';
// PC control tools: apps, URLs, windows, screenshots (screen understanding), mouse & keyboard, system info.
const os = require('os');
const fs = require('fs');
const { z } = require('zod/v4');
const { parseKeys } = require('../helpers/pc');

function tools() {
  return [
    {
      name: 'open_application', kind: 'pc', permission: 'apps',
      description: 'Startet ein installiertes Programm (z. B. "code", "notepad", "blender", "chrome", "explorer", oder ein Pfad zu einer .exe/.lnk) optional mit Argumenten (z. B. einem Projektordner für VS Code).',
      schema: z.object({ target: z.string(), args: z.array(z.string()).optional() }),
      async run(inp, ctx) {
        await ctx.perms.require('apps', { title: 'Programm öffnen', detail: inp.target + (inp.args ? ' ' + inp.args.join(' ') : ''), grantKey: 'app:' + inp.target.toLowerCase() });
        ctx.perms.log({ type: 'open-app', target: inp.target, args: inp.args });
        if (process.platform !== 'win32') {
          const { spawn } = require('child_process');
          spawn(inp.target, inp.args || [], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
          return { text: 'Gestartet: ' + inp.target, display: { type: 'pc-action', action: 'Programm geöffnet', detail: inp.target } };
        }
        const r = await ctx.pc.call('open', { target: inp.target, args: inp.args || null }, 30000);
        await new Promise((res) => setTimeout(res, 1200));
        return { text: String(r), display: { type: 'pc-action', action: 'Programm geöffnet', detail: `${inp.target}${inp.args ? ' ' + inp.args.join(' ') : ''}` } };
      },
    },
    {
      name: 'open_url', kind: 'pc', permission: 'apps',
      description: 'Öffnet eine http(s)-URL im Standardbrowser des Nutzers.',
      schema: z.object({ url: z.string() }),
      async run(inp, ctx) {
        if (!/^https?:\/\//i.test(inp.url)) throw new Error('Nur http(s)-URLs sind erlaubt.');
        await ctx.perms.require('apps', { title: 'URL im Browser öffnen', detail: inp.url, grantKey: 'url' });
        await ctx.shell.openExternal(inp.url);
        ctx.perms.log({ type: 'open-url', url: inp.url });
        return { text: 'Im Browser geöffnet: ' + inp.url, display: { type: 'pc-action', action: 'Browser geöffnet', detail: inp.url } };
      },
    },
    {
      name: 'open_path', kind: 'pc', permission: 'apps',
      description: 'Öffnet eine Datei mit dem zugehörigen Standardprogramm oder einen Ordner im Explorer.',
      schema: z.object({ path: z.string() }),
      async run(inp, ctx) {
        const abs = await ctx.perms.checkPath(inp.path, 'read', ctx.projectDir());
        if (/\.(exe|bat|cmd|ps1|vbs|msi|scr|com|js|jse|wsf|hta|reg)$/i.test(abs)) {
          await ctx.perms.require('apps', { title: 'Ausführbare Datei starten', detail: abs, critical: true });
        } else await ctx.perms.require('apps', { title: 'Datei/Ordner öffnen', detail: abs, grantKey: 'openpath' });
        const err = await ctx.shell.openPath(abs);
        if (err) throw new Error(err);
        ctx.perms.log({ type: 'open-path', path: abs });
        return { text: 'Geöffnet: ' + abs, display: { type: 'pc-action', action: 'Geöffnet', detail: abs } };
      },
    },
    {
      name: 'list_windows', kind: 'pc', permission: 'system',
      description: 'Listet die geöffneten Fenster (Titel, Prozess, Position, Größe in Bildschirm-Pixeln).',
      schema: z.object({}),
      async run(inp, ctx) {
        await ctx.perms.require('system', { title: 'Fensterliste lesen' });
        const list = await ctx.pc.call('windows');
        const arr = Array.isArray(list) ? list : [list];
        return { text: arr.map((w) => `- "${w.title}" [${w.process}] ${w.minimized ? '(minimiert)' : `${w.width}x${w.height} @ ${w.x},${w.y}`}`).join('\n') || 'Keine Fenster.' };
      },
    },
    {
      name: 'focus_window', kind: 'pc', permission: 'input',
      description: 'Holt ein Fenster in den Vordergrund (Teil des Titels oder Prozessname).',
      schema: z.object({ title: z.string() }),
      async run(inp, ctx) {
        await ctx.perms.require('input', { title: 'Fenster aktivieren', detail: inp.title, grantKey: 'focus' });
        ctx.ui.compact(true);
        const w = await ctx.pc.call('focus', { title: inp.title });
        ctx.perms.log({ type: 'focus', title: w.title });
        return { text: `Fenster aktiv: "${w.title}" (${w.process})`, display: { type: 'pc-action', action: 'Fenster aktiviert', detail: w.title } };
      },
    },
    {
      name: 'take_screenshot', kind: 'pc', permission: 'screen',
      description: 'Erstellt einen Screenshot des Hauptbildschirms und gibt ihn als Bild zurück (Bildschirmverständnis, Fehleranalyse, Kontrolle eigener Aktionen). Koordinaten für mouse_action beziehen sich auf genau dieses Bild.',
      schema: z.object({ include_soul_window: z.boolean().optional().describe('Standard false: SOUL blendet sich für die Aufnahme kurz aus') }),
      async run(inp, ctx) {
        await ctx.perms.require('screen', { title: 'Bildschirm aufnehmen', detail: 'Screenshot des Hauptbildschirms wird an Claude gesendet.', grantKey: 'screenshot' });
        const shot = await ctx.screen.capture(!inp.include_soul_window);
        ctx.perms.log({ type: 'screenshot', width: shot.width, height: shot.height });
        return {
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: shot.base64 } },
            { type: 'text', text: `Screenshot ${shot.width}x${shot.height} (Bildschirm ${shot.screenWidth}x${shot.screenHeight} px). Koordinaten in mouse_action bitte in diesem Bild-Koordinatensystem angeben.` },
          ],
          display: { type: 'screenshot', dataUrl: 'data:image/jpeg;base64,' + shot.base64, width: shot.width, height: shot.height },
        };
      },
    },
    {
      name: 'mouse_action', kind: 'pc', permission: 'input',
      description: 'Maussteuerung. Koordinaten beziehen sich auf den letzten Screenshot. action: move | click | double_click | right_click | drag (x,y -> x2,y2) | scroll (amount: positiv = hoch).',
      schema: z.object({ action: z.enum(['move', 'click', 'double_click', 'right_click', 'drag', 'scroll']), x: z.number().optional(), y: z.number().optional(), x2: z.number().optional(), y2: z.number().optional(), amount: z.number().int().optional() }),
      async run(inp, ctx) {
        await ctx.perms.require('input', { title: 'Maus steuern', detail: `${inp.action} ${inp.x ?? ''},${inp.y ?? ''}`, grantKey: 'mouse' });
        ctx.ui.compact(true);
        const map = (x, y) => ctx.screen.toScreen(x, y);
        const p = inp.x != null ? map(inp.x, inp.y) : {};
        if (inp.action === 'move') await ctx.pc.call('move', p);
        else if (inp.action === 'click') await ctx.pc.call('click', { ...p, button: 'left' });
        else if (inp.action === 'double_click') await ctx.pc.call('click', { ...p, button: 'left', double: true });
        else if (inp.action === 'right_click') await ctx.pc.call('click', { ...p, button: 'right' });
        else if (inp.action === 'drag') { const q = map(inp.x2, inp.y2); await ctx.pc.call('drag', { x: p.x, y: p.y, x2: q.x, y2: q.y }); }
        else if (inp.action === 'scroll') await ctx.pc.call('scroll', { ...p, amount: inp.amount || -3 });
        ctx.perms.log({ type: 'mouse', action: inp.action, x: p.x, y: p.y });
        await new Promise((r) => setTimeout(r, 250));
        return { text: `Maus: ${inp.action}${p.x != null ? ` bei ${p.x},${p.y} (Bildschirm)` : ''}. Für Kontrolle ggf. take_screenshot.`, display: { type: 'pc-action', action: 'Maus: ' + inp.action, detail: p.x != null ? `${inp.x}, ${inp.y}` : '' } };
      },
    },
    {
      name: 'keyboard_action', kind: 'pc', permission: 'input',
      description: 'Tastatursteuerung im aktiven Fenster: text = Text tippen (Unicode, \\n = Enter); keys = Tastenkombination wie "ctrl+s", "alt+tab", "enter", "win+r", "ctrl+shift+esc".',
      schema: z.object({ text: z.string().optional(), keys: z.string().optional() }),
      async run(inp, ctx) {
        if (!inp.text && !inp.keys) throw new Error('text oder keys angeben');
        await ctx.perms.require('input', { title: 'Tastatur steuern', detail: inp.keys ? 'Tasten: ' + inp.keys : 'Text: ' + inp.text.slice(0, 200), grantKey: 'keyboard' });
        ctx.ui.compact(true);
        if (inp.keys) await ctx.pc.call('keys', parseKeys(inp.keys));
        if (inp.text) await ctx.pc.call('type', { text: inp.text, delay: 4 }, 120000);
        ctx.perms.log({ type: 'keyboard', keys: inp.keys, chars: inp.text ? inp.text.length : 0 });
        return { text: inp.keys ? `Tasten gedrückt: ${inp.keys}` : `${inp.text.length} Zeichen getippt.`, display: { type: 'pc-action', action: inp.keys ? 'Tasten: ' + inp.keys : 'Text getippt', detail: inp.text ? inp.text.slice(0, 160) : '' } };
      },
    },
    {
      name: 'system_info', kind: 'pc', permission: 'system',
      description: 'Liefert Systeminformationen (Betriebssystem, CPU, GPU, RAM, Laufwerke, Bildschirm).',
      schema: z.object({}),
      async run(inp, ctx) {
        await ctx.perms.require('system', { title: 'Systeminformationen lesen' });
        const base = { platform: `${os.type()} ${os.release()}`, arch: os.arch(), host: os.hostname(), cpus: os.cpus().length, cpu: os.cpus()[0] && os.cpus()[0].model, ramGB: +(os.totalmem() / 2 ** 30).toFixed(1), freeRamGB: +(os.freemem() / 2 ** 30).toFixed(1), uptimeH: +(os.uptime() / 3600).toFixed(1), displays: ctx.screen.displays() };
        let extra = {};
        if (process.platform === 'win32') { try { extra = await ctx.pc.call('sysinfo', {}, 30000); } catch (e) { extra = { error: e.message }; } }
        return { text: JSON.stringify({ ...base, ...extra }, null, 2) };
      },
    },
  ];
}

module.exports = { tools };
