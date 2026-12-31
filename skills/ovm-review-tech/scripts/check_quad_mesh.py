"""Read-only Blender organic quad-mesh auditor with 3-state verdicts.

Checks control cage and evaluated mesh topology for deformable/quad organic
assets:
- Manifoldness, winding consistency, Blender 5.2+ bmesh loose/wire edges,
  short edges, tiny faces, duplicate vertex-set faces, nonconvex quads.
- Per-connected-shell normal orientation via signed volume, with 3-axis
  ray-parity nested-cavity exemption (hollow inner shells inside outward shells
  are exempted instead of falsely failing, while external inverted shells are
  caught even when aggregate signed volume is positive).
- BVH self-intersection split into `same_island` (true fold-through defects) vs
  `cross_island` (layered inserts/accessories, filterable via
  `--min-island-verts`).
- Strict 3-state verdict (`pass` / `fail` / `degraded`): skipped evaluations,
  BVH triangle budget overflows, or ambiguous ray checks never report `pass`.
"""

import argparse
from collections import Counter
import json
import math
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# Hard defects that directly trigger verdict == "fail".
HARD_DEFECT_KEYS = (
    "isolated_vertices",
    "wire_edges",
    "nonmanifold_surface_vertices",
    "multi_face_edges",
    "inconsistent_winding_edges",
    "reused_vertex_set_faces",
    "short_edges",
    "tiny_faces",
    "inverted_shells",
    "same_island_self_intersections",
)

# Non-axis-aligned ray directions to avoid hitting axis-aligned edges/vertices.
_PARITY_RAYS = (
    Vector((1.0, 0.13191, 0.07137)).normalized(),
    Vector((0.08373, 1.0, 0.11719)).normalized(),
    Vector((0.10931, 0.06197, 1.0)).normalized(),
)


def extract_face_islands(bm):
    """Group bm.faces into edge-connected islands. Loose verts/edges do not join patches."""
    for item in (bm.faces, bm.edges):
        for element in item:
            element.tag = False

    islands = []
    face_to_island = {}
    island_vert_counts = []

    for seed in bm.faces:
        if seed.tag:
            continue
        isl_idx = len(islands)
        seed.tag = True
        stack = [seed]
        faces = []
        verts = set()
        while stack:
            f = stack.pop()
            faces.append(f)
            face_to_island[f.index] = isl_idx
            for v in f.verts:
                verts.add(v.index)
            for edge in f.edges:
                if edge.tag:
                    continue
                edge.tag = True
                for other in edge.link_faces:
                    if not other.tag:
                        other.tag = True
                        stack.append(other)
        islands.append(faces)
        island_vert_counts.append(len(verts))

    return islands, face_to_island, island_vert_counts


def face_islands(bm):
    """Return count of edge-connected face islands (backward-compatible helper)."""
    return len(extract_face_islands(bm)[0])


def _shell_signed_volume(faces):
    vol = 0.0
    for f in faces:
        verts = f.verts
        if len(verts) < 3:
            continue
        v0 = verts[0].co
        for k in range(1, len(verts) - 1):
            vol += v0.dot(verts[k].co.cross(verts[k + 1].co)) / 6.0
    return vol


def _shell_bounds(faces):
    low = [math.inf, math.inf, math.inf]
    high = [-math.inf, -math.inf, -math.inf]
    for f in faces:
        for v in f.verts:
            co = v.co
            for axis in range(3):
                if co[axis] < low[axis]:
                    low[axis] = co[axis]
                if co[axis] > high[axis]:
                    high[axis] = co[axis]
    return Vector(low), Vector(high)


def _point_in_bounds(pt, low, high, pad):
    return (
        low.x - pad <= pt.x <= high.x + pad
        and low.y - pad <= pt.y <= high.y + pad
        and low.z - pad <= pt.z <= high.z + pad
    )


def _build_shell_bvh(faces):
    vert_map = {}
    verts = []
    polys = []
    for f in faces:
        poly = []
        for v in f.verts:
            idx = vert_map.get(v.index)
            if idx is None:
                idx = len(verts)
                vert_map[v.index] = idx
                verts.append(v.co.copy())
            poly.append(idx)
        polys.append(tuple(poly))
    return BVHTree.FromPolygons(verts, polys)


