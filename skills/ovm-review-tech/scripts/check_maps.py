"""Zero-dependency pure-Python texture & tangent-space normal map validator.

Works identically in bare Python 3.9+ (stdlib only) AND inside Blender Python
(auto-accelerates with numpy when installed; falls back cleanly to pure Python).

Checks:
- PNG header validation (signature, IHDR dimensions, exact bit depth byte 24,
  color mode, optional power-of-two / expected resolution).
- Tangent-space normal map verification:
  * 8-bit quantization unit-normal bound: | ||n|| - 1 | <= sqrt(3)/255 + 1e-6
  * Negative/inverted tangent Z detection: B < 127
  * Mean B channel & low-B noise warning (catches double height+normal noise)
- Channel preservation firewall (`--compare orig.png modified.png`):
  verifies disallowed RGBA channels have zero pixel changes.
- Nyquist texel frequency check (`--nyquist-res --tiling --repeats`):
  verifies pixels per pattern cycle >= 4.0 to prevent moire aliasing.
- Strict 3-state verdict (`pass` / `fail` / `degraded`).
"""

import argparse
import json
import math
from pathlib import Path
import struct
import sys
import zlib

try:
    import numpy as _np
except Exception:
    _np = None

PNG_SIG = b"\x89PNG\r\n\x1a\n"
COLOR_TYPE_INFO = {
    0: ("L", 1),
    2: ("RGB", 3),
    3: ("P", 1),
    4: ("LA", 2),
    6: ("RGBA", 4),
}


def _paeth(a, b, c):
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def parse_png_header(raw_bytes):
    """Read PNG IHDR metadata directly (including exact byte 24 bit depth)."""
    if len(raw_bytes) < 33 or raw_bytes[:8] != PNG_SIG:
        raise ValueError("Not a valid PNG file (missing PNG signature)")
    ihdr_len = struct.unpack(">I", raw_bytes[8:12])[0]
    ihdr_tag = raw_bytes[12:16]
    if ihdr_tag != b"IHDR" or ihdr_len != 13:
        raise ValueError("Invalid PNG IHDR chunk")
    width, height, bit_depth, color_type, compression, filter_method, interlace = struct.unpack(
        ">IIBBBBB", raw_bytes[16:29]
    )
    # Byte 24 of PNG file is always IHDR bit_depth.
    assert bit_depth == raw_bytes[24]
    mode, channels = COLOR_TYPE_INFO.get(color_type, (f"UNKNOWN({color_type})", 0))
    return {
        "width": width,
        "height": height,
        "bit_depth": bit_depth,
        "color_type": color_type,
        "mode": mode,
        "channels": channels,
        "compression": compression,
        "filter_method": filter_method,
        "interlace": interlace,
    }


