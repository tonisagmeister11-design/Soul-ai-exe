'use strict';
// Windows only: installs the finished Soul installer over the last "SOUL AI" version, starts the installed program,
// loads a real model and lets it work. Run after "npm run dist:win". Needs playwright-core.
const assert = require('assert');
const { execFileSync, spawnSync } = require('child_process');
const os = require('os'), fs = require('fs');
const path = require('path');
const { _electron } = require('playwright-core');
const L = process.env.LOCALAPPDATA, A = process.env.APPDATA, out = path.resolve('ci-shots'); fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const ps = (c) => execFileSync('powershell.exe', ['-NoProfile', '-Command', c]).toString().trim();
const desk = (n) => { try { ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.X,$b.Y,0,0,$i.Size); $i.Save('${path.join(out, n + '.png')}')`); } catch (e) { log('Foto:', e.message.slice(0, 120)); } };
const setup = path.resolve('release', fs.readdirSync('release').find((f) => /^Soul-.*-Setup\.exe$/.test(f))), inst = path.join(L, 'Programs', 'Soul'), oldInst = path.join(L, 'Programs', 'SOUL AI'), exe = path.join(inst, 'Soul.exe');
const run = (f, a) => { const r = spawnSync(f, a, { timeout: 600000 }); log(path.basename(f), a.join(' '), '->', r.status); return r.status; };

(async () => {
  // ---- update from the previous version keeps the data and removes the old program
  if (process.env.SOUL_OLD_SETUP && fs.existsSync(process.env.SOUL_OLD_SETUP)) {
    assert.equal(run(process.env.SOUL_OLD_SETUP, ['/S']), 0); assert.ok(fs.existsSync(path.join(oldInst, 'SOUL AI.exe')), 'alte Version installiert');
    fs.mkdirSync(path.join(A, 'SOUL AI'), { recursive: true }); fs.writeFileSync(path.join(A, 'SOUL AI', 'memory.json'), JSON.stringify([{ id: 'm1', type: 'fact', content: 'Lieblingsfarbe Gold', tags: [], created: 1, updated: 1 }])); fs.writeFileSync(path.join(oldInst, 'eigene-datei.txt'), 'bleibt');
  }
  // ---- and from Soul 1.1, which sits in the same folder
  if (process.env.SOUL_PREV_SETUP && fs.existsSync(process.env.SOUL_PREV_SETUP)) { assert.equal(run(process.env.SOUL_PREV_SETUP, ['/S']), 0); log('Vorher:', ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`)); fs.writeFileSync(path.join(inst, 'resources', 'rest-von-1.1.txt'), 'x'); fs.writeFileSync(path.join(inst, 'meine-datei.txt'), 'bleibt'); }
  assert.equal(run(setup, ['/S']), 0); assert.ok(fs.existsSync(exe), 'Soul.exe installiert'); if (process.env.SOUL_PREV_SETUP) { assert.ok(!fs.existsSync(path.join(inst, 'resources', 'rest-von-1.1.txt')), 'alte Programmteile weg'); assert.ok(fs.existsSync(path.join(inst, 'meine-datei.txt')), 'eigene Datei im Programmordner bleibt'); fs.rmSync(path.join(inst, 'meine-datei.txt')); } assert.ok(ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`).startsWith(require('../../package.json').version), 'neue Version'); assert.ok(!fs.existsSync(path.join(oldInst, 'SOUL AI.exe')), 'altes Programm entfernt'); if (process.env.SOUL_OLD_SETUP) assert.ok(fs.existsSync(path.join(oldInst, 'eigene-datei.txt')), 'fremde Datei bleibt');
  const sm = path.join(A, 'Microsoft', 'Windows', 'Start Menu', 'Programs'); assert.ok(fs.existsSync(path.join(sm, 'Soul.lnk'))); assert.ok(!fs.existsSync(path.join(sm, 'SOUL AI', 'SOUL AI.lnk')));
  log('Version:', ps(`(Get-Item '${exe}').VersionInfo | ForEach-Object { $_.ProductName + ' ' + $_.ProductVersion }`), '| Größe MB:', ps(`[math]::Round((Get-ChildItem '${inst}' -Recurse | Measure-Object Length -Sum).Sum/1MB)`));
  log('Engine:', spawnSync(path.join(inst, 'resources', 'llama', 'llama-server.exe'), ['--version']).stderr.toString().trim().split('\n').slice(0, 2).join(' | ')); log(spawnSync(path.join(inst, 'resources', 'llama', 'llama-server.exe'), ['--list-devices']).stdout.toString().trim());

  // ---- first start
  const app = await _electron.launch({ executablePath: exe, args: [], timeout: 90000 }), page = await app.firstWindow(), errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); if (/Context (Lost|Restored)/.test(m.text())) log('Grafik:', m.text()); });
  await page.waitForFunction(() => !!window.soul); const snap = async (n) => { await page.screenshot({ path: path.join(out, n + '.png') }).catch((e) => log('snap', e.message.slice(0, 100))); };
  await wait(2500); await snap('start-1'); await wait(3500); await snap('start-2'); await page.keyboard.press('Escape'); await wait(3500); await snap('start-3');
  const init = await page.evaluate(async () => { const i = await window.soul.init(); return { v: i.version, skills: (await window.soul.skills()).length, mem: (await window.soul.memoryList()).map((m) => m.content), brain: await window.soul.brain() }; }); log('init', JSON.stringify(init).slice(0, 900));
  assert.ok(init.skills > 350); if (process.env.SOUL_OLD_SETUP) assert.ok(init.mem.includes('Lieblingsfarbe Gold'), 'Erinnerungen übernommen');

  // ---- real brain, real voice
  await page.evaluate(() => { window.__ev = []; window.soul.on((c, p) => { if (c === 'agent' && ['tool_start', 'tool_end', 'notice', 'turn_end'].includes(p.type)) window.__ev.push([p.type, p.name || '', JSON.stringify(p.input || p.text || p.reason || p.message || '').slice(0, p.name === 'draw' ? 4000 : 500) + (p.display && p.display.type === 'drawing' ? '\n   SVG ' + String(p.display.svg).replace(/\s+/g, ' ').slice(0, 5000) : ''), p.ok]); }); });
  const dl = page.evaluate(() => window.soul.installBrain('soul-basis').then(() => 'ok', (e) => String(e.message))); await wait(9000); await snap('download'); log('Gehirn geladen:', await dl);
  log('Stimme:', await page.evaluate(() => window.soul.installVoice().then(() => 'ok', (e) => String(e.message))));
  const heard = await page.evaluate(async () => { const s = await window.soul.speak('Hallo, ich bin Soul. Heute ist ein schöner Tag.'); const f = s.samples ? Float32Array.from(s.samples) : null;  const text = f ? await window.soul.listen(f, s.rate || s.sampleRate) : null; return { keys: Object.keys(s), n: f && f.length, rate: s.rate || s.sampleRate, text: text && (text.text || text) }; }).catch((e) => ({ error: e.message })); log('Sprechen und verstehen:', JSON.stringify(heard));
  await snap('einrichtung'); await page.evaluate(() => window.soul.setAccess('full')); const go = page.locator('#ask [data-done]'); await go.scrollIntoViewIfNeeded(); await go.click({ timeout: 8000 }); await wait(1500); await snap('startseite'); assert.equal(await page.locator('#ask .dialog').count(), 0, 'Einrichtung lässt sich abschließen');
  const ask = async (text, name, minutes, opts = {}) => {
    log('NUTZER:', text); await page.evaluate(() => { window.__ev.length = 0; }); await page.locator('#input').fill(text); await page.locator('#input').press('Enter'); const end = Date.now() + minutes * 60000; let k = 0, seen = 0;
    for (;;) { await wait(3000); const ev = await page.evaluate(() => window.__ev); for (; seen < ev.length; seen++) log('  ', ev[seen].join(' ').slice(0, ev[seen][1] === 'draw' ? 9000 : 420)); if (ev.some((e) => e[0] === 'turn_end')) break; if (Date.now() > end) { log('  Zeit abgelaufen, breche ab'); await page.evaluate(() => window.soul.cancel()); await page.waitForFunction(() => window.__ev.some((e) => e[0] === 'turn_end'), null, { timeout: 60000 }); break; } /* stopping must always work, whatever Soul is waiting for */ if (opts.desk && ++k % 8 === 0) desk(`${name}-${k}`); }
    if (opts.desk) desk(name + '-ende'); await wait(1500); await snap(name); return page.evaluate(() => window.__ev);
  };
  await ask('Hallo Soul! Wer bist du und läufst du über eine Cloud?', 'chat-hallo', 6);
  await ask('Öffne den Editor und schreibe dort: Hallo Welt von Soul', 'pc-editor', 10, { desk: true });
  await ask('Öffne Paint und male ein einfaches Haus mit Tür, Dach und Sonne.', 'pc-paint', 14, { desk: true });
  await ask('Öffne auf YouTube den Kanal von Gronkh und sag mir, wie viele Abonnenten er hat.', 'youtube', 10, { desk: true });
  // E-mail in the installed program: a real sign-in, a password encrypted by Windows, an answer written by the brain and sent after the click
  const { imapServer, smtpServer, INBOX } = require('../mailserver'), imap = await imapServer({ INBOX: INBOX(), Gesendet: [] }), smtp = await smtpServer(), box = (p) => ({ host: '127.0.0.1', port: p });
  const wrong = await page.evaluate((a) => window.soul.addMail(a).then(() => 'ok', (e) => String(e.message)), { address: 'max@post.test', password: 'falsch', imap: box(imap.port), smtp: box(smtp.port) }); assert.match(wrong, /nimmt die Anmeldung nicht an/);
  const mails = await page.evaluate((a) => window.soul.addMail(a), { address: 'max@post.test', password: 'geheim', name: 'Max Muster', imap: box(imap.port), smtp: box(smtp.port) }); assert.equal(mails.length, 1); const secret = fs.readFileSync(path.join(A, 'SOUL AI', 'mail-accounts.json'), 'utf8'); assert.ok(!secret.includes('geheim') && secret.length > 200); log('Postfach verbunden, Passwort verschlüsselt');
  const click = page.locator('.dialog:has(.mailform) button', { hasText: /^Senden$/ }).waitFor({ timeout: 600000 }).then(async () => { await wait(900); await snap('mail-dialog'); await page.locator('.dialog:has(.mailform) button', { hasText: /^Senden$/ }).click(); }).catch((e) => log('Kein Sendedialog:', e.message.split('\n')[0]));
  await page.locator('#rail [aria-label="Neues Gespräch"]').click(); await wait(1500); // a short conversation: this PC reads only some twenty tokens a second
  await ask('Antworte Anna auf ihre E-Mail, dass ich am Samstag um acht komme.', 'mail', 10); await Promise.race([click, wait(3000)]); log('E-Mail angekommen:', smtp.got.length ? JSON.stringify({ to: smtp.got[0].to, text: smtp.got[0].data.slice(-700) }) : 'NEIN'); await page.evaluate((id) => window.soul.removeMail(id), mails[0].id); imap.srv.close(); smtp.srv.close();
  await ask('Starte einen Agenten im Hintergrund, der in einer Datei gedicht.txt ein kurzes Gedicht über den Winter schreibt.', 'agent', 8); await wait(60000); await snap('agent-spaeter'); let ags = []; for (let i = 0; i < 24; i++) { ags = await page.evaluate(() => window.soul.agents()); if (!ags.some((x) => x.status === 'running')) break; await wait(10000); } log('Agenten:', JSON.stringify(ags).slice(0, 500));
  const poems = []; (function walk(d, n) { try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { if (n < 6) walk(f, n + 1); } else if (/gedicht\.txt$/i.test(e.name)) poems.push(f); } } catch {} })(path.join(os.homedir(), 'Documents'), 0);
  log('Gedicht-Datei:', poems.length ? poems.map((f) => `${f} (${fs.statSync(f).size} Bytes)`).join(', ') : 'FEHLT'); if (ags.some((x) => x.status === 'done')) assert.ok(poems.length, 'Agent meldet fertig, aber die Datei fehlt');
  // ---- Soul Code: open the workspace, new project, terminal, editor, a real task
  await page.locator('#rail [data-id="code"]').click(); await page.waitForSelector('#cStart h1', { timeout: 15 * 60000 }); // opens by itself once Soul has summed up the agent's report
  await wait(700); await snap('code-start'); await page.locator('#cStart [data-a="new"]').click(); await page.locator('#ask input').fill('Größen Rechner'); await page.locator('#ask .btn.go').click(); await page.waitForSelector('#cTree', { timeout: 20000 }); await page.waitForFunction(() => window.app.code.st.folder, null, { timeout: 20000 }); await wait(1500); await snap('code-leer');
  const proj = await page.evaluate(() => window.app.code.st.folder); log('Projekt:', proj); assert.ok(/Größen Rechner$/.test(proj) && fs.existsSync(proj));
  const term = async (c) => page.evaluate(async (cmd) => { let t = ''; const off = window.soul.on((ch, p) => { if (ch === 'code-term' && p.type === 'data') t += p.text; }); const r = await window.soul.code.shell(cmd); if (typeof off === 'function') off(); return { code: r.code, text: t, cwd: (await window.soul.code.state()).cwd }; }, c);
  const t1 = await term('mkdir unterordner | Out-Null; cd unterordner; "Grüße aus PowerShell"'); log('Terminal:', JSON.stringify(t1)); assert.equal(t1.code, 0); assert.match(t1.text, /Grüße aus PowerShell/); assert.ok(/unterordner$/.test(t1.cwd)); const t2 = await term('cd ..; cmd /c "exit 3"'); assert.equal(t2.code, 3); assert.equal(t2.cwd, proj);
  const slow = page.evaluate(() => window.soul.code.shell('ping -n 60 127.0.0.1')); await wait(3000); await page.evaluate(() => window.soul.code.shellStop()); const s0 = Date.now(); await slow; assert.ok(Date.now() - s0 < 15000, 'Beenden wirkt sofort'); await wait(800); log('ping übrig:', ps('@(Get-Process ping -ErrorAction SilentlyContinue).Count'));
  await page.evaluate(() => window.app.code.setMode('edit')); await ask('Schreibe ein Java-Programm Rechner.java. Es fragt nach Breite und Höhe und gibt die Fläche aus. Prüfe es mit java_build und der Eingabe 3 und 4.', 'code-java', 20); await page.evaluate(() => window.app.code.go('changes')); await wait(1500); await snap('code-aenderungen'); const ch = await page.evaluate(() => window.soul.code.changes('session')); log('Änderungen:', JSON.stringify(ch.files.map((f) => [f.rel, f.status, f.added]))); const javaFile = ch.files.find((f) => /\.java$/.test(f.rel)); if (javaFile) { await page.evaluate((r) => window.app.code.file(r), javaFile.rel); await wait(1200); await snap('code-editor'); log(fs.readFileSync(path.join(proj, javaFile.rel), 'utf8').slice(0, 1500)); } else log('KEINE JAVA-DATEI');
  await page.evaluate(() => window.app.code.leave()); await wait(1200); await snap('code-verlassen'); assert.ok(!(await page.evaluate(() => document.body.classList.contains('coding'))));
  log('Not-Aus:', JSON.stringify(await page.evaluate(() => window.soul.killSwitch(true)))); await wait(900); await snap('not-aus'); await page.evaluate(() => window.soul.killSwitch(false));
  const umlaut = path.join(path.parse(L).root, 'Jürgen Größe', 'Soul Gehirne'); await page.evaluate((d) => window.soul.updateSettings({ brain: { modelsDir: d } }), umlaut);
  log('Fehler im Fenster:', JSON.stringify(errors)); await Promise.race([app.evaluate(({ app: a }) => a.quit()).catch(() => {}), wait(20000)]); await wait(6000);
  try { fs.cpSync(path.join(L, 'Soul', 'logs'), path.join(out, 'logs'), { recursive: true }); fs.copyFileSync(path.join(A, 'SOUL AI', 'activity.log'), path.join(out, 'activity.log')); } catch (e) { log(e.message); }
  log('Prozesse übrig:', ps("@(Get-Process Soul,llama-server -ErrorAction SilentlyContinue).Count"));

  // ---- second start: everything is remembered, and a user name with umlauts in the path is no problem
  fs.mkdirSync(path.dirname(umlaut), { recursive: true }); fs.renameSync(path.join(L, 'Soul', 'models'), umlaut);
  const app2 = await _electron.launch({ executablePath: exe, args: [], timeout: 90000 }), p2 = await app2.firstWindow(); await p2.waitForFunction(() => !!window.soul); await wait(9000); await p2.screenshot({ path: path.join(out, 'zweiter-start.png') });
  const again = await p2.evaluate(async () => { const done = new Promise((r) => { let t = ''; setTimeout(() => r({ ok: false, error: 'keine Antwort in 8 Minuten', t }), 480000); window.soul.on((c, p) => { if (c !== 'agent') return; if (p.type === 'text') t += p.delta; if (p.type === 'turn_end') r({ ok: p.ok, error: p.error, t }); }); }); const say = await window.soul.speak('Guten Morgen').then((x) => x.samples.length, (e) => e.message); const convs = (await window.soul.conversations()).length; await window.soul.newConversation(); await window.soul.send('Was ist 12 mal 12? Antworte nur mit der Zahl.', [], {}); return { say, convs, ...(await Promise.race([done, new Promise((r) => setTimeout(() => r({ t: 'Zeit' }), 300000))])) }; });
  log('Zweiter Start:', JSON.stringify(again).slice(0, 400)); assert.ok(again.say > 1000, 'Stimme im Umlaut-Ordner'); assert.match(again.t, /144/); assert.ok(again.convs > 0, 'Gespräche gespeichert'); await app2.evaluate(({ app: a }) => a.quit()).catch(() => {}); await wait(6000);

  // ---- uninstall
  spawnSync(path.join(inst, 'Uninstall Soul.exe'), ['/S']); for (let i = 0; i < 30 && fs.existsSync(exe); i++) await wait(1000);
  assert.ok(!fs.existsSync(exe), 'deinstalliert'); assert.ok(fs.existsSync(path.join(A, 'SOUL AI')), 'persönliche Daten bleiben'); assert.ok(!fs.existsSync(path.join(sm, 'Soul.lnk'))); assert.deepEqual(errors.filter((e) => !/net::ERR|favicon/.test(e)), []); log('Alles in Ordnung');
})().then(() => process.exit(0), (e) => { console.error(e); desk('fehler'); process.exit(1); });
