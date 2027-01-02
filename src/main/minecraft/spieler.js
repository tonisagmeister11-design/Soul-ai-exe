'use strict';
// The companion mod "Soul Spieler": which finished JAR fits which game, and building one on this PC for a game newer than Soul.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('../java/launcher');

const HOME = path.join(__dirname, '..', 'java', 'spieler'), JARS = path.join(HOME, 'jars'), ID = 'soul_spieler', LOADER = '0.20.1', LOOM = '1.20.2';
const BUILDS = [
  { mc: '26.4.1', folder: 'mc26,mc263', javac: 25, range: '>=26.3 <26.5' }, { mc: '26.2', folder: 'mc26,mc262', javac: 25, range: '~26.2' }, { mc: '26.1', folder: 'mc26,mc261', javac: 25, range: '~26.1' },
  { mc: '1.21.1', folder: 'mc1,mc1211', javac: 21, range: '>=1.21 <=1.21.1', mapped: true }, { mc: '1.20.1', folder: 'mc1,mc1201', javac: 17, range: '>=1.20 <=1.20.1', mapped: true },
];
const KNOWN = '1.20 bis 1.20.1, 1.21 bis 1.21.1 und ab 26.1', file = (b) => path.join(JARS, `soul-spieler-${b.mc}.jar`), newer = (mc) => require('../java/project').cmp(mc, '26.5') >= 0;
const forGame = (mc) => BUILDS.find((b) => L.fits(b.range, mc) === true && fs.existsSync(file(b))) || null, can = (mc) => !!mc && (!!forGame(mc) || newer(mc));

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
/** The same sum as in build.gradle: a JAR that no longer belongs to the source is noticed by the tests. */
function sourceSum(folder) { const h = crypto.createHash('sha256'); for (const f of ['main', ...folder.split(',')].sort().flatMap((d) => walk(path.join(HOME, 'src', d))).sort((a, b) => (a.replace(/\\/g, '/') < b.replace(/\\/g, '/') ? -1 : 1))) h.update(fs.readFileSync(f, 'utf8').replace(/\r/g, '')); return h.digest('hex'); }

/** Lays out the project. Everything is copied by hand, because inside the finished program the source lies in an archive. */
function project(dir, b, wrapper, tests = false) {
  fs.rmSync(path.join(dir, 'src'), { recursive: true, force: true }); for (const f of [...walk(path.join(HOME, 'src')).filter((x) => tests || !/[\\/]src[\\/]test/.test(x.slice(HOME.length))), path.join(HOME, 'build.gradle'), path.join(HOME, 'settings.gradle')]) { const t = path.join(dir, path.relative(HOME, f)); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, fs.readFileSync(f)); }
  fs.mkdirSync(path.join(dir, 'gradle', 'wrapper'), { recursive: true }); for (const [f, t] of [['gradlew', 'gradlew'], ['gradlew.bat', 'gradlew.bat'], ['gradle-wrapper.jar', 'gradle/wrapper/gradle-wrapper.jar']]) fs.writeFileSync(path.join(dir, t), fs.readFileSync(path.join(wrapper, f))); fs.writeFileSync(path.join(dir, 'gradle/wrapper/gradle-wrapper.properties'), require('../java/project').WRAPPER); try { fs.chmodSync(path.join(dir, 'gradlew'), 0o755); } catch { /* Windows */ }
  fs.writeFileSync(path.join(dir, 'gradle.properties'), Object.entries({ 'org.gradle.jvmargs': '-Xmx2G -Dfile.encoding=UTF-8', mc: b.mc, loader: b.loader || LOADER, loomVersion: b.loom || LOOM, folder: b.folder, javac: b.javac, range: b.range, ...(b.mapped ? { mapped: 'true' } : {}) }).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
}

/** A game newer than this Soul: the newest source is built against it. When the game has changed too much, this fails honestly. */
async function build(ctx, mc) {
  const P = require('../java/project'), S = require('../java/setup'), { gradle, trouble } = require('../tools/java'), v = await P.versions('fabric', mc, ctx.signal), dir = path.join(ctx.tools, 'spieler', mc), jdk = await S.ensureJdk(ctx, Math.max(25, v.java || 25)), b = { ...BUILDS[0], mc, javac: v.java || 25, range: '~' + mc, loader: v.loader, loom: v.loom };
  project(dir, b, P.wrapperDir()); const r = await gradle(ctx, { dir }, jdk, ['assemble'], { label: `Soul Spieler für Minecraft ${mc} bauen` }), out = path.join(dir, 'build', 'libs'), jar = r.code ? null : fs.readdirSync(out).find((f) => f.endsWith('.jar')); if (jar) return path.join(out, jar);
  throw new Error(`Minecraft ${mc} ist neuer als diese Soul-Version, und der Mitspieler lässt sich dafür noch nicht bauen:\n${trouble(r.output).slice(0, 1500)}\nNimm solange ein Profil für ${BUILDS[0].mc} (minecraft_launcher, action setup).`);
}
/** The finished JAR for this game, built here if need be. */
async function jarFor(ctx, mc) { const b = forGame(mc); if (b) return file(b); if (newer(mc)) return build(ctx, mc); throw new Error(`Für Minecraft ${mc} gibt es den Mitspieler nicht. Er läuft mit ${KNOWN}.`); }

module.exports = { ID, HOME, BUILDS, KNOWN, can, file, sourceSum, project, jarFor, forGame };
