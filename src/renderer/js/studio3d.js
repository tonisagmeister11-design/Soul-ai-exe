// SOUL 3D studio: builds a model from SOUL's part specification step by step (every step shown is a
// real construction step of the actual mesh), presents it interactively and exports GLB/glTF/OBJ/STL.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mulberry32 } from './noise.js';

const DEG = Math.PI / 180;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let liveViewers = [];
const MAX_LIVE = 3;

// ---------- procedural textures (real canvas textures embedded in the export) ----------
function proceduralTexture(kind, scale = 1) {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); const r = mulberry32(kind.length * 977 + 3);
  g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, S, S);
  const line = (x1, y1, x2, y2, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  switch (kind) {
    case 'brushed_metal':
      for (let y = 0; y < S; y++) { const v = 200 + r() * 55; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, S, 1); }
      for (let i = 0; i < 400; i++) { const y = r() * S, v = 170 + r() * 85; line(0, y, S, y + (r() - 0.5) * 4, `rgba(${v},${v},${v},0.35)`, 1); }
      break;
    case 'carbon': {
      const n = 16, s = S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const horiz = (i + j) % 2 === 0; const grd = horiz ? g.createLinearGradient(i * s, 0, i * s + s, 0) : g.createLinearGradient(0, j * s, 0, j * s + s);
        grd.addColorStop(0, '#6a6a6a'); grd.addColorStop(0.5, '#e8e8e8'); grd.addColorStop(1, '#6a6a6a'); g.fillStyle = grd; g.fillRect(i * s, j * s, s, s);
      }
      break;
    }
    case 'grid': for (let i = 0; i <= S; i += 32) { line(i, 0, i, S, '#7a7a7a', 2); line(0, i, S, i, '#7a7a7a', 2); } break;
    case 'panels':
      for (let i = 0; i < 14; i++) { const x = Math.floor(r() * 8) * 64, y = Math.floor(r() * 8) * 64, w = 64 * (1 + Math.floor(r() * 3)), h = 64 * (1 + Math.floor(r() * 2)); g.strokeStyle = '#8a8a8a'; g.lineWidth = 3; g.strokeRect(x + 2, y + 2, w - 4, h - 4); g.fillStyle = '#9a9a9a'; for (const [px, py] of [[x + 8, y + 8], [x + w - 8, y + 8], [x + 8, y + h - 8], [x + w - 8, y + h - 8]]) { g.beginPath(); g.arc(px, py, 2.5, 0, 7); g.fill(); } }
      break;
    case 'hex': {
      const R = 24, hh = Math.sqrt(3) * R; g.strokeStyle = '#808080'; g.lineWidth = 2.5;
      for (let y = -hh; y < S + hh; y += hh) for (let x = -R * 3, k = 0; x < S + R * 3; x += R * 1.5, k++) {
        const cy = y + (k % 2 ? hh / 2 : 0); g.beginPath(); for (let a = 0; a < 7; a++) { const ang = a * Math.PI / 3; g.lineTo(x + Math.cos(ang) * R, cy + Math.sin(ang) * R); } g.stroke();
      }
      break;
    }
    case 'stripes': for (let i = 0; i < S; i += 48) { g.fillStyle = '#8c8c8c'; g.fillRect(i, 0, 22, S); } break;
    case 'circuit':
      g.fillStyle = '#333'; g.fillRect(0, 0, S, S);
      for (let i = 0; i < 90; i++) {
        let x = Math.floor(r() * 16) * 32, y = Math.floor(r() * 16) * 32; g.strokeStyle = '#f0f0f0'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y);
        for (let s = 0; s < 4; s++) { if (r() < 0.5) x += (r() < 0.5 ? -1 : 1) * 32 * (1 + Math.floor(r() * 3)); else y += (r() < 0.5 ? -1 : 1) * 32 * (1 + Math.floor(r() * 3)); g.lineTo(x, y); }
        g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill();
      }
      break;
    case 'wood':
      for (let y = 0; y < S; y++) { const v = 150 + 60 * Math.sin(y * 0.09 + Math.sin(y * 0.013) * 6) * 0.5 + r() * 18; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, S, 1); }
      break;
    case 'fabric': for (let i = 0; i < S; i += 6) { line(i, 0, i, S, 'rgba(120,120,120,0.35)', 2); line(0, i, S, i, 'rgba(255,255,255,0.25)', 2); } break;
    default: // noise
      { const img = g.getImageData(0, 0, S, S); for (let i = 0; i < img.data.length; i += 4) { const v = 190 + r() * 65; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; } g.putImageData(img, 0, 0); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(scale, scale); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.name = kind;
  return t;
}

