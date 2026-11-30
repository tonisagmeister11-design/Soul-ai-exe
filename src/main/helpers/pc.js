'use strict';
// Persistent PowerShell helper process for Windows input/window control.
const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');

function helperPath(name) {
  // PowerShell cannot read files inside app.asar – helpers are unpacked (see electron-builder asarUnpack).
  return path.join(__dirname, name).replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
}
function psFileCommand(file, args = '') {
  const lit = file.replace(/'/g, "''");
  return `& ([scriptblock]::Create([IO.File]::ReadAllText('${lit}', [Text.Encoding]::UTF8))) ${args}`;
}

class PcHelper {
  constructor() { this.proc = null; this.pending = new Map(); this.seq = 1; this.ready = null; }
  supported() { return process.platform === 'win32'; }
  start() {
    if (!this.supported()) return Promise.reject(new Error('PC-Steuerung ist nur unter Windows verfügbar.'));
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psFileCommand(helperPath('pc-helper.ps1'))], { windowsHide: true });
      this.proc = proc;
      let started = false;
      const rl = readline.createInterface({ input: proc.stdout });
      rl.on('line', (line) => {
        let msg; try { msg = JSON.parse(line.replace(/^﻿/, '')); } catch { return; }
        if (msg.id === 0 && !started) { started = true; this.screen = msg.result; return resolve(msg.result); }
        const p = this.pending.get(msg.id); if (!p) return;
        this.pending.delete(msg.id); clearTimeout(p.timer);
        msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error || 'Fehler im PC-Helper'));
      });
      let errBuf = '';
      proc.stderr.on('data', (d) => { errBuf += d.toString(); });
      proc.on('exit', (code) => {
        this.proc = null; this.ready = null;
        if (!started) reject(new Error('PC-Helper konnte nicht starten: ' + errBuf.slice(0, 500)));
        for (const p of this.pending.values()) p.reject(new Error('PC-Helper beendet (' + code + ')'));
        this.pending.clear();
      });
      setTimeout(() => { if (!started) { reject(new Error('PC-Helper Timeout')); this.stop(); } }, 20000);
    });
    return this.ready;
  }
  async call(cmd, args = {}, timeoutMs = 30000) {
    await this.start();
    const id = this.seq++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('Zeitüberschreitung: ' + cmd)); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(JSON.stringify({ id, cmd, ...args }) + '\n');
    });
  }
  stop() { if (this.proc) { try { this.proc.kill(); } catch {} } this.proc = null; this.ready = null; }
}

// Key names -> Windows virtual-key codes (+ extended flag).
const VK = {
  ctrl: 0x11, control: 0x11, strg: 0x11, shift: 0x10, alt: 0x12, win: 0x5B, windows: 0x5B, meta: 0x5B, cmd: 0x5B,
  enter: 0x0D, return: 0x0D, tab: 0x09, esc: 0x1B, escape: 0x1B, backspace: 0x08, space: 0x20, leer: 0x20,
  delete: 0x2E, del: 0x2E, entf: 0x2E, insert: 0x2D, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22,
  up: 0x26, down: 0x28, left: 0x25, right: 0x27, printscreen: 0x2C, capslock: 0x14,
  plus: 0xBB, minus: 0xBD, comma: 0xBC, period: 0xBE, volumeup: 0xAF, volumedown: 0xAE, mute: 0xAD, playpause: 0xB3,
};
const EXT = new Set([0x2E, 0x2D, 0x24, 0x23, 0x21, 0x22, 0x26, 0x28, 0x25, 0x27, 0x5B]);
function parseKeys(combo) {
  const parts = String(combo).toLowerCase().split('+').map((s) => s.trim()).filter(Boolean);
  const vks = [], ext = [];
  for (const p of parts) {
    let vk = VK[p];
    if (!vk && /^f([1-9]|1[0-9]|2[0-4])$/.test(p)) vk = 0x6F + Number(p.slice(1));
    if (!vk && /^[a-z0-9]$/.test(p)) vk = p.toUpperCase().charCodeAt(0);
    if (!vk) throw new Error('Unbekannte Taste: ' + p);
    vks.push(vk); ext.push(EXT.has(vk));
  }
  return { vks, ext };
}

module.exports = { PcHelper, parseKeys, helperPath, psFileCommand };
