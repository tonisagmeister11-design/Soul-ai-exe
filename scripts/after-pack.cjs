// electron-builder afterPack hook: writes icon and version info into Soul.exe (resedit, pure JS) and checks that the
// parts Soul cannot work without are really inside the package.
const fs = require('fs');
const path = require('path');

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const res = path.join(context.appOutDir, 'resources'), need = ['llama/llama-server.exe', 'skills/index.json', 'app.asar', 'app.asar.unpacked/src/main/helpers/pc-helper.ps1', 'app.asar.unpacked/src/main/voice-worker.js', 'app.asar.unpacked/node_modules/sherpa-onnx-win-x64'];
  for (const n of need) if (!fs.existsSync(path.join(res, n))) throw new Error('Im Paket fehlt: ' + n);
  const voice = path.join(res, 'app.asar.unpacked/node_modules/sherpa-onnx-win-x64'); for (const n of fs.readdirSync(path.join(res, 'llama'))) if (/^(vcruntime|msvcp)/i.test(n) && !fs.existsSync(path.join(voice, n))) fs.copyFileSync(path.join(res, 'llama', n), path.join(voice, n));
  const { load } = require('resedit/cjs'); const R = await load(); const file = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const exe = R.NtExecutable.from(fs.readFileSync(file), { ignoreCert: true }), rs = R.NtExecutableResource.from(exe), icon = R.Data.IconFile.from(fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.ico')));
  const g = R.Resource.IconGroupEntry.fromEntries(rs.entries)[0] || { id: 1, lang: 1033 }; R.Resource.IconGroupEntry.replaceIconsForResource(rs.entries, g.id, g.lang, icon.icons.map((i) => i.data));
  const v = context.packager.appInfo.version.split('.').map(Number), vi = R.Resource.VersionInfo.fromEntries(rs.entries)[0] || R.Resource.VersionInfo.createEmpty(); vi.setFileVersion(v[0], v[1], v[2], 0, 1033); vi.setProductVersion(v[0], v[1], v[2], 0, 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: 'Soul', FileDescription: 'Soul', CompanyName: 'Soul', InternalName: 'Soul', OriginalFilename: 'Soul.exe', LegalCopyright: '© Soul' }); vi.outputToResourceEntries(rs.entries); rs.outputResource(exe); fs.writeFileSync(file, Buffer.from(exe.generate())); console.log('  • Icon und Versionsangaben geschrieben:', path.basename(file));
};
