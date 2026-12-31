// Renders icon and installer pictures from the same particle brain the program shows (headless Chromium).
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-icon-'));
const js = esbuild.buildSync({ stdin: { contents: "import { form } from './src/renderer/js/shapes.js'; window.form = form;", resolveDir: root }, bundle: true, write: false, format: 'iife' }).outputFiles[0].text;
const font = fs.readFileSync(path.join(root, 'node_modules/@fontsource/unbounded/files/unbounded-latin-800-normal.woff2')).toString('base64');
const draw = `
const rot=(p,a,b)=>{let [x,y,z]=p; let X=x*Math.cos(a)+z*Math.sin(a), Z=-x*Math.sin(a)+z*Math.cos(a); let Y=y*Math.cos(b)-Z*Math.sin(b); return [X,Y,y*Math.sin(b)+Z*Math.cos(b)];};
const pts=(()=>{const f=form('brain',60000),o=[];for(let i=0;i<f.length;i+=3)o.push(rot([f[i],f[i+1],f[i+2]],2.15,0.16));return o.sort((a,b)=>a[2]-b[2]);})();
function brain(g,cx,cy,s,n,dot){g.save();g.globalCompositeOperation='lighter';const gl=g.createRadialGradient(cx,cy,0,cx,cy,s*1.75);gl.addColorStop(0,'rgba(255,120,30,.42)');gl.addColorStop(.5,'rgba(255,90,20,.12)');gl.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gl;g.fillRect(0,0,g.canvas.width,g.canvas.height);
 const step=Math.max(1,Math.floor(pts.length/n));for(let i=0;i<pts.length;i+=step){const [x,y,z]=pts[i],k=5.2/(5.2-z),d=Math.max(0,Math.min(1,(z+1.2)/2.4)),h=((i*7919)%1000)/1000;const r=dot*(.5+h*h*1.3)*k;const c=h>.992?'255,246,225':h>.5?'255,190,100':'255,122,40';g.fillStyle='rgba('+c+','+(.05+.3*d*d*d)+')';g.beginPath();g.arc(cx+x*s*k,cy-y*s*k,r*(h>.992?1.9:1),0,7);g.fill();}g.restore();}
function plate(g,S){const R=S*.22;g.beginPath();g.roundRect(S*.03,S*.03,S*.94,S*.94,R);const b=g.createRadialGradient(S*.5,S*.42,S*.05,S*.5,S*.5,S*.7);b.addColorStop(0,'#2a1408');b.addColorStop(.6,'#0f0907');b.addColorStop(1,'#050304');g.fillStyle=b;g.fill();g.save();g.clip();}
function small(g,S){plate(g,S);g.restore();g.save();const c=S*.5,m=(x,y)=>[c+x*S*.36,S*.5+y*S*.36];g.fillStyle='#ffb454';const lobe=(d)=>{g.beginPath();g.moveTo(...m(d*.09,-.78));g.bezierCurveTo(...m(d*.62,-1.05),...m(d*1.2,-.52),...m(d*1.12,.06));g.bezierCurveTo(...m(d*1.18,.5),...m(d*.72,.86),...m(d*.09,.74));g.closePath();g.fill();};const gr=g.createLinearGradient(0,S*.15,0,S*.85);gr.addColorStop(0,'#ffd08a');gr.addColorStop(1,'#ff6a2b');g.fillStyle=gr;lobe(1);lobe(-1);g.restore();}`;
const page = (w, h, body) => `<!doctype html><style>@font-face{font-family:U;font-weight:800;src:url(data:font/woff2;base64,${font})}body{margin:0;background:transparent;font-family:U}</style><canvas id=c width=${w} height=${h}></canvas><script>${js}</script><script>(async()=>{await document.fonts.load('800 40px U');const c=document.getElementById('c'),g=c.getContext('2d');${draw}${body};window.ok=1})()</script>`;
(async () => {
  const b = await chromium.launch(); const shot = async (w, h, body, file) => { const p = await b.newPage({ viewport: { width: w, height: h } }); await p.setContent(page(w, h, body)); await p.waitForFunction('window.ok'); await (await p.$('#c')).screenshot({ path: file, omitBackground: true }); await p.close(); };
  const big = path.join(root, 'build/icon.png'); await shot(1024, 1024, "plate(g,1024);brain(g,524,500,262,60000,1.9);g.restore();g.lineWidth=5;g.strokeStyle='rgba(255,180,84,.34)';g.beginPath();g.roundRect(33,33,958,958,222);g.stroke()", big);
  const files = []; for (const s of [256, 128, 64]) { const f = path.join(tmp, s + '.png'); execFileSync('convert', [big, '-filter', 'Lanczos', '-resize', `${s}x${s}`, ...(s < 200 ? ['-modulate', '125,110'] : []), f]); files.push(f); }
  for (const s of [48, 32, 24, 16]) { const f = path.join(tmp, s + '.png'); await shot(s * 8, s * 8, `small(g,${s * 8})`, f); execFileSync('convert', [f, '-filter', 'Lanczos', '-resize', `${s}x${s}`, f]); files.push(f); }
  execFileSync('convert', [...files, path.join(root, 'build/icon.ico')]);
  const bmp = async (w, h, body, name) => { const f = path.join(tmp, name + '.png'); await shot(w, h, body, f); execFileSync('convert', [f, '-background', 'black', '-flatten', '-type', 'TrueColor', 'BMP3:' + path.join(root, 'build', name + '.bmp')]); };
  await bmp(164, 314, "g.fillStyle='#060404';g.fillRect(0,0,164,314);brain(g,84,116,44,60000,.34);g.fillStyle='#f4ede1';g.font='800 27px U';g.textAlign='center';g.fillText('Soul',82,236)", 'installer-sidebar');
  await bmp(150, 57, "g.fillStyle='#ffffff';g.fillRect(0,0,150,57);g.fillStyle='#140b06';g.font='800 25px U';g.textAlign='right';g.textBaseline='middle';g.fillText('Soul',142,30)", 'installer-header');
  await b.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log('Icon und Installerbilder geschrieben');
})();