def _ray_parity_inside(bvh, point, step_eps):
    """Return True (inside), False (outside), or None (ambiguous grazing) by 3-axis vote."""
    inside_votes = 0
    valid_axes = 0
    for direction in _PARITY_RAYS:
        origin = point.copy()
        hits = 0
        ambiguous = False
        for _ in range(128):
            hit_loc, hit_normal, _hit_idx, _dist = bvh.ray_cast(origin, direction)
            if hit_loc is None:
                break
            if hit_normal is None or abs(hit_normal.dot(direction)) < 1e-4:
                ambiguous = True
                break
            hits += 1
            origin = hit_loc + direction * step_eps
        else:
            ambiguous = True
        if not ambiguous:
            valid_axes += 1
            if hits % 2 == 1:
                inside_votes += 1
    if valid_axes < 2:
        return None
    return inside_votes >= 2


def check_shell_normals(islands, epsilon):
    """Classify each face island's normal orientation with nested-cavity exemption."""
    shell_records = []
    outward_shells = []

    for isl_idx, faces in enumerate(islands):
        if not faces:
            continue
        edges = set()
        for f in faces:
            for e in f.edges:
                edges.add(e)
        has_boundary = any(len(e.link_faces) == 1 for e in edges)
        has_multiface = any(len(e.link_faces) > 2 for e in edges)
        has_winding = any(len(e.link_faces) == 2 and not e.is_contiguous for e in edges)

        if has_boundary:
            shell_records.append({"island": isl_idx, "faces": len(faces), "status": "open"})
            continue
        if has_multiface:
            shell_records.append({"island": isl_idx, "faces": len(faces), "status": "non_manifold"})
            continue
        if has_winding:
            shell_records.append({"island": isl_idx, "faces": len(faces), "status": "non_contiguous"})
            continue

        vol = _shell_signed_volume(faces)
        low, high = _shell_bounds(faces)
        diag = (high - low).length
        vol_eps = max(epsilon ** 3, (diag * 1e-5) ** 3)
        rec = {
            "island": isl_idx,
            "faces": len(faces),
            "signed_volume": vol,
            "status": "outward",
            "_low": low,
            "_high": high,
            "_diag": diag,
        }
        if abs(vol) <= vol_eps:
            rec["status"] = "degenerate_volume"
        elif vol > 0.0:
            rec["status"] = "outward"
            outward_shells.append(rec)
        else:
            rec["status"] = "negative_candidate"
        shell_records.append(rec)

    # Evaluate negative-volume closed shells against enclosing outward shells.
    outward_bvhs = {}
    inverted = []
    unknown = []
    nested_cavities = []

    for rec in shell_records:
        if rec["status"] != "negative_candidate":
            continue
        faces = islands[rec["island"]]
        # Pick largest face centroid nudged slightly along its normal (into cavity interior).
        rep_face = max(faces, key=lambda f: f.calc_area())
        step_eps = max(epsilon * 10.0, rec["_diag"] * 1e-5, 1e-6)
        sample_pt = rep_face.calc_center_median() + rep_face.normal * step_eps

        enclosing_count = 0
        had_unknown = False
        for outer in outward_shells:
            if outer["island"] == rec["island"]:
                continue
            pad = max(epsilon * 10.0, outer["_diag"] * 1e-4)
            if not _point_in_bounds(sample_pt, outer["_low"], outer["_high"], pad):
                continue
            bvh = outward_bvhs.get(outer["island"])
            if bvh is None:
                bvh = _build_shell_bvh(islands[outer["island"]])
                outward_bvhs[outer["island"]] = bvh
            outer_step = max(epsilon * 10.0, outer["_diag"] * 1e-5, 1e-6)
            inside = _ray_parity_inside(bvh, sample_pt, outer_step)
            if inside is None:
                had_unknown = True
            elif inside:
                enclosing_count += 1

        if had_unknown and enclosing_count == 0:
            rec["status"] = "unknown"
            unknown.append(rec["island"])
        elif enclosing_count % 2 == 1:
            rec["status"] = "nested_cavity"
            nested_cavities.append(rec["island"])
        else:
            rec["status"] = "inverted"
            inverted.append(rec["island"])

    cleaned_records = [
        {k: v for k, v in r.items() if not k.startswith("_")}
        for r in shell_records
    ]
    return {
        "shells": cleaned_records,
        "inverted_islands": inverted,
        "nested_cavity_islands": nested_cavities,
        "unknown_islands": unknown,
    }


