'use strict';
// The line to the small companion mod "Soul Spieler" in the running game. The mod writes a port and a secret into the game
// folder; only this computer can connect, and only whoever can read that file.
const fs = require('fs');
const net = require('net');
const path = require('path');

const KEY = 'soul-spieler.json', GONE = 'Minecraft wurde beendet oder die Verbindung ist abgerissen.';
const read = (dir) => { try { const f = path.join(dir, KEY), k = JSON.parse(fs.readFileSync(f, 'utf8')); return Number.isInteger(k.port) && typeof k.token === 'string' ? { ...k, dir, at: fs.statSync(f).mtimeMs } : null; } catch { return null; } };

class Line {
  constructor(key, sock) {
    this.key = key; this.sock = sock; this.n = 0; this.open = true; this.jobs = new Map(); this.ok = new Set(); let rest = '';
    sock.setEncoding('utf8'); sock.setNoDelay(true); sock.setTimeout(0);
    sock.on('data', (d) => { rest += d; for (let i; (i = rest.indexOf('\n')) >= 0;) { const l = rest.slice(0, i); rest = rest.slice(i + 1); let a; try { a = JSON.parse(l); } catch { continue; } const j = this.jobs.get(a.id); if (!j) continue; if (a.type === 'progress') j.say(a.text); else { this.jobs.delete(a.id); j.done({ ok: !!a.ok, text: String(a.text || '') }); } } });
    const end = () => { this.open = false; for (const j of this.jobs.values()) j.fail(new Error(GONE)); this.jobs.clear(); }; sock.on('close', end); sock.on('error', end);
  }
  /** One job. Stopping it makes the figure stand still at once; it waits for the game to say that it has. */
  ask(what, args = {}, { label, say, signal, limit = 0 } = {}) {
    if (!this.open) return Promise.reject(new Error(GONE));
    return new Promise((ok, no) => {
      const id = String(++this.n); let late = null, timer = null; const halt = () => { this.send({ id: String(++this.n), do: 'stop' }); late = late || setTimeout(() => { this.jobs.delete(id); clear(); no(Object.assign(new Error('Abgebrochen'), { name: 'AbortError' })); }, 2500); };
      const clear = () => { clearTimeout(late); clearTimeout(timer); if (signal) signal.removeEventListener('abort', halt); }, arm = () => { if (!limit) return; clearTimeout(timer); timer = setTimeout(() => { halt(); }, limit); }; arm();
      this.jobs.set(id, { say: (t) => { arm(); if (say) say(String(t || '')); }, done: (r) => { clear(); if (signal && signal.aborted) no(Object.assign(new Error('Abgebrochen'), { name: 'AbortError' })); else ok(r); }, fail: (e) => { clear(); no(e); } });
      if (signal) { if (signal.aborted) { this.jobs.delete(id); clear(); return no(Object.assign(new Error('Abgebrochen'), { name: 'AbortError' })); } signal.addEventListener('abort', halt, { once: true }); } this.send({ id, do: what, args, ...(label ? { label } : {}) });
    });
  }
  send(o) { try { this.sock.write(JSON.stringify(o) + '\n'); } catch { /* close follows */ } }
  close() { this.open = false; this.sock.destroy(); }
}

function dial(key, ms = 2500) {
  return new Promise((ok) => {
    const s = net.connect({ host: '127.0.0.1', port: key.port }), no = () => { clearTimeout(t); s.destroy(); ok(null); }, t = setTimeout(no, ms); s.once('error', no); s.once('close', no);
    s.once('connect', async () => { s.write(key.token + '\n'); const l = new Line(key, s); try { const h = await l.ask('hello', {}, { limit: 1500 }); s.off('close', no); s.off('error', no); clearTimeout(t); l.hello = JSON.parse(h.text); ok(l); } catch { no(); } });
  });
}

let line = null;
/** The game that is running now, the one started last first. Keeps the connection for the next call. */
async function connect(dirs) {
  const keys = [...new Set(dirs)].map(read).filter(Boolean).sort((a, b) => b.at - a.at); if (line && line.open) { const k = keys.find((x) => x.token === line.key.token); if (k && k === keys[0]) return line; line.close(); } line = null;
  for (const k of keys) { const l = await dial(k); if (l) return (line = l); } return null;
}
async function hello(l) { const r = await l.ask('hello', {}, { limit: 4000 }); l.hello = JSON.parse(r.text); return l.hello; }
function drop() { if (line) line.close(); line = null; }

module.exports = { connect, hello, drop, Line, read, KEY };
