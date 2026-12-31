'use strict';
// Resumable downloads with SHA-256 verification. A file only gets its final name after the checksum matched.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

function isPinnedFile(file, size) { try { return fs.statSync(file).size === size; } catch { return false; } }

async function sha256File(file, onBytes, signal) {
  const h = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 4 * 1024 * 1024, signal })) { h.update(chunk); if (onBytes) onBytes(chunk.length); }
  return h.digest('hex');
}

async function freeBytes(dir) { try { const s = await fsp.statfs(dir); return s.bavail * s.bsize; } catch { return Infinity; } }

/** files: [{url, dest, size, sha256}] · onProgress({done,total,speed,file,phase}) */
async function downloadAll(files, { onProgress = () => {}, signal, fetchImpl = fetch } = {}) {
  const total = files.reduce((n, f) => n + f.size, 0);
  const missing = files.filter((f) => !isPinnedFile(f.dest, f.size));
  let done = total - missing.reduce((n, f) => n + f.size, 0);
  if (missing.length) {
    await fsp.mkdir(path.dirname(missing[0].dest), { recursive: true });
    let have = 0; for (const f of missing) { try { have += (await fsp.stat(f.dest + '.part')).size; } catch {} }
    const need = missing.reduce((n, f) => n + f.size, 0) - have;
    const free = await freeBytes(path.dirname(missing[0].dest));
    if (free < need + 1e9) throw new Error(`Zu wenig Speicherplatz: ${(need / 1e9).toFixed(1)} GB werden benötigt, ${(free / 1e9).toFixed(1)} GB sind frei.`);
  }
  let windowBytes = 0, windowStart = Date.now(), speed = 0, lastEmit = 0;
  const tick = (n, file, phase) => {
    windowBytes += n; const now = Date.now();
    if (now - windowStart > 1000) { speed = windowBytes / ((now - windowStart) / 1000); windowBytes = 0; windowStart = now; }
    if (now - lastEmit > 200) { lastEmit = now; onProgress({ done, total, speed, file: path.basename(file.dest), phase }); }
  };
  for (const f of missing) {
    await fsp.mkdir(path.dirname(f.dest), { recursive: true });
    const part = f.dest + '.part';
    for (let attempt = 0; ; attempt++) {
      let at = 0; try { at = (await fsp.stat(part)).size; } catch {}
      if (at > f.size) { await fsp.rm(part, { force: true }); at = 0; }
      if (at === f.size) { done += at; break; }
      const base = done; done += at;
      try {
        const res = await fetchImpl(f.url, { headers: at ? { Range: `bytes=${at}-` } : {}, signal, redirect: 'follow' });
        if (at && res.status === 200) { done -= at; at = 0; await fsp.rm(part, { force: true }); }
        else if (!res.ok) throw Object.assign(new Error('Server antwortet mit ' + res.status), { status: res.status });
        const out = await fsp.open(part, at ? 'a' : 'w');
        try {
          for await (const chunk of res.body) { await out.write(chunk); done += chunk.length; tick(chunk.length, f, 'download'); if (signal && signal.aborted) throw Object.assign(new Error('Abgebrochen'), { name: 'AbortError' }); }
        } finally { await out.close(); }
        const got = (await fsp.stat(part)).size;
        if (got < f.size) throw new Error('Übertragung unvollständig');
        break;
      } catch (e) {
        done = base;
        if ((signal && signal.aborted) || e.name === 'AbortError') throw Object.assign(new Error('Download angehalten'), { name: 'AbortError' });
        if (attempt >= 6) throw new Error(`Download von ${path.basename(f.dest)} fehlgeschlagen: ${e.message}`);
        await new Promise((r) => setTimeout(r, Math.min(30000, 1500 * 2 ** attempt)));
      }
    }
    onProgress({ done, total, speed, file: path.basename(f.dest), phase: 'verify' });
    const sum = await sha256File(part, null, signal);
    if (sum !== f.sha256) { await fsp.rm(part, { force: true }); throw new Error(`Prüfsumme von ${path.basename(f.dest)} stimmt nicht. Die Datei wurde verworfen, bitte erneut laden.`); }
    await fsp.rename(part, f.dest);
  }
  onProgress({ done: total, total, speed: 0, file: '', phase: 'done' });
}

module.exports = { downloadAll, sha256File, isPinnedFile, freeBytes };
