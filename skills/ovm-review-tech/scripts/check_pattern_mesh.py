"""Read-only 3D-to-2D electronic sewing-pattern mesh auditor for Blender 5.x.

Zero external dependencies. Audits UV presence & pattern island count, analytical
area & angle/shear stretch ratios (flagging >5-8% regions needing darts), island
scale consistency, open boundaries & seam-vs-UV continuity, 2D UV island overlap
and mirror/foldover detection, and physical dimensions in cm/mm. Outputs a 3-state
(pass/fail/degraded) JSON report via --out and a compact <=10-line summary.
"""

import argparse
from collections import Counter, defaultdict
import json
import math
from pathlib import Path
import sys

import bmesh
import bpy


UV_MATCH_EPS = 1e-5
TRI_SHRINK = 1e-4


def uv_close(a, b, eps=UV_MATCH_EPS):
    return abs(a[0] - b[0]) <= eps and abs(a[1] - b[1]) <= eps


def edge_uv_continuous(edge, uv_layer):
    """Return True if a 2-face edge shares matching UVs at both endpoints."""
    if len(edge.link_faces) != 2:
        return False
    f0, f1 = edge.link_faces[0], edge.link_faces[1]
    v0, v1 = edge.verts[0], edge.verts[1]
    uv0 = {}
    uv1 = {}
    for loop in f0.loops:
        if loop.vert == v0 or loop.vert == v1:
            uv0[loop.vert] = loop[uv_layer].uv
    for loop in f1.loops:
        if loop.vert == v0 or loop.vert == v1:
            uv1[loop.vert] = loop[uv_layer].uv
    if v0 not in uv0 or v1 not in uv0 or v0 not in uv1 or v1 not in uv1:
        return False
    return uv_close(uv0[v0], uv1[v0]) and uv_close(uv0[v1], uv1[v1])


def extract_uv_islands(bm, uv_layer):
    """Group faces into UV-continuous pattern islands."""
    for f in bm.faces:
        f.tag = False
    islands = []
    for seed in bm.faces:
        if seed.tag:
            continue
        island = []
        seed.tag = True
        stack = [seed]
        while stack:
            cur = stack.pop()
            island.append(cur)
            for edge in cur.edges:
                if len(edge.link_faces) != 2:
                    continue
                if not edge_uv_continuous(edge, uv_layer):
                    continue
                for other in edge.link_faces:
                    if not other.tag:
                        other.tag = True
                        stack.append(other)
        islands.append(island)
    return islands


def shrink_tri_2d(tri, factor=TRI_SHRINK):
    """Shrink a 2D triangle slightly toward its centroid to ignore shared edges."""
    cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3.0
    cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3.0
    return (
        (tri[0][0] + (cx - tri[0][0]) * factor, tri[0][1] + (cy - tri[0][1]) * factor),
        (tri[1][0] + (cx - tri[1][0]) * factor, tri[1][1] + (cy - tri[1][1]) * factor),
        (tri[2][0] + (cx - tri[2][0]) * factor, tri[2][1] + (cy - tri[2][1]) * factor),
    )


def sat_tris_overlap_2d(t1, t2):
    """Exact 2D Separating Axis Theorem test for two triangles."""
    for tri in (t1, t2):
        for i in range(3):
            p0 = tri[i]
            p1 = tri[(i + 1) % 3]
            nx = -(p1[1] - p0[1])
            ny = p1[0] - p0[0]
            if nx * nx + ny * ny <= 1e-24:
                continue
            min1 = min(p[0] * nx + p[1] * ny for p in t1)
            max1 = max(p[0] * nx + p[1] * ny for p in t1)
            min2 = min(p[0] * nx + p[1] * ny for p in t2)
            max2 = max(p[0] * nx + p[1] * ny for p in t2)
            if max1 <= min2 or max2 <= min1:
                return False
    return True


