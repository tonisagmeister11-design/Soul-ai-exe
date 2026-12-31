"""Dedicated hard-surface & multi-part assembly auditor for Blender 4.x / 5.x.

Unlike organic quad-topology checkers, this script does NOT false-alarm on legal
planar boolean N-gons or triangles. It audits real hard-surface defects:
  - Transform & scale sanity (non-finite coords, negative/non-uniform scale)
  - Per-shell watertightness & world normal orientation (exempting nested hollow cavities)
  - Same-island vs cross-island BVH interpenetration (with triangle budget guard)
  - Buried interior faces & duplicate coincident faces
  - Broken custom/sharp normals & invalid modifier ordering/targets
  - Rule-table pairwise assembly clearance (min_mm vs allow_overlap / hidden_ok)

Outputs strict three-state JSON (``pass`` / ``fail`` / ``degraded``) via ``--out``
and a compact <= 10-line stdout summary.
"""

from __future__ import annotations

import argparse
from collections import Counter
import fnmatch
import json
import math
from pathlib import Path
import sys
from typing import Sequence

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


# Deterministic slightly tilted ray directions to avoid grazing axis-aligned edges.
_PARITY_DIRS = (
    Vector((1.0, 0.137, 0.091)).normalized(),
    Vector((0.083, 1.0, 0.149)).normalized(),
    Vector((0.117, 0.071, 1.0)).normalized(),
)


# ---------------------------------------------------------------------------
# Geometry & BVH Primitives (Clean-Room World-Space Math)
# ---------------------------------------------------------------------------


def _eval_world_bmesh(obj, depsgraph):
    """Return an isolated evaluated BMesh transformed into world space, plus mesh flags."""
    ev = obj.evaluated_get(depsgraph)
    me = ev.to_mesh()
    if me is None:
        return None, None

    mw = ev.matrix_world.copy()
    det = mw.determinant()
    sharp_attr = me.attributes.get("sharp_edge")
    sharp_edges = sum(1 for d in sharp_attr.data if d.value) if sharp_attr else 0
    smooth_polys = sum(1 for p in me.polygons if p.use_smooth)

    # Inspect corner/loop normals for NaN/zero vectors before clearing evaluated mesh.
    bad_normals = 0
    corner_normals = getattr(me, "corner_normals", None)
    if corner_normals is not None:
        for cn in corner_normals:
            v = cn.vector
            if not (math.isfinite(v.x) and math.isfinite(v.y) and math.isfinite(v.z)) or v.length < 1e-4:
                bad_normals += 1

    meta = {
        "has_custom_normals": bool(me.has_custom_normals),
        "sharp_edges": sharp_edges,
        "smooth_polys": smooth_polys,
        "total_polys": len(me.polygons),
        "bad_corner_normals": bad_normals,
        "world_det": float(det),
        "scale": [float(s) for s in ev.scale],
    }

    bm = bmesh.new()
    try:
        bm.from_mesh(me)
        bm.transform(mw)
        bm.normal_update()
    finally:
        ev.to_mesh_clear()

    return bm, meta


def _face_islands(bm) -> list[list]:
    """Partition BMesh faces into edge-connected islands (shells)."""
    for f in bm.faces:
        f.tag = False
    for e in bm.edges:
        e.tag = False

    islands = []
    for seed in bm.faces:
        if seed.tag:
            continue
        comp = []
        seed.tag = True
        stack = [seed]
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.edges:
                if e.tag:
                    continue
                e.tag = True
                for other in e.link_faces:
                    if not other.tag:
                        other.tag = True
                        stack.append(other)
        islands.append(comp)
    return islands


def _triangulate_faces_to_arrays(faces) -> tuple[list[Vector], list[tuple[int, int, int]], list[set[int]]]:
    """Build triangulated world vertex/index arrays from a subset of BMesh faces."""
    tmp = bmesh.new()
    try:
        vmap = {}
        orig_idx = {}
        for f in faces:
            vs = []
            for v in f.verts:
                nv = vmap.get(v.index)
                if nv is None:
                    nv = tmp.verts.new(v.co)
                    vmap[v.index] = nv
                    orig_idx[nv] = v.index
                vs.append(nv)
            try:
                tmp.faces.new(vs)
            except ValueError:
                pass
        if len(tmp.faces) == 0:
            return [], [], []
        bmesh.ops.triangulate(tmp, faces=tmp.faces[:])
        tmp.verts.ensure_lookup_table()
        verts = [v.co.copy() for v in tmp.verts]
        tris = []
        tri_orig_verts = []
        for f in tmp.faces:
            if len(f.verts) == 3:
                tris.append((f.verts[0].index, f.verts[1].index, f.verts[2].index))
                tri_orig_verts.append({orig_idx[v] for v in f.verts})
        return verts, tris, tri_orig_verts
    finally:
        tmp.free()


