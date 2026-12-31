// Gets the llama.cpp server for Windows (CPU + Vulkan) from the official GitHub release into vendor/llama.
// Both archives are pinned by SHA-256: anything else is rejected.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const TAG = 'b13876';
const FILES = [
  { name: `llama-${TAG}-bin-win-cpu-x64.zip`, sha256: 'f9ee04668118a060b0241e739dcd237df5a3deb3b9b4a1397f13be7da133c01e' },
  { name: `llama-${TAG}-bin-win-vulkan-x64.zip`, sha256: '227f3851200b9dd7a9e9e1be385020ffbcb04a3307a6787c0f1ff24924fa4a86' },
];
const out = path.resolve('vendor/llama'), tmp = path.resolve('vendor/tmp'); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true }); fs.mkdirSync(out, { recursive: true });
for (const f of FILES) {
  const res = await fetch(`https://github.com/ggml-org/llama.cpp/releases/download/${TAG}/${f.name}`); if (!res.ok) throw new Error(`${f.name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer()), sum = crypto.createHash('sha256').update(buf).digest('hex'); console.log(`${sum}  ${f.name}  ${(buf.length / 1e6).toFixed(1)} MB`);
  if (f.sha256 ? f.sha256 !== sum : !process.env.SOUL_ALLOW_UNPINNED) throw new Error(`${f.name}: Prüfsumme ${f.sha256 ? 'stimmt nicht' : 'fehlt in scripts/fetch-llama.mjs'}`);
  const zip = path.join(tmp, f.name), dir = path.join(tmp, f.name.replace('.zip', '')); fs.writeFileSync(zip, buf); fs.mkdirSync(dir); execFileSync(process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : 'unzip', process.platform === 'win32' ? ['-xf', zip, '-C', dir] : ['-q', zip, '-d', dir]);
  for (const e of fs.readdirSync(dir, { recursive: true })) { const n = path.basename(e); if (n === 'llama-server.exe' || /\.dll$/i.test(n) || /^LICENSE/i.test(n)) if (!fs.existsSync(path.join(out, n)) || /vulkan/i.test(n)) fs.copyFileSync(path.join(dir, e), path.join(out, n)); }
}
// Visual C++ runtime next to the server, so it also starts on a fresh Windows (Microsoft allows shipping these files with an app).
if (process.platform === 'win32') for (const n of ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll', 'msvcp140_1.dll', 'vcomp140.dll']) { const p = path.join('C:\\Windows\\System32', n); if (fs.existsSync(p) && !fs.existsSync(path.join(out, n))) fs.copyFileSync(p, path.join(out, n)); }
fs.rmSync(tmp, { recursive: true, force: true }); console.log(fs.readdirSync(out).join('  '));
