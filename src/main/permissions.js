'use strict';
// Central permission manager: per-capability modes (off | ask | auto), always-confirm for critical
// actions, path guards, kill switch and an append-only activity log.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const CATEGORIES = {
  files: 'Dateien im Arbeitsordner lesen/schreiben',
  filesOutside: 'Dateien außerhalb des Arbeitsordners',
  terminal: 'Terminal / PowerShell-Befehle',
  apps: 'Programme, Ordner und URLs öffnen',
  input: 'Maus und Tastatur steuern',
  screen: 'Bildschirm sehen (Screenshots)',
  web: 'Internet und Soul-Browser',
  mail: 'E-Mails lesen (vor dem Senden fragt Soul immer)',
  system: 'Systeminformationen lesen',
  blender: 'Blender-Skripte ausführen',
};

// Access levels the user picks once. "full" is only ever set through an explicit confirmation in the interface.
const ACCESS = {
  careful: { files: 'auto', filesOutside: 'ask', terminal: 'ask', apps: 'ask', input: 'ask', screen: 'ask', web: 'ask', mail: 'ask', system: 'auto', blender: 'ask' },
  standard: { files: 'auto', filesOutside: 'ask', terminal: 'auto', apps: 'auto', input: 'auto', screen: 'auto', web: 'auto', mail: 'auto', system: 'auto', blender: 'auto' },
  full: { files: 'auto', filesOutside: 'auto', terminal: 'auto', apps: 'auto', input: 'auto', screen: 'auto', web: 'auto', mail: 'auto', system: 'auto', blender: 'auto' },
};