def decode_png_8bit(path):
    """Pure-Python decoder for non-interlaced 8-bit L/LA/RGB/RGBA PNG files."""
    raw = path.read_bytes()
    hdr = parse_png_header(raw)
    if hdr["bit_depth"] != 8:
        return hdr, None, f"bit_depth={hdr['bit_depth']} (expected 8 for pixel check)"
    if hdr["interlace"] != 0:
        return hdr, None, "interlaced Adam7 PNG not supported by pure-stdlib decoder"
    if hdr["color_type"] not in (0, 2, 4, 6):
        return hdr, None, f"indexed/unsupported PNG color_type={hdr['color_type']} ({hdr['mode']})"

    idat_parts = []
    pos = 8
    total_len = len(raw)
    while pos + 8 <= total_len:
        chunk_len = struct.unpack(">I", raw[pos:pos + 4])[0]
        chunk_type = raw[pos + 4:pos + 8]
        chunk_data = raw[pos + 8:pos + 8 + chunk_len]
        pos += 12 + chunk_len
        if chunk_type == b"IDAT":
            idat_parts.append(chunk_data)
        elif chunk_type == b"IEND":
            break

    decompressed = zlib.decompress(b"".join(idat_parts))
    w, h, bpp = hdr["width"], hdr["height"], hdr["channels"]
    stride = w * bpp
    expected_len = h * (1 + stride)
    if len(decompressed) < expected_len:
        raise ValueError(f"Truncated PNG IDAT stream ({len(decompressed)} < {expected_len})")

    out = bytearray(h * stride)
    prev = bytes(stride)
    src_off = 0
    dst_off = 0

    for _ in range(h):
        ftype = decompressed[src_off]
        src_off += 1
        row = bytearray(decompressed[src_off:src_off + stride])
        src_off += stride
        if ftype == 0:
            pass
        elif ftype == 1:
            for i in range(bpp, stride):
                row[i] = (row[i] + row[i - bpp]) & 0xFF
        elif ftype == 2:
            for i in range(stride):
                row[i] = (row[i] + prev[i]) & 0xFF
        elif ftype == 3:
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + ((left + prev[i]) >> 1)) & 0xFF
        elif ftype == 4:
            for i in range(stride):
                a = row[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + _paeth(a, b, c)) & 0xFF
        else:
            raise ValueError(f"Unsupported PNG scanline filter type: {ftype}")
        out[dst_off:dst_off + stride] = row
        prev = row
        dst_off += stride

    return hdr, out, None


def _is_pot(n):
    return n > 0 and (n & (n - 1)) == 0


def parse_expect_size(spec):
    if not spec:
        return None
    raw = spec.lower().strip()
    if "x" in raw:
        w, h = raw.split("x", 1)
        return (int(w), int(h))
    s = int(raw)
    return (s, s)


def validate_format(path, *, expect_bit_depth=8, expect_size=None, require_pot=False, expect_modes=None):
    hdr = parse_png_header(path.read_bytes())
    problems = []
    if expect_bit_depth is not None and hdr["bit_depth"] != expect_bit_depth:
        problems.append(f"bit_depth={hdr['bit_depth']} != expected {expect_bit_depth}")
    if expect_size is not None and (hdr["width"], hdr["height"]) != expect_size:
        problems.append(f"size={hdr['width']}x{hdr['height']} != expected {expect_size[0]}x{expect_size[1]}")
    if require_pot and not (_is_pot(hdr["width"]) and _is_pot(hdr["height"])):
        problems.append(f"non_power_of_two={hdr['width']}x{hdr['height']}")
    if expect_modes and hdr["mode"] not in expect_modes:
        problems.append(f"mode={hdr['mode']} not in {sorted(expect_modes)}")
    return {
        "path": str(path),
        "header": hdr,
        "problems": problems,
        "verdict": "fail" if problems else "pass",
    }


