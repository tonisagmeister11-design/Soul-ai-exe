#!/usr/bin/env python3
"""Download reference pictures or sound recordings that need no licence (CC0 and public domain only).

    python fetch_refs.py OUTDIR "semi-automatic pistol" "oil lamp" --count 6
    python fetch_refs.py OUTDIR "forest birds" "gravel footsteps" --audio

Searches Openverse with license=cc0,pdm and writes SOURCES.md next to the files.
Running the same search again keeps the files that are there and adds only new ones.
The licence label comes from the uploader's page: open the link before shipping
a file. Logos and brand names in a picture stay protected trademarks.
"""
import argparse
import hashlib
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://api.openverse.org/v1/"
PICTURES, SOUNDS = (".jpg", ".jpeg", ".png"), (".mp3", ".ogg", ".oga", ".wav", ".flac")
AGENT = {"User-Agent": "reference-image-fetcher/1.0"}
LIMIT = 8 * 1024 * 1024


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60) as r:
        return r.read(LIMIT + 1)


def earlier(out, notes, slug):
    """Highest number used so far for this search, and the pages whose file is still in the folder."""
    name = re.compile(re.escape(slug) + r"-(\d+)\.\w+")
    used, pages = [0], set()
    for path in out.iterdir():
        if m := name.fullmatch(path.name):
            used.append(int(m[1]))
    for line in notes.read_text(encoding="utf-8").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) == 4 and (m := name.fullmatch(cells[0])):
            used.append(int(m[1]))
            if (out / cells[0]).exists():
                pages.add(cells[3])
    return max(used), pages


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out", type=Path)
    ap.add_argument("queries", nargs="+")
    ap.add_argument("--count", type=int, default=6, help="files per query")
    ap.add_argument("--audio", action="store_true", help="recordings in place of pictures")
    ap.add_argument("--source", default="", help="limit to one source, e.g. wikimedia")
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    notes = args.out / "SOURCES.md"
    if not notes.exists():
        notes.write_text(f"# {'Recordings' if args.audio else 'Reference pictures'} (CC0 / public domain)\n\n| File | Licence | Title | Page |\n|---|---|---|---|\n", encoding="utf-8")

    for query in args.queries:
        params = {"q": query, "license": "cc0,pdm", "page_size": 20}
        if args.source:
            params["source"] = args.source
        try:
            results = json.loads(get(API + ("audio/?" if args.audio else "images/?") + urllib.parse.urlencode(params)))["results"]
        except urllib.error.HTTPError as e:
            print(f"{query}: search refused ({e.code}); wait a while and run it again")
            continue
        slug = re.sub(r"[^a-z0-9]+", "-", query.lower()).strip("-")
        last, have = earlier(args.out, notes, slug)
        saved = kept = 0
        seen = set()
        words = query.lower().split()
        for r in results:
            if saved >= args.count:
                break
            if r["license"] not in ("cc0", "pdm"):
                continue
            text = " ".join([r.get("title") or ""] + [t["name"] for t in r.get("tags") or []]).lower()
            if not all(w in text for w in words):  # the search is loose, so check title and tags
                continue
            if r["foreign_landing_url"] in have:
                kept += 1
                continue
            url = r["url"]
            ext = Path(urllib.parse.urlparse(url).path).suffix.lower()
            if args.audio and not ext and r.get("filetype"):
                ext = "." + r["filetype"]
            if ext not in (SOUNDS if args.audio else PICTURES):
                continue
            path = args.out / f"{slug}-{last + saved + 1}{ext}"
            data = b""
            for link in (url, None if args.audio else r.get("thumbnail")):  # the thumbnail is Openverse's own smaller copy
                try:
                    data = get(link) if link else b""
                except OSError:
                    continue
                if 0 < len(data) <= LIMIT:
                    break
            if not 0 < len(data) <= LIMIT:
                print(f"skip {url}")
                continue
            digest = hashlib.sha256(data).hexdigest()
            if digest in seen or (r.get("title"), r.get("creator")) in seen:
                continue
            seen.update({digest, (r.get("title"), r.get("creator"))})
            path.write_bytes(data)
            title = (r.get("title") or "untitled").replace("|", "/")[:70]
            with notes.open("a", encoding="utf-8") as f:
                f.write(f"| {path.name} | {r['license']} | {title} | {r['foreign_landing_url']} |\n")
            saved += 1
            time.sleep(1.5)
        print(f"{query}: {saved} saved" + (f", {kept} already here" if kept else ""))


if __name__ == "__main__":
    main()
