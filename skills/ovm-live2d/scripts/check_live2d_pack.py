"""Read-only Live2D runtime pack, layered SVG, and PSD validator.

Zero-dependency Python 3.9+ stdlib core; upgrades automatically with Pillow /
psd-tools when installed and reports honest `degraded` status when pixel-level
checks are skipped.

Exit codes: 0 = pass, 1 = fail (hard errors), 2 = degraded (warnings or skipped checks).
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict, deque
import json
import math
from pathlib import Path
import re
import struct
import sys
import xml.etree.ElementTree as ET

try:
    from PIL import Image  # type: ignore
except Exception:
    Image = None

try:
    from psd_tools import PSDImage  # type: ignore
except Exception:
    PSDImage = None

VALID_EXP_BLENDS = {"Add", "Multiply", "Overwrite"}
PNG_SIG = b"\x89PNG\r\n\x1a\n"
GENERIC_LAYER_RE = re.compile(r"^(?:layer|g|group|path|rect|ellipse|图层|レイヤー)\s*[-_#]?\d*$", re.I)


def is_pow2(n: int) -> bool:
    return n > 0 and (n & (n - 1)) == 0


def read_json_file(path: Path, errors: list[str], label: str) -> dict | list | None:
    try:
        raw = path.read_bytes()
    except OSError as exc:
        errors.append(f"{label}: cannot read file ({exc})")
        return None
    if raw.startswith(b"\xef\xbb\xbf"):
        raw = raw[3:]
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError) as exc:
        errors.append(f"{label}: invalid JSON ({exc})")
        return None


def inspect_png_header(path: Path) -> tuple[dict | None, str | None]:
    try:
        head = path.read_bytes()[:33]
    except OSError as exc:
        return None, f"cannot read PNG ({exc})"
    if len(head) < 26 or head[:8] != PNG_SIG or head[12:16] != b"IHDR":
        return None, "invalid PNG signature or IHDR chunk"
    w, h = struct.unpack(">II", head[16:24])
    bit_depth, color_type = head[24], head[25]
    return {"width": w, "height": h, "bit_depth": bit_depth, "color_type": color_type}, None


def inspect_pixels_with_pil(path: Path) -> dict:
    """Count tiny isolated debris islands (<25px) and bright alpha-halo fringes."""
    with Image.open(path) as im:
        rgba = im.convert("RGBA")
        w, h = rgba.size
        # Downsample very large 4K atlases to <=1024px for fast pure-Python BFS.
        scale = 1.0
        if max(w, h) > 1024:
            scale = 1024.0 / max(w, h)
            rgba = rgba.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.NEAREST)
        sw, sh = rgba.size
        data = rgba.tobytes()

    alpha_on = bytearray(sw * sh)
    halo_px = 0
    semi_px = 0
    opaque_px = 0
    for idx in range(sw * sh):
        off = idx * 4
        r, g, b, a = data[off], data[off + 1], data[off + 2], data[off + 3]
        if a > 24:
            alpha_on[idx] = 1
            opaque_px += 1
        if 0 < a < 40:
            semi_px += 1
            if r > 235 and g > 235 and b > 235:
                halo_px += 1

    # Connected components (4-connected) for debris island counting (<25 scaled px).
    visited = bytearray(sw * sh)
    threshold = max(2, int(25 * (scale * scale)))
    debris = 0
    components = 0
    if opaque_px > 500:
        for start in range(sw * sh):
            if not alpha_on[start] or visited[start]:
                continue
            components += 1
            size = 0
            q = deque([start])
            visited[start] = 1
            while q:
                cur = q.popleft()
                size += 1
                x, y = cur % sw, cur // sw
                if x > 0 and alpha_on[cur - 1] and not visited[cur - 1]:
                    visited[cur - 1] = 1
                    q.append(cur - 1)
                if x + 1 < sw and alpha_on[cur + 1] and not visited[cur + 1]:
                    visited[cur + 1] = 1
                    q.append(cur + 1)
                if y > 0 and alpha_on[cur - sw] and not visited[cur - sw]:
                    visited[cur - sw] = 1
                    q.append(cur - sw)
                if y + 1 < sh and alpha_on[cur + sw] and not visited[cur + sw]:
                    visited[cur + sw] = 1
                    q.append(cur + sw)
            if size < threshold:
                debris += 1
    halo_ratio = round(halo_px / semi_px, 3) if semi_px else 0.0
    return {
        "scanned_size": [sw, sh],
        "opaque_pixels": opaque_px,
        "components": components,
        "debris_islands_lt25px": debris,
        "bright_alpha_halo_pixels": halo_px,
        "bright_alpha_halo_ratio": halo_ratio,
    }


def check_texture_file(
    path: Path,
    label: str,
    errors: list[str],
    warnings: list[str],
    degraded: list[str],
    check_pixels: bool,
) -> dict:
    info: dict = {"file": label}
    if not path.is_file() or path.stat().st_size == 0:
        errors.append(f"{label}: missing or empty texture file")
        return info
    if path.suffix.lower() == ".png":
        hdr, err = inspect_png_header(path)
        if err:
            errors.append(f"{label}: {err}")
            return info
        info.update(hdr)
        w, h = hdr["width"], hdr["height"]
        if not (is_pow2(w) and is_pow2(h)):
            warnings.append(f"{label}: non-power-of-two texture ({w}x{h})")
        if max(w, h) > 4096:
            warnings.append(f"{label}: texture exceeds 4096px ({w}x{h}), may fail on mobile/OBS GPUs")
        if hdr["color_type"] not in (4, 6):
            warnings.append(f"{label}: PNG color_type={hdr['color_type']} has no alpha channel (RGBA expected)")
    if check_pixels:
        if Image is not None:
            px = inspect_pixels_with_pil(path)
            info["pixel_qa"] = px
            if px["debris_islands_lt25px"] > 0:
                warnings.append(f"{label}: found {px['debris_islands_lt25px']} tiny debris island(s) (<25px)")
            if px["bright_alpha_halo_pixels"] > 64 and px["bright_alpha_halo_ratio"] > 0.35:
                warnings.append(
                    f"{label}: possible bright alpha halo ({px['bright_alpha_halo_pixels']} semi-transparent white px)"
                )
        else:
            msg = "Pillow not installed: skipped pixel-level tiny-debris and alpha-halo checks"
            if msg not in degraded:
                degraded.append(msg)
    return info


def check_cdi3(path: Path, label: str, errors: list[str], warnings: list[str]) -> tuple[dict, set[str]]:
    doc = read_json_file(path, errors, label)
    known_params: set[str] = set()
    if not isinstance(doc, dict):
        return {}, known_params
    group_ids: set[str] = set()
    for section in ("Parameters", "ParameterGroups", "Parts"):
        items = doc.get(section, [])
        if not isinstance(items, list):
            errors.append(f"{label}: '{section}' must be a list")
            continue
        seen: Counter[str] = Counter()
        for idx, item in enumerate(items):
            if not isinstance(item, dict):
                errors.append(f"{label}: {section}[{idx}] must be an object")
                continue
            pid = item.get("Id")
            if not isinstance(pid, str) or not pid.strip():
                errors.append(f"{label}: {section}[{idx}] has empty or missing Id")
            else:
                seen[pid] += 1
                if section == "Parameters":
                    known_params.add(pid)
                elif section == "ParameterGroups":
                    group_ids.add(pid)
        dupes = sorted(k for k, v in seen.items() if v > 1)
        if dupes:
            errors.append(f"{label}: duplicate IDs in {section}: {dupes[:6]}")
    if isinstance(doc.get("Parameters"), list) and group_ids:
        for item in doc["Parameters"]:
            if isinstance(item, dict):
                gid = item.get("GroupId")
                if isinstance(gid, str) and gid and gid not in group_ids:
                    warnings.append(f"{label}: parameter '{item.get('Id')}' references unknown GroupId '{gid}'")
    return {
        "parameters": len(known_params),
        "parameter_groups": len(group_ids),
        "parts": len(doc.get("Parts", [])) if isinstance(doc.get("Parts"), list) else 0,
    }, known_params


def check_exp3(
    path: Path,
    label: str,
    known_params: set[str],
    errors: list[str],
    warnings: list[str],
) -> dict:
    doc = read_json_file(path, errors, label)
    if not isinstance(doc, dict):
        return {"file": label}
    if doc.get("Type") != "Live2D Expression":
        warnings.append(f"{label}: Type is {doc.get('Type')!r}, expected 'Live2D Expression'")
    for fkey in ("FadeInTime", "FadeOutTime"):
        if fkey in doc:
            val = doc[fkey]
            if not isinstance(val, (int, float)) or isinstance(val, bool) or val < 0:
                errors.append(f"{label}: {fkey} must be a non-negative number, got {val!r}")
    params = doc.get("Parameters")
    if not isinstance(params, list):
        errors.append(f"{label}: missing or non-list 'Parameters'")
        return {"file": label}
    seen: Counter[str] = Counter()
    for idx, p in enumerate(params):
        if not isinstance(p, dict):
            errors.append(f"{label}: Parameters[{idx}] must be an object")
            continue
        pid = p.get("Id")
        if not isinstance(pid, str) or not pid.strip():
            errors.append(f"{label}: Parameters[{idx}] has empty/missing Id")
        else:
            seen[pid] += 1
            if known_params and pid not in known_params:
                warnings.append(f"{label}: parameter '{pid}' not found in cdi3.json")
        val = p.get("Value")
        if not isinstance(val, (int, float)) or isinstance(val, bool) or not math.isfinite(val):
            errors.append(f"{label}: Parameters[{idx}] ('{pid}') has non-numeric Value {val!r}")
        elif abs(val) > 100.0:
            warnings.append(f"{label}: Parameters[{idx}] ('{pid}') has extreme Value {val}")
        blend = p.get("Blend", "Add")
        if blend not in VALID_EXP_BLENDS:
            errors.append(f"{label}: Parameters[{idx}] ('{pid}') has invalid Blend {blend!r}")
    dupes = sorted(k for k, v in seen.items() if v > 1)
    if dupes:
        errors.append(f"{label}: duplicate parameter IDs: {dupes}")
    return {"file": label, "parameter_count": len(params)}


def detect_cycles(edges: dict[str, set[str]]) -> list[list[str]]:
    state: dict[str, int] = {}  # 0=unvisited, 1=visiting, 2=done
    stack: list[str] = []
    cycles: list[list[str]] = []

    def dfs(node: str) -> None:
        state[node] = 1
        stack.append(node)
        for nxt in sorted(edges.get(node, ())):
            st = state.get(nxt, 0)
            if st == 1:
                idx = stack.index(nxt)
                cycles.append(stack[idx:] + [nxt])
            elif st == 0:
                dfs(nxt)
        stack.pop()
        state[node] = 2

    for node in sorted(edges):
        if state.get(node, 0) == 0:
            dfs(node)
    return cycles


def check_physics3(
    path: Path,
    label: str,
    known_params: set[str],
    errors: list[str],
    warnings: list[str],
) -> dict:
    doc = read_json_file(path, errors, label)
    if not isinstance(doc, dict):
        return {"file": label}
    settings = doc.get("PhysicsSettings")
    if not isinstance(settings, list) or not settings:
        errors.append(f"{label}: PhysicsSettings must be a non-empty list")
        return {"file": label}

    meta = doc.get("Meta", {})
    if isinstance(meta, dict):
        fps = meta.get("Fps")
        if fps is not None and fps not in (30, 60):
            warnings.append(f"{label}: Meta.Fps={fps} (30 or 60 recommended for VTS stability)")
        for mkey, field in (
            ("PhysicsSettingCount", None),
            ("TotalInputCount", "Input"),
            ("TotalOutputCount", "Output"),
            ("VertexCount", "Vertices"),
        ):
            if mkey in meta:
                actual = len(settings) if field is None else sum(
                    len(g.get(field, [])) for g in settings if isinstance(g, dict) and isinstance(g.get(field), list)
                )
                if meta[mkey] != actual:
                    warnings.append(f"{label}: Meta.{mkey}={meta[mkey]} mismatches actual {actual}")

    dep_edges: dict[str, set[str]] = defaultdict(set)
    out_owners: dict[str, list[str]] = defaultdict(list)
    seen_group_ids: Counter[str] = Counter()

    for idx, grp in enumerate(settings):
        if not isinstance(grp, dict):
            errors.append(f"{label}: PhysicsSettings[{idx}] must be an object")
            continue
        gid = grp.get("Id") or f"group_{idx}"
        seen_group_ids[gid] += 1

        norm = grp.get("Normalization")
        if isinstance(norm, dict):
            for axis_key in ("Position", "Angle"):
                axis = norm.get(axis_key)
                if isinstance(axis, dict):
                    mn, mx = axis.get("Minimum"), axis.get("Maximum")
                    if isinstance(mn, (int, float)) and isinstance(mx, (int, float)) and mn >= mx:
                        errors.append(f"{label}: {gid} Normalization.{axis_key} Minimum ({mn}) >= Maximum ({mx})")

        verts = grp.get("Vertices", [])
        n_verts = len(verts) if isinstance(verts, list) else 0
        if n_verts < 2:
            warnings.append(f"{label}: {gid} has <2 physics vertices ({n_verts})")

        in_ids: list[str] = []
        for ii, inp in enumerate(grp.get("Input", [])):
            if not isinstance(inp, dict):
                continue
            src = inp.get("Source", {})
            pid = src.get("Id") if isinstance(src, dict) else None
            if not isinstance(pid, str) or not pid.strip():
                errors.append(f"{label}: {gid}.Input[{ii}] missing Source.Id")
            else:
                in_ids.append(pid)
                if known_params and pid not in known_params:
                    warnings.append(f"{label}: {gid} Input '{pid}' not found in cdi3.json")
            w = inp.get("Weight")
            if not isinstance(w, (int, float)) or isinstance(w, bool) or not math.isfinite(w):
                errors.append(f"{label}: {gid}.Input[{ii}] non-numeric Weight {w!r}")
            elif w <= 0 or w > 100:
                warnings.append(f"{label}: {gid}.Input[{ii}] ('{pid}') Weight={w} outside (0, 100]")

        for oi, out in enumerate(grp.get("Output", [])):
            if not isinstance(out, dict):
                continue
            dst = out.get("Destination", {})
            pid = dst.get("Id") if isinstance(dst, dict) else None
            if not isinstance(pid, str) or not pid.strip():
                errors.append(f"{label}: {gid}.Output[{oi}] missing Destination.Id")
            else:
                out_owners[pid].append(gid)
                if known_params and pid not in known_params:
                    warnings.append(f"{label}: {gid} Output '{pid}' not found in cdi3.json")
                for src_id in in_ids:
                    dep_edges[pid].add(src_id)
            vidx = out.get("VertexIndex")
            if not isinstance(vidx, int) or isinstance(vidx, bool) or vidx < 0 or vidx >= n_verts:
                errors.append(f"{label}: {gid}.Output[{oi}] VertexIndex={vidx!r} out of range [0, {n_verts - 1}]")
            elif vidx == 0:
                warnings.append(f"{label}: {gid}.Output[{oi}] targets fixed root VertexIndex=0")
            scale = out.get("Scale")
            if not isinstance(scale, (int, float)) or isinstance(scale, bool) or not math.isfinite(scale):
                errors.append(f"{label}: {gid}.Output[{oi}] non-numeric Scale {scale!r}")

    dupes = sorted(k for k, v in seen_group_ids.items() if v > 1)
    if dupes:
        errors.append(f"{label}: duplicate PhysicsSettings group IDs: {dupes}")
    for pid, owners in sorted(out_owners.items()):
        if len(owners) > 1:
            warnings.append(f"{label}: output parameter '{pid}' driven by multiple physics groups {owners}")
    cycles = detect_cycles(dep_edges)
    for cyc in cycles:
        errors.append(f"{label}: physics parameter dependency cycle detected: {' -> '.join(cyc)}")

    return {
        "file": label,
        "groups": len(settings),
        "fps": meta.get("Fps") if isinstance(meta, dict) else None,
        "cycles": cycles,
    }


def check_vtube_json(
    path: Path,
    model_dir: Path,
    expected_model: str | None,
    known_params: set[str],
    errors: list[str],
    warnings: list[str],
) -> dict:
    label = path.name
    doc = read_json_file(path, errors, label)
    if not isinstance(doc, dict):
        return {"file": label}
    frefs = doc.get("FileReferences", {})
    if isinstance(frefs, dict):
        mref = frefs.get("Model")
        if expected_model and mref and mref != expected_model:
            warnings.append(f"{label}: FileReferences.Model={mref!r} differs from {expected_model!r}")
        elif mref and not (model_dir / mref).is_file():
            errors.append(f"{label}: FileReferences.Model missing ({mref})")
    ps = doc.get("ParameterSettings", [])
    if isinstance(ps, list):
        for idx, row in enumerate(ps):
            if not isinstance(row, dict):
                continue
            outp = row.get("OutputLive2D")
            if not isinstance(outp, str) or not outp.strip():
                warnings.append(f"{label}: ParameterSettings[{idx}] has empty OutputLive2D")
            elif known_params and outp not in known_params:
                warnings.append(f"{label}: OutputLive2D '{outp}' not found in cdi3.json")
            for lo_k, hi_k in (("InputRangeLower", "InputRangeUpper"), ("OutputRangeLower", "OutputRangeUpper")):
                lo, hi = row.get(lo_k), row.get(hi_k)
                if isinstance(lo, (int, float)) and isinstance(hi, (int, float)) and lo > hi:
                    errors.append(f"{label}: ParameterSettings[{idx}] ('{outp}') {lo_k} ({lo}) > {hi_k} ({hi})")
    hks = doc.get("Hotkeys", [])
    if isinstance(hks, list):
        for idx, hk in enumerate(hks):
            if isinstance(hk, dict) and hk.get("File"):
                if not (model_dir / hk["File"]).is_file():
                    errors.append(f"{label}: Hotkeys[{idx}] missing file '{hk['File']}'")
    return {"file": label, "parameter_mappings": len(ps) if isinstance(ps, list) else 0}


def check_svg_rig(path: Path, errors: list[str], warnings: list[str]) -> dict:
    label = path.name
    try:
        tree = ET.parse(path)
        root = tree.getroot()
    except (OSError, ET.ParseError) as exc:
        errors.append(f"{label}: invalid SVG XML ({exc})")
        return {"file": label}

    def local_tag(tag: str) -> str:
        return tag.split("}", 1)[-1] if "}" in tag else tag

    if local_tag(root.tag) != "svg":
        errors.append(f"{label}: root element is <{local_tag(root.tag)}>, expected <svg>")
    if not root.attrib.get("viewBox"):
        warnings.append(f"{label}: missing viewBox attribute on <svg>")

    id_counts: Counter[str] = Counter()
    groups: list[str] = []
    unnamed_groups = 0
    generic_groups: list[str] = []
    hidden_stubs: list[str] = []
    embedded_images = 0

    for elem in root.iter():
        tag = local_tag(elem.tag)
        eid = elem.attrib.get("id")
        if eid is not None:
            if not eid.strip():
                errors.append(f"{label}: empty id attribute on <{tag}>")
            else:
                id_counts[eid] += 1
        style = elem.attrib.get("style", "")
        opacity_attr = elem.attrib.get("opacity", "").strip()
        is_hidden = (
            opacity_attr in ("0", "0.0", "0.00")
            or elem.attrib.get("display", "").strip().lower() == "none"
            or elem.attrib.get("visibility", "").strip().lower() == "hidden"
            or bool(re.search(r"(?:^|;)\s*(?:opacity\s*:\s*0(?:\.0+)?\s*(?:;|$)|display\s*:\s*none|visibility\s*:\s*hidden)", style, re.I))
        )
        if tag == "g":
            if not eid:
                unnamed_groups += 1
            else:
                groups.append(eid)
                if GENERIC_LAYER_RE.match(eid):
                    generic_groups.append(eid)
            if is_hidden:
                hidden_stubs.append(eid or "<unnamed-g>")
        elif is_hidden and eid:
            hidden_stubs.append(eid)
        if tag == "image":
            embedded_images += 1
        for aval in elem.attrib.values():
            if "data:image/" in aval:
                embedded_images += 1
                break

    dupes = sorted(k for k, v in id_counts.items() if v > 1)
    if dupes:
        errors.append(f"{label}: duplicate SVG element IDs: {dupes[:8]}")
    if unnamed_groups > 0:
        warnings.append(f"{label}: {unnamed_groups} <g> group(s) lack semantic id attributes")
    if generic_groups:
        warnings.append(f"{label}: generic <g> IDs weaken rig semantics: {generic_groups[:6]}")
    if hidden_stubs:
        warnings.append(f"{label}: {len(hidden_stubs)} zero-opacity/hidden stub(s): {hidden_stubs[:6]}")
    if embedded_images > 0:
        warnings.append(f"{label}: found {embedded_images} embedded bitmap <image>/data:image reference(s) (breaks pure-vector SVG rig)")

    return {
        "file": label,
        "semantic_groups": len(groups),
        "unnamed_groups": unnamed_groups,
        "hidden_stubs": len(hidden_stubs),
        "embedded_images": embedded_images,
    }


def check_psd_file(
    path: Path,
    errors: list[str],
    warnings: list[str],
    degraded: list[str],
) -> dict:
    label = path.name
    try:
        raw = path.read_bytes()
    except OSError as exc:
        errors.append(f"{label}: cannot read PSD ({exc})")
        return {"file": label}
    if len(raw) < 26 or raw[:4] != b"8BPS":
        errors.append(f"{label}: invalid PSD signature (expected 8BPS)")
        return {"file": label}

    version, _res, channels, height, width, depth, color_mode = struct.unpack(">H6sHIIHH", raw[4:26])
    info: dict = {
        "file": label,
        "version": version,
        "size": [width, height],
        "channels": channels,
        "bit_depth": depth,
        "color_mode": color_mode,
    }
    if version != 1:
        errors.append(f"{label}: PSB (version={version}) is unsupported by PSD2Live/standard Live2D pipelines; save as PSD")
        return info
    if color_mode != 3:
        errors.append(f"{label}: color_mode={color_mode} is not RGB (3); convert from CMYK/Lab/Grayscale to 8-bit RGB")
    if depth == 32:
        errors.append(f"{label}: 32-bit float PSD is unsupported; convert to 8-bit RGB")
    elif depth != 8:
        warnings.append(f"{label}: bit_depth={depth} (8-bit RGB recommended for Live2D)")

    # Pure-stdlib PSD Layer Info parser for layer names and bboxes.
    layer_names: list[str] = []
    empty_bbox_layers: list[str] = []
    try:
        pos = 26
        cm_len = struct.unpack_from(">I", raw, pos)[0]
        pos += 4 + cm_len
        ir_len = struct.unpack_from(">I", raw, pos)[0]
        pos += 4 + ir_len
        lm_len = struct.unpack_from(">I", raw, pos)[0]
        pos += 4
        if lm_len > 0 and pos + 4 <= len(raw):
            li_len = struct.unpack_from(">I", raw, pos)[0]
            pos += 4
            if li_len > 0 and pos + 2 <= len(raw):
                layer_count = abs(struct.unpack_from(">h", raw, pos)[0])
                pos += 2
                for _ in range(layer_count):
                    top, left, bottom, right = struct.unpack_from(">iiii", raw, pos)
                    pos += 16
                    ch_cnt = struct.unpack_from(">H", raw, pos)[0]
                    pos += 2 + ch_cnt * 6
                    sig = raw[pos : pos + 4]
                    if sig != b"8BIM":
                        break
                    pos += 12  # sig(4) + blend(4) + opacity(1) + clip(1) + flags(1) + pad(1)
                    extra_len = struct.unpack_from(">I", raw, pos)[0]
                    pos += 4
                    extra_end = pos + extra_len
                    mask_len = struct.unpack_from(">I", raw, pos)[0]
                    pos += 4 + mask_len
                    br_len = struct.unpack_from(">I", raw, pos)[0]
                    pos += 4 + br_len
                    name_len = raw[pos]
                    name = raw[pos + 1 : pos + 1 + name_len].decode("utf-8", errors="replace")
                    layer_names.append(name)
                    if (right <= left or bottom <= top) and name and not name.startswith("</"):
                        empty_bbox_layers.append(name)
                    pos = extra_end
    except (struct.error, IndexError):
        warnings.append(f"{label}: PSD layer record section truncated or non-standard")

    info["layer_count"] = len(layer_names)
    if not layer_names:
        warnings.append(f"{label}: no individual PSD layers detected (flattened image?)")
    dupes = sorted(k for k, v in Counter(layer_names).items() if v > 1 and not k.startswith("</"))
    if dupes:
        warnings.append(f"{label}: duplicate PSD layer names: {dupes[:6]}")
    generic = [n for n in layer_names if not n.strip() or GENERIC_LAYER_RE.match(n)]
    if generic:
        warnings.append(f"{label}: {len(generic)} unnamed/generic PSD layer(s): {generic[:6]}")
    if empty_bbox_layers:
        info["empty_bbox_layers"] = empty_bbox_layers[:10]

    if PSDImage is None or Image is None:
        msg = "psd-tools/Pillow not installed: skipped PSD pixel debris and rear-hair coverage checks"
        if msg not in degraded:
            degraded.append(msg)
    return info


def check_runtime_pack(
    model3_path: Path,
    errors: list[str],
    warnings: list[str],
    degraded: list[str],
    check_pixels: bool,
) -> dict:
    model_dir = model3_path.parent
    label = model3_path.name
    doc = read_json_file(model3_path, errors, label)
    details: dict = {"model3": label}
    if not isinstance(doc, dict):
        return details

    frefs = doc.get("FileReferences")
    if not isinstance(frefs, dict):
        errors.append(f"{label}: missing FileReferences object")
        return details

    # 1. MOC3 binary magic
    moc_rel = frefs.get("Moc")
    if not isinstance(moc_rel, str) or not moc_rel:
        errors.append(f"{label}: missing FileReferences.Moc")
    else:
        moc_path = model_dir / moc_rel
        if not moc_path.is_file() or moc_path.stat().st_size < 4:
            errors.append(f"{label}: missing or empty Moc file '{moc_rel}'")
        else:
            magic = moc_path.read_bytes()[:4]
            details["moc3_magic"] = magic.decode("ascii", errors="replace")
            if magic != b"MOC3":
                errors.append(f"{label}: Moc '{moc_rel}' has invalid header {magic!r} (expected b'MOC3')")

    # 2. DisplayInfo (.cdi3.json) first so we collect known_params
    known_params: set[str] = set()
    cdi_rel = frefs.get("DisplayInfo")
    if isinstance(cdi_rel, str) and cdi_rel:
        cdi_path = model_dir / cdi_rel
        if not cdi_path.is_file():
            errors.append(f"{label}: missing DisplayInfo '{cdi_rel}'")
        else:
            details["cdi3"], known_params = check_cdi3(cdi_path, cdi_rel, errors, warnings)

    # 3. Groups (EyeBlink / LipSync)
    groups = doc.get("Groups", [])
    group_names: list[str] = []
    if isinstance(groups, list):
        for g in groups:
            if not isinstance(g, dict):
                continue
            gname = g.get("Name", "")
            group_names.append(gname)
            gids = g.get("Ids", [])
            if isinstance(gids, list):
                if len(set(gids)) != len(gids):
                    errors.append(f"{label}: Group '{gname}' contains duplicate parameter IDs")
                if any(not isinstance(x, str) or not x.strip() for x in gids):
                    errors.append(f"{label}: Group '{gname}' contains empty parameter ID")
    for req in ("EyeBlink", "LipSync"):
        if req not in group_names:
            warnings.append(f"{label}: missing standard Group '{req}' (auto-blink/lip-sync may fail in VTS)")
    details["groups"] = group_names

    # 4. Textures
    tex_list = frefs.get("Textures", [])
    if not isinstance(tex_list, list) or not tex_list:
        errors.append(f"{label}: FileReferences.Textures must be a non-empty list")
    else:
        details["textures"] = [
            check_texture_file(model_dir / t, t, errors, warnings, degraded, check_pixels)
            for t in tex_list
            if isinstance(t, str)
        ]

    # 5. Physics
    phy_rel = frefs.get("Physics")
    if isinstance(phy_rel, str) and phy_rel:
        phy_path = model_dir / phy_rel
        if not phy_path.is_file():
            errors.append(f"{label}: missing Physics '{phy_rel}'")
        else:
            details["physics3"] = check_physics3(phy_path, phy_rel, known_params, errors, warnings)

    # 6. Pose / UserData / Motions / Expressions
    for opt_key in ("Pose", "UserData"):
        rel = frefs.get(opt_key)
        if isinstance(rel, str) and rel and not (model_dir / rel).is_file():
            errors.append(f"{label}: missing {opt_key} '{rel}'")

    exp_list = frefs.get("Expressions", [])
    if isinstance(exp_list, list):
        details["expressions"] = []
        for idx, entry in enumerate(exp_list):
            if not isinstance(entry, dict) or not isinstance(entry.get("File"), str):
                errors.append(f"{label}: Expressions[{idx}] missing File path")
                continue
            epath = model_dir / entry["File"]
            if not epath.is_file():
                errors.append(f"{label}: missing Expression '{entry['File']}'")
            else:
                details["expressions"].append(check_exp3(epath, entry["File"], known_params, errors, warnings))

    motions = frefs.get("Motions", {})
    if isinstance(motions, dict):
        motion_cnt = 0
        for mgrp, entries in motions.items():
            if not isinstance(entries, list):
                continue
            for entry in entries:
                if isinstance(entry, dict) and isinstance(entry.get("File"), str):
                    motion_cnt += 1
                    if not (model_dir / entry["File"]).is_file():
                        errors.append(f"{label}: missing Motion '{entry['File']}' in group '{mgrp}'")
        details["motion_count"] = motion_cnt

    # 7. Sibling .vtube.json & PSD2Live *.report.json
    vtubes = sorted(model_dir.glob("*.vtube.json"))
    if vtubes:
        details["vtube"] = [check_vtube_json(v, model_dir, label, known_params, errors, warnings) for v in vtubes]
    reports = sorted(model_dir.glob("*.report.json"))
    if reports:
        loss_summaries = []
        for rp in reports:
            rdoc = read_json_file(rp, errors, rp.name)
            if isinstance(rdoc, dict):
                loss_summaries.append({"file": rp.name, "keys": sorted(rdoc.keys())[:10]})
        details["psd2live_reports"] = loss_summaries
    return details


def audit_target(target: Path, check_pixels: bool = True) -> dict:
    errors: list[str] = []
    warnings: list[str] = []
    degraded: list[str] = []
    details: dict = {}
    mode = "unknown"

    if not target.exists():
        errors.append(f"Target does not exist: {target}")
    elif target.is_file():
        name = target.name.lower()
        if name.endswith(".model3.json"):
            mode = "live2d-runtime"
            details["runtime"] = check_runtime_pack(target, errors, warnings, degraded, check_pixels)
        elif name.endswith(".svg"):
            mode = "svg-rig"
            details["svg"] = check_svg_rig(target, errors, warnings)
        elif name.endswith(".psd") or name.endswith(".psb"):
            mode = "psd-source"
            details["psd"] = check_psd_file(target, errors, warnings, degraded)
        elif name.endswith(".physics3.json"):
            mode = "physics3"
            details["physics3"] = check_physics3(target, target.name, set(), errors, warnings)
        elif name.endswith(".exp3.json"):
            mode = "exp3"
            details["exp3"] = check_exp3(target, target.name, set(), errors, warnings)
        elif name.endswith(".cdi3.json"):
            mode = "cdi3"
            details["cdi3"], _ = check_cdi3(target, target.name, errors, warnings)
        else:
            errors.append(f"Unsupported file type: {target.name}")
    else:
        mode = "directory"
        model3s = sorted(target.glob("*.model3.json"))
        svgs = sorted(target.glob("*.svg"))
        psds = sorted(list(target.glob("*.psd")) + list(target.glob("*.psb")))
        if model3s:
            mode = "live2d-runtime"
            details["runtimes"] = [check_runtime_pack(m, errors, warnings, degraded, check_pixels) for m in model3s]
        if svgs:
            details["svgs"] = [check_svg_rig(s, errors, warnings) for s in svgs]
        if psds:
            details["psds"] = [check_psd_file(p, errors, warnings, degraded) for p in psds]
        if not (model3s or svgs or psds):
            # Fallback: inspect loose JSON / PNG files in folder.
            phys = sorted(target.glob("*.physics3.json"))
            exps = sorted(target.glob("*.exp3.json"))
            cdis = sorted(target.glob("*.cdi3.json"))
            pngs = sorted(target.glob("*.png"))
            known: set[str] = set()
            if cdis:
                details["cdi3"] = []
                for c in cdis:
                    info, kp = check_cdi3(c, c.name, errors, warnings)
                    details["cdi3"].append(info)
                    known |= kp
            if phys:
                details["physics3"] = [check_physics3(p, p.name, known, errors, warnings) for p in phys]
            if exps:
                details["expressions"] = [check_exp3(e, e.name, known, errors, warnings) for e in exps]
            if pngs:
                details["textures"] = [
                    check_texture_file(p, p.name, errors, warnings, degraded, check_pixels) for p in pngs
                ]
            if not (phys or exps or cdis or pngs):
                errors.append(f"No Live2D runtime, SVG, PSD, or texture assets found in {target}")

    if errors:
        status = "fail"
    elif degraded or warnings:
        status = "degraded"
    else:
        status = "pass"

    return {
        "status": status,
        "target": str(target.resolve()),
        "mode": mode,
        "counts": {"errors": len(errors), "warnings": len(warnings), "degraded_reasons": len(degraded)},
        "errors": errors,
        "warnings": warnings,
        "degraded_reasons": degraded,
        "details": details,
        "scope": "Static structure, reference, physics graph, and optional pixel sanity; never a substitute for live motion/turn review.",
    }


def print_compact_summary(report: dict, out_path: Path | None) -> None:
    lines = [
        f"Live2D Audit [{report['mode']}]: status={report['status']} "
        f"(errors={report['counts']['errors']}, warnings={report['counts']['warnings']}, "
        f"degraded={report['counts']['degraded_reasons']})"
    ]
    for err in report["errors"][:3]:
        lines.append(f"  FAIL: {err}")
    for warn in report["warnings"][:2]:
        lines.append(f"  WARN: {warn}")
    for deg in report["degraded_reasons"][:2]:
        lines.append(f"  DEGRADED: {deg}")
    if out_path is not None:
        lines.append(f"  Report: {out_path}")
    print("\n".join(lines[:10]))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate Live2D runtime packs, layered SVGs, and PSD headers.")
    parser.add_argument("target", type=Path, help="Runtime folder, .model3.json, .svg, .psd, or Live2D JSON file")
    parser.add_argument("--out", type=Path, default=None, help="Write full JSON audit report to this path")
    parser.add_argument("--no-pixel-checks", action="store_true", help="Skip optional Pillow pixel debris/halo checks")
    args = parser.parse_args(argv)

    report = audit_target(args.target, check_pixels=not args.no_pixel_checks)
    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print_compact_summary(report, args.out)
    return 0 if report["status"] == "pass" else (1 if report["status"] == "fail" else 2)


if __name__ == "__main__":
    raise SystemExit(main())