def _signed_volume_from_tris(verts: Sequence[Vector], tris: Sequence[tuple[int, int, int]]) -> float:
    vol6 = 0.0
    for i0, i1, i2 in tris:
        vol6 += verts[i0].dot(verts[i1].cross(verts[i2]))
    return vol6 / 6.0


def _ray_hit_count(tree: BVHTree, origin: Vector, direction: Vector, eps: float = 1e-5, max_steps: int = 128) -> int:
    """Count total ray intersections along a half-line for robust point-in-solid parity."""
    hits = 0
    pos = origin + direction * eps
    for _ in range(max_steps):
        loc, _nrm, idx, _dist = tree.ray_cast(pos, direction)
        if idx is None:
            break
        hits += 1
        pos = loc + direction * eps
    return hits


def _point_inside_tree(tree: BVHTree, point: Vector) -> bool:
    """3-axis majority-vote odd-parity containment test against a closed-shell BVHTree."""
    inside_votes = 0
    for d in _PARITY_DIRS:
        if (_ray_hit_count(tree, point, d) % 2) == 1:
            inside_votes += 1
    return inside_votes >= 2


def _segment_pierces_triangle(p0: Vector, p1: Vector, a: Vector, b: Vector, c: Vector, eps: float = 1e-6) -> bool:
    """Return True if open segment (p0, p1) strictly pierces the interior of triangle (a, b, c)."""
    seg = p1 - p0
    e1 = b - a
    e2 = c - a
    h = seg.cross(e2)
    det = e1.dot(h)
    if abs(det) < 1e-12:
        return False
    inv_det = 1.0 / det
    s = p0 - a
    u = inv_det * s.dot(h)
    if u < eps or u > 1.0 - eps:
        return False
    q = s.cross(e1)
    v = inv_det * seg.dot(q)
    if v < eps or u + v > 1.0 - eps:
        return False
    t = inv_det * e2.dot(q)
    return eps < t < 1.0 - eps


def _tris_strictly_intersect(t1: tuple[Vector, Vector, Vector], t2: tuple[Vector, Vector, Vector], eps: float = 1e-5) -> bool:
    """Verify real 3D triangle interpenetration (filters grazing edge/vertex touches)."""
    a0, a1, a2 = t1
    b0, b1, b2 = t2
    for u, v in ((a0, a1), (a1, a2), (a2, a0)):
        if _segment_pierces_triangle(u, v, b0, b1, b2, eps=eps):
            return True
    for u, v in ((b0, b1), (b1, b2), (b2, b0)):
        if _segment_pierces_triangle(u, v, a0, a1, a2, eps=eps):
            return True
    return False


# ---------------------------------------------------------------------------
# Per-Object Hard-Surface Audit
# ---------------------------------------------------------------------------


def _audit_modifiers_and_normals(obj, meta: dict) -> tuple[list[str], list[str]]:
    """Inspect modifier stack sanity, missing targets, and normal/smoothing pitfalls."""
    failures = []
    warnings = []
    enabled = [m for m in obj.modifiers if m.show_viewport]

    sba_idx = None
    wn_idx = None
    has_solidify = False
    for idx, m in enumerate(enabled):
        if m.type == "SOLIDIFY":
            has_solidify = True
        elif m.type == "BOOLEAN":
            if m.operand_type == "OBJECT" and m.object is None:
                failures.append(f"modifier '{m.name}' (BOOLEAN) has no target object")
            elif m.operand_type == "COLLECTION" and m.collection is None:
                failures.append(f"modifier '{m.name}' (BOOLEAN) has no target collection")
        elif m.type == "SHRINKWRAP" and m.target is None:
            failures.append(f"modifier '{m.name}' (SHRINKWRAP) has no target")
        elif m.type == "LATTICE" and m.object is None:
            failures.append(f"modifier '{m.name}' (LATTICE) has no lattice object")
        elif m.type == "DATA_TRANSFER":
            if m.object is None:
                failures.append(f"modifier '{m.name}' (DATA_TRANSFER) has no source object")
            elif m.use_loop_data and "CUSTOM_NORMAL" in m.data_types_loops and has_solidify and not m.vertex_group:
                warnings.append(
                    f"modifier '{m.name}' transfers CUSTOM_NORMAL without vertex_group mask after Solidify "
                    "(may smear rim/bevel highlights)"
                )
        elif m.type == "NODES" and m.node_group and "smooth by angle" in m.node_group.name.lower():
            sba_idx = idx
        elif m.type == "WEIGHTED_NORMAL":
            wn_idx = idx
            if not m.keep_sharp:
                warnings.append(f"modifier '{m.name}' has keep_sharp=False")

    if wn_idx is not None:
        if sba_idx is not None and wn_idx < sba_idx:
            warnings.append("WEIGHTED_NORMAL precedes Smooth by Angle; place WeightedNormal AFTER Smooth by Angle")
        if meta["total_polys"] > 0 and meta["smooth_polys"] == 0:
            warnings.append("WEIGHTED_NORMAL active on mesh with 0 smooth-shaded faces")

    if meta["bad_corner_normals"] > 0:
        failures.append(f"detected {meta['bad_corner_normals']} non-finite or zero-length corner normals")

    return failures, warnings


