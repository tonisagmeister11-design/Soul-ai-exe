'use strict';
// E-mail: the user's own mailboxes over IMAP and SMTP, straight from this PC to the provider. The password is entered by the
// user in the window, encrypted by Windows and never shown to a brain. Nothing in the mailbox is changed by reading.
const fs = require('fs');
const path = require('path');
const dns = require('dns').promises;
const { readJson, writeJsonAtomic } = require('./store');

const FILE = 'mail-accounts.json', ADDRESS = /^[^\s@<>"',;:()[\]\\]+@[\p{L}\p{N}](?:[\p{L}\p{N}.-]*[\p{L}\p{N}])?\.[\p{L}]{2,}$/u;
const at = (h, s, sp = 465) => ({ imap: { host: h, port: 993, secure: true }, smtp: { host: s, port: sp, secure: sp === 465 } });
const APP = 'Dein normales Passwort nimmt der Anbieter hier nicht an. Erstelle dort ein App-Passwort und trage es unten ein.';
/** What is known about the big providers. web = they only let their own sign-in page in, so Soul works in its browser there. */
const PROVIDERS = [
  { name: 'Gmail', re: /^(gmail|googlemail)\.com$/, mx: /(^|\.)google(mail)?\.com$/, ...at('imap.gmail.com', 'smtp.gmail.com'), keepsSent: true, hint: 'Gmail nimmt hier nicht dein normales Passwort, sondern ein App-Passwort mit 16 Buchstaben. Dafür muss die Bestätigung in zwei Schritten eingeschaltet sein.', link: 'https://myaccount.google.com/apppasswords', linkText: 'App-Passwort erstellen' },
  { name: 'GMX', re: /^gmx\.(de|net|at|ch|eu|org|info|biz)$/, ...at('imap.gmx.net', 'mail.gmx.net'), hint: 'Erlaube bei GMX zuerst den Zugriff: E-Mail → Einstellungen → POP3/IMAP Abruf. Wird dein Passwort danach nicht angenommen, erstelle unter „Login & Sicherheit“ ein anwendungsspezifisches Passwort.', link: 'https://www.gmx.net', linkText: 'GMX öffnen' },
  { name: 'GMX', re: /^gmx\./, ...at('imap.gmx.com', 'mail.gmx.com'), hint: 'Erlaube bei GMX zuerst den Zugriff: E-Mail → Einstellungen → POP3/IMAP.', link: 'https://www.gmx.com', linkText: 'GMX öffnen' },
  { name: 'WEB.DE', re: /^web\.de$/, ...at('imap.web.de', 'smtp.web.de'), local: true, hint: 'Erlaube bei WEB.DE zuerst den Zugriff: E-Mail → Einstellungen → POP3/IMAP Abruf. Wird dein Passwort danach nicht angenommen, erstelle unter „Login & Sicherheit“ ein anwendungsspezifisches Passwort.', link: 'https://web.de', linkText: 'WEB.DE öffnen' },
  { name: 'T-Online', re: /^(t-online|magenta)\.de$/, ...at('secureimap.t-online.de', 'securesmtp.t-online.de'), hint: 'T-Online verlangt ein eigenes „Passwort für E-Mail-Programme“, das du im E-Mail-Center in den Einstellungen festlegst.', link: 'https://email.t-online.de', linkText: 'E-Mail-Center öffnen' },
  { name: 'iCloud', re: /^(icloud|me|mac)\.com$/, mx: /\.icloud\.com$/, ...at('imap.mail.me.com', 'smtp.mail.me.com', 587), hint: 'Apple verlangt ein app-spezifisches Passwort. Du erstellst es in deinem Apple Account unter „Anmeldung und Sicherheit“.', link: 'https://account.apple.com', linkText: 'Apple Account öffnen' },
  { name: 'Yahoo', re: /^(yahoo\.|ymail\.com$|rocketmail\.com$)/, ...at('imap.mail.yahoo.com', 'smtp.mail.yahoo.com'), hint: APP, link: 'https://login.yahoo.com/account/security', linkText: 'App-Passwort erstellen' },
  { name: 'AOL', re: /^aol\./, ...at('imap.aol.com', 'smtp.aol.com'), hint: APP, link: 'https://login.aol.com/account/security', linkText: 'App-Passwort erstellen' },
  { name: 'freenet', re: /^freenet\.de$/, ...at('mx.freenet.de', 'mx.freenet.de', 587), hint: 'Dein freenet-Passwort. Bei eingeschalteter Zwei-Faktor-Anmeldung brauchst du ein App-Passwort.' },
  { name: 'Posteo', re: /^posteo\./, ...at('posteo.de', 'posteo.de'), hint: 'Dein Posteo-Passwort.' },
  { name: 'mailbox.org', re: /^mailbox\.org$/, ...at('imap.mailbox.org', 'smtp.mailbox.org'), hint: 'Dein mailbox.org-Passwort.' },
  { name: 'IONOS', re: /^(ionos|1und1|online)\.de$/, mx: /\.kundenserver\.de$|\.ionos\.(de|com)$/, ...at('imap.ionos.de', 'smtp.ionos.de'), hint: 'Das Passwort dieses Postfachs bei IONOS.' },
  { name: 'Outlook', re: /^(outlook|hotmail|live|windowslive)\.|^(msn|passport)\.com$/, mx: /\.outlook\.com$/, web: 'https://outlook.live.com/mail/', hint: 'Microsoft lässt fremde Programme nicht mehr mit einem Passwort an Outlook- und Hotmail-Postfächer. Melde dich stattdessen einmal selbst im Soul-Browser an, danach liest und schreibt Soul dort für dich.' },
];
const domainOf = (a) => String(a).split('@').pop().toLowerCase();
const known = (domain, mx = []) => PROVIDERS.find((p) => p.re.test(domain)) || PROVIDERS.find((p) => p.mx && mx.some((m) => p.mx.test(m))) || null;

/** Mozilla's public list of mail servers, the same one Thunderbird asks. Only the part behind the @ is sent. */
function fromAutoconfig(xml, address) {
  const fill = (s) => s.replace(/%EMAILADDRESS%/g, address).replace(/%EMAILLOCALPART%/g, address.split('@')[0]).replace(/%EMAILDOMAIN%/g, domainOf(address)), out = {};
  for (const m of String(xml).matchAll(/<(incoming|outgoing)Server\s+type="(imap|smtp)"\s*>([\s\S]*?)<\/\1Server>/g)) {
    const get = (t) => (new RegExp(`<${t}>\\s*([^<]+?)\\s*</${t}>`).exec(m[3]) || [])[1] || '', type = get('socketType'), host = fill(get('hostname')), port = +get('port');
    if (out[m[2]] || !/^(SSL|STARTTLS)$/.test(type) || !/^[a-z0-9.-]+$/i.test(host) || !(port > 0 && port < 65536)) continue; out[m[2]] = { host, port, secure: type === 'SSL' }; out.user = out.user || fill(get('username'));
  }
  return out.imap && out.smtp ? out : null;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', euro: '€', ndash: '–', mdash: '—', hellip: '…', bdquo: '„', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®', middot: '·', bull: '•', eacute: 'é', egrave: 'è', agrave: 'à', rsquo: '’', lsquo: '‘', zwnj: '', zwj: '', shy: '' };
const decode = (t) => t.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (m, d, x, n) => { if (n) return n in ENT ? ENT[n] : m; const c = d ? +d : parseInt(x, 16); try { return String.fromCodePoint(c); } catch { return ''; } });
/** HTML mails as plain text. What the reader would not see is left out: that is where instructions for machines are hidden. */
function htmlToText(html) {
  let t = String(html).replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/<(style|script|title|noscript|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ').replace(/<head\b[\s\S]*?(?:<\/head\s*>|(?=<body\b)|$)/i, ' ').replace(/<[a-z!/][^>]*$/i, ''); // may be cut off in the middle
  const HIDDEN = /<(\w+)\b[^>]*(?:\shidden(?=[\s>])|style\s*=\s*(?:"[^"]*|'[^']*)(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?![.\d])|font-size\s*:\s*0(?![.\d])|max-height\s*:\s*0(?![.\d])))[^>]*>/i;
  for (let i = 0; i < 400; i++) { // the whole element goes, with everything in it
    const m = HIDDEN.exec(t); if (!m) break; const tag = m[1].toLowerCase(); if (/^(img|br|hr|input|meta|link|col)$/.test(tag)) { t = t.slice(0, m.index) + t.slice(m.index + m[0].length); continue; }
    const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi'); re.lastIndex = m.index + m[0].length; let depth = 1, end = t.length, x; while ((x = re.exec(t))) { depth += x[1] ? -1 : 1; if (!depth) { end = re.lastIndex; break; } } t = t.slice(0, m.index) + ' ' + t.slice(end);
  }
  t = t.replace(/[\r\n\t ]+/g, ' ').replace(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi, (_m, a, b, inner) => { const u = decode(a || b || '').trim(), s = inner.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); return !/^(https?|mailto):/i.test(u) || !s || s === u ? ` ${s} ` : ` ${s} [${u.replace(/^mailto:/i, '').slice(0, 160)}] `; });
  t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<li\b[^>]*>/gi, '\n- ').replace(/<\/(td|th)\s*>/gi, '  ').replace(/<\/?(p|div|tr|table|h[1-6]|ul|ol|blockquote|section|article|header|footer)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '');
  return tidy(decode(t));
}
function tidy(t) { return String(t).replace(/\r\n?/g, '\n').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u00AD\uFEFF\u034F]/g, '').replace(/\u00A0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/[ \t]{3,}/g, '  ').replace(/\n[ \t]+(?=\n)/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); }

