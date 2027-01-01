// Renders the Windows icon and the installer pictures from Soul's logo (headless Chromium). build/icon.png is the original
// picture and is never written; below 64 pixels the logo fills the whole plate, otherwise it would be a speck in the taskbar.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-icon-')), big = path.join(root, 'build/icon.png');
const js = esbuild.buildSync({ entryPoints: [path.join(root, 'src/renderer/js/logo.js')], bundle: true, write: false, format: 'iife', globalName: 'Logo' }).outputFiles[0].text;
const font = fs.readFileSync(path.join(root, 'node_modules/@fontsource/unbounded/files/unbounded-latin-800-normal.woff2')).toString('base64');
const logo = (x, y, size, glow) => `<div class="l" data-glow="${glow ? 1 : ''}" style="left:${x - size / 2}px;top:${y - size / 2}px;width:${size}px;height:${size}px"></div>`;
const page = (w, h, body) => `<!doctype html><style>@font-face{font-family:U;font-weight:800;src:url(data:font/woff2;base64,${font})}body{margin:0;background:transparent}#c{position:relative;overflow:hidden;width:${w}px;height:${h}px}#c>*{position:absolute}.l svg{width:100%;height:100%;display:block}b{font:800 26px/1 U;letter-spacing:-.02em}</style><div id=c>${body}</div><script>${js};for(const e of document.querySelectorAll('.l'))e.innerHTML=Logo.svg({glow:!!e.dataset.glow,shine:false});document.fonts.load('800 26px U').then(()=>{window.ok=1})</script>`;
(async () => {
  const b = await chromium.launch(); const shot = async (w, h, body, file) => { const p = await b.newPage({ viewport: { width: w, height: h } }); await p.setContent(page(w, h, body)); await p.waitForFunction('window.ok'); await (await p.$('#c')).screenshot({ path: file, omitBackground: true }); await p.close(); };
  const files = []; for (const s of [256, 128, 64]) { const f = path.join(tmp, s + '.png'); execFileSync('convert', [big, '-filter', 'Lanczos', '-resize', `${s}x${s}`, f]); files.push(f); }
  for (const s of [48, 32, 24, 16]) { const f = path.join(tmp, s + '.png'); await shot(256, 256, `<div style="inset:0;border-radius:${s < 32 ? 44 : 52}px;background:radial-gradient(circle at 50% 46%,#6a3208,#2c1002 85%)"></div>` + logo(128, 128, s < 32 ? 246 : 226, false), f); execFileSync('convert', [f, '-filter', 'Lanczos', '-resize', `${s}x${s}`, '-modulate', s < 32 ? '128,108' : '112,104', f]); files.push(f); }
  execFileSync('convert', [...files, path.join(root, 'build/icon.ico')]);
  const bmp = async (w, h, body, name) => { const f = path.join(tmp, name + '.png'); await shot(w, h, body, f); execFileSync('convert', [f, '-background', 'black', '-flatten', '-type', 'TrueColor', 'BMP3:' + path.join(root, 'build', name + '.bmp')]); };
  await bmp(164, 314, '<div style="inset:0;background:radial-gradient(circle at 50% 38%,#2b1809,#070505 70%)"></div>' + logo(82, 118, 116, true) + '<b style="left:0;right:0;top:214px;text-align:center;color:#f4ede1">Soul</b>', 'installer-sidebar');
  await bmp(150, 57, '<div style="inset:0;background:#fff"></div>' + logo(44, 28.5, 44, false) + '<b style="left:72px;top:17px;font-size:22px;color:#140b06">Soul</b>', 'installer-header');
  await b.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log('Icon und Installerbilder geschrieben');
})();
