'use strict';
// Small line-based unified diff (LCS) for showing code changes in the chat.

function unifiedDiff(oldText, newText, { context = 3, maxLines = 4000 } = {}) {
  const a = String(oldText ?? '').split('\n'), b = String(newText ?? '').split('\n');
  if (a.length > maxLines || b.length > maxLines) return { hunks: [], added: b.length, removed: a.length, tooLarge: true };
  // trim common prefix/suffix to keep the LCS table small
  let pre = 0; while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0; while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf), B = b.slice(pre, b.length - suf);
  const n = A.length, m = B.length;
  const ops = [];
  if (n * m > 4e6) { for (const l of A) ops.push(['-', l]); for (const l of B) ops.push(['+', l]); }
  else {
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { ops.push([' ', A[i]]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push(['-', A[i++]]);
      else ops.push(['+', B[j++]]);
    }
    while (i < n) ops.push(['-', A[i++]]);
    while (j < m) ops.push(['+', B[j++]]);
  }
  const full = [...a.slice(0, pre).map((l) => [' ', l]), ...ops, ...a.slice(a.length - suf).map((l) => [' ', l])];
  // group into hunks with context
  const hunks = []; let oldNo = 1, newNo = 1, cur = null, lastChange = -1e9;
  full.forEach((op, idx) => {
    const isChange = op[0] !== ' ';
    if (isChange) {
      if (!cur || idx - lastChange > context * 2) {
        cur = { oldStart: oldNo, newStart: newNo, lines: [] };
        const ctx = []; let o = oldNo, nn = newNo;
        for (let k = idx - 1; k >= 0 && ctx.length < context && full[k][0] === ' '; k--) { ctx.unshift(full[k]); o--; nn--; }
        cur.oldStart = o; cur.newStart = nn; cur.lines.push(...ctx); hunks.push(cur);
      }
      lastChange = idx;
    }
    if (cur && (isChange || idx - lastChange <= context)) cur.lines.push(op);
    if (op[0] !== '+') oldNo++;
    if (op[0] !== '-') newNo++;
  });
  let added = 0, removed = 0; for (const [t] of ops) { if (t === '+') added++; else if (t === '-') removed++; }
  return { hunks, added, removed };
}

function diffText(d, path = 'datei') {
  if (d.tooLarge) return `(Datei zu groß für Diff: +${d.added} / -${d.removed} Zeilen)`;
  const out = [`--- a/${path}`, `+++ b/${path}`];
  for (const h of d.hunks) {
    out.push(`@@ -${h.oldStart} +${h.newStart} @@`);
    for (const [t, l] of h.lines) out.push(t + l);
  }
  return out.join('\n');
}

module.exports = { unifiedDiff, diffText };