def check_bvh_intersections(bm, face_to_island, island_vert_counts, *,
                            max_bvh_tris=150000, min_island_verts=0, skip_bvh=False):
    """Detect non-adjacent BVH overlaps split into same-island vs cross-island."""
    tri_est = sum(max(0, len(f.verts) - 2) for f in bm.faces)
    if skip_bvh:
        return {
            "status": "degraded",
            "reason": "skip_bvh enabled",
            "tri_estimate": tri_est,
            "same_island": 0,
            "cross_island": 0,
            "cross_island_minor": 0,
            "same_island_samples": [],
            "cross_island_samples": [],
        }
    if tri_est > max_bvh_tris:
        return {
            "status": "degraded",
            "reason": f"triangle estimate {tri_est} exceeds --max-bvh-tris {max_bvh_tris}",
            "tri_estimate": tri_est,
            "same_island": 0,
            "cross_island": 0,
            "cross_island_minor": 0,
            "same_island_samples": [],
            "cross_island_samples": [],
        }
    if not bm.faces:
        return {
            "status": "checked",
            "tri_estimate": 0,
            "same_island": 0,
            "cross_island": 0,
            "cross_island_minor": 0,
            "same_island_samples": [],
            "cross_island_samples": [],
        }

    bm.verts.index_update()
    bm.faces.index_update()
    bm.faces.ensure_lookup_table()
    face_vsets = [frozenset(v.index for v in f.verts) for f in bm.faces]
    bvh = BVHTree.FromBMesh(bm)
    raw_pairs = bvh.overlap(bvh)

    same_count = 0
    cross_count = 0
    cross_minor_count = 0
    same_samples = []
    cross_samples = []

    for i, j in raw_pairs:
        if i >= j:
            continue
        if face_vsets[i] & face_vsets[j]:
            continue
        isl_i = face_to_island[i]
        isl_j = face_to_island[j]
        if isl_i == isl_j:
            same_count += 1
            if len(same_samples) < 6:
                same_samples.append([i, j])
        else:
            min_verts = min(island_vert_counts[isl_i], island_vert_counts[isl_j])
            if min_island_verts > 0 and min_verts < min_island_verts:
                cross_minor_count += 1
            else:
                cross_count += 1
                if len(cross_samples) < 6:
                    cross_samples.append([i, j])

    return {
        "status": "checked",
        "tri_estimate": tri_est,
        "same_island": same_count,
        "cross_island": cross_count,
        "cross_island_minor": cross_minor_count,
        "same_island_samples": same_samples,
        "cross_island_samples": cross_samples,
    }


def survey(mesh, epsilon=None, *, max_bvh_tris=150000, min_island_verts=0, skip_bvh=False):
    """Measure an isolated BMesh copy so source mesh tags/normals are never touched."""
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        bm.verts.index_update()
        bm.edges.index_update()
        bm.faces.index_update()
        bm.normal_update()
        return measure(
            bm,
            epsilon,
            max_bvh_tris=max_bvh_tris,
            min_island_verts=min_island_verts,
            skip_bvh=skip_bvh,
        )
    finally:
        bm.free()


