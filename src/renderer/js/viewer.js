// Shows a finished GLB: it is drawn as a glowing wire model first, then a light plane sweeps up and turns it solid.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const live = []; // browsers allow only a few 3D views at once: older ones turn into a picture
export class Viewer {
  constructor(el, { onFreeze } = {}) {
    this.el = el; this.onFreeze = onFreeze; while (live.length >= 2) live[0].freeze(); live.push(this);
    const r = this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.localClippingEnabled = true; el.prepend(r.domElement);
    this.s = new THREE.Scene(); this.s.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.03).texture; this.s.environmentIntensity = 0.6; this.c = new THREE.PerspectiveCamera(36, 1, 0.01, 1000); this.o = new OrbitControls(this.c, r.domElement); this.o.enableDamping = true; this.o.autoRotate = true; this.o.autoRotateSpeed = 1.3; r.domElement.addEventListener('pointerdown', () => { this.o.autoRotate = false; });
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(el); this.size(); this.t0 = performance.now(); this.tick = this.tick.bind(this); requestAnimationFrame(this.tick);
  }
  size() { const w = this.el.clientWidth || 600, k = this.el.clientHeight || 390; this.r.setSize(w, k); this.c.aspect = w / k; this.c.updateProjectionMatrix(); }
  async load(buf, { build = true } = {}) {
    const g = await new GLTFLoader().parseAsync(buf, ''); const m = g.scene; this.s.add(m); const box = new THREE.Box3().setFromObject(m), c = box.getCenter(new THREE.Vector3()), R = Math.max(1e-4, box.getSize(new THREE.Vector3()).length() / 2);
    const sun = new THREE.DirectionalLight(0xffe7c8, 2.6); sun.position.copy(c).add(new THREE.Vector3(1.3, 2.2, 1.5).multiplyScalar(R)); sun.target.position.copy(c); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = R * 0.004; Object.assign(sun.shadow.camera, { left: -R * 1.4, right: R * 1.4, top: R * 1.4, bottom: -R * 1.4, near: R * 0.05, far: R * 8 }); const rim = new THREE.DirectionalLight(0xff7a30, 1.1); rim.position.copy(c).add(new THREE.Vector3(-2, 0.8, -2).multiplyScalar(R)); rim.target.position.copy(c); this.s.add(sun, sun.target, rim, rim.target);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R * 3, 72), new THREE.ShadowMaterial({ opacity: 0.42 })); floor.rotation.x = -Math.PI / 2; floor.position.set(c.x, box.min.y - R * 0.002, c.z); floor.receiveShadow = true; this.s.add(floor);
    this.c.near = R * 0.01; this.c.far = R * 40; this.c.position.copy(c).add(new THREE.Vector3(0.85, 0.5, 1).normalize().multiplyScalar(R / Math.sin(this.c.fov * Math.PI / 360) * 1.08)); this.o.target.copy(c); this.o.minDistance = R * 0.4; this.o.maxDistance = R * 9; this.c.updateProjectionMatrix();
    if (g.animations.length) { this.mix = new THREE.AnimationMixer(m); g.animations.forEach((a) => this.mix.clipAction(a).play()); }
    const lines = [], mats = new Set(); let tri = 0; m.traverse((o) => { if (!o.isMesh) return; o.castShadow = o.receiveShadow = true; const p = o.geometry; tri += (p.index ? p.index.count : p.attributes.position.count) / 3; for (const x of [].concat(o.material)) mats.add(x); });
    if (!build || document.body.classList.contains('reduced')) return;
    const below = new THREE.Plane(new THREE.Vector3(0, -1, 0), box.min.y), above = new THREE.Plane(new THREE.Vector3(0, 1, 0), -box.min.y); for (const x of mats) x.clippingPlanes = [below];
    const wm = new THREE.LineBasicMaterial({ color: 0xffa64d, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, clippingPlanes: [above] }); if (tri < 400000) m.updateMatrixWorld(true), m.traverse((o) => { if (o.isMesh) { const l = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 12), wm); l.matrixAutoUpdate = false; l.matrix.copy(o.matrixWorld); lines.push(l); } }); lines.forEach((l) => this.s.add(l));
    const ring = new THREE.Mesh(new THREE.RingGeometry(R * 0.2, R * 1.15, 72), new THREE.MeshBasicMaterial({ color: 0xffb454, transparent: true, opacity: 0.16, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.set(c.x, box.min.y, c.z); this.s.add(ring);
    const t0 = performance.now(), H = box.max.y - box.min.y; await new Promise((done) => { this.step = (now) => { const t = (now - t0) / 1000; wm.opacity = Math.min(0.75, t * 1.3); const k = Math.max(0, Math.min(1, (t - 0.9) / 2)), e = k * k * (3 - 2 * k), y = box.min.y + H * 1.02 * e; below.constant = y; above.constant = -y; ring.position.y = y; ring.material.opacity = 0.2 * Math.sin(Math.min(1, k + 0.12) * Math.PI); if (k >= 1) { this.step = null; for (const x of mats) x.clippingPlanes = null; lines.forEach((l) => { this.s.remove(l); l.geometry.dispose(); }); this.s.remove(ring); done(); } }; });
  }
  tick(now) { if (this.dead) return; requestAnimationFrame(this.tick); if (document.hidden) return; const r = this.el.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return; const dt = Math.min(0.05, (now - this.t0) / 1000); this.t0 = now; if (this.step) this.step(now); if (this.mix) this.mix.update(dt); this.o.update(); this.r.render(this.s, this.c); }
  picture() { this.r.render(this.s, this.c); return this.r.domElement.toDataURL('image/png'); }
  freeze() { if (this.dead) return; const src = this.picture(); this.dispose(); if (this.onFreeze) this.onFreeze(src); }
  dispose() { this.dead = true; live.splice(live.indexOf(this), 1); this.ro.disconnect(); this.o.dispose(); this.r.dispose(); this.r.forceContextLoss(); this.r.domElement.remove(); }
}
