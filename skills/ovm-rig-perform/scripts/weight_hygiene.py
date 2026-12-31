"""Safe vertex-group hygiene, structural-bone protection, weight limits, and rigid checks.

Replaces blind empty-VG deletion (which destroys zero-weight structural parent bones
such as `Foot`), enforces 4/8 bone limits with clean renormalization, detects weight
islands, Deform=OFF leaks, L/R mirror leaks, and verifies 100% single-bone rigidity
on hard-surface/mecha parts.

CLI usage:
  blender --factory-startup --disable-autoexec -b scene.blend --python-exit-code 1 \
    --python <ovm-rig-perform>/scripts/weight_hygiene.py -- \
    --object Body --max-weights 4 --mirror X --detect-islands --out work/weights.json
"""
import argparse
from collections import Counter, defaultdict, deque
import json
from pathlib import Path
import re
import sys

import bpy
import numpy as np


_STRUCTURAL_NAME_RE = re.compile(
    r"(^|[._\-\s])("
    r"hips?|pelvis|root|spine\d*|chest|upperchest|neck|head|"
    r"shoulder|clavicle|upperarm|lowerarm|forearm|hand|wrist|"
    r"upperleg|thigh|lowerleg|shin|calf|foot|ankle|hock|toes?|"
    r"eye|jaw|twist|roll|aim|cor|helper|armor|piston"
    r")(\d*|[._\-\s]|$)",
    re.IGNORECASE,
)

_LEFT_RE = re.compile(r"(^|[._\-\s])(l|left)($|[._\-\s\d])|(\.l$|_l$)", re.IGNORECASE)
_RIGHT_RE = re.compile(r"(^|[._\-\s])(r|right)($|[._\-\s\d])|(\.r$|_r$)", re.IGNORECASE)


def _find_armature(obj):
    arms = [
        m.object for m in obj.modifiers
        if m.type == "ARMATURE" and m.show_viewport and m.object is not None
    ]
    if len(arms) == 1:
        return arms[0]
    if obj.parent and obj.parent.type == "ARMATURE":
        return obj.parent
    return arms[0] if arms else None


def _driver_referenced_bones(arm_obj):
    """Collect every bone name referenced by any driver in bpy.data."""
    bones = set()
    datablocks = (
        list(bpy.data.objects)
        + list(bpy.data.meshes)
        + list(bpy.data.armatures)
        + list(bpy.data.shape_keys)
        + list(bpy.data.materials)
    )
    bone_path_re = re.compile(r'pose\.bones\["([^"]+)"\]')
    for db in datablocks:
        ad = getattr(db, "animation_data", None)
        if not ad:
            continue
        for fc in ad.drivers:
            for var in fc.driver.variables:
                for t in var.targets:
                    if t.bone_target and (t.id is None or t.id == arm_obj):
                        bones.add(t.bone_target)
                    if t.data_path:
                        for m in bone_path_re.findall(t.data_path):
                            bones.add(m)
    return bones


def _constraint_referenced_bones(arm_obj):
    """Collect every bone name used as a subtarget by any object or bone constraint."""
    bones = set()
    for o in bpy.data.objects:
        for c in o.constraints:
            sub = getattr(c, "subtarget", "")
            tgt = getattr(c, "target", None)
            if sub and (tgt is None or tgt == arm_obj):
                bones.add(sub)
        if o.type == "ARMATURE" and o.pose:
            for pb in o.pose.bones:
                for c in pb.constraints:
                    sub = getattr(c, "subtarget", "")
                    tgt = getattr(c, "target", None)
                    if sub and (tgt is None or tgt == arm_obj):
                        bones.add(sub)
    return bones


def _modifier_and_shapekey_vgs(obj):
    """Collect all vertex group names referenced by modifiers or shape key masks."""
    used = set()
    for m in obj.modifiers:
        for attr in ("vertex_group", "vertex_group_a", "vertex_group_b", "shell_vertex_group", "rim_vertex_group"):
            val = getattr(m, attr, "")
            if isinstance(val, str) and val:
                used.add(val)
        if m.type == "CLOTH" and getattr(m, "settings", None):
            for attr in ("vertex_group_mass", "vertex_group_structural_stiffness", "vertex_group_bending", "vertex_group_shrink"):
                val = getattr(m.settings, attr, "")
                if isinstance(val, str) and val:
                    used.add(val)
    if obj.data.shape_keys:
        for kb in obj.data.shape_keys.key_blocks:
            if kb.vertex_group:
                used.add(kb.vertex_group)
    return used


