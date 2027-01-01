// Runs in an invisible, isolated window without network, files or access to Soul: executes the model's own 3D code,
// renders it from several sides and exports it. Also turns SVG drawings into mouse strokes and pictures.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { ParametricGeometry } from 'three/addons/geometries/ParametricGeometry.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import fontJson from 'three/examples/fonts/helvetiker_bold.typeface.json';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshBVH } from 'three-mesh-bvh';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';

const toB64 = async (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function CSG(a, b, op = 'subtract') {
  const brush = (m) => { const r = new Brush(m.geometry.index ? m.geometry.clone() : BufferGeometryUtils.mergeVertices(m.geometry), m.material || new THREE.MeshStandardMaterial({ color: 0x999999 })); for (const n of ['uv', 'normal']) if (!r.geometry.attributes[n]) { if (n === 'normal') r.geometry.computeVertexNormals(); else r.geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(r.geometry.attributes.position.count * 2), 2)); } m.updateMatrixWorld(true); m.matrixWorld.decompose(r.position, r.quaternion, r.scale); r.updateMatrixWorld(true); return r; };
  const asMesh = (x) => (x.isMesh ? x : new THREE.Mesh(x)); const ev = new Evaluator(); ev.useGroups = true;
  const out = ev.evaluate(brush(asMesh(a)), brush(asMesh(b)), { subtract: SUBTRACTION, union: ADDITION, add: ADDITION, intersect: INTERSECTION }[op] ?? SUBTRACTION);
  out.updateMatrixWorld(true); out.geometry.applyMatrix4(out.matrixWorld); // result is in the space of a
  const m = new THREE.Mesh(out.geometry, out.material); m.castShadow = m.receiveShadow = true; return m;
}
function canvasTexture(w, h, draw) { const c = document.createElement('canvas'); c.width = Math.min(2048, w | 0 || 512); c.height = Math.min(2048, h | 0 || 512); draw(c.getContext('2d'), c.width, c.height); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; }

