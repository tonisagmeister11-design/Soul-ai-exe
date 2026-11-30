// Builds release/SOUL-AI-Setup-<version>.exe from release/win-unpacked with NSIS (makensis).
// Works on Windows (NSIS installed) and Linux/macOS (apt/brew install nsis) – no Wine needed.
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const version = require('../package.json').version;
const src = path.resolve(__dirname, '..', 'release', 'win-unpacked');
if (!fs.existsSync(path.join(src, 'SOUL AI.exe'))) { console.error('release/win-unpacked fehlt – zuerst "electron-builder --win dir" ausführen.'); process.exit(1); }
const candidates = process.platform === 'win32'
  ? ['makensis', 'C:\\Program Files (x86)\\NSIS\\makensis.exe', 'C:\\Program Files\\NSIS\\makensis.exe']
  : ['makensis'];
let lastErr;
for (const exe of candidates) {
  try {
    execFileSync(exe, ['-V2', `-DVERSION=${version}`, `-DSRCDIR=${src}`, `-DOUTFILE=${path.resolve(__dirname, '..', 'release', `SOUL-AI-Setup-${version}.exe`)}`, 'installer.nsi'], { cwd: path.resolve(__dirname, '..', 'build'), stdio: 'inherit' });
    console.log(`Installer erstellt: release/SOUL-AI-Setup-${version}.exe`);
    process.exit(0);
  } catch (e) { lastErr = e; }
}
console.error('makensis nicht gefunden oder fehlgeschlagen. Bitte NSIS installieren (https://nsis.sourceforge.io).', lastErr && lastErr.message);
process.exit(1);
