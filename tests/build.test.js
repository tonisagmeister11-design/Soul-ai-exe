'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { execFileSync } = require('child_process');
const { createZip, collect, readZip, extractZip } = require('../src/main/zip');
const { inspectArtifact, detectLanguage, findJavaMain, INSTALLABLE } = require('../src/main/tools/build');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'soulb-'));

test('zip roundtrip + compatible with system unzip', () => {
  const d = tmp(); fs.mkdirSync(path.join(d, 'app', 'sub'), { recursive: true });
  fs.writeFileSync(path.join(d, 'app', 'a.txt'), 'Hallo '.repeat(500)); fs.writeFileSync(path.join(d, 'app', 'sub', 'ü.bin'), Buffer.from([0, 1, 2, 255]));
  const zip = createZip(collect([path.join(d, 'app')]));
  const z = path.join(d, 'x.zip'); fs.writeFileSync(z, zip);
  assert.ok(zip.length < 3000, 'compressed');
  const names = readZip(zip).map((e) => e.name).sort();
  assert.deepEqual(names, ['app/', 'app/a.txt', 'app/sub/', 'app/sub/ü.bin']);
  const out = path.join(d, 'out'); extractZip(zip, out);
  assert.equal(fs.readFileSync(path.join(out, 'app', 'a.txt'), 'utf8'), 'Hallo '.repeat(500));
  assert.deepEqual([...fs.readFileSync(path.join(out, 'app', 'sub', 'ü.bin'))], [0, 1, 2, 255]);
  try { const r = execFileSync('unzip', ['-t', z]).toString(); assert.match(r, /No errors/); } catch (e) { if (e.code !== 'ENOENT') throw e; }
});

test('zip-slip is blocked', () => {
  const evil = createZip([{ name: '../../boese.txt', data: Buffer.from('x') }]);
  assert.throws(() => extractZip(evil, tmp()), /Unsicherer Pfad/);
});

test('artifact inspection: PE, JAR, unknown', () => {
  const d = tmp();
  const pe = Buffer.alloc(512); pe.write('MZ', 0, 'ascii'); pe.writeUInt32LE(0x80, 0x3c); pe.write('PE\0\0', 0x80, 'ascii');
  pe.writeUInt16LE(0x8664, 0x84); pe.writeUInt16LE(0x0022, 0x80 + 22); pe.writeUInt16LE(0x20b, 0x98); pe.writeUInt16LE(2, 0x98 + 68);
  fs.writeFileSync(path.join(d, 'a.exe'), pe);
  const i = inspectArtifact(path.join(d, 'a.exe'));
  assert.equal(i.kind, 'exe'); assert.equal(i.arch, 'x64'); assert.equal(i.format, 'PE32+'); assert.match(i.subsystem, /GUI/); assert.ok(i.verified);
  fs.writeFileSync(path.join(d, 'p.jar'), createZip([{ name: 'META-INF/MANIFEST.MF', data: Buffer.from('Manifest-Version: 1.0\nMain-Class: x.Main\n') }, { name: 'x/Main.class', data: Buffer.from([0xca, 0xfe]) }, { name: 'plugin.yml', data: Buffer.from('name: X') }]));
  const j = inspectArtifact(path.join(d, 'p.jar'));
  assert.equal(j.kind, 'jar'); assert.equal(j.mainClass, 'x.Main'); assert.equal(j.plugin, 'Minecraft-Plugin'); assert.ok(j.verified);
  fs.writeFileSync(path.join(d, 'x.exe'), 'kein programm');
  assert.equal(inspectArtifact(path.join(d, 'x.exe')).verified, false);
});

test('project language detection and Java main class', async () => {
  const d = tmp();
  const mk = (n, files) => { const p = path.join(d, n); for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(p, f)), { recursive: true }); fs.writeFileSync(path.join(p, f), c); } return p; };
  assert.equal(await detectLanguage(mk('a', { 'pom.xml': '<project/>' })), 'maven');
  assert.equal(await detectLanguage(mk('b', { 'build.gradle.kts': '' })), 'gradle');
  assert.equal(await detectLanguage(mk('c', { 'App.csproj': '' })), 'csharp');
  assert.equal(await detectLanguage(mk('d', { 'Cargo.toml': '' })), 'rust');
  assert.equal(await detectLanguage(mk('e', { 'package.json': '{"devDependencies":{"electron":"1"}}' })), 'electron');
  assert.equal(await detectLanguage(mk('f', { 'src/x/Main.java': 'class A{}' })), 'java');
  assert.equal(await detectLanguage(mk('g', { 'main.py': '' })), 'python');
  assert.equal(await detectLanguage(mk('h', { 'src/main.cpp': '' })), 'cpp');
  const j = path.join(mk('i', { 'src/com/x/Start.java': 'package com.x;\npublic class Start { public static void main(String[] a) {} }' }), 'src/com/x/Start.java');
  assert.equal(findJavaMain([j]), 'com.x.Start');
});

test('Windows command resolution prefers .cmd/.exe over extension-less scripts', () => {
  const { resolveCmd } = require('../src/main/tools/build');
  const d = tmp();
  for (const f of ['mvn', 'mvn.cmd', 'npm', 'npm.cmd', 'java.exe', 'gradlew']) fs.writeFileSync(path.join(d, f), '');
  const opt = { platform: 'win32', pathEnv: d, pathext: '.COM;.EXE;.BAT;.CMD' };
  assert.equal(path.basename(resolveCmd('mvn', opt)), 'mvn.cmd');
  assert.equal(path.basename(resolveCmd('npm', opt)), 'npm.cmd');
  assert.equal(path.basename(resolveCmd('java', opt)), 'java.exe');
  assert.equal(resolveCmd('gradlew', opt), null, 'extension-less script is not runnable on Windows');
  assert.equal(path.basename(resolveCmd('npm.cmd', opt)), 'npm.cmd');
});

test('installable toolchains use plausible winget ids', () => {
  for (const [k, v] of Object.entries(INSTALLABLE)) assert.ok(v.pip || /^[A-Za-z0-9-]+(\.[A-Za-z0-9+-]+)+$/.test(v.winget), k);
});

test('.NET: an installation that can only run programs does not count, the SDK comes first', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { dotnetSdk } = require('../src/main/tools/build'), exe = process.platform === 'win32' ? 'dotnet.exe' : 'dotnet', old = process.env.PATH, home = process.env.LOCALAPPDATA;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dn-')), run = path.join(base, 'x86'), sdk = path.join(base, 'x64'); fs.mkdirSync(run); fs.mkdirSync(path.join(sdk, 'sdk', '10.0.100'), { recursive: true }); for (const d of [run, sdk]) fs.writeFileSync(path.join(d, exe), '');
  try { process.env.LOCALAPPDATA = base; process.env.PATH = run; if (!fs.existsSync(path.join(os.homedir(), '.dotnet', exe))) assert.equal(dotnetSdk(), null); process.env.PATH = [run, sdk].join(path.delimiter); assert.equal(dotnetSdk(), path.join(sdk, exe)); assert.ok(process.env.PATH.startsWith(sdk + path.delimiter)); } finally { process.env.PATH = old; if (home === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = home; }
});
