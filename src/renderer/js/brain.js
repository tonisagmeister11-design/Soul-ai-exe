// SOUL brain: procedural neural brain (points + synapse network + traveling impulses + particles),
// state-driven animation (standby/listening/thinking/speaking/working/error) and the cinematic intro.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { noise3, fbm3, mulberry32 } from './noise.js';

const STATES = {
  standby:   { activity: 0.25, speed: 0.35, colorA: [0.31, 0.95, 1.0], colorB: [0.16, 0.42, 1.0], rot: 0.05, glow: 0.8 },
  listening: { activity: 0.45, speed: 0.6,  colorA: [0.35, 1.0, 0.86], colorB: [0.1, 0.6, 1.0],  rot: 0.06, glow: 1.0 },
  thinking:  { activity: 1.0,  speed: 1.6,  colorA: [0.55, 0.9, 1.0],  colorB: [0.45, 0.35, 1.0], rot: 0.14, glow: 1.35 },
  speaking:  { activity: 0.6,  speed: 0.9,  colorA: [0.4, 0.97, 1.0],  colorB: [0.2, 0.55, 1.0], rot: 0.07, glow: 1.1 },
  working:   { activity: 0.85, speed: 1.25, colorA: [0.25, 1.0, 0.8],  colorB: [0.2, 0.5, 1.0],  rot: 0.11, glow: 1.25 },
  error:     { activity: 0.7,  speed: 0.8,  colorA: [1.0, 0.35, 0.42], colorB: [1.0, 0.6, 0.25], rot: 0.03, glow: 1.1 },
};

// ---- brain surface (two hemispheres with gyri, cerebellum, brain stem) ----
function brainPoint(rand) {
  // returns {p: Vector3, n: Vector3, region}
  const r = rand();
  if (r < 0.1) { // cerebellum
    const u = rand() * Math.PI * 2, v = Math.acos(2 * rand() - 1);
    const d = new THREE.Vector3(Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u));
    if (d.y > 0.35) d.y *= 0.4;
    const fold = 0.035 * Math.sin(d.y * 38 + noise3(d.x * 3, d.y * 3, d.z * 3) * 2);
    const p = new THREE.Vector3(d.x * 0.62, d.y * 0.32, d.z * 0.42).multiplyScalar(1 + fold).add(new THREE.Vector3(0, -0.52, -0.72));
    return { p, n: d, region: 1 };
  }
  if (r < 0.135) { // brain stem
    const a = rand() * Math.PI * 2, h = rand();
    const rad = 0.13 + 0.03 * (1 - h);
    const p = new THREE.Vector3(Math.cos(a) * rad, -0.42 - h * 0.62, -0.32 - h * 0.18 + Math.sin(a) * rad * 0.8);
    return { p, n: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), region: 2 };
  }
  // cerebrum
  const u = rand() * Math.PI * 2, v = Math.acos(2 * rand() - 1);
  const d = new THREE.Vector3(Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u));
  const side = Math.sign(d.x) || 1;
  let x = d.x * 0.98, y = d.y * 0.8, z = d.z * 1.22;
  if (y < -0.2) y = -0.2 + (y + 0.2) * 0.55;                          // flatter base
  const temporal = Math.exp(-((y + 0.28) ** 2) * 14) * Math.exp(-((z - 0.05) ** 2) * 2.5);
  x += side * temporal * 0.12;                                          // temporal lobes
  z += 0.08 * Math.max(0, d.z) * (1 - Math.abs(d.y));                   // frontal lobe
  const medial = Math.exp(-(d.x * d.x) * 90) * Math.max(0, d.y);        // longitudinal fissure
  y -= medial * 0.16;
  const q = new THREE.Vector3(x, y, z);
  const ridge = 1 - Math.abs(noise3(q.x * 4.2 + side * 7, q.y * 4.2, q.z * 4.2));
  const gyri = 0.055 * Math.pow(ridge, 2.4) + 0.025 * fbm3(q.x * 2.2, q.y * 2.2, q.z * 2.2, 3);
  const lateral = Math.exp(-((y + 0.02 - z * 0.35) ** 2) * 60) * Math.exp(-((Math.abs(x) - 0.9) ** 2) * 12);
  const scale = 1 + gyri - lateral * 0.05;
  q.multiplyScalar(scale);
  q.x += side * 0.035;                                                   // hemispheres apart
  q.y += 0.1;
  return { p: q, n: d.clone(), region: 0 };
}

