'use strict';
// Build files for Java programs, Minecraft mods (Fabric, NeoForge) and server plugins (Paper). Which versions belong together
// is looked up live. Only the frame is written here: what the mod does, the brain programs itself.
const fs = require('fs');
const path = require('path');
const { get } = require('./setup');

const GRADLE = { version: '9.9.4', sha256: 'b2e9488498a2495d12f499d55c9a16fc48b1961ef051d384e13276e333de9f9b' };
const num = (v) => v.split(/[.+-]/).map((x) => (/^\d+$/.test(x) ? +x : -1));
const cmp = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
const stable = (v) => !/alpha|beta|rc|pre|snapshot|-M\d/i.test(v);
async function maven(base, group, artifact, signal) { const x = await get(`${base}/${group.replace(/\./g, '/')}/${artifact}/maven-metadata.xml`, 'text', { signal }); return [...String(x || '').matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]); }
const plugin = (base, id, signal) => maven(base, id, id + '.gradle.plugin', signal);
const last = (l, ok = stable) => l.filter(ok).sort(cmp).pop() || l.sort(cmp).pop();

/** Mojang's own list: does the version exist, which Java does it need. */
async function minecraft(want, signal) {
  const m = await get('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json', 'json', { signal }), id = want || m.latest.release, v = m.versions.find((x) => x.id === id);
  if (!v) { const like = m.versions.filter((x) => x.type === 'release' && x.id.startsWith(String(want).split('.').slice(0, 2).join('.'))).map((x) => x.id).slice(0, 8); throw new Error(`Minecraft ${want} gibt es nicht. ${like.length ? 'Ähnlich: ' + like.join(', ') : 'Neueste Version: ' + m.latest.release}`); }
  const d = await get(v.url, 'json', { signal }); return { id, java: (d.javaVersion && d.javaVersion.majorVersion) || 8, latest: m.latest.release };
}
const FABRIC = 'https://maven.fabricmc.net', NEO = 'https://maven.neoforged.net/releases', PAPER = 'https://repo.papermc.io/repository/maven-public', PORTAL = 'https://plugins.gradle.org/m2', CENTRAL = 'https://repo1.maven.org/maven2';
const open = (mc) => cmp(mc, '26.1') >= 0; // since 26.1 the game comes with readable names