def detect_uv_overlaps(tri_uvs, tri_islands, max_pair_tests=250000):
    """Detect inter-island and intra-island 2D UV triangle overlaps via spatial hash."""
    n = len(tri_uvs)
    if n < 2:
        return {"inter_island_pairs": 0, "intra_island_pairs": 0, "truncated": False, "samples": []}

    shrunk = []
    bboxes = []
    spans = []
    for uv3 in tri_uvs:
        s = shrink_tri_2d(uv3)
        shrunk.append(s)
        xs = (s[0][0], s[1][0], s[2][0])
        ys = (s[0][1], s[1][1], s[2][1])
        mnx, mxx = min(xs), max(xs)
        mny, mxy = min(ys), max(ys)
        bboxes.append((mnx, mny, mxx, mxy))
        span = max(mxx - mnx, mxy - mny)
        if span > 1e-9:
            spans.append(span)

    if not spans:
        return {"inter_island_pairs": 0, "intra_island_pairs": 0, "truncated": False, "samples": []}

    spans.sort()
    med_span = spans[len(spans) // 2]
    # Keep grid cells reasonably sized to avoid huge cell fan-out on oversized triangles.
    cell = max(med_span * 2.0, 1e-4)
    grid = defaultdict(list)
    for idx, (mnx, mny, mxx, mxy) in enumerate(bboxes):
        gx0 = int(math.floor(mnx / cell))
        gx1 = int(math.floor(mxx / cell))
        gy0 = int(math.floor(mny / cell))
        gy1 = int(math.floor(mxy / cell))
        # Clamp pathological spans to avoid memory explosion.
        if (gx1 - gx0 + 1) * (gy1 - gy0 + 1) > 256:
            gx1 = min(gx1, gx0 + 15)
            gy1 = min(gy1, gy0 + 15)
        for gx in range(gx0, gx1 + 1):
            for gy in range(gy0, gy1 + 1):
                grid[(gx, gy)].append(idx)

    tested = set()
    inter_pairs = 0
    intra_pairs = 0
    samples = []
    truncated = False
    pair_tests = 0

    for bucket in grid.values():
        blen = len(bucket)
        if blen < 2:
            continue
        for i in range(blen):
            a = bucket[i]
            ba = bboxes[a]
            for j in range(i + 1, blen):
                b = bucket[j]
                key = (a, b) if a < b else (b, a)
                if key in tested:
                    continue
                tested.add(key)
                bb = bboxes[b]
                if ba[2] <= bb[0] or bb[2] <= ba[0] or ba[3] <= bb[1] or bb[3] <= ba[1]:
                    continue
                pair_tests += 1
                if pair_tests > max_pair_tests:
                    truncated = True
                    break
                if sat_tris_overlap_2d(shrunk[a], shrunk[b]):
                    ia, ib = tri_islands[a], tri_islands[b]
                    if ia == ib:
                        intra_pairs += 1
                        kind = "intra_island"
                    else:
                        inter_pairs += 1
                        kind = "inter_island"
                    if len(samples) < 6:
                        samples.append({"kind": kind, "islands": [ia, ib], "tris": [a, b]})
            if truncated:
                break
        if truncated:
            break

    return {
        "inter_island_pairs": inter_pairs,
        "intra_island_pairs": intra_pairs,
        "truncated": truncated,
        "samples": samples,
    }


def triangle_stretch_metrics(p0, p1, p2, u0, u1, u2, uv_scale_mm):
    """Compute exact 2x2 Jacobian singular values mapping 3D mm tri -> 2D mm pattern."""
    e1 = p1 - p0
    e2 = p2 - p0
    x1 = e1.length
    if x1 <= 1e-9:
        return None
    x_hat = e1 / x1
    x2 = e2.dot(x_hat)
    perp = e2 - x_hat * x2
    y2 = perp.length
    if y2 <= 1e-9:
        return None

    # Physical 2D UV edge vectors in mm.
    d1x = (u1[0] - u0[0]) * uv_scale_mm
    d1y = (u1[1] - u0[1]) * uv_scale_mm
    d2x = (u2[0] - u0[0]) * uv_scale_mm
    d2y = (u2[1] - u0[1]) * uv_scale_mm

    # Jacobian J = [[a, b], [c, d]] where J * [x1, 0]^T = d1 and J * [x2, y2]^T = d2.
    a = d1x / x1
    c = d1y / x1
    b = (d2x - a * x2) / y2
    d = (d2y - c * x2) / y2

    E = a * a + c * c
    G = b * b + d * d
    F = a * b + c * d
    tr = E + G
    disc = math.sqrt(max(0.0, (E - G) * (E - G) + 4.0 * F * F))
    s1 = math.sqrt(max(0.0, 0.5 * (tr + disc)))
    s2 = math.sqrt(max(0.0, 0.5 * (tr - disc)))

    area_stretch_pct = abs(s1 * s2 - 1.0) * 100.0
    angle_stretch_pct = ((s1 / s2) - 1.0) * 100.0 if s2 > 1e-9 else 999.0
    linear_stretch_pct = max(abs(s1 - 1.0), abs(s2 - 1.0)) * 100.0
    return area_stretch_pct, angle_stretch_pct, linear_stretch_pct


def measure_pattern_object(obj, graph, args, mm_per_bu):
    """Run read-only 3D-to-2D pattern checks on one mesh object."""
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
            return result

        # Transform vertices to world millimeters for physical pattern sizing.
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
        size_mm = [high[i] - low[i] for i in range(3)]
        result["dimensions"] = {
            "bbox_mm": [round(x, 2) for x in size_mm],
            "bbox_cm": [round(x / 10.0, 2) for x in size_mm],
            "surface_area_cm2": round(sum(f.calc_area() for f in bm.faces) / 100.0, 2),
        }

        # Check UV layer presence.
        if args.uv_layer:
            uv_layer = bm.loops.layers.uv.get(args.uv_layer)
        else:
            uv_layer = bm.loops.layers.uv.active

        if uv_layer is None:
            result["status"] = "fail"
            result["fail_reasons"].append(
                f"missing_uv_layer({args.uv_layer})" if args.uv_layer else "missing_uv_layer"
            )
            return result

        result["uv_layer"] = uv_layer.name

        # --- Open boundary & seam continuity audit ---
        boundary_edges = 0
        multi_face_edges = 0
        inconsistent_winding_edges = 0
        marked_seam_edges = 0
        uv_split_edges = 0
        unsplit_marked_seams = 0
        unmarked_uv_splits = 0
        seam_degree = Counter()
        boundary_verts = set()

        for e in bm.edges:
            nf = len(e.link_faces)
            if nf == 1:
                boundary_edges += 1
                boundary_verts.add(e.verts[0].index)
                boundary_verts.add(e.verts[1].index)
            elif nf > 2:
                multi_face_edges += 1
            elif nf == 2:
                if not e.is_contiguous:
                    inconsistent_winding_edges += 1
                is_split = not edge_uv_continuous(e, uv_layer)
                if is_split:
                    uv_split_edges += 1
                if e.seam:
                    marked_seam_edges += 1
                    seam_degree[e.verts[0].index] += 1
                    seam_degree[e.verts[1].index] += 1
                    if not is_split:
                        unsplit_marked_seams += 1
                elif is_split:
                    unmarked_uv_splits += 1

        # Vertices where a marked seam terminates inside the surface (dart tips or partial cuts).
        dart_or_partial_endpoints = sum(
            1 for vidx, deg in seam_degree.items() if deg == 1 and vidx not in boundary_verts
        )

        result["seams_and_boundaries"] = {
            "mesh_boundary_edges": boundary_edges,
            "multi_face_edges": multi_face_edges,
            "inconsistent_winding_edges": inconsistent_winding_edges,
            "marked_seam_edges": marked_seam_edges,
            "uv_split_edges": uv_split_edges,
            "unsplit_marked_seams": unsplit_marked_seams,
            "unmarked_uv_splits": unmarked_uv_splits,
            "open_dart_or_partial_seam_endpoints": dart_or_partial_endpoints,
        }

        # --- Partition into UV islands ---
        # Create face custom-data layer BEFORE collecting BMFace references
        # (adding a layer reallocates face blocks and invalidates existing handles).
        island_layer = bm.faces.layers.int.new("ovm_uv_island")
        islands = extract_uv_islands(bm, uv_layer)
        for iid, faces in enumerate(islands):
            for f in faces:
                f[island_layer] = iid

        # Triangulate copy preserving UVs and island IDs.
        bm_tri = bm.copy()
        bmesh.ops.triangulate(
            bm_tri,
            faces=bm_tri.faces[:],
            quad_method="BEAUTY",
            ngon_method="BEAUTY",
        )
        tri_uv_layer = bm_tri.loops.layers.uv.get(uv_layer.name)
        tri_island_layer = bm_tri.faces.layers.int.get("ovm_uv_island")

        tri_uvs = []
        tri_islands = []
        tri_p3 = []
        tri_area3d = []
        tri_area2d_signed = []

        isl_area3d = defaultdict(float)
        isl_area2d_abs = defaultdict(float)
        isl_pos_tris = Counter()
        isl_neg_tris = Counter()
        isl_zero_tris = Counter()
        isl_uv_min = {}
        isl_uv_max = {}

        for f in bm_tri.faces:
            iid = f[tri_island_layer]
            loops = f.loops
            p0, p1, p2 = loops[0].vert.co.copy(), loops[1].vert.co.copy(), loops[2].vert.co.copy()
            u0 = (float(loops[0][tri_uv_layer].uv.x), float(loops[0][tri_uv_layer].uv.y))
            u1 = (float(loops[1][tri_uv_layer].uv.x), float(loops[1][tri_uv_layer].uv.y))
            u2 = (float(loops[2][tri_uv_layer].uv.x), float(loops[2][tri_uv_layer].uv.y))

            a3 = 0.5 * (p1 - p0).cross(p2 - p0).length
            a2_signed = 0.5 * ((u1[0] - u0[0]) * (u2[1] - u0[1]) - (u1[1] - u0[1]) * (u2[0] - u0[0]))

            tri_p3.append((p0, p1, p2))
            tri_uvs.append((u0, u1, u2))
            tri_islands.append(iid)
            tri_area3d.append(a3)
            tri_area2d_signed.append(a2_signed)

            isl_area3d[iid] += a3
            isl_area2d_abs[iid] += abs(a2_signed)
            if abs(a2_signed) <= 1e-12:
                isl_zero_tris[iid] += 1
            elif a2_signed > 0.0:
                isl_pos_tris[iid] += 1
            else:
                isl_neg_tris[iid] += 1

            for u in (u0, u1, u2):
                if iid not in isl_uv_min:
                    isl_uv_min[iid] = [u[0], u[1]]
                    isl_uv_max[iid] = [u[0], u[1]]
                else:
                    isl_uv_min[iid][0] = min(isl_uv_min[iid][0], u[0])
                    isl_uv_min[iid][1] = min(isl_uv_min[iid][1], u[1])
                    isl_uv_max[iid][0] = max(isl_uv_max[iid][0], u[0])
                    isl_uv_max[iid][1] = max(isl_uv_max[iid][1], u[1])

        total_a3 = sum(tri_area3d)
        total_a2 = sum(abs(x) for x in tri_area2d_signed)
        global_uv_scale = math.sqrt(total_a3 / total_a2) if total_a2 > 1e-12 else 0.0

        # Compute per-island scale & intrinsic triangle stretch (relative to island scale
        # so curvature stretch needing darts is cleanly separated from island scale drift).
        isl_scales = {}
        for iid in range(len(islands)):
            a2 = isl_area2d_abs[iid]
            a3 = isl_area3d[iid]
            isl_scales[iid] = math.sqrt(a3 / a2) if a2 > 1e-12 else 0.0

        isl_area_stretches = defaultdict(list)
        isl_angle_stretches = defaultdict(list)
        isl_warn_area = defaultdict(float)
        isl_fail_area = defaultdict(float)

        all_area_stretches = []
        all_angle_stretches = []
        total_warn_area = 0.0
        total_fail_area = 0.0

        for tidx in range(len(tri_p3)):
            iid = tri_islands[tidx]
            scale_mm = isl_scales[iid]
            a3 = tri_area3d[tidx]
            if scale_mm <= 1e-12 or a3 <= 1e-9:
                continue
            p0, p1, p2 = tri_p3[tidx]
            u0, u1, u2 = tri_uvs[tidx]
            metrics = triangle_stretch_metrics(p0, p1, p2, u0, u1, u2, scale_mm)
            if metrics is None:
                continue
            a_st, ang_st, _lin_st = metrics
            worst = max(a_st, ang_st)
            isl_area_stretches[iid].append(a_st)
            isl_angle_stretches[iid].append(ang_st)
            all_area_stretches.append(a_st)
            all_angle_stretches.append(ang_st)
            if worst > args.stretch_warn_pct:
                isl_warn_area[iid] += a3
                total_warn_area += a3
            if worst > args.stretch_fail_pct:
                isl_fail_area[iid] += a3
                total_fail_area += a3

        island_reports = []
        dart_islands = []
        mirrored_islands = []
        mixed_winding_islands = []
        scale_mismatch_islands = []

        for iid in range(len(islands)):
            a3 = isl_area3d[iid]
            pos = isl_pos_tris[iid]
            neg = isl_neg_tris[iid]
            zero = isl_zero_tris[iid]
            if pos > 0 and neg > 0:
                winding = "mixed_self_folded"
                mixed_winding_islands.append(iid)
            elif neg > 0:
                winding = "mirrored_negative"
                mirrored_islands.append(iid)
            elif pos > 0:
                winding = "positive"
            else:
                winding = "degenerate_zero"

            sc = isl_scales[iid]
            drift_pct = (
                abs(sc / global_uv_scale - 1.0) * 100.0
                if global_uv_scale > 1e-12 and sc > 1e-12
                else 0.0
            )
            if drift_pct > args.scale_drift_pct:
                scale_mismatch_islands.append(iid)

            ast_list = sorted(isl_area_stretches[iid])
            ang_list = sorted(isl_angle_stretches[iid])
            p95_area = ast_list[int(0.95 * (len(ast_list) - 1))] if ast_list else 0.0
            max_area = ast_list[-1] if ast_list else 0.0
            p95_ang = ang_list[int(0.95 * (len(ang_list) - 1))] if ang_list else 0.0
            max_ang = ang_list[-1] if ang_list else 0.0

            pct_warn = (100.0 * isl_warn_area[iid] / a3) if a3 > 1e-9 else 0.0
            pct_fail = (100.0 * isl_fail_area[iid] / a3) if a3 > 1e-9 else 0.0
            needs_dart = pct_fail > args.max_fail_area_pct
            if needs_dart:
                dart_islands.append(iid)

            uv_mn = isl_uv_min.get(iid, [0.0, 0.0])
            uv_mx = isl_uv_max.get(iid, [0.0, 0.0])
            w_cm = (uv_mx[0] - uv_mn[0]) * sc / 10.0
            h_cm = (uv_mx[1] - uv_mn[1]) * sc / 10.0

            island_reports.append({
                "island_id": iid,
                "faces": len(islands[iid]),
                "area_cm2": round(a3 / 100.0, 2),
                "est_pattern_cm": [round(w_cm, 2), round(h_cm, 2)],
                "winding": winding,
                "zero_uv_tris": zero,
                "scale_drift_pct": round(drift_pct, 2),
                "p95_area_stretch_pct": round(p95_area, 2),
                "max_area_stretch_pct": round(max_area, 2),
                "p95_angle_stretch_pct": round(p95_ang, 2),
                "max_angle_stretch_pct": round(max_ang, 2),
                "area_over_warn_pct": round(pct_warn, 2),
                "area_over_fail_pct": round(pct_fail, 2),
                "needs_dart": needs_dart,
            })

        # --- 2D UV Overlap Check ---
        overlaps = detect_uv_overlaps(tri_uvs, tri_islands, max_pair_tests=args.max_overlap_tests)

        all_area_stretches.sort()
        all_angle_stretches.sort()
        total_zero_tris = sum(isl_zero_tris.values())
        total_neg_tris = sum(isl_neg_tris.values())
        warn_area_pct = (100.0 * total_warn_area / total_a3) if total_a3 > 1e-9 else 0.0
        fail_area_pct = (100.0 * total_fail_area / total_a3) if total_a3 > 1e-9 else 0.0

        result["uv_summary"] = {
            "island_count": len(islands),
            "global_mm_per_uv_unit": round(global_uv_scale, 3),
            "zero_uv_area_tris": total_zero_tris,
            "flipped_uv_tris": total_neg_tris,
            "mirrored_islands": mirrored_islands,
            "mixed_winding_islands": mixed_winding_islands,
            "scale_mismatch_islands": scale_mismatch_islands,
            "dart_recommended_islands": dart_islands,
            "p95_area_stretch_pct": round(
                all_area_stretches[int(0.95 * (len(all_area_stretches) - 1))], 2
            ) if all_area_stretches else 0.0,
            "max_area_stretch_pct": round(all_area_stretches[-1], 2) if all_area_stretches else 0.0,
            "p95_angle_stretch_pct": round(
                all_angle_stretches[int(0.95 * (len(all_angle_stretches) - 1))], 2
            ) if all_angle_stretches else 0.0,
            "max_angle_stretch_pct": round(all_angle_stretches[-1], 2) if all_angle_stretches else 0.0,
            "surface_area_over_warn_pct": round(warn_area_pct, 2),
            "surface_area_over_fail_pct": round(fail_area_pct, 2),
            "overlaps": overlaps,
        }
        result["islands"] = island_reports

        # --- Determine 3-state status (fail > degraded > pass) ---
        fail_reasons = result["fail_reasons"]
        degraded_reasons = result["degraded_reasons"]

        if multi_face_edges > 0:
            fail_reasons.append(f"nonmanifold_multi_face_edges={multi_face_edges}")
        if total_zero_tris > 0:
            fail_reasons.append(f"collapsed_zero_uv_tris={total_zero_tris}")
        if mixed_winding_islands:
            fail_reasons.append(f"self_folded_mixed_winding_islands={mixed_winding_islands[:5]}")
        if overlaps["inter_island_pairs"] > 0:
            fail_reasons.append(f"overlapping_uv_islands_pairs={overlaps['inter_island_pairs']}")
        if overlaps["intra_island_pairs"] > 0:
            fail_reasons.append(f"self_overlapping_island_pairs={overlaps['intra_island_pairs']}")
        if dart_islands or fail_area_pct > args.max_fail_area_pct:
            fail_reasons.append(
                f"high_stretch_over_{args.stretch_fail_pct}%_needs_darts(area={fail_area_pct:.1f}%,islands={dart_islands[:5]})"
            )

        if warn_area_pct > args.max_warn_area_pct and not dart_islands:
            degraded_reasons.append(
                f"moderate_stretch_over_{args.stretch_warn_pct}%(area={warn_area_pct:.1f}%)"
            )
        if mirrored_islands:
            degraded_reasons.append(f"mirrored_uv_islands_check_nap={mirrored_islands[:5]}")
        if scale_mismatch_islands:
            degraded_reasons.append(
                f"island_scale_drift_over_{args.scale_drift_pct}%(islands={scale_mismatch_islands[:5]})"
            )
        if unsplit_marked_seams > 0:
            degraded_reasons.append(f"unsplit_marked_seams_reunwrap={unsplit_marked_seams}")
        if unmarked_uv_splits > 0:
            degraded_reasons.append(f"unmarked_uv_split_edges={unmarked_uv_splits}")
        if inconsistent_winding_edges > 0:
            degraded_reasons.append(f"inconsistent_3d_winding_edges={inconsistent_winding_edges}")
        if result["negative_scale_determinant"]:
            degraded_reasons.append("negative_scale_transform_apply_scale")
        if overlaps["truncated"]:
            degraded_reasons.append("uv_overlap_check_truncated")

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
    """Print strictly <=10 lines summarizing the 3D->2D pattern audit."""
    lines = []
    u = report["unit_settings"]
    lines.append(
        f"PATTERN_AUDIT [{report['status'].upper()}] file={report['file']} "
        f"scale_length={u['scale_length']:.6g} objects={len(report['objects'])}"
    )

    objs = report["objects"]
    max_obj_lines = 7 if out_path else 8
    for row in objs[:max_obj_lines]:
        name = row["object"]
        st = row["status"].upper()
        if "skipped" in row:
            lines.append(f"  [{st}] {name}: SKIP {row['skipped']}")
            continue
        if "uv_summary" not in row:
            lines.append(f"  [{st}] {name}: {', '.join(row['fail_reasons'])}")
            continue
        dim = row["dimensions"]
        sz = dim["bbox_cm"]
        uv = row["uv_summary"]
        ov = uv["overlaps"]
        reasons = row["fail_reasons"] + row["degraded_reasons"]
        note = (" | " + "; ".join(reasons[:3])) if reasons else ""
        lines.append(
            f"  [{st}] {name}: {sz[0]:.1f}x{sz[1]:.1f}x{sz[2]:.1f}cm "
            f"area={dim['surface_area_cm2']:.1f}cm2 islands={uv['island_count']} "
            f"p95_st={uv['p95_area_stretch_pct']:.1f}%/{uv['p95_angle_stretch_pct']:.1f}% "
            f"ovlp={ov['inter_island_pairs']}+{ov['intra_island_pairs']}{note}"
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
    parser.add_argument("--uv-layer", type=str, help="Specific UV layer name (defaults to active UV).")
    parser.add_argument("--stretch-warn-pct", type=float, default=5.0, help="Warn stretch threshold %% (default 5.0).")
    parser.add_argument("--stretch-fail-pct", type=float, default=8.0, help="Dart-required stretch threshold %% (default 8.0).")
    parser.add_argument("--max-warn-area-pct", type=float, default=5.0, help="Surface area %% over warn threshold before degrading (default 5.0).")
    parser.add_argument("--max-fail-area-pct", type=float, default=5.0, help="Surface area %% over fail threshold flagging dart need (default 5.0).")
    parser.add_argument("--scale-drift-pct", type=float, default=5.0, help="Per-island UV scale drift warning threshold %% (default 5.0).")
    parser.add_argument("--max-overlap-tests", type=int, default=250000, help="Cap on 2D SAT pair tests.")
    parser.add_argument("--strict-exit", action="store_true", help="Exit with code 1 if overall status is fail.")
    args = parser.parse_args(argv)

    if args.stretch_warn_pct <= 0 or args.stretch_fail_pct <= 0:
        raise ValueError("stretch thresholds must be positive")
    if args.stretch_warn_pct > args.stretch_fail_pct:
        raise ValueError("--stretch-warn-pct cannot exceed --stretch-fail-pct")

    ctx = bpy.context
    unit = ctx.scene.unit_settings
    scale_length = float(unit.scale_length)
    mm_per_bu = scale_length * 1000.0

    meshes = {o.name: o for o in ctx.view_layer.objects if o.type == "MESH"}
    names = sorted(set(args.object) if args.object else meshes)
    missing = set(names) - meshes.keys()
    if not names or missing:
        raise ValueError(f"No matching mesh in current view layer: {sorted(missing)}")

    graph = ctx.evaluated_depsgraph_get()
    rows = [measure_pattern_object(meshes[name], graph, args, mm_per_bu) for name in names]

    if any(r["status"] == "fail" for r in rows):
        overall = "fail"
    elif any(r["status"] == "degraded" for r in rows):
        overall = "degraded"
    else:
        overall = "pass"

    report = {
        "auditor": "check_pattern_mesh",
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
        },
        "thresholds": {
            "stretch_warn_pct": args.stretch_warn_pct,
            "stretch_fail_pct": args.stretch_fail_pct,
            "max_warn_area_pct": args.max_warn_area_pct,
            "max_fail_area_pct": args.max_fail_area_pct,
            "scale_drift_pct": args.scale_drift_pct,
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
