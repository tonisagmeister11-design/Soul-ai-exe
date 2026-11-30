'use strict';
// Minimal ZIP reader/writer (deflate via zlib) – used for packaging builds, archives and JAR checks.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function dosTime(d) {
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2), date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

/** entries: [{ name: 'a/b.txt', data: Buffer, mtime?: Date, mode?: number }] -> Buffer (zip) */
function createZip(entries, { level = 9 } = {}) {
  const locals = []; const centrals = []; let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name.replace(/\\/g, '/'), 'utf8');
    const isDir = e.name.endsWith('/');
    const raw = isDir ? Buffer.alloc(0) : e.data;
    const deflated = isDir ? raw : zlib.deflateRawSync(raw, { level });
    const useDeflate = !isDir && deflated.length < raw.length;
    const body = useDeflate ? deflated : raw;
    const crc = crc32(raw); const { time, date } = dosTime(e.mtime || new Date());
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(useDeflate ? 8 : 0, 8);
    lh.writeUInt16LE(time, 10); lh.writeUInt16LE(date, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, name, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(0x031e, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(useDeflate ? 8 : 0, 10);
    ch.writeUInt16LE(time, 12); ch.writeUInt16LE(date, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(isDir ? 0x10 : ((((e.mode || 0o644) & 0xffff) << 16) >>> 0), 38); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + body.length;
    if (offset > 0xfffffff0) throw new Error('Archiv zu groß (> 4 GB, ZIP64 wird nicht unterstützt)');
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** Collect files from paths (files or folders) into zip entries. */
function collect(sources, { base, skip = () => false } = {}) {
  const out = [];
  const add = (abs, rel) => {
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      out.push({ name: rel.replace(/\\/g, '/') + '/', data: Buffer.alloc(0), mtime: st.mtime });
      for (const f of fs.readdirSync(abs)) { const a = path.join(abs, f); if (!skip(a)) add(a, path.join(rel, f)); }
    } else out.push({ name: rel.replace(/\\/g, '/'), data: fs.readFileSync(abs), mtime: st.mtime, mode: st.mode });
  };
  for (const s of sources) add(s, base ? path.relative(base, s) || path.basename(s) : path.basename(s));
  return out;
}

/** Parse a zip: returns [{ name, size, compressed, method, read(): Buffer }] */
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Kein gültiges ZIP-Archiv');
  const count = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Beschädigtes ZIP-Verzeichnis');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    entries.push({
      name, size, compressed: csize, method,
      read() {
        const lnl = buf.readUInt16LE(lo + 26), lxl = buf.readUInt16LE(lo + 28);
        const data = buf.subarray(lo + 30 + lnl + lxl, lo + 30 + lnl + lxl + csize);
        if (method === 0) return Buffer.from(data);
        if (method === 8) return zlib.inflateRawSync(data);
        throw new Error('Nicht unterstützte Kompression: ' + method);
      },
    });
    p += 46 + nl + xl + cl;
  }
  return entries;
}

/** Extract with zip-slip protection. */
function extractZip(buf, dest) {
  const root = path.resolve(dest); const files = [];
  for (const e of readZip(buf)) {
    const target = path.resolve(root, e.name);
    if (target !== root && !target.startsWith(root + path.sep)) throw new Error('Unsicherer Pfad im Archiv: ' + e.name);
    if (e.name.endsWith('/')) { fs.mkdirSync(target, { recursive: true }); continue; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, e.read()); files.push(target);
  }
  return files;
}

module.exports = { createZip, collect, readZip, extractZip, crc32 };