def audit_object(
    obj,
    depsgraph,
    *,
    max_tris: int = 120_000,
    min_island_verts: int = 0,
    max_ngon_bend_deg: float = 10.0,
    require_manifold: bool = False,
) -> dict:
    """Run all hard-surface geometric, normal, shell, and self-intersection checks on one mesh."""
    row = {
        "object": obj.name,
        "status": "pass",
        "failures": [],
        "degraded_reasons": [],
        "warnings": [],
        "topology": {},
        "shells": {},
        "intersections": {},
        "buried_faces": 0,
        "normals": {},
        "transform": {},
    }

    if obj.data is None or obj.data.is_editmode:
        row["status"] = "degraded"
        row["degraded_reasons"].append("object is in Edit Mode or missing mesh data")
        return row
    if not obj.visible_get():
        row["status"] = "degraded"
        row["degraded_reasons"].append("object hidden in current view layer")
        return row

    bm, meta = _eval_world_bmesh(obj, depsgraph)
    if bm is None or meta is None:
        row["status"] = "degraded"
        row["degraded_reasons"].append("no evaluated mesh")
        return row

    try:
        # 1. Transform & finite coordinate checks.
        non_finite = 0
        for v in bm.verts:
            if not (math.isfinite(v.co.x) and math.isfinite(v.co.y) and math.isfinite(v.co.z)):
                non_finite += 1
        sx, sy, sz = (abs(x) for x in meta["scale"])
        min_s = min(sx, sy, sz)
        max_s = max(sx, sy, sz)
        scale_ratio = (max_s / min_s) if min_s > 1e-12 else math.inf
        row["transform"] = {
            "scale": [round(x, 6) for x in meta["scale"]],
            "world_det_positive": meta["world_det"] > 0.0,
            "scale_anisotropy": round(scale_ratio, 4) if math.isfinite(scale_ratio) else None,
        }
        if non_finite > 0:
            row["failures"].append(f"non_finite_vertices={non_finite}")
        if meta["world_det"] < 0.0:
            row["failures"].append("negative world transform determinant (unapplied negative scale flips normals)")
        elif not math.isfinite(scale_ratio) or scale_ratio > 1.05:
            row["warnings"].append(f"non-uniform object scale (ratio={scale_ratio:.2f}) can skew bevels/normals")

        if len(bm.faces) == 0:
            row["failures"].append("empty evaluated mesh (0 faces)")
            row["status"] = "fail"
            return row

        # 2. Neutral topology telemetry (legal flat boolean N-gons do NOT fail!).
        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        shape = Counter()
        nonplanar_ngons = 0
        duplicate_face_sets = 0
        seen_face_keys = set()
        for f in bm.faces:
            n = len(f.verts)
            shape["tri" if n == 3 else "quad" if n == 4 else "ngon"] += 1
            key = tuple(sorted(v.index for v in f.verts))
            if key in seen_face_keys:
                duplicate_face_sets += 1
            seen_face_keys.add(key)
            if n > 4 and f.normal.length > 1e-8:
                # Measure max corner-triangle normal tilt on curved N-gons.
                c = f.calc_center_median()
                max_tilt = 0.0
                vs = [v.co for v in f.verts]
                for i in range(n):
                    tn = (vs[i] - c).cross(vs[(i + 1) % n] - c)
                    if tn.length > 1e-10:
                        dot = max(-1.0, min(1.0, tn.normalized().dot(f.normal)))
                        max_tilt = max(max_tilt, math.degrees(math.acos(dot)))
                if max_tilt > max_ngon_bend_deg:
                    nonplanar_ngons += 1

        wire_edges = sum(1 for e in bm.edges if len(e.link_faces) == 0)
        boundary_edges = sum(1 for e in bm.edges if len(e.link_faces) == 1)
        multi_face_edges = sum(1 for e in bm.edges if len(e.link_faces) > 2)
        inconsistent_edges = sum(1 for e in bm.edges if len(e.link_faces) == 2 and not e.is_contiguous)

        row["topology"] = {
            "verts": len(bm.verts),
            "edges": len(bm.edges),
            "faces": len(bm.faces),
            "tri": shape["tri"],
            "quad": shape["quad"],
            "ngon": shape["ngon"],
            "nonplanar_ngons": nonplanar_ngons,
            "wire_edges": wire_edges,
            "boundary_edges": boundary_edges,
            "multi_face_edges": multi_face_edges,
            "inconsistent_winding_edges": inconsistent_edges,
            "duplicate_face_sets": duplicate_face_sets,
        }
        if multi_face_edges > 0:
            row["failures"].append(f"multi_face_nonmanifold_edges={multi_face_edges}")
        if inconsistent_edges > 0:
            row["failures"].append(f"inconsistent_winding_edges={inconsistent_edges}")
        if duplicate_face_sets > 0:
            row["failures"].append(f"duplicate_face_sets={duplicate_face_sets}")
        if require_manifold and boundary_edges > 0:
            row["failures"].append(f"open_boundary_edges={boundary_edges} (require_manifold=True)")
        if nonplanar_ngons > 0:
            row["warnings"].append(f"curved_nonplanar_ngons={nonplanar_ngons} (>{max_ngon_bend_deg} deg)")

        # 3. Per-shell watertightness & world normal orientation with nested-cavity exemption.
        islands = _face_islands(bm)
        island_vert_counts = []
        shell_records = []
        shell_trees: list[tuple[int, BVHTree]] = []

        for isl_id, comp in enumerate(islands):
            comp_verts = {v.index for f in comp for v in f.verts}
            island_vert_counts.append(len(comp_verts))
            comp_edges = {e for f in comp for e in f.edges}
            b_e = sum(1 for e in comp_edges if len(e.link_faces) == 1)
            m_e = sum(1 for e in comp_edges if len(e.link_faces) > 2)
            inc_e = sum(1 for e in comp_edges if len(e.link_faces) == 2 and not e.is_contiguous)
            is_closed = (b_e == 0 and m_e == 0 and inc_e == 0)

            s_verts, s_tris, _ = _triangulate_faces_to_arrays(comp)
            vol = _signed_volume_from_tris(s_verts, s_tris) if (is_closed and s_tris) else 0.0
            sample_pt = comp[0].calc_center_median().copy()
            shell_records.append(
                {
                    "island_id": isl_id,
                    "faces": len(comp),
                    "verts": len(comp_verts),
                    "closed": is_closed,
                    "signed_volume": vol,
                    "sample_pt": sample_pt,
                    "s_verts": s_verts,
                    "s_tris": s_tris,
                }
            )
            if is_closed and s_tris:
                shell_trees.append((isl_id, BVHTree.FromPolygons(s_verts, s_tris)))

        flipped_shells = []
        nested_cavities = []
        open_shells = 0
        for rec in shell_records:
            if not rec["closed"]:
                open_shells += 1
                continue
            if rec["signed_volume"] < -1e-12:
                # Check if this inward shell is a legitimate nested hollow cavity inside another closed shell.
                is_nested = False
                for other_id, other_tree in shell_trees:
                    if other_id == rec["island_id"]:
                        continue
                    if _point_inside_tree(other_tree, rec["sample_pt"]):
                        is_nested = True
                        break
                if is_nested:
                    nested_cavities.append(rec["island_id"])
                else:
                    flipped_shells.append(rec["island_id"])

        row["shells"] = {
            "total_islands": len(islands),
            "closed_shells": len(islands) - open_shells,
            "open_shells": open_shells,
            "flipped_outer_shells": flipped_shells,
            "nested_cavities_exempt": nested_cavities,
        }
        if flipped_shells:
            row["failures"].append(f"flipped_outer_shells={flipped_shells}")

        # 4. Same-island vs Cross-island BVH interpenetration (world space, triangle budget guarded).
        all_verts: list[Vector] = []
        all_tris: list[tuple[int, int, int]] = []
        tri_island: list[int] = []
        tri_orig_verts: list[set[int]] = []
        for rec in shell_records:
            isl_id = rec["island_id"]
            base_offset = len(all_verts)
            # Re-extract with original vertex indices for exact adjacency filtering.
            s_verts, s_tris, s_orig = _triangulate_faces_to_arrays(islands[isl_id])
            all_verts.extend(s_verts)
            for i0, i1, i2 in s_tris:
                all_tris.append((i0 + base_offset, i1 + base_offset, i2 + base_offset))
                tri_island.append(isl_id)
            tri_orig_verts.extend(s_orig)

        if len(all_tris) > max_tris:
            row["degraded_reasons"].append(f"bvh_self_intersection skipped (tris={len(all_tris)} > max_tris={max_tris})")
            row["intersections"] = {"skipped": True, "tris": len(all_tris)}
        else:
            full_tree = BVHTree.FromPolygons(all_verts, all_tris)
            raw_pairs = full_tree.overlap(full_tree)
            same_isl_hits = 0
            cross_isl_hits = 0
            cross_isl_filtered = 0
            seen_pairs = set()
            for ti, tj in raw_pairs:
                if ti >= tj:
                    continue
                if (ti, tj) in seen_pairs:
                    continue
                seen_pairs.add((ti, tj))
                isl_i, isl_j = tri_island[ti], tri_island[tj]
                if isl_i == isl_j and (tri_orig_verts[ti] & tri_orig_verts[tj]):
                    continue
                t1 = (all_verts[all_tris[ti][0]], all_verts[all_tris[ti][1]], all_verts[all_tris[ti][2]])
                t2 = (all_verts[all_tris[tj][0]], all_verts[all_tris[tj][1]], all_verts[all_tris[tj][2]])
                if not _tris_strictly_intersect(t1, t2):
                    continue
                if isl_i == isl_j:
                    same_isl_hits += 1
                else:
                    if min(island_vert_counts[isl_i], island_vert_counts[isl_j]) < min_island_verts:
                        cross_isl_filtered += 1
                    else:
                        cross_isl_hits += 1

            row["intersections"] = {
                "skipped": False,
                "tris": len(all_tris),
                "same_island": same_isl_hits,
                "cross_island": cross_isl_hits,
                "cross_island_filtered_small": cross_isl_filtered,
            }
            if same_isl_hits > 0:
                row["failures"].append(f"same_island_self_intersections={same_isl_hits}")

        # 5. Buried interior faces detection across multiple closed shells in the same object.
        buried = 0
        if len(shell_trees) >= 2 and len(bm.faces) <= max_tris:
            eps = 1e-4
            for rec in shell_records:
                isl_id = rec["island_id"]
                other_trees = [t for oid, t in shell_trees if oid != isl_id]
                if not other_trees:
                    continue
                for f in islands[isl_id]:
                    probe = f.calc_center_median() + f.normal * eps
                    if any(_point_inside_tree(ot, probe) for ot in other_trees):
                        buried += 1
        row["buried_faces"] = buried
        if buried > 0:
            row["warnings"].append(f"buried_faces_inside_other_shells={buried}")

        # 6. Normals & modifier sanity.
        mod_fails, mod_warns = _audit_modifiers_and_normals(obj, meta)
        row["failures"].extend(mod_fails)
        row["warnings"].extend(mod_warns)
        row["normals"] = {
            "has_custom_normals": meta["has_custom_normals"],
            "sharp_edges": meta["sharp_edges"],
            "smooth_polys": meta["smooth_polys"],
            "bad_corner_normals": meta["bad_corner_normals"],
        }

        if row["failures"]:
            row["status"] = "fail"
        elif row["degraded_reasons"]:
            row["status"] = "degraded"
        else:
            row["status"] = "pass"
        return row
    finally:
        bm.free()