const pointsVS = `
  uniform float uTime, uIntro, uActivity, uWave, uSpeak, uPixel, uSize;
  attribute vec3 aStart; attribute float aSize; attribute float aSeed; attribute vec3 aNormal; attribute float aRegion;
  varying float vAlpha; varying float vSeed; varying float vGlow;
  float ease(float t) { return t < 0.5 ? 4.0*t*t*t : 1.0 - pow(-2.0*t + 2.0, 3.0) / 2.0; }
  void main() {
    float delay = aSeed * 0.45;
    float k = ease(clamp((uIntro - delay) / 0.55, 0.0, 1.0));
    vec3 p = mix(aStart, position, k);
    float r = length(position);
    float wave = sin(r * 14.0 - uTime * 9.0) * uWave * 0.05 + sin(position.y * 9.0 + uTime * 6.0) * uWave * 0.02;
    float speak = uSpeak * 0.055 * (0.6 + 0.4 * sin(uTime * 22.0 + aSeed * 6.28));
    float breath = 0.008 * sin(uTime * 1.2 + aSeed * 3.0);
    p += aNormal * (wave + speak + breath);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float tw = 0.65 + 0.35 * sin(uTime * (1.5 + aSeed * 3.0) + aSeed * 40.0);
    float act = min(uActivity, 1.0);
    float fire = smoothstep(0.955 - act * 0.08, 1.0, fract(aSeed * 13.37 + uTime * (0.08 + act * 0.3)));
    vGlow = fire;
    gl_PointSize = uSize * aSize * uPixel * (1.0 + fire * 1.3 + uSpeak * 0.25) * (1.0 / -mv.z) * (0.6 + 0.4 * k);
    vAlpha = k * (0.16 + 0.28 * tw) * (0.55 + act * 0.2) + fire * 0.3 * k;
    vSeed = aSeed;
  }`;
const pointsFS = `
  uniform vec3 uColorA, uColorB; uniform float uGlow;
  varying float vAlpha; varying float vSeed; varying float vGlow;
  void main() {
    vec2 c = gl_PointCoord - 0.5; float d = length(c);
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.0, d);
    vec3 col = mix(uColorB, uColorA, fract(vSeed * 7.0)) ;
    col = mix(col, vec3(1.0), vGlow * 0.7);
    gl_FragColor = vec4(col * (0.5 + min(uGlow, 1.4) * 0.22), core * core * vAlpha);
  }`;
