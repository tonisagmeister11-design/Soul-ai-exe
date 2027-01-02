'use strict';
// Local models work best with a short tool list. Soul starts with the core tools, adds packs that fit the
// request, and can load any other pack itself with load_tools.
const PACKS = {
  core: { label: 'Grundlagen', tools: ['load_tools', 'open', 'project_open', 'list_files', 'read_file', 'write_file', 'edit_file', 'run_command', 'web_search', 'web_read', 'todo_write', 'memory_save'] },
  code: { label: 'Programmieren: suchen, mehrfach bearbeiten, Git, Server starten, Vorschau testen', tools: ['glob_files', 'grep_search', 'multi_edit', 'show_preview', 'start_process', 'process_control', 'git', 'delete_path', 'file_versions'] },
  java: { label: 'Java und Minecraft: Lehrbuch, Mod oder Plugin anlegen, Klassen jeder Version nachschlagen, bauen, testen, auf neue Versionen umstellen', tools: ['java_project', 'minecraft_guide', 'java_api', 'minecraft_lookup', 'java_build', 'minecraft_upgrade', 'java_setup', 'pixel_image'] },
  play: { label: 'Minecraft für den Nutzer spielen: Figur steuern, abbauen, craften, bauen, kämpfen', tools: ['minecraft_play'] },
  launcher: { label: 'Minecraft einrichten: Launcher öffnen, Mods, Clients, Shader suchen, einbauen, tauschen, ausschalten, eigene Mod ins Spiel', tools: ['minecraft_launcher', 'minecraft_mods'] },
  build: { label: 'Programme bauen: Compiler installieren, EXE/JAR erstellen, EXE komprimieren, ZIP', tools: ['detect_toolchains', 'install_toolchain', 'build_executable', 'compress_exe', 'create_archive', 'extract_archive'] },
  pc: { label: 'PC bedienen: Bildschirm sehen, Maus, Tastatur, zeichnen, Fenster', tools: ['screen_look', 'mouse', 'keyboard', 'draw', 'window', 'system_info'] },
  browser: { label: 'Webseiten wie ein Mensch bedienen: öffnen, lesen, klicken, tippen, scrollen; Bilder suchen und speichern', tools: ['browser_open', 'browser_look', 'browser_click', 'browser_type', 'browser_scroll', 'browser_back', 'web_images'] },
  design3d: { label: '3D-Modelle per Code bauen, Blender', tools: ['model3d_code', 'model3d_get', 'blender_run_script'] },
  design: { label: 'Vektorgrafik, Logos, Projektpläne', tools: ['create_svg_design', 'create_blueprint', 'update_blueprint'] },
  agents: { label: 'Agenten im Hintergrund starten und steuern', tools: ['agents_start', 'agents_status', 'agent_message', 'agent_stop'] },
  models: { label: 'Eigene Modelle anlegen, Gehirn wechseln', tools: ['model_create', 'model_list', 'model_delete', 'switch_model'] },
  knowledge: { label: 'Eigenes Wissen: Ordner und Dokumente durchsuchbar machen, Erinnerungen', tools: ['knowledge_add', 'knowledge_search', 'memory_search', 'memory_forget', 'list_projects'] },
  skills: { label: 'Skills: Fachanleitungen für Spiele, 3D, Engines suchen, lesen, installieren', tools: ['skill_search', 'skill_read', 'skill_install'] },
  mail: { label: 'E-Mails lesen, suchen, schreiben, beantworten', tools: ['mail_list', 'mail_read', 'mail_send'] },
  plan: { label: 'Plan zur Freigabe vorlegen', hidden: true, tools: ['present_plan'] }, // only offered when the user switched on plan mode
};
const ORDER = Object.keys(PACKS);

