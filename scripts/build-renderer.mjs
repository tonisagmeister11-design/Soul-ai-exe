// Bundles the renderer (Three.js etc.) into dist/renderer with esbuild.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const out = process.env.OUT || 'dist/renderer';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
await esbuild.build({
  entryPoints: ['src/renderer/js/app.js'], bundle: true, format: 'iife', target: 'chrome130',
  outfile: path.join(out, 'app.js'), minify: process.env.NODE_ENV !== 'development', sourcemap: false, legalComments: 'none',
  logLevel: 'info',
});
await esbuild.build({
  entryPoints: ['src/workshop/workshop.js'], bundle: true, format: 'iife', target: 'chrome130',
  outfile: path.join(out, 'workshop.js'), minify: process.env.NODE_ENV !== 'development', sourcemap: false, legalComments: 'none', logLevel: 'info',
});
fs.copyFileSync('src/workshop/workshop.html', path.join(out, 'workshop.html'));
fs.copyFileSync('src/renderer/index.html', path.join(out, 'index.html'));
for (const f of ['styles.css', 'code.css']) fs.copyFileSync('src/renderer/' + f, path.join(out, f));
const fonts = { 'unbounded-400': '@fontsource/unbounded/files/unbounded-latin-400-normal', 'unbounded-800': '@fontsource/unbounded/files/unbounded-latin-800-normal', instrument: '@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal', mono: '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal' };
for (const [name, file] of Object.entries(fonts)) fs.copyFileSync(`node_modules/${file}.woff2`, path.join(out, 'fonts', name + '.woff2'));
console.log('renderer built ->', out);
