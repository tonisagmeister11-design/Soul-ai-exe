#!/usr/bin/env python3
"""Builds skills/ from cloned open-source skill repositories.

usage: python3 -I scripts/bundle-skills.py <folder with clones named owner_repo> <output folder>
Only text files are taken. Test fixtures, duplicates, stubs and skills that need a paid external service are left out.
"""
import hashlib, json, os, re, shutil, subprocess, sys

RAW, OUT = sys.argv[1], sys.argv[2]
REPOS = [  # order = priority when two repositories have a skill with the same id
    ('gamedev-skills/awesome-gamedev-agent-skills', 'Apache-2.0', 'Spielentwicklung'), ('majidmanzarpour/threejs-game-skills', 'MIT', 'Three.js'),
    ('scottstts/Threejs-Awesome-Graphics-Agent-Skills', 'MIT', 'Three.js'), ('michaelheina/threejs-cinematic-skill-for-agents', 'MIT', 'Three.js'),
    ('viettranx/3dviz-pro-max', 'MIT', 'Three.js'), ('Moh4696/open-3d-skills', 'MIT', 'Three.js'), ('AirsupHQ/machine-skill', 'MIT', 'Three.js'),
    ('RobLe3/cc-blender-skill', 'MIT', 'Blender'), ('EL4CTEO/blender-skills', 'MIT', 'Blender'), ('majidmanzarpour/blender-game-skills', 'MIT', 'Blender'),
    ('arjun988/blender-skills', 'MIT', 'Blender'), ('Somiona/OpenVibeModel', 'MIT', 'Blender'), ('jame581/GodotPrompter', 'MIT', 'Godot'),
    ('quodsoler/unreal-engine-skills', 'MIT', 'Unreal Engine'), ('EL4CTEO/roblox-skills', 'MIT', 'Roblox'), ('Jahrome907/minecraft-agent-skills', 'MIT', 'Minecraft'),
    ('ndragun92/gamedev-craft', 'MIT', 'Spielentwicklung'), ('Serion89/gamedev', 'MIT', 'Spielentwicklung'), ('owoevan-dev/music-skill', 'MIT', 'Musik'),
    ('anthropics/skills', 'Apache-2.0', 'Design'),
]
ONLY = {'anthropics/skills': {'algorithmic-art', 'canvas-design', 'frontend-design'}}
SKIP_ID = re.compile(r'^(meshy-3d|minecraft-imagegen|ovm-imgen|ovm-contribute|ovm-teach|ovm-board|authoring-godot-prompter-skills|releasing-godot-prompter|using-godot-prompter|threejs-3d-generator|threejs-audio-generator|threejs-image-generator|blender-skill-harmonizer|gamedev-craft-audit|mcp-.*)$')
SKIP_DIR = re.compile(r'(^|/)(\.git|\.cursor|\.codex|\.gemini|\.github|node_modules|tests?|fixtures|evals?|__pycache__|dist|build)(/|$)')
TEXT = {'.md', '.txt', '.json', '.glsl', '.wgsl', '.vert', '.frag', '.ts', '.tsx', '.js', '.mjs', '.py', '.gd', '.gdshader', '.cs', '.cpp', '.h', '.lua', '.luau', '.java', '.yml', '.yaml', '.toml', '.html', '.css', '.mcfunction'}
MAX_FILE, MAX_SKILL = 90_000, 420_000

def front(md):
    m = re.match(r'\ufeff?---\r?\n(.*?)\r?\n---', md, re.S); meta = {}; key = None
    if not m: return meta
    for l in m.group(1).splitlines():
        k = re.match(r'([A-Za-z][\w-]*):\s*(.*)$', l)
        if k: key = k.group(1).lower(); v = k.group(2); meta[key] = '' if re.fullmatch(r'[>|][+-]?', v) else re.sub(r'^(["\'])(.*)\1$', r'\2', v)
        elif key and re.match(r'\s+\S', l): meta[key] = (meta[key] + ' ' + l.strip()).strip()
    return meta

