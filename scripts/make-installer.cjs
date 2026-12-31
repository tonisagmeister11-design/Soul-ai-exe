// Builds release/Soul-<version>-Setup.exe from release/win-unpacked with NSIS (makensis).
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const root = path.resolve(__dirname, '..'), version = require('../package.json').version, src = path.join(root, 'release', 'win-unpacked'), short = version.replace(/\.0$/, '');
if (!fs.existsSync(path.join(src, 'Soul.exe'))) { console.error('release/win-unpacked fehlt, zuerst "npm run pack:win" ausführen.'); process.exit(1); }
// The uninstaller removes exactly what was installed, never a whole folder the user may have chosen.
const list = fs.readdirSync(src, { withFileTypes: true }).map((e) => (e.isDirectory() ? `RMDir /r "$INSTDIR\\${e.name}"` : `Delete "$INSTDIR\\${e.name}"`)); fs.writeFileSync(path.join(root, 'release', 'files.nsh'), '\ufeff!macro REMOVE_FILES\r\n' + list.join('\r\n') + '\r\n!macroend\r\n');
const out = path.join(root, 'release', `Soul-${short}-Setup.exe`), tries = process.platform === 'win32' ? ['makensis', 'C:\\Program Files (x86)\\NSIS\\makensis.exe', 'C:\\Program Files\\NSIS\\makensis.exe'] : ['makensis']; let err;
for (const exe of tries) try { execFileSync(exe, ['-V2', `-DVERSION=${version}`, `-DSHORT=${short}`, `-DSRCDIR=${src}`, `-DFILES=${path.join(root, 'release', 'files.nsh')}`, `-DOUTFILE=${out}`, 'installer.nsi'], { cwd: path.join(root, 'build'), stdio: 'inherit' }); console.log(`Installer: ${out} (${(fs.statSync(out).size / 1e6).toFixed(0)} MB)`); process.exit(0); } catch (e) { err = e; if (e.code !== 'ENOENT') break; }
console.error('makensis nicht gefunden oder fehlgeschlagen.', err && err.message); process.exit(1);
