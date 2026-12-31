'use strict';
// Windows only: drives real programs through the same helper Soul uses (no model involved).
const assert = require('assert');
const { execFileSync, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { PcHelper, parseKeys } = require('../../src/main/helpers/pc');
const { pickElements } = require('../../src/main/tools/pc');
const { WindowsStt } = require('../../src/main/voice');
const shots = path.resolve('ci-shots'); fs.mkdirSync(shots, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => { try { execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.X,$b.Y,0,0,$i.Size); $i.Save('${path.join(shots, n + '.png')}')`]); } catch (e) { console.log('Bildschirmfoto nicht möglich:', e.message.slice(0, 200)); } };

(async () => {
  if (process.platform !== 'win32') { console.log('Nur unter Windows, übersprungen.'); return; }
  const pc = new PcHelper(); console.log('Bildschirm:', await pc.start()); assert.equal(await pc.call('ping'), 'pong');
  await pc.call('move', { x: 120, y: 140 }); const cur = await pc.call('cursor'); console.log('Maus:', cur); const interactive = cur.x === 120 && cur.y === 140;
  const si = await pc.call('sysinfo', {}, 60000); console.log('System:', JSON.stringify(si).slice(0, 300)); assert.ok(si.os);

  // Editor: open, type umlauts, read the text back through UI Automation
  console.log(await pc.call('open', { target: 'notepad' })); await wait(3500); let w = await pc.call('active'); console.log('Aktiv:', w.title, '/', w.process);
  if (!/notepad/i.test(w.process)) { await pc.call('focus', { title: 'notepad' }).catch((e) => console.log('focus:', e.message)); w = await pc.call('active'); }
  await pc.call('type', { text: 'Grüße von Soul: äöü ß € 123', delay: 3 }); await wait(500);
  const el = pickElements((await pc.call('elements', { max: 200 }, 20000)).items); console.log('Elemente:', el.length, JSON.stringify(el.slice(0, 8).map((e) => [e.n, e.type, e.name, e.value.slice(0, 40)]))); shot('editor');
  if (interactive) { assert.ok(el.length > 3, 'Bedienelemente gefunden'); assert.ok(el.some((e) => /Grüße von Soul: äöü ß € 123/.test(e.value)), 'getippter Text steht im Editor'); }
  await pc.call('window', { action: 'close' }); await wait(700); await pc.call('keys', parseKeys('tab')); await pc.call('keys', parseKeys('enter')); await wait(600); execFile('taskkill', ['/IM', 'notepad.exe', '/F'], () => {});

  // Paint: a real mouse stroke
  try {
    console.log(await pc.call('open', { target: 'mspaint' })); await wait(5000); await pc.call('window', { action: 'maximize', title: 'Paint' }); await wait(800); w = await pc.call('active'); console.log('Aktiv:', w.title, w.width + 'x' + w.height);
    const cx = Math.round(w.x + w.width * 0.35), cy = Math.round(w.y + w.height * 0.5), c = []; for (let i = 0; i <= 60; i++) c.push(Math.round(cx + 90 * Math.cos(i / 60 * 2 * Math.PI)), Math.round(cy + 90 * Math.sin(i / 60 * 2 * Math.PI)));
    console.log('Striche:', await pc.call('stroke', { strokes: [c, [cx - 40, cy - 20, cx - 38, cy - 20], [cx + 40, cy - 20, cx + 42, cy - 20]], delay: 4 })); await wait(700); shot('paint'); execFile('taskkill', ['/IM', 'mspaint.exe', '/F'], () => {});
  } catch (e) { console.log('Paint auf diesem Runner nicht nutzbar:', e.message); }
  await assert.rejects(pc.call('open', { target: 'gibtesnicht-xyz' }), /nicht gefunden/); pc.stop();

  const events = [], stt = new WindowsStt((e) => events.push(e)); stt.start('de-DE'); await wait(12000); stt.stop(); console.log('Windows-Spracherkennung:', JSON.stringify(events.slice(0, 3)));
  const fatal = events.find((e) => e.type === 'error' && !/Spracherkennung installiert|Mikrofon|audio|device|Gerät/i.test(e.message)); if (fatal) throw new Error(fatal.message);
  console.log('Windows-Helfer in Ordnung', interactive ? '' : '(ohne interaktiven Desktop)');
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
