// The being: one swarm of glowing points that is Soul's brain and turns into whatever Soul is really doing
// (globe while browsing, brackets while coding, eye while looking at the screen ...). Agents circle it as satellites.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { form } from './shapes.js';
import { mulberry32 } from './noise.js';

const MOOD = { // colours: deep, bright, hot · e = energy
  standby: { c: [0xc2410c, 0xffb454, 0xfff1d6], e: 0.25 }, thinking: { c: [0xe0531f, 0xffc56b, 0xffffff], e: 1 }, speaking: { c: [0xd9480f, 0xffc873, 0xfff6e6], e: 0.6 },
  working: { c: [0xf0430f, 0xff9a3d, 0xffe9c4], e: 0.85 }, listening: { c: [0x2f7f9e, 0x9fe3ff, 0xffffff], e: 0.45 }, sleeping: { c: [0x4a2a18, 0x9a6a3c, 0xd8b98e], e: 0.08 }, error: { c: [0x8f1020, 0xff4b45, 0xffc2b8], e: 0.7 },
};
const VS = `
uniform float uTime,uMorph,uSwirl,uLevel,uSpeak,uEnergy,uPixel,uSize,uFocus,uBlur,uHalo,uHush,uGain; uniform vec4 uPulse[4]; uniform vec3 uC1,uC2,uC3;
attribute vec3 aFrom; attribute vec4 aSeed; varying vec3 vC; varying float vA;
vec3 flow(vec3 p,float t){return vec3(sin(p.y*1.7+t)+cos(p.z*1.3-t*.7),sin(p.z*1.5+t*.8)+cos(p.x*1.9+t*.6),sin(p.x*1.6-t*.9)+cos(p.y*1.4+t));}
void main(){
  float D=.55, k=clamp((uMorph*(1.+D)-aSeed.x*D),0.,1.); k=k*k*(3.-2.*k); k=k*k*(3.-2.*k);
  vec3 p=mix(aFrom,position,k); float mid=sin(k*3.14159);
  p+=flow(p*1.3+aSeed.xyz*.7,uTime*.5)*mid*uSwirl*(.2+aSeed.y*.35);
  p+=flow(p*2.1+aSeed.z,uTime*.32)*(.007+.012*uEnergy);
  float R=length(p); vec3 dir=p/max(R,1e-3);
  p+=dir*uSpeak*.13*(.5+.5*sin(R*8.-uTime*13.+aSeed.y*1.6))*(.4+aSeed.z);
  p+=dir*uLevel*.3*aSeed.z*aSeed.z*(.55+.45*sin(atan(p.y,p.x)*9.+uTime*5.));
  float fire=0.; for(int i=0;i<4;i++){float w=(uTime-uPulse[i].w)*2.3; if(w<0.||w>5.) continue; float d=distance(p,uPulse[i].xyz); fire+=exp(-pow((d-w)*4.6,2.))*exp(-w*.62);}
  p+=dir*fire*.07;
  float stray=step(.968,aSeed.w)*uHalo; if(stray>.0){float a=uTime*(.08+aSeed.y*.22)+aSeed.x*6.283,O=1.55+aSeed.z*1.5; vec3 o=vec3(cos(a)*O,sin(a*2.+aSeed.x*9.)*.16+cos(a)*O*.28+(aSeed.y-.5)*.24,sin(a)*O); p=mix(p,o,stray);}
  vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv; float z=-mv.z, coc=abs(z-uFocus)*uBlur;
  float tw=.5+.5*sin(uTime*(1.+aSeed.y*3.4)+aSeed.x*60.); float syn=smoothstep(.93-.06*uEnergy,1.,fract(aSeed.z*17.3+uTime*(.05+.22*uEnergy)));
  float s=(.55+aSeed.y*aSeed.y*1.5)*(1.+syn*1.2+fire*1.1+uSpeak*.4);
  gl_PointSize=min((s*uSize+coc*7.)*uPixel/z*3.6,90.*uPixel);
  float back=smoothstep(uFocus+1.35,uFocus-.7,z);
  vA=(.42+.5*tw+syn*.9+fire*1.)*(.14+.86*back)/(1.+coc*coc*3.4)*uHush*uGain*(1.-mid*.25)*(stray>0.?.65:1.);
  vec3 c=mix(uC1,uC2,clamp(.18+back*.5+tw*.28+(p.y+.6)*.18+(aSeed.x-.5)*.4,0.,1.)); vC=mix(c,uC3,clamp(syn*.75+fire*.7+uSpeak*.12,0.,1.));
}`;
const FS = `varying vec3 vC; varying float vA; void main(){float d=length(gl_PointCoord-.5); if(d>.5) discard; float a=smoothstep(.5,.0,d); gl_FragColor=vec4(vC*(1.+a*a*.6),a*a*vA);}`;
const LVS = `uniform float uTime,uShow,uEnergy; attribute vec2 aL; varying float vT,vS; void main(){vT=aL.x; vS=aL.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const LFS = `uniform float uTime,uShow,uEnergy; uniform vec3 uC2,uC3; varying float vT,vS; void main(){float grow=step(vS,uShow*1.02); float h=fract(uTime*(.12+vS*.3)*(.5+uEnergy)+vS*37.); float sp=exp(-pow((vT-h)*7.,2.))*step(.72-uEnergy*.4,fract(vS*91.7)); gl_FragColor=vec4(mix(uC2,uC3,sp),(.05+.05*uEnergy+sp*.42)*grow*min(1.,uShow*1.4));}`;

// willReadFrequently keeps the picture in ordinary memory: in graphics memory it would be empty after a driver crash.
const glow = () => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d', { willReadFrequently: true }), q = g.createRadialGradient(128, 128, 0, 128, 128, 128); q.addColorStop(0, 'rgba(255,255,255,.7)'); q.addColorStop(0.2, 'rgba(255,255,255,.26)'); q.addColorStop(0.55, 'rgba(255,255,255,.06)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(c); };
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));

const DENSE = { code: 0.26, cursor: 0.3, gear: 0.36, eye: 0.65, team: 0.65, word: 0.8 };
export class Being {
  constructor(el, { reduced = false, quality = 'auto', onSatellites = null } = {}) {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'default' }), gl = r.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    // Without a graphics card the processor draws every frame, and the brain needs that processor: fewer points, fewer frames.
    this.soft = /swiftshader|llvmpipe|softpipe|basic render|warp/i.test(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : ''); if (this.soft && quality === 'auto') quality = 'low';
    this.el = el; this.reduced = reduced; this.onSatellites = onSatellites; this.count = { low: 16000, medium: 42000, high: 88000 }[quality] || 60000; this.auto = quality === 'auto';
    this.ratio = Math.min(devicePixelRatio || 1, quality === 'low' ? 1 : 1.75); r.setPixelRatio(this.ratio); r.setClearColor(0x000000, 1); el.append(r.domElement);
    this.guard(r);
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(34, 1, 0.1, 60); this.cam.position.set(0, 0, 7.4);
    this.root = new THREE.Group(); this.body = new THREE.Group(); this.root.add(this.body); this.scene.add(this.root); this.tex = glow();
    const V = (x) => ({ value: x });
    this.u = { uTime: V(0), uMorph: V(1), uSwirl: V(reduced ? 0 : 1), uLevel: V(0), uSpeak: V(0), uEnergy: V(0.2), uPixel: V(1), uSize: V(3.1), uFocus: V(6.6), uBlur: V(0.55), uHalo: V(0), uHush: V(1), uGain: V(1.9), uPulse: V([0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, -99))), uC1: V(new THREE.Color(MOOD.standby.c[0])), uC2: V(new THREE.Color(MOOD.standby.c[1])), uC3: V(new THREE.Color(MOOD.standby.c[2])), uShow: V(0) };
    const n = this.count, g = this.geo = new THREE.BufferGeometry(), rand = mulberry32(5), seed = new Float32Array(n * 4); for (let i = 0; i < seed.length; i++) seed[i] = rand();
    this.cache = {}; const start = this.shape('spark'); g.setAttribute('aFrom', new THREE.BufferAttribute(start.slice(), 3)); g.setAttribute('position', new THREE.BufferAttribute(start.slice(), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 99);
    const mat = (vs, fs) => new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: vs, fragmentShader: fs, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
    this.points = new THREE.Points(g, mat(VS, FS)); this.body.add(this.points); this.links(mat(LVS, LFS));
    const spr = (o) => new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, ...o }));
    this.spr = spr; this.aura = spr({ opacity: 0.16 }); this.aura.scale.setScalar(6.2); this.root.add(this.aura); this.core = spr({ opacity: 0 }); this.root.add(this.core);
    const wave = this.shock = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 128), new THREE.MeshBasicMaterial({ color: 0xffe2b0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, side: THREE.DoubleSide })); this.scene.add(wave);
    if (quality !== 'low') { this.composer = new EffectComposer(r); this.composer.addPass(new RenderPass(this.scene, this.cam)); this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.72, 0.12); this.composer.addPass(this.bloom); this.u.uGain.value = 1; } this.dense = 1; // the composer writes display colours, a direct render does not: match the brightness
    this.sats = new Map(); this.cur = 'spark'; this.mood = 'standby'; this.level = this.speak = 0; this.t = 0; this.last = performance.now(); this.morphT = 1; this.morphD = 1.4; this.mouse = [0, 0]; this.look = [0, 0]; this.pos = { x: 0, y: 0, s: 1 }; this.goal = { x: 0, y: 0, s: 1 }; this.zoom = 7.4; this.zoomTo = 7.4; this.spin = 0; this.showLinks = 0; this.pi = 0; this.slow = []; this.frame = 0;
    addEventListener('pointermove', (e) => { this.mouse = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1]; }); new ResizeObserver(() => this.resize()).observe(el); this.resize();
    this.loop = this.loop.bind(this); requestAnimationFrame(this.loop);
  }
  /** The graphics process can go away at any time (driver crash, update). three.js sets itself up again; meanwhile the canvas would be white. */
  guard(r) {
    const c = r.domElement; let losses = 0, timer = 0;
    c.addEventListener('webglcontextlost', () => { losses++; this.lost = true; c.style.visibility = 'hidden'; clearTimeout(timer); timer = setTimeout(() => console.error('3D-Anzeige: die Grafik kam nach 15 Sekunden nicht zurück'), 15000); });
    c.addEventListener('webglcontextrestored', () => { this.lost = false; clearTimeout(timer); this.last = performance.now(); requestAnimationFrame(() => { c.style.visibility = ''; }); });
    // Shaders "fail" without any message when the process dies while they are built. The loss is reported a moment later; without one it is a real error.
    r.debug.onShaderError = (gl, prog, vs, fs) => { const n = losses, text = [gl.getProgramInfoLog(prog), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs)].map((x) => (x || '').trim()).filter(Boolean).join(' | '); setTimeout(() => { if (text || (losses === n && !this.lost)) console.error('3D-Anzeige: Shader-Fehler', text || 'ohne Meldung'); }, 3000); };
  }
  shape(name) { return this.cache[name] || (this.cache[name] = form(name, this.count)); }
  links(mat) { // synapses between neighbouring points of the brain
    const b = this.shape('brain'), r = mulberry32(11), P = []; for (let i = 0; i < 1500; i++) { const k = (r() * this.count | 0) * 3; P.push([b[k], b[k + 1], b[k + 2]]); }
    const pos = [], l = []; for (let i = 0; i < P.length; i++) { const near = []; for (let j = i + 1; j < P.length; j++) { const d = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1], P[i][2] - P[j][2]); if (d < 0.3 && d > 0.05) near.push([d, j]); } near.sort((a, c) => a[0] - c[0]); for (const [, j] of near.slice(0, 2)) { const s = r(); pos.push(...P[i], ...P[j]); l.push(0, s, 1, s); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aL', new THREE.Float32BufferAttribute(l, 2)); this.net = new THREE.LineSegments(g, mat); this.net.frustumCulled = false; this.body.add(this.net);
  }
  /** Change form. The current in-between position becomes the new start, so interruptions never jump. */
  morph(name, sec = 1.5) {
    if (name === this.cur) return; const A = this.geo.attributes, k = this.u.uMorph.value, f = A.aFrom.array, t = A.position.array;
    if (k >= 1) f.set(t); else { const s = A.aSeed.array; for (let i = 0; i < this.count; i++) { let q = Math.min(1, Math.max(0, k * 1.55 - s[i * 4] * 0.55)); q = q * q * (3 - 2 * q); q = q * q * (3 - 2 * q); for (let c = i * 3; c < i * 3 + 3; c++) f[c] += (t[c] - f[c]) * q; } }
    t.set(this.shape(name)); A.aFrom.needsUpdate = A.position.needsUpdate = true; this.cur = name; this.morphT = 0; this.morphD = this.reduced ? 0.6 : sec; this.u.uMorph.value = 0;
  }
  /** Flat symbols pack the same number of points into less space and would burn out, so they glow more softly. */
  soften(dt) { const to = DENSE[this.cur] || 1; this.dense += (to - this.dense) * Math.min(1, dt * (to < this.dense ? 5 : 2)); this.u.uGain.value = (this.composer ? 1 : 1.9) * this.dense; }
  setMood(m) { if (MOOD[m]) this.mood = m; }
  pulse(from) { const p = this.u.uPulse.value[this.pi++ % 4]; const v = from || [(Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.6]; p.set(v[0], v[1], v[2], this.t); }
  burst() { if (this.reduced) return; this.shockT = 0; this.shock.position.copy(this.root.position); this.pulse([0, 0, 0]); }
  /** x, y: centre in fractions of the window (0..1), s: scale */
  place(x, y, s) { this.goal = { x: x * 2 - 1, y: 1 - y * 2, s }; }
  setSatellites(list) { // [{id, name, color, busy}]
    const keep = new Set(list.map((a) => a.id)); for (const [id, s] of this.sats) if (!keep.has(id)) s.dying = true;
    list.forEach((a) => { let s = this.sats.get(a.id); if (!s) { s = { id: a.id, ang: (this.sats.size * 2.4) % 6.28, r: 1.5 + (this.sats.size % 3) * 0.13, tilt: (this.sats.size * 2.4) % 6.28, k: 0, spark: 0 }; s.dot = this.spr({ opacity: 0, color: a.color }); s.hot = this.spr({ opacity: 0 }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(75), 3)); s.line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: a.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false })); s.line.frustumCulled = false; this.root.add(s.dot, s.hot, s.line); this.sats.set(a.id, s); } s.dying = false; s.busy = a.busy; s.dot.material.color.set(a.color); s.line.material.color.set(a.color); });
  }
  spark(id) { const s = this.sats.get(id); if (s) s.spark = 1; }
  resize() { const w = this.el.clientWidth || innerWidth, h = this.el.clientHeight || innerHeight; this.renderer.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); if (this.composer) { this.composer.setPixelRatio(this.ratio); this.composer.setSize(w, h); this.bloom.resolution.set(w / 2, h / 2); } this.u.uPixel.value = this.ratio * Math.max(0.7, h / 900); }
  tune(dt) { // measured, not guessed: slow machines get fewer points
    if (!this.auto || this.t < 1 || dt > 0.2) return; this.slow.push(dt); if (this.slow.length < 70) return; const avg = this.slow.sort((a, b) => a - b)[35]; this.slow = []; if (avg > 0.024 && this.step !== 3) { if ((this.step || 0) === 1 && this.composer) { this.composer.dispose(); this.composer = null; this.u.uGain.value = 1.9; } this.step = (this.step || 0) + 1; this.ratio = Math.min(this.ratio, [1.25, 1, 0.8][this.step - 1]); this.renderer.setPixelRatio(this.ratio); this.geo.setDrawRange(0, Math.round(this.count * [0.6, 0.38, 0.22][this.step - 1])); this.u.uSize.value = [3.7, 4.4, 5.4][this.step - 1]; this.resize(); }
  }
  loop(now) {
    requestAnimationFrame(this.loop); if (document.hidden || this.paused || this.lost) { this.last = now; return; }
    const quiet = this.morphT >= 1 && this.mood !== 'speaking' && !this.intro && this.level < 0.02; const raw = (now - this.last) / 1000; if (this.soft ? raw < (quiet ? 0.12 : 0.045) : quiet && raw < (this.mood === 'standby' || this.mood === 'sleeping' ? 0.031 : 0.022)) return; // leave the machine to the brain
    const dt = Math.min(raw, this.soft ? 0.15 : 0.05); this.last = now; this.t += dt; if (!quiet) this.tune(raw); this.soften(dt);
    const u = this.u, m = MOOD[this.mood], q = this.reduced ? 0.3 : 1; u.uTime.value = this.t;
    m.c.forEach((c, i) => u['uC' + (i + 1)].value.lerp(tmp.set(c), 1 - Math.exp(-3.2 * dt))); u.uEnergy.value = damp(u.uEnergy.value, m.e, 2.5, dt); u.uLevel.value = damp(u.uLevel.value, this.level, 16, dt); u.uSpeak.value = damp(u.uSpeak.value, this.speak, 18, dt);
    if (this.morphT < 1) { this.morphT = Math.min(1, this.morphT + dt / this.morphD); u.uMorph.value = this.morphT; }
    this.showLinks = damp(this.showLinks, this.cur === 'brain' && this.morphT > 0.62 ? 1 : 0, this.cur === 'brain' ? 1.6 : 9, dt); u.uShow.value = this.showLinks; this.net.visible = this.showLinks > 0.01;
    const flat = ['word', 'code', 'cursor', 'eye', 'ring', 'gear'].includes(this.cur); this.spin += dt * (0.09 + m.e * 0.16) * q; const want = flat ? Math.sin(this.t * 0.5) * 0.32 : this.spin; let d = (want - this.body.rotation.y) % 6.2832; if (d > 3.1416) d -= 6.2832; if (d < -3.1416) d += 6.2832; this.body.rotation.y += d * (1 - Math.exp(-(flat ? 4 : 5) * dt));
    this.look[0] = damp(this.look[0], this.mouse[0], 2.4, dt); this.look[1] = damp(this.look[1], this.mouse[1], 2.4, dt); this.body.rotation.x = damp(this.body.rotation.x, (this.cur === 'galaxy' ? 0.5 : flat ? 0 : 0.12) + this.look[1] * 0.14 * q, 4, dt); this.root.rotation.y = this.look[0] * 0.16 * q;
    this.zoom = damp(this.zoom, this.zoomTo, 1.8, dt); this.cam.position.z = this.zoom; u.uFocus.value = this.zoom - 0.75;
    for (const k of ['x', 'y', 's']) this.pos[k] = damp(this.pos[k], this.goal[k], 3.4, dt); const hh = Math.tan(this.cam.fov * Math.PI / 360) * this.zoom, hw = hh * this.cam.aspect; this.root.position.set(this.pos.x * hw, this.pos.y * hh + Math.sin(this.t * 0.6) * 0.035 * q, 0); this.root.scale.setScalar(this.pos.s);
    this.aura.material.color.copy(u.uC2.value); this.aura.material.opacity = (0.17 + u.uEnergy.value * 0.12 + u.uSpeak.value * 0.2 + u.uLevel.value * 0.14) * (this.composer ? 0.24 : 1); this.core.material.color.copy(u.uC3.value); this.core.material.opacity = damp(this.core.material.opacity, this.coreTo || 0, 5, dt); this.core.scale.setScalar(this.coreSize || 1);
    if (this.shockT != null) { this.shockT += dt; const s = this.shockT, k = 1 - Math.exp(-s * 2.6); this.shock.scale.setScalar(0.1 + k * 9); this.shock.material.opacity = Math.max(0, 0.75 * (1 - s / 1.5)); if (s > 1.5) this.shockT = null; }
    this.satellites(dt); if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.cam);
  }
  satellites(dt) {
    const out = []; for (const [id, s] of this.sats) {
      s.k = damp(s.k, s.dying ? 0 : 1, 3, dt); if (s.dying && s.k < 0.02) { for (const o of [s.dot, s.hot, s.line]) { this.root.remove(o); o.material.dispose(); } s.line.geometry.dispose(); this.sats.delete(id); continue; }
      s.ang += dt * (s.busy ? 0.42 : 0.12) / (s.r * 0.6); s.spark = damp(s.spark, 0, 2.2, dt); const R = s.r * (0.3 + 0.7 * s.k), a = s.ang, y = Math.sin(a * 0.7 + s.tilt) * 0.62 * R; const p = new THREE.Vector3(Math.cos(a) * R, y, Math.sin(a) * R * 0.8);
      s.dot.position.copy(p); s.hot.position.copy(p); const z = 0.85 + p.z * 0.12; s.dot.scale.setScalar((0.34 + s.spark * 0.4) * z); s.hot.scale.setScalar(0.11 * z); s.dot.material.opacity = s.k * (s.busy ? 0.95 : 0.4); s.hot.material.opacity = s.k * (s.busy ? 1 : 0.5);
      const L = s.line.geometry.attributes.position; for (let i = 0; i < 25; i++) { const t = i / 24, w = Math.sin(t * 3.14159) * 0.22 * Math.sin(this.t * 1.7 + s.tilt * 3); L.setXYZ(i, p.x * (0.42 + 0.58 * t), p.y * (0.42 + 0.58 * t) + w, p.z * (0.42 + 0.58 * t)); } L.needsUpdate = true; s.line.material.opacity = s.k * ((s.busy ? 0.24 : 0.07) + s.spark * 0.5);
      if (this.onSatellites) { const v = p.clone().applyMatrix4(this.root.matrixWorld).project(this.cam); out.push({ id, x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, front: p.z > -0.2, k: s.k }); }
    }
    if (this.onSatellites && (out.length || this.hadSats)) { this.hadSats = out.length; this.onSatellites(out); }
  }
  /** Opening sequence. Resolves when the brain stands; skip() jumps to the end. */
  playIntro({ onWord, onImplode, onBrain } = {}) {
    let skipped = false, wake = null; const nap = (ms) => (skipped ? Promise.resolve() : new Promise((r) => { const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; }));
    const run = async () => {
      this.intro = true; this.u.uBlur.value = 0.9; this.zoom = 5.2; this.zoomTo = 6.4; this.coreTo = 1; this.coreSize = 0.7; await nap(900);
      if (!skipped) { this.burst(); this.coreSize = 2.4; this.morph('galaxy', 1.9); this.setMood('working'); this.zoomTo = 7.2; await nap(1750); this.coreTo = 0.25; }
      if (!skipped) { if (onWord) onWord(); this.morph('word', 1.7); this.zoomTo = 5.7; this.setMood('thinking'); this.u.uBlur.value = 0.35; await nap(2500); }
      if (!skipped) { this.morph('spark', 0.75); this.coreTo = 1; this.coreSize = 1.1; await nap(760); if (onImplode) onImplode(); this.burst(); this.coreSize = 4; }
      this.coreTo = 0; this.u.uBlur.value = 0.55; this.zoomTo = 7.4; this.morph('brain', skipped ? 0.9 : 1.9); this.u.uHalo.value = 1; if (onBrain) onBrain(); await nap(1300); this.setMood('standby'); this.intro = false;
    };
    return { done: run(), skip: () => { skipped = true; if (wake) wake(); } };
  }
}
const tmp = new THREE.Color();
