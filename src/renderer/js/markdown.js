// Minimal, safe markdown renderer (escapes all HTML) + tiny syntax highlighter.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const KW = /\b(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|class|extends|new|this|import|from|export|default|async|await|try|catch|finally|throw|typeof|instanceof|in|of|def|elif|lambda|pass|yield|with|as|public|private|protected|static|void|int|float|double|boolean|bool|string|String|true|false|null|None|True|False|undefined|package|interface|implements|enum|struct|fn|pub|use|mod|match|self|super|override|final|abstract|func|go|defer|select|echo|local|then|fi|done|esac)\b/g;

export function highlight(code, lang = '') {
  let s = esc(code);
  if (/^(json)$/i.test(lang)) return s.replace(/(&quot;[^&]*?&quot;)(\s*:)?/g, (m, a, b) => b ? `<span class="hl-k">${a}</span>${b}` : `<span class="hl-s">${a}</span>`).replace(/\b(-?\d+\.?\d*)\b/g, '<span class="hl-n">$1</span>');
  if (/^(html|xml|svg|vue)$/i.test(lang)) return s.replace(/(&lt;\/?)([a-zA-Z][\w:-]*)/g, '$1<span class="hl-t">$2</span>').replace(/([\w-]+)=(&quot;.*?&quot;)/g, '<span class="hl-k">$1</span>=<span class="hl-s">$2</span>');
  const tokens = [];
  const keep = (cls) => (m) => { tokens.push(`<span class="${cls}">${m}</span>`); return String.fromCharCode(0xe000 + tokens.length - 1); }; // private-use characters: the later rules cannot touch them
  s = s.replace(/(\/\*[\s\S]*?\*\/|\/\/[^\n]*|(^|\s)#[^\n!{]*$)/gm, keep('hl-c'));
  s = s.replace(/(&quot;(?:[^&\\]|\\.|&(?!quot;))*?&quot;|&#39;(?:[^&\\]|\\.|&(?!#39;))*?&#39;|`[^`]*`)/g, keep('hl-s'));
  s = s.replace(KW, '<span class="hl-k">$1</span>').replace(/\b(\d+\.?\d*)\b/g, '<span class="hl-n">$1</span>');
  return s.replace(/[\ue000-\uf8ff]/g, (c) => tokens[c.charCodeAt(0) - 0xe000] ?? c);
}

function inline(s) {
  const codes = [];
  s = s.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0001${codes.length - 1}\u0001`; });
  s = esc(s);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a data-href="$2" title="$2">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a data-href="$2">$2</a>');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
}

export function markdown(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  const out = []; let i = 0; let para = [];
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join('\n')).replace(/\n/g, '<br>')}</p>`); para = []; } };
  while (i < lines.length) {
    const l = lines[i];
    const fence = /^```\s*([\w+-]*)/.exec(l);
    if (fence) {
      flush(); const lang = fence[1]; const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++; out.push(`<pre data-lang="${esc(lang)}"><button class="copy">Kopieren</button><code>${highlight(buf.join('\n'), lang)}</code></pre>`); continue;
    }
    const h = /^(#{1,4})\s+(.*)/.exec(l);
    if (h) { flush(); const n = Math.min(3, h[1].length); out.push(`<h${n}>${inline(h[2])}</h${n}>`); i++; continue; }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      flush(); const ordered = /^\s*\d/.test(l); const items = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '').replace(/^\[( |x)\]\s*/i, (m) => (/x/i.test(m) ? '☑ ' : '☐ '))); i++; }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`); continue;
    }
    if (/^>\s?/.test(l)) { flush(); const b = []; while (i < lines.length && /^>\s?/.test(lines[i])) b.push(lines[i++].replace(/^>\s?/, '')); out.push(`<blockquote>${inline(b.join(' '))}</blockquote>`); continue; }
    if (/^\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      flush(); const row = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = row(l); i += 2; const body = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) body.push(row(lines[i++]));
      out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`); continue;
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(l)) { flush(); out.push('<hr>'); i++; continue; }
    if (!l.trim()) { flush(); i++; continue; }
    para.push(l); i++;
  }
  flush();
  return out.join('');
}

/** Plain text for speech: no code, no markdown symbols, no URLs. */
export function speakable(md) {
  return String(md || '').replace(/```[\s\S]*?(```|$)/g, ' ').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '').replace(/^#+\s*/gm, '').replace(/[*_~>|#]/g, '').replace(/^\s*[-+]\s+/gm, '').replace(/\s+/g, ' ').trim();
}