function makeMaterial(m) {
  const mat = new THREE.MeshPhysicalMaterial({
    name: m.id, color: new THREE.Color(m.color || '#888888'),
    metalness: m.metalness ?? 0.2, roughness: m.roughness ?? 0.5,
    emissive: new THREE.Color(m.emissive || '#000000'), emissiveIntensity: m.emissive ? (m.emissive_intensity ?? 1.5) : 0,
    transparent: (m.opacity ?? 1) < 1 || (m.transmission ?? 0) > 0, opacity: m.opacity ?? 1,
    transmission: m.transmission ?? 0, thickness: m.transmission ? 0.2 : 0, flatShading: !!m.flat_shading,
    side: THREE.DoubleSide,
  });
  if (m.texture && m.texture !== 'none') {
    const tex = proceduralTexture(m.texture, m.texture_scale || 2);
    mat.map = tex;
    if (m.texture === 'circuit' && m.emissive) mat.emissiveMap = tex;
    if (m.texture === 'brushed_metal') mat.roughnessMap = tex;
  }
  return mat;
}

function makeGeometry(p) {
  const s = p.size || [];
  const seg = p.segments || 48;
  const v2 = (arr) => (arr || []).map(([x, y]) => new THREE.Vector2(x, y));
  switch (p.shape) {
    case 'box': return new THREE.BoxGeometry(s[0] ?? 1, s[1] ?? 1, s[2] ?? 1, 2, 2, 2);
    case 'rounded_box': return new RoundedBoxGeometry(s[0] ?? 1, s[1] ?? 1, s[2] ?? 1, 4, Math.min(s[3] ?? 0.05, Math.min(s[0] ?? 1, s[1] ?? 1, s[2] ?? 1) / 2 - 1e-4));
    case 'sphere': return new THREE.SphereGeometry(s[0] ?? 0.5, seg, Math.max(12, seg / 2));
    case 'hemisphere': return new THREE.SphereGeometry(s[0] ?? 0.5, seg, Math.max(8, seg / 4), 0, Math.PI * 2, 0, Math.PI / 2);
    case 'cylinder': return new THREE.CylinderGeometry(s[0] ?? 0.5, s[1] ?? s[0] ?? 0.5, s[2] ?? 1, seg, 1);
    case 'cone': return new THREE.ConeGeometry(s[0] ?? 0.5, s[1] ?? 1, seg);
    case 'torus': return new THREE.TorusGeometry(s[0] ?? 0.5, s[1] ?? 0.1, 24, Math.max(32, seg * 2));
    case 'torus_knot': return new THREE.TorusKnotGeometry(s[0] ?? 0.4, s[1] ?? 0.1, 160, 20);
    case 'capsule': return new THREE.CapsuleGeometry(s[0] ?? 0.2, s[1] ?? 0.6, 8, Math.max(16, seg / 2));
    case 'plane': return new THREE.PlaneGeometry(s[0] ?? 1, s[1] ?? 1);
    case 'ring': return new THREE.RingGeometry(s[0] ?? 0.3, s[1] ?? 0.5, seg);
    case 'icosahedron': return new THREE.IcosahedronGeometry(s[0] ?? 0.5, 0);
    case 'octahedron': return new THREE.OctahedronGeometry(s[0] ?? 0.5, 0);
    case 'dodecahedron': return new THREE.DodecahedronGeometry(s[0] ?? 0.5, 0);
    case 'tetrahedron': return new THREE.TetrahedronGeometry(s[0] ?? 0.5, 0);
    case 'lathe': {
      const pts = v2(p.points); if (pts.length < 2) throw new Error(`${p.name}: lathe braucht points`);
      return new THREE.LatheGeometry(pts, seg);
    }
    case 'extrude': {
      const pts = v2(p.points); if (pts.length < 3) throw new Error(`${p.name}: extrude braucht >= 3 points`);
      const shape = new THREE.Shape(pts); const depth = p.depth ?? 0.1, bev = p.bevel ?? 0;
      const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bev > 0, bevelSize: bev, bevelThickness: bev, bevelSegments: 3, curveSegments: 24 });
      g.translate(0, 0, -depth / 2); return g;
    }
    case 'tube': {
      const path = (p.path || []).map(([x, y, z]) => new THREE.Vector3(x, y, z)); if (path.length < 2) throw new Error(`${p.name}: tube braucht path`);
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), Math.max(32, path.length * 16), s[0] ?? 0.03, 12, false);
    }
    default: throw new Error('Unbekannte Form: ' + p.shape);
  }
}

