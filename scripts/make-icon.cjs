// Renders the SOUL app icon (neural brain emblem) with headless Chromium and writes build/icon.png + icon.ico.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const html = `<!doctype html><html><body style="margin:0;background:transparent"><canvas id="c" width="1024" height="1024"></canvas><script>
const c=document.getElementById('c'),g=c.getContext('2d');let s=7;const r=()=>(s=(s*16807)%2147483647)/2147483647;
const R=200;g.beginPath();g.roundRect(32,32,960,960,R);const bg=g.createRadialGradient(470,470,40,512,512,620);bg.addColorStop(0,'#0b2742');bg.addColorStop(.55,'#05111f');bg.addColorStop(1,'#02050b');g.fillStyle=bg;g.fill();
g.save();g.clip();
g.strokeStyle='rgba(79,243,255,.55)';g.lineWidth=6;g.shadowColor='#4ff3ff';g.shadowBlur=30;g.beginPath();g.ellipse(512,790,330,60,0,0,Math.PI*2);g.stroke();
g.lineWidth=3;g.strokeStyle='rgba(79,243,255,.25)';g.beginPath();g.ellipse(512,800,410,80,0,0,Math.PI*2);g.stroke();
function inside(x,y){const L=((x-395)/230)**2+((y-450)/215)**2<1, Rr=((x-630)/230)**2+((y-450)/215)**2<1, cb=((x-640)/120)**2+((y-640)/70)**2<1; return (L||Rr||cb)&&Math.abs(x-512)>6;}
const pts=[];while(pts.length<260){const x=150+r()*720,y=220+r()*500;if(inside(x,y))pts.push([x,y]);}
g.shadowBlur=12;g.lineWidth=2.2;
for(let i=0;i<pts.length;i++){const a=pts[i];const d=pts.map((b,j)=>[Math.hypot(a[0]-b[0],a[1]-b[1]),j]).sort((p,q)=>p[0]-q[0]).slice(1,4);for(const [dd,j] of d){if(dd>95)continue;const b=pts[j];const gr=g.createLinearGradient(a[0],a[1],b[0],b[1]);gr.addColorStop(0,'rgba(79,243,255,.75)');gr.addColorStop(1,'rgba(58,139,255,.55)');g.strokeStyle=gr;g.beginPath();g.moveTo(a[0],a[1]);g.lineTo(b[0],b[1]);g.stroke();}}
for(const [x,y] of pts){const big=r()<.12;g.shadowBlur=big?28:14;g.fillStyle=big?'#ffffff':'#8ff6ff';g.beginPath();g.arc(x,y,big?7:3.6,0,Math.PI*2);g.fill();}
g.shadowBlur=0;const glow=g.createRadialGradient(512,450,0,512,450,330);glow.addColorStop(0,'rgba(120,240,255,.18)');glow.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=glow;g.fillRect(0,0,1024,1024);
g.restore();
g.lineWidth=10;g.strokeStyle='rgba(79,243,255,.35)';g.beginPath();g.roundRect(37,37,950,950,R-5);g.stroke();
</script></body></html>`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  await p.setContent(html); await p.waitForTimeout(200);
  fs.mkdirSync('build', { recursive: true });
  await (await p.$('#c')).screenshot({ path: 'build/icon.png', omitBackground: true });
  await b.close();
  execFileSync('convert', ['build/icon.png', '-define', 'icon:auto-resize=256,128,64,48,32,24,16', 'build/icon.ico']);
  console.log('icon written');
})();