def validate_normal_map(path, *, expect_size=None, require_pot=False, orig_path=None):
    hdr, pixels, degrade_reason = decode_png_8bit(path)
    problems = []
    warnings = []
    degraded = []

    if hdr["bit_depth"] != 8:
        problems.append(f"expected 8-bit PNG, got {hdr['bit_depth']}-bit")
    if hdr["mode"] not in ("RGB", "RGBA"):
        problems.append(f"expected RGB/RGBA normal map, got {hdr['mode']}")
    if expect_size is not None and (hdr["width"], hdr["height"]) != expect_size:
        problems.append(f"size={hdr['width']}x{hdr['height']} != expected {expect_size[0]}x{expect_size[1]}")
    if require_pot and not (_is_pot(hdr["width"]) and _is_pot(hdr["height"])):
        problems.append(f"non_power_of_two={hdr['width']}x{hdr['height']}")

    if pixels is None:
        if degrade_reason and not problems:
            degraded.append(degrade_reason)
        return {
            "path": str(path),
            "header": hdr,
            "problems": problems,
            "warnings": warnings,
            "degraded_reasons": degraded,
            "verdict": "fail" if problems else "degraded",
        }

    w, h, ch = hdr["width"], hdr["height"], hdr["channels"]
    total_px = w * h
    tol = math.sqrt(3.0) / 255.0 + 1e-6

    if _np is not None:
        arr = _np.frombuffer(pixels, dtype=_np.uint8).reshape((total_px, ch))
        rgb = arr[:, :3]
        vec = rgb.astype(_np.float32) / 127.5 - 1.0
        lengths = _np.linalg.norm(vec, axis=1)
        err = _np.abs(lengths - 1.0)
        invalid_len = int(_np.count_nonzero(err > tol))
        neg_z = int(_np.count_nonzero(rgb[:, 2] < 127))
        mean_err = float(err.mean())
        max_err = float(err.max())
        mean_b = float(rgb[:, 2].mean())
        low_b_ratio = float(_np.count_nonzero(rgb[:, 2] < 180) / max(total_px, 1))
    else:
        invalid_len = 0
        neg_z = 0
        err_sum = 0.0
        max_err = 0.0
        b_sum = 0
        low_b = 0
        for off in range(0, total_px * ch, ch):
            r = pixels[off]
            g = pixels[off + 1]
            b = pixels[off + 2]
            nx = r / 127.5 - 1.0
            ny = g / 127.5 - 1.0
            nz = b / 127.5 - 1.0
            e = abs(math.sqrt(nx * nx + ny * ny + nz * nz) - 1.0)
            err_sum += e
            if e > max_err:
                max_err = e
            if e > tol:
                invalid_len += 1
            if b < 127:
                neg_z += 1
            b_sum += b
            if b < 180:
                low_b += 1
        mean_err = err_sum / max(total_px, 1)
        mean_b = b_sum / max(total_px, 1)
        low_b_ratio = low_b / max(total_px, 1)

    if invalid_len > 0:
        problems.append(f"invalid_unit_length_pixels={invalid_len} (tol={tol:.6f}, max_err={max_err:.5f})")
    if neg_z > 0:
        problems.append(f"negative_z_pixels={neg_z} (B < 127)")
    if mean_b < 190.0:
        warnings.append(f"low_mean_B={mean_b:.1f} (check for noisy double normal+height bake)")

    changed_pixels = None
    if orig_path is not None:
        ohdr, opix, odegrade = decode_png_8bit(orig_path)
        if opix is None:
            degraded.append(f"orig_normal decode skipped: {odegrade}")
        elif (ohdr["width"], ohdr["height"]) != (w, h):
            problems.append("orig_normal dimensions differ from modified normal")
        else:
            och = ohdr["channels"]
            if _np is not None:
                oarr = _np.frombuffer(opix, dtype=_np.uint8).reshape((total_px, och))[:, :3]
                narr = _np.frombuffer(pixels, dtype=_np.uint8).reshape((total_px, ch))[:, :3]
                changed_pixels = int(_np.any(oarr != narr, axis=1).sum())
            else:
                changed_pixels = 0
                for idx in range(total_px):
                    o0, n0 = idx * och, idx * ch
                    if (opix[o0] != pixels[n0] or opix[o0 + 1] != pixels[n0 + 1]
                            or opix[o0 + 2] != pixels[n0 + 2]):
                        changed_pixels += 1
            if changed_pixels == 0:
                problems.append("normal map unchanged relative to --normal-orig")

    verdict = "fail" if problems else ("degraded" if degraded else "pass")
    return {
        "path": str(path),
        "header": hdr,
        "pixels": total_px,
        "invalid_length_pixels": invalid_len,
        "negative_z_pixels": neg_z,
        "mean_length_error": round(mean_err, 6),
        "max_length_error": round(max_err, 6),
        "mean_b": round(mean_b, 2),
        "low_b_ratio": round(low_b_ratio, 4),
        "changed_pixels": changed_pixels,
        "problems": problems,
        "warnings": warnings,
        "degraded_reasons": degraded,
        "verdict": verdict,
    }