# ---------------------------------------------------------------------------
# Rule-Table Pairwise Assembly Clearance Check
# ---------------------------------------------------------------------------


def _build_world_tri_cache(obj, depsgraph):
    """Build triangulated world-space mesh cache + BVHTree for exact clearance checks."""
    bm, meta = _eval_world_bmesh(obj, depsgraph)
    if bm is None or meta is None:
        return None
    try:
        if len(bm.faces) == 0:
            return None
        verts, tris, _ = _triangulate_faces_to_arrays(list(bm.faces))
        if not tris:
            return None
        lo = Vector((min(v.x for v in verts), min(v.y for v in verts), min(v.z for v in verts)))
        hi = Vector((max(v.x for v in verts), max(v.y for v in verts), max(v.z for v in verts)))
        # Sample surface points (vertices + triangle centroids + edge midpoints) for tight distance bounds,
        # plus inward-nudged face centers to detect coplanar-flush volumetric clashes without false-alarming on contact.
        samples = list(verts)
        inward_probes = []
        for i0, i1, i2 in tris:
            a, b, c = verts[i0], verts[i1], verts[i2]
            center = (a + b + c) / 3.0
            samples.append(center)
            samples.append((a + b) * 0.5)
            samples.append((b + c) * 0.5)
            samples.append((c + a) * 0.5)
            n = (b - a).cross(c - a)
            if n.length > 1e-12:
                inward_probes.append(center - n.normalized() * 1e-5)
        closed = all(len(e.link_faces) == 2 and e.is_contiguous for e in bm.edges)
        tree = BVHTree.FromPolygons(verts, tris)
        return {
            "name": obj.name,
            "verts": verts,
            "tris": tris,
            "samples": samples,
            "inward_probes": inward_probes,
            "lo": lo,
            "hi": hi,
            "closed": closed,
            "tree": tree,
        }
    finally:
        bm.free()


