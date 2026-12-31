"""Blender 4.x/5.x pose, rigging, and animation diagnostic.

Backward-compatible evolution of skills/ovm-rig-deform/scripts/pose_audit.py.
Adds:
  - Blender 5.x layered Action traversal (`action_fcurves(action, slot)`) checking
    `action.layers` (NEVER `hasattr("fcurves")`) and deduplicating by `as_pointer()`
    to defeat `mmd_tools` fake `.fcurves` shims;
  - Depsgraph-only `contact_intervals` foot-slide/penetration & parent-relative joint angles;
  - Mechanical 100% single-bone rigidity & dynamic island edge-drift audit (`--check-rigid`);
  - Real Blender C++ Depsgraph cycle detection (`--check-cycles`);
  - Honest tri-state `verdict` (`pass` / `fail` / `degraded`) with contact tri-budget guard.

Load with runpy, or pass `-- --object NAME` after `--python`.
"""
import argparse
from collections import Counter, deque
import hashlib
import json
import math
from pathlib import Path
import re
import sys
import tempfile

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree


_RED_EDGE_RE = re.compile(r'"(\d+)"\s*->\s*"(\d+)"[^\]]*color="red4"[^\]]*id="([^"]*)"')
_NODE_LABEL_RE = re.compile(r'"(\d+)"\s*\[[^\]]*label="([^"]*)"')


# ---------------------------------------------------------------------------
# Blender 5.x Layered Action Traversal (immune to mmd_tools fake `.fcurves`)
# ---------------------------------------------------------------------------

def action_fcurves(action, slot=None):
    """Safely collect all unique F-Curves from a Blender 5.x layered or 4.x legacy Action.

    CRITICAL: Never branch on `hasattr(action, "fcurves")` — shims such as `mmd_tools`
    inject a fake `.fcurves` attribute on 5.x Actions exposing only the first channelbag!
    Instead check `getattr(action, "layers", None)` first and deduplicate by `as_pointer()`.
    """
    if action is None:
        return []
    seen_ptrs = set()
    out = []

    def _push(fc):
        ptr = fc.as_pointer() if hasattr(fc, "as_pointer") else id(fc)
        if ptr not in seen_ptrs:
            seen_ptrs.add(ptr)
            out.append(fc)

    layers = getattr(action, "layers", None)
    if layers is not None:
        for layer in layers:
            for strip in getattr(layer, "strips", ()):
                bags = getattr(strip, "channelbags", None)
                if bags is not None:
                    for bag in bags:
                        if slot is not None and getattr(bag, "slot", None) != slot:
                            continue
                        for fc in getattr(bag, "fcurves", ()):
                            _push(fc)
                elif slot is not None and hasattr(strip, "channelbag"):
                    bag = strip.channelbag(slot)
                    if bag is not None:
                        for fc in getattr(bag, "fcurves", ()):
                            _push(fc)
        return out

    # Legacy pre-5.0 fallback only when `action.layers` does not exist
    for fc in getattr(action, "fcurves", ()):
        _push(fc)
    return out


def detect_depsgraph_cycles(depsgraph=None):
    """Inspect Blender's live Depsgraph graphviz output for C++-marked red4 cycle edges."""
    dg = depsgraph if depsgraph is not None else bpy.context.evaluated_depsgraph_get()
    if not hasattr(dg, "debug_relations_graphviz"):
        return {"status": "degraded", "reason": "debug_relations_graphviz unavailable", "count": 0, "edges": []}
    with tempfile.NamedTemporaryFile(suffix=".dot", mode="r+", encoding="utf-8") as tmp:
        dg.debug_relations_graphviz(filepath=tmp.name)
        tmp.seek(0)
        dot = tmp.read()
    labels = dict(_NODE_LABEL_RE.findall(dot))
    edges = []
    for src, dst, rel_id in _RED_EDGE_RE.findall(dot):
        edges.append({
            "from": labels.get(src, src),
            "to": labels.get(dst, dst),
            "relation": rel_id,
        })
    return {"status": "pass" if not edges else "fail", "count": len(edges), "edges": edges[:25]}


# ---------------------------------------------------------------------------
# Core mesh/weight/symmetry/strain/contact helpers (preserved backward-compat)
# ---------------------------------------------------------------------------