def validate_channel_firewall(orig_path, mod_path, allow_channels=()):
    """Ensure only explicitly allowed RGBA channels changed between two PNG maps."""
    ohdr, opix, odeg = decode_png_8bit(orig_path)
    mhdr, mpix, mdeg = decode_png_8bit(mod_path)
    problems = []
    degraded = []

    if (ohdr["width"], ohdr["height"], ohdr["channels"]) != (mhdr["width"], mhdr["height"], mhdr["channels"]):
        problems.append(
            f"format mismatch: orig={ohdr['width']}x{ohdr['height']} {ohdr['mode']} "
            f"vs mod={mhdr['width']}x{mhdr['height']} {mhdr['mode']}"
        )
        return {
            "orig": str(orig_path), "modified": str(mod_path),
            "problems": problems, "degraded_reasons": degraded, "verdict": "fail",
        }
    if opix is None or mpix is None:
        degraded.append(f"decode skipped: orig={odeg} mod={mdeg}")
        return {
            "orig": str(orig_path), "modified": str(mod_path),
            "problems": problems, "degraded_reasons": degraded, "verdict": "degraded",
        }

    ch = ohdr["channels"]
    total_px = ohdr["width"] * ohdr["height"]
    names = ["L", "A"][:ch] if ch <= 2 else ["R", "G", "B", "A"][:ch]
    allowed = {c.upper() for c in allow_channels}

    if _np is not None:
        oa = _np.frombuffer(opix, dtype=_np.uint8).reshape((total_px, ch))
        ma = _np.frombuffer(mpix, dtype=_np.uint8).reshape((total_px, ch))
        diffs = _np.count_nonzero(oa != ma, axis=0).tolist()
    else:
        diffs = [0] * ch
        for idx in range(0, total_px * ch, ch):
            for c in range(ch):
                if opix[idx + c] != mpix[idx + c]:
                    diffs[c] += 1

    channel_diffs = dict(zip(names, diffs))
    for cname, cnt in channel_diffs.items():
        if cnt > 0 and cname not in allowed:
            problems.append(f"disallowed channel {cname} changed ({cnt} px)")

    return {
        "orig": str(orig_path),
        "modified": str(mod_path),
        "allowed_channels": sorted(allowed),
        "channel_diffs": channel_diffs,
        "problems": problems,
        "degraded_reasons": degraded,
        "verdict": "fail" if problems else "pass",
    }


