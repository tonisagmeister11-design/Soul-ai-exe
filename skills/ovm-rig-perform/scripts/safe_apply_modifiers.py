"""Safely apply modifiers on a Blender mesh WITH Shape Keys and Drivers intact.

Solves Blender 4.x/5.x silent driver wiping when applying modifiers to meshes
that carry Shape Keys & Drivers (e.g., Subsurf, Mirror, Solidify, Shrinkwrap).

CLI usage (headless recommended):
  blender --factory-startup --disable-autoexec -b scene.blend --python-exit-code 1 \
    --python <ovm-rig-perform>/scripts/safe_apply_modifiers.py -- \
    --object Body --modifiers Mirror Subsurf --verify-frame 24 \
    --save out.blend --out work/apply_report.json
"""
import argparse
import hashlib
import json
from pathlib import Path
import sys

import bmesh
import bpy
import numpy as np


_MODIFIER_PROP_SKIP = {
    "rna_type",
    "type",
    "is_valid",
    "active",
}


def _read_coords(mesh):
    n = len(mesh.vertices)
    if n == 0:
        return np.zeros((0, 3), dtype=np.float64)
    buf = np.empty(n * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", buf)
    return buf.reshape(n, 3).astype(np.float64)


def _topology_sig(mesh):
    digest = hashlib.sha256()
    if len(mesh.edges):
        e = np.empty(len(mesh.edges) * 2, dtype=np.int32)
        mesh.edges.foreach_get("vertices", e)
        digest.update(e.tobytes())
    if len(mesh.loops):
        l = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.loops.foreach_get("vertex_index", l)
        digest.update(l.tobytes())
    if len(mesh.polygons):
        p = np.empty(len(mesh.polygons), dtype=np.int32)
        mesh.polygons.foreach_get("loop_start", p)
        digest.update(p.tobytes())
    return (
        len(mesh.vertices),
        len(mesh.edges),
        len(mesh.loops),
        len(mesh.polygons),
        digest.hexdigest(),
    )


def _snapshot_fcurve_modifier(mod):
    data = {"type": mod.type, "props": {}}
    for prop in mod.bl_rna.properties:
        ident = prop.identifier
        if ident in _MODIFIER_PROP_SKIP or prop.is_readonly:
            continue
        val = getattr(mod, ident)
        if prop.type in {"BOOLEAN", "INT", "FLOAT", "STRING", "ENUM"}:
            if getattr(prop, "array_length", 0) > 0:
                data["props"][ident] = list(val)
            else:
                data["props"][ident] = val
    if mod.type == "GENERATOR" and hasattr(mod, "coefficients"):
        data["coefficients"] = list(mod.coefficients)
    return data


def _restore_fcurve_modifier(fc, spec):
    mod = fc.modifiers.new(spec["type"])
    for ident, val in spec["props"].items():
        if hasattr(mod, ident):
            try:
                setattr(mod, ident, val)
            except Exception:
                pass
    if spec["type"] == "GENERATOR" and "coefficients" in spec:
        coeffs = spec["coefficients"]
        if hasattr(mod, "poly_order"):
            mod.poly_order = max(1, len(coeffs) - 1)
        for idx, c in enumerate(coeffs):
            if idx < len(mod.coefficients):
                mod.coefficients[idx] = c


def _snapshot_driver_fcurve(owner_tag, fc):
    drv = fc.driver
    variables = []
    for var in drv.variables:
        targets = []
        for t in var.targets:
            targets.append({
                "id_type": t.id_type,
                "id_ref": t.id,
                "id_name": t.id.name if t.id else None,
                "data_path": t.data_path,
                "bone_target": t.bone_target,
                "transform_type": t.transform_type,
                "transform_space": t.transform_space,
                "rotation_mode": getattr(t, "rotation_mode", "AUTO"),
                "context_property": getattr(t, "context_property", "ACTIVE_SCENE"),
                "use_fallback_value": getattr(t, "use_fallback_value", False),
                "fallback_value": getattr(t, "fallback_value", 0.0),
            })
        variables.append({
            "name": var.name,
            "type": var.type,
            "targets": targets,
        })
    keyframes = []
    for kp in fc.keyframe_points:
        keyframes.append({
            "co": (float(kp.co[0]), float(kp.co[1])),
            "interpolation": kp.interpolation,
            "easing": kp.easing,
            "handle_left_type": kp.handle_left_type,
            "handle_right_type": kp.handle_right_type,
            "handle_left": (float(kp.handle_left[0]), float(kp.handle_left[1])),
            "handle_right": (float(kp.handle_right[0]), float(kp.handle_right[1])),
        })
    modifiers = [_snapshot_fcurve_modifier(m) for m in fc.modifiers]
    return {
        "owner": owner_tag,
        "data_path": fc.data_path,
        "array_index": fc.array_index,
        "extrapolation": fc.extrapolation,
        "mute": fc.mute,
        "driver_type": drv.type,
        "expression": drv.expression,
        "use_self": drv.use_self,
        "variables": variables,
        "keyframes": keyframes,
        "modifiers": modifiers,
    }


def snapshot_drivers(obj):
    """Snapshot all drivers on obj, obj.data, and obj.data.shape_keys."""
    snaps = []
    sources = [("object", obj), ("mesh", obj.data)]
    if obj.data.shape_keys is not None:
        sources.append(("shape_keys", obj.data.shape_keys))
    for tag, datablock in sources:
        ad = getattr(datablock, "animation_data", None)
        if not ad:
            continue
        for fc in ad.drivers:
            snaps.append(_snapshot_driver_fcurve(tag, fc))
    return snaps


def _resolve_driver_target_id(t_spec, fallback_map=None):
    ref = t_spec.get("id_ref")
    if ref is not None:
        try:
            _ = ref.name
            if fallback_map and ref in fallback_map:
                return fallback_map[ref]
            return ref
        except ReferenceError:
            pass
    name = t_spec.get("id_name")
    if not name:
        return None
    id_type = t_spec.get("id_type", "OBJECT")
    collection_by_type = {
        "OBJECT": bpy.data.objects,
        "MESH": bpy.data.meshes,
        "ARMATURE": bpy.data.armatures,
        "KEY": bpy.data.shape_keys,
        "SCENE": bpy.data.scenes,
        "MATERIAL": bpy.data.materials,
        "NODETREE": bpy.data.node_groups,
        "LATTICE": bpy.data.lattices,
        "CURVE": bpy.data.curves,
        "CAMERA": bpy.data.cameras,
        "LIGHT": bpy.data.lights,
    }
    coll = collection_by_type.get(id_type)
    return coll.get(name) if coll is not None else None


def restore_drivers(obj, snapshots, id_remap=None):
    """Restore snapshotted drivers onto obj, obj.data, and obj.data.shape_keys."""
    owners = {
        "object": obj,
        "mesh": obj.data,
        "shape_keys": obj.data.shape_keys,
    }
    restored = 0
    failed = []
    for snap in snapshots:
        owner_tag = snap["owner"]
        datablock = owners.get(owner_tag)
        if datablock is None:
            failed.append({"data_path": snap["data_path"], "reason": f"Missing owner datablock: {owner_tag}"})
            continue
        # Remove any existing driver on the exact path first to avoid duplicates
        try:
            datablock.driver_remove(snap["data_path"], snap["array_index"])
        except Exception:
            pass
        try:
            if snap["array_index"] >= 0:
                fc = datablock.driver_add(snap["data_path"], snap["array_index"])
            else:
                fc = datablock.driver_add(snap["data_path"])
        except TypeError:
            # Single-value properties reject array_index=0 in some Blender builds
            try:
                fc = datablock.driver_add(snap["data_path"])
            except Exception as exc:
                failed.append({"data_path": snap["data_path"], "reason": str(exc)})
                continue
        except Exception as exc:
            failed.append({"data_path": snap["data_path"], "reason": str(exc)})
            continue

        fc.extrapolation = snap["extrapolation"]
        fc.mute = snap["mute"]
        drv = fc.driver
        drv.type = snap["driver_type"]
        drv.use_self = snap["use_self"]
        drv.expression = snap["expression"]

        # Clear any pre-existing variables/keyframes/modifiers created by driver_add
        while len(drv.variables):
            drv.variables.remove(drv.variables[0])
        while len(fc.modifiers):
            fc.modifiers.remove(fc.modifiers[0])
        while len(fc.keyframe_points):
            fc.keyframe_points.remove(fc.keyframe_points[-1])

        for v_spec in snap["variables"]:
            var = drv.variables.new()
            var.name = v_spec["name"]
            var.type = v_spec["type"]
            for idx, t_spec in enumerate(v_spec["targets"]):
                if idx >= len(var.targets):
                    break
                t = var.targets[idx]
                if var.type == "SINGLE_PROP":
                    t.id_type = t_spec["id_type"]
                resolved = _resolve_driver_target_id(t_spec, fallback_map=id_remap)
                if resolved is not None:
                    t.id = resolved
                if var.type in {"TRANSFORMS", "ROTATION_DIFF", "LOC_DIFF"}:
                    if t_spec["bone_target"]:
                        t.bone_target = t_spec["bone_target"]
                if var.type == "TRANSFORMS":
                    t.transform_type = t_spec["transform_type"]
                    t.transform_space = t_spec["transform_space"]
                    if hasattr(t, "rotation_mode"):
                        t.rotation_mode = t_spec["rotation_mode"]
                elif var.type in {"SINGLE_PROP", "CONTEXT_PROP"}:
                    if t_spec["data_path"]:
                        t.data_path = t_spec["data_path"]
                    if var.type == "CONTEXT_PROP" and hasattr(t, "context_property"):
                        t.context_property = t_spec["context_property"]
                if hasattr(t, "use_fallback_value"):
                    t.use_fallback_value = t_spec["use_fallback_value"]
                    t.fallback_value = t_spec["fallback_value"]

        for kp_spec in snap["keyframes"]:
            kp = fc.keyframe_points.insert(kp_spec["co"][0], kp_spec["co"][1], options={"FAST"})
            kp.interpolation = kp_spec["interpolation"]
            kp.easing = kp_spec["easing"]
            kp.handle_left_type = kp_spec["handle_left_type"]
            kp.handle_right_type = kp_spec["handle_right_type"]
            kp.handle_left = kp_spec["handle_left"]
            kp.handle_right = kp_spec["handle_right"]
        fc.update()

        for m_spec in snap["modifiers"]:
            _restore_fcurve_modifier(fc, m_spec)

        restored += 1
    return restored, failed


def _verify_drivers(obj, snapshots):
    owners = {
        "object": obj,
        "mesh": obj.data,
        "shape_keys": obj.data.shape_keys,
    }
    issues = []
    verified = 0
    for snap in snapshots:
        datablock = owners.get(snap["owner"])
        ad = getattr(datablock, "animation_data", None) if datablock else None
        if not ad:
            issues.append(f"Missing animation_data on {snap['owner']} for {snap['data_path']}")
            continue
        match = None
        for fc in ad.drivers:
            if fc.data_path == snap["data_path"] and fc.array_index == snap["array_index"]:
                match = fc
                break
        if match is None:
            issues.append(f"Missing driver: {snap['owner']}:{snap['data_path']}[{snap['array_index']}]")
            continue
        if not match.is_valid:
            issues.append(f"Invalid driver fcurve: {snap['owner']}:{snap['data_path']}")
            continue
        if match.driver.expression != snap["expression"] or match.driver.type != snap["driver_type"]:
            issues.append(f"Driver expression/type mismatch on {snap['data_path']}")
            continue
        if len(match.driver.variables) != len(snap["variables"]):
            issues.append(f"Variable count mismatch on {snap['data_path']}")
            continue
        for v_live, v_snap in zip(match.driver.variables, snap["variables"]):
            if v_live.name != v_snap["name"] or v_live.type != v_snap["type"]:
                issues.append(f"Variable {v_snap['name']} mutated on {snap['data_path']}")
            for t_live, t_snap in zip(v_live.targets, v_snap["targets"]):
                if t_snap["id_name"] and t_live.id is None:
                    issues.append(f"Driver target id wiped on {snap['data_path']}.{v_snap['name']}")
                if v_snap["type"] == "TRANSFORMS" and (
                    t_live.bone_target != t_snap["bone_target"]
                    or t_live.transform_type != t_snap["transform_type"]
                    or t_live.transform_space != t_snap["transform_space"]
                ):
                    issues.append(f"Driver transform target mutated on {snap['data_path']}.{v_snap['name']}")
                if v_snap["type"] == "SINGLE_PROP" and t_live.data_path != t_snap["data_path"]:
                    issues.append(f"Driver data_path mutated on {snap['data_path']}.{v_snap['name']}")
        verified += 1
    return verified, issues


def _select_target_modifiers(obj, modifier_names, apply_all, include_armature):
    if apply_all:
        targets = [
            m.name for m in obj.modifiers
            if m.show_viewport and (include_armature or m.type != "ARMATURE")
        ]
    else:
        existing = {m.name for m in obj.modifiers}
        missing = [n for n in modifier_names if n not in existing]
        if missing:
            raise ValueError(f"Unknown modifier(s) on {obj.name}: {missing}")
        targets = [m.name for m in obj.modifiers if m.name in set(modifier_names)]
    if not targets:
        raise ValueError(f"No applicable modifiers selected on {obj.name}")
    return targets


def _copy_mesh_datablock_contents(dst_mesh, src_mesh):
    """Replace dst_mesh geometry/attributes/materials/UVs with src_mesh cleanly."""
    bm = bmesh.new()
    bm.from_mesh(src_mesh)
    bm.to_mesh(dst_mesh)
    bm.free()

    dst_mesh.materials.clear()
    for mat in src_mesh.materials:
        dst_mesh.materials.append(mat)

    # Preserve polygon smooth shading
    if len(src_mesh.polygons) == len(dst_mesh.polygons) and len(src_mesh.polygons):
        smooth = np.empty(len(src_mesh.polygons), dtype=bool)
        src_mesh.polygons.foreach_get("use_smooth", smooth)
        dst_mesh.polygons.foreach_set("use_smooth", smooth)

    # Preserve custom split normals if present
    if hasattr(src_mesh, "has_custom_normals") and src_mesh.has_custom_normals:
        if len(src_mesh.loops) == len(dst_mesh.loops) and len(src_mesh.loops):
            norms = np.empty(len(src_mesh.loops) * 3, dtype=np.float32)
            src_mesh.loops.foreach_get("normal", norms)
            dst_mesh.normals_split_custom_set(norms.reshape(-1, 3))

    dst_mesh.update()


def _transfer_vertex_groups(dst_obj, src_eval_obj):
    """Copy vertex groups and exact vertex weights from evaluated mesh object."""
    src_mesh = src_eval_obj.data
    dst_mesh = dst_obj.data
    if len(src_mesh.vertices) != len(dst_mesh.vertices):
        raise ValueError("Vertex count mismatch during vertex-group transfer")

    dst_obj.vertex_groups.clear()
    for vg in src_eval_obj.vertex_groups:
        new_vg = dst_obj.vertex_groups.new(name=vg.name)
        new_vg.lock_weight = vg.lock_weight

    # Collect per-group vertex weight lists cleanly
    group_weights = {vg.index: [] for vg in src_eval_obj.vertex_groups}
    for v in src_mesh.vertices:
        for g in v.groups:
            if g.group in group_weights and g.weight > 0.0:
                group_weights[g.group].append((v.index, g.weight))

    for g_idx, pairs in group_weights.items():
        vg = dst_obj.vertex_groups[g_idx]
        for v_idx, weight in pairs:
            vg.add([v_idx], weight, "REPLACE")


def apply_modifiers_safely(
    object_name,
    modifier_names=(),
    *,
    apply_all=False,
    include_armature=False,
    verify_frame=None,
):
    """Apply modifiers on object_name while preserving Shape Keys and ALL Drivers."""
    ctx = bpy.context
    scene = ctx.scene
    obj = ctx.view_layer.objects.get(object_name)
    if obj is None or obj.type != "MESH":
        raise ValueError(f"Mesh object not found in active view layer: {object_name}")
    if obj.mode != "OBJECT":
        raise ValueError(f"Object {object_name} must be in OBJECT mode (got {obj.mode})")

    target_names = _select_target_modifiers(obj, modifier_names, apply_all, include_armature)
    target_set = set(target_names)
    old_mesh = obj.data
    old_sk = old_mesh.shape_keys

    # 1. Snapshot ALL drivers and shape-key metadata BEFORE touching anything
    driver_snaps = snapshot_drivers(obj)
    key_meta = []
    if old_sk is not None:
        for kb in old_sk.key_blocks:
            key_meta.append({
                "name": kb.name,
                "value": float(kb.value),
                "slider_min": float(kb.slider_min),
                "slider_max": float(kb.slider_max),
                "mute": bool(kb.mute),
                "vertex_group": kb.vertex_group,
                "relative_key": kb.relative_key.name if kb.relative_key else None,
                "interpolation": kb.interpolation,
            })

    # Optional pre-apply non-rest driver evaluation baseline
    pre_eval = {}
    orig_frame = scene.frame_current
    orig_sub = scene.frame_subframe
    if verify_frame is not None and old_sk is not None:
        try:
            scene.frame_set(verify_frame)
            dg_pre = ctx.evaluated_depsgraph_get()
            ev_pre = obj.evaluated_get(dg_pre)
            if ev_pre.data.shape_keys is not None:
                pre_eval = {kb.name: float(kb.value) for kb in ev_pre.data.shape_keys.key_blocks}
        finally:
            scene.frame_set(orig_frame, subframe=orig_sub)

    # 2. Build isolated temp evaluator object carrying ONLY the target modifiers
    temp_mesh = old_mesh.copy()
    temp_obj = obj.copy()
    temp_obj.data = temp_mesh
    temp_obj.name = f"__OVM_APPLY_TMP_{obj.name}"
    # Clear drivers on temp copy so show_only_shape_key evaluates pure key geometry
    if temp_obj.animation_data:
        temp_obj.animation_data_clear()
    if temp_mesh.animation_data:
        temp_mesh.animation_data_clear()
    if temp_mesh.shape_keys and temp_mesh.shape_keys.animation_data:
        temp_mesh.shape_keys.animation_data_clear()

    for m in list(temp_obj.modifiers):
        if m.name not in target_set:
            temp_obj.modifiers.remove(m)
        else:
            m.show_viewport = True

    ctx.collection.objects.link(temp_obj)
    evaluated_key_coords = {}
    basis_mesh_copy = None
    basis_sig = None

    try:
        if temp_mesh.shape_keys is None or len(temp_mesh.shape_keys.key_blocks) == 0:
            ctx.view_layer.update()
            dg = ctx.evaluated_depsgraph_get()
            ev_temp = temp_obj.evaluated_get(dg)
            basis_mesh_copy = bpy.data.meshes.new_from_object(
                ev_temp, preserve_all_data_layers=True, depsgraph=dg
            )
            basis_sig = _topology_sig(basis_mesh_copy)
        else:
            temp_obj.show_only_shape_key = True
            for idx, meta in enumerate(key_meta):
                temp_obj.active_shape_key_index = idx
                ctx.view_layer.update()
                dg = ctx.evaluated_depsgraph_get()
                ev_temp = temp_obj.evaluated_get(dg)
                ev_mesh = bpy.data.meshes.new_from_object(
                    ev_temp, preserve_all_data_layers=True, depsgraph=dg
                )
                try:
                    sig = _topology_sig(ev_mesh)
                    if idx == 0:
                        basis_sig = sig
                        basis_mesh_copy = ev_mesh
                        evaluated_key_coords[meta["name"]] = _read_coords(ev_mesh)
                        ev_mesh = None  # ownership kept
                    else:
                        if sig[0] != basis_sig[0]:
                            raise ValueError(
                                f"Modifier stack {target_names} produced different vertex count "
                                f"for shape key '{meta['name']}' ({sig[0]} vs Basis {basis_sig[0]}). "
                                "Aborting safely without modifying original object."
                            )
                        evaluated_key_coords[meta["name"]] = _read_coords(ev_mesh)
                finally:
                    if ev_mesh is not None:
                        bpy.data.meshes.remove(ev_mesh)

        # 3. Commit evaluated Basis mesh, vertex groups, and shape keys onto original object
        # Prepare a helper holder object to carry vertex group names cleanly from basis evaluation
        temp_obj.data = basis_mesh_copy

        if obj.data.shape_keys is not None:
            obj.shape_key_clear()

        _copy_mesh_datablock_contents(obj.data, basis_mesh_copy)
        _transfer_vertex_groups(obj, temp_obj)

        # Recreate all Shape Keys with exact evaluated coordinates and metadata
        if key_meta:
            for meta in key_meta:
                kb = obj.shape_key_add(name=meta["name"], from_mix=False)
                coords = evaluated_key_coords[meta["name"]].astype(np.float32).ravel()
                kb.data.foreach_set("co", coords)
            new_sk = obj.data.shape_keys
            for meta in key_meta:
                kb = new_sk.key_blocks[meta["name"]]
                kb.slider_min = meta["slider_min"]
                kb.slider_max = meta["slider_max"]
                kb.value = meta["value"]
                kb.mute = meta["mute"]
                kb.vertex_group = meta["vertex_group"]
                kb.interpolation = meta["interpolation"]
                if meta["relative_key"] and meta["relative_key"] in new_sk.key_blocks:
                    kb.relative_key = new_sk.key_blocks[meta["relative_key"]]

        # Remove the applied modifiers from obj
        for m_name in target_names:
            m = obj.modifiers.get(m_name)
            if m is not None:
                obj.modifiers.remove(m)

    finally:
        # Clean up temporary objects and meshes
        if temp_obj.name in bpy.data.objects:
            bpy.data.objects.remove(temp_obj, do_unlink=True)
        if temp_mesh.name in bpy.data.meshes:
            bpy.data.meshes.remove(temp_mesh)
        if basis_mesh_copy is not None and basis_mesh_copy.name in bpy.data.meshes:
            bpy.data.meshes.remove(basis_mesh_copy)

    # 4. Restore ALL snapshotted drivers with ID remapping for newly recreated ShapeKey block
    id_remap = {}
    if old_sk is not None and obj.data.shape_keys is not None:
        id_remap[old_sk] = obj.data.shape_keys

    restored_count, failed_drivers = restore_drivers(obj, driver_snaps, id_remap=id_remap)
    ctx.view_layer.update()
    verified_count, verify_issues = _verify_drivers(obj, driver_snaps)

    # 5. Optional non-rest frame driver evaluation parity verification
    post_eval_diff = {}
    if verify_frame is not None and obj.data.shape_keys is not None:
        try:
            scene.frame_set(verify_frame)
            dg_post = ctx.evaluated_depsgraph_get()
            ev_post = obj.evaluated_get(dg_post)
            if ev_post.data.shape_keys is not None:
                for kb in ev_post.data.shape_keys.key_blocks:
                    if kb.name in pre_eval:
                        diff = abs(float(kb.value) - pre_eval[kb.name])
                        if diff > 1e-5:
                            post_eval_diff[kb.name] = {
                                "before": pre_eval[kb.name],
                                "after": float(kb.value),
                                "abs_diff": diff,
                            }
        finally:
            scene.frame_set(orig_frame, subframe=orig_sub)

    status = "pass" if (not failed_drivers and not verify_issues and not post_eval_diff) else "fail"
    return {
        "status": status,
        "object": obj.name,
        "applied_modifiers": target_names,
        "remaining_modifiers": [m.name for m in obj.modifiers],
        "vertex_count_after": len(obj.data.vertices),
        "polygon_count_after": len(obj.data.polygons),
        "shape_keys_preserved": len(key_meta),
        "drivers_snapshotted": len(driver_snaps),
        "drivers_restored": restored_count,
        "drivers_verified": verified_count,
        "failed_drivers": failed_drivers,
        "verify_issues": verify_issues,
        "verify_frame": verify_frame,
        "verify_frame_value_mismatches": post_eval_diff,
    }


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--object", required=True, dest="object_name")
    parser.add_argument("--modifiers", nargs="+", default=[], help="Specific modifier names to apply")
    parser.add_argument("--all", action="store_true", dest="apply_all", help="Apply all non-Armature viewport modifiers")
    parser.add_argument("--include-armature", action="store_true", help="Allow --all to include Armature modifiers")
    parser.add_argument("--verify-frame", type=int, help="Non-rest frame to cross-check live driver evaluation")
    parser.add_argument("--save", type=Path, help="Optional path to save the updated .blend file")
    parser.add_argument("--out", type=Path, help="New JSON report path (exclusive create; never overwrites)")
    args = parser.parse_args(argv)

    if not args.apply_all and not args.modifiers:
        parser.error("Provide --modifiers <Name...> or --all")

    report = apply_modifiers_safely(
        args.object_name,
        args.modifiers,
        apply_all=args.apply_all,
        include_armature=args.include_armature,
        verify_frame=args.verify_frame,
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
    if report["status"] != "pass":
        sys.exit(1)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