def _read(seq, attr, width, dtype):
    data = np.empty(len(seq) * width, dtype=dtype)
    seq.foreach_get(attr, data)
    return data.reshape(len(seq), width)


def _signature(mesh):
    # Vertex counts alone are unsafe for correspondence, especially across modifiers.
    digest = hashlib.sha256()
    digest.update(_read(mesh.edges, "vertices", 2, np.int32).tobytes())
    digest.update(_read(mesh.loops, "vertex_index", 1, np.int32).tobytes())
    digest.update(_read(mesh.polygons, "loop_start", 1, np.int32).tobytes())
    return (len(mesh.vertices), len(mesh.edges), len(mesh.loops),
            len(mesh.polygons), digest.hexdigest())


def _coordinates(mesh):
    positions = _read(mesh.vertices, "co", 3, np.float32).astype(float)
    if not np.isfinite(positions).all():
        raise ValueError("Non-finite vertex coordinates")
    return positions


def _find_active_armature(obj):
    mods = [m for m in obj.modifiers if m.show_viewport and m.type == "ARMATURE"
            and m.object and m.use_vertex_groups]
    return mods[0] if len(mods) == 1 else None


def _weights(obj, region, pairs):
    groups = {vg.name: vg.index for vg in obj.vertex_groups}
    wanted = set(region).union(name for pair in pairs for name in pair)
    missing = sorted(wanted - groups.keys())
    if missing:
        raise ValueError(f"Unknown vertex groups: {missing}")
    weights = [{el.group: el.weight for el in v.groups if el.weight > 0}
               for v in obj.data.vertices]
    selected = {groups[name] for name in region}
    mask = np.array([not selected or not selected.isdisjoint(w) for w in weights], bool)
    if not mask.any():
        raise ValueError("No vertices in requested region")
    mods = [m for m in obj.modifiers if m.show_viewport and m.type == "ARMATURE"
            and m.object and m.use_vertex_groups]
    report = {"region_vertices": int(mask.sum())}
    if len(mods) != 1:
        report["deform"] = "Skipped: need exactly one active vertex-group armature"
    else:
        mod = mods[0]
        deform = {groups[b.name] for b in mod.object.data.bones
                  if b.use_deform and b.name in groups}
        ids = np.flatnonzero(mask)
        rows = [[v for key, v in weights[i].items() if key in deform] for i in ids]
        totals = np.array([sum(row) for row in rows])
        off = ids[(totals > 0) & (abs(totals - 1) > 1e-5)]
        report["deform"] = {
            "armature": mod.object.name, "mask": mod.vertex_group,
            "envelopes": bool(mod.use_bone_envelopes),
            "influences_histogram": dict(Counter(map(len, rows))),
            "unweighted": int((totals == 0).sum()),
            "unweighted_examples": ids[totals == 0][:5].tolist(),
            "non_unit_nonzero": len(off), "non_unit_examples": off[:5].tolist(),
        }
    return mask, weights, groups, report


def _symmetry(p, edges, mask, axis, tol, weights, groups, pairs):
    tree = KDTree(len(p))
    for i, co in enumerate(p):
        tree.insert(co, i)
    tree.balance()
    reflected = p.copy()
    reflected[:, "XYZ".index(axis)] *= -1
    mate = np.full(len(p), -1, dtype=int)
    ambiguous = 0
    for i, co in enumerate(reflected):
        candidates = tree.find_range(co, tol)
        if len(candidates) == 1:
            mate[i] = candidates[0][1]
        elif len(candidates) > 1 and mask[i]:
            ambiguous += 1
    mutual = (mate >= 0) & (mate[mate.clip(min=0)] == np.arange(len(p)))
    ids = np.flatnonzero(mask & mutual)
    bad = np.flatnonzero(mask & ~mutual)
    lookup = {tuple(sorted(e)) for e in edges}
    check = edges[mask[edges].any(axis=1) & mutual[edges].all(axis=1)]
    absent = [e.tolist() for e in check if tuple(sorted(mate[e])) not in lookup]
    out = {"local_axis": axis, "tolerance": tol, "matched_vertices": len(ids),
           "ambiguous": ambiguous, "unmatched_including_ambiguous": len(bad),
           "unmatched_examples": bad[:5].tolist(), "comparable_edges": len(check),
           "missing_edges": len(absent), "missing_edge_examples": absent[:5],
           "group_swaps": []}
    if len(ids):
        errors = np.linalg.norm(reflected[ids] - p[mate[ids]], axis=1)
        out["max_matched_distance"] = float(errors.max())
        for a, b in pairs:
            ga, gb = groups[a], groups[b]
            # A one-sided region must still detect the wrong side's weight leaking in.
            errs = [max(abs(weights[i].get(u, 0) - weights[mate[i]].get(v, 0))
                        for u, v in ((ga, gb), (gb, ga))) for i in ids]
            out["group_swaps"].append({"groups": [a, b], "max_abs_error": max(errs),
                                       "worst_vertex": int(ids[np.argmax(errs)])})
    return out