// Asked every time, even with full access: cannot be undone or weakens the PC's protection.
const CATASTROPHIC_CMD = [
  /\bformat(\.com)?\s+[a-z]:/i, /\b(format-volume|clear-disk|initialize-disk|remove-partition|diskpart)\b/i, /\bbcdedit\b/i, /\bcipher\s+\/w/i, /\bvssadmin\b.*delete/i, /\bwbadmin\b.*delete/i,
  /\bsystemreset\b/i, /\b(shutdown|restart-computer|stop-computer)\b/i, /\bnet\s+user\b.*\/(add|delete)/i, /(remove|disable|new)-localuser/i, /set-mppreference|add-mppreference/i, /netsh\s+(advfirewall|firewall)/i, /set-netfirewallprofile/i,
  /\b(rm|rmdir|rd|del|erase|remove-item)\b[^|;]*\s["']?([a-z]:[\\/]?|~|\$home|\$env:(userprofile|systemroot|programfiles)|%(userprofile|systemroot|programfiles)%|\/|\/\*|[a-z]:[\\/](windows|users|program files)[^\\/]*[\\/]?(\*)?)["']?(\s|$)/i,
  /reg(\.exe)?\s+delete\s+hk(lm|cr)/i, /\bgit\s+push\b/i, /\bmkfs|\bdd\s+if=/i, /set-executionpolicy/i, /\b(npm|yarn|pnpm)\s+publish\b/i,
  /\b(powershell|pwsh)(\.exe)?\b.*\s[-\/]e(n(c(odedcommand)?)?|c)?\s+[a-z0-9+\/=]{16,}/i, /frombase64string[\s\S]*(\biex\b|invoke-expression)|(\biex\b|invoke-expression)[\s\S]*frombase64string/i, // hides what it does
];
// Reading stored credentials is never allowed, whatever the access level.
const SECRET_CMD = /(mail-accounts\.json|mimikatz|lsass|vaultcmd|cmdkey\s+\/list|get-storedcredential|\\sam\b.*save|reg\s+save\s+hklm\\s(am|ecurity)|login data|\\cookies\b|key4\.db|logins\.json|\.ssh[\\/]id_|\bdpapi\b|unprotectdata|netsh\s+wlan\s+show\s+profile.*key=clear|launcher_(accounts|msa_credentials))/i;

// Commands that change the system, install software or destroy data -> always confirm.
const CRITICAL_CMD = [
  /\b(rm|rmdir|del|erase|rd)\b/i, /remove-item/i, /\bformat(-volume)?\b/i, /\bdiskpart\b/i, /\breg(\.exe)?\s+(add|delete|import)/i,
  /set-itemproperty\s+.*hk(lm|cu)/i, /new-itemproperty/i, /set-executionpolicy/i, /\bshutdown\b/i, /restart-computer/i, /stop-computer/i,
  /\bwinget\b/i, /\bchoco\b/i, /\bscoop\b/i, /install-(module|package)/i, /\bmsiexec\b/i, /\b(npm|pnpm|yarn)\s+(i|install|add)\b.*\s-g\b/i,
  /\bnpm\s+(i|install)\s+(-g|--global)/i, /\bpip3?\s+install\b/i, /\bpy(thon)?\s+-m\s+pip\s+install\b/i, /\bnet\s+(user|localgroup)\b/i,
  /\bsc(\.exe)?\s+(delete|config|create)\b/i, /stop-process|taskkill/i, /\bbcdedit\b/i, /\bcipher\b/i, /\btakeown\b/i, /\bicacls\b/i,
  /set-mppreference/i, /netsh\s+(advfirewall|firewall)/i, /\bschtasks\b/i, /invoke-webrequest.*\|\s*iex/i, /\biex\b|invoke-expression/i,
  /\bgit\s+(push|reset\s+--hard|clean\s+-[a-z]*f)/i, /\bmkfs|\bdd\s+if=/i, /\bsudo\b/i, /start-process.*-verb\s+runas/i,
];

function isCriticalCommand(cmd) { return CRITICAL_CMD.some((re) => re.test(String(cmd))); }
function isCatastrophicCommand(cmd) { return CATASTROPHIC_CMD.some((re) => re.test(String(cmd))); }
function isSecretCommand(cmd) { return SECRET_CMD.test(String(cmd)); }

/** secret: credential stores, never touched. system: Windows and program folders, read freely, write only after confirmation. */
function protectedPaths() {
  const home = os.homedir();
  const secret = [
    path.join(home, '.ssh'), path.join(home, '.aws'), path.join(home, '.gnupg'), path.join(home, '.azure'),
    path.join(home, 'AppData', 'Roaming', 'Microsoft', 'Credentials'), path.join(home, 'AppData', 'Local', 'Microsoft', 'Credentials'),
    path.join(home, 'AppData', 'Roaming', 'Microsoft', 'Protect'), path.join(home, 'AppData', 'Local', 'Google', 'Chrome', 'User Data'),
    path.join(home, 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data'), path.join(home, 'AppData', 'Roaming', 'Mozilla', 'Firefox', 'Profiles'),
  ];
  const system = [];
  if (process.platform === 'win32') {
    const root = process.env.SystemRoot || 'C:\\Windows';
    secret.push(path.join(root, 'System32', 'config'));
    system.push(root, process.env.ProgramFiles || 'C:\\Program Files', process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'C:\\ProgramData\\Microsoft');
  } else {
    secret.push('/etc/shadow', '/etc/gshadow', '/proc');
    system.push('/etc', '/usr', '/bin', '/sbin', '/boot', '/sys');
  }
  const norm = (l) => l.map((p) => path.resolve(p).toLowerCase());
  return { secret: norm(secret), system: norm(system) };
}
const SECRET_FILE = /(^|[\\/])(\.env(\..*)?|id_rsa.*|id_ed25519.*|.*\.pem|.*\.pfx|.*\.p12|.*\.kdbx|credentials(\.json)?|secrets\.json|mail-accounts\.json|login data|cookies|launcher_(accounts|msa_credentials)[^\\/]*|(prismlauncher|multimc|\.lunarclient([\\/][^\\/]+)*)[\\/]accounts\.json)$/i; // also the sign-ins of Minecraft launchers

function isInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Resolves links in the part of the path that exists already. */
function realPath(p) {
  let head = path.resolve(p); const tail = [];
  for (;;) { try { return path.join(fs.realpathSync.native(head), ...tail); } catch { const up = path.dirname(head); if (up === head) return path.resolve(p); tail.unshift(path.basename(head)); head = up; } }
}

/** What the user agrees to before a Minecraft server may run. Nobody agrees for them, not even with full access. */
const EULA = 'Ein Minecraft-Server läuft nur, wenn du der Minecraft-EULA von Mojang zustimmst:\nhttps://aka.ms/MinecraftEULA\n\nMit „Erlauben“ stimmst du ihr zu.';

class Permissions {
  constructor({ store, logDir, confirmFn, emit }) {
    this.store = store;
    this.logFile = path.join(logDir, 'activity.log');
    this.confirmFn = confirmFn; // async (request) => boolean
    this.emit = emit || (() => {});
    this.halted = false;
    this.sessionGrants = new Set();
    this.protected = protectedPaths();
  }
  access() { return this.store.get().access || 'standard'; }
  mode(cat) { return (this.store.get().permissions || {})[cat] || 'ask'; }
  /** Same manager, but confirmations name the background agent that is asking. */
  forActor(name) { const p = Object.create(this); p.actorName = name; return p; }
  workspace() { return path.resolve(this.store.get().workspaceDir); }
  allowedDirs() { return [this.workspace(), ...(this.store.get().allowedDirs || []).map((d) => path.resolve(d))]; }

  log(entry) {
    const line = { ts: new Date().toISOString(), ...entry };
    try { fs.mkdirSync(path.dirname(this.logFile), { recursive: true }); fs.appendFileSync(this.logFile, JSON.stringify(line) + '\n'); } catch {}
    this.emit('activity', line);
    return line;
  }
  readLog(limit = 300) {
    try {
      const lines = fs.readFileSync(this.logFile, 'utf8').trim().split('\n');
      return lines.slice(-limit).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
    } catch { return []; }
  }
  clearLog() { try { fs.writeFileSync(this.logFile, ''); } catch {} }

  assertRunning() { if (this.halted) throw new PermissionError('NOT-AUS aktiv: Alle Aktionen sind gestoppt. Bitte im Interface wieder freigeben.'); }

  async confirm(req) {
    this.assertRunning();
    const sent = { id: crypto.randomUUID(), actor: this.actorName || null, ...req }, ok = await this.confirmFn(sent); if (sent.said) req.said = sent.said; if (sent.edited) req.edited = sent.edited; // what the user wrote next to a no, or changed before the yes
    this.log({ type: 'confirm', title: req.title, detail: String(req.detail || '').slice(0, 400), approved: ok, critical: !!req.critical });
    return ok;
  }

  /** Gate for a capability. Throws PermissionError when denied. catastrophic = asked even with full access. consent = agreeing to a contract: full access is no signature, so this is always asked too. */
  async require(cat, { title, detail, critical = false, catastrophic = false, consent = false, grantKey = null, form = null } = {}) { // form: fields the user may change before saying yes, changed in place
    this.assertRunning();
    const mode = this.mode(cat);
    if (mode === 'off') throw new PermissionError(`Berechtigung „${CATEGORIES[cat] || cat}“ ist deaktiviert. Der Nutzer kann sie unter Einstellungen → Berechtigungen aktivieren.`);
    if (this.access() === 'full' && !catastrophic && !consent) return true;
    critical = critical || catastrophic || consent;
    if (!critical && mode === 'auto') return true;
    if (!critical && grantKey && this.sessionGrants.has(grantKey)) return true;
    const req = { category: cat, categoryLabel: CATEGORIES[cat] || cat, title, detail, critical, allowRemember: !critical && !!grantKey, ...(form ? { form: { ...form } } : {}) }, ok = await this.confirm(req);
    if (!ok) throw new PermissionError(`Vom Nutzer abgelehnt: ${title || cat}${req.said ? `. Er sagt dazu: „${req.said}“` : ''}`);
    if (form && req.edited) for (const k of Object.keys(form)) if (typeof req.edited[k] === 'string') form[k] = req.edited[k].slice(0, 200000);
    if (ok === 'remember' && grantKey) this.sessionGrants.add(grantKey);
    return true;
  }

  /** Terminal commands: credential access is refused, destructive ones are confirmed. */
  async requireCommand(command, { title = 'Befehl ausführen', detail, grantKey } = {}) {
    this.assertRunning();
    if (isSecretCommand(command)) throw new PermissionError('Dieser Befehl liest gespeicherte Zugangsdaten. Das macht Soul grundsätzlich nicht.');
    if (/eula/i.test(command) && /true/i.test(command)) await this.require('terminal', { title: 'Minecraft-EULA zustimmen', detail: EULA + '\n\n' + command, consent: true });
    const catastrophic = isCatastrophicCommand(command), critical = catastrophic || isCriticalCommand(command);
    await this.require('terminal', { title: catastrophic ? 'Nicht umkehrbarer Befehl' : critical ? 'Kritischer Befehl' : title, detail: detail || command, critical, catastrophic, grantKey });
    return critical;
  }

  /** Resolve and check a file path. kind: 'read' | 'write' | 'delete' */
  async checkPath(p, kind, baseDir) {
    this.assertRunning();
    const abs = inBase(p, baseDir || this.workspace(), kind);
    const low = abs.toLowerCase(), real = realPath(abs).toLowerCase(), hit = (q, list) => list.some((pp) => q === pp || q.startsWith(pp + path.sep)), under = (list) => hit(low, list) || hit(real, list); // links and short names count as their target
    if (under(this.protected.secret) || SECRET_FILE.test(abs) || SECRET_FILE.test(real)) throw new PermissionError('Geschützt: Hier liegen Zugangsdaten, darauf greift Soul nicht zu: ' + path.basename(abs));
    const inside = this.allowedDirs().some((d) => isInside(abs, d) && isInside(realPath(abs), realPath(d)));
    if (!inside && under(this.protected.system) && kind !== 'read') {
      await this.require('filesOutside', { title: `Systemordner ${kind === 'write' ? 'verändern' : 'löschen'}`, detail: abs, critical: true, catastrophic: true });
    } else if (inside) {
      await this.require('files', { title: `Datei ${kind === 'read' ? 'lesen' : kind === 'write' ? 'schreiben' : 'löschen'}`, detail: abs, critical: kind === 'delete' });
    } else {
      const root = path.parse(abs).root.toLowerCase(), home = os.homedir().toLowerCase();
      await this.require('filesOutside', {
        title: `Zugriff außerhalb des Arbeitsordners (${{ read: 'lesen', write: 'schreiben', delete: 'löschen' }[kind]})`, detail: abs,
        critical: kind !== 'read', catastrophic: kind === 'delete' && (low === root || low === home || path.dirname(low) === root), grantKey: kind === 'read' ? 'read:' + path.dirname(abs) : null,
      });
    }
    if (kind === 'write' && /^eula\.txt$/i.test(path.basename(abs))) await this.require('files', { title: 'Minecraft-EULA zustimmen', detail: EULA + '\n\n' + abs, consent: true });
    return abs;
  }

  halt() { this.halted = true; this.log({ type: 'kill-switch', state: 'halted' }); }
  resume() { this.halted = false; this.log({ type: 'kill-switch', state: 'released' }); }
}

class PermissionError extends Error { constructor(m) { super(m); this.name = 'PermissionError'; } }

/** Relative paths start in the project folder. Models often repeat its name in front ("Spiel/main.py" inside "Spiel"): then the file inside the project is meant. */
function inBase(p, base, kind) {
  const parts = String(p).split(/[\\/]+/), abs = path.resolve(base, p);
  if (kind === 'delete' || (parts.length < 2 && kind !== 'read') || path.isAbsolute(p) || !parts[0] || parts[0].toLowerCase() !== path.basename(base).toLowerCase() || fs.existsSync(path.join(base, parts[0]))) return abs;
  return path.resolve(base, ...parts.slice(1));
}

module.exports = { Permissions, PermissionError, CATEGORIES, ACCESS, isCriticalCommand, isCatastrophicCommand, isSecretCommand, isInside, realPath, SECRET_FILE };