// Models like to add what every web example has: a renderer, camera controls, an animation loop. None of it belongs to the
// model, so it may be there but does nothing.
const nothing = () => { const f = function () { return p; }, p = new Proxy(f, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k === 'domElement' ? document.createElement('canvas') : p), set: () => true, apply: () => p, construct: () => p }); return p; };
const shape = (g) => (g && g.isMesh ? g.geometry : g); // a finished part handed over where its shape is meant
class Mesh extends THREE.Mesh { constructor(g, m) { super(shape(g), m); } }
const LIB = { ...THREE, Mesh, WebGLRenderer: nothing(), WebGPURenderer: nothing() }; window.THREE = LIB;
const SCAFFOLD = { OrbitControls: nothing(), requestAnimationFrame: () => 0, setInterval: () => 0, alert: () => {} };
function strip(code) { // the usual scaffolding small models add although the environment already provides it
  if (/^\s*(?:const|let|var)\s+window\b/m.test(code)) code = String(code).replace(/\bwindow\.(inner(?:Width|Height)|devicePixelRatio|(?:add|remove)EventListener)\b/g, 'globalThis.$1'); // a part called "window" next to the browser's own
  for (const m of String(code).matchAll(/requestAnimationFrame\(\s*(\w+)\s*\)/g)) code = String(code).replace(new RegExp(`^${m[1]}\\([^()]*\\);?[ \\t]*$`, 'gm'), ''); // an endless animation is not started, it would only turn the model
  return String(code).replace(/^[ \t]*import\s+([^;'"]+?)\s*from\s*['"][^'"]+['"];?[ \t]*$/gm, (_m, what) => { // everything there is can be found in THREE, also under another name
    const all = /\*\s*as\s+(\w+)/.exec(what), some = /\{([\s\S]*)\}/.exec(what), one = /^(\w+)/.exec(what), out = [];
    if (all && all[1] !== 'THREE') out.push(`const ${all[1]} = THREE;`); if (one && one[1] !== 'THREE') out.push(`const ${one[1]} = THREE.${one[1]} ?? THREE;`);
    if (some) out.push(`const {${some[1].replace(/\s+as\s+/g, ': ')}} = THREE;`); return out.join(' ');
  }).replace(/^\s*import\s*['"][^'"]+['"];?\s*$/gm, '').replace(/^[ \t]*import\b(?!\s*\().*$/gm, '').replace(/^\s*export\s+(default\s+)?/gm, '')
    .replace(/^(\s*)(?:const|let|var)\s+scene\s*=\s*new\s+THREE\.Scene\(\s*\)\s*;?/gm, '$1').replace(/^(\s*)(?:const|let|var)\s+(THREE)\s*=.*$/gm, '$1');
}

/** Measures how the parts fit together: a list with positions, and groups of parts that touch nothing else. Pictures alone hide such mistakes. */
function assembly(scene, whole) {
  const n = (v) => +v.toFixed(2), f = (v) => [v.x, v.y, v.z].map(n).join('/'), parts = [], nothing = [], eps = Math.max(...whole.toArray()) * 0.012;
  scene.traverse((o) => { if (!o.isMesh) return; const b = new THREE.Box3().setFromObject(o); if (b.isEmpty()) return; if (b.getSize(new THREE.Vector3()).length() < 1e-6) { nothing.push(o); return; } const c = [].concat(o.material)[0], up = []; for (let p = o; p && p !== scene; p = p.parent) if (p.name) up.push(p.name); parts.push({ o, b, label: `${up[0] || o.geometry.type.replace('Geometry', '')}${c && c.color ? ' #' + c.color.getHexString() : ''}`, c: b.getCenter(new THREE.Vector3()), s: b.getSize(new THREE.Vector3()) }); });
  if (parts.length > 1500) return { list: '', loose: [], buried: [], stacked: [], count: null };
  const root = parts.map((_, i) => i), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, big = parts.map((p) => p.b.clone().expandByScalar(eps / 2));
  // Boxes that overlap are only a hint: what counts is the distance between the surfaces themselves.
  const exact = parts.length <= 250, end = performance.now() + 6000, none = new THREE.Matrix4();
  const world = (p) => { if (p.g === undefined) { p.g = null; const q = p.o.geometry; if (exact && !p.o.isInstancedMesh && !p.o.isSkinnedMesh && q.attributes.position.count < 60000) { const g = new THREE.BufferGeometry(); g.setAttribute('position', q.attributes.position.clone()); if (q.index) g.setIndex(q.index.clone()); g.applyMatrix4(p.o.matrixWorld); g.boundsTree = new MeshBVH(g); g.computeBoundingBox(); p.g = g; } } return p.g; };
  const touch = (p, q) => {
    if (p.b.containsBox(q.b) || q.b.containsBox(p.b)) return true; const a = world(p), b = world(q); if (!a || !b || performance.now() > end) return true;
    const [s, l] = a.attributes.position.count < b.attributes.position.count ? [a, b] : [b, a]; return !!l.boundsTree.closestPointToGeometry(s, none, {}, {}, 0, eps);
  };
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) if (find(i) !== find(j) && big[i].intersectsBox(big[j]) && touch(parts[i], parts[j])) root[find(i)] = find(j);
  const groups = new Map(); parts.forEach((p, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(p); });
  const vol = (l) => l.reduce((n, p) => n + (p.s.x + eps) * (p.s.y + eps) * (p.s.z + eps), 0), sorted = [...groups.values()].sort((a, b) => vol(b) - vol(a)), main = new THREE.Box3(); if (sorted[0]) sorted[0].forEach((p) => main.union(p.b));
  // Each floating group gets its place in turn, the nearest first: what stands on a part that moves down has to follow it, otherwise a nose cone would end up inside the body.
  const SIDES = [['y', 'hoch', 'tief', 'nach unten', 'nach oben'], ['x', 'weit rechts', 'weit links', 'nach links', 'nach rechts'], ['z', 'weit vorne', 'weit hinten', 'nach hinten', 'nach vorne']];
  const gaps = (b, to) => SIDES.map(([a]) => (b.min[a] > to.max[a] ? b.min[a] - to.max[a] : b.max[a] < to.min[a] ? b.max[a] - to.min[a] : 0)); // > 0: too far up, right or to the front
  const floating = sorted.slice(1).map((l) => { const b = new THREE.Box3(); l.forEach((p) => b.union(p.b)); return { l, b, far: Math.hypot(...gaps(b, main)) }; }).sort((a, b) => a.far - b.far);
  const settled = main.clone(), loose = []; let wait = [], level = -1;
  for (const { l, b, far } of floating) {
    if (far > level + eps / 4) { wait.forEach((x) => settled.union(x)); wait = []; level = far; } // equally far ones, such as four fins, do not stand on each other
    let to = settled, g = gaps(b, to), next = null; if (!g.some(Boolean)) g = gaps(b, to = main);
    if (!g.some(Boolean)) { // within the outline of the whole: then the nearest part straight above, below or beside it is what it belongs to
      const c = b.getCenter(new THREE.Vector3()); if (sorted[0].some((q) => q.b.containsPoint(c) && !(q.b.containsBox(b)))) continue; // plugged into a hollow part such as an engine bell
      let best = Infinity; for (const q of sorted[0]) { const v = gaps(b, q.b), out = v.filter(Boolean); if (out.length === 1 && Math.abs(out[0]) < best) { best = Math.abs(out[0]); g = v; to = q.b; next = q; } }
    }
    const moved = b.clone().translate(new THREE.Vector3(-g[1], -g[0], -g[2])), mid = b.getCenter(new THREE.Vector3()); wait.push(moved);
    const d = SIDES.flatMap(([a, more, less, back, forth], k) => { const v = g[k], by = Math.abs(v); if (!v) return []; const edge = v > 0 ? to.max[a] : to.min[a], own = edge === (v > 0 ? main.max[a] : main.min[a]);
      return [`${n(by)} zu ${v > 0 ? more : less} (${v > 0 ? 'beginnt' : 'endet'} bei ${a}=${n(v > 0 ? b.min[a] : b.max[a])}, ${next ? `das Nächste, ${next.label},` : own ? 'der Hauptkörper' : 'das Nächste, selbst schon verschoben,'} ${v > 0 ? 'endet' : 'beginnt'} bei ${a}=${n(edge)}), ${l.length > 1 ? 'alle Teile davon' : 'also'} um ${n(by)} ${v > 0 ? back : forth}${l.length > 1 ? '' : `: Mitte auf ${a}=${n(mid[a] - v)} statt ${n(mid[a])}`}`]; });
    loose.push({ text: `${[...new Set(l.map((p) => p.label))].slice(0, 3).join(', ')}${l.length > 1 ? ` (${l.length} Teile)` : ''}: ${d.join(' und ') || `liegt bei ${f(mid)} daneben, ohne eine Fläche zu berühren`}` });
  }
  // Parts nobody will ever see because they are inside another one, and equal parts that were all put in the same place.
  const ray = new THREE.Raycaster(), dir = new THREE.Vector3(0.577, 0.611, 0.542).normalize(), buried = [], stacked = [], clear = (m) => [].concat(m).some((x) => x.transparent && x.opacity < 0.95);
  const inside = (p, q) => {
    const a = world(p), b = world(q); if (!a || !b) return 0; const at = a.attributes.position, ix = a.index, tris = (ix ? ix.count : at.count) / 3, step = Math.max(1, Math.floor(tris / 300)); let hid = 0, all = 0;
    const [A, B, C] = [0, 1, 2].map(() => new THREE.Vector3()), t = new THREE.Triangle(A, B, C), m = new THREE.Vector3();
    for (let i = 0; i < tris; i += step) { // share of the surface; slightly towards the middle, so that parts standing on each other do not count
      [A, B, C].forEach((v, k) => v.fromBufferAttribute(at, ix ? ix.getX(i * 3 + k) : i * 3 + k)); const area = t.getArea(); all += area; t.getMidpoint(m).lerp(p.c, 0.03); if (!q.b.containsPoint(m)) continue;
      ray.set(m, dir); const hits = b.boundsTree.raycast(ray.ray, THREE.DoubleSide).map((h) => h.distance).sort((x, y) => x - y).filter((d, k, l) => !k || d - l[k - 1] > 1e-6); if (hits.length % 2) hid += area;
    }
    return all ? hid / all : 0;
  };
  // How far it has to move so that half of it looks out at the front: measured at the surface that hides it.
  const out = (p) => { ray.set(new THREE.Vector3(p.c.x, p.c.y, scene.userData.front), new THREE.Vector3(0, 0, -1)); let z = -Infinity; for (const x of parts) { if (x === p || clear(x.o.material)) continue; const g = world(x); if (!g) continue; for (const h of g.boundsTree.raycast(ray.ray, THREE.DoubleSide)) z = Math.max(z, h.point.z); } return z > p.c.z ? `, um ${n(z - p.c.z)} nach vorne geschoben (Mitte bei z=${n(z)}) schaut es vorne halb heraus` : ''; };
  scene.userData.front = Math.max(0, ...parts.map((p) => p.b.max.z)) + 1;
  const looksOut = (p, q) => { const d = ['x', 'y', 'z'].flatMap((a) => [[q.b.min[a] - p.b.min[a], p.s[a]], [p.b.max[a] - q.b.max[a], p.s[a]]]), t = whole.length() * 0.0005; return d.filter(([v]) => v > t).length > 1 || d.some(([v, len]) => v > t && v > len * 0.15); };
  for (const p of parts) { if (performance.now() > end) break; const q = parts.find((x) => x !== p && !clear(x.o.material) && x.b.intersectsBox(p.b) && !looksOut(p, x) && x.s.length() > p.s.length() && inside(p, x) > 0.7); if (q) buried.push(`${p.label} bei ${f(p.c)} in ${q.label} (der reicht von y=${n(q.b.min.y)} bis ${n(q.b.max.y)}, x=${n(q.b.min.x)} bis ${n(q.b.max.x)}, z=${n(q.b.min.z)} bis ${n(q.b.max.z)})${out(p)}`); }
  delete scene.userData.front; const count = {}; for (const p of parts) { const k = p.label.replace(/ #\w{6}$/, ''); count[k] = (count[k] || 0) + 1; }
  const spots = new Map(); for (const p of parts) { const k = p.label + f(p.c) + p.o.getWorldQuaternion(new THREE.Quaternion()).toArray().map((v) => +v.toFixed(2) + 0).join() + f(p.s); spots.set(k, [...(spots.get(k) || []), p]); } for (const l of spots.values()) if (l.length > 1) stacked.push(`${l[0].label} ${l.length}-mal bei ${f(l[0].c)}`);
  // Which way a cylinder lies or a cone points, unless the shape itself was turned: a box around it does not tell.
  const pose = (p) => turn(p) + (p.s.y < Math.max(p.s.x, p.s.z) * 0.01 && p.s.y < whole.y * 0.01 ? ', ganz flach und waagerecht: von der Seite NICHT zu sehen' : '');
  const turn = ({ o }) => {
    const g = o.geometry, kind = /^(Cylinder|Cone|Capsule)Geometry$/.exec(g.type), h = g.parameters && (g.parameters.height ?? g.parameters.length); if (!kind || !h || o.isInstancedMesh) return ''; if (!g.boundingBox) g.computeBoundingBox();
    const t = g.boundingBox.max.y - g.boundingBox.min.y; if (Math.abs(t - h - (kind[1] === 'Capsule' ? 2 * (g.parameters.radius ?? 0) : 0)) > t * 0.02) return '';
    const v = new THREE.Vector3(0, 1, 0).applyMatrix3(new THREE.Matrix3().setFromMatrix4(o.matrixWorld)).normalize(), a = ['x', 'y', 'z'].find((k) => Math.abs(v[k]) > 0.9), way = a && { x: ['rechts', 'links'], y: ['oben', 'unten'], z: ['vorne', 'hinten'] }[a][v[a] > 0 ? 0 : 1];
    return kind[1] === 'Cone' ? `, Spitze zeigt ${way ? 'nach ' + way : 'schräg'}` : a === 'y' ? '' : a ? `, LIEGT waagerecht (${a === 'x' ? 'links-rechts' : 'vorne-hinten'})` : ', steht schräg';
  };
  const same = new Map(); for (const p of parts) { const k = p.label.split(' #')[0] + pose(p) + f(p.s); if (!same.has(k)) same.set(k, []); same.get(k).push(p); }
  const list = [...same.values()].slice(0, 16).map((l) => `${l[0].label}${l.length > 1 ? ' ×' + l.length : ''}: ${l.every((p) => n(p.b.min.y) === n(l[0].b.min.y)) ? `von y=${n(l[0].b.min.y)} bis y=${n(l[0].b.max.y)}, Mitte x/z ${l.slice(0, 4).map((p) => n(p.c.x) + '/' + n(p.c.z)).join(' und ')}` : `Mitte x/y/z ${l.slice(0, 4).map((p) => f(p.c)).join(' und ')}`}, Größe ${f(l[0].s)}${pose(l[0])}`).join('\n');
  return { list: list + (same.size > 16 ? `\n… und ${same.size - 16} weitere` : ''), loose, buried, stacked, count, nothing: nothing.length ? `${nothing.length}-mal ${[...new Set(nothing.map((o) => `${o.geometry.type}(${Object.values(o.geometry.parameters || {}).filter((v) => typeof v !== 'object').map((v) => (typeof v === 'number' ? n(v) : v)).join(', ')})`))].slice(0, 3).join(' und ')}` : '', main: `von y=${n(main.min.y)} bis y=${n(main.max.y)}` };
}
/** "const window = …" for a window of a house or rocket hides the browser's own object: say so, instead of letting the model guess. */
function nameHint(msg) { const m = /Cannot access '(\w+)' before initialization/.exec(msg || ''); return !m ? '' : m[1] in window ? `. Du hast ein eigenes Teil "${m[1]}" genannt, so heißt aber schon etwas Eingebautes. Benenne nur dein Teil um, zum Beispiel "${m[1]}Teil", und lass den übrigen Code gleich` : `. "${m[1]}" wird benutzt, bevor es angelegt ist. Verschiebe die Anlage nach oben`; }
/** Parts that were built but never put into the scene, by the name they have in the code. A template that is cloned or returned does not count. */
function forgotten(src) {
  const out = []; for (const m of src.replace(/\/\/.*$/gm, '').matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*new\s+(?:THREE\.)?(?:Group|Object3D|Mesh|InstancedMesh)\b/g)) {
    const uses = (src.match(new RegExp(`\\b${m[1]}\\b(?!\\s*\\.\\s*(?:add|position|rotation|scale|castShadow|receiveShadow|name|material|visible|lookAt|translate\\w|rotate\\w)\\b)`, 'g')) || []).length; // everything but changing the part itself
    if (uses < 2 && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
}
window.runModel = async (code, formats) => {
  const scene = new THREE.Group(); scene.name = 'Modell'; const warnings = []; let src = strip(code); const simplex = new SimplexNoise({ random: rng(7) }); let result;
  const seg = (v) => (typeof v === 'number' && v >= 1 ? v : undefined);
  const extra = {
    ConeGeometry: class extends THREE.ConeGeometry { constructor(r, h, s, hs, ...rest) { super(r, h, seg(s), seg(hs), ...rest); } },
    CylinderGeometry: class extends THREE.CylinderGeometry { constructor(a, b, h, s, hs, ...rest) { super(a, b, h, seg(s), seg(hs), ...rest); } },
    RoundedBoxGeometry, ConvexGeometry, ParametricGeometry, CSG, BufferGeometryUtils, Brush, Evaluator, SUBTRACTION, ADDITION, INTERSECTION, mergeGeometries: BufferGeometryUtils.mergeGeometries,
    TextGeometry: function (text, o = {}) { return new TextGeometry(String(text), { font: new FontLoader().parse(fontJson), size: 0.1, depth: 0.02, ...o, ...(o.height && !o.depth ? { depth: o.height } : {}) }); },
  };
  // Everything can be reached the way the examples on the web do it: as THREE.X, by its bare name, with import or with require.
  const lib = Object.assign(Object.create(null), LIB, SCAFFOLD, extra), env = { ...lib, THREE: lib, scene, canvasTexture, random: rng(1234567), noise: (x = 0, y = 0, z = 0) => simplex.noise3d(x, y, z), require: () => lib };
  try {
    const AF = Object.getPrototypeOf(async function () {}).constructor;
    const compile = (code) => new AF(...Object.keys(env), '"use strict"; return await (async () => {\n' + code + '\n})();');
    let fn; try { const one = singly(src, compile); src = one.src; if (one.gone.length) warnings.push(`wortgleich doppelte Zeilen wurden nur einmal ausgeführt: ${one.gone.slice(0, 4).join(' ')}`); fn = one.fn; } catch (e) { return { error: 'Syntaxfehler: ' + e.message + (twice(src, e.message) || syntaxHint(src)) }; }
    result = await fn(...Object.values(env));
  } catch (e) {
    const loop = /\bat (?:animate|animation|render|loop|tick|update|frame)\w* \(/i.test(e.stack || ''); let any = false; scene.traverse((o) => { any = any || o.isMesh; });
    if (loop && any) warnings.push('die Animationsschleife wurde weggelassen, sie gehört nicht zum Modell'); // the model itself is complete by then
    else {
    const l = /<anonymous>:(\d+):/.exec(e.stack || ''); const line = l ? +l[1] - 3 : null; return { error: `${e.name}: ${e.message}${nameHint(e.message)}`, line, source: line ? (src.split('\n')[line - 1] || '').trim().slice(0, 160) : '' }; }
  }
  if (result && result.isObject3D && result !== scene && !result.parent) scene.add(result);
  const clips = result && Array.isArray(result.animations) ? result.animations : [];
  const drop = []; let dots = 0, meshes = 0, tris = 0, bad = 0;
  scene.traverse((o) => {
    if (o.isPoints || o.isSprite) { drop.push(o); dots++; return; }
    if (o.isLight || o.isCamera || (o.isLine && !o.isMesh) || o.type.endsWith('Helper')) { drop.push(o); return; }
    if (!o.isMesh) return; meshes++; const g = o.geometry; const p = g && g.attributes.position; if (!p || !p.count) { drop.push(o); return; }
    const corners = g.index ? g.index.count : p.count; // an outline is no surface: whole triangles only, or the export fails
    if (corners % 3) { const whole3 = corners - (corners % 3); if (!warnings.some((w) => w.startsWith('ein Teil besteht nur'))) warnings.push(`ein Teil besteht nur aus ${corners} Umrisspunkten und ist keine richtige Fläche. Für eine Fläche aus Punkten nimm new THREE.ShapeGeometry(new THREE.Shape(punkte)) oder ExtrudeGeometry für ein Teil mit Dicke`); if (!whole3) { drop.push(o); meshes--; return; } g.setIndex([...Array(whole3).keys()].map((i) => (g.index ? g.index.getX(i) : i))); }
    for (let i = 0; i < p.array.length; i++) if (!Number.isFinite(p.array[i])) { p.array[i] = 0; bad++; }
    if (!g.attributes.normal) g.computeVertexNormals(); tris += (g.index ? g.index.count : p.count) / 3 * (o.isInstancedMesh ? o.count : 1); o.castShadow = o.receiveShadow = true;
    if (Array.isArray(o.material)) o.material.forEach((m) => { m.side = m.side ?? THREE.FrontSide; });
  });
  drop.forEach((o) => o.removeFromParent());
  // A huge flat plate under everything is only there for show and would end up in the exported file.
  scene.updateMatrixWorld(true); const all = []; scene.traverse((o) => { if (o.isMesh) all.push([o, new THREE.Box3().setFromObject(o)]); });
  const plates = all.filter(([, b]) => b.max.y - b.min.y < 0.02), rest = new THREE.Box3(); all.filter((x) => !plates.includes(x)).forEach(([, b]) => rest.union(b));
  if (!rest.isEmpty()) for (const [o, b] of plates) { const a = b.getSize(new THREE.Vector3()), c = rest.getSize(new THREE.Vector3()); if (Math.min(a.x, a.z) > Math.max(c.x, c.z) * 2.5) { o.removeFromParent(); meshes--; warnings.push('die große Bodenplatte gehört nicht zum Modell und wurde weggelassen'); } }
  if (!meshes) return { error: `Es wurde nichts zur Szene hinzugefügt. Füge deine Objekte mit scene.add(...) ein${forgotten(src).length ? ', zum Beispiel scene.add(' + forgotten(src)[0] + ')' : ''}.` };
  const lost = forgotten(src); if (lost.length) warnings.push(`ACHTUNG, gebaut, aber nie eingefügt und deshalb unsichtbar: ${lost.slice(0, 6).join(', ')}. Es fehlt scene.add(${lost[0]})`);
  if (dots) warnings.push('THREE.Points und Sprites gehören nicht zu einem Modell und wurden weggelassen, nimm dafür kleine Körper');
  if (tris > 3e6) return { error: `Zu viele Dreiecke (${Math.round(tris)}). Bitte unter 1 Million bleiben.` };
  if (bad) warnings.push(`${bad} ungültige Koordinaten (NaN) wurden auf 0 gesetzt, prüfe die Berechnung`);
  scene.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.length()) || size.length() === 0) return { error: 'Das Modell hat keine Ausdehnung.' };
  if (meshes === 1 && tris < 100) warnings.push('sehr einfach, mehr Details würden es deutlich besser machen');
  const fit = assembly(scene, size), off = box.min.y; // measured where the code puts things, so that corrections fit the code
  if (Math.abs(off) > size.y * 0.002) { // standing on the ground is no work for the model
    scene.position.y -= off; scene.updateMatrixWorld(true); box.translate(new THREE.Vector3(0, -off, 0));
    if (Math.abs(off) > size.y * 0.02) warnings.push(`das fertige Modell wurde automatisch um ${+Math.abs(off).toFixed(2)} ${off < 0 ? 'angehoben' : 'abgesenkt'} und steht auf dem Boden, daran musst du nichts ändern (die Werte oben sind die aus deinem Code)`);
  }
  const { sheet: preview, poster } = await render4(scene, box);
  // instanced meshes become normal ones so every format contains them
  const exp = scene.clone(true); const inst = []; exp.traverse((o) => { if (o.isInstancedMesh) inst.push(o); });
  for (const o of inst) { const g = new THREE.Group(); g.name = o.name || 'Kopien'; const m = new THREE.Matrix4(); for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); const c = new THREE.Mesh(o.geometry, o.material); m.decompose(c.position, c.quaternion, c.scale); g.add(c); } g.position.copy(o.position); g.quaternion.copy(o.quaternion); g.scale.copy(o.scale); o.parent.add(g); o.removeFromParent(); }
  exp.updateMatrixWorld(true); const files = {};
  for (const f of formats) {
    if (f === 'glb') files.glb = await toB64(new Blob([await new GLTFExporter().parseAsync(exp, { binary: true, animations: clips })]));
    else if (f === 'gltf') files.gltf = await toB64(new Blob([JSON.stringify(await new GLTFExporter().parseAsync(exp, { binary: false, animations: clips }))]));
    else if (f === 'obj') files.obj = await toB64(new Blob([new OBJExporter().parse(exp)]));
    else if (f === 'stl') files.stl = await toB64(new Blob([new STLExporter().parse(exp, { binary: true })]));
  }
  const n = (x) => +x.toFixed(size.length() < 1 ? 3 : 2);
  return { files, preview, poster, fit, warnings, stats: { meshes, triangles: Math.round(tris), size: [n(size.x), n(size.y), n(size.z)], minY: n(box.min.y), animations: clips.length } };
};
/** Small models repeat a line such as "const h = 2.5;" when they change a passage. If both lines are word for word the same, the second one is left out (as an empty line, so that line numbers stay right). */
function singly(src, compile) {
  const gone = [], clash = /Identifier '([\w$]+)' has already been declared/;
  for (;;) {
    try { return { src, fn: compile(src), gone }; } catch (e) {
      const m = clash.exec(e.message || ''); if (!m || gone.length > 30) throw e;
      const lines = src.split('\n'), decl = new RegExp(`^(?:const|let|var)\\s+${m[1].replace(/\$/g, '\\$')}\\s*=.*;\\s*(?://.*)?$`), at = lines.map((l, i) => [l.trim(), i]).filter(([l]) => decl.test(l));
      const without = (i) => lines.map((l, n) => (n === i ? '' : l)).join('\n'), solved = (code) => { try { compile(code); return true; } catch (x) { const k = clash.exec(x.message || ''); return !!k && k[1] !== m[1]; } };
      // leaving out either of the two must solve it, then they stand next to each other and not one of them inside a function
      const pair = at.flatMap(([l, i]) => at.filter(([k, j]) => j < i && k === l).map(([, j]) => [j, i])).find(([j, i]) => solved(without(i)) && solved(without(j)));
      if (!pair) throw e; gone.push(lines[pair[1]].trim()); src = without(pair[1]);
    }
  }
}
/** A name that exists twice: show both places, the engine only says the name. */
function twice(src, msg) {
  const m = /Identifier '([\w$]+)' has already been declared/.exec(msg || ''); if (!m) return ''; const at = src.split('\n').map((l) => l.trim()).filter((l) => new RegExp(`^(?:const|let|var|function|class)\\s+${m[1].replace(/\$/g, '\\$')}\\b`).test(l)).map((l) => `"${l.slice(0, 90)}"`);
  return at.length > 1 ? `. Den Namen gibt es ${at.length}-mal: ${at.slice(0, 3).join(' und ')}. Lösche die überflüssige Stelle oder gib ihr einen anderen Namen` : '';
}
function syntaxHint(src) { try { new Function(src); return ''; } catch { const lines = src.split('\n'); let bal = 0; for (const c of src.replace(/\/\/.*$/gm, '').replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/gs, '')) { if ('({['.includes(c)) bal++; if (')}]'.includes(c)) bal--; } return bal > 0 ? ` (es fehlen ${bal} schließende Klammern, der Code ist vielleicht abgeschnitten; ${lines.length} Zeilen)` : bal < 0 ? ' (eine Klammer zu viel)' : ''; } }

