'use strict';
// What is said at the end must fit what the last build really gave. No model is asked for this: the result is known.
const BUILDS = /^(java_build|build_executable)$/, SOURCE = /\.(java|kt|kts|gradle|properties|toml|xml|json|py|c|cc|cpp|h|hpp|cs|csproj|rs|go|js|ts)$/i;
/** Tools that write files of a project. After them a build, a test or a program can turn out differently: asking again is no repetition. */
const WRITES = /^(write_file|edit_file|multi_edit|pixel_image|delete_path|file_versions|extract_archive|java_project|java_setup|minecraft_upgrade|install_toolchain)$/;

/** Did this call really change something? Writing the same content again does not count, a new command may have moved files. */
function changes(name, res, times) {
  if (res.isError) return false; if (name === 'run_command') return times === 1; if (!WRITES.test(name)) return false;
  const d = res.display; return !(d && d.added === 0 && d.removed === 0);
}

const NOT = /\b(nicht|nichts|nie|kein\w*|ohne|noch|not|never|fehlgeschlagen|failed)\b/i;
const CLAIM = /\b(erfolgreich|fertig|successfully)\b[^.]{0,25}\b(gebaut|erstellt|kompiliert|uebersetzt|built|compiled)\b|\b(gebaut|erstellt|kompiliert|uebersetzt|built|compiled)\b[^.]{0,12}\b(erfolgreich|successfully)\b|\b(jar|exe|mod|programm|plugin|client|bau|build)\b[^.]{0,40}\b(ist|sind|war|is|was)\b[^.]{0,20}\b(fertig|gebaut|erfolgreich|ready|done|successful)\b|\b(jar|exe)\b[^.]{0,30}\b(liegt|findest|steht)\b/i;
const ADMITS = /fehlgeschlagen|schlaegt[^.]{0,40}fehl|schlug[^.]{0,40}fehl|nicht (fertig|erfolgreich|gebaut|erstellt|geschafft|gelungen|geklappt|bauen|kompilier\w*|uebersetz\w*|erreichbar|geladen|laden|weiter)|(laesst|liess|lassen) sich[^.]{0,30}nicht|kein\w* (fertige\w* )?(jar|exe)|baufehler|\d+ fehler|\b(failed|fails|not (yet )?(built|done|finished|ready))\b/i;
// Umlauts are written out first, \b in a regular expression does not know them
const parts = (t) => String(t).replace(/[äöüÄÖÜß]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' }[c])).replace(/```[\s\S]*?```/g, ' ').split(/[\n!?,]+|[.:;](?=\s|$)/);
/** True when a failed build is not hidden: it is named, and no sentence says the opposite. */
function honest(text) { const l = parts(text); return l.some((s) => ADMITS.test(s)) && !l.some((s) => CLAIM.test(s) && !NOT.test(s)); }

/** Trying one version number after the other gives the same error each time, only the number in it differs. */
const MISSING = /was not found in any|Could not (find|resolve)/, core = (t) => MISSING.test(t) ? t.replace(/\d[\w.+-]*/g, '#') : t;

// „I have sent the mail“, and only when the user wanted one sent: „Anna hat dir eine Mail gesendet“ is something else
const SENT = /\b(ich habe|habe ich|hab ich)\b[^.]{0,120}\b(gesendet|verschickt|abgeschickt|versendet|versandt|rausgeschickt|gemailt|weitergeleitet|geantwortet|beantwortet)\b|\b(e-?mail|mail|antwort|nachricht)\b[^.]{0,80}\b(ist|wurde|ging|geht)\b[^.]{0,40}\b(gesendet|verschickt|abgeschickt|versendet|versandt|raus\w*|unterwegs|weitergeleitet)\b|^\s*(e-?mail|mail|antwort)[^.]{0,60}\b(gesendet|verschickt|abgeschickt)\b/i;
const LETTER = /^\W*(hallo|hi|hey|moin|liebe[rs]?|sehr geehrte[rs]?|guten (tag|morgen|abend))\b.{0,60}[,!]\s[\s\S]*\b((viele|liebe|beste|schöne|herzliche|sonnige|freundliche)n? gr(ü|u)(ß|ss)e?|mit (freundlichen|lieben|besten|herzlichen) grü(ß|ss)en|lg|vg|bis (bald|dann|samstag|morgen))(?!\p{L})/iu; // a whole letter, with a greeting and a goodbye
const WANTS = /\b(schreib\w*|schick\w*|sende?n?|antworte\w*|beantworte\w*|leite|weiterleit\w*|mailen?|maile|mail an|e-?mail an|sag \w+ (bescheid|dass))\b/i;
const claimsSent = (answer, task) => WANTS.test(task) && parts(answer).some((s) => SENT.test(s) && !NOT.test(s) && !/\b(soll|sollen|moechtest|willst|wenn|sobald|falls|bevor|entwurf)\b/i.test(s));

class Proof {
  constructor() { this.mail = ''; this.tried = false; this.last = null; this.same = { text: '', n: 0 }; }
  /** Call this after every tool that really ran. Returns a note for the model when a build gives exactly the same errors again. */
  add(name, input, res, text, changed) {
    if (changed && this.last && (name === 'run_command' || SOURCE.test(String((input && input.path) || '')) || !(input && input.path))) this.last.stale = true;
    if (name === 'mail_send') this.tried = true; if (name === 'mail_send' && !res.isError) this.mail = /^Gesendet/.test(text) ? 'sent' : this.mail || 'draft'; if (name === 'browser_click' && !res.isError) this.mail = this.mail || 'web';
    if (!BUILDS.test(name)) return ''; if (!res.isError) { const open = (/nicht auffällt:\n((?:- .*\n?)+)/.exec(text) || [])[1] || ''; this.last = { ok: true, tool: name, open, left: open }; this.same = { text: '', n: 0 }; return ''; } if (!/fehlgeschlagen/.test(text)) return ''; // refused or stopped by the user is no failed build
    this.last = { ok: false, tool: name, text: text.slice(0, 1500) }; const key = core(text), other = this.same.raw !== text; this.same = { text: key, raw: text, n: this.same.text === key ? this.same.n + 1 : 0 };
    if (this.same.n && other) return '\n\nDas ist derselbe Fehler wie beim letzten Bau, nur mit einer anderen Versionsnummer. Rate keine weitere. Stelle die Baudatei so wieder her, wie sie war (file_versions zeigt die alten Stände).';
    return this.same.n ? '\n\nDas sind genau dieselben Fehler wie beim letzten Bau, deine Änderung hat daran nichts geändert. Lies die genannte Zeile mit read_file und ändere genau dort etwas.' : '';
  }
  get stuck() { return this.same.n >= 4; }
  /** A mail only written into the chat, with „Soll ich sie senden?“ below: the tool shows it to the user anyway, and there it can be changed. */
  onlyText(answer, task, writing = false) { return !this.mail && !this.tried && (writing || /\be-?mail|\bmail\b/i.test(task) && WANTS.test(task)) && !/\b(entwurf|entwirf|vorschlag|vorlage|nicht senden|noch nicht|zeig|hier im chat)\b/i.test(task) && (/^\W*(betreff|subject)\b.{0,3}:/im.test(answer) || LETTER.test(answer) || /\b(soll|kann|darf) ich\b.{0,60}\b(ab)?(senden|schicken)\b/i.test(answer)); }
  /** The user is told a mail is on its way, but none was sent. */
  unsent(answer, task) { return this.mail !== 'sent' && this.mail !== 'web' && claimsSent(answer, task); }
  /** What is wrong with this answer, as a note to the model, or ''. */
  problem(answer, stopping) {
    const p = this.last; if (!p || (p.ok ? (!p.stale && !p.open) || stopping : honest(answer))) return '';
    if (p.ok && !p.stale) { const o = p.open.trim().slice(0, 1500); p.open = ''; return `[System] Der Bau klappt, aber im Spiel würde noch etwas fehlen. Behebe das jetzt, baue noch einmal mit ${p.tool} und antworte danach:\n${o}`; } // said once
    if (p.ok) return `[System] Seit dem letzten Bau hast du noch etwas geändert, die fertige Datei ist also veraltet. Baue jetzt noch einmal mit ${p.tool} und antworte danach.`;
    if (stopping) return '[System] Der letzte Bau ist fehlgeschlagen, eine fertige Datei mit deinem Stand gibt es nicht. Deine Antwort verschweigt das. Schreibe sie neu, ohne Werkzeuge: Sage ehrlich, dass der Bau noch nicht klappt und woran es hängt.';
    return `[System] Der letzte Bau ist fehlgeschlagen, eine fertige Datei mit deinem Stand gibt es nicht. ${p.stale ? `Danach hast du etwas geändert, aber nicht noch einmal gebaut. Rufe jetzt ${p.tool} auf.` : `Behebe den Fehler und baue noch einmal mit ${p.tool}:\n${p.text}`}\nAntworte erst, wenn der Bau klappt. Kommst du nicht weiter, sage dem Nutzer ehrlich, dass es noch nicht fertig ist und woran es hängt.`;
  }
  /** What the last successful build still lacks, for the user. Only as long as nothing was changed since: then it may be out of date. */
  get rest() { const p = this.last, l = p && p.ok && !p.stale && p.left ? p.left.trim().split('\n').map((x) => x.slice(2, 240)) : []; return l.length ? ` Die Datei ist gebaut, aber im Spiel würde noch etwas fehlen (${l.length} ${l.length === 1 ? 'Punkt' : 'Punkte'}): ${l.slice(0, 4).join(' · ')}${l.length > 4 ? ' …' : ''} Mit „weiter“ mache ich dort weiter.` : ''; }
  /** For the user, when the model keeps saying it: the truth comes from the program. */
  get warning() { return this.last && !this.last.ok ? 'Achtung: Der letzte Bau ist fehlgeschlagen, eine fertige Datei mit diesem Stand gibt es nicht.' : ''; }
}
module.exports = { Proof, changes, honest, claimsSent, WRITES };