def measure(bm, epsilon, *, max_bvh_tris=150000, min_island_verts=0, skip_bvh=False):
    counts = Counter()
    samples = {}

    def mark(label, item_idx):
        counts[label] += 1
        if counts[label] <= 6:
            samples.setdefault(label, []).append(item_idx)

    low = [math.inf] * 3
    high = [-math.inf] * 3
    for v in bm.verts:
        for axis, x in enumerate(v.co):
            if not math.isfinite(x):
                raise ValueError(f"Non-finite coordinate at vertex {v.index}")
            low[axis] = min(low[axis], x)
            high[axis] = max(high[axis], x)
        if not v.link_edges:
            mark("isolated_vertices", v.index)
        elif v.link_faces and not v.is_manifold:
            mark("nonmanifold_surface_vertices", v.index)

    if epsilon is None:
        epsilon = math.dist(low, high) * 1e-7 if bm.verts else 0.0

    # Blender 5.2+ removed MeshEdge.link_faces; bmesh.edges works across all 4.x/5.x.
    for edge in bm.edges:
        n = len(edge.link_faces)
        if n == 0:
            mark("wire_edges", edge.index)
        elif n == 1:
            mark("boundary_edges", edge.index)
        elif n > 2:
            mark("multi_face_edges", edge.index)
        elif not edge.is_contiguous:
            mark("inconsistent_winding_edges", edge.index)
        if edge.calc_length() <= epsilon:
            mark("short_edges", edge.index)

    shape = Counter()
    seen = set()
    for face in bm.faces:
        size = len(face.verts)
        shape["tri" if size == 3 else "quad" if size == 4 else "ngon"] += 1
        key = tuple(sorted(v.index for v in face.verts))
        if key in seen:
            mark("reused_vertex_set_faces", face.index)
        seen.add(key)
        if face.calc_area() <= epsilon ** 2:
            mark("tiny_faces", face.index)
        if size == 4:
            for loop in face.loops:
                a = loop.link_loop_next.vert.co - loop.vert.co
                b = loop.link_loop_prev.vert.co - loop.vert.co
                if a.cross(b).dot(face.normal) <= 0:
                    mark("nonconvex_or_flat_quads", face.index)
                    break

    islands, face_to_island, island_vert_counts = extract_face_islands(bm)
    shell_info = check_shell_normals(islands, epsilon)
    for isl in shell_info["inverted_islands"]:
        mark("inverted_shells", isl)

    bvh_info = check_bvh_intersections(
        bm,
        face_to_island,
        island_vert_counts,
        max_bvh_tris=max_bvh_tris,
        min_island_verts=min_island_verts,
        skip_bvh=skip_bvh,
    )
    if bvh_info["same_island"] > 0:
        counts["same_island_self_intersections"] = bvh_info["same_island"]
        samples["same_island_self_intersections"] = bvh_info["same_island_samples"]
    if bvh_info["cross_island"] > 0:
        counts["cross_island_intersections"] = bvh_info["cross_island"]
        samples["cross_island_intersections"] = bvh_info["cross_island_samples"]

    degraded_reasons = []
    if shell_info["unknown_islands"]:
        degraded_reasons.append(
            f"shell normal orientation uncertain on islands {shell_info['unknown_islands']}"
        )
    if bvh_info["status"] == "degraded":
        degraded_reasons.append(f"bvh_self_intersection: {bvh_info['reason']}")

    return {
        "vertices": len(bm.verts),
        "edges": len(bm.edges),
        "faces": len(bm.faces),
        "tri": shape["tri"],
        "quad": shape["quad"],
        "ngon": shape["ngon"],
        "face_islands": len(islands),
        "epsilon": epsilon,
        "counts": dict(counts),
        "sample_indices": samples,
        "shell_orientation": {
            "inverted": shell_info["inverted_islands"],
            "nested_cavities": shell_info["nested_cavity_islands"],
            "unknown": shell_info["unknown_islands"],
            "summary": Counter(s["status"] for s in shell_info["shells"]),
        },
        "self_intersection": bvh_info,
        "degraded_reasons": degraded_reasons,
    }


def evaluate_verdict(row, *, strict_closed=False, strict_quads=False):
    """Compute strict 3-state verdict ('pass' / 'fail' / 'degraded') for one object row."""
    failures = []
    warnings = []
    degraded = []

    if row.get("negative_scale"):
        failures.append("negative_scale: matrix_world determinant < 0")

    cage = row["cage"]
    ev = row["evaluated"]
    degraded.extend(f"cage: {r}" for r in cage.get("degraded_reasons", []))
    if ev is None:
        degraded.append(f"evaluated skipped: {row.get('skipped', 'unknown')}")
    else:
        degraded.extend(f"evaluated: {r}" for r in ev.get("degraded_reasons", []))

    has_flip_solidify = bool(row.get("has_flip_normals_solidify"))
    cage_inverted = cage["counts"].get("inverted_shells", 0) > 0

    for stage_name, data in (("cage", cage), ("evaluated", ev)):
        if data is None:
            continue
        cts = data["counts"]
        for key in HARD_DEFECT_KEYS:
            if cts.get(key, 0) > 0:
                if (
                    stage_name == "evaluated"
                    and key == "inverted_shells"
                    and has_flip_solidify
                    and not cage_inverted
                ):
                    warnings.append(
                        f"evaluated.inverted_shells={cts[key]} "
                        "(expected from viewport SOLIDIFY with use_flip_normals=True; "
                        "disable outline shell to verify pure skin)"
                    )
                else:
                    failures.append(f"{stage_name}.{key}={cts[key]}")
        if cts.get("nonconvex_or_flat_quads", 0) > 0:
            warnings.append(f"{stage_name}.nonconvex_or_flat_quads={cts['nonconvex_or_flat_quads']}")
        if cts.get("cross_island_intersections", 0) > 0:
            warnings.append(f"{stage_name}.cross_island_intersections={cts['cross_island_intersections']}")

    target = ev if ev is not None else cage
    if strict_closed and target["counts"].get("boundary_edges", 0) > 0:
        failures.append(f"strict_closed: boundary_edges={target['counts']['boundary_edges']}")
    if strict_quads and (target["tri"] > 0 or target["ngon"] > 0):
        failures.append(f"strict_quads: tri={target['tri']} ngon={target['ngon']}")

    if failures:
        verdict = "fail"
    elif degraded:
        verdict = "degraded"
    else:
        verdict = "pass"

    return {
        "verdict": verdict,
        "failures": failures,
        "warnings": warnings,
        "degraded_reasons": degraded,
    }


