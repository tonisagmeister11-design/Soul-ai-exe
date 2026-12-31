"""Read-only Blockbench (.bbmodel), Bedrock (.geo.json / .animation.json), and YSM spec=2 validator.

Pure Python 3.9+ standard library (zero external dependencies; reads PNG IHDR
directly for texture dimension checks and performs pure-Python 3D coplanar
Z-fighting sweep and Molang static syntax/arity validation).

Exit codes: 0 = pass, 1 = fail (hard errors), 2 = degraded (warnings or unverified Molang).
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import json
import math
from pathlib import Path, PurePosixPath
import re
import struct
from zipfile import BadZipFile, ZipFile

PNG_SIG = b"\x89PNG\r\n\x1a\n"

REQUIRED_YSM_BONES = [
    "All", "Waist", "Body", "AllHead", "Head", "ViewLocator",
    "RightArm", "RightHand", "RightHandLocator",
    "LeftArm", "LeftHand", "LeftHandLocator",
    "RightLeg", "LeftLeg",
    "ElytraLocator", "BackpackLocator", "LeftShoulderLocator", "RightShoulderLocator",
]

REQUIRED_YSM_ANCESTORS = [
    ("RightHandLocator", "RightHand"),
    ("RightHand", "RightArm"),
    ("LeftHandLocator", "LeftHand"),
    ("LeftHand", "LeftArm"),
    ("Head", "AllHead"),
    ("ViewLocator", "Head"),
    ("AllHead", "Body"),
]

REQUIRED_YSM_MAIN_ANIMS = [
    "empty", "gui", "idle", "walk", "run", "sneaking", "sneak", "jump",
    "swim", "swim_stand", "fly", "elytra_fly", "sit", "boat", "ride",
    "ride_pig", "sleep", "climb", "climbing", "ladder_up", "ladder_stillness",
    "ladder_down", "swing_hand", "swing_offhand", "use_mainhand", "use_offhand",
    "attacked", "death", "parallel0",
]

YSM_FUNC_ARITY = {
    "ysm.second_order": 5,
    "ysm.first_order": 3,
    "ysm.perlin_noise": 4,
    "ysm.bone_rot": 1,
    "ysm.bone_pos": 1,
    "ysm.bone_scale": 1,
    "ysm.bone_pivot_abs": 1,
}

MOLANG_TYPOS = {
    "ysm.second_order_dynamics": "ysm.second_order",
    "ysm.first_order_dynamics": "ysm.first_order",
    "ysm.groundspeed": "ysm.ground_speed or ysm.ground_speed2",
    "querry.": "query. or q.",
    "math.sin_deg": "math.sin (Molang math.sin already takes degrees)",
}

FACE_CORNERS = {
    "north": ((0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0)),
    "south": ((0, 0, 1), (0, 1, 1), (1, 1, 1), (1, 0, 1)),
    "west": ((0, 0, 0), (0, 1, 0), (0, 1, 1), (0, 0, 1)),
    "east": ((1, 0, 0), (1, 0, 1), (1, 1, 1), (1, 1, 0)),
    "down": ((0, 0, 0), (0, 0, 1), (1, 0, 1), (1, 0, 0)),
    "up": ((0, 1, 0), (1, 1, 0), (1, 1, 1), (0, 1, 1)),
}

NUM_RE = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$")


# --- Pure-Python 3D math for Rz * Ry * Rx pivot chains & coplanar overlap ---

def rot_matrix_zyx(rot: list[float] | None) -> tuple[tuple[float, float, float], ...]:
    rx, ry, rz = (math.radians(float(v)) for v in (rot or (0.0, 0.0, 0.0)))
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    return (
        (cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx),
        (sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx),
        (-sy, cy * sx, cy * cx),
    )


def mat_mul(a, b):
    return tuple(
        tuple(a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j] for j in range(3))
        for i in range(3)
    )


def mat_vec(m, v):
    return (
        m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
        m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
        m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
    )


def v_add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def v_sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def v_dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def v_cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def v_norm(a):
    ln = math.sqrt(v_dot(a, a))
    return (a[0] / ln, a[1] / ln, a[2] / ln) if ln > 1e-12 else None


def compose_xform(parent_r, parent_t, rot, pivot):
    r = rot_matrix_zyx(rot)
    p = (float(pivot[0]), float(pivot[1]), float(pivot[2]))
    # x' = R*(x - p) + p = R*x + (p - R*p)
    t_local = v_sub(p, mat_vec(r, p))
    r_world = mat_mul(parent_r, r)
    t_world = v_add(mat_vec(parent_r, t_local), parent_t)
    return r_world, t_world


def apply_xform(r, t, pt):
    return v_add(mat_vec(r, pt), t)


def poly_area_2d(poly: list[tuple[float, float]]) -> float:
    n = len(poly)
    if n < 3:
        return 0.0
    s = 0.0
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        s += x1 * y2 - x2 * y1
    return abs(s) * 0.5


def ensure_ccw(poly: list[tuple[float, float]]) -> list[tuple[float, float]]:
    s = sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1] for i in range(len(poly)))
    return list(reversed(poly)) if s < 0 else poly


def clip_polygon_2d(subject: list[tuple[float, float]], clipper: list[tuple[float, float]]) -> list[tuple[float, float]]:
    out = ensure_ccw(subject)
    clip = ensure_ccw(clipper)
    for i in range(len(clip)):
        if not out:
            return []
        cp1, cp2 = clip[i], clip[(i + 1) % len(clip)]
        edge = (cp2[0] - cp1[0], cp2[1] - cp1[1])

        def inside(p):
            return edge[0] * (p[1] - cp1[1]) - edge[1] * (p[0] - cp1[0]) >= -1e-9

        def intersect(s, e):
            d = (e[0] - s[0], e[1] - s[1])
            denom = edge[0] * d[1] - edge[1] * d[0]
            if abs(denom) < 1e-12:
                return e
            t = ((cp1[0] - s[0]) * edge[1] - (cp1[1] - s[1]) * edge[0]) / (-denom)
            return (s[0] + t * d[0], s[1] + t * d[1])

        inp = out
        out = []
        s = inp[-1]
        for e in inp:
            if inside(e):
                if not inside(s):
                    out.append(intersect(s, e))
                out.append(e)
            elif inside(s):
                out.append(intersect(s, e))
            s = e
    return out


def detect_zfight_candidates(faces: list[dict], plane_tol: float = 0.012, min_area: float = 0.03) -> list[dict]:
    buckets: dict[tuple[float, float, float], list[dict]] = defaultdict(list)
    for f in faces:
        n = f["n"]
        buckets[(round(n[0], 2), round(n[1], 2), round(n[2], 2))].append(f)

    hits: list[dict] = []
    for grp in buckets.values():
        grp.sort(key=lambda item: item["d"])
        for i, fa in enumerate(grp):
            for fb in grp[i + 1 :]:
                if fb["d"] - fa["d"] > plane_tol:
                    break
                if fa["cube_id"] == fb["cube_id"]:
                    continue
                if v_dot(fa["n"], fb["n"]) < 0.99995:
                    continue
                ax = v_norm(v_sub(fa["quad"][1], fa["quad"][0]))
                if ax is None:
                    continue
                ay = v_cross(fa["n"], ax)
                qa = [(v_dot(p, ax), v_dot(p, ay)) for p in fa["quad"]]
                qb = [(v_dot(p, ax), v_dot(p, ay)) for p in fb["quad"]]
                # Fast 2D AABB reject
                if (
                    max(p[0] for p in qa) <= min(p[0] for p in qb)
                    or max(p[0] for p in qb) <= min(p[0] for p in qa)
                    or max(p[1] for p in qa) <= min(p[1] for p in qb)
                    or max(p[1] for p in qb) <= min(p[1] for p in qa)
                ):
                    continue
                inter = clip_polygon_2d(qa, qb)
                area = poly_area_2d(inter)
                if area > min_area:
                    hits.append({
                        "a": fa["label"],
                        "b": fb["label"],
                        "face": fa["face"],
                        "overlap_area": round(area, 4),
                        "plane_gap": round(abs(fb["d"] - fa["d"]), 5),
                    })
                    if len(hits) >= 25:
                        return hits
    return hits


# --- JSON / PNG / Path helpers ---

def read_json_no_bom(raw: bytes, label: str, errors: list[str], allow_bom: bool = False):
    if raw.startswith(b"\xef\xbb\xbf"):
        if allow_bom:
            raw = raw[3:]
        else:
            errors.append(f"{label}: UTF-8 BOM detected (disallowed by YSM/Bedrock)")
            raw = raw[3:]
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError) as exc:
        errors.append(f"{label}: invalid JSON ({exc})")
        return None


def inspect_png_bytes(data: bytes) -> tuple[dict | None, str | None]:
    if len(data) < 26 or data[:8] != PNG_SIG or data[12:16] != b"IHDR":
        return None, "invalid PNG signature or IHDR header"
    w, h = struct.unpack(">II", data[16:24])
    return {"width": w, "height": h, "bit_depth": data[24], "color_type": data[25]}, None


def is_safe_rel_path(rel: object) -> bool:
    if not isinstance(rel, str) or not rel or "\\" in rel or ":" in rel:
        return False
    p = PurePosixPath(rel)
    return not p.is_absolute() and not any(part in ("", ".", "..") for part in rel.split("/"))


def check_exact_case_file(root: Path, rel: str) -> bool:
    if not is_safe_rel_path(rel):
        return False
    cur = root
    root_res = root.resolve()
    for part in PurePosixPath(rel).parts:
        if not cur.is_dir():
            return False
        if part not in {entry.name for entry in cur.iterdir()}:
            return False
        cur = cur / part
        try:
            if not cur.resolve().is_relative_to(root_res):
                return False
        except OSError:
            return False
    return cur.is_file()


def duplicates(values) -> list[str]:
    return sorted(k for k, v in Counter(values).items() if v > 1)


def check_parent_graph(parents: dict[str, str | None], label: str, errors: list[str]) -> None:
    completed: set[str] = set()
    for name in parents:
        cur: str | None = name
        visiting: set[str] = set()
        while cur is not None and cur not in completed:
            if cur in visiting:
                errors.append(f"{label}: bone/group parent cycle involving '{cur}'")
                break
            visiting.add(cur)
            if cur not in parents:
                errors.append(f"{label}: orphan reference to missing parent '{cur}'")
                break
            cur = parents[cur]
        completed.update(visiting)


# --- Molang static syntax, arity, and spring state-key collision checker ---

def split_top_level(text: str, sep: str) -> list[str]:
    parts: list[str] = []
    buf: list[str] = []
    depth = 0
    quote: str | None = None
    i = 0
    while i < len(text):
        ch = text[i]
        if quote:
            buf.append(ch)
            if ch == "\\" and i + 1 < len(text):
                i += 1
                buf.append(text[i])
            elif ch == quote:
                quote = None
        else:
            if ch in ("'", '"'):
                quote = ch
                buf.append(ch)
            elif ch in "([{":
                depth += 1
                buf.append(ch)
            elif ch in ")]}":
                depth -= 1
                buf.append(ch)
            elif ch == sep and depth == 0:
                parts.append("".join(buf))
                buf = []
            else:
                buf.append(ch)
        i += 1
    parts.append("".join(buf))
    return parts


def extract_func_calls(expr: str) -> list[tuple[str, list[str]]]:
    calls: list[tuple[str, list[str]]] = []
    for m in re.finditer(r"\b([a-zA-Z_][\w.]*)\s*\(", expr):
        fname = m.group(1)
        start = m.end()
        depth = 1
        quote: str | None = None
        i = start
        while i < len(expr) and depth > 0:
            ch = expr[i]
            if quote:
                if ch == "\\" and i + 1 < len(expr):
                    i += 1
                elif ch == quote:
                    quote = None
            else:
                if ch in ("'", '"'):
                    quote = ch
                elif ch == "(":
                    depth += 1
                elif ch == ")":
                    depth -= 1
            i += 1
        if depth == 0:
            arg_str = expr[start : i - 1].strip()
            args = [a.strip() for a in split_top_level(arg_str, ",")] if arg_str else []
            calls.append((fname, args))
    return calls


def validate_molang_expr(
    expr: str,
    location: str,
    scope_key: str,
    spring_keys: dict[tuple[str, str], set[str]],
    errors: list[str],
    warnings: list[str],
    expect_value: bool = True,
) -> None:
    s = expr.strip()
    if not s:
        return
    # 1. Balanced delimiters and quotes
    stack: list[str] = []
    pairs = {")": "(", "]": "[", "}": "{"}
    quote: str | None = None
    i = 0
    while i < len(s):
        ch = s[i]
        if quote:
            if ch == "\\" and i + 1 < len(s):
                i += 1
            elif ch == quote:
                quote = None
        else:
            if ch in ("'", '"'):
                quote = ch
            elif ch in "([{":
                stack.append(ch)
            elif ch in ")]}":
                if not stack or stack[-1] != pairs[ch]:
                    errors.append(f"Molang unbalanced '{ch}' in {location}: {s[:80]}")
                    return
                stack.pop()
        i += 1
    if quote:
        errors.append(f"Molang unclosed string quote in {location}: {s[:80]}")
        return
    if stack:
        errors.append(f"Molang unclosed '{stack[-1]}' in {location}: {s[:80]}")
        return

    # 2. Multi-statement semicolon & return check
    stmts = [st.strip() for st in split_top_level(s, ";")]
    non_empty = [st for st in stmts if st]
    has_assign = any(re.search(r"(?<![=!<>])=(?!=)", st) for st in non_empty)
    if (len(non_empty) > 1 or ";" in s or has_assign) and expect_value:
        if not any(re.match(r"^return\b", st) for st in non_empty):
            errors.append(f"Molang multi-statement expression missing 'return' in {location}: {s[:80]}")
        if not s.endswith(";"):
            warnings.append(f"Molang multi-statement expression should end with ';' in {location}")
        for st in non_empty:
            if re.search(r"\breturn\b", st) and not re.match(r"^return\b", st):
                errors.append(f"Molang missing ';' before 'return' in {location}: {st[:80]}")

    # 3. Typos
    low = s.lower()
    for bad, hint in MOLANG_TYPOS.items():
        if bad in low:
            warnings.append(f"Molang suspicious token '{bad}' in {location} (did you mean {hint}?)")

    # 4. Known YSM function arity & duplicate spring state-key collision check
    for fname, args in extract_func_calls(s):
        fn_low = fname.lower()
        if fn_low in YSM_FUNC_ARITY:
            expected = YSM_FUNC_ARITY[fn_low]
            if len(args) != expected:
                errors.append(
                    f"Molang {fname}() expects {expected} arg(s), got {len(args)} in {location}: {s[:80]}"
                )
            elif fn_low in ("ysm.second_order", "ysm.first_order"):
                raw_key = args[0]
                if (raw_key.startswith("'") and raw_key.endswith("'")) or (
                    raw_key.startswith('"') and raw_key.endswith('"')
                ):
                    state_name = raw_key[1:-1]
                    spring_keys[(scope_key, state_name)].add(location)


def is_molang_string(val: object) -> bool:
    if not isinstance(val, str):
        return False
    s = val.strip()
    return bool(s) and not NUM_RE.match(s)


def scan_bedrock_animations(
    doc: dict,
    label: str,
    known_bones: set[str],
    errors: list[str],
    warnings: list[str],
    unverified_molang: list[str],
) -> dict:
    if doc.get("format_version") != "1.8.0":
        warnings.append(f"{label}: format_version is {doc.get('format_version')!r} ('1.8.0' recommended for Bedrock/YSM)")
    anims = doc.get("animations")
    if not isinstance(anims, dict):
        errors.append(f"{label}: missing or invalid 'animations' object")
        return {"file": label, "clips": []}

    spring_keys: dict[tuple[str, str], set[str]] = defaultdict(set)

    def inspect_vec(vec, loc, clip_name):
        if isinstance(vec, list):
            for axis_i, item in enumerate(vec):
                if is_molang_string(item):
                    unverified_molang.append(f"{loc}[{axis_i}]")
                    validate_molang_expr(item, f"{loc}[{axis_i}]", clip_name, spring_keys, errors, warnings)
        elif is_molang_string(vec):
            unverified_molang.append(loc)
            validate_molang_expr(vec, loc, clip_name, spring_keys, errors, warnings)

    for clip_name, clip in anims.items():
        if not isinstance(clip, dict):
            continue
        for ctrl_k in ("anim_time_update", "blend_weight", "start_delay", "loop_delay"):
            if is_molang_string(clip.get(ctrl_k)):
                loc = f"{label}:{clip_name}.{ctrl_k}"
                unverified_molang.append(loc)
                validate_molang_expr(clip[ctrl_k], loc, clip_name, spring_keys, errors, warnings)
        bones = clip.get("bones", {})
        if not isinstance(bones, dict):
            continue
        for bname, bcfg in bones.items():
            if known_bones and bname not in known_bones:
                errors.append(f"{label}: animation '{clip_name}' references unknown bone '{bname}'")
            if not isinstance(bcfg, dict):
                continue
            for ch in ("rotation", "position", "scale"):
                if ch not in bcfg:
                    continue
                val = bcfg[ch]
                base_loc = f"{label}:{clip_name}.{bname}.{ch}"
                if isinstance(val, dict):
                    for ts, kf in val.items():
                        if isinstance(kf, dict):
                            for sub in ("vector", "pre", "post"):
                                if sub in kf:
                                    inspect_vec(kf[sub], f"{base_loc}@{ts}.{sub}", clip_name)
                        else:
                            inspect_vec(kf, f"{base_loc}@{ts}", clip_name)
                else:
                    inspect_vec(val, base_loc, clip_name)

    for (clip_name, state_name), locs in sorted(spring_keys.items()):
        # Distinct bone+channel+axis bases sharing the same spring state key in one clip
        bases = {loc.split("@", 1)[0] for loc in locs}
        if len(bases) > 1:
            warnings.append(
                f"{label}: Molang spring key '{state_name}' reused across multiple channels in '{clip_name}': {sorted(bases)[:4]}"
            )
    return {"file": label, "clips": sorted(anims.keys())}


# --- Bedrock .geo.json inspection ---

def check_bedrock_geo(
    geo: dict,
    label: str,
    expected_tex_size: tuple[int, int] | None,
    strict_ysm_uv: bool,
    errors: list[str],
    warnings: list[str],
) -> tuple[dict, dict[str, dict]]:
    fv = geo.get("format_version")
    if not isinstance(fv, str) or not fv.startswith(("1.12.", "1.14.", "1.16.", "1.19.", "1.20.", "1.21.")):
        warnings.append(f"{label}: format_version is {fv!r} ('1.12.0'+ expected for Bedrock/YSM)")
    geos = geo.get("minecraft:geometry")
    if not isinstance(geos, list) or not geos:
        errors.append(f"{label}: missing or empty 'minecraft:geometry' array")
        return {"file": label}, {}

    g0 = geos[0]
    desc = g0.get("description", {}) if isinstance(g0, dict) else {}
    tw, th = desc.get("texture_width"), desc.get("texture_height")
    if expected_tex_size is not None:
        if tw != expected_tex_size[0] or th != expected_tex_size[1]:
            errors.append(
                f"{label}: texture_width/height ({tw}x{th}) mismatches PNG ({expected_tex_size[0]}x{expected_tex_size[1]})"
            )

    bones = g0.get("bones", []) if isinstance(g0, dict) else []
    dupes = duplicates(b.get("name", "") for b in bones if isinstance(b, dict))
    if dupes:
        errors.append(f"{label}: duplicate bone names: {dupes[:6]}")
    bone_map = {b["name"]: b for b in bones if isinstance(b, dict) and isinstance(b.get("name"), str)}
    check_parent_graph({k: b.get("parent") for k, b in bone_map.items()}, label, errors)

    # Precompute world bone transforms (cycle-safe) for Z-fight scan
    ident_r = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))
    ident_t = (0.0, 0.0, 0.0)
    bone_xforms: dict[str, tuple] = {}

    def get_bone_xform(bname: str, seen: set[str]):
        if bname in bone_xforms:
            return bone_xforms[bname]
        if bname in seen or bname not in bone_map:
            return ident_r, ident_t
        seen.add(bname)
        b = bone_map[bname]
        pr, pt = get_bone_xform(b["parent"], seen) if b.get("parent") in bone_map else (ident_r, ident_t)
        xf = compose_xform(pr, pt, b.get("rotation"), b.get("pivot", [0, 0, 0]))
        bone_xforms[bname] = xf
        return xf

    faces: list[dict] = []
    zero_inflate_hits: list[str] = []
    cube_count = 0

    for bname, b in bone_map.items():
        br, bt = get_bone_xform(bname, set())
        for ci, c in enumerate(b.get("cubes", [])):
            if not isinstance(c, dict):
                continue
            cube_count += 1
            origin = c.get("origin", [0, 0, 0])
            size = c.get("size", [0, 0, 0])
            inf = float(c.get("inflate", 0.0) or 0.0)
            if isinstance(size, list) and len(size) == 3:
                if any(abs(float(s)) < 1e-9 for s in size) and abs(inf) > 1e-9:
                    zero_inflate_hits.append(f"{bname}[{ci}]")
                fr = (float(origin[0]) - inf, float(origin[1]) - inf, float(origin[2]) - inf)
                to = (float(origin[0]) + float(size[0]) + inf, float(origin[1]) + float(size[1]) + inf, float(origin[2]) + float(size[2]) + inf)
                cr, ct = compose_xform(br, bt, c.get("rotation"), c.get("pivot", b.get("pivot", [0, 0, 0])))
                center = apply_xform(cr, ct, ((fr[0] + to[0]) * 0.5, (fr[1] + to[1]) * 0.5, (fr[2] + to[2]) * 0.5))
                uv_obj = c.get("uv")
                for fname, corners in FACE_CORNERS.items():
                    if isinstance(uv_obj, dict) and fname not in uv_obj:
                        continue
                    quad = [
                        apply_xform(cr, ct, (fr[0] + (to[0] - fr[0]) * cx, fr[1] + (to[1] - fr[1]) * cy, fr[2] + (to[2] - fr[2]) * cz))
                        for cx, cy, cz in corners
                    ]
                    n = v_norm(v_cross(v_sub(quad[1], quad[0]), v_sub(quad[3], quad[0])))
                    if n is None:
                        continue
                    mid = tuple(sum(q[k] for q in quad) * 0.25 for k in range(3))
                    if v_dot(n, v_sub(mid, center)) < 0:
                        n = (-n[0], -n[1], -n[2])
                    faces.append({"cube_id": f"{bname}:{ci}", "label": f"{bname}[{ci}]", "face": fname, "quad": quad, "n": n, "d": v_dot(n, mid)})

            # Strict YSM 2.6 per-face integer UV check
            if strict_ysm_uv and isinstance(tw, int) and isinstance(th, int):
                uv = c.get("uv")
                if not isinstance(uv, dict):
                    errors.append(f"{label}: {bname}[{ci}] uses box-UV instead of per-face UV dict (required by YSM 2.6)")
                else:
                    for fname, fuv in uv.items():
                        if not isinstance(fuv, dict):
                            continue
                        u, v = fuv.get("uv", [None, None])
                        uw, vh = fuv.get("uv_size", [None, None])
                        if any(not isinstance(x, int) or isinstance(x, bool) for x in (u, v, uw, vh)):
                            errors.append(f"{label}: {bname}[{ci}].{fname} UV/uv_size must be exact integers")
                        elif uw == 0 or vh == 0:
                            errors.append(f"{label}: {bname}[{ci}].{fname} has zero uv_size ({uw}, {vh})")
                        else:
                            x0, x1 = min(u, u + uw), max(u, u + uw)
                            y0, y1 = min(v, v + vh), max(v, v + vh)
                            if x0 < 0 or y0 < 0 or x1 > tw or y1 > th:
                                errors.append(f"{label}: {bname}[{ci}].{fname} UV [{x0},{y0}]->[{x1},{y1}] exceeds {tw}x{th}")

    if zero_inflate_hits:
        errors.append(f"{label}: zero-thickness cube(s) with non-zero inflate (creates 4 stray side faces): {zero_inflate_hits[:6]}")
    zfight = detect_zfight_candidates(faces)
    if zfight:
        warnings.append(f"{label}: {len(zfight)} coplanar overlapping face candidate(s) (possible Z-fighting, verify color/order)")

    return {
        "file": label,
        "bones": len(bone_map),
        "cubes": cube_count,
        "zfight_candidates": zfight[:10],
    }, bone_map


# --- Blockbench .bbmodel inspection ---

def check_bbmodel(path: Path, errors: list[str], warnings: list[str], unverified_molang: list[str]) -> dict:
    label = path.name
    doc = read_json_no_bom(path.read_bytes(), label, errors, allow_bom=False)
    if not isinstance(doc, dict):
        return {"file": label}

    elements = doc.get("elements", [])
    raw_groups = doc.get("groups", [])
    groups: dict[str, dict] = {}
    group_uuids: list[str] = []
    for g in raw_groups:
        if isinstance(g, dict) and "uuid" in g:
            groups[g["uuid"]] = g
            group_uuids.append(g["uuid"])
    if duplicates(group_uuids):
        errors.append(f"{label}: duplicate group UUIDs in groups[]: {duplicates(group_uuids)[:5]}")

    elem_ids = [e["uuid"] for e in elements if isinstance(e, dict) and "uuid" in e]
    if duplicates(elem_ids):
        errors.append(f"{label}: duplicate element UUIDs: {duplicates(elem_ids)[:5]}")
    elem_map = {e["uuid"]: e for e in elements if isinstance(e, dict) and "uuid" in e}

    seen: Counter[str] = Counter()
    parents: dict[str, str | None] = {}
    nested_legacy_groups = 0

    def walk(nodes, parent=None):
        nonlocal nested_legacy_groups
        for node in nodes:
            if isinstance(node, str):
                seen[node] += 1
                parents[node] = parent
                if node not in elem_map:
                    errors.append(f"{label}: outliner references unknown element UUID '{node}'")
            elif isinstance(node, dict) and "uuid" in node:
                uid = node["uuid"]
                seen[uid] += 1
                parents[uid] = parent
                if uid not in groups:
                    if "name" in node:
                        groups[uid] = node
                        nested_legacy_groups += 1
                    else:
                        errors.append(f"{label}: outliner references missing group definition '{uid}'")
                walk(node.get("children", []), uid)

    walk(doc.get("outliner", []))
    check_parent_graph({uid: parents.get(uid) for uid in groups}, label, errors)

    for uid in set(elem_ids) | set(groups):
        if seen[uid] != 1:
            errors.append(f"{label}: UUID '{uid}' referenced {seen[uid]} times in outliner (expected 1)")
    if set(elem_ids) & set(groups):
        errors.append(f"{label}: element and group share UUID(s): {sorted(set(elem_ids) & set(groups))[:4]}")

    hidden_export = [
        node.get("name") or node.get("uuid")
        for node in [*elements, *groups.values()]
        if isinstance(node, dict) and not node.get("visibility", True) and node.get("export", True)
    ]
    if hidden_export:
        warnings.append(
            f"{label}: {len(hidden_export)} hidden node(s) still have export=true (visibility:false != export:false): {hidden_export[:6]}"
        )

    # Zero-thickness inflate + pure-Python Z-fighting sweep across exported visible cubes
    ident_r = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))
    ident_t = (0.0, 0.0, 0.0)
    group_xf: dict[str, tuple] = {}

    def get_gxf(uid: str | None, vis: set[str]):
        if uid is None or uid not in groups or uid in vis:
            return ident_r, ident_t
        if uid in group_xf:
            return group_xf[uid]
        vis.add(uid)
        g = groups[uid]
        pr, pt = get_gxf(parents.get(uid), vis)
        xf = compose_xform(pr, pt, g.get("rotation"), g.get("origin", [0, 0, 0]))
        group_xf[uid] = xf
        return xf

    faces: list[dict] = []
    zero_inflate: list[str] = []
    for e in elements:
        if not isinstance(e, dict) or e.get("type", "cube") != "cube":
            continue
        fr_raw, to_raw = e.get("from"), e.get("to")
        if not (isinstance(fr_raw, list) and isinstance(to_raw, list) and len(fr_raw) == 3 and len(to_raw) == 3):
            continue
        inf = float(e.get("inflate", 0.0) or 0.0)
        dims = [abs(float(to_raw[k]) - float(fr_raw[k])) for k in range(3)]
        if any(d < 1e-9 for d in dims) and abs(inf) > 1e-9:
            zero_inflate.append(e.get("name") or e.get("uuid", "?"))
        if not e.get("visibility", True) or not e.get("export", True):
            continue
        gr, gt = get_gxf(parents.get(e["uuid"]), set())
        cr, ct = compose_xform(gr, gt, e.get("rotation"), e.get("origin", [0, 0, 0]))
        fr = (min(float(fr_raw[k]), float(to_raw[k])) - inf for k in range(3))
        fr_t = tuple(fr)
        to_t = tuple(max(float(fr_raw[k]), float(to_raw[k])) + inf for k in range(3))
        center = apply_xform(cr, ct, tuple((fr_t[k] + to_t[k]) * 0.5 for k in range(3)))
        efaces = e.get("faces", {})
        if isinstance(efaces, dict):
            for fname, corners in FACE_CORNERS.items():
                fobj = efaces.get(fname)
                if not isinstance(fobj, dict) or fobj.get("texture") is None:
                    continue
                quad = [
                    apply_xform(cr, ct, (fr_t[0] + (to_t[0] - fr_t[0]) * cx, fr_t[1] + (to_t[1] - fr_t[1]) * cy, fr_t[2] + (to_t[2] - fr_t[2]) * cz))
                    for cx, cy, cz in corners
                ]
                n = v_norm(v_cross(v_sub(quad[1], quad[0]), v_sub(quad[3], quad[0])))
                if n is None:
                    continue
                mid = tuple(sum(q[k] for q in quad) * 0.25 for k in range(3))
                if v_dot(n, v_sub(mid, center)) < 0:
                    n = (-n[0], -n[1], -n[2])
                faces.append({"cube_id": e["uuid"], "label": e.get("name") or e["uuid"], "face": fname, "quad": quad, "n": n, "d": v_dot(n, mid)})

    if zero_inflate:
        errors.append(f"{label}: zero-thickness cube(s) with non-zero inflate (creates 4 stray side faces): {zero_inflate[:6]}")
    zfight = detect_zfight_candidates(faces)
    if zfight:
        warnings.append(f"{label}: {len(zfight)} coplanar overlapping textured face candidate(s) (verify Z-fighting visually)")

    # Animation references & Molang inside .bbmodel
    spring_keys: dict[tuple[str, str], set[str]] = defaultdict(set)
    animations = doc.get("animations", [])
    missing_anim_groups: set[str] = set()
    for clip in animations:
        if not isinstance(clip, dict):
            continue
        cname = clip.get("name") or "unnamed_clip"
        for uid, anim in clip.get("animators", {}).items():
            if not isinstance(anim, dict):
                continue
            if anim.get("type", "bone") == "bone" and uid not in groups:
                missing_anim_groups.add(uid)
            for kf in anim.get("keyframes", []):
                if not isinstance(kf, dict):
                    continue
                ch = kf.get("channel", "?")
                ts = kf.get("time", 0)
                for dp in kf.get("data_points", []):
                    if not isinstance(dp, dict):
                        continue
                    for axis in ("x", "y", "z", "script"):
                        val = dp.get(axis)
                        if is_molang_string(val):
                            loc = f"{label}:{cname}.{anim.get('name', uid)}.{ch}@{ts}.{axis}"
                            unverified_molang.append(loc)
                            validate_molang_expr(val, loc, cname, spring_keys, errors, warnings, expect_value=(axis != "script"))
    if missing_anim_groups:
        errors.append(f"{label}: animation references missing group UUID(s): {sorted(missing_anim_groups)[:6]}")
    for (cname, state_name), locs in sorted(spring_keys.items()):
        bases = {loc.split("@", 1)[0] for loc in locs}
        if len(bases) > 1:
            warnings.append(f"{label}: Molang spring key '{state_name}' reused across multiple channels in '{cname}': {sorted(bases)[:4]}")

    return {
        "file": label,
        "format_version": doc.get("meta", {}).get("format_version") if isinstance(doc.get("meta"), dict) else None,
        "model_format": doc.get("meta", {}).get("model_format") if isinstance(doc.get("meta"), dict) else None,
        "bb5_split_groups": bool(raw_groups),
        "legacy_nested_groups": nested_legacy_groups,
        "elements": len(elements),
        "groups": len(groups),
        "animations": len(animations),
        "hidden_export_enabled": hidden_export[:10],
        "zfight_candidates": zfight[:10],
    }


# --- YSM spec=2 pack inspection (directory or .zip) ---

def load_ysm_pack_bytes(target: Path, errors: list[str]) -> tuple[dict[str, bytes] | None, Path | None]:
    if target.is_dir():
        root = target.resolve()
        if not (root / "ysm.json").is_file():
            errors.append(f"Missing ysm.json in pack directory {target}")
            return None, None
        files: dict[str, bytes] = {}
        for f in sorted(root.rglob("*")):
            if f.is_file():
                if not f.resolve().is_relative_to(root):
                    errors.append(f"Symlink escapes pack root: {f}")
                    continue
                rel = f.relative_to(root).as_posix()
                files[rel] = f.read_bytes()
        return files, root
    try:
        with ZipFile(target) as zf:
            names = [info.filename for info in zf.infolist() if not info.is_dir()]
            bad_names = [n for n in names if not is_safe_rel_path(n)]
            if bad_names:
                errors.append(f"ZIP contains unsafe relative path(s): {bad_names[:4]}")
                return None, None
            if len(set(names)) != len(names):
                errors.append("ZIP contains duplicate entry names")
            roots = [n for n in names if PurePosixPath(n).name == "ysm.json"]
            if len(roots) != 1:
                errors.append(f"Expected exactly 1 ysm.json in ZIP, found {len(roots)}")
                return None, None
            prefix = roots[0][: -len("ysm.json")]
            outside = [n for n in names if not n.startswith(prefix)]
            if outside:
                errors.append(f"ZIP has file(s) outside pack root: {outside[:4]}")
            return {n[len(prefix) :]: zf.read(n) for n in names if n.startswith(prefix)}, None
    except (OSError, BadZipFile) as exc:
        errors.append(f"Cannot read ZIP archive {target}: {exc}")
        return None, None


def check_ysm_pack(
    target: Path,
    errors: list[str],
    warnings: list[str],
    unverified_molang: list[str],
) -> dict:
    files, disk_root = load_ysm_pack_bytes(target, errors)
    if files is None:
        return {}

    def has_exact_file(rel: object) -> bool:
        if not is_safe_rel_path(rel):
            return False
        assert isinstance(rel, str)
        if disk_root is not None:
            return check_exact_case_file(disk_root, rel)
        return rel in files

    parsed: dict[str, dict] = {}
    for rel, raw in sorted(files.items()):
        if rel.endswith(".json"):
            obj = read_json_no_bom(raw, rel, errors, allow_bom=False)
            if isinstance(obj, dict):
                parsed[rel] = obj

    ysm = parsed.get("ysm.json")
    if not isinstance(ysm, dict):
        errors.append("ysm.json: missing or invalid JSON object")
        return {}
    if ysm.get("spec") != 2:
        errors.append(f"ysm.json: spec must be 2, got {ysm.get('spec')!r}")
    meta = ysm.get("metadata")
    if not isinstance(meta, dict):
        errors.append("ysm.json: missing metadata object")
    else:
        if not isinstance(meta.get("name"), str) or not meta["name"].strip():
            errors.append("ysm.json: metadata.name is required")
        lic = meta.get("license")
        if not isinstance(lic, dict) or not isinstance(lic.get("type"), str) or not lic["type"].strip():
            errors.append("ysm.json: metadata.license.type is required")

    player = ysm.get("files", {}).get("player") if isinstance(ysm.get("files"), dict) else None
    if not isinstance(player, dict):
        errors.append("ysm.json: missing files.player object")
        return {}

    # Textures via pure-stdlib PNG IHDR
    tex_list = player.get("texture", [])
    base_tex_size: tuple[int, int] | None = None
    if not isinstance(tex_list, list) or not tex_list:
        errors.append("ysm.json: files.player.texture must be a non-empty list")
    else:
        for idx, entry in enumerate(tex_list):
            trel = entry.get("uv") if isinstance(entry, dict) else entry
            if not has_exact_file(trel):
                errors.append(f"ysm.json: missing or wrong-case texture[{idx}]: {trel!r}")
                continue
            hdr, err = inspect_png_bytes(files[trel])
            if err or hdr is None:
                errors.append(f"ysm.json: texture[{idx}] ({trel}) {err}")
                continue
            sz = (hdr["width"], hdr["height"])
            if base_tex_size is None:
                base_tex_size = sz
            elif sz != base_tex_size:
                errors.append(f"ysm.json: texture[{idx}] size {sz} mismatches texture[0] {base_tex_size}")
            if hdr["color_type"] != 6:
                warnings.append(f"ysm.json: texture[{idx}] ({trel}) color_type={hdr['color_type']} (RGBA=6 recommended)")

    # Models: main & arm
    model_cfg = player.get("model", {}) if isinstance(player.get("model"), dict) else {}
    main_rel, arm_rel = model_cfg.get("main"), model_cfg.get("arm")
    main_bones: dict[str, dict] = {}
    details: dict = {"spec": ysm.get("spec"), "texture_size": list(base_tex_size) if base_tex_size else None}

    if not has_exact_file(main_rel):
        errors.append(f"ysm.json: missing or wrong-case model.main: {main_rel!r}")
    elif main_rel in parsed:
        details["main_model"], main_bones = check_bedrock_geo(
            parsed[main_rel], main_rel, base_tex_size, strict_ysm_uv=True, errors=errors, warnings=warnings
        )
        for req in REQUIRED_YSM_BONES:
            if req not in main_bones:
                errors.append(f"{main_rel}: missing required YSM canonical bone/locator '{req}'")

        def has_ancestor(child: str, anc: str) -> bool:
            cur: str | None = child
            seen: set[str] = set()
            while cur and cur not in seen:
                seen.add(cur)
                p = main_bones.get(cur, {}).get("parent")
                if p == anc:
                    return True
                cur = p
            return False

        for child, anc in REQUIRED_YSM_ANCESTORS:
            if child in main_bones and anc in main_bones and not has_ancestor(child, anc):
                errors.append(f"{main_rel}: '{child}' must be nested under ancestor '{anc}'")

    if not has_exact_file(arm_rel):
        errors.append(f"ysm.json: missing or wrong-case model.arm: {arm_rel!r}")
    elif arm_rel in parsed:
        details["arm_model"], arm_bones = check_bedrock_geo(
            parsed[arm_rel], arm_rel, base_tex_size, strict_ysm_uv=True, errors=errors, warnings=warnings
        )
        for side in ("LeftArm", "RightArm"):
            if side not in arm_bones:
                errors.append(f"{arm_rel}: missing promoted root bone '{side}'")
            else:
                if arm_bones[side].get("parent") is not None:
                    errors.append(f"{arm_rel}: '{side}' must be promoted to root (no parent)")
                rot = arm_bones[side].get("rotation", [0, 0, 0])
                if any(abs(float(v)) > 1e-4 for v in rot):
                    errors.append(f"{arm_rel}: '{side}' root rotation must be [0,0,0], got {rot}")

    # Animations & 29 core states + Molang
    anim_cfg = player.get("animation", {}) if isinstance(player.get("animation"), dict) else {}
    all_clips: set[str] = set()
    anim_reports = []
    for akey, arel in anim_cfg.items():
        if not has_exact_file(arel):
            errors.append(f"ysm.json: missing or wrong-case animation.{akey}: {arel!r}")
            continue
        if arel in parsed:
            arep = scan_bedrock_animations(
                parsed[arel], arel, set(main_bones.keys()), errors, warnings, unverified_molang
            )
            anim_reports.append(arep)
            all_clips.update(arep["clips"])
            if akey == "main":
                missing_states = [s for s in REQUIRED_YSM_MAIN_ANIMS if s not in arep["clips"]]
                if missing_states:
                    errors.append(f"{arel}: missing {len(missing_states)} required YSM core animation(s): {missing_states[:8]}")

    props = ysm.get("properties", {}) if isinstance(ysm.get("properties"), dict) else {}
    preview = props.get("preview_animation")
    if isinstance(preview, str) and preview and preview not in all_clips:
        errors.append(f"ysm.json: properties.preview_animation '{preview}' not found in animation files")

    details["animations"] = anim_reports
    return details


def audit_target(target: Path) -> dict:
    errors: list[str] = []
    warnings: list[str] = []
    degraded: list[str] = []
    unverified_molang: list[str] = []
    details: dict = {}
    mode = "unknown"

    if not target.exists():
        errors.append(f"Target does not exist: {target}")
    elif target.is_dir() or target.suffix.lower() == ".zip":
        mode = "ysm-pack"
        details = check_ysm_pack(target, errors, warnings, unverified_molang)
    elif target.suffix.lower() == ".bbmodel":
        mode = "bbmodel"
        details = check_bbmodel(target, errors, warnings, unverified_molang)
    elif target.name.lower().endswith(".animation.json"):
        mode = "bedrock-animation"
        doc = read_json_no_bom(target.read_bytes(), target.name, errors)
        if isinstance(doc, dict):
            details = scan_bedrock_animations(doc, target.name, set(), errors, warnings, unverified_molang)
    elif target.name.lower().endswith(".geo.json") or target.suffix.lower() == ".json":
        doc = read_json_no_bom(target.read_bytes(), target.name, errors)
        if isinstance(doc, dict):
            if "minecraft:geometry" in doc:
                mode = "bedrock-geo"
                details, _ = check_bedrock_geo(doc, target.name, None, strict_ysm_uv=False, errors=errors, warnings=warnings)
            elif "animations" in doc:
                mode = "bedrock-animation"
                details = scan_bedrock_animations(doc, target.name, set(), errors, warnings, unverified_molang)
            else:
                errors.append(f"{target.name}: unrecognized Bedrock/YSM JSON structure")
    else:
        errors.append(f"Unsupported input: {target.name} (expected .bbmodel, .geo.json, .animation.json, YSM dir, or .zip)")

    if unverified_molang:
        degraded.append(
            f"Static Molang checks cannot execute live physics; {len(unverified_molang)} Molang channel(s) require in-game verification"
        )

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
        "counts": {
            "errors": len(errors),
            "warnings": len(warnings),
            "unverified_molang_channels": len(unverified_molang),
        },
        "errors": errors,
        "warnings": warnings,
        "degraded_reasons": degraded,
        "unverified_molang_channels": unverified_molang[:50],
        "details": details,
        "scope": "Static structure, UV/PNG header, coplanar candidate, and Molang syntax/arity checks; does not execute runtime Molang or live poses.",
    }


def print_compact_summary(report: dict, out_path: Path | None) -> None:
    c = report["counts"]
    lines = [
        f"BB/YSM Audit [{report['mode']}]: status={report['status']} "
        f"(errors={c['errors']}, warnings={c['warnings']}, molang_unverified={c['unverified_molang_channels']})"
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
    parser = argparse.ArgumentParser(description="Validate Blockbench .bbmodel, Bedrock .geo/.animation JSON, and YSM spec=2 packs.")
    parser.add_argument("target", type=Path, help=".bbmodel, .geo.json, .animation.json, YSM pack directory, or .zip")
    parser.add_argument("--out", type=Path, default=None, help="Write full JSON audit report to this path")
    args = parser.parse_args(argv)

    report = audit_target(args.target)
    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print_compact_summary(report, args.out)
    return 0 if report["status"] == "pass" else (1 if report["status"] == "fail" else 2)


if __name__ == "__main__":
    raise SystemExit(main())
