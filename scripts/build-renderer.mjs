// Bundles the renderer (Three.js etc.) into dist/renderer with esbuild.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const out = 'dist/renderer';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
await esbuild.build({
  entryPoints: ['src/renderer/js/app.js'], bundle: true, format: 'iife', target: 'chrome130',
  outfile: path.join(out, 'app.js'), minify: process.env.NODE_ENV !== 'development', sourcemap: false, legalComments: 'none',
  logLevel: 'info',
});
fs.copyFileSync('src/renderer/index.html', path.join(out, 'index.html'));
fs.copyFileSync('src/renderer/styles.css', path.join(out, 'styles.css'));
for (const w of [400, 600, 900]) fs.copyFileSync(`node_modules/@fontsource/orbitron/files/orbitron-latin-${w}-normal.woff2`, path.join(out, 'fonts', `orbitron-${w}.woff2`));
console.log('renderer built ->', out);