def inspect_object(obj, graph, epsilon, *, max_bvh_tris=150000, min_island_verts=0,
                   skip_bvh=False, strict_closed=False, strict_quads=False):
    if obj.data.is_editmode:
        raise RuntimeError(f"{obj.name}: switch to Object Mode and save before inspecting")

    neg_scale = obj.matrix_world.determinant() < 0.0
    has_flip_solidify = any(
        m.type == "SOLIDIFY" and m.show_viewport and getattr(m, "use_flip_normals", False)
        for m in obj.modifiers
    )
    row = {
        "object": obj.name,
        "negative_scale": neg_scale,
        "has_flip_normals_solidify": has_flip_solidify,
        "cage": survey(
            obj.data,
            epsilon,
            max_bvh_tris=max_bvh_tris,
            min_island_verts=min_island_verts,
            skip_bvh=skip_bvh,
        ),
        "viewport_modifiers": [m.type for m in obj.modifiers if m.show_viewport],
        "evaluated": None,
    }
    if not obj.visible_get():
        row["skipped"] = "hidden in current view layer"
    else:
        evaluated = obj.evaluated_get(graph)
        if not evaluated.is_evaluated:
            row["skipped"] = "missing from dependency graph"
        else:
            try:
                mesh = evaluated.to_mesh()
                if mesh is None:
                    row["skipped"] = "no evaluated mesh"
                else:
                    row["evaluated"] = survey(
                        mesh,
                        epsilon,
                        max_bvh_tris=max_bvh_tris,
                        min_island_verts=min_island_verts,
                        skip_bvh=skip_bvh,
                    )
            finally:
                evaluated.to_mesh_clear()

    # Convert Counter inside shell_orientation.summary to plain dict for clean JSON.
    for stage in ("cage", "evaluated"):
        if row[stage] is not None:
            row[stage]["shell_orientation"]["summary"] = dict(
                row[stage]["shell_orientation"]["summary"]
            )

    assessment = evaluate_verdict(row, strict_closed=strict_closed, strict_quads=strict_quads)
    row.update(assessment)
    return row


def describe(result):
    parts = result["vertices"], result["edges"], result["faces"]
    counts = " ".join(f"{k}={v}" for k, v in result["counts"].items())
    return (
        f"V/E/F={parts[0]}/{parts[1]}/{parts[2]} "
        f"T/Q/N={result['tri']}/{result['quad']}/{result['ngon']} "
        f"isl={result['face_islands']} {counts}"
    ).rstrip()


