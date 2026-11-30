'use strict';
// Windows-only smoke test: compiles and talks to the PowerShell/Win32 helpers SOUL uses for PC control and speech.
const assert = require('assert');
const { PcHelper } = require('../../src/main/helpers/pc');
const { WindowsStt } = require('../../src/main/voice');

(async () => {
  if (process.platform !== 'win32') { console.log('Nur unter Windows – übersprungen.'); return; }
  const pc = new PcHelper();
  const info = await pc.start();
  console.log('PC-Helfer bereit, Bildschirm:', info);
  assert.equal(await pc.call('ping'), 'pong');
  const wins = await pc.call('windows');
  console.log('Fenster gefunden:', Array.isArray(wins) ? wins.length : wins ? 1 : 0);
  await pc.call('move', { x: 120, y: 140 });
  const cur = await pc.call('cursor');
  console.log('Mauszeiger nach move(120,140):', cur, cur.x === 120 && cur.y === 140 ? '✓' : '(Runner ohne interaktiven Desktop)');
  const keys = await pc.call('keys', { vks: [0x10], ext: [false] });
  assert.equal(keys, 'ok');
  const si = await pc.call('sysinfo', {}, 60000);
  console.log('Systeminfo:', JSON.stringify(si).slice(0, 300));
  assert.ok(si.os, 'sysinfo liefert Betriebssystem');
  pc.stop();

  const events = [];
  const stt = new WindowsStt((e) => events.push(e));
  stt.start('de-DE');
  await new Promise((r) => setTimeout(r, 15000));
  stt.stop();
  console.log('Spracherkennung-Ereignisse:', JSON.stringify(events.slice(0, 3)));
  assert.ok(events.some((e) => e.type === 'ready' || e.type === 'error' || e.type === 'stopped'), 'STT-Helfer antwortet mit JSON');
  const fatal = events.find((e) => e.type === 'error' && !/Spracherkennung installiert|Mikrofon|audio|Audio|device|Gerät/i.test(e.message));
  if (fatal) throw new Error('STT-Helfer-Fehler: ' + fatal.message);
  console.log('Alle Windows-Helfer funktionieren ✓');
})().catch((e) => { console.error(e); process.exit(1); });