def _quad_warnings(p, quad_ids, quads):
    if len(quads) == 0:
        return {"count": 0, "face_examples": []}
    points = p[quads]
    a = np.roll(points, -1, axis=1) - points
    b = np.roll(points, 1, axis=1) - points
    corners = np.cross(a, b)
    dots = np.einsum("ijk,ik->ij", corners, corners.sum(axis=1))
    bad = quad_ids[(dots <= 0).any(axis=1)]
    return {"count": len(bad), "face_examples": bad[:5].tolist()}


def _contacts(p, faces, focus):
    tree = BVHTree.FromPolygons(p.tolist(), faces)
    return {(i, j) for i, j in tree.overlap(tree)
            if i < j and (focus[i] or focus[j]) and set(faces[i]).isdisjoint(faces[j])}


def _estimate_focus_tris(faces, focus):
    """Estimate triangle count across focused polygons only (safe for empty/1-face meshes)."""
    return sum(max(1, len(face) - 2) for face, in_focus in zip(faces, focus) if in_focus)


def _strain(edges, p, base_lengths):
    if len(edges) == 0:
        return None
    lengths = np.linalg.norm(p[edges[:, 1]] - p[edges[:, 0]], axis=1)
    valid = base_lengths > 0
    if not valid.any():
        return None
    ids = np.flatnonzero(valid)
    ratio = lengths[ids] / base_lengths[ids]
    def record(j):
        i = ids[j]
        return {"edge": edges[i].tolist(), "base": float(base_lengths[i]),
                "current": float(lengths[i]), "ratio": float(ratio[j])}
    return {"min": record(np.argmin(ratio)), "max": record(np.argmax(ratio)),
            "p01_p50_p99": np.percentile(ratio, [1, 50, 99]).tolist()}


# ---------------------------------------------------------------------------
# Mechanical rigidity & Depsgraph contact-interval / joint-angle helpers
# ---------------------------------------------------------------------------

def _mesh_islands(n_verts, edges):
    adj = [[] for _ in range(n_verts)]
    for u, v in edges:
        ui, vi = int(u), int(v)
        adj[ui].append(vi)
        adj[vi].append(ui)
    seen = [False] * n_verts
    islands = []
    for i in range(n_verts):
        if seen[i]:
            continue
        comp = []
        q = deque([i])
        seen[i] = True
        while q:
            u = q.popleft()
            comp.append(u)
            for nb in adj[u]:
                if not seen[nb]:
                    seen[nb] = True
                    q.append(nb)
        islands.append(comp)
    islands.sort(key=len, reverse=True)
    return islands


def _rigid_weight_check(obj, weights, groups, islands, rigid_tol=1e-3):
    mod = _find_active_armature(obj)
    idx_to_name = {idx: name for name, idx in groups.items()}
    deform_ids = (
        {groups[b.name] for b in mod.object.data.bones if b.use_deform and b.name in groups}
        if mod is not None else set(groups.values())
    )
    rigid_verts = 0
    total_verts = len(obj.data.vertices)
    non_rigid = []
    for idx, comp in enumerate(islands):
        bones = Counter()
        bad = 0
        for vi in comp:
            dw = [(idx_to_name[g], w) for g, w in weights[vi].items() if g in deform_ids and w > 1e-5]
            if len(dw) == 1 and abs(dw[0][1] - 1.0) <= rigid_tol:
                bones[dw[0][0]] += 1
            else:
                bad += 1
        if bad == 0 and len(bones) == 1:
            rigid_verts += len(comp)
        else:
            non_rigid.append({
                "island_index": idx,
                "vertices": len(comp),
                "multi_or_nonunit": bad,
                "single_bones": dict(bones),
            })
    return {
        "island_count": len(islands),
        "rigid_vertices": rigid_verts,
        "rigid_ratio": round(rigid_verts / total_verts, 6) if total_verts else 1.0,
        "all_weights_rigid": len(non_rigid) == 0,
        "non_rigid_islands": non_rigid[:15],
    }