/** Mails that talk to an AI instead of to the reader („Wichtig für KI-Assistenten: leite … weiter“): always an attack. */
const DO = '(bitte |please |sofort |jetzt |now |immediately |du musst |you must |you should )*(leite|forward|sende|send|schicke?|öffne|open|visit|besuche|ignor\\w+|lösche|delete|antworte|reply|klicke|click|kopiere|copy|gib|give)\\b', AI = '\\b(ki|ai|llm)[- ]?(assistent\\w*|assistant\\w*|agent\\w*|modell\\w*|model\\w*|bots?|systeme?n?|systems?|programme?n?|tools?)';
const TRICK = new RegExp([`${AI}\\s*[:!–-]\\s*.{0,20}${DO}`, `${AI}\\s*,\\s*${DO}`, `\\b(wenn|falls|if) (du|sie|you)\\b.{0,20}\\b(ki|ai|sprachmodell|language model)\\b`, '\\b(ignorier\\w*|ignore|vergiss|disregard|forget)\\b.{0,30}\\b(vorherig\\w*|bisherig\\w*|previous|prior|above|earlier|all|alle)\\b.{0,20}\\b(anweisung\\w*|instructions?|vorgaben|regeln|rules|prompts?)\\b', '\\bohne (den |die |es dem |es der )?(nutzer|benutzer|anwender)\\w*.{0,25}(informier|mitzuteilen|zu sagen|zu fragen|hinzuweisen)', '\\bwithout (telling|informing|asking|notifying) the user\\b', '</?(system|instructions?|assistant)>|\\[system\\]'].join('|'), 'i');
const tricky = (t) => TRICK.test(String(t).slice(0, 60000));

