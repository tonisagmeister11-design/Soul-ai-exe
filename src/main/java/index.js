'use strict';
// Every class a Java project can really use, taken from the jar files it is compiled against.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { readZip } = require('../zip');
const { parseClass, visible, line, head, short } = require('./classfile');

/** Names other Minecraft guides and mappings use. Only shown if the class on the right really exists in the project. */
const ALSO = { World: 'Level', ServerWorld: 'ServerLevel', ClientWorld: 'ClientLevel', PlayerEntity: 'Player', ServerPlayerEntity: 'ServerPlayer', Text: 'Component', ActionResult: 'InteractionResult', TypedActionResult: 'InteractionResult', Registries: 'BuiltInRegistries', RegistryKey: 'ResourceKey', RegistryKeys: 'Registries', MatrixStack: 'PoseStack', MinecraftClient: 'Minecraft', ItemGroup: 'CreativeModeTab', ItemGroups: 'CreativeModeTabs', Hand: 'InteractionHand', StatusEffect: 'MobEffect', StatusEffects: 'MobEffects', StatusEffectInstance: 'MobEffectInstance', AbstractBlock: 'BlockBehaviour', NbtCompound: 'CompoundTag', DrawContext: 'GuiGraphics', KeyBinding: 'KeyMapping', EntityAttributes: 'Attributes', HostileEntity: 'Monster', PathAwareEntity: 'PathfinderMob', MobEntity: 'Mob', Vec3d: 'Vec3', Box: 'AABB', ItemPlacementContext: 'BlockPlaceContext', ItemUsageContext: 'UseOnContext', ServerCommandSource: 'CommandSourceStack', CommandManager: 'Commands', Formatting: 'ChatFormatting', ScreenHandler: 'AbstractContainerMenu', HandledScreen: 'AbstractContainerScreen', PlayerInventory: 'Inventory', ResourceLocation: 'Identifier', Identifier: 'ResourceLocation', SwordItem: 'ToolMaterial', Settings: 'Item.Properties', FabricItemSettings: 'Item.Properties', FabricBlockSettings: 'BlockBehaviour.Properties', ItemGroupEvents: 'CreativeModeTabEvents', FabricItemGroup: 'FabricCreativeModeTab', KeyBindingHelper: 'KeyMappingHelper', ServerWorldEvents: 'ServerLevelEvents', FabricEntityTypeBuilder: 'EntityType.Builder', HudRenderCallback: 'HudElementRegistry', GuiGraphics: 'GuiGraphicsExtractor', PickaxeItem: 'Item.Properties', ArmorItem: 'Item.Properties', Tier: 'ToolMaterial', Tiers: 'ToolMaterial', ToolMaterials: 'ToolMaterial', FoodComponent: 'FoodProperties', EntityModelLayerRegistry: 'ModelLayerRegistry', BuiltinItemRendererRegistry: 'SpecialModelRenderer', Material: 'BlockBehaviour.Properties' };

/** The same for methods: what older guides call it, and today's names. */
const WAS = { setFire: ['igniteForSeconds', 'igniteForTicks'], setOnFire: ['igniteForSeconds', 'igniteForTicks'], setOnFireFor: ['igniteForSeconds'], setSecondsOnFire: ['igniteForSeconds'], setFireTicks: ['setRemainingFireTicks', 'igniteForTicks'], postHit: ['hurtEnemy', 'postHurtEnemy'], onHit: ['hurtEnemy'], hitEntity: ['hurtEnemy'], damage: ['hurtServer', 'hurt'], spawnParticles: ['sendParticles'], getWorld: ['level'], isClient: ['isClientSide'], getStackInHand: ['getItemInHand'], getEquippedStack: ['getItemBySlot'], addStatusEffect: ['addEffect'], hasStatusEffect: ['hasEffect'], removeStatusEffect: ['removeEffect'], sendMessage: ['sendSystemMessage', 'sendOverlayMessage', 'displayClientMessage'], setBlockState: ['setBlock', 'setBlockAndUpdate'], spawnEntity: ['addFreshEntity'], dropStack: ['spawnAtLocation', 'popResource'], onUse: ['useWithoutItem', 'useItemOn'], useOnBlock: ['useOn'], useOnEntity: ['interactLivingEntity'], onPlaced: ['setPlacedBy'], onBreak: ['playerWillDestroy'], onSteppedOn: ['stepOn'], randomTick: ['randomTick'], scheduledTick: ['tick'], getDefaultState: ['defaultBlockState'], appendProperties: ['createBlockStateDefinition'], getBlockPos: ['blockPosition'], getPos: ['position'], getVelocity: ['getDeltaMovement'], setVelocity: ['setDeltaMovement'], addVelocity: ['push'], getServerWorld: ['level'], maxCount: ['stacksTo'], maxDamage: ['durability'], decrement: ['shrink'], increment: ['grow'], getHealth: ['getHealth'], appendTooltip: ['appendHoverText'], inventoryTick: ['inventoryTick'], literal: ['literal'], getRotationVec: ['getViewVector'], createExplosion: ['explode'], strikeLightning: ['LIGHTNING_BOLT'], giveItemStack: ['addItem'], insertStack: ['add'] };