async function render4(obj, box) {
  const W = 1024, H = 1024, r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(1); r.setSize(W, H); r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.autoClear = false; r.setScissorTest(true);
  const s = new THREE.Scene(); s.background = new THREE.Color(0xdfe5ee); const pm = new THREE.PMREMGenerator(r); s.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; s.environmentIntensity = 0.55; s.add(obj);
  const c = box.getCenter(new THREE.Vector3()), rad = Math.max(0.0001, box.getSize(new THREE.Vector3()).length() / 2); const sun = new THREE.DirectionalLight(0xffffff, 2.6); sun.position.copy(c).add(new THREE.Vector3(1.2, 2.2, 1.6).multiplyScalar(rad)); sun.target.position.copy(c); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = rad * 0.004; Object.assign(sun.shadow.camera, { left: -rad * 1.5, right: rad * 1.5, top: rad * 1.5, bottom: -rad * 1.5, near: rad * 0.05, far: rad * 8 }); s.add(sun, sun.target);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(rad * 6, 64), new THREE.ShadowMaterial({ opacity: 0.28 })); floor.rotation.x = -Math.PI / 2; floor.position.y = box.min.y - rad * 0.001; floor.receiveShadow = true; s.add(floor);
  const cam = new THREE.PerspectiveCamera(32, 1, rad * 0.02, rad * 30), dist = rad / Math.sin((32 * Math.PI) / 360) * 1.02;
  [[0.75, 0.45, 1], [1, 0.12, 0], [-0.75, 0.45, -1], [0.001, 1, 0.02]].forEach((d, i) => { cam.position.copy(c).add(new THREE.Vector3(...d).normalize().multiplyScalar(dist)); cam.lookAt(c); const x = (i % 2) * W / 2, y = i < 2 ? H / 2 : 0; r.setViewport(x, y, W / 2, H / 2); r.setScissor(x, y, W / 2, H / 2); r.clear(); r.render(s, cam); });
  const out = document.createElement('canvas'); out.width = W; out.height = H; const g = out.getContext('2d'); g.drawImage(r.domElement, 0, 0); g.font = '600 18px sans-serif'; g.fillStyle = '#33415c'; ['vorne', 'rechte Seite', 'hinten', 'oben'].forEach((t, i) => g.fillText(t, (i % 2) * W / 2 + 12, Math.floor(i / 2) * H / 2 + 26)); g.strokeStyle = '#b9c4d6'; g.strokeRect(0, H / 2, W, 0); g.strokeRect(W / 2, 0, 0, H);
  // a second picture for the chat: one view, no background, so it sits on Soul's dark surface
  s.background = null; floor.visible = false; sun.intensity = 3.2; r.setClearColor(0, 0); r.setScissorTest(false); r.setSize(960, 640); r.setViewport(0, 0, 960, 640); cam.aspect = 1.5; cam.updateProjectionMatrix(); cam.position.copy(c).add(new THREE.Vector3(0.75, 0.42, 1).normalize().multiplyScalar(dist)); cam.lookAt(c); r.clear(); r.render(s, cam);
  const poster = r.domElement.toDataURL('image/webp', 0.9); s.remove(obj); r.dispose(); r.forceContextLoss(); return { sheet: out.toDataURL('image/jpeg', 0.86).split(',')[1], poster };
}