def overall_verdict(rows):
    if any(r["verdict"] == "fail" for r in rows):
        return "fail"
    if any(r["verdict"] == "degraded" for r in rows):
        return "degraded"
    return "pass"


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--object", action="append", help="Exact mesh name. Repeatable.")
    parser.add_argument("--out", type=Path, help="JSON report path (does not overwrite unless --force).")
    parser.add_argument("--force", action="store_true", help="Allow overwriting an existing --out file.")
    parser.add_argument("--epsilon", type=float, help="Distance threshold in local Blender units.")
    parser.add_argument("--max-bvh-tris", type=int, default=150000, help="Triangle cap for BVH self-intersection.")
    parser.add_argument("--min-island-verts", type=int, default=0,
                        help="Classify cross-island overlaps involving smaller islands as minor.")
    parser.add_argument("--skip-bvh", action="store_true", help="Skip BVH self-intersection (marks verdict degraded).")
    parser.add_argument("--strict-closed", action="store_true", help="Fail if target surface has boundary edges.")
    parser.add_argument("--strict-quads", action="store_true", help="Fail if target surface has tris or ngons.")
    parser.add_argument("--require-pass", action="store_true",
                        help="Exit with code 3 if overall verdict is not 'pass'.")
    args = parser.parse_args(argv)

    if not bpy.data.filepath:
        raise RuntimeError("Open a saved .blend file before running this script")
    if args.epsilon is not None and (not math.isfinite(args.epsilon) or args.epsilon < 0):
        raise ValueError("epsilon must be finite and non-negative")

    ctx = bpy.context
    meshes = {o.name: o for o in ctx.view_layer.objects if o.type == "MESH"}
    names = sorted(set(args.object) if args.object else meshes)
    if not names or set(names) - meshes.keys():
        raise ValueError(f"No matching mesh in current view layer: {set(names) - meshes.keys()}")

    graph = ctx.evaluated_depsgraph_get()
    rows = []
    for name in names:
        row = inspect_object(
            meshes[name],
            graph,
            args.epsilon,
            max_bvh_tris=args.max_bvh_tris,
            min_island_verts=args.min_island_verts,
            skip_bvh=args.skip_bvh,
            strict_closed=args.strict_closed,
            strict_quads=args.strict_quads,
        )
        rows.append(row)

    verdict = overall_verdict(rows)
    report = {
        "verdict": verdict,
        "blender": bpy.app.version_string,
        "file": Path(bpy.data.filepath).name,
        "scene": ctx.scene.name,
        "view_layer": ctx.view_layer.name,
        "frame": ctx.scene.frame_current_final,
        "summary": {
            "total": len(rows),
            "pass": sum(1 for r in rows if r["verdict"] == "pass"),
            "fail": sum(1 for r in rows if r["verdict"] == "fail"),
            "degraded": sum(1 for r in rows if r["verdict"] == "degraded"),
        },
        "objects": rows,
    }

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        mode = "w" if args.force else "x"
        with args.out.open(mode, encoding="utf-8") as stream:
            json.dump(report, stream, ensure_ascii=False, indent=2, allow_nan=False)
            stream.write("\n")

    # Stdout summary: compact (prioritizing non-pass/warned objects) when --out saves full JSON;
    # full object list when --out is omitted so nothing is silently hidden.
    s = report["summary"]
    out_note = f" report={args.out}" if args.out else ""
    print(f"check_quad_mesh: verdict={verdict.upper()} objects={s['total']} "
          f"(pass={s['pass']} fail={s['fail']} degraded={s['degraded']}){out_note}")
    display_rows = rows
    max_shown = 12 if args.out else len(rows)
    if args.out and len(rows) > max_shown:
        priority = {"fail": 0, "degraded": 1, "pass": 2}
        display_rows = sorted(
            rows,
            key=lambda r: (priority.get(r["verdict"], 3), 0 if r.get("warnings") else 1, r["object"]),
        )
    shown = 0
    for row in display_rows:
        if shown >= max_shown:
            print(f"  ... ({len(display_rows) - shown} more objects in {args.out})")
            break
        ev = describe(row["evaluated"]) if row["evaluated"] else "SKIP " + row.get("skipped", "")
        print(f"  [{row['object']}] {row['verdict'].upper()} | ev: {ev}")
        ev_counts = row["evaluated"]["counts"] if row.get("evaluated") else {}
        cage_counts = row["cage"]["counts"] if row.get("cage") else {}
        show_cage = (
            row["verdict"] != "pass"
            or bool(row.get("warnings"))
            or (bool(cage_counts) and cage_counts != ev_counts)
        )
        if show_cage:
            cg = describe(row["cage"]) if row.get("cage") else "NONE"
            extras = []
            reasons = row.get("failures") or row.get("degraded_reasons") or []
            if reasons:
                extras.append("reasons: " + "; ".join(reasons[:3]))
            if row.get("warnings"):
                extras.append("warnings: " + "; ".join(row["warnings"][:3]))
            suffix = " | " + " | ".join(extras) if extras else ""
            print(f"    cage: {cg}{suffix}")
        shown += 1

    if args.require_pass and verdict != "pass":
        raise SystemExit(3)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
