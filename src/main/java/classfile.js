'use strict';
// Reads compiled Java classes directly, so looking something up needs no extra program and takes milliseconds.
// Only what a programmer needs to know: kind, parents, fields and methods with generic types and parameter names.
const BASE = { B: 'byte', C: 'char', D: 'double', F: 'float', I: 'int', J: 'long', S: 'short', Z: 'boolean', V: 'void' };
const WORDS = [[1, 'public'], [4, 'protected'], [8, 'static'], [0x400, 'abstract'], [0x10, 'final']];
const dot = (n) => n.replace(/\//g, '.');
let naming = null; // for games with scrambled names: internal name -> readable internal name, set while one class is read
const real = (n) => (n && naming && naming(n)) || n;

/** Reads one type of a descriptor or generic signature starting at i. Names stay complete, short() cuts them later. */
function type(s, i) {
  const c = s[i];
  if (BASE[c]) return [BASE[c], i + 1];
  if (c === '[') { const [t, j] = type(s, i + 1); return [t + '[]', j]; }
  if (c === 'T') { const e = s.indexOf(';', i); return [s.slice(i + 1, e), e + 1]; }
  if (c === '*') return ['?', i + 1]; if (c === '+') { const [t, j] = type(s, i + 1); return ['? extends ' + t, j]; } if (c === '-') { const [t, j] = type(s, i + 1); return ['? super ' + t, j]; }
  if (c !== 'L') throw new Error('Unbekannter Typ ' + s.slice(i, i + 20));
  if (naming) { const e = /[;<]/.exec(s.slice(i + 1)).index + i + 1, n = real(s.slice(i + 1, e)); if (n !== s.slice(i + 1, e)) { s = s.slice(0, i + 1) + n + s.slice(e); const [t, j] = plainType(s, i); return [t, j - n.length + (e - i - 1)]; } }
  return plainType(s, i);
}
function plainType(s, i) {
  let out = '', j = i + 1;
  for (;;) { const ch = s[j]; if (ch === ';') return [out, j + 1]; if (ch === '<') { const a = []; j++; while (s[j] !== '>') { const [t, k] = type(s, j); a.push(t); j = k; } out += `<${a.join(', ')}>`; j++; continue; } out += ch === '/' ? '.' : ch === '$' ? '.' : ch; j++; }
}
function typeParams(s, i) { // <T:Ljava/lang/Object;U::Lfoo;>
  if (s[i] !== '<') return ['', i]; i++; const out = [];
  while (s[i] !== '>') { const c = s.indexOf(':', i), name = s.slice(i, c), bounds = []; i = c; while (s[i] === ':') { i++; if (s[i] === ':') continue; const [t, j] = type(s, i); if (t !== 'java.lang.Object') bounds.push(t); i = j; } out.push(name + (bounds.length ? ' extends ' + bounds.join(' & ') : '')); }
  return [`<${out.join(', ')}>`, i + 1];
}
function method(sig) { let [tp, i] = typeParams(sig, 0); const params = []; i++; while (sig[i] !== ')') { const [t, j] = type(sig, i); params.push(t); i = j; } const [ret] = type(sig, i + 1); return { tp, params, ret }; }

function parseClass(buf, rename = null) { naming = rename; try { return readClass(buf); } finally { naming = null; } }
function readClass(buf) {
  if (buf.length < 10 || buf.readUInt32BE(0) !== 0xcafebabe) throw new Error('Keine Java-Klasse');
  const n = buf.readUInt16BE(8), pool = new Array(n); let p = 10;
  for (let i = 1; i < n; i++) {
    const t = buf[p];
    if (t === 1) { const l = buf.readUInt16BE(p + 1); pool[i] = buf.toString('utf8', p + 3, p + 3 + l); p += 3 + l; } else if (t === 7 || t === 8 || t === 16 || t === 19 || t === 20) { pool[i] = buf.readUInt16BE(p + 1); p += 3; }
    else if (t === 5 || t === 6) { p += 9; i++; } else if (t === 15) p += 4; else if (t === 3) { pool[i] = { v: buf.readInt32BE(p + 1) }; p += 5; } else p += 5;
  }
  const u2 = () => { const v = buf.readUInt16BE(p); p += 2; return v; }, cls = (i) => (i ? real(pool[pool[i]]) : null);
  const attrs = (on) => { for (let k = u2(); k > 0; k--) { const name = pool[u2()], len = buf.readUInt32BE(p); p += 4; const end = p + len; on(name, end); p = end; } };
  let access = u2(); const name = cls(u2()), sup = cls(u2()), ifs = []; for (let k = u2(); k > 0; k--) ifs.push(cls(u2()));
  const member = (isMethod) => {
    const m = { access: u2(), name: pool[u2()], desc: pool[u2()] }; let sig = null, lvt = null, mp = null;
    attrs((a) => {
      if (a === 'Signature') sig = pool[u2()]; else if (a === 'Deprecated') m.deprecated = true; else if (a === 'ConstantValue') { const c = pool[u2()]; m.value = typeof c === 'number' ? JSON.stringify(pool[c]) : c && c.v; }
      else if (a === 'MethodParameters') { const k = buf[p++]; mp = []; for (let i = 0; i < k; i++) { mp.push(pool[u2()]); u2(); } } else if (a === 'Exceptions') { m.throws = []; for (let k = u2(); k > 0; k--) m.throws.push(dot(cls(u2()))); }
      else if (a === 'Code' && isMethod) { p += 4; p += 4 + buf.readUInt32BE(p); p += 2 + 8 * buf.readUInt16BE(p); attrs((b) => { if (b !== 'LocalVariableTable') return; lvt = lvt || {}; for (let k = u2(); k > 0; k--) { const start = u2(); u2(); const nm = pool[u2()]; u2(); const slot = u2(); if (start === 0) lvt[slot] = nm; } }); }
    });
    if (isMethod) {
      const plain = method(m.desc), g = (() => { try { return sig ? method(sig) : plain; } catch { return plain; } })(); m.tp = g.tp; m.ret = g.ret; m.params = g.params.length === plain.params.length ? g.params : plain.params;
      let slot = m.access & 8 ? 0 : 1; m.names = plain.params.map((t, i) => { let nm = (mp && mp.length === plain.params.length && mp[i]) || (lvt && lvt[slot]) || null; if (/^\$\$\d+$|^☃/.test(nm || '')) nm = null; slot += t === 'long' || t === 'double' ? 2 : 1; return nm; });
    } else { try { m.type = type(sig || m.desc, 0)[0]; } catch { m.type = type(m.desc, 0)[0]; } }
    return m;
  };
  const fields = []; for (let k = u2(); k > 0; k--) fields.push(member(false)); const methods = []; for (let k = u2(); k > 0; k--) methods.push(member(true));
  let sig = null, record = false; attrs((a) => { if (a === 'Signature') sig = pool[u2()]; else if (a === 'Record') record = true; else if (a === 'InnerClasses') for (let k = u2(); k > 0; k--) { const inner = cls(u2()); u2(); u2(); const f = u2(); if (inner === name) access = (access & ~7) | f; } });
  let tp = '', parents = [sup && dot(sup), ...ifs.map(dot)]; if (sig) try { let i; [tp, i] = typeParams(sig, 0); parents = []; while (i < sig.length) { const [t, j] = type(sig, i); parents.push(t); i = j; } } catch {}
  return { name: dot(name), raw: name, access, kind: access & 0x2000 ? '@interface' : access & 0x200 ? 'interface' : access & 0x4000 ? 'enum' : record ? 'record' : 'class', tp, sup: sup && dot(sup), parents, ifs: ifs.map(dot), fields, methods };
}

const visible = (m) => (m.access & 5) && !(m.access & 0x1000); // public or protected, not generated by the compiler
const short = (t) => t.replace(/\b(?:[a-z_][\w]*\.)+(?=[A-Z])/g, '');
function line(c, m) {
  const w = WORDS.filter(([b]) => m.access & b && !(c.kind === 'interface' && (b === 1 || b === 0x400)) && !(b === 0x10 && m.params && m.access & 8)).map(([, x]) => x); if (m.type) return short(`${w.join(' ')} ${m.type} ${m.name}`).trim() + (m.value !== undefined ? ` = ${String(m.value).slice(0, 60)}` : '') + (m.deprecated ? '  // veraltet' : '');
  const own = c.name.slice(c.name.lastIndexOf('.') + 1).split('$').pop(), ctor = m.name === '<init>', ps = m.params.map((t, i) => (m.access & 0x80 && i === m.params.length - 1 ? t.replace(/\[\]$/, '...') : t) + (m.names[i] ? ' ' + m.names[i] : ''));
  if (c.kind === 'interface' && !(m.access & 0x400) && !(m.access & 8)) w.push('default');
  return short(`${w.join(' ')} ${m.tp ? m.tp + ' ' : ''}${ctor ? own : m.ret + ' ' + m.name}(${ps.join(', ')})${m.throws ? ' throws ' + m.throws.join(', ') : ''}`).trim() + (m.deprecated ? '  // veraltet' : '');
}
function head(c) {
  const par = c.parents.filter((x) => x && !['java.lang.Object', 'java.lang.Record'].includes(x) && !x.startsWith('java.lang.Enum')), isC = c.kind === 'class', ext = isC && c.sup !== 'java.lang.Object' ? par.shift() : null;
  const w = WORDS.filter(([b]) => c.access & b && !(b === 0x400 && c.kind !== 'class') && !(b === 0x10 && c.kind !== 'class')).map(([, x]) => x);
  return short(`${w.join(' ')} ${c.kind} ${c.name.slice(c.name.lastIndexOf('.') + 1).replace(/\$/g, '.')}${c.tp}${ext ? ' extends ' + ext : ''}${par.length ? (c.kind === 'interface' ? ' extends ' : ' implements ') + par.join(', ') : ''}`).replace(/\$/g, '.');
}
module.exports = { parseClass, visible, line, head, short };