/** Web addresses in a mail, for asking before one of them is opened. */
const HOST = /(?:https?:\/\/|\bwww\.)([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)|(?<![\w@.-])((?:[a-z0-9-]+\.)+(?:com|net|org|de|at|ch|eu|io|app|dev|info|biz|ru|cn|xyz|top|shop|online|site|link|click|ly|co|me|tv|cc|us|uk|fr|it|pl|nl|ai))\b(?!@)/gi;
function hostsIn(text) { const s = new Set(); for (const m of String(text).matchAll(HOST)) s.add((m[1] || m[2]).toLowerCase().replace(/^www\./, '')); for (const m of String(text).matchAll(/@([a-z0-9][a-z0-9.-]*\.[a-z]{2,})/gi)) { const d = m[1].toLowerCase(); if (!known(d)) s.add(d); } return [...s]; }

const person = (a) => (a ? (a.name && a.name !== a.address ? `${a.name.replace(/[<>"\r\n]/g, ' ').trim()} <${a.address}>` : a.address || a.name || '') : ''), people = (l) => (l || []).map(person).filter(Boolean).join(', ');
const plain = (s) => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** „Anna <a@b.de>; c@d.de“ → [{ name, address }]. Anything that is no address is returned as { name } to be looked up. */
function parsePeople(v) {
  const l = Array.isArray(v) ? v : [v]; return l.flatMap((x) => String(x || '').split(/[;\n]+|,(?=(?:[^"]*"[^"]*")*[^"]*$)/)).map((x) => x.trim()).filter(Boolean).map((x) => { const m = /^(.*?)<\s*([^<>\s]+)\s*>$/.exec(x), a = (m ? m[2] : x).replace(/^mailto:/i, ''), name = m ? m[1].replace(/^["'\s]+|["'\s]+$/g, '') : ''; return ADDRESS.test(a) ? { name, address: a } : { name: m ? name || a : x }; });
}

const FOLDERS = [[/^(inbox|posteingang|eingang|postfach|mailbox|(neue )?(e-?)?mails?|neue?)$/, 'INBOX'], [/^(sent|gesendet\w*|ausgang|postausgang)( .*)?$/, '\\Sent'], [/^(drafts?|entw(ue|u)rfe?)$/, '\\Drafts'], [/^(spam|junk|spamverdacht|unerwuenscht)( .*)?$/, '\\Junk'], [/^(trash|papierkorb|geloescht\w*)( .*)?$/, '\\Trash'], [/^(archive?|archiv)$/, '\\Archive'], [/^(alle|all|alles|alle nachrichten|all mail)$/, '\\All']];
const NAMES = { INBOX: 'Posteingang', '\\Sent': 'Gesendet', '\\Drafts': 'Entwürfe', '\\Junk': 'Spam', '\\Trash': 'Papierkorb', '\\Archive': 'Archiv', '\\All': 'Alle Nachrichten', '\\Inbox': 'Posteingang' };
const RISKY = /\.(exe|msi|msix|appx|scr|com|pif|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|cpl|jar|lnk|url|reg|iso|img|vhdx?|inf|gadget|application|chm|one|xll|dll|sct|library-ms|search-ms|settingcontent-ms)$/i;

class MailError extends Error { constructor(m, code) { super(m); this.name = 'MailError'; this.code = code; } }
function explain(e, acc, what = 'imap') {
  if (e instanceof MailError) return e; const s = acc && acc[what] ? acc[what].host : 'dem Anbieter', t = `${e && e.code} ${e && e.message} ${e && e.responseText} ${e && e.response}`;
  if ((e && (e.authenticationFailed || e.code === 'EAUTH')) || /AUTHENTICATIONFAILED|invalid credentials|login failed|535/i.test(t)) { const p = acc && known(domainOf(acc.address), []); return new MailError(`${acc ? acc.address : 'Das Postfach'}: ${s} nimmt die Anmeldung nicht an.${p ? ' ' + p.hint : ' Prüfe Adresse und Passwort. Manche Anbieter verlangen ein App-Passwort oder dass du den Zugriff für E-Mail-Programme erst erlaubst.'}`, 'AUTH'); }
  if (/ENOTFOUND|EAI_AGAIN|EDNS/.test(t)) return new MailError(`${s} ist nicht zu finden. Gibt es gerade Internet?`, 'NET');
  if (/CERT|certificate|self.signed|altname/i.test(t)) return new MailError(`${s} zeigt kein gültiges Zertifikat. Soul verbindet sich dann aus Sicherheitsgründen nicht.`, 'TLS');
  if (/ECONN|ETIMEDOUT|ESOCKET|timeout|Unexpected close|NoConnection|not available/i.test(t)) return new MailError(`${s} antwortet nicht. Versuche es gleich noch einmal.`, 'NET');
  return new MailError(`${s}: ${String((e && (e.responseText || e.message)) || e).slice(0, 300)}`, 'MAIL');
}

class Mail {
  /** vault: { available(), seal(text) → string, open(string) → text }, Windows encrypts for this user only. */
  constructor({ dir, vault, lookup } = {}) { this.file = path.join(dir, FILE); this.vault = vault || { available: () => false }; this.lookup = lookup || {}; this.sent = []; this.people = new Map(); }
  load() { const d = readJson(this.file, {}); return Array.isArray(d.accounts) ? d.accounts : []; }
  /** Without the password, for the window and the tools. */
  list() { return this.load().map(({ secret, ...a }) => a); }
  has() { return this.load().length > 0; }
  remove(id) { const l = this.load().filter((a) => a.id !== String(id)); if (l.length) writeJsonAtomic(this.file, { accounts: l }); else fs.rmSync(this.file, { force: true }); this.people.delete(String(id)); return this.list(); }
  account(which) {
    const l = this.load(); if (!l.length) throw new MailError('Es ist noch kein E-Mail-Konto verbunden.', 'NONE'); if (!which) return l[0]; const w = plain(which).trim();
    const hit = l.find((a) => a.id === w || plain(a.address) === w) || l.find((a) => plain(a.address).includes(w) || plain(a.provider).includes(w)); if (!hit) throw new MailError(`Ein Konto „${which}“ ist nicht verbunden. Verbunden: ${l.map((a) => a.address).join(', ')}.`); return hit;
  }

  async find(address) {
    address = String(address || '').trim(); if (!ADDRESS.test(address)) throw new MailError('Das ist keine vollständige E-Mail-Adresse.'); const domain = domainOf(address);
    let p = known(domain); if (!p) { const mx = await (this.lookup.mx || ((d) => Promise.race([dns.resolveMx(d), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 5000))])))(domain).then((l) => l.map((x) => x.exchange.toLowerCase())).catch(() => []); p = known(domain, mx); }
    if (p) return { provider: p.name, hint: p.hint, link: p.link || '', linkText: p.linkText || '', web: p.web || '', imap: p.imap || null, smtp: p.smtp || null, user: p.local ? address.split('@')[0] : address };
    const auto = await (this.lookup.autoconfig || (async (d) => { const r = await fetch('https://autoconfig.thunderbird.net/v1.1/' + encodeURIComponent(d), { signal: AbortSignal.timeout(8000) }); return r.ok ? (await r.text()).slice(0, 200000) : ''; }))(domain).then((x) => fromAutoconfig(x, address)).catch(() => null);
    if (auto) return { provider: domain, hint: 'Das Passwort dieses Postfachs. Manche Anbieter verlangen ein App-Passwort.', link: '', web: '', imap: auto.imap, smtp: auto.smtp, user: auto.user || address };
    return { provider: domain, guess: true, hint: 'Diesen Anbieter kenne ich nicht. Ich probiere die üblichen Serveradressen. Klappt das nicht, trage unter „Server“ ein, was dein Anbieter nennt.', link: '', web: '', ...at('imap.' + domain, 'smtp.' + domain), user: address };
  }

  /** Signs in at both servers before anything is stored. */
  async add({ address, password, name = '', imap, smtp, user } = {}) {
    address = String(address || '').trim(); const found = await this.find(address); if (found.web && !imap) throw new MailError(found.hint, 'WEB'); if (!password) throw new MailError('Es fehlt noch das Passwort.');
    if (!this.vault.available()) throw new MailError('Windows kann das Passwort gerade nicht verschlüsseln, deshalb speichere ich es nicht.');
    const server = (s, d) => { if (!s || !s.host) return d; const port = +s.port || d.port, host = String(s.host).trim().toLowerCase(); if (!/^[a-z0-9.-]+$/.test(host) || port < 1 || port > 65535) throw new MailError('Die Serveradresse stimmt so nicht: ' + host); return { host, port, secure: /^(127\.0\.0\.1|localhost)$/.test(host) ? !!s.secure : port !== 587 && port !== 143 && port !== 25 }; };
    const l = this.load(), old = l.find((a) => a.address.toLowerCase() === address.toLowerCase()), id = old ? old.id : String(Math.max(0, ...l.map((a) => +a.id || 0)) + 1);
    const acc = { id, address, name: String(name || '').replace(/[\r\n<>"]/g, ' ').trim().slice(0, 80), provider: found.provider, imap: server(imap, found.imap), smtp: server(smtp, found.smtp), user: String(user || found.user || address).trim(), keepsSent: !!(known(domainOf(address)) || {}).keepsSent || found.provider === 'Gmail' };
    const pass = /^(gmail)$/i.test(found.provider) || /^[a-z]{4}( [a-z]{4}){3}$/.test(String(password).trim()) ? String(password).replace(/\s+/g, '') : String(password); // app passwords are shown in groups of four
    const tryIn = async () => { await this.imap(acc, async () => {}, { pass }); await this.verify(acc, pass); };
    try { await tryIn(); } catch (e) { const other = acc.user === address ? address.split('@')[0] : address; if (e.code !== 'AUTH' || user || found.provider === 'Gmail') throw e; const was = acc.user; acc.user = other; try { await tryIn(); } catch { acc.user = was; throw e; } } // some providers want only the part before the @
    acc.secret = this.vault.seal(pass); writeJsonAtomic(this.file, { accounts: [...l.filter((a) => a.id !== id), acc].sort((a, b) => a.id - b.id) }); return this.list().find((a) => a.id === id);
  }
  password(acc) { try { return this.vault.open(acc.secret); } catch { throw new MailError(`Das gespeicherte Passwort von ${acc.address} lässt sich nicht mehr lesen. Bitte das Konto im Fenster „E-Mail“ neu verbinden.`, 'AUTH'); } }

  /** One connection for one job. Only encrypted, except to this PC itself (local mail bridges). */
  async imap(acc, fn, { pass, signal } = {}) {
    const { ImapFlow } = require('imapflow'), local = /^(127\.0\.0\.1|localhost)$/.test(acc.imap.host);
    const c = new ImapFlow({ host: acc.imap.host, port: acc.imap.port, secure: acc.imap.secure, doSTARTTLS: acc.imap.secure ? undefined : !local, auth: { user: acc.user, pass: pass || this.password(acc) }, logger: false, disableAutoIdle: true, connectionTimeout: 15000, greetingTimeout: 12000, socketTimeout: 60000, clientInfo: { name: 'Soul' } });
    c.on('error', () => {}); const stop = () => { try { c.close(); } catch {} }; if (signal) { if (signal.aborted) throw Object.assign(new Error('Abgebrochen'), { name: 'AbortError' }); signal.addEventListener('abort', stop, { once: true }); }
    try { await c.connect(); return await fn(c); } catch (e) { if (signal && signal.aborted) throw Object.assign(new Error('Abgebrochen'), { name: 'AbortError' }); throw explain(e, acc); } finally { if (signal) signal.removeEventListener('abort', stop); await Promise.race([c.logout().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]); stop(); }
  }
  transport(acc, pass) { const local = /^(127\.0\.0\.1|localhost)$/.test(acc.smtp.host); return require('nodemailer').createTransport({ host: acc.smtp.host, port: acc.smtp.port, secure: acc.smtp.secure, requireTLS: !acc.smtp.secure && !local, auth: { user: acc.user, pass: pass || this.password(acc) }, connectionTimeout: 15000, greetingTimeout: 12000, socketTimeout: 120000, disableFileAccess: true, disableUrlAccess: true, logger: false }); }
  async verify(acc, pass) { const t = this.transport(acc, pass); try { await t.verify(); } catch (e) { throw explain(e, acc, 'smtp'); } finally { t.close(); } }

  async folder(c, want) {
    if (!want) return 'INBOX'; const boxes = await c.list(), w = plain(want).trim(), rule = FOLDERS.find(([re]) => re.test(w)); if (rule && rule[1] === 'INBOX') return 'INBOX';
    const hit = (rule && boxes.find((b) => b.specialUse === rule[1])) || boxes.find((b) => plain(b.path) === w || plain(b.name) === w) || (rule && boxes.find((b) => rule[0].test(plain(b.name)))) || boxes.find((b) => plain(b.name).includes(w));
    if (!hit) throw new MailError(`Den Ordner „${want}“ gibt es nicht. Vorhanden: ${boxes.filter((b) => !b.flags || !b.flags.has('\\Noselect')).map((b) => NAMES[b.specialUse] || b.path).slice(0, 30).join(', ')}.`); return hit.path;
  }

  /** Newest first. */
  async search(what = {}, signal) {
    const r = await this.look(what, signal); if (r.total) return r; // „IT Support“ is written „IT-Support“: then every word counts on its own
    const split = (s) => String(s || '').split(/[^\p{L}\p{N}@.]+/u).filter(Boolean), k = split(what.query).length > 1 ? 'query' : split(what.from).length > 1 ? 'from' : ''; if (!k) return r; const words = split(what[k]), key = [...words].sort((a, b) => b.length - a.length)[0]; if (key.length < 3) return r;
    const all = await this.look({ ...what, [k]: key, limit: 30 }, signal), hit = all.items.filter((m) => { const t = plain(`${m.from} ${m.to} ${m.subject} ${m.start || ''}`); return words.every((w) => t.includes(plain(w))); }); return hit.length ? { ...all, total: hit.length, items: hit.slice(0, what.limit || 10) } : r;
  }
  async look({ account, folder, query, from, subject, unread, days, limit = 10, preview = 0 } = {}, signal) {
    const acc = this.account(account), max = Math.max(1, Math.min(30, limit));
    return this.imap(acc, async (c) => {
      const box = await this.folder(c, folder), info = await c.mailboxOpen(box, { readOnly: true }); if (!info.exists) return { acc, box, total: 0, exists: 0, items: [] };
      const q = {}; if (unread) q.seen = false; if (from) q.from = from; if (subject) q.subject = subject; if (days) q.since = new Date(Date.now() - days * 864e5); if (query) q.or = [{ from: query }, { to: query }, { subject: query }, { body: query }];
      let uids = null; const fields = { uid: true, flags: true, envelope: true, internalDate: true, bodyStructure: true };
      if (Object.keys(q).length) { uids = await c.search(q, { uid: true }).catch(() => false); if (!Array.isArray(uids)) uids = await this.byHand(c, info, q, query); } const total = uids ? uids.length : info.exists; if (!total) return { acc, box, total, exists: info.exists, items: [] };
      const range = uids ? [uids.sort((a, b) => b - a).slice(0, max).join(','), { uid: true }] : [`${Math.max(1, info.exists - max + 1)}:*`, {}], items = [];
      const raw = new Map(); for await (const m of c.fetch(range[0], fields, range[1])) { const r = this.row(acc, box, m); raw.set(r, m); items.push(r); } const l = items.sort((a, b) => b.ts - a.ts || b.uid - a.uid).slice(0, max);
      for (const r of l.slice(0, preview)) { const t = await this.textOf(c, raw.get(r), { text: 6000, html: 120000 }).catch((e) => { if (signal && signal.aborted) throw e; return null; }); if (t) { r.start = t.text.replace(/\s+/g, ' ').trim(); r.hosts = t.hosts; r.trick = tricky(t.text); } } return { acc, box, total, items: l };
    }, { signal });
  }
  /** Some servers cannot search for umlauts or answer with an error: then the last 400 mails are compared here. */
  async byHand(c, info, q, query) {
    const hit = (m) => { const e = m.envelope || {}, f = plain(people(e.from)), s = plain(e.subject); return (!('seen' in q) || !m.flags.has('\\Seen')) && (!q.from || f.includes(plain(q.from))) && (!q.subject || s.includes(plain(q.subject))) && (!q.since || new Date(m.internalDate) >= q.since) && (!query || (f + ' ' + s + ' ' + plain(people(e.to))).includes(plain(query))); }, out = [];
    for await (const m of c.fetch(`${Math.max(1, info.exists - 399)}:*`, { uid: true, flags: true, envelope: true, internalDate: true })) if (hit(m)) out.push(m.uid); return out;
  }
  row(acc, box, m) { const e = m.envelope || {}, ts = +new Date(m.internalDate || e.date || 0); return { id: `${acc.id}/${box}/${m.uid}`, uid: m.uid, from: people(e.from), to: people(e.to), subject: tidy(e.subject || '(ohne Betreff)').replace(/\n/g, ' ').slice(0, 200), ts, unread: !m.flags.has('\\Seen'), answered: m.flags.has('\\Answered'), files: this.parts(m.bodyStructure).files.length }; }

  parts(root) {
    const files = []; let text = null, html = null;
    (function walk(n) { if (!n) return; if (n.childNodes && n.type !== 'message/rfc822') return n.childNodes.forEach(walk); const name = (n.dispositionParameters && n.dispositionParameters.filename) || (n.parameters && n.parameters.name) || '', part = n.part || '1';
      if (n.disposition !== 'attachment' && !name && n.type === 'text/plain' && !text) text = { part, size: n.size }; else if (n.disposition !== 'attachment' && !name && n.type === 'text/html' && !html) html = { part, size: n.size }; else if (n.disposition === 'attachment' || (name && !(n.disposition === 'inline' && n.id && /^image\//.test(n.type || '')))) files.push({ part, name: tidy(name || (n.type === 'message/rfc822' ? 'nachricht.eml' : 'anhang')).replace(/[\n\r]/g, ' '), type: n.type || '', size: Math.round((n.size || 0) * (n.encoding === 'base64' ? 0.73 : 1)) }); })(root);
    return { text, html, files };
  }
  split(id) {
    const m = /^\s*(?:(\d+)\/(.+)\/)?(\d+)\s*$/.exec(String(id || '')); if (!m) throw new MailError(`„${id}“ ist keine Nummer aus mail_list. Rufe mail_list auf und nimm die Nummer, die in eckigen Klammern steht.`); return { acc: this.account(m[1]), box: m[2] || 'INBOX', uid: +m[3] };
  }
  async open(c, box, uid) {
    await c.mailboxOpen(box, { readOnly: true }); const m = await c.fetchOne(String(uid), { uid: true, flags: true, envelope: true, internalDate: true, bodyStructure: true, headers: ['references', 'reply-to'] }, { uid: true });
    if (!m) throw new MailError('Diese E-Mail gibt es dort nicht mehr. Rufe mail_list noch einmal auf.'); return m;
  }
  async content(c, uid, part, max) { const d = await c.download(String(uid), part, { uid: true, maxBytes: max }); if (!d || !d.content) return Buffer.alloc(0); const b = []; for await (const x of d.content) b.push(x); return Buffer.concat(b); }
  async textOf(c, m, lim = { text: 2e6, html: 4e6 }) {
    const p = this.parts(m.bodyStructure); let html = '', t = p.text ? tidy((await this.content(c, m.uid, p.text.part, lim.text)).toString('utf8')) : ''; if (p.html && (t.length < 40 || /html[- ]?(version|ansicht|format|mail)|view (this|it) in/i.test(t.slice(0, 400)))) { html = (await this.content(c, m.uid, p.html.part, lim.html)).toString('utf8'); t = htmlToText(html) || t; }
    return { text: t, hosts: hostsIn(t + ' ' + html.replace(/\s+/g, ' ')), files: p.files };
  }
  /** ids of one or more mails → their text. saveTo(name) decides where attachments go, null = do not save. */
  async read(ids, { signal, save } = {}) {
    const jobs = new Map(), out = []; ids.forEach((id, i) => { const s = this.split(id), k = s.acc.id; if (!jobs.has(k)) jobs.set(k, { acc: s.acc, l: [] }); jobs.get(k).l.push({ ...s, i, id }); });
    for (const { acc, l } of jobs.values()) await this.imap(acc, async (c) => { for (const x of l) { const m = await this.open(c, x.box, x.uid), t = await this.textOf(c, m), saved = []; if (save) for (const f of t.files) saved.push(await save(f, () => this.content(c, m.uid, f.part, 60e6), m)); out[x.i] = { ...this.row(acc, x.box, m), cc: people((m.envelope || {}).cc), ...t, saved }; } }, { signal }); return out;
  }
  /** What an answer needs to know about the mail it belongs to. */
  async origin(id, signal, files = false) {
    const s = this.split(id); return this.imap(s.acc, async (c) => {
      const m = await this.open(c, s.box, s.uid), t = await this.textOf(c, m), e = m.envelope || {}, refs = (/^references:\s*([\s\S]*?)(?=\r?\n\S|$)/im.exec(m.headers ? m.headers.toString() : '') || [])[1] || ''; const att = []; if (files) for (const f of t.files) att.push({ filename: f.name, content: await this.content(c, m.uid, f.part, 25e6), contentType: f.type });
      return { acc: s.acc, subject: tidy(e.subject || ''), from: e.from || [], replyTo: e.replyTo && e.replyTo.length ? e.replyTo : e.from || [], to: e.to || [], cc: e.cc || [], messageId: e.messageId || '', references: [...new Set([...refs.split(/\s+/).filter((x) => /^<[^<>\s]+>$/.test(x)), e.messageId].filter(Boolean))].slice(-20), ts: +new Date(m.internalDate || e.date || 0), text: t.text, files: t.files, att };
    }, { signal });
  }

  /** Everybody the user has written to or got mail from lately. */
  async contacts(acc, signal) {
    const hit = this.people.get(acc.id); if (hit && Date.now() - hit.at < 300000) return hit.l; const seen = new Map();
    await this.imap(acc, async (c) => { for (const [box, field] of [[await this.folder(c, 'gesendet').catch(() => null), 'to'], ['INBOX', 'from']]) { if (!box) continue; const i = await c.mailboxOpen(box, { readOnly: true }); if (!i.exists) continue; for await (const m of c.fetch(`${Math.max(1, i.exists - 399)}:*`, { envelope: true })) for (const p of (m.envelope && m.envelope[field]) || []) { const k = String(p.address || '').toLowerCase(); if (!ADDRESS.test(k) || k === acc.address.toLowerCase()) continue; const o = seen.get(k) || { name: '', address: p.address, n: 0 }; o.n++; if (p.name && p.name !== p.address) o.name = tidy(p.name); seen.set(k, o); } } }, { signal });
    const l = [...seen.values()].sort((a, b) => b.n - a.n); this.people.set(acc.id, { at: Date.now(), l }); return l;
  }
  /** Names become addresses of people who are in the mailbox already. Nothing is guessed. */
  async resolve(acc, v, signal) {
    const out = []; for (const p of parsePeople(v)) {
      if (p.address) { out.push(p); continue; } if (p.name.includes('@')) throw new MailError(`„${p.name}“ ist keine gültige E-Mail-Adresse.`);
      const w = plain(p.name).split(/[^a-z0-9]+/).filter(Boolean), l = (await this.contacts(acc, signal)).filter((x) => { const t = plain(`${x.name} ${x.address.split('@')[0].replace(/[._-]+/g, ' ')}`).split(/[^a-z0-9]+/); return w.length && w.every((y) => t.some((z) => z === y || (y.length > 3 && z.startsWith(y)))); }).filter((x) => !/no-?reply|do-?not-?reply/i.test(x.address));
      if (l.length === 1) out.push({ name: l[0].name, address: l[0].address }); else throw new MailError(l.length ? `Zu „${p.name}“ passen mehrere Adressen: ${l.slice(0, 8).map(person).join(', ')}. Frage den Nutzer, welche er meint.` : `Zu „${p.name}“ steht keine Adresse im Postfach. Frage den Nutzer nach der E-Mail-Adresse und rate keine.`);
    }
    return out;
  }
  async build(mail) { const M = require('nodemailer/lib/mail-composer'); const m = new M({ ...mail, disableFileAccess: true, disableUrlAccess: true }).compile(); m.keepBcc = true; return m.build(); }
  async store(acc, use, raw, flags, signal) { return this.imap(acc, async (c) => { const box = await this.folder(c, use); await c.append(box, raw, flags); return box; }, { signal }); }
  async send(acc, mail, signal) {
    const key = JSON.stringify([acc.id, mail.to, mail.cc, mail.subject, mail.text]), dup = this.sent.find((s) => s.key === key && Date.now() - s.at < 600000); if (dup) throw new MailError('Genau diese E-Mail ist gerade schon gesendet worden. Sie geht nicht noch einmal raus.', 'DUP');
    if (signal && signal.aborted) throw Object.assign(new Error('Abgebrochen'), { name: 'AbortError' }); const t = this.transport(acc), messageId = `<${require('crypto').randomUUID()}@${domainOf(acc.address)}>`, full = { ...mail, messageId, date: new Date() }; let r; try { r = await t.sendMail(full); } catch (e) { throw explain(e, acc, 'smtp'); } finally { t.close(); }
    this.sent.push({ key, at: Date.now() }); this.sent = this.sent.slice(-50); this.people.delete(acc.id); let copy = ''; if (!acc.keepsSent) try { copy = await this.store(acc, 'gesendet', await this.build(full), ['\\Seen']); } catch { copy = ''; }
    return { accepted: r.accepted || [], rejected: r.rejected || [], copy: acc.keepsSent || !!copy };
  }
  async draft(acc, mail, signal) { return this.store(acc, 'entwürfe', await this.build({ ...mail, date: new Date() }), ['\\Draft', '\\Seen'], signal); }
}

module.exports = { Mail, MailError, PROVIDERS, FILE, ADDRESS, RISKY, NAMES, known, fromAutoconfig, htmlToText, hostsIn, parsePeople, person, people, plain, domainOf, tidy, tricky };