/** A doubled attribute or a forgotten quote is no reason to have a whole drawing written again: browsers read such markup in pages, too. */
function repairSvg(svg) {
  if (!new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror')) return svg;
  const el = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg'); if (!el || !el.querySelector('path,line,polyline,polygon,rect,circle,ellipse,text')) return svg;
  el.querySelectorAll('script,foreignObject,iframe').forEach((n) => n.remove());
  for (const n of [el, ...el.querySelectorAll('*')]) for (const a of [...n.attributes]) if (/^on/i.test(a.name) || (/href$/i.test(a.name) && !/^(#|data:image\/)/.test(a.value)) || !/^[\w:.-]+$/.test(a.name)) n.removeAttribute(a.name);
  const out = new XMLSerializer().serializeToString(el); return new DOMParser().parseFromString(out, 'image/svg+xml').querySelector('parsererror') ? svg : out;
}
/** Says in words where each filled shape sits and which way it narrows. Small models rarely see in the picture that something is upside down. */
function describeShapes(el, shapes) {
  const name = new Map(); let last = ''; const it = document.createTreeWalker(el, NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_ELEMENT); while (it.nextNode()) { const n = it.currentNode; if (n.nodeType === 8) last = n.data.trim().replace(/\s+/g, ' ').slice(0, 40); else name.set(n, n.id || last); }
  const f = (v) => Math.round(v), out = [], boxes = []; out.flips = [];
  for (const { s, m, color } of shapes) {
    const b = s.getBBox(), im = m.inverse(), pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([px, py]) => [m.a * px + m.c * py + m.e, m.b * px + m.d * py + m.f]), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), q = el.createSVGPoint();
    const width = (t) => { let n = 0; for (let i = 0; i < 60; i++) { const X = x0 + (x1 - x0) * (i + 0.5) / 60, Y = y0 + (y1 - y0) * t; q.x = im.a * X + im.c * Y + im.e; q.y = im.b * X + im.d * Y + im.f; if (s.isPointInFill(q)) n++; } return n / 60; };
    const top = width(0.06), low = width(0.94), way = low > 0.6 && top < 0.25 ? ', Spitze zeigt nach OBEN' : top > 0.6 && low < 0.25 ? ', Spitze zeigt nach UNTEN' : '';
    out.push(`${name.get(s) || s.nodeName} (${s.nodeName}, rgb ${color.join('/')}): von y=${f(y0)} (oben) bis y=${f(y1)} (unten), x=${f(x0)} bis ${f(x1)}${way}`);
    boxes.push({ id: [s.nodeName, color.join('/'), f(x0), f(y0), f(x1), f(y1), way].join(), x0, y0, x1, y1 });
    // Standing on its tip: a roof, a tree or a mountain was most likely meant the other way round. Its own points, turned over, save working that out.
    const d = s.getAttribute('d') || '', pt = !/UNTEN/.test(way) ? [] : /^polygon$/i.test(s.nodeName) ? [...s.points].map((v) => [v.x, v.y]) : /^\s*M[\s\d.,+\-L]*[Zz]?\s*$/.test(d) ? [...d.matchAll(/(-?[\d.]+)[\s,]+(-?[\d.]+)/g)].map((v) => [+v[1], +v[2]]) : [];
    if (pt.length > 2 && pt.length <= 12) out.flips.push({ name: name.get(s) || s.nodeName, svg: `<rect x="${f(x0 - 4)}" y="${f(y0 - 4)}" width="${f(x1 - x0 + 8)}" height="${f(y1 - y0 + 4)}" fill="#ffffff"/><polygon points="${pt.map(([px, py]) => [m.a * px + m.c * py + m.e, m.b * px + m.d * py + m.f]).map(([X, Y]) => `${f(X)},${f(y0 + y1 - Y)}`).join(' ')}" fill="#${color.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}"/>` });
  }
  out.flips = out.flips.slice(0, 2); out.boxes = boxes; if (out.length <= 14) return out; const short = [...out.slice(0, 14), `und ${out.length - 14} weitere`]; short.flips = out.flips; short.boxes = boxes; return short;
}
/** Every line and filled area of a drawing as pen strokes with colours. pitch: distance of the hatching in screen pixels for a drawing area of w x h. */
window.svgStrokes = (svg, { w: areaW = 600, h: areaH = 400, pitch = 4 } = {}) => {
  if (!/<svg[^>]*\sxmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const host = document.getElementById('svg'); svg = repairSvg(svg); host.innerHTML = ''; const doc = new DOMParser().parseFromString(svg, 'image/svg+xml'); if (doc.querySelector('parsererror') || doc.documentElement.nodeName !== 'svg') return { error: 'Das SVG ist ungültig: ' + ((doc.querySelector('parsererror') || {}).textContent || '').slice(0, 160) };
  const el = document.importNode(doc.documentElement, true); const vb = (el.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number); let [x, y, width, height] = vb.length === 4 && vb.every(Number.isFinite) ? vb : [0, 0, parseFloat(el.getAttribute('width')) || 1000, parseFloat(el.getAttribute('height')) || 1000];
  el.setAttribute('viewBox', [x, y, width, height].join(' ')); el.setAttribute('width', width); el.setAttribute('height', height); el.setAttribute('preserveAspectRatio', 'none'); host.append(el);
  const strokes = [], colors = [], filled = [], root = el.getScreenCTM().inverse(), step = Math.max(width, height) / 260, gap = Math.max(pitch / Math.min(areaW / width, areaH / height), Math.max(width, height) / 900); let total = 0;
  const own = (s, k) => { for (let e = s; e && e !== el.parentNode; e = e.parentNode) if ((e.hasAttribute && e.hasAttribute(k)) || (e.style && e.style[k])) return true; return false; };
  const rgb = (v, op) => { let m = /url\(["']?#([^"')]+)/.exec(v); if (m) { const g = el.querySelector('#' + CSS.escape(m[1])), st = g && [...g.querySelectorAll('stop')]; if (!st || !st.length) return null; v = getComputedStyle(st[st.length >> 1]).stopColor; } m = /rgba?\(([^)]+)\)/.exec(v); if (!m) return null; const p = m[1].split(/[\s,/]+/).map(Number), a = (p.length > 3 ? p[3] : 1) * op; return a < 0.06 ? null : p.slice(0, 3).map((c) => Math.round(c * a + 255 * (1 - a))); };
  /** Fills a shape like a person with a pen: line by line, without lifting it where possible. */
  const hatch = (s, m, color) => {
    const b = s.getBBox(), im = m.inverse(), pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([px, py]) => [m.a * px + m.c * py + m.e, m.b * px + m.d * py + m.f]), X0 = Math.max(x, Math.min(...pts.map((p) => p[0]))), X1 = Math.min(x + width, Math.max(...pts.map((p) => p[0]))), Y0 = Math.max(y, Math.min(...pts.map((p) => p[1]))), Y1 = Math.min(y + height, Math.max(...pts.map((p) => p[1])));
    const dx = Math.max(gap / 2, (X1 - X0) / 400), q = el.createSVGPoint(), inside = (px, py) => { q.x = im.a * px + im.c * py + im.e; q.y = im.b * px + im.d * py + im.f; return s.isPointInFill(q); }; let open = [], back = false;
    for (let Y = Y0 + gap / 2; Y < Y1; Y += gap) {
      const spans = []; let from = null; for (let X = X0 + dx / 2; X <= X1 + dx; X += dx) { const on = X < X1 && inside(X, Y); if (on && from === null) from = X; if (!on && from !== null) { spans.push([from, X - dx]); from = null; } }
      const next = []; for (const [a, z] of spans) { const o = open.find((k) => !k.used && k.a <= z && k.z >= a), line = back ? [[z, Y], [a, Y]] : [[a, Y], [z, Y]]; if (o) { o.used = true; o.s.push(...line); next.push({ s: o.s, a, z }); } else { const st = [...line]; strokes.push(st); colors.push(color); next.push({ s: st, a, z }); } total += z - a; }
      open = next; back = !back; if (strokes.length > 4000) return;
    }
  };
  for (const s of el.querySelectorAll('path,line,polyline,polygon,rect,circle,ellipse')) {
    if (s.closest('defs,clipPath,mask,symbol,pattern,marker')) continue; const cs = getComputedStyle(s); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const m = root.multiply(s.getScreenCTM()), op = Number(cs.opacity) || 1, fill = own(s, 'fill') && s.nodeName !== 'line' ? rgb(cs.fill, op * Number(cs.fillOpacity)) : null, line = rgb(cs.stroke, op * Number(cs.strokeOpacity)), ink = line || fill || [0, 0, 0]; if (fill) { hatch(s, m, fill); filled.push({ s, m, color: fill }); } let len; try { len = s.getTotalLength(); } catch { continue; } if (!len) continue; const scale = Math.hypot(m.a, m.b) || 1, n = Math.max(2, Math.min(900, Math.ceil(len * scale / step)));
    let cur = [], prev = null; const jump = Math.max(step * 3.2, (len * scale / n) * 3.2);
    for (let i = 0; i <= n; i++) { const p = s.getPointAtLength(len * i / n), q = [m.a * p.x + m.c * p.y + m.e, m.b * p.x + m.d * p.y + m.f]; if (prev && Math.hypot(q[0] - prev[0], q[1] - prev[1]) > jump) { if (cur.length > 1) strokes.push(cur); cur = []; } cur.push(q); prev = q; }
    if (cur.length) strokes.push(simplify(cur, step * 0.12)); while (colors.length < strokes.length) colors.push(ink); total += len * scale; if (strokes.length > 4000) break;
  }
  const shapes = describeShapes(el, filled); host.innerHTML = ''; if (!strokes.length) return { error: 'In der Zeichnung sind keine Linien oder Formen (Text wird nicht gezeichnet, benutze dafür Pfade).' };
  const xs = strokes.flat(); const bx = [Math.min(...xs.map((p) => p[0])), Math.min(...xs.map((p) => p[1])), Math.max(...xs.map((p) => p[0])), Math.max(...xs.map((p) => p[1]))];
  if (bx[0] < x - width * 0.02 || bx[1] < y - height * 0.02 || bx[2] > x + width * 1.02 || bx[3] > y + height * 1.02) { [x, y] = bx; width = bx[2] - bx[0] || 1; height = bx[3] - bx[1] || 1; }
  return { x, y, width, height, strokes, colors, length: Math.round(total), clean: svg, shapes, flips: shapes.flips, boxes: shapes.boxes, viewBox: [x, y, width, height] };
};
function simplify(p, eps) { if (p.length < 3) return p; const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1; const st = [[0, p.length - 1]]; while (st.length) { const [a, b] = st.pop(); let md = 0, mi = 0; const [ax, ay] = p[a], dx = p[b][0] - ax, dy = p[b][1] - ay, l = Math.hypot(dx, dy); for (let i = a + 1; i < b; i++) { const d = l ? Math.abs(dy * (p[i][0] - ax) - dx * (p[i][1] - ay)) / l : Math.hypot(p[i][0] - ax, p[i][1] - ay); if (d > md) { md = d; mi = i; } } if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); } } return p.filter((_, i) => keep[i]); }

window.svgImage = (svg) => new Promise((resolve) => { svg = repairSvg(svg); const img = new Image(); img.onload = () => { const w = img.width || 1024, h = img.height || 1024, k = Math.min(1024 / Math.max(w, h), 4), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); resolve({ image: c.toDataURL('image/jpeg', 0.88).split(',')[1], width: c.width, height: c.height, clean: svg }); }; img.onerror = () => { const d = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror'); resolve({ error: d ? d.textContent.replace(/\s+/g, ' ').slice(0, 240) : 'unbekannter Fehler' }); }; const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(svg); let s = svg; if (vb) { const head = /<svg[^>]*>/.exec(s)[0]; let h2 = head.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/g, ''); h2 = h2.replace('<svg', `<svg width="${vb[1]}" height="${vb[2]}"`); s = s.replace(head, h2); } img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); });
window.__ready = true;