def _exact_surface_distance_m(ca: dict, cb: dict) -> float:
    """Compute bidirectional minimum surface distance (meters) between two mesh caches."""
    best = math.inf
    tree_b = cb["tree"]
    for p in ca["samples"]:
        _loc, _nrm, idx, dist = tree_b.find_nearest(p)
        if idx is not None and dist < best:
            best = dist
            if best <= 1e-7:
                return 0.0
    tree_a = ca["tree"]
    for p in cb["samples"]:
        _loc, _nrm, idx, dist = tree_a.find_nearest(p)
        if idx is not None and dist < best:
            best = dist
            if best <= 1e-7:
                return 0.0
    return best


def _pair_strict_overlap(ca: dict, cb: dict) -> bool:
    """Confirm genuine 3D mesh/volumetric overlap beyond loose AABB overlap or flush contact."""
    # 1. Direct triangle-interior piercing test.
    raw = ca["tree"].overlap(cb["tree"])
    if raw:
        va, ta = ca["verts"], ca["tris"]
        vb, tb = cb["verts"], cb["tris"]
        for ia, ib in raw:
            t1 = (va[ta[ia][0]], va[ta[ia][1]], va[ta[ia][2]])
            t2 = (vb[tb[ib][0]], vb[tb[ib][1]], vb[tb[ib][2]])
            if _tris_strictly_intersect(t1, t2):
                return True

    # 2. Volumetric overlap check for coplanar-sided solids (e.g., stacked sliding blocks):
    #    only fires when interior volume strictly overlaps, never on flush zero-volume contact.
    if ca["closed"] and cb["closed"]:
        ov_lo = Vector((max(ca["lo"].x, cb["lo"].x), max(ca["lo"].y, cb["lo"].y), max(ca["lo"].z, cb["lo"].z)))
        ov_hi = Vector((min(ca["hi"].x, cb["hi"].x), min(ca["hi"].y, cb["hi"].y), min(ca["hi"].z, cb["hi"].z)))
        if ov_hi.x > ov_lo.x + 1e-6 and ov_hi.y > ov_lo.y + 1e-6 and ov_hi.z > ov_lo.z + 1e-6:
            mid = (ov_lo + ov_hi) * 0.5
            if _point_inside_tree(ca["tree"], mid) and _point_inside_tree(cb["tree"], mid):
                return True
            # Subsample inward-nudged face probes inside the AABB overlap window.
            for src, dst in ((ca, cb), (cb, ca)):
                probes = [
                    p
                    for p in src["inward_probes"]
                    if ov_lo.x <= p.x <= ov_hi.x and ov_lo.y <= p.y <= ov_hi.y and ov_lo.z <= p.z <= ov_hi.z
                ]
                step = max(1, len(probes) // 64)
                for p in probes[::step]:
                    if _point_inside_tree(dst["tree"], p):
                        return True
    return False


def pairwise_clearance_check(
    rules: Sequence[dict],
    mesh_objects: dict,
    depsgraph,
    *,
    contact_tol_mm: float = 0.05,
    max_tris_per_obj: int = 120_000,
) -> list[dict]:
    """Evaluate rule-table pairwise clearances between assembly components.

    Each rule dict supports:
      - ``a``, ``b``: exact object names or glob patterns
      - ``min_mm`` (float | None): required minimum clearance in millimeters
      - ``max_mm`` (float | None): optional maximum allowed gap in millimeters
      - ``allow_overlap`` / ``hidden_ok`` (bool): permit hidden interpenetration
      - ``label`` (str): human-readable rule tag
    """
    cache: dict[str, dict | None] = {}

    def get_cache(name: str):
        if name not in cache:
            obj = mesh_objects.get(name)
            if obj is None or not obj.visible_get():
                cache[name] = None
            else:
                cache[name] = _build_world_tri_cache(obj, depsgraph)
        return cache[name]

    expanded_pairs = []
    all_names = sorted(mesh_objects.keys())
    for rule in rules:
        pat_a = rule["a"]
        pat_b = rule["b"]
        matches_a = [n for n in all_names if fnmatch.fnmatchcase(n, pat_a)] or [pat_a]
        matches_b = [n for n in all_names if fnmatch.fnmatchcase(n, pat_b)] or [pat_b]
        for na in matches_a:
            for nb in matches_b:
                if na == nb:
                    continue
                expanded_pairs.append((na, nb, rule))

    results = []
    for na, nb, rule in expanded_pairs:
        min_mm = rule.get("min_mm")
        max_mm = rule.get("max_mm")
        allow_overlap = bool(rule.get("allow_overlap", rule.get("hidden_ok", False)))
        label = rule.get("label", f"{na}__{nb}")

        ca = get_cache(na)
        cb = get_cache(nb)
        if ca is None or cb is None:
            results.append(
                {
                    "label": label,
                    "a": na,
                    "b": nb,
                    "classification": "unresolved",
                    "status": "degraded",
                    "distance_mm": None,
                    "reason": f"missing or hidden object ({na if ca is None else nb})",
                }
            )
            continue

        if len(ca["tris"]) > max_tris_per_obj or len(cb["tris"]) > max_tris_per_obj:
            results.append(
                {
                    "label": label,
                    "a": na,
                    "b": nb,
                    "classification": "unresolved",
                    "status": "degraded",
                    "distance_mm": None,
                    "reason": "triangle budget exceeded for clearance check",
                }
            )
            continue

        overlaps = _pair_strict_overlap(ca, cb)
        a_in_b = cb["closed"] and _point_inside_tree(cb["tree"], ca["verts"][0])
        b_in_a = ca["closed"] and _point_inside_tree(ca["tree"], cb["verts"][0])
        contained = (a_in_b and all(_point_inside_tree(cb["tree"], v) for v in ca["verts"][:16])) or (
            b_in_a and all(_point_inside_tree(ca["tree"], v) for v in cb["verts"][:16])
        )

        if overlaps or contained:
            if allow_overlap:
                cls = "hidden_ok"
                st = "pass"
            else:
                cls = "contained" if contained else "clash"
                st = "fail"
            dist_mm = 0.0
        else:
            dist_mm = round(_exact_surface_distance_m(ca, cb) * 1000.0, 4)
            if dist_mm <= contact_tol_mm:
                cls = "contact"
            elif max_mm is not None and dist_mm > float(max_mm):
                cls = "float"
            else:
                cls = "gap"

            st = "pass"
            if min_mm is not None and dist_mm < float(min_mm):
                st = "fail"
            if max_mm is not None and dist_mm > float(max_mm):
                st = "fail"

        results.append(
            {
                "label": label,
                "a": na,
                "b": nb,
                "classification": cls,
                "status": st,
                "distance_mm": dist_mm,
                "min_mm": min_mm,
                "max_mm": max_mm,
                "allow_overlap": allow_overlap,
            }
        )

    return results


# ---------------------------------------------------------------------------
# Full Scene Audit & CLI Entrypoint
# ---------------------------------------------------------------------------


def audit_scene(
    *,
    object_names: Sequence[str] | None = None,
    rules: Sequence[dict] | None = None,
    contact_tol_mm: float = 0.05,
    max_tris: int = 120_000,
    min_island_verts: int = 0,
    max_ngon_bend_deg: float = 10.0,
    require_manifold: bool = False,
) -> dict:
    """Audit selected (or all visible) mesh objects + optional clearance rules."""
    ctx = bpy.context
    deps = ctx.evaluated_depsgraph_get()
    meshes = {o.name: o for o in ctx.view_layer.objects if o.type == "MESH"}

    if object_names:
        missing = sorted(set(object_names) - meshes.keys())
        names = [n for n in sorted(set(object_names)) if n in meshes]
    else:
        missing = []
        names = sorted(meshes.keys())

    obj_rows = []
    failures = []
    degraded_reasons = []

    for m in missing:
        degraded_reasons.append(f"requested object not found: {m}")
    if not names:
        degraded_reasons.append("no mesh objects found in current view layer")

    for name in names:
        row = audit_object(
            meshes[name],
            deps,
            max_tris=max_tris,
            min_island_verts=min_island_verts,
            max_ngon_bend_deg=max_ngon_bend_deg,
            require_manifold=require_manifold,
        )
        obj_rows.append(row)
        for f in row["failures"]:
            failures.append(f"{name}: {f}")
        for d in row["degraded_reasons"]:
            degraded_reasons.append(f"{name}: {d}")

    clearance_rows = []
    if rules:
        clearance_rows = pairwise_clearance_check(
            rules,
            meshes,
            deps,
            contact_tol_mm=contact_tol_mm,
            max_tris_per_obj=max_tris,
        )
        for cr in clearance_rows:
            if cr["status"] == "fail":
                failures.append(
                    f"clearance[{cr['label']}] {cr['a']}<->{cr['b']}: "
                    f"{cr['classification']} (dist={cr['distance_mm']}mm, min={cr.get('min_mm')}, max={cr.get('max_mm')})"
                )
            elif cr["status"] == "degraded":
                degraded_reasons.append(f"clearance[{cr['label']}]: {cr.get('reason', 'unresolved')}")

    if failures:
        verdict = "fail"
    elif degraded_reasons:
        verdict = "degraded"
    else:
        verdict = "pass"

    return {
        "verdict": verdict,
        "blender": bpy.app.version_string,
        "file": Path(bpy.data.filepath).name if bpy.data.filepath else "<unsaved>",
        "scene": ctx.scene.name,
        "summary": {
            "objects_audited": len(obj_rows),
            "objects_pass": sum(1 for r in obj_rows if r["status"] == "pass"),
            "objects_fail": sum(1 for r in obj_rows if r["status"] == "fail"),
            "objects_degraded": sum(1 for r in obj_rows if r["status"] == "degraded"),
            "clearance_checked": len(clearance_rows),
            "clearance_fail": sum(1 for r in clearance_rows if r["status"] == "fail"),
            "clearance_degraded": sum(1 for r in clearance_rows if r["status"] == "degraded"),
        },
        "failures": failures,
        "degraded_reasons": degraded_reasons,
        "objects": obj_rows,
        "clearance": clearance_rows,
    }


def _print_compact_summary(report: dict, out_path: Path | None) -> None:
    """Print strictly <= 10 lines to stdout for clean AI Agent consumption."""
    s = report["summary"]
    lines = [
        f"HARD-SURFACE AUDIT verdict={report['verdict'].upper()} blender={report['blender']} file={report['file']}",
        (
            f"  objects={s['objects_audited']} (pass={s['objects_pass']} fail={s['objects_fail']} "
            f"degraded={s['objects_degraded']}) | clearance={s['clearance_checked']} "
            f"(fail={s['clearance_fail']} degraded={s['clearance_degraded']})"
        ),
    ]
    for msg in report["failures"][:4]:
        lines.append(f"  FAIL: {msg}")
    if len(report["failures"]) > 4:
        lines.append(f"  ... +{len(report['failures']) - 4} more failure(s)")
    for msg in report["degraded_reasons"][:2]:
        lines.append(f"  DEGRADED: {msg}")
    if out_path is not None:
        lines.append(f"  report_json: {out_path}")
    for line in lines[:10]:
        print(line)


def main(argv: Sequence[str]) -> None:
    parser = argparse.ArgumentParser(description="Hard-surface & assembly auditor.")
    parser.add_argument("--object", action="append", help="Exact mesh name to audit (repeatable).")
    parser.add_argument("--rules", type=Path, help="JSON clearance rules file ({'pairs': [...]} or list).")
    parser.add_argument("--out", type=Path, help="Output JSON report path.")
    parser.add_argument("--overwrite", action="store_true", help="Allow overwriting an existing --out file.")
    parser.add_argument("--max-tris", type=int, default=120_000, help="Triangle budget before BVH degrades.")
    parser.add_argument("--min-island-verts", type=int, default=0, help="Filter tiny cross-island fasteners.")
    parser.add_argument("--max-ngon-bend-deg", type=float, default=10.0, help="Curved N-gon warning threshold.")
    parser.add_argument("--contact-tol-mm", type=float, default=0.05, help="Contact classification tolerance (mm).")
    parser.add_argument("--require-manifold", action="store_true", help="Fail if any open boundary edges exist.")
    parser.add_argument("--strict-exit", action="store_true", help="Exit 1 on fail and 2 on degraded.")
    args = parser.parse_args(argv)

    rules = None
    contact_tol_mm = args.contact_tol_mm
    if args.rules:
        raw = json.loads(args.rules.read_text(encoding="utf-8"))
        if isinstance(raw, list):
            rules = raw
        elif isinstance(raw, dict):
            rules = raw.get("pairs", [])
            contact_tol_mm = float(raw.get("contact_tol_mm", contact_tol_mm))
        else:
            raise ValueError("--rules JSON must be a list or an object with a 'pairs' list")

    report = audit_scene(
        object_names=args.object,
        rules=rules,
        contact_tol_mm=contact_tol_mm,
        max_tris=args.max_tris,
        min_island_verts=args.min_island_verts,
        max_ngon_bend_deg=args.max_ngon_bend_deg,
        require_manifold=args.require_manifold,
    )

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        mode = "w" if args.overwrite else "x"
        with args.out.open(mode, encoding="utf-8") as fh:
            json.dump(report, fh, ensure_ascii=False, indent=2, allow_nan=False)
            fh.write("\n")

    _print_compact_summary(report, args.out)
    if args.strict_exit:
        if report["verdict"] == "fail":
            sys.exit(1)
        if report["verdict"] == "degraded":
            sys.exit(2)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
