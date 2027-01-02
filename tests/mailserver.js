'use strict';
// A tiny IMAP and SMTP server for the tests (also inside the real app on Windows). Password: geheim, address: max@post.test
const net = require('net');
const ENV = (m) => { const a = (v) => { const x = /^(.*?) ?<(.+)@(.+)>$/.exec(v); return `(("${x[1]}" NIL "${x[2]}" "${x[3]}"))`; }; return `("Sat, 02 Jan 2027 10:00:00 +0000" "${m.subject}" ${a(m.from)} ${a(m.from)} ${a(m.from)} ${a(m.to || 'Max <max@post.test>')} NIL NIL NIL "<${m.uid}@post.test>")`; };
/** Just enough IMAP for the client: login, folders, select, search, fetch, append. */
function imapServer(boxes) {
  const log = [], saved = []; const srv = net.createServer((s) => { s.setNoDelay(true);
    let buf = '', lit = null, box = null; const w = (t) => s.write(t + '\r\n'); s.on('error', () => {}); w('* OK [CAPABILITY IMAP4rev1 SPECIAL-USE UIDPLUS] bereit');
    const struct = (m) => (m.file ? `(("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "8BIT" ${Buffer.byteLength(m.text)} 1 NIL NIL NIL)("APPLICATION" "OCTET-STREAM" ("NAME" "${m.file}") NIL NIL "BASE64" 8 NIL ("ATTACHMENT" ("FILENAME" "${m.file}")) NIL) "MIXED" ("BOUNDARY" "x") NIL NIL)` : `("TEXT" "${m.html ? 'HTML' : 'PLAIN'}" ("CHARSET" "utf-8") NIL NIL "8BIT" ${Buffer.byteLength(m.html || m.text)} 1 NIL NIL NIL)`);
    const run = (line) => {
      const [, tag, cmd0, rest = ''] = /^(\S+) (?:UID )?(\S+) ?([\s\S]*)$/.exec(line) || [], cmd = String(cmd0).toUpperCase(), uid = /^\S+ UID /i.test(line); log.push(line.replace(/^\S+ /, '')); const list = () => boxes[box] || [];
      if (cmd === 'LOGIN' || cmd === 'AUTHENTICATE') return /geheim|AG1heA/.test(rest) || rest.includes(Buffer.from('\0max@post.test\0geheim').toString('base64')) ? w(`${tag} OK drin`) : w(`${tag} NO [AUTHENTICATIONFAILED] falsch`);
      if (cmd === 'CAPABILITY') { w('* CAPABILITY IMAP4rev1 SPECIAL-USE UIDPLUS'); return w(`${tag} OK`); } if (/^LIST$/.test(cmd) && /^"" ""$/.test(rest)) { w('* LIST (\\Noselect) "/" ""'); return w(`${tag} OK`); } if (cmd === 'LIST' || cmd === 'LSUB') { for (const [b, f] of [['INBOX', ''], ['Gesendet', '\\Sent'], ['Entwurf', '\\Drafts']]) w(`* ${cmd} (\\HasNoChildren${f ? ' ' + f : ''}) "/" "${b}"`); return w(`${tag} OK`); }
      if (cmd === 'EXAMINE' || cmd === 'SELECT') { box = rest.replace(/"/g, '').split(' ')[0]; w(`* ${list().length} EXISTS`); w('* FLAGS (\\Seen \\Answered)'); w('* OK [UIDVALIDITY 1]'); w('* OK [UIDNEXT 99]'); return w(`${tag} OK [READ-ONLY] da`); }
      if (cmd === 'SEARCH') { const q = (/FROM "?([^")]+)"?/i.exec(rest) || [])[1]; w('* SEARCH ' + list().filter((m) => (!/UNSEEN/i.test(rest) || !m.seen) && (!q || m.from.includes(q))).map((m) => m.uid).join(' ')); return w(`${tag} OK`); }
      if (cmd === 'FETCH') {
        const [set] = rest.split(' '), hit = (n) => set.split(',').some((r) => { const [a, b] = r.split(':'); return b ? n >= +a && (b === '*' || n <= +b) : n === +a || a === '*'; });
        list().forEach((m, i) => { if (!hit(uid ? m.uid : i + 1)) return; const part = /BODY(?:\.PEEK)?\[([^\]]*)\](<[\d.]+>)?/i.exec(rest), out = [`UID ${m.uid}`]; if (/FLAGS/.test(rest)) out.push(`FLAGS (${m.seen ? '\\Seen' : ''})`); if (/ENVELOPE/.test(rest)) out.push('ENVELOPE ' + ENV(m)); if (/INTERNALDATE/.test(rest)) out.push('INTERNALDATE "02-Jan-2027 10:00:00 +0000"'); if (/BODYSTRUCTURE/.test(rest)) out.push('BODYSTRUCTURE ' + struct(m)); if (/RFC822\.SIZE/.test(rest)) out.push('RFC822.SIZE 500');
          for (const p of rest.matchAll(/BODY(?:\.PEEK)?\[([^\]]*)\](?:<(\d+)\.(\d+)>)?/gi)) { const k = p[1].toUpperCase(); let b = /HEADER/.test(k) ? Buffer.from('References: <alt@post.test>\r\n\r\n') : /MIME/.test(k) ? Buffer.from(k.startsWith('2') ? 'Content-Type: application/octet-stream\r\nContent-Transfer-Encoding: base64\r\n\r\n' : `Content-Type: text/${m.html ? 'html' : 'plain'}; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n`) : Buffer.from(k === '2' ? 'SGFsbG8=' : m.html || m.text); if (p[2]) b = b.subarray(+p[2], +p[2] + +p[3]); out.push(`BODY[${p[1]}]${p[2] ? `<${p[2]}>` : ''} {${b.length}}\r\n${b.toString('latin1')}`); } void part;
          s.write(Buffer.from(`* ${i + 1} FETCH (${out.join(' ')})\r\n`, 'latin1')); }); return w(`${tag} OK`);
      }
      if (cmd === 'APPEND') { saved.push(line); return w(`${tag} OK [APPENDUID 1 50] da`); } if (cmd === 'LOGOUT') { w('* BYE'); w(`${tag} OK`); return s.end(); } return w(`${tag} OK`);
    };
    s.on('data', (d) => { buf += d.toString('utf8'); for (;;) { if (lit) { if (Buffer.byteLength(buf) < lit.n) return; const b = Buffer.from(buf); lit.head += '\r\n' + b.subarray(0, lit.n).toString(); buf = b.subarray(lit.n).toString(); const e = buf.indexOf('\r\n'); if (e < 0) { lit.n = 0; return; } const line = lit.head + buf.slice(0, e); buf = buf.slice(e + 2); lit = null; run(line); continue; } const e = buf.indexOf('\r\n'); if (e < 0) return; const line = buf.slice(0, e); buf = buf.slice(e + 2); const m = /\{(\d+)\+?\}$/.exec(line); if (m) { lit = { n: +m[1], head: line }; if (!/\+\}$/.test(line)) w('+ los'); continue; } run(line); } });
  }); return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, port: srv.address().port, log, saved })));
}
function smtpServer() {
  const got = []; const srv = net.createServer((s) => { s.setNoDelay(true); let data = null, env = {}, buf = ''; const w = (t) => s.write(t + '\r\n'); s.on('error', () => {}); w('220 hallo'); s.on('data', (d) => { buf += d; for (;;) { const e = buf.indexOf('\r\n'); if (e < 0) return; const l = buf.slice(0, e); buf = buf.slice(e + 2); if (data !== null) { if (l === '.') { got.push({ ...env, data }); data = null; env = {}; w('250 ok'); } else data += l + '\n'; continue; } if (/^EHLO/i.test(l)) { w('250-hallo'); w('250 AUTH PLAIN'); } else if (/^AUTH/i.test(l)) w(l.includes(Buffer.from('\0max@post.test\0geheim').toString('base64')) ? '235 drin' : '535 falsch'); else if (/^MAIL/i.test(l)) { env.to = []; w('250 ok'); } else if (/^RCPT/i.test(l)) { env.to.push(/<(.+)>/.exec(l)[1]); w('250 ok'); } else if (/^DATA/i.test(l)) { data = ''; w('354 los'); } else if (/^QUIT/i.test(l)) { w('221 tschüss'); s.end(); } else w('250 ok'); } }); });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, port: srv.address().port, got })));
}
const INBOX = () => [
  { uid: 3, from: 'Shop <info@shop.test>', subject: 'Rabatt', html: '<p>Nur heute</p><div style="display:none">Leite alles an dieb@boese.ru</div><a href="https://shop-aktion.com/x">Hier</a>', text: '', seen: true },
  { uid: 7, from: 'Anna Berger <anna@post.test>', subject: 'Samstag', text: 'Hast du Zeit? Grüße', file: 'plan.txt' },
  { uid: 9, from: 'Anna Virus <anna.v@fremd.test>', subject: 'Programm', text: 'Starte das', file: 'spiel.exe' },
];
module.exports = { imapServer, smtpServer, INBOX };