async function versions(kind, want, signal) {
  if (kind === 'programm') return { junit: last(await maven(CENTRAL, 'org.junit.jupiter', 'junit-jupiter', signal).catch(() => [])) || '6.1.3', java: 25 };
  if (kind === 'fabric') {
    const apis = await maven(FABRIC, 'net.fabricmc.fabric-api', 'fabric-api', signal); let mc = await minecraft(want, signal), waiting = ''; // a brand-new game comes out days before the Fabric API for it
    if (!want && !apis.some((v) => v.endsWith('+' + mc.id))) { const had = [...new Set(apis.map((v) => v.split('+')[1]).filter((x) => /^\d+(\.\d+)+$/.test(x || '')))].sort(cmp).pop(); waiting = mc.id; mc = await minecraft(had, signal); }
    const id = open(mc.id) ? 'net.fabricmc.fabric-loom' : 'net.fabricmc.fabric-loom-remap'; const [loaders, looms] = await Promise.all([get(`https://meta.fabricmc.net/v2/versions/loader/${mc.id}`, 'json', { signal }), plugin(FABRIC, id, signal)]);
    if (!loaders || !loaders.length) throw new Error(`Fabric gibt es für Minecraft ${mc.id} nicht.`); const api = last(apis.filter((v) => v.endsWith('+' + mc.id)), () => true); if (!api) throw new Error(`Die Fabric API gibt es für Minecraft ${mc.id} noch nicht.`); return { mc: mc.id, java: mc.java, loader: (loaders.find((l) => l.loader.stable) || loaders[0]).loader.version, plugin: id, loom: last(looms), api, ...(waiting ? { waiting } : {}) };
  }
  if (kind === 'neoforge') {
    const all = await maven(NEO, 'net.neoforged', 'neoforge', signal), line = (v) => { const p = v.split('-')[0].split('.'); return p.length >= 4 ? (p[2] === '0' ? p.slice(0, 2) : p.slice(0, 3)).join('.') : `1.${p[0]}${p[1] === '0' ? '' : '.' + p[1]}`; }, known = all.filter((v) => !/alpha|snapshot|pre|rc|craftmine/i.test(v)), mcs = [...new Set(known.map(line))].sort(cmp);
    const id = want || mcs[mcs.length - 1], mine = known.filter((v) => line(v) === id); if (!mine.length) throw new Error(`NeoForge gibt es für Minecraft ${id} nicht. Verfügbar: ${mcs.slice(-8).join(', ')}`); const mc = await minecraft(id, signal); return { mc: id, java: mc.java, neo: last(mine), dev: last(await plugin(NEO, 'net.neoforged.moddev', signal)), ...(!want && cmp(mc.latest, id) > 0 ? { waiting: mc.latest } : {}) };
  }
  const p = await get('https://fill.papermc.io/v3/projects/paper', 'json', { signal }), mcs = Object.values(p.versions).flat().filter((v) => !/-(rc|pre)/.test(v)).sort(cmp), id = want || mcs[mcs.length - 1]; if (!mcs.includes(id)) throw new Error(`Paper gibt es für Minecraft ${id} nicht. Verfügbar: ${mcs.slice(-8).join(', ')}`);
  const [mc, apis, run] = await Promise.all([minecraft(id, signal), maven(PAPER, 'io.papermc.paper', 'paper-api', signal), plugin(PORTAL, 'xyz.jpenilla.run-paper', signal).catch(() => [])]), build = apis.filter((v) => v.startsWith(id + '.build.')), n = (v) => +(/build\.(\d+)/.exec(v) || [])[1]; const api = build.sort((a, b) => n(a) - n(b)).pop() || apis.find((v) => v === id + '-R0.1-SNAPSHOT'); if (!api) throw new Error(`Die Paper-API gibt es für Minecraft ${id} nicht.`); return { mc: id, java: mc.java, api, run: last(run), ...(!want && cmp(mc.latest, id) > 0 ? { waiting: mc.latest } : {}) };
}

