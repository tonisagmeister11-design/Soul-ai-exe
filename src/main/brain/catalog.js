'use strict';
// Open-weight models Soul can run on this PC. Every file is pinned to a repository revision and a SHA-256,
// so a download is either exactly this file or it is rejected. No account, no key, no cloud.
const HF = 'https://huggingface.co';
const GB = 1e9;

const BASES = [
  {
    id: 'soul-mini', name: 'Soul Mini', engine: 'Qwen3.5 2B', license: 'Apache-2.0', nativeCtx: 262144, vision: true,
    note: 'Läuft fast überall. Gut für Fragen. Beim Bedienen von Programmen und beim Programmieren verläuft es sich oft, dafür besser ab Soul Basis.',
    repo: 'unsloth/Qwen3.5-2B-GGUF', rev: 'f6d5376be1edb4d416d56da11e5397a961aca8ae', needRam: 5, stars: 1,
    files: [
      { path: 'Qwen3.5-2B-UD-Q4_K_XL.gguf', size: 1339752704, sha256: '0af96165ea615bea39a04118d63f0b6d35908aea850ee4a51aa6151d851b8b35', role: 'model' },
      { path: 'mmproj-F16.gguf', size: 668227264, sha256: '7035e9cb8d7c6a9681d07eef9a364783e86ea4cd73faab2eabb4f43a101830c7', role: 'vision' },
    ],
  },
  {
    id: 'soul-basis', name: 'Soul Basis', engine: 'Qwen3.5 4B', license: 'Apache-2.0', nativeCtx: 262144, vision: true,
    note: 'Für PCs mit 8 bis 16 GB RAM ohne starke Grafikkarte.',
    repo: 'unsloth/Qwen3.5-4B-GGUF', rev: 'e87f176479d0855a907a41277aca2f8ee7a09523', needRam: 7, stars: 2,
    files: [
      { path: 'Qwen3.5-4B-UD-Q4_K_XL.gguf', size: 2912109728, sha256: 'b252c5610a42ca82d20fe2a12813e9d069eed89292907e26c783eeb0bc961bc7', role: 'model' },
      { path: 'mmproj-F16.gguf', size: 672423616, sha256: 'cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864', role: 'vision' },
    ],
  },
  {
    id: 'soul-plus', name: 'Soul Plus', engine: 'Qwen3.5 9B', license: 'Apache-2.0', nativeCtx: 262144, vision: true,
    note: 'Deutlich klüger. Ideal ab 8 GB Grafikspeicher oder 16 GB RAM.',
    repo: 'unsloth/Qwen3.5-9B-GGUF', rev: '3885219b6810b007914f3a7950a8d1b469d598a5', needRam: 11, stars: 3,
    files: [
      { path: 'Qwen3.5-9B-UD-Q4_K_XL.gguf', size: 5966095584, sha256: '6f5d30666c2d8ae16a306e616d95341dcf3cc46810df84d7e6f5a7d1e4c1b293', role: 'model' },
      { path: 'mmproj-F16.gguf', size: 918166080, sha256: 'f70dc3509053962b0d0d3ee8a7eacebf5d60aa560cad78254ae8698516ae029f', role: 'vision' },
    ],
  },
  {
    id: 'soul-ultra', name: 'Soul Ultra', engine: 'Qwen4 35B-A3B (3 Bit)', license: 'Apache-2.0', nativeCtx: 1000000, vision: true,
    note: 'Sehr stark bei Programmieren, 3D und langen Aufgaben. Ab 24 GB RAM, schnelle SSD empfohlen.',
    repo: 'unsloth/Qwen4-35B-A3B-GGUF', rev: 'e1bd2361e113c6445bcacb4f1f9c8b99e46a2dda', needRam: 21, stars: 4,
    files: [
      { path: 'UD-Q3_K_XL/Qwen4-35B-A3B-UD-Q3_K_XL-00001-of-00002.gguf', size: 19360743520, sha256: '00a6fed8ad4548162940ba7e112ab9150f416fd452da5b78394bfc043aa9b5be', role: 'model' },
      { path: 'UD-Q3_K_XL/Qwen4-35B-A3B-UD-Q3_K_XL-00002-of-00002.gguf', size: 11520258240, sha256: '419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4', role: 'part' },
      { path: 'mmproj-F16.gguf', size: 899283200, sha256: '3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6', role: 'vision' },
    ],
  },
  {
    id: 'soul-max', name: 'Soul Max', engine: 'Qwen4 35B-A3B (4 Bit)', license: 'Apache-2.0', nativeCtx: 1000000, vision: true,
    note: 'Das stärkste Gehirn in dieser Liste. Ab 32 GB RAM.',
    repo: 'unsloth/Qwen4-35B-A3B-GGUF', rev: 'e1bd2361e113c6445bcacb4f1f9c8b99e46a2dda', needRam: 29, stars: 5,
    files: [
      { path: 'UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf', size: 25096552544, sha256: 'a890a0e126b81d9718d67d35f848c6e92d63d25e34984d4d2d663cedb40fd9ce', role: 'model' },
      { path: 'UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf', size: 11520258240, sha256: '419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4', role: 'part' },
      { path: 'mmproj-F16.gguf', size: 899283200, sha256: '3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6', role: 'vision' },
    ],
  },
];

function get(id) { return BASES.find((b) => b.id === id) || null; }
function totalBytes(b) { return b.files.reduce((n, f) => n + f.size, 0); }
function fileUrl(b, f) { return `${HF}/${b.repo}/resolve/${b.rev}/${f.path.split('/').map(encodeURIComponent).join('/')}`; }

/**
 * Pick the strongest base this machine can run at a usable speed.
 * hw: { ramGB, vramGB } – vramGB counts dedicated GPU memory only (0 without a real GPU).
 */
function recommend(hw) {
  const ram = hw.ramGB || 0, vram = hw.vramGB || 0;
  if (ram >= 30) return 'soul-max';
  if (ram >= 23) return 'soul-ultra';
  if (vram >= 7 || (ram >= 15 && vram >= 5)) return 'soul-plus';
  if (ram >= 7.2) return 'soul-basis';
  return 'soul-mini';
}
function fits(b, hw) {
  const ram = hw.ramGB || 0, vram = hw.vramGB || 0;
  return ram + 0.6 >= b.needRam || ram + vram * 0.8 >= b.needRam + 2;
}

/** "nimm das stärkste", "Soul Plus", "qwen 9b" -> base id */
function resolve(query, hw) {
  const q = String(query || '').toLowerCase().trim();
  if (!q) return null;
  const direct = BASES.find((b) => b.id === q || b.name.toLowerCase() === q);
  if (direct) return direct.id;
  if (/(stärkst|klügst|schlau|beste|maximal|most)/.test(q)) { const ok = BASES.filter((b) => !hw || fits(b, hw)); return (ok[ok.length - 1] || BASES[0]).id; }
  if (/(schnellst|kleinst|leichtest|sparsam)/.test(q)) return BASES[0].id;
  const word = BASES.find((b) => new RegExp('(^|\\W)' + b.name.split(' ')[1].toLowerCase() + '($|\\W)').test(q));
  if (word) return word.id;
  const size = /(\d+)\s*b\b/.exec(q);
  if (size) { const hit = BASES.find((b) => new RegExp('\\b' + size[1] + 'B').test(b.engine)); if (hit) return hit.id; }
  return null;
}

module.exports = { BASES, get, totalBytes, fileUrl, recommend, fits, resolve, GB };