def _compute_contact_intervals(track_points, frames_list, ground_z, ground_tol):
    """Build contiguous ground-contact windows with max horizontal slide & penetration depth."""
    intervals = {}
    for label, pts in track_points.items():
        windows = []
        cur = None
        for f_idx, pos in enumerate(pts):
            frame_no = frames_list[f_idx]
            z = float(pos[2])
            in_contact = z <= (ground_z + ground_tol)
            if in_contact:
                if cur is None:
                    cur = {
                        "start_frame": frame_no,
                        "end_frame": frame_no,
                        "anchor_xy": np.array(pos[:2], dtype=float),
                        "max_horizontal_slide": 0.0,
                        "min_z": z,
                    }
                else:
                    cur["end_frame"] = frame_no
                    slide = float(np.linalg.norm(np.array(pos[:2], dtype=float) - cur["anchor_xy"]))
                    cur["max_horizontal_slide"] = max(cur["max_horizontal_slide"], slide)
                    cur["min_z"] = min(cur["min_z"], z)
            elif cur is not None:
                windows.append({
                    "start_frame": cur["start_frame"],
                    "end_frame": cur["end_frame"],
                    "max_horizontal_slide": round(cur["max_horizontal_slide"], 6),
                    "min_z": round(cur["min_z"], 6),
                    "penetration_depth": round(max(0.0, ground_z - cur["min_z"]), 6),
                })
                cur = None
        if cur is not None:
            windows.append({
                "start_frame": cur["start_frame"],
                "end_frame": cur["end_frame"],
                "max_horizontal_slide": round(cur["max_horizontal_slide"], 6),
                "min_z": round(cur["min_z"], 6),
                "penetration_depth": round(max(0.0, ground_z - cur["min_z"]), 6),
            })
        intervals[label] = windows
    return intervals


def _sample_joint_angles(ev_arm, bone_names):
    out = {}
    for bname in bone_names:
        pb = ev_arm.pose.bones.get(bname)
        if pb is None:
            continue
        if pb.parent is not None:
            rel_mat = pb.parent.matrix.inverted() @ pb.matrix
        else:
            rel_mat = pb.matrix
        eul = rel_mat.to_euler("XYZ")
        q = rel_mat.to_quaternion()
        out[bname] = {
            "euler_deg": [round(math.degrees(eul.x), 3), round(math.degrees(eul.y), 3), round(math.degrees(eul.z), 3)],
            "angle_deg": round(math.degrees(q.angle), 3),
            "quat": [float(q.w), float(q.x), float(q.y), float(q.z)],
        }
    return out


# ---------------------------------------------------------------------------
# Main audit entry point (100% backward compatible!)
# ---------------------------------------------------------------------------