const linesVS = `
  uniform float uTime, uIntro, uReveal;
  attribute float aT; attribute float aPhase; attribute float aSpeed; attribute float aLen;
  varying float vT; varying float vPhase; varying float vSpeed; varying float vVis;
  void main() {
    vT = aT; vPhase = aPhase; vSpeed = aSpeed;
    vVis = step(aPhase, uReveal) * smoothstep(0.55, 1.0, uIntro);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const linesFS = `
  uniform float uTime, uActivity, uGlow; uniform vec3 uColorA, uColorB;
  varying float vT; varying float vPhase; varying float vSpeed; varying float vVis;
  void main() {
    float head = fract(uTime * vSpeed * (0.25 + uActivity * 1.1) + vPhase * 7.0);
    float dist = vT - head;
    float spark = exp(-pow(dist * 9.0, 2.0)) * step(0.35 - uActivity * 0.3, fract(vPhase * 31.7));
    float base = 0.035 + 0.04 * uActivity;
    vec3 col = mix(uColorB, uColorA, vT);
    float a = (base + spark * (0.5 + min(uActivity, 1.0) * 0.35)) * vVis;
    gl_FragColor = vec4(mix(col, vec3(1.0), spark * 0.6) * (0.8 + uGlow * 0.4), a);
  }`;
const dustVS = `
  uniform float uTime, uPixel, uFade;
  attribute float aSeed;
  varying float vA;
  void main() {
    vec3 p = position;
    p.y += sin(uTime * 0.2 + aSeed * 30.0) * 0.15;
    p.x += cos(uTime * 0.15 + aSeed * 20.0) * 0.12;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (1.0 + aSeed * 2.5) * uPixel * (6.0 / -mv.z);
    vA = uFade * (0.2 + 0.5 * (0.5 + 0.5 * sin(uTime * (0.5 + aSeed) + aSeed * 50.0)));
  }`;
const dustFS = `
  varying float vA; uniform vec3 uColorA;
  void main() { vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard; gl_FragColor = vec4(uColorA, smoothstep(0.5, 0.0, d) * vA); }`;

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, 'rgba(120,240,255,0.55)'); grd.addColorStop(0.35, 'rgba(60,150,255,0.18)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Brain {
  constructor(container, { reduced = false } = {}) {
    this.container = container;
    this.reduced = reduced;
    this.state = 'standby';
    this.level = 0; this.speak = 0; this.burst = 0;
    this.intro = 0; this.reveal = 0; this.dustFade = 0;
    this.viewOffsetX = 0; this.targetOffsetX = 0;
    this.mouse = new THREE.Vector2();
    this.clock = new THREE.Clock();
    this.cur = { ...STATES.standby, colorA: new THREE.Vector3(...STATES.standby.colorA), colorB: new THREE.Vector3(...STATES.standby.colorB) };
    this.init();
  }

  init() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.reduced, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.reduced ? 1 : 1.75));
    this.renderer.setSize(w, h);
    this.renderer.setClearColor(0x02040a, 1);
    this.container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x02040a, 0.06);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
    this.camera.position.set(0, 0.15, 5.2);
    this.group = new THREE.Group();
    this.scene.add(this.group);

    const rand = mulberry32(1337);
    const N = this.reduced ? 7000 : 16000;
    const pos = new Float32Array(N * 3), start = new Float32Array(N * 3), nor = new Float32Array(N * 3);
    const size = new Float32Array(N), seed = new Float32Array(N), region = new Float32Array(N);
    const samples = [];
    for (let i = 0; i < N; i++) {
      const s = brainPoint(rand);
      // some points slightly inside -> volumetric look
      const depth = rand() < 0.18 ? 0.75 + rand() * 0.2 : 1;
      s.p.multiplyScalar(depth);
      pos.set([s.p.x, s.p.y, s.p.z], i * 3);
      nor.set([s.n.x, s.n.y, s.n.z], i * 3);
      const a = rand() * Math.PI * 2, b = Math.acos(2 * rand() - 1), R = 6 + rand() * 6;
      start.set([Math.sin(b) * Math.cos(a) * R, Math.cos(b) * R * 0.6, Math.sin(b) * Math.sin(a) * R], i * 3);
      size[i] = (depth < 1 ? 0.6 : 1) * (0.55 + Math.pow(rand(), 3) * 1.6);
      seed[i] = rand(); region[i] = s.region;
      if (depth === 1) samples.push(s.p);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aStart', new THREE.BufferAttribute(start, 3));
    g.setAttribute('aNormal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    g.setAttribute('aRegion', new THREE.BufferAttribute(region, 1));
    this.uniforms = {
      uTime: { value: 0 }, uIntro: { value: 0 }, uReveal: { value: 0 }, uActivity: { value: 0.25 }, uWave: { value: 0 }, uSpeak: { value: 0 },
      uPixel: { value: this.renderer.getPixelRatio() }, uSize: { value: 15 }, uGlow: { value: 0.8 },
      uColorA: { value: this.cur.colorA }, uColorB: { value: this.cur.colorB }, uFade: { value: 0 },
    };
    const pm = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: pointsVS, fragmentShader: pointsFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.points = new THREE.Points(g, pm);
    this.group.add(this.points);

    // synapse network: connect nearby neurons
    const M = this.reduced ? 700 : 1500;
    const nodes = [];
    for (let i = 0; i < M; i++) nodes.push(samples[Math.floor(rand() * samples.length)].clone().multiplyScalar(0.985));
    const lp = [], lt = [], lph = [], lsp = [];
    const cell = 0.3, grid = new Map();
    const key = (v) => `${Math.floor(v.x / cell)},${Math.floor(v.y / cell)},${Math.floor(v.z / cell)}`;
    nodes.forEach((n, i) => { const k = key(n); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
    for (let i = 0; i < M; i++) {
      const a = nodes[i]; const cx = Math.floor(a.x / cell), cy = Math.floor(a.y / cell), cz = Math.floor(a.z / cell);
      const cand = [];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const arr = grid.get(`${cx + dx},${cy + dy},${cz + dz}`); if (arr) for (const j of arr) if (j > i) cand.push(j);
      }
      cand.sort((p, q) => a.distanceToSquared(nodes[p]) - a.distanceToSquared(nodes[q]));
      for (const j of cand.slice(0, 3)) {
        const b = nodes[j]; if (a.distanceTo(b) > 0.42) continue;
        // slight curve: split into 4 segments bulging outward
        const mid = a.clone().add(b).multiplyScalar(0.5); mid.multiplyScalar(1.04);
        const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
        const pts = curve.getPoints(4);
        const phase = rand(), speed = 0.4 + rand() * 1.2;
        for (let s = 0; s < 4; s++) {
          lp.push(pts[s].x, pts[s].y, pts[s].z, pts[s + 1].x, pts[s + 1].y, pts[s + 1].z);
          lt.push(s / 4, (s + 1) / 4); lph.push(phase, phase); lsp.push(speed, speed);
        }
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    lg.setAttribute('aT', new THREE.Float32BufferAttribute(lt, 1));
    lg.setAttribute('aPhase', new THREE.Float32BufferAttribute(lph, 1));
    lg.setAttribute('aSpeed', new THREE.Float32BufferAttribute(lsp, 1));
    const lm = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: linesVS, fragmentShader: linesFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.lines = new THREE.LineSegments(lg, lm);
    this.group.add(this.lines);

    // core glow
    const sm = new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    this.glow = new THREE.Sprite(sm); this.glow.scale.set(5.2, 4.4, 1);
    this.group.add(this.glow);

    // holographic rings + platform
    this.rings = new THREE.Group();
    const ringMat = (o) => new THREE.LineBasicMaterial({ color: 0x4ff3ff, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
    const circle = (r, segs = 256, dash = 0) => {
      const pts = [];
      for (let i = 0; i <= segs; i++) { if (dash && (i % dash) > dash / 2) { pts.push(null); continue; } const a = (i / segs) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r)); }
      const segsArr = []; for (let i = 0; i < pts.length - 1; i++) if (pts[i] && pts[i + 1]) segsArr.push(pts[i], pts[i + 1]);
      return new THREE.BufferGeometry().setFromPoints(segsArr);
    };
    const r1 = new THREE.LineSegments(circle(1.9, 256), ringMat(0.22)); r1.position.y = -1.18;
    const r2 = new THREE.LineSegments(circle(2.25, 180, 6), ringMat(0.16)); r2.position.y = -1.18;
    const r3 = new THREE.LineSegments(circle(1.55, 128, 16), ringMat(0.28)); r3.position.y = -1.2;
    const tilt = new THREE.LineSegments(circle(1.75, 256, 40), ringMat(0.12)); tilt.rotation.set(1.2, 0.3, 0.2);
    this.rings.add(r1, r2, r3, tilt); this.ringParts = [r1, r2, r3, tilt];
    this.group.add(this.rings);

    // ambient dust
    const D = this.reduced ? 500 : 1600;
    const dp = new Float32Array(D * 3), ds = new Float32Array(D);
    for (let i = 0; i < D; i++) { dp.set([(rand() - 0.5) * 16, (rand() - 0.5) * 9, (rand() - 0.5) * 12 - 1], i * 3); ds[i] = rand(); }
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dg.setAttribute('aSeed', new THREE.BufferAttribute(ds, 1));
    this.dust = new THREE.Points(dg, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: dustVS, fragmentShader: dustFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(this.dust);

    // post-processing
    if (!this.reduced) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.7, 0.55, 0.18);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.group.rotation.y = -0.5;
    addEventListener('resize', () => this.resize());
    addEventListener('pointermove', (e) => { this.mouse.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5); });
    this.renderer.setAnimationLoop(() => this.frame());
  }

  resize() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) { this.composer.setSize(w, h); }
    this.applyViewOffset();
  }
  /** Shift the brain so it is centered in the free area left of the chat panel. */
  setFocusOffset(px) { this.targetOffsetX = px; }
  applyViewOffset() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    if (Math.abs(this.viewOffsetX) < 0.5) this.camera.clearViewOffset();
    else this.camera.setViewOffset(w, h, this.viewOffsetX, 0, w, h);
  }
  setState(s) { if (STATES[s]) this.state = s; }
  setLevel(v) { this.level = Math.max(0, Math.min(1, v)); }
  setSpeak(v) { this.speak = Math.max(0, Math.min(1, v)); }
  pulse(strength = 1) { this.burst = Math.min(1.5, this.burst + strength); }
  setReduced(r) { if (r !== this.reduced) { this.reduced = r; } }

  /** Cinematic intro. Returns a controller {skip(), done: Promise}. */
  playIntro({ onTitle } = {}) {
    const t0 = performance.now();
    let skipped = false, resolve;
    const done = new Promise((r) => (resolve = r));
    const DUR = 4.6;
    this.introAnim = (now) => {
      const t = skipped ? DUR : (now - t0) / 1000;
      this.dustFade = Math.min(1, t / 1.0);
      this.reveal = Math.min(1, Math.max(0, (t - 0.5) / 1.8));
      this.intro = Math.min(1, Math.max(0, (t - 1.0) / 2.6));
      if (t > 2.6 && t < 3.1 && !this._flashed) { this._flashed = true; this.pulse(1.4); }
      if (t > 3.0 && !this._titled) { this._titled = true; onTitle && onTitle(); }
      this.camera.position.z = 5.2 + (1 - this.intro) * 2.4;
      if (t >= DUR) { this.introAnim = null; this.camera.position.z = 5.2; resolve(); }
    };
    return { skip: () => { skipped = true; if (!this._titled) { this._titled = true; onTitle && onTitle(); } }, done };
  }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const now = performance.now();
    if (this.introAnim) this.introAnim(now);
    const u = this.uniforms;
    u.uTime.value += dt;
    const target = STATES[this.state];
    const k = 1 - Math.pow(0.02, dt);
    this.cur.activity += (target.activity + this.burst * 0.25 - this.cur.activity) * k;
    this.cur.speed += (target.speed - this.cur.speed) * k;
    this.cur.rot += (target.rot - this.cur.rot) * k;
    this.cur.glow += (target.glow - this.cur.glow) * k;
    this.cur.colorA.lerp(new THREE.Vector3(...target.colorA), k * 0.8);
    this.cur.colorB.lerp(new THREE.Vector3(...target.colorB), k * 0.8);
    this.burst *= Math.pow(0.15, dt);
    u.uActivity.value = Math.min(1.4, this.cur.activity);
    u.uGlow.value = this.cur.glow + this.burst * 0.3;
    u.uWave.value += ((this.state === 'listening' ? 0.25 + this.level * 1.6 : 0) - u.uWave.value) * Math.min(1, dt * 12);
    u.uSpeak.value += ((this.state === 'speaking' ? this.speak : 0) - u.uSpeak.value) * Math.min(1, dt * 18);
    u.uIntro.value = this.intro; u.uReveal.value = this.reveal; u.uFade.value = this.dustFade;
    this.glow.material.opacity = (0.08 + Math.min(1, this.cur.activity) * 0.1 + u.uSpeak.value * 0.1) * this.intro;

    this.group.rotation.y += dt * this.cur.rot * (1 + this.cur.activity * 0.6);
    this.group.rotation.x += ((-this.mouse.y * 0.18 + 0.08) - this.group.rotation.x) * 0.03;
    this.group.position.y = Math.sin(u.uTime.value * 0.6) * 0.05;
    this.ringParts[0].rotation.y += dt * 0.12; this.ringParts[1].rotation.y -= dt * 0.08 * (1 + this.cur.activity);
    this.ringParts[2].rotation.y += dt * 0.3 * (0.5 + this.cur.activity); this.ringParts[3].rotation.z += dt * 0.1;
    for (const r of this.ringParts) r.material.opacity = (r === this.ringParts[3] ? 0.1 : 0.2) * (0.6 + this.cur.activity * 0.6) * this.intro;
    if (this.state === 'error') this.group.position.x = Math.sin(u.uTime.value * 40) * 0.006 * this.cur.activity;
    else this.group.position.x = 0;
    this.camera.position.x += (this.mouse.x * 0.35 - this.camera.position.x) * 0.02;
    this.camera.lookAt(0, 0, 0);

    if (Math.abs(this.viewOffsetX - this.targetOffsetX) > 0.5) { this.viewOffsetX += (this.targetOffsetX - this.viewOffsetX) * Math.min(1, dt * 3); this.applyViewOffset(); }
    if (this.bloom) this.bloom.strength = 0.5 + Math.min(1, this.cur.activity) * 0.22 + this.burst * 0.15;
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
}
