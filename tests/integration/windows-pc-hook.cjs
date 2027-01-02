'use strict';
// Windows only, started with SOUL_TEST_HOOK inside the real app: Soul's own PC tools work in real programs, without a model.
// SOUL_TEST_HOOK=<this file> electron .
const assert = require('assert'), fs = require('fs'), path = require('path');
const shots = path.resolve('ci-shots'); fs.mkdirSync(shots, { recursive: true });
module.exports = async ({ svc, app, win }) => {
  const nap = (ms) => new Promise((r) => setTimeout(r, ms)); let code = 0;
  const signal = new AbortController().signal, conv = { id: 'test', messages: [], packs: new Set() };
  const use = async (name, input) => { const r = await svc.registry.execute({ id: name, name, input }, svc.makeToolCtx({ toolId: name, signal, conv, progress() {} })); const text = r.summary || (typeof r.content === 'string' ? r.content : r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n')); console.log(`HOOK ${name}: ${r.isError ? 'FEHLER ' : ''}${text.slice(0, 900)}`); assert.equal(r.isError, false, name + ': ' + text); return { ...r, text }; };
  const photo = async (n) => { const s = await svc.screen.capture({ hideSoul: false }); fs.writeFileSync(path.join(shots, n + '.jpg'), Buffer.from(s.base64, 'base64')); };
  try {
    const { ACCESS } = require('../../src/main/permissions'); svc.store.update({ access: 'full', permissions: ACCESS.full, ui: { setupDone: true, introEnabled: false } }); await nap(4000);

    // E-mail: Windows encrypts the password, the finished mail is shown in the window, and a change made there is what goes out
    const { imapServer, smtpServer, INBOX } = require('../mailserver'), imap = await imapServer({ INBOX: INBOX(), Gesendet: [] }), smtp = await smtpServer(), js = (c) => win().webContents.executeJavaScript(c, true); svc.mail.lookup = { mx: async () => [], autoconfig: async () => '' };
    await svc.mail.add({ address: 'max@post.test', password: 'geheim', name: 'Max Muster', imap: { host: '127.0.0.1', port: imap.port }, smtp: { host: '127.0.0.1', port: smtp.port } }); assert.ok(!fs.readFileSync(svc.mail.file, 'utf8').includes('geheim')); console.log('HOOK Passwort verschlüsselt, Länge', JSON.parse(fs.readFileSync(svc.mail.file, 'utf8')).accounts[0].secret.length);
    const inbox = await use('mail_list', {}); assert.match(String(inbox.content), /Samstag/); const sending = use('mail_send', { reply_to: 'Anna Berger', text: 'Hallo Anna, ich komme um sieben.' }); for (let i = 0; i < 40 && !(await js(`!!document.querySelector('.mailform textarea')`)); i++) await nap(250); await nap(600); await photo('e-mail-senden');
    await js(`(()=>{const t=document.querySelector('.mailform textarea');t.value=t.value.replace('sieben','acht');[...document.querySelectorAll('.dialog button')].find(b=>b.textContent==='Senden').click()})()`); await sending; assert.match(smtp.got[0].data, /ich komme um acht/); assert.deepEqual(smtp.got[0].to, ['anna@post.test']); svc.mail.remove('1'); assert.ok(!fs.existsSync(svc.mail.file)); imap.srv.close(); smtp.srv.close(); await nap(500);

    // Editor: type into it, although Soul's own window has the focus, and read the text back
    await use('open', { target: 'editor' }); win().focus(); await nap(600); await use('keyboard', { text: 'Grüße aus Soul: äöü ß € 100 %' }); const look = await use('screen_look', {}); assert.match(look.text, /Grüße aus Soul: äöü ß € 100 %/); await photo('werkzeug-editor');
    await use('window', { action: 'close', title: 'notepad' }); await nap(900); await use('keyboard', { keys: 'tab enter' }).catch(() => {}); await nap(500);

    // Paint: a coloured picture with filled areas
    await use('open', { target: 'paint' }); await nap(2500); await use('window', { action: 'maximize', title: 'Paint' }); await nap(700);
    const svg = '<svg viewBox="0 0 600 420"><rect width="600" height="280" fill="skyblue"/><rect y="280" width="600" height="140" fill="green"/><circle cx="510" cy="70" r="38" fill="gold" stroke="orange"/><rect x="180" y="190" width="220" height="150" fill="saddlebrown" stroke="black"/><polygon points="160,190 290,90 420,190" fill="red" stroke="black"/><rect x="265" y="250" width="50" height="90" fill="#552200" stroke="black"/><rect x="200" y="215" width="45" height="45" fill="white" stroke="black"/><path d="M222 215 V260 M200 237 H245"/></svg>';
    const d = await use('draw', { svg, speed: 'fast' }); await photo('werkzeug-paint'); assert.match(d.text, /in \d+ Farben/, 'Farbpalette gefunden');
    const look2 = async () => { const img = await svc.screen.raw(), seen = {}; for (let i = 0; i < img.data.length; i += 4 * 7) { const [b, g, r] = [img.data[i], img.data[i + 1], img.data[i + 2]]; if (r > 180 && g < 90 && b < 90) seen.rot = (seen.rot || 0) + 1; if (g > 130 && r < 90 && b < 120) seen.gruen = (seen.gruen || 0) + 1; if (b > 200 && r < 190 && g > 180) seen.blau = (seen.blau || 0) + 1; } console.log('HOOK Farbflächen', JSON.stringify(seen)); return seen; }; const seen = await look2(); assert.ok(seen.rot > 1450 && seen.gruen > 9000 && seen.blau > 17000, 'Flächen sind ganz ausgemalt, nicht nur Zickzacklinien');
    // The whole picture again with everything a little smaller: the old version must be gone, not shine through
    const again = await use('draw', { svg: svg.replace('points="160,190 290,90 420,190"', 'points="190,200 290,130 390,200"').replace('x="180" y="190" width="220" height="150"', 'x="200" y="200" width="180" height="140"'), speed: 'fast' }); await photo('werkzeug-paint-neu'); assert.match(again.text, /weggemalt/); const now = await look2(); assert.ok(now.rot < seen.rot * 0.8 && now.rot > seen.rot * 0.3, 'altes Dach ist weg, neues da');
    console.log('HOOK Alles in Ordnung');
  } catch (e) { console.log('HOOK FEHLER', e.stack); code = 1; await photo('werkzeug-fehler').catch(() => {}); }
  for (const n of ['mspaint.exe', 'notepad.exe']) require('child_process').spawnSync('taskkill', ['/IM', n, '/F']);
  svc.shutdown(); app.exit(code);
};