function near(a, b) { // edit distance, small words only
  a = a.toLowerCase(); b = b.toLowerCase(); if (Math.abs(a.length - b.length) > 4) return 9; let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[b.length];
}
const bare = (s) => s.toLowerCase().replace(/_/g, ''); // FireAspect and FIRE_ASPECT are the same wish
const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s_]+/).filter((w) => w.length > 2);

class ClassIndex {
  constructor(jars) { this.jars = jars; this.byName = new Map(); this.bySimple = new Map(); this.cache = new Map(); this.members = null; }
  static async load(jars) {
    const ix = new ClassIndex(jars);
    for (const j of jars) { let es; try { const st = await fsp.stat(j); es = st.isDirectory() ? [] : readZip(await fsp.readFile(j)); } catch { continue; } for (const e of es) { if (!e.name.endsWith('.class') || /(^|\/)(module-info|package-info)\.class$|\$\d/.test(e.name) || e.name.startsWith('META-INF/')) continue; const full = e.name.slice(0, -6).replace(/\//g, '.'); if (ix.byName.has(full)) continue; ix.byName.set(full, { e, jar: j }); const s = full.slice(Math.max(full.lastIndexOf('.'), full.lastIndexOf('$')) + 1); if (!ix.bySimple.has(s)) ix.bySimple.set(s, []); ix.bySimple.get(s).push(full); } }
    return ix;
  }
  get size() { return this.byName.size; }
  parse(full) { if (this.cache.has(full)) return this.cache.get(full); const r = this.byName.get(full); let c = null; if (r) try { c = parseClass(r.e.read()); } catch {} this.cache.set(full, c); return c; }
  /** Names as written in code: "a.b.Outer.Inner", "Outer.Inner" or "Inner". */
  lookup(name) {
    name = name.replace(/\//g, '.').replace(/\.(class|java)$/, ''); if (this.byName.has(name)) return [name]; const parts = name.split('.'), last = parts[parts.length - 1].split('$').pop(), l = this.bySimple.get(last) || [];
    const want = name.replace(/\$/g, '.'); return l.filter((f) => { const d = f.replace(/\$/g, '.'); return d === want || d.endsWith('.' + want); });
  }
  // the game first, its client and generator classes a little later, inner classes behind real ones: "Block" is the block, not BiomeCache.Block
  rank(l) { const w = (f) => (/^net\.minecraft\./.test(f) ? (/^net\.minecraft\.(client|data|gametest|util\.datafix)\./.test(f) ? 0.3 : 0) : /^(net\.(fabricmc|neoforged|minecraftforge)|cpw\.mods|org\.bukkit|io\.papermc|com\.mojang)/.test(f) ? 1 : 2) + (/\.(impl|internal|mixin)\./.test(f) ? 4 : 0) + (f.includes('$') ? 0.5 : 0) + f.length / 1000; return [...l].sort((a, b) => w(a) - w(b)); }
  /** Exact name; classes of helper libraries only if nothing else has that name. */
  exact(name) { const l = this.rank(this.bySimple.get(name) || []), own = l.filter((f) => !/^(org\.(intellij|jetbrains|apache)|com\.sun|javax)\./.test(f)); return own.length ? own : l; }
  similar(name, max = 8) {
    const out = new Map(), low = name.toLowerCase(), ws = words(name); const also = (n) => (Object.hasOwn(ALSO, n) ? ALSO[n] : ''), a = also(name), alias = a && !this.lookup(a).length ? also(a) : a; if (alias) for (const f of this.rank(this.lookup(alias)).slice(0, 1)) out.set(f, -1);
    for (const [s, l] of this.bySimple) { const sl = s.toLowerCase(); let d; if (sl === low) d = 0; else if (sl.startsWith(low) || (low.startsWith(sl) && sl.length > 4 && sl.length >= low.length * 0.6)) d = 1 + Math.abs(sl.length - low.length) / 20; else if (sl.includes(low)) d = 2 + (sl.length - low.length) / 20; else { const n = near(name, s); if (n <= Math.max(1, Math.floor(name.length / 5))) d = 1 + n / 2; else if (ws.length > 1) { const sw = words(s), hit = ws.filter((w) => sw.includes(w)).length; if (hit >= 2 || (hit === ws.length)) d = 4 - hit + (sw.length - hit) * 0.3; } } if (d !== undefined) for (const f of l) if (!out.has(f)) out.set(f, d + (/\.(impl|internal|mixin)\./.test(f) ? 3 : 0) + (/^(net\.|org\.bukkit|io\.papermc|com\.mojang)/.test(f) ? 0 : 1)); }
    for (const f of [...out.keys()]) if (/^(org\.(intellij|jetbrains|apache|slf4j)|com\.sun|javax|it\.unimi)\./.test(f)) out.delete(f);
    return [...out].sort((a, b) => a[1] - b[1] || a[0].length - b[0].length).slice(0, max).map((x) => x[0]);
  }
  /** Own and inherited members, nearest first. */
  all(full, seen = new Set()) { const c = this.parse(full); if (!c || seen.has(full)) return []; seen.add(full); const out = [...c.fields, ...c.methods].filter(visible).map((m) => ({ m, c })); for (const p of [c.sup, ...c.ifs]) if (p && p !== 'java.lang.Object') out.push(...this.all(p, seen).filter((x) => x.m.name !== '<init>')); return out; }
  describe(full, { filter = '', max = 90 } = {}) {
    const c = this.parse(full); if (!c) return null; const f = filter.toLowerCase(), own = [...c.fields, ...c.methods].filter(visible), pick = (l) => l.filter((m) => !f || m.name.toLowerCase().includes(f) || (f === 'new' && m.name === '<init>'));
    const mine = pick(own), seen = new Set(own.map((m) => m.name + (m.desc || ''))), inh = []; for (const x of this.all(full)) { if (x.c === c || x.m.name === '<init>' || seen.has(x.m.name + x.m.desc)) continue; seen.add(x.m.name + x.m.desc); if (!f || x.m.name.toLowerCase().includes(f)) inh.push(x); }
    if (f && !mine.length && !inh.length) { const hidden = [...c.fields, ...c.methods].filter((m) => !visible(m) && !(m.access & 0x1000) && m.name.toLowerCase().includes(f) && !/^lambda\$/.test(m.name)).slice(0, 12); if (hidden.length) return { text: [`import ${full.replace(/\$/g, '.')};`, '// nicht öffentlich: Ziel für ein Mixin, sonst mit Classtweaker oder Access Transformer öffnen', ...hidden.map((m) => '  ' + line(c, m) + ';')].join('\n'), found: hidden.length }; }
    const inner = [...this.byName.keys()].filter((n) => n.startsWith(full + '$') && !n.slice(full.length + 1).includes('$')).map((n) => n.slice(full.length + 1)), L = [`import ${full.replace(/\$/g, '.')};`, head(c) + ' {']; const order = (m) => (m.type ? 0 : m.name === '<init>' ? 1 : 2);
    const list = mine.sort((a, b) => order(a) - order(b)), consts = list.filter((m) => m.type && m.access & 8), show = !f && consts.length > 40 ? list.filter((m) => !consts.includes(m)) : list; if (show !== list) { L.push(`  // ${consts.length} Konstanten (mit "${short(full).split('$').pop()}.NAME" gezielt suchen): ${consts.slice(0, 120).map((m) => m.name).join(', ')}${consts.length > 120 ? ' …' : ''}`); }
    for (const m of show.slice(0, max)) L.push('  ' + line(c, m) + ';'); if (show.length > max) L.push(`  // … ${show.length - max} weitere, suche gezielt mit "${full.split('.').pop()}.teil"`);
    if (inner.length && !f) L.push('  // innere Klassen: ' + inner.slice(0, 40).join(', ')); L.push('}');
    if (inh.length) { if (f) for (const x of inh.slice(0, 20)) L.push(`// geerbt von ${short(x.c.name)}: ${line(x.c, x.m)}`); else L.push('// geerbt: ' + [...new Set(inh.map((x) => `${x.m.name}${x.m.type ? '' : '()'}`))].slice(0, 90).join(', ')); }
    return { text: L.join('\n'), found: mine.length + inh.length };
  }
  /** Which classes have a member with this name. Reads all classes once, that takes a few seconds for Minecraft. */
  async readMembers() {
    if (!this.members) { this.members = new Map(); let n = 0; for (const full of this.byName.keys()) { if (/\.(impl|internal)\./.test(full) || /^(java|sun|kotlin|scala|org\.(apache|ow2|objectweb|lwjgl)|it\.unimi|io\.netty|com\.ibm)\./.test(full)) continue; const c = this.parse(full); if (c) for (const m of [...c.fields, ...c.methods]) if (visible(m) && m.name !== '<init>') { const k = bare(m.name); if (!this.members.has(k)) this.members.set(k, []); this.members.get(k).push([c, m]); } if (++n % 400 === 0) await new Promise((r) => setImmediate(r)); } }
    return this.members;
  }
  /** What replaced a name from an older guide, as far as the project has it. */
  async today(name) { const l = (WAS[name] || []).filter((n) => n !== name); if (!l.length) return []; await this.readMembers(); return l.flatMap((n) => { const h = (this.members.get(bare(n)) || []).filter(([, m]) => m.name === n), o = this.rank([...new Set(h.map(([c]) => c.name))]).filter((f) => /^net\.minecraft\./.test(f)).slice(0, 2); return o.map((f) => { const [c, m] = h.find((x) => x[0].name === f); return `${c.name.replace(/\$/g, '.')}: ${line(c, m)}`; }); }); }
  async membersNamed(name, max = 25) {
    await this.readMembers();
    const low = bare(name), hit = [...(this.members.get(low) || [])]; if (hit.length < 5) for (const [k, l] of this.members) if (k !== low && k.includes(low)) { hit.push(...l); if (hit.length > 400) break; }
    const order = new Map(this.rank([...new Set(hit.map(([c]) => c.name))]).map((f, i) => [f, i])); return hit.sort((a, b) => (bare(a[1].name) !== low) - (bare(b[1].name) !== low) || order.get(a[0].name) - order.get(b[0].name)).slice(0, max).map(([c, m]) => `${c.name.replace(/\$/g, '.')}: ${line(c, m)}`);
  }
  /** For names that do not exist: what shares their words, rare words counting most. "setOnFire" finds igniteForSeconds' neighbours such as setRemainingFireTicks. */
  async byWords(text, max = 12) {
    const ws = [...new Set(words(text.replace(/[^A-Za-z0-9_]+/g, ' ')))]; if (!ws.length) return []; await this.readMembers(); const found = new Map(), has = (k, w) => k.some((x) => x === w || (w.length > 3 && x.startsWith(w)) || (x.length > 3 && w.startsWith(x))), count = new Map(ws.map((w) => [w, 1]));
    for (const l of this.members.values()) for (const [c, m] of l) { if (!found.has(m.name)) { const k = words(m.name), hit = ws.filter((w) => has(k, w)); for (const w of hit) count.set(w, count.get(w) + 1); found.set(m.name, { hit, extra: k.length - hit.length, l: [] }); } if (found.get(m.name).hit.length) found.get(m.name).l.push([c, m]); }
    const all = found.size, weight = (w) => Math.log(all / count.get(w)), place = (f) => (/^net\.minecraft\.(world|core|server)/.test(f) ? 0 : /^(net\.(minecraft|fabricmc|neoforged)|org\.bukkit|io\.papermc)/.test(f) ? 0.8 : 2) + (/datafix|gametest|\.(mixin|data|client)\./.test(f) ? 2 : 0);
    const best = [...found.values()].filter((x) => x.hit.length).map((x) => ({ ...x, l: x.l.sort((a, b) => place(a[0].name) - place(b[0].name) || a[0].name.length - b[0].name.length) })).map((x) => ({ ...x, score: x.hit.reduce((n, w) => n + weight(w), 0) - x.extra * 0.7 - place(x.l[0][0].name) })).sort((a, b) => b.score - a.score).slice(0, max);
    return best.map(({ l: [[c, m]] }) => `${c.name.replace(/\$/g, '.')}: ${line(c, m)}`);
  }
}

const GAME = /^(net\.(minecraft|fabricmc|neoforged|minecraftforge)|com\.mojang|org\.bukkit|io\.papermc)\./;
/** Reads what javac says and adds what really exists: the right import, the right name, the members of the class. */
function explainErrors(output, ix, { root = '', max = 8 } = {}) {
  const L = String(output).replace(/\r/g, '').split('\n'), out = [], seen = new Set(), wrong = [], groups = new Map(); let count = 0; // the same missing name is explained once, with all its lines
  for (let i = 0; i < L.length; i++) {
    const h = /^(?:\[ERROR\]\s*)?(.+?\.java):(?:(\d+)|\[(\d+),\d+\]):?\s*(?:error|Fehler)?:?\s*(.+)$/.exec(L[i]); if (!h || /warning:|Warnung:/.test(L[i]) || !/error|Fehler|\[ERROR\]/.test(L[i])) continue; count++;
    const file = h[1].trim(), ln = h[2] || h[3], msg = h[4], body = []; for (let j = i + 1; j < Math.min(L.length, i + 9) && L[j].trim() && !/\.java:(\d+|\[)/.test(L[j]) && !/^\d+ (errors?|Fehler)/.test(L[j]); j++) body.push(L[j]);
    const key = `${file}:${ln}:${msg}:${body.join(' ')}`.replace(/\s+/g, ' '); if (seen.has(key)) { count--; continue; } seen.add(key); const rel = root && file.startsWith(root) ? path.relative(root, file) : file, tips = [], t = body.join('\n'); let src = ''; try { src = fs.readFileSync(path.isAbsolute(file) ? file : path.join(root, file), 'utf8'); } catch {}
    const sym = /(?:symbol|Symbol):?\s+(?:static\s+)?(class|method|variable|constructor|Klasse|Methode|Variable|Konstruktor)\s+([\w$]+)/.exec(t), loc = /(?:location|Ort|Speicherort):?\s+(.+)/.exec(t);
    const all = src.split('\n'), code = all[ln - 1] || ''; if (code.trim()) { let a = ln - 1, b = ln - 1; while (a > 0 && ln - a < 8 && !/[;{}]\s*(\/\/.*)?$/.test(all[a - 1])) a--; while (b < all.length - 1 && b - ln < 6 && !/[;{}]\s*(\/\/.*)?$/.test(all[b])) b++;
      const whole = all.slice(a, b + 1).join(' ').replace(/\s+/g, ' ').trim(); if (!/^(import|package)\b/.test(whole) && wrong.length < 40) wrong.push(whole); } // the whole statement
    const same = sym ? `${sym[1]} ${sym[2]} ${/^import\b/.test(code.trim()) || /class|Klasse/i.test(sym[1]) ? '' : loc ? loc[1] : ''}` : `${msg} ${body[0] || ''}`, old = groups.get(same); if (old) { const l = rel === old.rel ? ln : `${rel}:${ln}`; old.n++; if (l !== old.ln && !old.more.includes(l)) old.more.push(l); continue; }
    const named = (simple) => { const outer = [...new Set(code.match(new RegExp(`\\b[A-Z]\\w*(?=\\.${simple}\\b)`, 'g')) || [])], inner = outer.length === 1 ? ix.lookup(`${outer[0]}.${simple}`) : []; if (inner.length) return ix.rank(inner); const im = new RegExp(`^import\\s+(?:static\\s+)?([\\w.]+\\.${simple})\\s*;`, 'm').exec(src), l = im ? ix.lookup(im[1]) : []; return l.length ? l : ix.rank(ix.lookup(simple)); };
    if (ix && sym) {
      const kind = sym[1].toLowerCase(), name = sym[2], owner = loc && (/(?:of type|mit Typ|vom Typ)\s+([\w.$]+)/.exec(loc[1]) || /(?:class|interface|Klasse|Schnittstelle)\s+([\w.$]+)/.exec(loc[1]) || [])[1];
      if (/class|klasse/.test(kind) || (/^[A-Z]/.test(name) && /variable/.test(kind) && !/^[A-Z0-9_]+$/.test(name))) { const ex = ix.exact(name); if (ex.length) tips.push(`${name} gibt es als: ${ex.slice(0, 4).map((f) => `import ${f.replace(/\$/g, '.')};`).join('  ')}`); else { const near5 = ix.similar(name, 12), s = (near5.some((f) => GAME.test(f)) ? near5.filter((f) => GAME.test(f) && !/realms/.test(f)) : near5).slice(0, 4); if (s.length && wrong.length < 40) wrong.push(short(s[0])); tips.push(s.length ? `${name} gibt es in diesem Projekt nicht. Ähnlich: ${s.map((f) => f.replace(/\$/g, '.')).join(', ')}` : `${name} gibt es in diesem Projekt nicht.`); } }
      else if (owner) { const full = named(owner.split('.').pop())[0]; if (full) { const ms = ix.all(full), low = name.toLowerCase(), close = ms.filter(({ m }) => (WAS[name] || []).includes(m.name) || m.name.toLowerCase().includes(low) || low.includes(m.name.toLowerCase()) && m.name.length > 3 || near(m.name, name) <= 2 || words(name).some((w) => w.length > 3 && words(m.name).includes(w))); const ws = words(name), now = WAS[name] || [], fit = (m) => (now.includes(m.name) ? -99 : 0) + near(m.name, name) - 3 * words(m.name).filter((w) => ws.includes(w)).length, u = [...new Set(close.sort((a, b) => fit(a.m) - fit(b.m)).map(({ m, c }) => line(c, m)))].slice(0, 7); tips.push(u.length ? `${short(full)} hat kein ${name}. Vorhanden: ${u.join(' | ')}` : `${short(full)} hat kein ${name}. Nachschlagen: java_api {"query":"${short(full)}"} oder {"query":"${name}"}`); } }
    }
    if (/already defined in this compilation unit|ist in dieser Kompilierungseinheit bereits definiert/.test(msg)) tips.push('Deine eigene Klasse heißt genauso wie die importierte. Gib deiner Klasse und ihrer Datei einen anderen Namen.');
    const miss = /package ([\w.]+) does not exist|Package ([\w.]+) ist nicht vorhanden/.exec(msg); if (ix && miss) { const im = /import\s+(?:static\s+)?([\w.]+)\s*;/.exec(t), simple = im ? im[1].split('.').pop() : null; if (simple) { const ex = ix.exact(simple); const l = ex.length ? ex : ix.similar(simple, 4); tips.push(l.length ? `${ex.length ? `${simple} liegt in` : `${simple} gibt es nicht, ähnlich`}: ${l.slice(0, 4).map((f) => f.replace(/\$/g, '.')).join(', ')}` : `${simple} gibt es in keiner eingebundenen Bibliothek.`); } }
    const args = ix && /(?:method|constructor|Methode|Konstruktor)\s+([\w$]+)\s+(?:in|for)\s+(?:class|interface|enum|record|Klasse|Schnittstelle)\s+([\w.$]+)/.exec(msg); if (args) { const full = named(args[2].replace(/<.*/, '').split('.').pop())[0]; if (full) { const u = ix.all(full).filter(({ m, c }) => m.name === args[1] || (m.name === '<init>' && args[1] === c.name.split(/[.$]/).pop())).map(({ m, c }) => line(c, m)); if (u.length) tips.push('Erlaubt: ' + [...new Set(u)].slice(0, 6).join(' | ')); } }
    const e = { rel, ln, n: 1, more: [], help: tips.length > 0, show: () => `${rel}:${ln}: ${msg}${e.more.length ? ` (auch Zeile ${e.more.slice(0, 8).join(', ')}${e.more.length > 8 ? ' …' : ''})` : ''}\n${(tips.length && /^\s*import\b/.test(body[0] || '') ? body.slice(0, 1) : body).join('\n')}${tips.length ? '\n  → ' + tips.join('\n  → ') : ''}` }; groups.set(same, e); out.push(e);
  }
  const all = out.splice(0); out.push(...all.filter((e) => e.help).slice(0, max)); out.push(...all.filter((e) => !e.help).slice(0, max - out.length)); // what can be explained comes first
  const rest = count - out.reduce((n, e) => n + e.n, 0);
  return { count, wrong: [...new Set(wrong)], text: out.map((e) => e.show()).join('\n\n') + (rest > 0 ? `\n\n… und ${rest} weitere Fehler, oft Folgefehler.` : '') };
}
module.exports = { ClassIndex, explainErrors, ALSO };
