'use strict';
// Real compiler integration test for build_executable (run: node tests/integration/build.integration.js)
const fs = require('fs'); const os = require('os'); const path = require('path');
const { buildRegistry } = require('../../src/main/tools');
const { Permissions } = require('../../src/main/permissions');
const { readZip } = require('../../src/main/zip');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'soulbuild-'));
const settings = { permissions: { files: 'auto', terminal: 'auto', system: 'auto' }, workspaceDir: root, allowedDirs: [] };
const perms = new Permissions({ store: { get: () => settings }, logDir: root, confirmFn: async () => true });
const reg = buildRegistry();
const w = (dir, f, c) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), c); };

async function build(name, files, input) {
  const dir = path.join(root, name); fs.mkdirSync(dir, { recursive: true });
  for (const [f, c] of Object.entries(files)) w(dir, f, c);
  const log = [];
  const ctx = { perms, conv: {}, signal: new AbortController().signal, store: { get: () => settings }, projects: { active: () => ({ id: 'p', path: dir }), addArtifact() {} },
    progress: (p) => { if (p.phase === 'step') log.push(`${p.state}:${p.label}`); } };
  const t0 = Date.now();
  const r = await reg.execute({ name: 'build_executable', input }, ctx);
  const f = r.display && r.display.files && r.display.files[0];
  console.log(`\n=== ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s) ${r.isError ? 'FEHLER' : 'OK'}`);
  console.log('Schritte:', log.filter((l) => !l.startsWith('on:')).join(' | '));
  console.log(r.content.split('\n').slice(0, 8).join('\n'));
  return { r, f, dir };
}

(async () => {
  const results = {};
  const javaSrc = { 'src/com/soul/demo/App.java': 'package com.soul.demo;\npublic class App {\n  public static void main(String[] a) { System.out.println("Hallo von SOUL " + Util.twice(21)); }\n}\n', 'src/com/soul/demo/Util.java': 'package com.soul.demo;\nclass Util { static int twice(int x) { return x * 2; } }\n' };
  results.javaJar = await build('JavaJar', javaSrc, { language: 'java', output_type: 'jar', test_run: true });
  results.javaExe = await build('JavaApp', javaSrc, { language: 'java', output_type: 'exe', test_run: true });
  results.cpp = await build('NeonCpp', { 'src/main.cpp': '#include <iostream>\n#include "util.h"\nint main(){ std::cout << "C++ " << square(7) << std::endl; return 0; }\n', 'include/util.h': 'inline int square(int x){ return x*x; }\n' }, { language: 'auto', target: 'windows' });
  results.cppGui = await build('GuiC', { 'main.c': '#include <windows.h>\nint WINAPI WinMain(HINSTANCE h, HINSTANCE p, LPSTR c, int n){ MessageBoxA(0, "SOUL", "Hallo", 0); return 0; }\n' }, { language: 'c', target: 'windows', gui: true, extra_args: ['-luser32'] });
  results.cNative = await build('NativeC', { 'hello.c': '#include <stdio.h>\nint main(){ printf("C nativ\\n"); return 0; }\n' }, { language: 'c', target: 'native', test_run: true });
  results.go = await build('GoTool', { 'go.mod': 'module example.com/gotool\n\ngo 1.21\n', 'main.go': 'package main\nimport "fmt"\nfunc main(){ fmt.Println("Go!") }\n' }, { language: 'auto', target: 'windows', zip: true });
  results.rust = await build('rusty', { 'Cargo.toml': '[package]\nname = "rusty"\nversion = "0.1.0"\nedition = "2021"\n', 'src/main.rs': 'fn main(){ println!("Rust!"); }\n' }, { language: 'auto', test_run: true });
  results.gradle = await build('PluginGradle', { 'settings.gradle': "rootProject.name = 'soulplugin'\n", 'build.gradle': "plugins { id 'java' }\njar { manifest { attributes 'Main-Class': 'demo.Main' } }\n", 'src/main/java/demo/Main.java': 'package demo;\npublic class Main { public static void main(String[] a){ System.out.println("Gradle!"); } }\n', 'src/main/resources/plugin.yml': 'name: SoulPlugin\nmain: demo.Main\nversion: 1.0\n' }, { language: 'auto', output_type: 'jar', test_run: true });
  results.maven = await build('MavenApp', { 'pom.xml': '<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><groupId>demo</groupId><artifactId>mavenapp</artifactId><version>1.0</version><properties><maven.compiler.release>17</maven.compiler.release><project.build.sourceEncoding>UTF-8</project.build.sourceEncoding></properties><build><plugins><plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-jar-plugin</artifactId><version>3.4.2</version><configuration><archive><manifest><mainClass>demo.App</mainClass></manifest></archive></configuration></plugin></plugins></build></project>', 'src/main/java/demo/App.java': 'package demo;\npublic class App { public static void main(String[] a){ System.out.println("Maven!"); } }\n' }, { language: 'auto', test_run: true, skip_tests: true });
  results.node = await build('NodeCli', { 'package.json': '{"name":"nodecli","version":"1.0.0","main":"index.js"}', 'index.js': 'const { greet } = require("./lib");\nconsole.log(greet("SOUL"));\n', 'lib.js': 'exports.greet = (n) => "Node SEA: Hallo " + n;\n' }, { language: 'auto', test_run: true });
  results.csharp = await build('SharpApp', { 'SharpApp.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>', 'Program.cs': 'System.Console.WriteLine("C# " + (6*7));\n' }, { language: 'auto', test_run: true });
  // compress a real program and start the packed file
  const exe = [results.go, results.rust, results.cNative].map((x) => x && x.f && x.f.kind !== 'zip' && x.f.path).find(Boolean);
  if (exe) { const ctx = { perms, conv: {}, signal: new AbortController().signal, store: { get: () => settings }, projects: { active: () => ({ id: 'p', path: root }), addArtifact() {} }, progress() {} }; const c = await reg.execute({ name: 'compress_exe', input: { path: exe } }, ctx); console.log('\n=== EXE komprimieren', c.isError ? 'FEHLER' : 'OK', '\n' + c.content); if (!c.isError) console.log('Gepackte Datei startet:', require('child_process').execFileSync(exe).toString().trim()); }
  results.python = await build('PyApp', { 'main.py': 'print("py")\n' }, { language: 'auto' });

  console.log('\n================ ZUSAMMENFASSUNG');
  for (const [k, v] of Object.entries(results)) {
    const f = v.f || {};
    const t = v.r.display && v.r.display.test;
    console.log(`${k.padEnd(10)} ${v.r.isError ? '✗' : '✓'} ${f.kind || '-'} ${f.format || ''} ${f.arch || ''} ${f.subsystem || ''} ${f.mainClass ? 'Main-Class ' + f.mainClass : ''} ${t ? '| Test: ' + (t.skipped ? 'übersprungen' : JSON.stringify(t.output.trim().split('\n').pop())) : ''} ${v.r.isError ? '| ' + v.r.content.split('\n')[0].slice(0, 140) : ''}`);
  }
  const gz = results.go.r.display && results.go.r.display.files.find((x) => x.kind === 'zip');
  if (gz) console.log('Go-ZIP Einträge:', readZip(fs.readFileSync(gz.path)).map((e) => e.name).join(', '));
})().catch((e) => { console.error(e); process.exit(1); });