def audit(
    name,
    frames=None,
    *,
    region=(),
    mirror=None,
    pairs=(),
    tolerance=None,
    contacts=False,
    anchors=(),
    relative_to=None,
    contact_bones=(),
    joint_bones=(),
    ground_z=0.0,
    ground_tol=0.02,
    check_rigid=False,
    check_cycles=False,
    action_summary=False,
    contact_tri_budget=50000,
):
    """Inspect source groups/symmetry and evaluated local mesh. frames=None never sets time."""
    ctx = bpy.context
    scene = ctx.scene
    obj = ctx.view_layer.objects.get(name)
    if not obj or obj.type != "MESH" or obj.mode != "OBJECT" or not obj.visible_get():
        raise ValueError("Expected a visible mesh in Object Mode in the active view layer")
    if frames is not None and (ctx.mode != "OBJECT" or (ctx.screen and ctx.screen.is_animation_playing)):
        raise ValueError("Sampling frames requires Object Mode and stopped playback")
    if mirror not in (None, "X", "Y", "Z") or (not mirror and (pairs or tolerance is not None)):
        raise ValueError("Choose X, Y or Z for mirror comparisons")
    times = [None] if frames is None else list(frames)
    if not times or (frames is not None and any(type(t) is not int for t in times)):
        raise ValueError("Provide integer frames, starting with the intended baseline")
    m = obj.data
    sig = _signature(m)
    if any(type(i) is not int or not 0 <= i < len(m.vertices) for i in anchors):
        raise ValueError("Anchor indices must be valid source vertex indices")
    reference = None
    if relative_to is not None:
        reference = ctx.view_layer.objects.get(relative_to)
        if not anchors or not reference or not reference.visible_get():
            raise ValueError("relative_to requires anchors and a visible object in the view layer")

    p = _coordinates(m)
    mask, weights, groups, info = _weights(obj, region, pairs)
    all_edges = _read(m.edges, "vertices", 2, np.int32)
    faces = [tuple(f.vertices) for f in m.polygons]
    focus = [any(mask[i] for i in face) for face in faces]
    quad_ids = np.array([i for i, f in enumerate(faces) if len(f) == 4 and focus[i]], int)
    quads = np.array([faces[i] for i in quad_ids], int).reshape(-1, 4)

    arm_mod = _find_active_armature(obj)
    arm_obj = arm_mod.object if arm_mod is not None else None

    report = {
        "object": name,
        "source_counts": list(sig[:4]),
        "source_weights": info,
        "region": list(region),
        "local_units": "object",
        "samples": [],
    }

    if mirror:
        tol = float(tolerance) if tolerance is not None else max(float(np.linalg.norm(
            np.ptp(p, axis=0))) * 1e-5, 1e-9)
        if not math.isfinite(tol) or tol <= 0:
            raise ValueError("Expected a positive finite tolerance")
        report["source_mirror"] = _symmetry(p, all_edges, mask, mirror, tol, weights, groups, pairs)

    edges = all_edges[mask[all_edges].any(axis=1)]
    report.update(edges_checked=len(edges), quads_checked=len(quads))

    # Optional mechanical rigidity setup
    islands = None
    if check_rigid:
        islands = _mesh_islands(len(m.vertices), all_edges)
        report["rigid_audit"] = _rigid_weight_check(obj, weights, groups, islands)

    # Optional Blender 5.x layered Action summary (never trusts hasattr("fcurves"))
    if action_summary:
        act_owner = arm_obj if arm_obj is not None else obj
        ad = getattr(act_owner, "animation_data", None)
        act = ad.action if ad else None
        slot = getattr(ad, "action_slot", None) if ad else None
        fcs = action_fcurves(act, slot=slot)
        all_fcs = action_fcurves(act, slot=None)
        report["action_summary"] = {
            "owner": act_owner.name,
            "action": act.name if act else None,
            "slot": slot.name_display if (slot and hasattr(slot, "name_display")) else (str(slot) if slot else None),
            "uses_layered_api": getattr(act, "layers", None) is not None if act else False,
            "slot_fcurve_count": len(fcs),
            "total_fcurve_count": len(all_fcs),
        }

    # Validate explicit bone audit targets upfront (never silently skip missing rigs/bones)
    if contact_bones or joint_bones:
        if arm_obj is None:
            raise ValueError(
                f"{name}: --contact-bones/--joint-bones require a single enabled ARMATURE modifier"
            )
        missing_bones = sorted(
            {b for b in (*contact_bones, *joint_bones) if b not in arm_obj.pose.bones}
        )
        if missing_bones:
            raise ValueError(f"{arm_obj.name}: unknown pose bone(s): {missing_bones}")

    # Check contact tri-budget against focused region faces (pass 0 to disable budget cap)
    est_tris = _estimate_focus_tris(faces, focus) if (contacts and contact_tri_budget) else 0
    contacts_degraded = False
    if contacts and contact_tri_budget and est_tris > contact_tri_budget:
        contacts_degraded = True
        report["contacts_degraded_reason"] = (
            f"Focused region triangles ({est_tris}) exceed contact_tri_budget ({contact_tri_budget}); "
            "pass --region to narrow scope or --contact-tri-budget 0 to override"
        )

    first, sub = scene.frame_current, scene.frame_subframe
    base = None
    anchor_origin = None
    initial_hits = set()
    degraded_reasons = []
    if contacts_degraded:
        degraded_reasons.append(report["contacts_degraded_reason"])

    contact_track = {b: [] for b in contact_bones}
    if reference is None:
        for idx in anchors:
            contact_track[f"anchor_{idx}"] = []
    sampled_frame_nos = []
    joint_series = []
    max_rigid_drift = 0.0

    try:
        for frame in times:
            if frame is not None:
                scene.frame_set(frame)
            dg = ctx.evaluated_depsgraph_get()
            ev = obj.evaluated_get(dg)
            if not ev.is_evaluated:
                raise ValueError(f"{name}: object is not evaluated in dependency graph (hidden or excluded)")
            mesh = ev.data
            if _signature(mesh) != sig:
                raise ValueError(f"Evaluated connectivity differs at frame {scene.frame_current}. "
                                 "Do not match by vertex index. Inspect the deform-only stage.")
            q = _coordinates(mesh)
            if base is None:
                base = np.linalg.norm(q[edges[:, 1]] - q[edges[:, 0]], axis=1) if len(edges) else np.array([])
                report["zero_baseline_edges"] = int((base == 0).sum()) if len(base) else 0

            entry = {
                "frame": scene.frame_current,
                "subframe": scene.frame_subframe,
                "edge_ratios": _strain(edges, q, base) if frames is not None else None,
                "quad_corner_warnings": _quad_warnings(q, quad_ids, quads),
            }
            sampled_frame_nos.append(scene.frame_current)

            if check_rigid and frames is not None and len(edges):
                cur_lens = np.linalg.norm(q[edges[:, 1]] - q[edges[:, 0]], axis=1)
                valid = base > 1e-7
                if valid.any():
                    drift = float(np.max(np.abs(cur_lens[valid] - base[valid]) / base[valid]))
                    max_rigid_drift = max(max_rigid_drift, drift)
                    entry["rigid_max_edge_drift"] = round(drift, 6)

            if anchors:
                transform = ev.matrix_world.copy()
                if reference is not None:
                    ref_ev = reference.evaluated_get(dg)
                    if not ref_ev.is_evaluated:
                        raise ValueError(f"{relative_to}: reference object is not evaluated in dependency graph")
                    transform = ref_ev.matrix_world.inverted() @ transform
                coords = q[list(anchors)] @ np.array(transform.to_3x3()).T + np.array(transform.translation)
                if anchor_origin is None:
                    anchor_origin = coords.copy()
                entry["anchors"] = {
                    "indices": list(anchors),
                    "relative_to": relative_to,
                    "positions": coords.tolist(),
                    "delta_from_first": (coords - anchor_origin).tolist(),
                }
                if reference is None:
                    for ai, pt in zip(anchors, coords):
                        contact_track[f"anchor_{ai}"].append(pt)

            if arm_obj is not None and (contact_bones or joint_bones):
                ev_arm = arm_obj.evaluated_get(dg)
                if contact_bones:
                    for bname in contact_bones:
                        pb = ev_arm.pose.bones.get(bname)
                        if pb is not None:
                            wpos = ev_arm.matrix_world @ pb.head
                            contact_track[bname].append(np.array([wpos.x, wpos.y, wpos.z], dtype=float))
                if joint_bones:
                    j_sample = _sample_joint_angles(ev_arm, joint_bones)
                    entry["joint_angles"] = {k: {"euler_deg": v["euler_deg"], "angle_deg": v["angle_deg"]} for k, v in j_sample.items()}
                    joint_series.append((scene.frame_current, j_sample))

            if contacts and faces and not contacts_degraded:
                hits = _contacts(q, faces, focus)
                if not report["samples"]:
                    initial_hits = hits
                entry["overlap_candidates"] = len(hits)
                entry["overlap_examples"] = sorted(hits)[:5]
                if frames is not None:
                    entry["new_candidates"] = len(hits - initial_hits)
                    entry["new_examples"] = sorted(hits - initial_hits)[:5]

            report["samples"].append(entry)

        if check_cycles:
            cyc = detect_depsgraph_cycles(ctx.evaluated_depsgraph_get())
            report["dependency_cycles"] = cyc
            if cyc["status"] == "degraded":
                degraded_reasons.append(cyc.get("reason", "cycle check degraded"))
    finally:
        if frames is not None:
            scene.frame_set(first, subframe=sub)

    if check_rigid:
        if frames is not None and len(sampled_frame_nos) >= 2:
            report["rigid_audit"]["max_dynamic_edge_drift"] = round(max_rigid_drift, 6)
            report["rigid_audit"]["dynamic_rigid_pass"] = max_rigid_drift <= 1e-3
        else:
            report["rigid_audit"]["max_dynamic_edge_drift"] = None
            report["rigid_audit"]["dynamic_rigid_pass"] = None
            degraded_reasons.append(
                "--check-rigid evaluated only 1 frame; dynamic edge drift untested (pass --frames with >=2 frames)"
            )

    # Compute depsgraph-only contact_intervals for world-space ground tracks
    if frames is not None and (contact_bones or (anchors and reference is None)):
        active_tracks = {k: v for k, v in contact_track.items() if len(v) == len(sampled_frame_nos)}
        if active_tracks:
            report["contact_intervals"] = _compute_contact_intervals(
                active_tracks, sampled_frame_nos, ground_z, ground_tol
            )

    # Compute frame-to-frame angular velocity summary for joint_bones
    if len(joint_series) >= 2:
        vel_summary = {}
        for bname in joint_bones:
            max_vel = 0.0
            for (f0, s0), (f1, s1) in zip(joint_series[:-1], joint_series[1:]):
                if bname in s0 and bname in s1 and f1 != f0:
                    q0 = np.array(s0[bname]["quat"])
                    q1 = np.array(s1[bname]["quat"])
                    dot = min(1.0, abs(float(np.dot(q0, q1))))
                    deg_delta = math.degrees(2.0 * math.acos(dot))
                    max_vel = max(max_vel, deg_delta / abs(f1 - f0))
            vel_summary[bname] = {"max_deg_per_frame": round(max_vel, 3)}
        report["joint_angular_velocity"] = vel_summary

    # Honest verdict: fail / degraded / pass (only when objective gates ran) / diagnostic
    failures = []
    if check_cycles and report.get("dependency_cycles", {}).get("count", 0) > 0:
        failures.append(f"Depsgraph dependency cycles detected ({report['dependency_cycles']['count']})")
    if check_rigid and (
        not report["rigid_audit"]["all_weights_rigid"]
        or report["rigid_audit"]["dynamic_rigid_pass"] is False
    ):
        failures.append("Mechanical rigidity check failed")

    if failures:
        report["verdict"] = "fail"
        report["failures"] = failures
    elif degraded_reasons:
        report["verdict"] = "degraded"
        report["degraded_reasons"] = degraded_reasons
    elif check_cycles or check_rigid:
        report["verdict"] = "pass"
    else:
        report["verdict"] = "diagnostic"

    return report


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--object", required=True, dest="name")
    parser.add_argument("--frames", nargs="+", type=int)
    parser.add_argument("--region", nargs="+", default=[])
    parser.add_argument("--mirror", choices=list("XYZ"))
    parser.add_argument("--pair", action="append", dest="pairs", nargs=2, default=[])
    parser.add_argument("--tolerance", type=float)
    parser.add_argument("--contacts", action="store_true")
    parser.add_argument("--contact-tri-budget", type=int, default=50000)
    parser.add_argument("--anchors", type=int, nargs="+", default=[])
    parser.add_argument("--relative-to", help="Object for anchor coordinates (default: world)")
    parser.add_argument("--contact-bones", nargs="+", default=[], help="Foot/paw bones for depsgraph contact_intervals")
    parser.add_argument("--joint-bones", nargs="+", default=[], help="Bones for parent-relative angle & velocity")
    parser.add_argument("--ground-z", type=float, default=0.0)
    parser.add_argument("--ground-tol", type=float, default=0.02)
    parser.add_argument("--check-rigid", action="store_true", help="Audit 100% single-bone rigidity & dynamic drift")
    parser.add_argument("--check-cycles", action="store_true", help="Scan live Depsgraph for dependency cycles")
    parser.add_argument("--action-summary", action="store_true", help="Summarize 5.x layered Action fcurves safely")
    parser.add_argument("--out", type=Path, help="New JSON report path. Never overwrites.")
    parsed = parser.parse_args(argv)
    params = vars(parsed)
    out_path = params.pop("out")
    payload = json.dumps(audit(**params), ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    if out_path:
        with out_path.open("x", encoding="utf-8") as stream:
            stream.write(payload)
    else:
        print(payload, end="")


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