def validate_nyquist(res, tiling, repeats, min_px_per_cycle=4.0):
    if res <= 0 or tiling <= 0 or repeats <= 0:
        raise ValueError("nyquist-res, tiling, and repeats must be positive")
    px_per_cycle = res / (tiling * repeats)
    problems = []
    if px_per_cycle < min_px_per_cycle:
        problems.append(
            f"aliasing risk: {px_per_cycle:.2f} px/cycle < {min_px_per_cycle:.1f} minimum"
        )
    return {
        "resolution": res,
        "tiling": tiling,
        "repeats": repeats,
        "pixels_per_cycle": round(px_per_cycle, 3),
        "min_pixels_per_cycle": min_px_per_cycle,
        "problems": problems,
        "verdict": "fail" if problems else "pass",
    }


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--map", action="append", type=Path, default=[],
                        help="General PNG map to validate format/depth/size (repeatable).")
    parser.add_argument("--normal", action="append", type=Path, default=[],
                        help="Tangent-space normal PNG to validate unit length & Z direction (repeatable).")
    parser.add_argument("--normal-orig", type=Path,
                        help="Optional reference normal PNG to confirm normal actually changed.")
    parser.add_argument("--compare", nargs=2, action="append", metavar=("ORIG", "MOD"), default=[],
                        help="Compare two PNG maps for unexpected channel mutations (repeatable).")
    parser.add_argument("--allow-channels", default="",
                        help="Comma-separated channel letters permitted to change in --compare (e.g. 'B' for AO).")
    parser.add_argument("--expect-bit-depth", type=int, default=8, help="Expected PNG bit depth (default 8).")
    parser.add_argument("--expect-size", help="Expected size WxH or square integer (e.g. 2048 or 2048x1024).")
    parser.add_argument("--require-pot", action="store_true", help="Fail if width/height are not powers of two.")
    parser.add_argument("--nyquist-res", type=int, help="Texture resolution for Nyquist check.")
    parser.add_argument("--tiling", type=float, default=1.0, help="UV tiling factor for Nyquist check.")
    parser.add_argument("--repeats", type=float, default=1.0, help="Pattern repeats per tile for Nyquist check.")
    parser.add_argument("--out", type=Path, help="Output JSON report path.")
    parser.add_argument("--force", action="store_true", help="Allow overwriting an existing --out file.")
    parser.add_argument("--require-pass", action="store_true", help="Exit with code 3 unless verdict == 'pass'.")
    args = parser.parse_args(argv)

    if not (args.map or args.normal or args.compare or args.nyquist_res):
        parser.error("Provide at least one of --map, --normal, --compare, or --nyquist-res")

    expect_size = parse_expect_size(args.expect_size)
    allow_ch = [c.strip() for c in args.allow_channels.split(",") if c.strip()]

    report = {
        "backend": "numpy" if _np is not None else "pure_python",
        "maps": [],
        "normals": [],
        "compares": [],
        "nyquist": None,
    }

    verdicts = []
    for p in args.map:
        res = validate_format(
            p,
            expect_bit_depth=args.expect_bit_depth,
            expect_size=expect_size,
            require_pot=args.require_pot,
        )
        report["maps"].append(res)
        verdicts.append(res["verdict"])

    for p in args.normal:
        res = validate_normal_map(
            p, expect_size=expect_size, require_pot=args.require_pot, orig_path=args.normal_orig
        )
        report["normals"].append(res)
        verdicts.append(res["verdict"])

    for orig, mod in args.compare:
        res = validate_channel_firewall(Path(orig), Path(mod), allow_channels=allow_ch)
        report["compares"].append(res)
        verdicts.append(res["verdict"])

    if args.nyquist_res:
        res = validate_nyquist(args.nyquist_res, args.tiling, args.repeats)
        report["nyquist"] = res
        verdicts.append(res["verdict"])

    if "fail" in verdicts:
        overall = "fail"
    elif "degraded" in verdicts:
        overall = "degraded"
    else:
        overall = "pass"
    report["verdict"] = overall

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        mode = "w" if args.force else "x"
        with args.out.open(mode, encoding="utf-8") as f:
            json.dump(report, f, indent=2, ensure_ascii=False, allow_nan=False)
            f.write("\n")

    # Compact <=10-line stdout summary.
    out_note = f" report={args.out}" if args.out else ""
    print(f"check_maps: verdict={overall.upper()} backend={report['backend']} "
          f"checks={len(verdicts)}{out_note}")
    lines = 1
    for item in report["normals"]:
        if lines >= 9:
            break
        print(f"  [normal] {item['verdict'].upper()} {Path(item['path']).name}: "
              f"invalid_len={item.get('invalid_length_pixels')} neg_z={item.get('negative_z_pixels')} "
              f"mean_err={item.get('mean_length_error')} mean_B={item.get('mean_b')}")
        lines += 1
    for item in report["compares"]:
        if lines >= 9:
            break
        print(f"  [compare] {item['verdict'].upper()} {Path(item['modified']).name}: "
              f"diffs={item.get('channel_diffs')}")
        lines += 1
    for item in report["maps"]:
        if lines >= 9:
            break
        h = item["header"]
        print(f"  [map] {item['verdict'].upper()} {Path(item['path']).name}: "
              f"{h['width']}x{h['height']} {h['bit_depth']}bit {h['mode']}")
        lines += 1
    if report["nyquist"] and lines < 10:
        nq = report["nyquist"]
        print(f"  [nyquist] {nq['verdict'].upper()} {nq['pixels_per_cycle']} px/cycle "
              f"(min {nq['min_pixels_per_cycle']})")

    if args.require_pass and overall != "pass":
        raise SystemExit(3)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    main(argv)