function countGeo(g) {
  const v = g.attributes.position.count;
  const t = g.index ? g.index.count / 3 : v / 3;
  return { v, t: Math.round(t) };
}

/** Viewer instance bound to a DOM container (one WebGL context). */
export class Studio {
  constructor(container, { onPhase, onStats } = {}) {
    this.el = container; this.onPhase = onPhase || (() => {}); this.onStats = onStats || (() => {});
    const w = container.clientWidth || 600, h = container.clientHeight || 400;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x030a14, 1);
    container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x030a14, 12, 40);
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.01, 200);
    this.camera.position.set(6, 4, 8);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true; this.controls.enabled = false;
    this.helpers = new THREE.Group(); this.scene.add(this.helpers);
    this.model = new THREE.Group(); this.model.name = 'model'; this.scene.add(this.model);
    this.lightsGroup = new THREE.Group(); this.scene.add(this.lightsGroup);
    this.ambient = new THREE.HemisphereLight(0x9fdcff, 0x0a1220, 0.55); this.scene.add(this.ambient);
    this.anims = []; this.tweens = []; this.orbit = false; this.disposed = false;
    this.camTarget = null;
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(container);
    this.renderer.setAnimationLoop(() => this.tick());
    this.clock = new THREE.Clock();
    liveViewers.push(this);
    while (liveViewers.filter((v) => !v.disposed).length > MAX_LIVE) { const old = liveViewers.find((v) => !v.disposed); old.freeze(); }
  }
  resize() { const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return; this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer.setSize(w, h); }
  tween(dur, fn) { return new Promise((res) => this.tweens.push({ t: 0, dur, fn, res })); }
  tick() {
    if (this.disposed) return;
    const dt = Math.min(0.05, this.clock.getDelta());
    for (const tw of [...this.tweens]) { tw.t += dt; const k = Math.min(1, tw.t / tw.dur); tw.fn(k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2); if (k >= 1) { this.tweens.splice(this.tweens.indexOf(tw), 1); tw.res(); } }
    if (this.camTarget) { this.camera.position.lerp(this.camTarget.pos, Math.min(1, dt * 2.2)); this.controls.target.lerp(this.camTarget.look, Math.min(1, dt * 2.2)); }
    if (this.orbit) { const t = this.controls.target, p = this.camera.position.clone().sub(t); p.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.35); this.camera.position.copy(t).add(p); }
    const time = this.clock.elapsedTime;
    for (const a of this.anims) a(time, dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
  freeze() {
    if (this.disposed) return;
    const url = this.renderer.domElement.toDataURL('image/png');
    this.dispose();
    const img = document.createElement('img'); img.className = 'snap'; img.src = url; this.el.appendChild(img);
    this.el.dispatchEvent(new CustomEvent('frozen'));
  }
  dispose() {
    this.disposed = true; this.renderer.setAnimationLoop(null); this.ro.disconnect();
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); });
    this.renderer.dispose(); this.renderer.forceContextLoss(); this.renderer.domElement.remove();
    liveViewers = liveViewers.filter((v) => v !== this);
  }
  frame(box) {
    const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z, 0.2);
    const dist = r * 1.9 + 0.5;
    return { pos: new THREE.Vector3(center.x + dist * 0.75, center.y + dist * 0.45, center.z + dist), look: center, r };
  }

  // ---------- phases ----------
  async phaseWorkspace(extent = 4) {
    this.onPhase('workspace', 'PHASE 1 · 3D WORKSPACE');
    const grid = new THREE.GridHelper(extent * 4, 40, 0x2fd6ff, 0x0f3550);
    grid.material.transparent = true; grid.material.opacity = 0; this.helpers.add(grid);
    const axes = new THREE.AxesHelper(extent * 0.6); axes.material.transparent = true; axes.material.opacity = 0; this.helpers.add(axes);
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(extent * 0.9, extent * 0.95, 0.06, 96), new THREE.MeshStandardMaterial({ color: 0x0a1a2a, metalness: 0.7, roughness: 0.35, transparent: true, opacity: 0 }));
    plat.position.y = -0.031; plat.receiveShadow = true; this.helpers.add(plat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(extent * 0.92, 0.012, 8, 160), new THREE.MeshBasicMaterial({ color: 0x4ff3ff, transparent: true, opacity: 0 }));
    ring.rotation.x = Math.PI / 2; this.helpers.add(ring);
    this.platform = { grid, axes, plat, ring };
    this.camTarget = { pos: new THREE.Vector3(extent * 1.0, extent * 0.75, extent * 1.35), look: new THREE.Vector3(0, extent * 0.3, 0) };
    await this.tween(0.6, (k) => { grid.material.opacity = 0.55 * k; grid.scale.setScalar(0.3 + 0.7 * k); });
    await this.tween(0.35, (k) => { axes.material.opacity = k; });
    await this.tween(0.6, (k) => { plat.material.opacity = 0.9 * k; ring.material.opacity = k; plat.scale.set(k, 1, k); ring.scale.setScalar(k); });
  }

  /** Construct parts: vertices -> edges -> faces for every real part of the spec. */
  async phaseGeometry(spec, opts) {
    const { budgetMs = 9000 } = opts || {};
    const parts = spec.parts;
    const objects = new Map(); // name -> Object3D (first instance)
    const gray = new THREE.MeshStandardMaterial({ color: 0x6f8797, metalness: 0.1, roughness: 0.8, transparent: true, opacity: 0, flatShading: true });
    let vSum = 0, tSum = 0;
    const per = Math.max(25, Math.min(420, budgetMs / Math.max(1, parts.length)));
    this.meshes = [];
    for (let i = 0; i < parts.length; i++) {
      if (this.cancelled) throw new Error('abgebrochen');
      const p = parts[i];
      this.onPhase(i < parts.length * 0.35 ? 'geometry' : 'mesh', (i < parts.length * 0.35 ? 'PHASE 2 · INITIAL GEOMETRY' : 'PHASE 3 · MESH DEVELOPMENT') + `  ·  ${p.name}`);
      let geo;
      try { geo = makeGeometry(p); } catch (e) { console.warn(e); this.onStats({ warn: e.message }); continue; }
      geo.computeBoundingBox();
      const parent = p.parent && objects.get(p.parent) ? objects.get(p.parent) : this.model;
      const count = p.repeat ? p.repeat.count : 1;
      const created = [];
      for (let k = 0; k < count; k++) {
        const mesh = new THREE.Mesh(geo, gray.clone());
        mesh.name = count > 1 ? `${p.name}_${k + 1}` : p.name;
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.userData.materialId = p.material;
        const pos = new THREE.Vector3(...(p.position || [0, 0, 0]));
        const rot = new THREE.Euler(...(p.rotation || [0, 0, 0]).map((a) => a * DEG));
        if (p.scale) mesh.scale.set(...p.scale);
        let holder = mesh;
        if (p.repeat && k > 0) {
          const off = p.repeat.offset || [0, 0, 0], rs = p.repeat.rotate || [0, 0, 0];
          if (p.repeat.around) {
            const pivot = new THREE.Group(); pivot.name = mesh.name + '_pivot';
            pivot.position.set(...p.repeat.around);
            pivot.rotation.set(rs[0] * k * DEG, rs[1] * k * DEG, rs[2] * k * DEG);
            mesh.position.copy(pos).sub(new THREE.Vector3(...p.repeat.around)).add(new THREE.Vector3(off[0] * k, off[1] * k, off[2] * k));
            mesh.rotation.copy(rot); pivot.add(mesh); holder = pivot;
          } else {
            mesh.position.copy(pos).add(new THREE.Vector3(off[0] * k, off[1] * k, off[2] * k));
            mesh.rotation.set(rot.x + rs[0] * k * DEG, rot.y + rs[1] * k * DEG, rot.z + rs[2] * k * DEG);
          }
        } else if (p.repeat && p.repeat.around) {
          mesh.position.copy(pos); mesh.rotation.copy(rot);
        } else { mesh.position.copy(pos); mesh.rotation.copy(rot); }
        parent.add(holder);
        created.push(mesh); this.meshes.push(mesh);
      }
      if (!objects.has(p.name)) objects.set(p.name, created[0]);
      const c = countGeo(geo); vSum += c.v * count; tSum += c.t * count;
      // visualize the real vertices, edges and faces of this part
      const ptsMat = new THREE.PointsMaterial({ color: 0x8ff6ff, size: 0.035, transparent: true, opacity: 0, sizeAttenuation: true });
      const edgeMat = new THREE.LineBasicMaterial({ color: 0x4ff3ff, transparent: true, opacity: 0 });
      const edgesGeo = new THREE.EdgesGeometry(geo, 20);
      const vis = created.map((m) => { const pts = new THREE.Points(geo, ptsMat); const ed = new THREE.LineSegments(edgesGeo, edgeMat); m.add(pts, ed); return [pts, ed]; });
      created.forEach((m) => { m.material.opacity = 0; });
      const d = per / 1000;
      await this.tween(d * 0.35, (k) => { ptsMat.opacity = k; });
      await this.tween(d * 0.35, (k) => { edgeMat.opacity = k * 0.9; });
      await this.tween(d * 0.3, (k) => { created.forEach((m) => { m.material.opacity = 0.85 * k; }); ptsMat.opacity = 1 - k * 0.8; });
      setTimeout(() => this.tween(0.6, (k) => { ptsMat.opacity = 0.2 * (1 - k); edgeMat.opacity = 0.9 * (1 - k) + 0.12 * k; }).then(() => { vis.forEach(([pts]) => pts.parent && pts.parent.remove(pts)); }), 300);
      this.onStats({ parts: i + 1, total: parts.length, vertices: vSum, triangles: tSum });
      this.edgeVis = (this.edgeVis || []).concat(vis.map(([, ed]) => ed));
    }
    const box = new THREE.Box3().setFromObject(this.model);
    this.camTarget = this.frame(box);
    return { vertices: vSum, triangles: tSum, objects };
  }

  async phaseMaterials(spec) {
    this.onPhase('materials', 'PHASE 4 · MATERIALS & TEXTURES');
    const mats = new Map(spec.materials.map((m) => [m.id, makeMaterial(m)]));
    const fallback = makeMaterial({ id: 'default', color: '#8a96a3', metalness: 0.3, roughness: 0.5 });
    const groups = new Map();
    for (const m of this.meshes) { const id = m.userData.materialId; if (!groups.has(id)) groups.set(id, []); groups.get(id).push(m); }
    for (const [id, meshes] of groups) {
      const target = mats.get(id) || fallback;
      this.onPhase('materials', `PHASE 4 · MATERIALS & TEXTURES  ·  ${id}${target.map ? ' (' + target.map.name + ')' : ''}`);
      const tmp = target.clone(); tmp.transparent = true; tmp.opacity = 0;
      meshes.forEach((m) => { m.userData.gray = m.material; m.material = tmp; });
      await this.tween(0.35, (k) => { tmp.opacity = (target.opacity ?? 1) * k; meshes.forEach((m) => { m.userData.gray.opacity = 0.85 * (1 - k); }); });
      meshes.forEach((m) => { m.material = target; m.userData.gray.dispose(); });
    }
    for (const ed of this.edgeVis || []) ed.parent && ed.parent.remove(ed);
    this.materials = mats;
  }

  async phaseLighting(spec, box) {
    this.onPhase('lighting', 'PHASE 5 · LIGHTING & RENDERING');
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z, 0.5);
    const key = new THREE.DirectionalLight(0xffffff, 0); key.position.set(c.x + r * 1.5, c.y + r * 2.2, c.z + r * 1.2); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); const sc = key.shadow.camera; sc.left = sc.bottom = -r * 1.5; sc.right = sc.top = r * 1.5; sc.near = 0.1; sc.far = r * 8; key.target.position.copy(c);
    const rim = new THREE.DirectionalLight(0x4ff3ff, 0); rim.position.set(c.x - r * 1.8, c.y + r, c.z - r * 1.6);
    const fill = new THREE.PointLight(0x3a8bff, 0, r * 6); fill.position.set(c.x - r, c.y + r * 0.3, c.z + r * 1.4);
    this.lightsGroup.add(key, key.target, rim, fill);
    const extra = (spec.lights || []).map((l) => {
      let L; const col = new THREE.Color(l.color || '#ffffff'); const I = l.intensity ?? 1;
      if (l.type === 'point') L = new THREE.PointLight(col, 0, r * 4); else if (l.type === 'spot') L = new THREE.SpotLight(col, 0); else if (l.type === 'directional') L = new THREE.DirectionalLight(col, 0); else if (l.type === 'hemisphere') L = new THREE.HemisphereLight(col, 0x101820, 0); else L = new THREE.AmbientLight(col, 0);
      if (l.position && L.position) L.position.set(...l.position); L.userData.I = I; this.lightsGroup.add(L); return L;
    });
    if (spec.background) { this.renderer.setClearColor(new THREE.Color(spec.background), 1); this.scene.fog.color = new THREE.Color(spec.background); }
    await this.tween(1.0, (k) => { key.intensity = 2.4 * k; rim.intensity = 1.3 * k; fill.intensity = 6 * k * r; this.scene.environmentIntensity = 0.9 * k; for (const L of extra) L.intensity = L.userData.I * k; this.ambient.intensity = 0.55 - 0.25 * k; });
  }

  setupAnimations(spec, objects) {
    for (const a of spec.animations || []) {
      const o = objects.get(a.part); if (!o) continue;
      const axis = a.axis || 'y', sp = a.speed ?? 1;
      const base = { p: o.position.clone(), r: o.rotation.clone() };
      if (a.type === 'rotate') this.anims.push((t, dt) => { o.rotation[axis] += dt * sp; });
      if (a.type === 'bob') this.anims.push((t) => { o.position[axis] = base.p[axis] + Math.sin(t * sp * 2) * 0.05; });
      if (a.type === 'pulse' || a.type === 'blink') {
        const mat = o.material; if (mat && 'emissiveIntensity' in mat) { const e0 = mat.emissiveIntensity || 1.5; this.anims.push((t) => { mat.emissiveIntensity = a.type === 'blink' ? (Math.sin(t * sp * 6) > 0 ? e0 : 0.1) : e0 * (0.65 + 0.35 * Math.sin(t * sp * 3)); }); }
      }
    }
  }

  async presentation(box) {
    this.onPhase('final', 'PHASE 6 · FINAL MODEL');
    const f = this.frame(box);
    this.camTarget = { pos: f.pos.clone().multiplyScalar(0.92), look: f.look };
    this.orbit = true;
    await sleep(1600);
    this.camTarget = null; this.controls.enabled = true;
    this.controls.target.copy(f.look);
    this.renderer.domElement.addEventListener('pointerdown', () => { this.orbit = false; }, { once: true });
  }

  async exportFiles(formats) {
    this.onPhase('export', 'PHASE 7 · EXPORT');
    const out = {};
    const root = this.model;
    root.updateMatrixWorld(true);
    const anims = this.anims; this.anims = []; // export the static pose
    if (formats.includes('glb')) out.glb = new Uint8Array(await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true }));
    if (formats.includes('gltf')) out.gltf = JSON.stringify(await new GLTFExporter().parseAsync(root, { binary: false, onlyVisible: true }));
    if (formats.includes('obj')) out.obj = new OBJExporter().parse(root);
    if (formats.includes('stl')) { const dv = new STLExporter().parse(root, { binary: true }); out.stl = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength).slice(); }
    this.anims = anims;
    return out;
  }

  previewPng() { this.renderer.render(this.scene, this.camera); return this.renderer.domElement.toDataURL('image/png'); }

  /** Load an existing GLB (re-activate a frozen viewer or Blender output). */
  async loadGlb(arrayBuffer) {
    const gltf = await new GLTFLoader().parseAsync(arrayBuffer, '');
    this.model.add(gltf.scene);
    const box = new THREE.Box3().setFromObject(this.model);
    const r = Math.max(...box.getSize(new THREE.Vector3()).toArray(), 0.5);
    await this.phaseWorkspaceQuick(r);
    const pmrem = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(r * 1.5, r * 2.2, r * 1.2); this.lightsGroup.add(key);
    const f = this.frame(box); this.camera.position.copy(f.pos); this.controls.target.copy(f.look); this.controls.enabled = true;
    gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
  }
  async phaseWorkspaceQuick(r) {
    const grid = new THREE.GridHelper(r * 6, 40, 0x2fd6ff, 0x0f3550); grid.material.transparent = true; grid.material.opacity = 0.45; this.helpers.add(grid);
  }
}