const HINTS = [
  ['code', /\b(programmier|code|coden|skript|script|website|webseite|homepage|spiel(e|s)?\b|game|app\b|software|bug|fehler im|html|css|java|python|typescript|javascript|c\+\+|c#|rust|golang|kotlin|lua|php|ruby|swift|sql|react|unity|unreal|godot|roblox|minecraft|mod\b|plugin|datapack|server|git\b|repo|projekt|refactor|debug|teste? )/i],
  ['java', /(\bjava\b|minecraft|\bfabric\b|neoforge|\bforge\b|\bpaper\b|\bspigot\b|\bbukkit\b|\bmods?\b|gradle|\bplugin\b)/i],
  ['launcher', /(launcher|modrinth|curseforge|mod-?pack|\bclients?\b(?=.*(minecraft|mod))|(minecraft|mod).*\bclients?\b|lunar|badlion|optifine|\bsodium\b|shader-?pack|(textur|ressourcen|resource)-?pack|\b(mods?|clients?)\b.*\b(hinzu|install|einbau|rein|lade|pack|tausch|ersetz|ausschalt|einschalt|aktualisier|änder|modifizier)|\b(füge?|install\w*|lade?|tausch\w*|ersetz\w*|nimm|änder\w*|modifizier\w*)\b.*\b(mods?|clients?)\b)/i],
  ['build', /(\bexe\b|\.exe|exe-?datei|installer|kompilier|compil|\bjar\b|\bmsi\b|\bapk\b|verpack|komprimier|packen|entpack|\bzip\b|\bbau(e|en)\b.*(programm|app))/i],
  ['pc', /(\böffne|\bstarte?\b|paint|zeichne|\bmale?\b|\bmalen\b|desktop|bildschirm|screenshot|klick|maus|tastatur|tipp|fenster|word\b|excel|notepad|editor|explorer|einstellungen|programm (öffnen|starten)|mein(em|en)? (pc|computer)|spotify|discord|steam)/i],
  ['browser', /(youtube|browser|web-?seite|web-?site|homepage|internetseite|\.com|\.de\b|\.tv\b|kanal|google|amazon|twitch|instagram|tiktok|reddit|wikipedia|im internet|online|log ?in|video|(fotos?|bilde?r?n?)\b.*\b(von|aus|auf|such|hol|lad|speicher)|\b(such|hol|lad|speicher)\w*\b.*\b(fotos?|bilde?r?n?)\b)/i],
  ['design3d', /(\b3-?d\b|3d-|modellier|blender|\bglb\b|\bstl\b|\bobj\b|mesh|three\.?js|3d-?druck)/i],
  ['design', /(logo|icon|svg|grafik|poster|illustration|banner|bauplan|entwurf|design)/i],
  ['agents', /(agent|team|im hintergrund|parallel|gleichzeitig|alle \d+ minuten|regelmäßig|jede stunde)/i],
  ['models', /(eigenes? modell|neues modell|\b(erstell|mach|bau|leg|lösch|entfern|änder|wechsl)\w*\b.{0,40}\b(?<!3-?d[- ]?)modelle?\b|gehirn|wechsle? auf)/i],
  ['knowledge', /(erinner|weißt du noch|merk dir|gemerkt|wissen|durchsuch|dokumente|unterlagen|\bpdf|notizen|vergiss)/i],
  ['mail', /(\be-?mails?\b|\bmails?\b|\bemails?\b|\bpostfach|posteingang|\binbox\b|\bgmail\b|\bgmx\b|\bweb\.de\b|\boutlook\b|\bhotmail\b|newsletter|\bgemailt|\be-?mailen\b|\bmaile\b)/i],
  ['skills', /(skill|unity|unreal|godot|roblox|minecraft|blender|three\.?js|shader|gameplay|spiel(e|s)?\b|\b3-?d\b)/i],
];

// Always there in the main chat. The tool list stands at the very start of what the model reads: if it changed with the
// first request, everything Soul has read ahead of time would have to be read again (about a minute on a PC without graphics card).
const BASE = ['pc', 'browser', 'agents'];

const PROGRAMMING = new Set(['code', 'java', 'build', 'design', 'design3d', 'skills', 'models']);
/** Which packs a request needs. playing: Minecraft is being played in this conversation; then no programming tools distract the brain. */
function guessPacks(text, playing = false) { const t = String(text || ''), l = HINTS.filter(([, re]) => re.test(t)).map(([p]) => p); return require('./prompt').wantsPlay(t, playing) ? ['play', 'launcher', ...l.filter((p) => p !== 'launcher' && !PROGRAMMING.has(p))] : l; }
/** What is always there comes first, everything else is added behind it: the engine then keeps what it has already read. */
const SEQUENCE = ['core', ...BASE, ...ORDER.filter((p) => p !== 'core' && !BASE.includes(p))];
function toolNames(packs) { const set = new Set(); for (const p of SEQUENCE) if (p === 'core' || packs.has(p)) for (const t of PACKS[p].tools) set.add(t); return set; }
function packOf(tool) { return ORDER.find((p) => PACKS[p].tools.includes(tool)) || null; }
function packList(loaded) { return ORDER.filter((p) => p !== 'core' && !PACKS[p].hidden && !(loaded && loaded.has(p))).map((p) => `${p} (${PACKS[p].label})`).join('; '); }

module.exports = { PACKS, ORDER, BASE, guessPacks, toolNames, packOf, packList };
