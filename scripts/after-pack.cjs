// electron-builder afterPack hook: writes the SOUL icon and version info into "SOUL AI.exe"
// with resedit (pure JS) so the Windows build also works on Linux/macOS without Wine.
const fs = require('fs');
const path = require('path');

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const { load } = require('resedit/cjs');
  const ResEdit = await load();
  const exePath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const target = groups[0] || { id: 1, lang: 1033 };
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, target.id, target.lang, iconFile.icons.map((i) => i.data));
  const version = context.packager.appInfo.version.split('.').map(Number);
  const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = vis[0] || ResEdit.Resource.VersionInfo.createEmpty();
  vi.setFileVersion(version[0], version[1], version[2], 0, 1033);
  vi.setProductVersion(version[0], version[1], version[2], 0, 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    ProductName: 'SOUL AI', FileDescription: 'SOUL AI – persönlicher KI-Assistent', CompanyName: 'SOUL AI',
    InternalName: 'SOUL AI', OriginalFilename: 'SOUL AI.exe', LegalCopyright: '© SOUL AI',
  });
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log('  • SOUL icon + version info written to', path.basename(exePath));
};
