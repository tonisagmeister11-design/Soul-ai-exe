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
  screen: 'Bildschirm erfassen (Screenshots)',
  web: 'Internetrecherche',
  system: 'Systeminformationen lesen',
  imageApi: 'Externe Bildgenerierung',
  blender: 'Blender-Skripte ausführen',
};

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

function protectedPaths() {
  const home = os.homedir();
  const list = [
    path.join(home, '.ssh'), path.join(home, '.aws'), path.join(home, '.gnupg'), path.join(home, '.azure'),
    path.join(home, 'AppData', 'Roaming', 'Microsoft', 'Credentials'), path.join(home, 'AppData', 'Local', 'Microsoft', 'Credentials'),
    path.join(home, 'AppData', 'Roaming', 'Microsoft', 'Protect'), path.join(home, 'AppData', 'Local', 'Google', 'Chrome', 'User Data'),
    path.join(home, 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data'), path.join(home, 'AppData', 'Roaming', 'Mozilla', 'Firefox', 'Profiles'),
  ];
  if (process.platform === 'win32') {
    list.push(process.env.SystemRoot || 'C:\\Windows', process.env.ProgramFiles || 'C:\\Program Files', process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'C:\\ProgramData\\Microsoft');
  } else {
    list.push('/etc', '/usr', '/bin', '/sbin', '/boot', '/sys', '/proc');
  }
  return list.map((p) => path.resolve(p).toLowerCase());
}
const SECRET_FILE = /(^|[\\/])(\.env(\..*)?|id_rsa.*|id_ed25519.*|.*\.pem|.*\.pfx|.*\.p12|.*\.kdbx|credentials(\.json)?|secrets\.json|login data|cookies)$/i;

function isInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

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
  mode(cat) { return (this.store.get().permissions || {})[cat] || 'ask'; }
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
    const ok = await this.confirmFn({ id: crypto.randomUUID(), ...req });
    this.log({ type: 'confirm', title: req.title, detail: String(req.detail || '').slice(0, 400), approved: ok, critical: !!req.critical });
    return ok;
  }

  /** Gate for a capability. Throws PermissionError when denied. */
  async require(cat, { title, detail, critical = false, grantKey = null } = {}) {
    this.assertRunning();
    const mode = this.mode(cat);
    if (mode === 'off') throw new PermissionError(`Berechtigung „${CATEGORIES[cat] || cat}“ ist deaktiviert. Der Nutzer kann sie unter Einstellungen → Berechtigungen aktivieren.`);
    if (!critical && mode === 'auto') return true;
    if (!critical && grantKey && this.sessionGrants.has(grantKey)) return true;
    const ok = await this.confirm({ category: cat, categoryLabel: CATEGORIES[cat] || cat, title, detail, critical, allowRemember: !critical && !!grantKey });
    if (!ok) throw new PermissionError('Vom Nutzer abgelehnt: ' + (title || cat));
    if (ok === 'remember' && grantKey) this.sessionGrants.add(grantKey);
    return true;
  }

  /** Resolve and check a file path. kind: 'read' | 'write' | 'delete' */
  async checkPath(p, kind, baseDir) {
    this.assertRunning();
    const abs = path.resolve(baseDir || this.workspace(), p);
    const low = abs.toLowerCase();
    if (this.protected.some((pp) => low === pp || low.startsWith(pp + path.sep))) {
      throw new PermissionError('Geschützter Systempfad – Zugriff verweigert: ' + abs);
    }
    if (SECRET_FILE.test(abs)) throw new PermissionError('Datei mit möglichen Zugangsdaten – SOUL greift darauf nicht zu: ' + path.basename(abs));
    const inside = this.allowedDirs().some((d) => isInside(abs, d));
    if (inside) {
      await this.require('files', { title: `Datei ${kind === 'read' ? 'lesen' : kind === 'write' ? 'schreiben' : 'löschen'}`, detail: abs, critical: kind === 'delete' });
    } else {
      await this.require('filesOutside', {
        title: `Zugriff außerhalb des Arbeitsordners (${kind})`, detail: abs,
        critical: kind !== 'read', grantKey: kind === 'read' ? 'read:' + path.dirname(abs) : null,
      });
    }
    return abs;
  }

  halt() { this.halted = true; this.log({ type: 'kill-switch', state: 'halted' }); }
  resume() { this.halted = false; this.log({ type: 'kill-switch', state: 'released' }); }
}

class PermissionError extends Error { constructor(m) { super(m); this.name = 'PermissionError'; } }

module.exports = { Permissions, PermissionError, CATEGORIES, isCriticalCommand, isInside, SECRET_FILE };