def collect_protected_groups(obj, arm_obj, extra_protect=(), protect_prefixes=()):
    """Return dict mapping protected group name -> list of protection reasons."""
    reasons = defaultdict(list)
    vg_names = {vg.name for vg in obj.vertex_groups}

    for vg in obj.vertex_groups:
        if vg.lock_weight:
            reasons[vg.name].append("locked_vertex_group")
        if vg.name in extra_protect:
            reasons[vg.name].append("explicit_protect")
        if any(vg.name.startswith(p) for p in protect_prefixes):
            reasons[vg.name].append("protect_prefix")
        if _STRUCTURAL_NAME_RE.search(vg.name):
            reasons[vg.name].append("structural_name")

    for name in _modifier_and_shapekey_vgs(obj):
        if name in vg_names:
            reasons[name].append("modifier_or_shapekey_mask")

    if arm_obj is not None and arm_obj.type == "ARMATURE":
        driven = _driver_referenced_bones(arm_obj)
        constrained = _constraint_referenced_bones(arm_obj)
        for bone in arm_obj.data.bones:
            if bone.name not in vg_names:
                continue
            if len(bone.children) > 0:
                reasons[bone.name].append(f"parent_of_{len(bone.children)}_bones")
            if bone.name in driven:
                reasons[bone.name].append("driver_target")
            if bone.name in constrained:
                reasons[bone.name].append("constraint_target")

    return dict(reasons)


def _mesh_adjacency(mesh):
    n = len(mesh.vertices)
    adj = [[] for _ in range(n)]
    if len(mesh.edges):
        edges = np.empty(len(mesh.edges) * 2, dtype=np.int32)
        mesh.edges.foreach_get("vertices", edges)
        for u, v in edges.reshape(-1, 2):
            ui, vi = int(u), int(v)
            adj[ui].append(vi)
            adj[vi].append(ui)
    return adj


def _connected_components(vertices_set, adj):
    seen = set()
    comps = []
    for start in vertices_set:
        if start in seen:
            continue
        comp = []
        q = deque([start])
        seen.add(start)
        while q:
            u = q.popleft()
            comp.append(u)
            for nb in adj[u]:
                if nb in vertices_set and nb not in seen:
                    seen.add(nb)
                    q.append(nb)
        comps.append(comp)
    comps.sort(key=len, reverse=True)
    return comps


def _detect_side_token(name):
    if _LEFT_RE.search(name) and not _RIGHT_RE.search(name):
        return "L"
    if _RIGHT_RE.search(name) and not _LEFT_RE.search(name):
        return "R"
    return None


