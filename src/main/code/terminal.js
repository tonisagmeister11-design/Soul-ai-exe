'use strict';
// The user's own terminal inside the code workspace. One command at a time, the folder is kept between commands,
// and while a command runs, typed lines go to it. Works without a native pseudo terminal, so full-screen programs do not.
const { StringDecoder } = require('string_decoder');
const { shellSpawn, killTree } = require('../tools/files');

const MARK = '\u0002cwd:', END = '\u0003';

class Terminal {
  constructor({ emit, log = () => {}, allowed = () => {} }) { this.emit = emit; this.log = log; this.allowed = allowed; this.cwd = null; this.child = null; this.n = 0; this.last = null; }
  /** The shell reports at the end which folder it is in, so "cd src" works like in any terminal. */
  wrap(cmd) {
    return process.platform === 'win32'
      ? `${cmd}\n$__ok=$?; $__c=$LASTEXITCODE; [Console]::Out.Write([char]2+'cwd:'+(Get-Location).Path+[char]3); if ($__c) { exit $__c } elseif (-not $__ok) { exit 1 }`
      : `${cmd}\n__c=$?; printf '\\002cwd:%s\\003' "$PWD"; exit $__c`;
  }
  run(command) {
    this.allowed(); if (this.child) throw new Error('Im Terminal läuft noch ein Befehl. Beende ihn zuerst.');
    const id = ++this.n, cwd = this.cwd, t0 = Date.now(); this.log({ type: 'terminal', command, cwd });
    return new Promise((resolve) => {
      const child = this.child = shellSpawn(this.wrap(command), cwd); let all = '', held = '', wait = '', timer = null;
      const flush = () => { timer = null; if (wait) this.emit({ type: 'data', id, text: wait }); wait = ''; };
      const show = (t) => { t = t.replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g, ''); if (!t) return; all = (all + t).slice(-200000); wait += t; if (!timer) timer = setTimeout(flush, 40); };
      const take = (t) => { held += t; const at = held.indexOf(MARK); if (at < 0) { const tail = held.lastIndexOf('\u0002'); if (tail < 0) { show(held); held = ''; } else { show(held.slice(0, tail)); held = held.slice(tail); } return; } show(held.slice(0, at)); const end = held.indexOf(END, at); if (end < 0) { held = held.slice(at); return; } this.cwd = held.slice(at + MARK.length, end) || this.cwd; held = held.slice(end + 1); };
      const out = new StringDecoder('utf8'), err = new StringDecoder('utf8');
      child.stdout.on('data', (d) => take(out.write(d))); child.stderr.on('data', (d) => show(err.write(d))); child.stdin.on('error', () => {});
      this.emit({ type: 'start', id, command, cwd });
      const done = (code, problem) => { if (this.child !== child) return; this.child = null; if (held && !held.startsWith(MARK)) show(held); if (problem) show(problem); clearTimeout(timer); flush(); this.last = { command, cwd, code, output: all }; this.emit({ type: 'end', id, code, cwd: this.cwd, ms: Date.now() - t0 }); resolve(this.last); };
      child.on('error', (e) => done(-1, 'Der Befehl konnte nicht gestartet werden: ' + e.message)); child.on('close', (code) => done(code === null ? -1 : code)); child.on('exit', (code) => setTimeout(() => done(code === null ? -1 : code), 1500));
    });
  }
  input(text) { if (!this.child) throw new Error('Es läuft kein Befehl.'); this.child.stdin.write(text + '\n'); this.emit({ type: 'data', id: this.n, text: text + '\n' }); }
  stop() { if (this.child) { killTree(this.child); this.emit({ type: 'data', id: this.n, text: '\n[beendet]\n' }); } }
}
module.exports = { Terminal };
