#!/usr/bin/env python3
"""Put one shot from several capture folders into a labelled grid.

    python grid.py out.jpg forest.png shots/low shots/mid shots/high shots/extreme

Folder names become labels; frame time and triangles come from timings.csv.
Needs Pillow.
"""
import argparse
import csv
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("out", type=Path)
ap.add_argument("shot", help="file name inside every folder")
ap.add_argument("folders", nargs="+", type=Path)
ap.add_argument("--columns", type=int, default=2)
ap.add_argument("--width", type=int, default=960, help="width of one picture")
ap.add_argument("--labels", help="comma separated, instead of folder names")
ap.add_argument("--crop", help="x,y,w,h in source pixels, to compare detail")
args = ap.parse_args()

labels = args.labels.split(",") if args.labels else [f.name for f in args.folders]
font = ImageFont.load_default(size=22)
tiles = []
for folder, label in zip(args.folders, labels, strict=True):
    image = Image.open(folder / args.shot).convert("RGB")
    if args.crop:
        x, y, w, h = map(int, args.crop.split(","))
        image = image.crop((x, y, x + w, y + h))
    height = round(image.height * args.width / image.width)
    tile = Image.new("RGB", (args.width, height + 34), "#111")
    tile.paste(image.resize((args.width, height), Image.LANCZOS), (0, 34))
    table = folder / "timings.csv"
    if table.is_file():
        with table.open(newline="", encoding="utf-8") as f:
            row = next((r for r in csv.DictReader(f) if r["name"] == Path(args.shot).stem), None)
        if row:
            label += f"    {float(row['median_ms']):.1f} ms"
            if int(row.get("triangles") or 0):
                label += f"    {int(row['triangles']) / 1e6:.2f} M triangles"
    ImageDraw.Draw(tile).text((12, 4), label, fill="white", font=font)
    tiles.append(tile)

rows = -(-len(tiles) // args.columns)
w, h = tiles[0].size
sheet = Image.new("RGB", (args.columns * (w + 6) - 6, rows * (h + 6) - 6), "black")
for i, tile in enumerate(tiles):
    sheet.paste(tile, (i % args.columns * (w + 6), i // args.columns * (h + 6)))
sheet.save(args.out, quality=90)
print(args.out, sheet.size)
