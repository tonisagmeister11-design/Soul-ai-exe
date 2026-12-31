"""Read-only 3D-print mesh auditor for Blender 5.x (zero external dependencies).

Checks watertight manifoldness, shell-by-shell outward normal parity with nested
hollow-cavity awareness, opposing-normal raycast wall thickness under anisotropic
world transforms, build-plate overhang angle with bed-band exclusion, and mm unit
scale readiness. Outputs a 3-state (pass/fail/degraded) JSON report via --out and
prints a compact <=10-line terminal summary.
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


# Non-axis-aligned unit directions to avoid ray-edge / ray-vertex coincidences.
PROBE_DIRS = (
    Vector((0.873145, 0.341921, 0.347432)).normalized(),
    Vector((-0.412319, 0.891247, 0.189081)).normalized(),
    Vector((0.219317, -0.518243, 0.826658)).normalized(),
)


def extract_shells(bm):
    """Group faces into edge-connected shells. Returns list of face lists."""
    for f in bm.faces:
        f.tag = False
    shells = []
    for seed in bm.faces:
        if seed.tag:
            continue
        shell = []
        seed.tag = True
        stack = [seed]
        while stack:
            cur = stack.pop()
            shell.append(cur)
            for edge in cur.edges:
                for other in edge.link_faces:
                    if not other.tag:
                        other.tag = True
                        stack.append(other)
        shells.append(shell)
    return shells


def point_in_bvh_single_ray(bvh, point, direction, step_eps, max_hits=512):
    """Ray-march forward counting parity of surface crossings."""
    origin = point + direction * step_eps
    hits = 0
    for _ in range(max_hits):
        loc, _norm, idx, _dist = bvh.ray_cast(origin, direction)
        if idx is None:
            break
        hits += 1
        origin = loc + direction * step_eps
    return (hits % 2) == 1


def point_in_shell(bvh, bbox_min, bbox_max, point, step_eps):
    """Majority-vote 3-ray parity test for strict point-in-shell containment."""
    for axis in range(3):
        if point[axis] < bbox_min[axis] - step_eps or point[axis] > bbox_max[axis] + step_eps:
            return False
    votes = 0
    for direction in PROBE_DIRS:
        if point_in_bvh_single_ray(bvh, point, direction, step_eps):
            votes += 1
    return votes >= 2


def measure_print_object(obj, graph, args, mm_per_bu, unit_scale_is_mm):
    """Run full read-only 3D-print checks on one mesh object in world mm."""
    result = {
        "object": obj.name,
        "status": "pass",
        "fail_reasons": [],
        "degraded_reasons": [],
        "viewport_modifiers": [m.type for m in obj.modifiers if m.show_viewport],
        "source": "raw_cage" if args.raw else "evaluated",
    }

    if obj.data.is_editmode:
        result["status"] = "degraded"
        result["degraded_reasons"].append("object_in_editmode_skipped")
        result["skipped"] = "object is in Edit Mode; save in Object Mode to audit"
        return result

    if not args.raw and not obj.visible_get():
        result["status"] = "degraded"
        result["degraded_reasons"].append("object_hidden_skipped")
        result["skipped"] = "hidden in current view layer"
        return result

    det = obj.matrix_world.determinant()
    result["world_determinant"] = round(float(det), 6)
    result["negative_scale_determinant"] = bool(det < 0.0)
    if abs(det) < 1e-12:
        result["status"] = "fail"
        result["fail_reasons"].append("singular_world_transform")
        return result

    evaluated = None
    mesh = None
    bm = bmesh.new()
    bm_tri = None
    try:
        if args.raw:
            bm.from_mesh(obj.data)
        else:
            evaluated = obj.evaluated_get(graph)
            if not evaluated.is_evaluated:
                result["status"] = "degraded"
                result["degraded_reasons"].append("missing_from_depsgraph")
                result["skipped"] = "missing from dependency graph"
                return result
            mesh = evaluated.to_mesh()
            if mesh is None:
                result["status"] = "degraded"
                result["degraded_reasons"].append("no_evaluated_mesh")
                result["skipped"] = "no evaluated mesh"
                return result
            bm.from_mesh(mesh)

        if len(bm.verts) == 0 or len(bm.faces) == 0:
            result["status"] = "fail"
            result["fail_reasons"].append("empty_mesh")
            result["vertices"] = len(bm.verts)
            result["faces"] = len(bm.faces)
            return result

        # Transform directly into world millimeters (handles anisotropic scale
        # and exposes negative-determinant winding flips accurately).
        world_mat = obj.matrix_world
        low = [math.inf, math.inf, math.inf]
        high = [-math.inf, -math.inf, -math.inf]
        for v in bm.verts:
            wco = (world_mat @ v.co) * mm_per_bu
            for axis in range(3):
                val = wco[axis]
                if not math.isfinite(val):
                    result["status"] = "fail"
                    result["fail_reasons"].append("non_finite_coordinates")
                    return result
                if val < low[axis]:
                    low[axis] = val
                if val > high[axis]:
                    high[axis] = val
            v.co = wco

        bm.normal_update()
        diag_mm = math.dist(low, high)
        eps_mm = args.epsilon if args.epsilon is not None else max(1e-5, diag_mm * 1e-7)

        size_mm = [high[i] - low[i] for i in range(3)]
        result["bbox_mm"] = {
            "min": [round(x, 3) for x in low],
            "max": [round(x, 3) for x in high],
            "size": [round(x, 3) for x in size_mm],
            "diagonal": round(diag_mm, 3),
        }
        result["bbox_bu"] = {
            "size": [round(x / mm_per_bu, 4) for x in size_mm],
        }

        # --- Manifold & topology audit on world-mm BMesh ---
        counts = Counter()
        samples = {}

        def mark(label, idx):
            counts[label] += 1
            if counts[label] <= 6:
                samples.setdefault(label, []).append(idx)

        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        bm.faces.ensure_lookup_table()

        for v in bm.verts:
            if not v.link_edges:
                mark("isolated_vertices", v.index)
            elif v.link_faces and not v.is_manifold:
                mark("nonmanifold_surface_vertices", v.index)

        for e in bm.edges:
            n_faces = len(e.link_faces)
            if n_faces == 0:
                mark("wire_edges", e.index)
            elif n_faces == 1:
                mark("boundary_edges", e.index)
            elif n_faces > 2:
                mark("multi_face_edges", e.index)
            elif not e.is_contiguous:
                mark("inconsistent_winding_edges", e.index)
            if e.calc_length() <= eps_mm:
                mark("short_edges", e.index)

        for f in bm.faces:
            if f.calc_area() <= eps_mm * eps_mm:
                mark("tiny_faces", f.index)

        # Create face custom-data layer BEFORE collecting BMFace references
        # (adding a layer reallocates face blocks and invalidates existing handles).
        shell_layer = bm.faces.layers.int.new("ovm_shell_id")
        shells = extract_shells(bm)
        shell_closed_flags = []
        for sid, shell_faces in enumerate(shells):
            edge_set = set()
            for f in shell_faces:
                f[shell_layer] = sid
                for e in f.edges:
                    edge_set.add(e)
            s_boundary = sum(1 for e in edge_set if len(e.link_faces) == 1)
            s_multi = sum(1 for e in edge_set if len(e.link_faces) > 2)
            s_winding = sum(1 for e in edge_set if len(e.link_faces) == 2 and not e.is_contiguous)
            shell_closed_flags.append({
                "shell_id": sid,
                "faces": len(shell_faces),
                "closed": (s_boundary == 0 and s_multi == 0 and s_winding == 0),
                "boundary_edges": s_boundary,
                "multi_face_edges": s_multi,
                "inconsistent_winding_edges": s_winding,
            })

        result["topology"] = {
            "vertices": len(bm.verts),
            "edges": len(bm.edges),
            "faces": len(bm.faces),
            "shells": len(shells),
            "watertight": (
                counts["boundary_edges"] == 0
                and counts["multi_face_edges"] == 0
                and counts["nonmanifold_surface_vertices"] == 0
                and counts["inconsistent_winding_edges"] == 0
            ),
            "counts": dict(counts),
            "sample_indices": samples,
        }

        # --- Triangulate copy for exact volume, BVH parity, wall thickness, overhang ---
        bm_tri = bm.copy()
        bmesh.ops.triangulate(
            bm_tri,
            faces=bm_tri.faces[:],
            quad_method="BEAUTY",
            ngon_method="BEAUTY",
        )
        bm_tri.normal_update()
        bm_tri.verts.ensure_lookup_table()
        bm_tri.faces.ensure_lookup_table()
        tri_shell_layer = bm_tri.faces.layers.int.get("ovm_shell_id")

        tri_verts = [v.co.copy() for v in bm_tri.verts]
        tri_polys = [tuple(v.index for v in f.verts) for f in bm_tri.faces]
        tri_normals = [f.normal.copy() for f in bm_tri.faces]
        tri_areas = [f.calc_area() for f in bm_tri.faces]
        tri_centroids = [f.calc_center_median() for f in bm_tri.faces]
        tri_sids = [f[tri_shell_layer] for f in bm_tri.faces]

        # Build per-shell triangulated data and BVHs for nested-cavity parity.
        shell_tri_indices = [[] for _ in shells]
        for tidx, sid in enumerate(tri_sids):
            shell_tri_indices[sid].append(tidx)

        shell_bvhs = {}
        shell_bboxes = {}
        shell_probes = {}
        shell_reports = []
        ray_step = max(1e-4, diag_mm * 1e-6)

        for info in shell_closed_flags:
            sid = info["shell_id"]
            tindices = shell_tri_indices[sid]
            s_area = sum(tri_areas[i] for i in tindices)
            info["area_mm2"] = round(s_area, 3)

            if info["closed"] and tindices:
                # Reference point for numerically stable signed volume.
                ref = tri_verts[tri_polys[tindices[0]][0]]
                vol6 = 0.0
                s_low = [math.inf, math.inf, math.inf]
                s_high = [-math.inf, -math.inf, -math.inf]
                local_vmap = {}
                local_verts = []
                local_tris = []
                best_area = -1.0
                probe_pt = None

                for tidx in tindices:
                    i0, i1, i2 = tri_polys[tidx]
                    p0, p1, p2 = tri_verts[i0], tri_verts[i1], tri_verts[i2]
                    vol6 += (p0 - ref).dot((p1 - ref).cross(p2 - ref))
                    if tri_areas[tidx] > best_area:
                        best_area = tri_areas[tidx]
                        probe_pt = tri_centroids[tidx]
                    ltri = []
                    for gi in (i0, i1, i2):
                        li = local_vmap.get(gi)
                        if li is None:
                            li = len(local_verts)
                            local_vmap[gi] = li
                            co = tri_verts[gi]
                            local_verts.append(co)
                            for axis in range(3):
                                if co[axis] < s_low[axis]:
                                    s_low[axis] = co[axis]
                                if co[axis] > s_high[axis]:
                                    s_high[axis] = co[axis]
                        ltri.append(li)
                    local_tris.append(tuple(ltri))

                signed_vol = vol6 / 6.0
                info["signed_volume_mm3"] = round(signed_vol, 3)
                shell_bvhs[sid] = BVHTree.FromPolygons(local_verts, local_tris, all_triangles=True)
                shell_bboxes[sid] = (s_low, s_high)
                shell_probes[sid] = probe_pt
            else:
                info["signed_volume_mm3"] = None
            shell_reports.append(info)

        # Nested-cavity awareness: even nesting depth -> outward (+vol);
        # odd nesting depth -> inner hollow cavity (-vol).
        net_volume_mm3 = 0.0
        parity_failures = 0
        closed_sids = [s["shell_id"] for s in shell_reports if s["closed"] and s["shell_id"] in shell_bvhs]

        for info in shell_reports:
            sid = info["shell_id"]
            if not info["closed"] or sid not in shell_bvhs:
                info["nesting_depth"] = None
                info["expected_orientation"] = "unknown_open_shell"
                info["normal_parity_ok"] = False
                continue

            probe = shell_probes[sid]
            depth = 0
            for other_sid in closed_sids:
                if other_sid == sid:
                    continue
                bmin, bmax = shell_bboxes[other_sid]
                if point_in_shell(shell_bvhs[other_sid], bmin, bmax, probe, ray_step):
                    depth += 1

            expected_sign = 1 if (depth % 2 == 0) else -1
            vol = info["signed_volume_mm3"]
            actual_sign = 1 if vol > 1e-6 else (-1 if vol < -1e-6 else 0)
            parity_ok = actual_sign == expected_sign
            info["nesting_depth"] = depth
            info["expected_orientation"] = "outward_solid" if expected_sign > 0 else "inward_cavity"
            info["normal_parity_ok"] = parity_ok
            net_volume_mm3 += vol
            if not parity_ok:
                parity_failures += 1

        result["shells"] = shell_reports
        result["net_volume_cm3"] = round(net_volume_mm3 / 1000.0, 4) if closed_sids else None

        # --- Opposing-normal raycast wall thickness (world mm) ---
        full_bvh = BVHTree.FromPolygons(tri_verts, tri_polys, all_triangles=True)
        n_tris = len(tri_polys)
        valid_tri_indices = [i for i in range(n_tris) if tri_areas[i] > eps_mm * eps_mm]
        if len(valid_tri_indices) > args.max_samples:
            step = len(valid_tri_indices) / float(args.max_samples)
            sample_indices = [valid_tri_indices[int(k * step)] for k in range(args.max_samples)]
        else:
            sample_indices = valid_tri_indices

        ray_eps = max(5e-4, diag_mm * 1e-6)
        thicknesses = []
        thin_samples = []
        thin_area = 0.0
        sampled_area = 0.0
        no_hit_count = 0

        for tidx in sample_indices:
            n = tri_normals[tidx]
            if n.length_squared < 0.5:
                continue
            c = tri_centroids[tidx]
            area = tri_areas[tidx]
            sampled_area += area

            origin = c - n * ray_eps
            direction = -n
            loc, hit_n, hit_idx, dist = full_bvh.ray_cast(origin, direction)
            if hit_idx == tidx:
                loc, hit_n, hit_idx, dist = full_bvh.ray_cast(loc + direction * ray_eps, direction)

            if hit_idx is None:
                no_hit_count += 1
                continue

            # Ensure we hit an opposing wall across solid material (normals pointing away
            # from each other: dot < -0.2 avoids 90-degree corner chamfer grazing hits).
            actual_dist = (loc - c).length
            if hit_n.dot(n) < -0.2:
                thicknesses.append(actual_dist)
                if actual_dist < args.min_wall_mm:
                    thin_area += area
                    thin_samples.append((actual_dist, tidx, [round(x, 2) for x in c]))

        thin_samples.sort(key=lambda item: item[0])
        thicknesses.sort()
        hit_count = len(thicknesses)
        hit_rate = (hit_count / float(len(sample_indices))) if sample_indices else 0.0

        wall_summary = {
            "threshold_mm": args.min_wall_mm,
            "samples_tested": len(sample_indices),
            "opposing_hits": hit_count,
            "hit_rate": round(hit_rate, 3),
            "min_wall_mm": round(thicknesses[0], 3) if thicknesses else None,
            "p05_wall_mm": round(thicknesses[int(0.05 * (hit_count - 1))], 3) if thicknesses else None,
            "median_wall_mm": round(thicknesses[hit_count // 2], 3) if thicknesses else None,
            "thin_sample_count": len(thin_samples),
            "thin_area_pct": round((100.0 * thin_area / sampled_area), 2) if sampled_area > 0 else 0.0,
            "thinnest_locations_mm": [
                {"thickness_mm": round(d, 3), "tri_index": idx, "xyz_mm": pos}
                for d, idx, pos in thin_samples[:5]
            ],
        }
        result["wall_thickness"] = wall_summary

        # --- Build-plate overhang check with bed-band exclusion ---
        z_min = low[2]
        bed_z_limit = z_min + args.bed_band_mm
        total_area = 0.0
        bed_area = 0.0
        overhang_area = 0.0
        overhang_faces = 0
        max_overhang_deg = 0.0

        for tidx in range(n_tris):
            area = tri_areas[tidx]
            total_area += area
            if area <= eps_mm * eps_mm:
                continue
            if tri_centroids[tidx].z <= bed_z_limit:
                bed_area += area
                continue
            nz = tri_normals[tidx].z
            if nz < 0.0:
                deg = math.degrees(math.asin(min(1.0, max(0.0, -nz))))
                if deg > max_overhang_deg:
                    max_overhang_deg = deg
                if deg > args.overhang_angle:
                    overhang_faces += 1
                    overhang_area += area

        overhang_pct = (100.0 * overhang_area / total_area) if total_area > 0 else 0.0
        result["overhang"] = {
            "angle_limit_deg": args.overhang_angle,
            "bed_band_mm": args.bed_band_mm,
            "bed_contact_area_mm2": round(bed_area, 2),
            "overhang_tri_count": overhang_faces,
            "overhang_area_mm2": round(overhang_area, 2),
            "overhang_area_pct": round(overhang_pct, 2),
            "max_overhang_deg": round(max_overhang_deg, 2),
        }

        # --- Determine 3-state status (fail > degraded > pass) ---
        fail_reasons = result["fail_reasons"]
        degraded_reasons = result["degraded_reasons"]

        if counts["boundary_edges"] > 0:
            fail_reasons.append(f"non_watertight_boundary_edges={counts['boundary_edges']}")
        if counts["multi_face_edges"] > 0:
            fail_reasons.append(f"nonmanifold_multi_face_edges={counts['multi_face_edges']}")
        if counts["nonmanifold_surface_vertices"] > 0:
            fail_reasons.append(f"nonmanifold_vertices={counts['nonmanifold_surface_vertices']}")
        if counts["inconsistent_winding_edges"] > 0:
            fail_reasons.append(f"inconsistent_winding_edges={counts['inconsistent_winding_edges']}")
        if parity_failures > 0:
            fail_reasons.append(f"shell_normal_parity_failures={parity_failures}")
        if thicknesses and thicknesses[0] < args.min_wall_mm:
            fail_reasons.append(
                f"thin_wall_below_{args.min_wall_mm}mm(min={thicknesses[0]:.3f}mm)"
            )

        if result["negative_scale_determinant"]:
            degraded_reasons.append("negative_scale_transform_apply_scale")
        if not unit_scale_is_mm and not args.ignore_unit_scale:
            degraded_reasons.append("scene_unit_scale_not_mm_0.001")
        if overhang_pct > args.max_overhang_pct:
            degraded_reasons.append(
                f"overhang_above_{args.overhang_angle}deg({overhang_pct:.1f}%_area)"
            )
        if counts["tiny_faces"] > 0:
            degraded_reasons.append(f"degenerate_tiny_faces={counts['tiny_faces']}")
        if not thicknesses or hit_rate < 0.5:
            degraded_reasons.append(f"low_wall_raycast_hit_rate({hit_rate:.2f})")

        if fail_reasons:
            result["status"] = "fail"
        elif degraded_reasons:
            result["status"] = "degraded"
        else:
            result["status"] = "pass"

        return result
    finally:
        if bm_tri is not None:
            bm_tri.free()
        bm.free()
        if evaluated is not None and mesh is not None:
            evaluated.to_mesh_clear()


def print_compact_summary(report, out_path):
    """Print strictly <=10 lines summarizing the 3D-print audit."""
    lines = []
    u = report["unit_settings"]
    lines.append(
        f"PRINT_AUDIT [{report['status'].upper()}] file={report['file']} "
        f"scale_length={u['scale_length']:.6g} (mm_ready={u['unit_scale_is_mm']}) "
        f"objects={len(report['objects'])}"
    )

    objs = report["objects"]
    max_obj_lines = 7 if out_path else 8
    for row in objs[:max_obj_lines]:
        name = row["object"]
        st = row["status"].upper()
        if "skipped" in row:
            lines.append(f"  [{st}] {name}: SKIP {row['skipped']}")
            continue
        if "bbox_mm" not in row:
            lines.append(f"  [{st}] {name}: {', '.join(row['fail_reasons'])}")
            continue
        sz = row["bbox_mm"]["size"]
        topo = row["topology"]
        wt = row["wall_thickness"]
        oh = row["overhang"]
        min_w = f"{wt['min_wall_mm']}mm" if wt["min_wall_mm"] is not None else "n/a"
        reasons = row["fail_reasons"] + row["degraded_reasons"]
        note = (" | " + "; ".join(reasons[:3])) if reasons else ""
        lines.append(
            f"  [{st}] {name}: {sz[0]:.1f}x{sz[1]:.1f}x{sz[2]:.1f}mm "
            f"shells={topo['shells']} wt={topo['watertight']} "
            f"min_wall={min_w} oh>{oh['angle_limit_deg']:.0f}d={oh['overhang_area_pct']:.1f}%{note}"
        )

    if len(objs) > max_obj_lines:
        rem = objs[max_obj_lines:]
        counts = Counter(r["status"] for r in rem)
        lines.append(
            f"  ... +{len(rem)} more objects "
            f"(pass={counts['pass']} degraded={counts['degraded']} fail={counts['fail']})"
        )

    if out_path:
        lines.append(f"Report written: {out_path}")

    for line in lines[:10]:
        print(line)


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--object", action="append", help="Exact mesh object name (repeatable).")
    parser.add_argument("--out", type=Path, help="Output JSON report path.")
    parser.add_argument("--overwrite", action="store_true", help="Allow overwriting --out file.")
    parser.add_argument("--raw", action="store_true", help="Inspect raw cage instead of evaluated mesh.")
    parser.add_argument("--min-wall-mm", type=float, default=1.2, help="Min wall thickness in mm (default 1.2).")
    parser.add_argument("--overhang-angle", type=float, default=45.0, help="Max overhang from vertical in deg (default 45).")
    parser.add_argument("--bed-band-mm", type=float, default=0.5, help="Bottom z-band excluded as bed contact (default 0.5mm).")
    parser.add_argument("--max-overhang-pct", type=float, default=5.0, help="Warn if overhang area %% exceeds this (default 5.0).")
    parser.add_argument("--max-samples", type=int, default=4000, help="Max triangle samples for raycast wall thickness.")
    parser.add_argument("--epsilon", type=float, help="Optional length epsilon in mm.")
    parser.add_argument("--ignore-unit-scale", action="store_true", help="Do not degrade if scale_length != 0.001.")
    parser.add_argument("--strict-exit", action="store_true", help="Exit with code 1 if overall status is fail.")
    args = parser.parse_args(argv)

    if args.min_wall_mm <= 0 or not math.isfinite(args.min_wall_mm):
        raise ValueError("--min-wall-mm must be positive and finite")
    if not (0.0 <= args.overhang_angle <= 90.0):
        raise ValueError("--overhang-angle must be in [0, 90]")
    if args.bed_band_mm < 0 or not math.isfinite(args.bed_band_mm):
        raise ValueError("--bed-band-mm must be non-negative and finite")
    if args.max_samples <= 0:
        raise ValueError("--max-samples must be positive")

    ctx = bpy.context
    unit = ctx.scene.unit_settings
    scale_length = float(unit.scale_length)
    mm_per_bu = scale_length * 1000.0
    unit_scale_is_mm = abs(scale_length - 0.001) <= 1e-6

    meshes = {o.name: o for o in ctx.view_layer.objects if o.type == "MESH"}
    names = sorted(set(args.object) if args.object else meshes)
    missing = set(names) - meshes.keys()
    if not names or missing:
        raise ValueError(f"No matching mesh in current view layer: {sorted(missing)}")

    graph = ctx.evaluated_depsgraph_get()
    rows = [
        measure_print_object(meshes[name], graph, args, mm_per_bu, unit_scale_is_mm)
        for name in names
    ]

    if any(r["status"] == "fail" for r in rows):
        overall = "fail"
    elif any(r["status"] == "degraded" for r in rows) or (not unit_scale_is_mm and not args.ignore_unit_scale):
        overall = "degraded"
    else:
        overall = "pass"

    report = {
        "auditor": "check_print_mesh",
        "status": overall,
        "blender": bpy.app.version_string,
        "file": Path(bpy.data.filepath).name if bpy.data.filepath else "<unsaved>",
        "scene": ctx.scene.name,
        "view_layer": ctx.view_layer.name,
        "unit_settings": {
            "system": unit.system,
            "length_unit": unit.length_unit,
            "scale_length": scale_length,
            "mm_per_bu": mm_per_bu,
            "unit_scale_is_mm": unit_scale_is_mm,
        },
        "thresholds": {
            "min_wall_mm": args.min_wall_mm,
            "overhang_angle_deg": args.overhang_angle,
            "bed_band_mm": args.bed_band_mm,
            "max_overhang_pct": args.max_overhang_pct,
        },
        "objects": rows,
    }

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        mode = "w" if args.overwrite else "x"
        with args.out.open(mode, encoding="utf-8") as stream:
            json.dump(report, stream, ensure_ascii=False, indent=2, allow_nan=False)
            stream.write("\n")

    print_compact_summary(report, args.out)
    if args.strict_exit and overall == "fail":
        raise SystemExit(1)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