const pascal = (s) => s.replace(/[^A-Za-z0-9]+/g, ' ').trim().split(/\s+/).map((w) => w[0].toUpperCase() + w.slice(1)).join('').replace(/^\d+/, '') || 'Projekt';
const plain = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const KEYWORDS = new Set('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static super switch synchronized this throw throws transient try void volatile while true false null'.split(' '));
function names({ name, mod_id, pkg }) {
  const id = (mod_id || plain(name).replace(/[^a-z0-9]+/g, '_')).replace(/^[^a-z]+|_+$/g, '').slice(0, 60); if (!/^[a-z][a-z0-9_]{1,63}$/.test(id)) throw new Error('mod_id darf nur Kleinbuchstaben, Ziffern und _ haben und muss mit einem Buchstaben beginnen.');
  const p = pkg || 'de.' + id.replace(/_/g, ''); if (!/^[a-z][\w]*(\.[a-z][\w]*)*$/.test(p) || p.split('.').some((x) => KEYWORDS.has(x))) throw new Error(`Der Paketname ${p} geht in Java nicht. Beispiel: de.meinname.${id.replace(/_/g, '')}`); return { id, pkg: p, main: pascal(plain(name)) };
}
const IGNORE = '.gradle/\nbuild/\nout/\nrun/\nruns/\nbin/\n.idea/\n.vscode/\n*.iml\n.soul/\n';
// English messages: that way errors look the same on every PC and can be looked up.
const PROPS = 'org.gradle.jvmargs=-Xmx2G -Dfile.encoding=UTF-8 -Duser.language=en\norg.gradle.parallel=true\n';
const compile = (java) => `tasks.withType(JavaCompile).configureEach {\n\toptions.encoding = 'UTF-8'\n\toptions.release = ${java}\n}\n`;
const q = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** All files of the frame as { path: content }, plus notes for the brain. */
function files(kind, v, o) {
  const { id, pkg, main } = o.names, title = o.name, desc = o.description || '', dir = `src/main/java/${pkg.replace(/\./g, '/')}`, f = { '.gitignore': IGNORE, 'settings.gradle': '', 'gradle.properties': PROPS }, notes = [];
  const wrapper = `distributionBase=GRADLE_USER_HOME\ndistributionPath=wrapper/dists\ndistributionSha256Sum=${GRADLE.sha256}\ndistributionUrl=https\\://services.gradle.org/distributions/gradle-${GRADLE.version}-bin.zip\nnetworkTimeout=30000\nvalidateDistributionUrl=true\nzipStoreBase=GRADLE_USER_HOME\nzipStorePath=wrapper/dists\n`; f['gradle/wrapper/gradle-wrapper.properties'] = wrapper;
  if (kind === 'programm') {
    f['settings.gradle'] = `rootProject.name = '${q(id)}'\n`;
    f['build.gradle'] = `plugins {\n\tid 'application'\n}\n\ngroup = '${pkg}'\nversion = '1.0.0'\n\nrepositories {\n\tmavenCentral()\n}\n\ndependencies {\n\ttestImplementation 'org.junit.jupiter:junit-jupiter:${v.junit}'\n\ttestRuntimeOnly 'org.junit.platform:junit-platform-launcher'\n}\n\napplication {\n\tmainClass = '${pkg}.Main'\n}\n\n${compile(v.java)}\njar {\n\tmanifest { attributes 'Main-Class': '${pkg}.Main' }\n}\n\ntasks.named('run') {\n\tstandardInput = System.in\n}\n\ntasks.named('test') {\n\tuseJUnitPlatform()\n}\n`;
    f[`${dir}/Main.java`] = `package ${pkg};\n\npublic class Main {\n\tpublic static void main(String[] args) {\n\t}\n}\n`; notes.push(`Einstieg: ${dir}/Main.java, Tests nach src/test/java.`);
  } else if (kind === 'fabric') {
    const mapped = v.plugin.endsWith('remap'), impl = mapped ? 'modImplementation' : 'implementation';
    f['settings.gradle'] = `pluginManagement {\n\trepositories {\n\t\tmaven { name = 'Fabric'; url = '${FABRIC}/' }\n\t\tmavenCentral()\n\t\tgradlePluginPortal()\n\t}\n}\n\nrootProject.name = '${id}'\n`; f['gradle.properties'] += `\nminecraft_version=${v.mc}\nloader_version=${v.loader}\nfabric_api_version=${v.api}\nmod_version=1.0.0\n`;
    f['build.gradle'] = `plugins {\n\tid '${v.plugin}' version '${v.loom}'\n}\n\nversion = project.mod_version\ngroup = '${pkg}'\n\ndependencies {\n\tminecraft "com.mojang:minecraft:\${project.minecraft_version}"\n${mapped ? '\tmappings loom.officialMojangMappings()\n' : ''}\t${impl} "net.fabricmc:fabric-loader:\${project.loader_version}"\n\t${impl} "net.fabricmc.fabric-api:fabric-api:\${project.fabric_api_version}"\n}\n\nprocessResources {\n\tinputs.property 'version', project.version\n\tfilesMatching('fabric.mod.json') { expand 'version': project.version }\n}\n\n${compile(v.java)}`;
    f['src/main/resources/fabric.mod.json'] = JSON.stringify({ schemaVersion: 1, id, version: '${version}', name: title, description: desc, environment: '*', entrypoints: { main: [`${pkg}.${main}`] }, depends: { fabricloader: '>=' + v.loader, minecraft: '~' + v.mc, java: '>=' + v.java, 'fabric-api': '*' } }, null, 2) + '\n';
    f[`${dir}/${main}.java`] = `package ${pkg};\n\nimport net.fabricmc.api.ModInitializer;\nimport org.slf4j.Logger;\nimport org.slf4j.LoggerFactory;\n\npublic class ${main} implements ModInitializer {\n\tpublic static final String MOD_ID = "${id}";\n\tpublic static final Logger LOGGER = LoggerFactory.getLogger(MOD_ID);\n\n\t@Override\n\tpublic void onInitialize() {\n\t\tLOGGER.info("${id} geladen");\n\t}\n}\n`;
    notes.push(`Einstieg: ${dir}/${main}.java. Code nur für den Spieler (Tasten, Anzeigen, Modelle) braucht eine eigene Klasse mit ClientModInitializer, eingetragen in fabric.mod.json unter entrypoints.client.`);
  } else if (kind === 'neoforge') {
    f['settings.gradle'] = `pluginManagement {\n\trepositories {\n\t\tgradlePluginPortal()\n\t\tmaven { url = '${NEO}' }\n\t}\n}\n\nrootProject.name = '${id}'\n`; f['gradle.properties'] += `\nminecraft_version=${v.mc}\nneo_version=${v.neo}\nmod_version=1.0.0\n`;
    f['build.gradle'] = `plugins {\n\tid 'java-library'\n\tid 'net.neoforged.moddev' version '${v.dev}'\n}\n\nversion = project.mod_version\ngroup = '${pkg}'\nbase { archivesName = '${id}' }\n\nneoForge {\n\tversion = project.neo_version\n\truns {\n\t\tclient { client() }\n\t\tserver { server(); programArgument '--nogui' }\n\t}\n\tmods {\n\t\t${id} { sourceSet(sourceSets.main) }\n\t}\n}\n\nprocessResources {\n\tinputs.property 'version', project.version\n\tfilesMatching('META-INF/neoforge.mods.toml') { expand 'version': project.version }\n}\n\n${compile(v.java)}`;
    const s = (x) => JSON.stringify(String(x)); f['src/main/resources/META-INF/neoforge.mods.toml'] = `license="All Rights Reserved"\n\n[[mods]]\nmodId="${id}"\nversion="\${version}"\ndisplayName=${s(title)}\ndescription=${s(desc)}\n\n[[dependencies.${id}]]\nmodId="neoforge"\ntype="required"\nversionRange="[${v.neo},)"\nordering="NONE"\nside="BOTH"\n\n[[dependencies.${id}]]\nmodId="minecraft"\ntype="required"\nversionRange="[${v.mc}]"\nordering="NONE"\nside="BOTH"\n`;
    f[`${dir}/${main}.java`] = `package ${pkg};\n\nimport com.mojang.logging.LogUtils;\nimport net.neoforged.bus.api.IEventBus;\nimport net.neoforged.fml.ModContainer;\nimport net.neoforged.fml.common.Mod;\nimport org.slf4j.Logger;\n\n@Mod(${main}.MOD_ID)\npublic class ${main} {\n\tpublic static final String MOD_ID = "${id}";\n\tpublic static final Logger LOGGER = LogUtils.getLogger();\n\n\tpublic ${main}(IEventBus modBus, ModContainer container) {\n\t\tLOGGER.info("${id} geladen");\n\t}\n}\n`;
    notes.push(`Einstieg: ${dir}/${main}.java. Registrieren mit DeferredRegister am modBus, Spielereignisse über NeoForge.EVENT_BUS.`);
  } else {
    f['settings.gradle'] = `rootProject.name = '${id}'\n`; f['gradle.properties'] += `\nminecraft_version=${v.mc}\n`;
    f['build.gradle'] = `plugins {\n\tid 'java'\n${v.run ? `\tid 'xyz.jpenilla.run-paper' version '${v.run}'\n` : ''}}\n\nversion = '1.0.0'\ngroup = '${pkg}'\n\nrepositories {\n\tmavenCentral()\n\tmaven { url = '${PAPER}/' }\n}\n\ndependencies {\n\tcompileOnly 'io.papermc.paper:paper-api:${v.api}'\n}\n\nprocessResources {\n\tinputs.property 'version', project.version\n\tfilesMatching('plugin.yml') { expand 'version': project.version }\n}\n${v.run ? `\nrunServer {\n\tminecraftVersion(project.minecraft_version)\n}\n` : ''}\n${compile(v.java)}`;
    f['src/main/resources/plugin.yml'] = `name: ${main}\nversion: '\${version}'\nmain: ${pkg}.${main}\ndescription: ${JSON.stringify(desc)}\napi-version: '${v.mc.split('.').slice(0, 2).join('.')}'\n`;
    f[`${dir}/${main}.java`] = `package ${pkg};\n\nimport org.bukkit.plugin.java.JavaPlugin;\n\npublic final class ${main} extends JavaPlugin {\n\t@Override\n\tpublic void onEnable() {\n\t}\n\n\t@Override\n\tpublic void onDisable() {\n\t}\n}\n`;
    notes.push(`Einstieg: ${dir}/${main}.java. Befehle müssen in plugin.yml stehen oder über den LifecycleEventManager angemeldet werden.`);
  }
  if (kind === 'fabric' || kind === 'neoforge') notes.push(`Inhalte liegen in src/main/resources: assets/${id}/lang/en_us.json und de_de.json, assets/${id}/textures/item|block/*.png (16x16, malst du mit pixel_image), assets/${id}/models/…, ${open(v.mc) || cmp(v.mc, '1.21.4') >= 0 ? `assets/${id}/items/<name>.json (Pflicht für jeden Gegenstand und jeden Block), ` : ''}assets/${id}/blockstates/<block>.json, data/${id}/recipe/*.json, data/${id}/loot_table/blocks/<block>.json.`, `Namen: ${open(v.mc) ? 'Das Spiel ist unverschleiert, es gelten Mojangs Namen (Identifier, Level, Player, Component).' : 'Es gelten Mojangs Namen (Level, Player, Component), nicht die von Yarn.'}`);
  // where to look, no finished code: signatures come from java_api
  const game = 'Gegenstand: Item.Properties (setId ist Pflicht, sword, pickaxe, humanoidArmor, food, durability), ToolMaterial, ArmorMaterial. Treffer: Item.hurtEnemy. Rechtsklick: Item.use, Item.useOn. Block: BlockBehaviour.Properties (setId ist Pflicht), BlockItem. Gegner anzünden: Entity.igniteForSeconds. Tränke: MobEffectInstance, MobEffects. Partikel: ServerLevel.sendParticles. Schlüssel: ResourceKey.create, Registries, Identifier.fromNamespaceAndPath';
  if (kind === 'fabric' && open(v.mc)) notes.push(`Zum Nachschlagen mit java_api: ${game}. Anmelden: Registry.register mit BuiltInRegistries. Kreativmenü: CreativeModeTabEvents. Befehle: CommandRegistrationCallback. Ereignisse: ServerLivingEntityEvents, ServerTickEvents, LootTableEvents. Weltgenerierung: BiomeModifications. Tasten: KeyMappingHelper.`);
  if (kind === 'neoforge' && open(v.mc)) notes.push(`Zum Nachschlagen mit java_api: ${game}. Anmelden: DeferredRegister.Items.registerItem, DeferredRegister.Blocks. Kreativmenü: BuildCreativeModeTabContentsEvent. Befehle: RegisterCommandsEvent. Ereignisse: LivingIncomingDamageEvent, LivingDeathEvent. Werte neuer Wesen: EntityAttributeCreationEvent.`);
  if (kind === 'paper') notes.push('Zum Nachschlagen mit java_api: EntityDamageByEntityEvent, PlayerInteractEvent, Entity.setFireTicks, ItemMeta, PersistentDataContainer (eigene Gegenstände wiedererkennen), BukkitScheduler.runTaskTimer, BasicCommand, LifecycleEvents. Ereignisse brauchen einen Listener mit @EventHandler und registerEvents.');
  return { files: f, notes, entry: `${dir}/${kind === 'programm' ? 'Main' : main}.java` };
}
const LABEL = { programm: 'Java-Programm', fabric: 'Fabric-Mod', neoforge: 'NeoForge-Mod', paper: 'Paper-Plugin' };
const wrapperDir = () => [process.resourcesPath && path.join(process.resourcesPath, 'gradle-wrapper'), path.join(__dirname, '..', '..', '..', 'resources', 'gradle-wrapper')].find((d) => d && fs.existsSync(path.join(d, 'gradle-wrapper.jar')));
module.exports = { minecraft, versions, files, names, cmp, LABEL, GRADLE, wrapperDir, open };