/** Run the full honest build pipeline for a spec. */
export async function buildInStudio(studio, spec, formats, hooks = {}) {
  const t0 = performance.now();
  // estimate the model extent from the spec (positions + half sizes) to frame the workspace before geometry exists
  const approx = Math.max(0.6, ...spec.parts.map((p) => Math.max(...(p.position || [0, 0, 0]).map(Math.abs)) + Math.max(...(p.size || [0.5]).map(Math.abs)) / 2));
  await studio.phaseWorkspace(Math.min(12, approx * 1.25));
  const geo = await studio.phaseGeometry(spec, { budgetMs: Math.min(14000, Math.max(3500, spec.parts.length * 140)) });
  await studio.phaseMaterials(spec);
  const box = new THREE.Box3().setFromObject(studio.model);
  if (studio.platform) { const s = box.getSize(new THREE.Vector3()); const ext = Math.max(s.x, s.z) * 0.75 + 0.3; studio.platform.plat.scale.set(ext / (studio.platform.plat.geometry.parameters.radiusTop), 1, ext / studio.platform.plat.geometry.parameters.radiusTop); studio.platform.ring.scale.setScalar(ext / studio.platform.ring.geometry.parameters.radius); }
  await studio.phaseLighting(spec, box);
  studio.setupAnimations(spec, geo.objects);
  hooks.beforePresentation && hooks.beforePresentation();
  await studio.presentation(box);
  const files = await studio.exportFiles(formats);
  const preview = studio.previewPng();
  return { files, preview, stats: { parts: spec.parts.length, meshes: studio.meshes.length, vertices: geo.vertices, triangles: geo.triangles, materials: spec.materials.length, buildMs: Math.round(performance.now() - t0) } };
}
