// Builds the companion mod for every version of Minecraft it supports. node scripts/spieler.cjs [--check] [version …]
// Every build runs the tests against the real classes of that game. Without --check the finished JARs replace the ones in src/main/java/spieler/jars.
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');
const M = require('../src/main/minecraft/spieler'), { wrapperDir } = require('../src/main/java/project');
const args = process.argv.slice(2), check = args.includes('--check'), only = args.filter((a) => /^\d/.test(a)), extra = args.filter((a) => a.startsWith('--init=')).flatMap((a) => ['-I', a.slice(7)]); let bad = 0;
for (const b of M.BUILDS.filter((x) => !only.length || only.includes(x.mc))) {
  const dir = path.join(process.env.SPIELER_DIR || path.join(os.tmpdir(), 'soul-spieler'), b.mc), t = Date.now(); fs.rmSync(path.join(dir, 'build', 'libs'), { recursive: true, force: true }); M.project(dir, b, wrapperDir(), true);
  const win = process.platform === 'win32', r = spawnSync(win ? path.join(dir, 'gradlew.bat') : 'sh', [...(win ? [] : [path.join(dir, 'gradlew')]), ...extra, 'build', '--console=plain', '-q'], { cwd: dir, encoding: 'utf8', shell: win, maxBuffer: 5e7 });
  const jar = r.status ? null : fs.readdirSync(path.join(dir, 'build', 'libs')).find((f) => f.endsWith('.jar')); if (!jar) { bad++; console.log(`FEHLT  ${b.mc}\n${(r.stdout + r.stderr).slice(-4000)}`); continue; }
  if (!check) { fs.mkdirSync(path.dirname(M.file(b)), { recursive: true }); fs.copyFileSync(path.join(dir, 'build', 'libs', jar), M.file(b)); } console.log(`ok  ${b.mc}  ${((Date.now() - t) / 1000).toFixed(0)} s`);
}
process.exit(bad ? 1 : 0);