shutil.rmtree(OUT, ignore_errors=True); os.makedirs(os.path.join(OUT, 'licenses'))
index, seen_hash, seen_id, sources = [], set(), set(), []
for repo, lic, cat in REPOS:
    base = os.path.join(RAW, repo.replace('/', '_')); found = []
    for d, ds, fs in os.walk(base):
        ds[:] = sorted(x for x in ds if x != '.git'); rel = os.path.relpath(d, base).replace(os.sep, '/')
        if 'SKILL.md' in fs and not SKIP_DIR.search(rel): found.append((rel, d))
    found.sort(key=lambda x: (x[0].startswith('.'), len(x[0]), x[0])); n = 0
    for rel, d in found:
        md = open(os.path.join(d, 'SKILL.md'), encoding='utf8', errors='replace').read(); meta = front(md)
        sid = re.sub(r'[^a-z0-9]+', '-', (meta.get('name') or os.path.basename(d)).lower()).strip('-')
        if repo in ONLY and sid not in ONLY[repo]: continue
        h = hashlib.sha1(re.sub(r'\s+', ' ', md).encode()).hexdigest()
        if len(md) < 1200 or not meta.get('description') or SKIP_ID.match(sid) or h in seen_hash: continue
        if sid in seen_id:
            if any(s['id'] == sid and s['source'] == repo for s in index): continue
            sid = f"{cat.lower().replace('.', '').replace(' ', '-')}-{sid}"
            if sid in seen_id: continue
        seen_hash.add(h); seen_id.add(sid); dst = os.path.join(OUT, sid); size = 0; nested = [f[1] for f in found if f[1] != d and f[1].startswith(d + os.sep)]
        files = []
        for dd, dds, ff in os.walk(d):
            dds[:] = sorted(x for x in dds if not SKIP_DIR.search('/' + x + '/') and os.path.join(dd, x) not in nested)
            for f in sorted(ff):
                p = os.path.join(dd, f); r = os.path.relpath(p, d).replace(os.sep, '/')
                if os.path.islink(p) or os.path.splitext(f)[1].lower() not in TEXT or os.path.getsize(p) > MAX_FILE or f in ('package-lock.json', 'README.md', 'CHANGELOG.md', 'CONTRIBUTING.md'): continue
                if d == base and '/' in r and r.split('/')[0] not in ('references', 'scripts', 'assets', 'docs', 'reference'): continue
                files.append((r != 'SKILL.md', not r.endswith('.md'), os.path.getsize(p), r, p))
        for _, _, s, r, p in sorted(files):
            if size + s > MAX_SKILL: continue
            t = open(p, 'rb').read()
            if b'\0' in t: continue
            os.makedirs(os.path.dirname(os.path.join(dst, r)), exist_ok=True); open(os.path.join(dst, r), 'wb').write(t.replace(b'\r\n', b'\n')); size += s
        index.append(dict(id=sid, name=meta.get('name') or sid, description=re.sub(r'\s+', ' ', meta['description'])[:600], category=cat, source=repo, license=lic, dir=sid)); n += 1
    l = next((f for f in sorted(os.listdir(base)) if re.match(r'licen[sc]e', f, re.I)), None) or None
    text = open(os.path.join(base, l), encoding='utf8').read() if l else open(os.path.join(base, 'skills', 'frontend-design', 'LICENSE.txt'), encoding='utf8').read()
    if os.path.exists(os.path.join(base, 'NOTICE')): text = open(os.path.join(base, 'NOTICE'), encoding='utf8').read() + '\n\n' + text
    open(os.path.join(OUT, 'licenses', repo.replace('/', '_') + '.txt'), 'w', encoding='utf8').write(text)
    commit = subprocess.run(['git', '-C', base, 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip(); sources.append((repo, lic, commit, n)); print(f'{repo:55} {n}')
json.dump({'skills': sorted(index, key=lambda s: (s['category'], s['id']))}, open(os.path.join(OUT, 'index.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=0)
with open(os.path.join(OUT, 'ATTRIBUTION.md'), 'w', encoding='utf8') as f:
    f.write('# Herkunft der mitgelieferten Skills\n\nSoul liefert diese Fachanleitungen aus freien GitHub-Projekten mit. Die Texte sind unverändert, weggelassen wurden Bilder, Testdateien und Duplikate. Die vollständigen Lizenztexte liegen im Ordner `licenses`.\n\n| Projekt | Lizenz | Skills | Stand |\n|---|---|---|---|\n')
    for r, l, c, n in sources: f.write(f'| [{r}](https://github.com/{r}) | {l} | {n} | `{c[:10]}` |\n')
print(len(index), 'skills')