def inspect_and_clean(
    object_name,
    *,
    max_weights=4,
    weight_eps=1e-5,
    mirror_axis=None,
    midline_tol=1e-3,
    detect_islands=False,
    check_rigid=False,
    rigid_tol=1e-3,
    clean_empty=False,
    strip_non_deform=False,
    apply_limit=False,
    protect=(),
    protect_prefixes=(),
):
    """Audit (and optionally safely clean) vertex weights on object_name."""
    ctx = bpy.context
    obj = ctx.view_layer.objects.get(object_name)
    if obj is None or obj.type != "MESH":
        raise ValueError(f"Mesh object not found: {object_name}")
    if obj.mode != "OBJECT":
        raise ValueError(f"Object {object_name} must be in OBJECT mode")

    mesh = obj.data
    arm_obj = _find_armature(obj)
    vg_by_idx = {vg.index: vg.name for vg in obj.vertex_groups}
    protected = collect_protected_groups(obj, arm_obj, protect, protect_prefixes)

    deform_bone_names = set()
    non_deform_bone_names = set()
    if arm_obj is not None:
        for b in arm_obj.data.bones:
            if b.use_deform:
                deform_bone_names.add(b.name)
            else:
                non_deform_bone_names.add(b.name)

    # Read vertex weights
    n_verts = len(mesh.vertices)
    coords = np.empty(n_verts * 3, dtype=np.float32)
    if n_verts:
        mesh.vertices.foreach_get("co", coords)
    coords = coords.reshape(n_verts, 3)

    per_group_verts = {vg.name: [] for vg in obj.vertex_groups}
    non_deform_leaks = Counter()
    over_limit_verts = []
    unweighted_verts = []
    non_unit_verts = []
    influence_hist = Counter()
    mirror_leaks = defaultdict(list)

    # Optional mutation: strip non-deform weights before limit/norm
    stripped_non_deform_entries = 0
    if strip_non_deform and non_deform_bone_names:
        for vg in obj.vertex_groups:
            if vg.name in non_deform_bone_names and vg.name not in protected:
                verts_to_strip = [
                    v.index for v in mesh.vertices
                    if any(g.group == vg.index and g.weight > 0.0 for g in v.groups)
                ]
                if verts_to_strip:
                    vg.remove(verts_to_strip)
                    stripped_non_deform_entries += len(verts_to_strip)

    # Optional mutation: enforce max_weights & renormalize across deform bones
    limited_verts_mutated = 0
    if apply_limit and max_weights and max_weights > 0:
        deform_indices = {
            vg.index for vg in obj.vertex_groups
            if (not arm_obj or vg.name in deform_bone_names)
        }
        for v in mesh.vertices:
            deform_items = [
                (g.group, float(g.weight))
                for g in v.groups
                if g.group in deform_indices and g.weight > weight_eps
            ]
            if not deform_items:
                continue
            needs_limit = len(deform_items) > max_weights
            total = sum(w for _, w in deform_items)
            needs_norm = abs(total - 1.0) > 1e-4
            if not (needs_limit or needs_norm):
                continue
            deform_items.sort(key=lambda kv: kv[1], reverse=True)
            keep = deform_items[:max_weights]
            drop = deform_items[max_weights:]
            keep_sum = sum(w for _, w in keep)
            if keep_sum <= 0.0:
                continue
            for g_idx, _ in drop:
                obj.vertex_groups[g_idx].remove([v.index])
            for g_idx, w in keep:
                obj.vertex_groups[g_idx].add([v.index], w / keep_sum, "REPLACE")
            limited_verts_mutated += 1

    # Re-scan final state for accurate reporting
    axis_idx = "XYZ".index(mirror_axis) if mirror_axis else None
    for v in mesh.vertices:
        deform_w = []
        for g in v.groups:
            w = float(g.weight)
            if w <= weight_eps:
                continue
            gname = vg_by_idx.get(g.group)
            if gname is None:
                continue
            per_group_verts[gname].append(v.index)
            if arm_obj is not None:
                if gname in non_deform_bone_names:
                    non_deform_leaks[gname] += 1
                elif gname in deform_bone_names:
                    deform_w.append((gname, w))
            else:
                deform_w.append((gname, w))

            if mirror_axis is not None:
                side = _detect_side_token(gname)
                x = float(coords[v.index, axis_idx])
                # Anatomical convention: +X = Left, -X = Right
                if side == "L" and x < -midline_tol:
                    mirror_leaks[gname].append(v.index)
                elif side == "R" and x > midline_tol:
                    mirror_leaks[gname].append(v.index)

        influence_hist[len(deform_w)] += 1
        if len(deform_w) == 0:
            unweighted_verts.append(v.index)
        else:
            if max_weights and len(deform_w) > max_weights:
                over_limit_verts.append(v.index)
            s = sum(w for _, w in deform_w)
            if abs(s - 1.0) > 1e-4:
                non_unit_verts.append(v.index)

    # Partition empty groups into PROTECTED vs REMOVABLE
    empty_protected = {}
    empty_removable = []
    for vg in obj.vertex_groups:
        if len(per_group_verts[vg.name]) == 0:
            if vg.name in protected:
                empty_protected[vg.name] = protected[vg.name]
            else:
                empty_removable.append(vg.name)

    removed_groups = []
    if clean_empty:
        for name in empty_removable:
            vg = obj.vertex_groups.get(name)
            if vg is not None:
                obj.vertex_groups.remove(vg)
                removed_groups.append(name)

    report = {
        "object": obj.name,
        "armature": arm_obj.name if arm_obj else None,
        "vertex_count": n_verts,
        "vertex_group_count": len(obj.vertex_groups),
        "max_weights_limit": max_weights,
        "influences_histogram": {str(k): v for k, v in sorted(influence_hist.items())},
        "over_limit_vertices": len(over_limit_verts),
        "over_limit_examples": over_limit_verts[:10],
        "unweighted_vertices": len(unweighted_verts),
        "unweighted_examples": unweighted_verts[:10],
        "non_unit_vertices": len(non_unit_verts),
        "non_unit_examples": non_unit_verts[:10],
        "non_deform_bone_leaks": dict(non_deform_leaks),
        "empty_protected_groups": empty_protected,
        "empty_removable_groups": empty_removable,
        "mutations": {
            "removed_empty_groups": removed_groups,
            "stripped_non_deform_entries": stripped_non_deform_entries,
            "limited_and_renormalized_vertices": limited_verts_mutated,
        },
    }

    if mirror_axis is not None:
        report["mirror_leaks"] = {
            k: {"count": len(vs), "examples": vs[:8]}
            for k, vs in mirror_leaks.items()
        }

    adj = None
    if detect_islands or check_rigid:
        adj = _mesh_adjacency(mesh)

    if detect_islands:
        islands_report = {}
        for gname, vlist in per_group_verts.items():
            if len(vlist) < 2:
                continue
            comps = _connected_components(set(vlist), adj)
            if len(comps) > 1:
                islands_report[gname] = {
                    "component_count": len(comps),
                    "sizes": [len(c) for c in comps[:10]],
                    "stray_examples": [c[:5] for c in comps[1:4]],
                }
        report["weight_islands"] = islands_report

    if check_rigid:
        all_islands = _connected_components(set(range(n_verts)), adj)
        rigid_verts = 0
        blended_islands = []
        for idx, comp in enumerate(all_islands):
            bones_in_island = Counter()
            multi_bone_verts = 0
            for vi in comp:
                v = mesh.vertices[vi]
                dw = [
                    (vg_by_idx[g.group], float(g.weight))
                    for g in v.groups
                    if g.group in vg_by_idx
                    and g.weight > weight_eps
                    and (not arm_obj or vg_by_idx[g.group] in deform_bone_names)
                ]
                if len(dw) == 1 and abs(dw[0][1] - 1.0) <= rigid_tol:
                    bones_in_island[dw[0][0]] += 1
                else:
                    multi_bone_verts += 1
            if multi_bone_verts == 0 and len(bones_in_island) == 1:
                rigid_verts += len(comp)
            else:
                blended_islands.append({
                    "island_index": idx,
                    "vertex_count": len(comp),
                    "multi_or_nonunit_vertices": multi_bone_verts,
                    "distinct_single_bones": dict(bones_in_island),
                    "sample_vertices": comp[:5],
                })
        ratio = (rigid_verts / n_verts) if n_verts else 1.0
        report["rigid_audit"] = {
            "island_count": len(all_islands),
            "rigid_vertices": rigid_verts,
            "rigid_ratio": round(ratio, 6),
            "all_islands_rigid": len(blended_islands) == 0,
            "non_rigid_islands": blended_islands[:20],
        }

    issues = []
    if over_limit_verts:
        issues.append(f"{len(over_limit_verts)} vertices exceed {max_weights} influences")
    if non_deform_leaks:
        issues.append(f"Deform=OFF weight leaks on {list(non_deform_leaks.keys())}")
    if mirror_axis and mirror_leaks:
        issues.append(f"L/R mirror leaks on {list(mirror_leaks.keys())}")
    if check_rigid and not report["rigid_audit"]["all_islands_rigid"]:
        issues.append(f"{len(report['rigid_audit']['non_rigid_islands'])} non-rigid islands")

    report["status"] = "pass" if not issues else "fail"
    report["issues"] = issues
    return report


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--object", required=True, dest="object_name")
    parser.add_argument("--max-weights", type=int, default=4)
    parser.add_argument("--mirror", choices=list("XYZ"), dest="mirror_axis")
    parser.add_argument("--midline-tol", type=float, default=1e-3)
    parser.add_argument("--detect-islands", action="store_true")
    parser.add_argument("--check-rigid", action="store_true")
    parser.add_argument("--clean-empty", action="store_true", help="Remove ONLY unprotected empty VGs")
    parser.add_argument("--strip-non-deform", action="store_true", help="Remove weights on Deform=OFF bones")
    parser.add_argument("--apply-limit", action="store_true", help="Limit influences to --max-weights & renormalize")
    parser.add_argument("--protect", nargs="+", default=[], help="Extra VG names to strictly protect")
    parser.add_argument("--protect-prefix", nargs="+", default=[], dest="protect_prefixes")
    parser.add_argument("--save", type=Path, help="Optional output .blend path after mutations")
    parser.add_argument("--out", type=Path, help="New JSON report path (never overwrites)")
    args = parser.parse_args(argv)

    report = inspect_and_clean(
        args.object_name,
        max_weights=args.max_weights,
        mirror_axis=args.mirror_axis,
        midline_tol=args.midline_tol,
        detect_islands=args.detect_islands,
        check_rigid=args.check_rigid,
        clean_empty=args.clean_empty,
        strip_non_deform=args.strip_non_deform,
        apply_limit=args.apply_limit,
        protect=args.protect,
        protect_prefixes=args.protect_prefixes,
    )
    if args.save:
        bpy.ops.wm.save_as_mainfile(filepath=str(args.save.resolve()))
        report["saved_blend"] = str(args.save.resolve())

    payload = json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    if args.out:
        with args.out.open("x", encoding="utf-8") as stream:
            stream.write(payload)
    else:
        print(payload, end="")


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
