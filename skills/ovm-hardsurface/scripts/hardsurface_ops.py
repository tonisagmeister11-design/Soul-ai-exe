"""Zero-dependency hard-surface modeling primitives for Blender 4.x / 5.x.

Dual-use module: import functions from project scripts or run as a CLI utility
(including ``--self-test`` for local Blender verification).

Domain boundary: intended strictly for rigid hard-surface parts, armor shells,
filigree curves, viscous overlays, and decals. Never run destructive modifier
applies on rigged or shape-keyed organic character meshes.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import sys
from typing import Callable, Iterable, Sequence

import bmesh
import bpy
from mathutils import Matrix, Vector


DEFAULT_MAX_VOXELS = 40_000_000


# ---------------------------------------------------------------------------
# Shared guards, transforms, and version-safe Blender helpers
# ---------------------------------------------------------------------------


def _assert_finite(value, label: str) -> None:
    if isinstance(value, (int, float)):
        if not math.isfinite(value):
            raise ValueError(f"{label} must be finite, got {value!r}")
        return
    if isinstance(value, Vector):
        if not all(math.isfinite(x) for x in value):
            raise ValueError(f"{label} contains non-finite vector component: {value}")
        return
    for idx, item in enumerate(value):
        _assert_finite(item, f"{label}[{idx}]")


def _assert_mesh_object(obj, label: str = "object") -> None:
    if obj is None or getattr(obj, "type", None) != "MESH" or obj.data is None:
        raise TypeError(f"{label} must be a valid Blender MESH object, got {obj!r}")


def _guard_shapekeys(obj, allow_destructive: bool = False) -> None:
    if (
        not allow_destructive
        and obj.type == "MESH"
        and obj.data.shape_keys is not None
        and len(obj.data.shape_keys.key_blocks) > 0
    ):
        raise RuntimeError(
            f"{obj.name} has shape keys; refusing destructive modifier apply "
            "(pass allow_destructive_shapekeys=True only on non-character hard-surface cages)"
        )


def _link_to_scene(obj) -> None:
    if not obj.users_collection:
        bpy.context.scene.collection.objects.link(obj)


def _set_smooth_polygons(mesh) -> None:
    n = len(mesh.polygons)
    if n > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * n)


def _supported_boolean_solvers() -> tuple[str, ...]:
    rna = bpy.types.BooleanModifier.bl_rna.properties["solver"]
    return tuple(item.identifier for item in rna.enum_items)


def _has_sdf_grid_nodes() -> bool:
    return (
        hasattr(bpy.types, "GeometryNodeMeshToSDFGrid")
        and hasattr(bpy.types, "GeometryNodeSDFGridBoolean")
        and hasattr(bpy.types, "GeometryNodeGridToMesh")
    )


def world_aabb(obj, depsgraph=None) -> tuple[Vector | None, Vector | None]:
    """Compute exact evaluated world-space AABB from ``matrix_world @ v.co``."""
    deps = depsgraph or bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(deps)
    me = ev.to_mesh()
    if me is None:
        return None, None
    try:
        if len(me.vertices) == 0:
            return None, None
        mw = ev.matrix_world
        lo = Vector((math.inf, math.inf, math.inf))
        hi = Vector((-math.inf, -math.inf, -math.inf))
        for v in me.vertices:
            p = mw @ v.co
            lo.x = min(lo.x, p.x)
            lo.y = min(lo.y, p.y)
            lo.z = min(lo.z, p.z)
            hi.x = max(hi.x, p.x)
            hi.y = max(hi.y, p.y)
            hi.z = max(hi.z, p.z)
        return lo, hi
    finally:
        ev.to_mesh_clear()


def eval_mesh_summary(obj, depsgraph=None) -> dict:
    """Return read-only topology and shading telemetry for an evaluated object."""
    deps = depsgraph or bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(deps)
    me = ev.to_mesh()
    if me is None:
        return {
            "verts": 0,
            "edges": 0,
            "faces": 0,
            "tris": 0,
            "quads": 0,
            "ngons": 0,
            "non_manifold_edges": 0,
            "boundary_edges": 0,
            "sharp_edges": 0,
            "has_custom_normals": False,
        }
    bm = bmesh.new()
    try:
        bm.from_mesh(me)
        non_manifold = sum(1 for e in bm.edges if not e.is_manifold)
        boundary = sum(1 for e in bm.edges if e.is_boundary)
        tris = sum(1 for f in bm.faces if len(f.verts) == 3)
        quads = sum(1 for f in bm.faces if len(f.verts) == 4)
        ngons = sum(1 for f in bm.faces if len(f.verts) > 4)
        sharp_attr = me.attributes.get("sharp_edge")
        sharp_edges = sum(1 for d in sharp_attr.data if d.value) if sharp_attr else 0
        return {
            "verts": len(bm.verts),
            "edges": len(bm.edges),
            "faces": len(bm.faces),
            "tris": tris,
            "quads": quads,
            "ngons": ngons,
            "non_manifold_edges": non_manifold,
            "boundary_edges": boundary,
            "sharp_edges": sharp_edges,
            "has_custom_normals": bool(me.has_custom_normals),
        }
    finally:
        bm.free()
        ev.to_mesh_clear()


def set_edge_bevel_weight(
    mesh,
    weight: float = 1.0,
    edge_indices: Iterable[int] | None = None,
    predicate: Callable[[bmesh.types.BMEdge], bool] | None = None,
    attr_name: str = "bevel_weight_edge",
) -> int:
    """Write Blender 4.0+/5.x float edge bevel weight attribute via BMesh."""
    _assert_finite(weight, "weight")
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        bm.edges.ensure_lookup_table()
        layer = bm.edges.layers.float.get(attr_name) or bm.edges.layers.float.new(attr_name)
        idx_set = set(edge_indices) if edge_indices is not None else None
        count = 0
        for e in bm.edges:
            matched = True
            if idx_set is not None and e.index not in idx_set:
                matched = False
            if matched and predicate is not None and not predicate(e):
                matched = False
            if matched:
                e[layer] = float(weight)
                count += 1
        bm.to_mesh(mesh)
        mesh.update()
        return count
    finally:
        bm.free()


def _set_gn_input_value(gn_mod, angle_rad: float) -> bool:
    """Set Smooth by Angle input across Blender 5.3+ (properties.inputs) and 4.x (IDProp)."""
    # Blender 5.3+ removed IDProperty dict access on NodesModifier.
    props = getattr(gn_mod, "properties", None)
    inputs_wrap = getattr(props, "inputs", None) if props is not None else None
    if inputs_wrap is not None:
        # Try Angle by interface item name first, then Input_1 fallback.
        target_ids = []
        ng = getattr(gn_mod, "node_group", None)
        if ng is not None:
            for item in ng.interface.items_tree:
                if getattr(item, "in_out", "") == "INPUT" and getattr(item, "socket_type", "") == "NodeSocketFloat":
                    target_ids.append(item.identifier)
        for ident in (*target_ids, "Input_1"):
            sock = getattr(inputs_wrap, ident, None)
            if sock is not None and hasattr(sock, "value"):
                sock.value = float(angle_rad)
                return True
    # Blender 4.1 - 5.2 fallback
    for ident in ("Input_1", "Socket_1"):
        try:
            gn_mod[ident] = float(angle_rad)
            return True
        except (TypeError, KeyError):
            pass
    return False


def _ensure_smooth_by_angle_node_group(obj, angle_rad: float, mod_name: str):
    """Attach the Essentials 'Smooth by Angle' Geometry Nodes modifier cleanly."""
    ng = bpy.data.node_groups.get("Smooth by Angle")
    if ng is not None:
        mod = obj.modifiers.new(mod_name, "NODES")
        mod.node_group = ng
        _set_gn_input_value(mod, angle_rad)
        return mod

    # Select only obj and try official ops first (handles Essentials asset path changes).
    view_layer = bpy.context.view_layer
    prev_active = view_layer.objects.active
    prev_sel = [o for o in view_layer.objects if o.select_get()]
    try:
        for o in prev_sel:
            o.select_set(False)
        obj.select_set(True)
        view_layer.objects.active = obj

        if obj.type == "MESH" and hasattr(bpy.ops.object, "shade_auto_smooth"):
            before = len(obj.modifiers)
            bpy.ops.object.shade_auto_smooth(use_auto_smooth=True, angle=angle_rad)
            if len(obj.modifiers) > before:
                mod = obj.modifiers[-1]
                mod.name = mod_name
                _set_gn_input_value(mod, angle_rad)
                return mod

        # Direct Essentials asset paths (5.x first, then 4.1-4.5 legacy path).
        if hasattr(bpy.ops.object, "modifier_add_node_group"):
            for rel_path in (
                "nodes/geometry_nodes_essentials.blend/NodeTree/Smooth by Angle",
                "geometry_nodes/smooth_by_angle.blend/NodeTree/Smooth by Angle",
            ):
                try:
                    before = len(obj.modifiers)
                    res = bpy.ops.object.modifier_add_node_group(
                        asset_library_type="ESSENTIALS",
                        asset_library_identifier="",
                        relative_asset_identifier=rel_path,
                    )
                    if "FINISHED" in res and len(obj.modifiers) > before:
                        mod = obj.modifiers[-1]
                        mod.name = mod_name
                        _set_gn_input_value(mod, angle_rad)
                        return mod
                except RuntimeError:
                    continue
    finally:
        obj.select_set(False)
        for o in prev_sel:
            if o.name in bpy.data.objects:
                o.select_set(True)
        if prev_active and prev_active.name in bpy.data.objects:
            view_layer.objects.active = prev_active
    return None


def attach_smooth_by_angle(
    obj,
    angle_deg: float = 35.0,
    use_modifier: bool = True,
    mod_name: str = "SmoothByAngle",
) -> str:
    """Apply Blender 4.1+/5.x auto-smooth via GN modifier or zero-split sharp_edge."""
    _assert_finite(angle_deg, "angle_deg")
    angle_rad = math.radians(angle_deg)
    if obj.type == "MESH":
        _set_smooth_polygons(obj.data)

    if use_modifier:
        mod = _ensure_smooth_by_angle_node_group(obj, angle_rad, mod_name)
        if mod is not None:
            return f"modifier:{mod.name}"

    if obj.type == "MESH":
        me = obj.data
        if hasattr(me, "set_sharp_from_angle"):
            me.set_sharp_from_angle(angle=angle_rad)
            me.update()
            return "data_api:set_sharp_from_angle"
        bm = bmesh.new()
        try:
            bm.from_mesh(me)
            for e in bm.edges:
                if len(e.link_faces) == 2:
                    e.smooth = e.calc_face_angle(0.0) <= angle_rad
                else:
                    e.smooth = False
            bm.to_mesh(me)
            me.update()
            return "bmesh:edge_smooth"
        finally:
            bm.free()

    return "skipped"


# ---------------------------------------------------------------------------
# 1. Planar / Regular-Curved Boolean + Bevel + Smooth by Angle + WeightedNormal
# ---------------------------------------------------------------------------


def check_cutter_overshoot(
    target_obj,
    cutter_objs: Sequence,
    min_overshoot: float = 0.001,
    coplanar_band: float = 1e-4,
) -> list[dict]:
    """Detect flush/coplanar cutters that fail to protrude outward by >= min_overshoot."""
    _assert_mesh_object(target_obj, "target_obj")
    _assert_finite(min_overshoot, "min_overshoot")

    deps = bpy.context.evaluated_depsgraph_get()
    t_ev = target_obj.evaluated_get(deps)
    t_me = t_ev.to_mesh()
    if t_me is None or len(t_me.polygons) == 0:
        if t_me is not None:
            t_ev.to_mesh_clear()
        return []

    t_mw = t_ev.matrix_world
    t_nmat = t_mw.inverted_safe().transposed().to_3x3()
    target_planes = []
    for poly in t_me.polygons:
        n_world = (t_nmat @ poly.normal).normalized()
        if n_world.length < 1e-8:
            continue
        verts_w = [t_mw @ t_me.vertices[vi].co for vi in poly.vertices]
        p_lo = Vector((min(v.x for v in verts_w), min(v.y for v in verts_w), min(v.z for v in verts_w)))
        p_hi = Vector((max(v.x for v in verts_w), max(v.y for v in verts_w), max(v.z for v in verts_w)))
        center_w = t_mw @ poly.center
        target_planes.append((center_w, n_world, p_lo, p_hi))
    t_ev.to_mesh_clear()

    warnings = []
    for cutter in cutter_objs:
        if cutter.type != "MESH":
            continue
        c_ev = cutter.evaluated_get(deps)
        c_me = c_ev.to_mesh()
        if c_me is None:
            continue
        try:
            c_mw = c_ev.matrix_world
            c_verts = [c_mw @ v.co for v in c_me.vertices]
            if not c_verts:
                continue
            c_lo = Vector((min(v.x for v in c_verts), min(v.y for v in c_verts), min(v.z for v in c_verts)))
            c_hi = Vector((max(v.x for v in c_verts), max(v.y for v in c_verts), max(v.z for v in c_verts)))

            worst = None
            for center_w, n_world, p_lo, p_hi in target_planes:
                # Quick AABB overlap check between cutter and target face (padded slightly).
                pad = max(min_overshoot, 1e-3)
                if (
                    c_hi.x < p_lo.x - pad
                    or c_lo.x > p_hi.x + pad
                    or c_hi.y < p_lo.y - pad
                    or c_lo.y > p_hi.y + pad
                    or c_hi.z < p_lo.z - pad
                    or c_lo.z > p_hi.z + pad
                ):
                    continue
                signed = [(v - center_w).dot(n_world) for v in c_verts]
                max_out = max(signed)
                min_in = min(signed)
                # Cutter penetrates inside the face (min_in < -coplanar_band) AND its outer
                # side ends almost flush with the wall ([-coplanar_band, min_overshoot)).
                if min_in < -coplanar_band and -coplanar_band <= max_out < min_overshoot:
                    if worst is None or max_out < worst["protrusion_m"]:
                        worst = {
                            "cutter": cutter.name,
                            "protrusion_m": round(float(max_out), 6),
                            "required_min_m": float(min_overshoot),
                            "face_normal": [round(float(x), 4) for x in n_world],
                            "message": (
                                f"Cutter '{cutter.name}' ends nearly flush with target wall "
                                f"(protrusion={max_out * 1000:.2f} mm < {min_overshoot * 1000:.2f} mm); "
                                "extend outward by 1-5 mm to avoid a sealed skin cavity."
                            ),
                        }
            if worst is not None:
                warnings.append(worst)
        finally:
            c_ev.to_mesh_clear()
    return warnings


def _merge_cutters_union(cutter_objs: Sequence, solver: str, name: str):
    """True-boolean union multiple cutters into one manifold world-space cutter mesh."""
    deps = bpy.context.evaluated_depsgraph_get()
    first = cutter_objs[0]
    ev0 = first.evaluated_get(deps)
    acc_me = bpy.data.meshes.new_from_object(ev0)
    # Bake world transform into mesh vertices so merged cutter sits cleanly at identity.
    acc_me.transform(ev0.matrix_world)
    acc_obj = bpy.data.objects.new(name, acc_me)
    _link_to_scene(acc_obj)

    for idx, nxt in enumerate(cutter_objs[1:], start=1):
        ev_n = nxt.evaluated_get(deps)
        tmp_me = bpy.data.meshes.new_from_object(ev_n)
        tmp_me.transform(ev_n.matrix_world)
        tmp_obj = bpy.data.objects.new(f"__hs_tmp_cut_{idx}", tmp_me)
        _link_to_scene(tmp_obj)
        try:
            bmod = acc_obj.modifiers.new("UnionCutter", "BOOLEAN")
            bmod.operation = "UNION"
            bmod.object = tmp_obj
            bmod.solver = solver
            deps_u = bpy.context.evaluated_depsgraph_get()
            ev_acc = acc_obj.evaluated_get(deps_u)
            new_me = bpy.data.meshes.new_from_object(ev_acc)
            # If MANIFOLD failed on a non-manifold cutter, retry once with EXACT.
            if len(new_me.polygons) == 0 and solver == "MANIFOLD":
                bpy.data.meshes.remove(new_me)
                bmod.solver = "EXACT"
                deps_u = bpy.context.evaluated_depsgraph_get()
                ev_acc = acc_obj.evaluated_get(deps_u)
                new_me = bpy.data.meshes.new_from_object(ev_acc)
            old_me = acc_obj.data
            acc_obj.modifiers.clear()
            acc_obj.data = new_me
            bpy.data.meshes.remove(old_me)
        finally:
            bpy.data.objects.remove(tmp_obj, do_unlink=True)
            bpy.data.meshes.remove(tmp_me)

    acc_obj.display_type = "WIRE"
    acc_obj.hide_render = True
    return acc_obj


def boolean_bevel_wn(
    target_obj,
    cutter_objs,
    *,
    operation: str = "DIFFERENCE",
    solver: str = "MANIFOLD",
    merge_cutters: bool = True,
    min_overshoot: float = 0.001,
    bevel_width: float = 0.005,
    bevel_segments: int = 2,
    bevel_limit: str = "ANGLE",
    bevel_angle_deg: float = 30.0,
    bevel_weight_attr: str = "bevel_weight_edge",
    use_clamp_overlap: bool = False,
    smooth_angle_deg: float = 35.0,
    add_weighted_normal: bool = True,
    wn_mode: str = "FACE_AREA_WITH_ANGLE",
    wn_weight: int = 50,
    aabb_tolerance: float = 1e-4,
    apply_modifiers: bool = False,
    allow_destructive_shapekeys: bool = False,
) -> dict:
    """Build a guarded planar/regular hard-surface Boolean + Bevel + SmoothByAngle + WN stack."""
    _assert_mesh_object(target_obj, "target_obj")
    cutters = [cutter_objs] if hasattr(cutter_objs, "type") else list(cutter_objs)
    if not cutters:
        raise ValueError("cutter_objs must contain at least one mesh object")
    for idx, c in enumerate(cutters):
        _assert_mesh_object(c, f"cutter_objs[{idx}]")

    if solver == "FAST":
        raise ValueError("Legacy solver 'FAST' was removed in Blender 5.x; use 'MANIFOLD' or 'EXACT'.")
    supported = _supported_boolean_solvers()
    solver_used = solver if solver in supported else ("EXACT" if "EXACT" in supported else supported[0])

    _assert_finite((min_overshoot, bevel_width, bevel_angle_deg, smooth_angle_deg, aabb_tolerance), "params")
    if apply_modifiers:
        _guard_shapekeys(target_obj, allow_destructive=allow_destructive_shapekeys)

    pre_lo, pre_hi = world_aabb(target_obj)
    if pre_lo is None or pre_hi is None:
        raise ValueError(f"target_obj '{target_obj.name}' has no evaluated geometry before boolean")

    overshoot_warnings = []
    if operation == "DIFFERENCE" and min_overshoot > 0.0:
        overshoot_warnings = check_cutter_overshoot(target_obj, cutters, min_overshoot=min_overshoot)

    for c in cutters:
        c.display_type = "WIRE"
        c.hide_render = True

    merged_cutter = None
    cutter_collection = None
    if len(cutters) == 1:
        operand_obj = cutters[0]
    elif merge_cutters:
        merged_cutter = _merge_cutters_union(cutters, solver_used, f"{target_obj.name}_CuttersMerged")
        operand_obj = merged_cutter
        for c in cutters:
            c.hide_viewport = True
    else:
        cutter_collection = bpy.data.collections.new(f"{target_obj.name}_Cutters")
        bpy.context.scene.collection.children.link(cutter_collection)
        for c in cutters:
            for col in list(c.users_collection):
                col.objects.unlink(c)
            cutter_collection.objects.link(c)
        operand_obj = None

    _set_smooth_polygons(target_obj.data)
    added_mods = []

    bmod = target_obj.modifiers.new(f"HS_Bool_{operation}", "BOOLEAN")
    bmod.operation = operation
    bmod.solver = solver_used
    if cutter_collection is not None:
        bmod.operand_type = "COLLECTION"
        bmod.collection = cutter_collection
    else:
        bmod.operand_type = "OBJECT"
        bmod.object = operand_obj
    added_mods.append(bmod.name)

    # Post-boolean world-AABB degeneracy guard (evaluated BEFORE bevel alters bounds).
    post_lo, post_hi = world_aabb(target_obj)
    post_bool_metrics = eval_mesh_summary(target_obj)
    aabb_guard_ok = True
    aabb_message = "ok"
    if post_lo is None or post_hi is None or post_bool_metrics["faces"] == 0:
        aabb_guard_ok = False
        aabb_message = "boolean evaluated to empty mesh (0 faces)"
    elif operation in ("DIFFERENCE", "INTERSECT"):
        expanded = (
            post_lo.x < pre_lo.x - aabb_tolerance
            or post_lo.y < pre_lo.y - aabb_tolerance
            or post_lo.z < pre_lo.z - aabb_tolerance
            or post_hi.x > pre_hi.x + aabb_tolerance
            or post_hi.y > pre_hi.y + aabb_tolerance
            or post_hi.z > pre_hi.z + aabb_tolerance
        )
        if expanded:
            aabb_guard_ok = False
            aabb_message = (
                f"{operation} expanded world AABB outside target bounds "
                "(likely silent solver degradation into UNION on self-intersecting input)"
            )

    if bevel_limit != "NONE" and bevel_width > 0.0:
        bev = target_obj.modifiers.new("HS_Bevel", "BEVEL")
        bev.width = float(bevel_width)
        bev.segments = int(bevel_segments)
        bev.miter_outer = "MITER_ARC"
        bev.loop_slide = False
        bev.use_clamp_overlap = bool(use_clamp_overlap)
        if bevel_limit == "WEIGHT":
            bev.limit_method = "WEIGHT"
            if hasattr(bev, "edge_weight"):
                bev.edge_weight = bevel_weight_attr
        else:
            bev.limit_method = "ANGLE"
            bev.angle_limit = math.radians(bevel_angle_deg)
        added_mods.append(bev.name)

    smooth_backend = attach_smooth_by_angle(target_obj, angle_deg=smooth_angle_deg, use_modifier=True, mod_name="HS_SmoothByAngle")
    if smooth_backend.startswith("modifier:"):
        added_mods.append(smooth_backend.split(":", 1)[1])

    if add_weighted_normal:
        wn = target_obj.modifiers.new("HS_WeightedNormal", "WEIGHTED_NORMAL")
        wn.mode = wn_mode
        wn.weight = int(wn_weight)
        wn.keep_sharp = True
        added_mods.append(wn.name)

    final_metrics = eval_mesh_summary(target_obj)

    if apply_modifiers:
        deps = bpy.context.evaluated_depsgraph_get()
        ev = target_obj.evaluated_get(deps)
        baked = bpy.data.meshes.new_from_object(ev)
        old_me = target_obj.data
        target_obj.modifiers.clear()
        target_obj.data = baked
        if old_me.users == 0:
            bpy.data.meshes.remove(old_me)

    status = "pass"
    if not aabb_guard_ok or final_metrics["faces"] == 0:
        status = "fail"
    elif overshoot_warnings or final_metrics["non_manifold_edges"] > 0:
        status = "degraded"

    return {
        "status": status,
        "target": target_obj.name,
        "operation": operation,
        "solver_used": solver_used,
        "merged_cutter": merged_cutter.name if merged_cutter else None,
        "overshoot_warnings": overshoot_warnings,
        "aabb_guard_ok": aabb_guard_ok,
        "aabb_message": aabb_message,
        "pre_aabb": ([round(x, 6) for x in pre_lo], [round(x, 6) for x in pre_hi]),
        "post_aabb": (
            ([round(x, 6) for x in post_lo], [round(x, 6) for x in post_hi])
            if post_lo is not None and post_hi is not None
            else None
        ),
        "smooth_backend": smooth_backend,
        "modifiers": added_mods,
        "metrics": final_metrics,
    }


# ---------------------------------------------------------------------------
# 2. Body-Derived Curved Carapace + Shell-Masked DataTransfer(CUSTOM_NORMAL)
# ---------------------------------------------------------------------------


def _interp_smooth_guide_normal(g_me, poly_idx: int, hit_local: Vector) -> Vector:
    """Compute inverse-distance interpolated smooth vertex normal on a guide polygon."""
    poly = g_me.polygons[poly_idx]
    acc = Vector((0.0, 0.0, 0.0))
    for vi in poly.vertices:
        v = g_me.vertices[vi]
        d = (hit_local - v.co).length
        if d < 1e-8:
            return Vector(v.normal).normalized()
        acc += Vector(v.normal) / d
    return acc.normalized() if acc.length > 1e-8 else Vector(poly.normal).normalized()


def _measure_carapace_normal_error(patch_obj, guide_obj, shell_vg_name: str, rim_vg_name: str = "Solidify_Rim") -> dict:
    """Measure outer-shell interior loop normal angular deviation relative to guide_obj."""
    deps = bpy.context.evaluated_depsgraph_get()
    p_ev = patch_obj.evaluated_get(deps)
    g_ev = guide_obj.evaluated_get(deps)
    p_me = p_ev.to_mesh()
    g_me = g_ev.to_mesh()
    if p_me is None or g_me is None:
        if p_me is not None:
            p_ev.to_mesh_clear()
        if g_me is not None:
            g_ev.to_mesh_clear()
        return {"evaluated_loops": 0, "max_error_deg": None, "mean_error_deg": None, "gt3deg_loops": 0}
    try:
        vg_s = patch_obj.vertex_groups.get(shell_vg_name)
        vg_r = patch_obj.vertex_groups.get(rim_vg_name)
        vg_s_idx = vg_s.index if vg_s is not None else -1
        vg_r_idx = vg_r.index if vg_r is not None else -1
        shell_verts = set()
        rim_verts = set()
        for v in p_me.vertices:
            for g in v.groups:
                if g.group == vg_s_idx and g.weight > 0.5:
                    shell_verts.add(v.index)
                if g.group == vg_r_idx and g.weight > 0.5:
                    rim_verts.add(v.index)

        p_mw = p_ev.matrix_world
        p_nmat = p_mw.inverted_safe().transposed().to_3x3()
        g_mw = g_ev.matrix_world
        g_inv = g_mw.inverted_safe()
        g_nmat = g_inv.transposed().to_3x3()

        corner_normals = getattr(p_me, "corner_normals", None)
        if corner_normals is None and hasattr(p_me, "calc_normals_split"):
            p_me.calc_normals_split()

        errors = []
        for poly in p_me.polygons:
            if shell_verts:
                # Measure pure outer-shell interior polygons (exclude shared rim/bevel ring).
                if not all(vi in shell_verts and vi not in rim_verts for vi in poly.vertices):
                    continue
            for li in poly.loop_indices:
                vi = p_me.loops[li].vertex_index
                if corner_normals is not None:
                    ln_local = Vector(corner_normals[li].vector)
                else:
                    ln_local = Vector(p_me.loops[li].normal)
                ln_world = (p_nmat @ ln_local).normalized()
                if ln_world.length < 1e-8:
                    continue
                p_world = p_mw @ p_me.vertices[vi].co
                p_guide_local = g_inv @ p_world
                ok, loc, g_n_local, fidx = g_ev.closest_point_on_mesh(p_guide_local)
                if not ok:
                    continue
                smooth_local = _interp_smooth_guide_normal(g_me, fidx, loc)
                gn_world = (g_nmat @ smooth_local).normalized()
                if gn_world.length < 1e-8:
                    continue
                dot = max(-1.0, min(1.0, ln_world.dot(gn_world)))
                errors.append(math.degrees(math.acos(dot)))

        if not errors:
            return {"evaluated_loops": 0, "max_error_deg": None, "mean_error_deg": None, "gt3deg_loops": 0}
        return {
            "evaluated_loops": len(errors),
            "max_error_deg": round(max(errors), 4),
            "mean_error_deg": round(sum(errors) / len(errors), 4),
            "gt3deg_loops": sum(1 for e in errors if e > 3.0),
        }
    finally:
        p_ev.to_mesh_clear()
        g_ev.to_mesh_clear()


def curved_carapace_transfer(
    patch_obj,
    guide_obj,
    *,
    subsurf_levels: int = 2,
    shrinkwrap_offset: float = 0.01,
    shrinkwrap_method: str = "NEAREST_SURFACEPOINT",
    wrap_mode: str = "OUTSIDE_SURFACE",
    thickness: float = 0.02,
    bevel_width: float = 0.004,
    bevel_segments: int = 2,
    bevel_angle_deg: float = 35.0,
    smooth_angle_deg: float = 38.0,
    rim_material_index: int = 1,
    shell_vg_name: str = "Solidify_Shell",
    rim_vg_name: str = "Solidify_Rim",
    transfer_max_distance: float = 0.0,
) -> dict:
    """Build SubD -> Shrinkwrap -> Solidify(Shell/Rim VG) -> Bevel -> Shell-Masked DataTransfer."""
    _assert_mesh_object(patch_obj, "patch_obj")
    _assert_mesh_object(guide_obj, "guide_obj")
    _assert_finite((shrinkwrap_offset, thickness, bevel_width, bevel_angle_deg, smooth_angle_deg, transfer_max_distance), "params")

    _set_smooth_polygons(patch_obj.data)
    _set_smooth_polygons(guide_obj.data)

    vg_shell = patch_obj.vertex_groups.get(shell_vg_name) or patch_obj.vertex_groups.new(name=shell_vg_name)
    vg_rim = patch_obj.vertex_groups.get(rim_vg_name) or patch_obj.vertex_groups.new(name=rim_vg_name)

    mods = []
    if subsurf_levels > 0:
        sub = patch_obj.modifiers.new("HS_Subsurf", "SUBSURF")
        sub.levels = int(subsurf_levels)
        sub.render_levels = int(subsurf_levels)
        mods.append(sub.name)

    sw = patch_obj.modifiers.new("HS_Shrinkwrap", "SHRINKWRAP")
    sw.target = guide_obj
    sw.wrap_method = shrinkwrap_method
    sw.wrap_mode = wrap_mode
    sw.offset = float(shrinkwrap_offset)
    mods.append(sw.name)

    sol = patch_obj.modifiers.new("HS_Solidify", "SOLIDIFY")
    sol.thickness = float(thickness)
    sol.offset = 1.0  # Grow outward from cleared shell so inner surface never clips guide.
    sol.use_even_offset = True
    sol.use_rim = True
    if rim_material_index > 0:
        sol.material_offset_rim = int(rim_material_index)
    sol.shell_vertex_group = vg_shell.name
    sol.rim_vertex_group = vg_rim.name
    mods.append(sol.name)

    if bevel_width > 0.0:
        bev = patch_obj.modifiers.new("HS_Bevel", "BEVEL")
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(bevel_angle_deg)
        bev.width = float(bevel_width)
        bev.segments = int(bevel_segments)
        bev.miter_outer = "MITER_ARC"
        bev.loop_slide = False
        bev.use_clamp_overlap = True
        mods.append(bev.name)

    smooth_backend = attach_smooth_by_angle(patch_obj, angle_deg=smooth_angle_deg, use_modifier=True, mod_name="HS_SmoothByAngle")
    if smooth_backend.startswith("modifier:"):
        mods.append(smooth_backend.split(":", 1)[1])

    dt = patch_obj.modifiers.new("HS_DataTransfer_ShellNormals", "DATA_TRANSFER")
    dt.object = guide_obj
    dt.use_loop_data = True
    dt.data_types_loops = {"CUSTOM_NORMAL"}
    dt.loop_mapping = "POLYINTERP_NEAREST"
    dt.vertex_group = vg_shell.name
    if transfer_max_distance > 0.0:
        dt.use_max_distance = True
        dt.max_distance = float(transfer_max_distance)
    mods.append(dt.name)

    metrics = eval_mesh_summary(patch_obj)
    normal_check = _measure_carapace_normal_error(patch_obj, guide_obj, vg_shell.name, vg_rim.name)
    status = "pass"
    if metrics["faces"] == 0:
        status = "fail"
    elif metrics["non_manifold_edges"] > 0 or (normal_check["max_error_deg"] is not None and normal_check["max_error_deg"] > 3.0):
        status = "degraded"

    return {
        "status": status,
        "patch": patch_obj.name,
        "guide": guide_obj.name,
        "modifiers": mods,
        "metrics": metrics,
        "normal_check": normal_check,
    }


# ---------------------------------------------------------------------------
# 3. 2D-Lattice Shrinkwrap (Wrap Thick 3D Relief onto Curved Hulls)
# ---------------------------------------------------------------------------


def wrap_relief_via_2d_lattice(
    relief_obj,
    surface_obj,
    *,
    u_res: int = 14,
    v_res: int = 14,
    w_res: int = 1,
    thin_axis: str = "AUTO",
    wrap_method: str = "NEAREST_SURFACEPOINT",
    wrap_mode: str = "ON_SURFACE",
    offset: float = 0.0,
    surface_vertex_group: str = "",
    lattice_name: str | None = None,
) -> dict:
    """Wrap thick 3D relief onto a curved surface via a flat Lattice + Shrinkwrap."""
    _assert_mesh_object(relief_obj, "relief_obj")
    _assert_mesh_object(surface_obj, "surface_obj")
    _assert_finite(offset, "offset")

    lo, hi = world_aabb(relief_obj)
    if lo is None or hi is None:
        raise ValueError(f"relief_obj '{relief_obj.name}' has no geometry")
    size = hi - lo
    center = (lo + hi) * 0.5
    dims = [max(size.x, 1e-4), max(size.y, 1e-4), max(size.z, 1e-4)]

    if thin_axis == "AUTO":
        thin_idx = min(range(3), key=lambda i: dims[i])
    else:
        thin_idx = {"X": 0, "Y": 1, "Z": 2}[thin_axis.upper()]

    lat_name = lattice_name or f"{relief_obj.name}_2DLattice"
    lat_data = bpy.data.lattices.new(lat_name)
    res = [u_res, v_res, w_res]
    if thin_idx == 0:
        lat_data.points_u, lat_data.points_v, lat_data.points_w = w_res, u_res, v_res
    elif thin_idx == 1:
        lat_data.points_u, lat_data.points_v, lat_data.points_w = u_res, w_res, v_res
    else:
        lat_data.points_u, lat_data.points_v, lat_data.points_w = u_res, v_res, w_res

    lat_obj = bpy.data.objects.new(lat_name, lat_data)
    _link_to_scene(lat_obj)
    lat_obj.location = center
    # Slightly pad planar axes so all relief vertices lie inside the lattice cage.
    scale_vec = Vector((dims[0], dims[1], dims[2]))
    for i in range(3):
        if i != thin_idx:
            scale_vec[i] *= 1.04
    lat_obj.scale = scale_vec

    sw = lat_obj.modifiers.new("HS_LatticeShrinkwrap", "SHRINKWRAP")
    sw.target = surface_obj
    sw.wrap_method = wrap_method
    sw.wrap_mode = wrap_mode
    sw.offset = float(offset)
    if surface_vertex_group:
        sw.vertex_group = surface_vertex_group

    lmod = relief_obj.modifiers.new("HS_LatticeWrap", "LATTICE")
    lmod.object = lat_obj

    after_lo, after_hi = world_aabb(relief_obj)
    return {
        "status": "pass" if after_lo is not None else "fail",
        "relief": relief_obj.name,
        "surface": surface_obj.name,
        "lattice": lat_obj.name,
        "thin_axis": ("X", "Y", "Z")[thin_idx],
        "lattice_resolution": (lat_data.points_u, lat_data.points_v, lat_data.points_w),
        "metrics": eval_mesh_summary(relief_obj),
        "after_aabb": (
            ([round(x, 6) for x in after_lo], [round(x, 6) for x in after_hi])
            if after_lo is not None
            else None
        ),
    }


# ---------------------------------------------------------------------------
# 4. Crested Filigree Curve (5-Point Flat-Base Roof Profile + Weld + SBA)
# ---------------------------------------------------------------------------


def _build_5pt_crested_profile(name: str, width: float, height: float, shoulder_ratio: float = 0.18):
    """Create a 5-point flat-base crested roof 2D POLY curve profile."""
    hw = float(width) * 0.5
    h = float(height)
    sh = h * float(shoulder_ratio)
    pts = [
        (-hw, 0.0, 0.0, 1.0),
        (-hw * 0.85, sh, 0.0, 1.0),
        (0.0, h, 0.0, 1.0),
        (hw * 0.85, sh, 0.0, 1.0),
        (hw, 0.0, 0.0, 1.0),
    ]
    pdata = bpy.data.curves.new(name, type="CURVE")
    pdata.dimensions = "2D"
    sp = pdata.splines.new("POLY")
    sp.points.add(len(pts) - 1)
    for i, co in enumerate(pts):
        sp.points[i].co = co
    sp.use_cyclic_u = True
    pobj = bpy.data.objects.new(name, pdata)
    _link_to_scene(pobj)
    pobj.hide_render = True
    return pobj


def _measure_ridge_dihedrals(obj) -> dict:
    deps = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(deps)
    me = ev.to_mesh()
    if me is None:
        return {"max_dihedral_deg": 0.0, "ridge_edges_gt35": 0}
    bm = bmesh.new()
    try:
        bm.from_mesh(me)
        angles = [math.degrees(e.calc_face_angle(0.0)) for e in bm.edges if len(e.link_faces) == 2]
        return {
            "max_dihedral_deg": round(max(angles), 2) if angles else 0.0,
            "ridge_edges_gt35": sum(1 for a in angles if a > 35.0),
        }
    finally:
        bm.free()
        ev.to_mesh_clear()


def crested_filigree_curve(
    name: str,
    control_points: Sequence,
    *,
    radii: Sequence[float] | None = None,
    spline_type: str = "BEZIER",
    profile_width: float = 0.024,
    profile_height: float = 0.022,
    shoulder_ratio: float = 0.18,
    resolution_u: int = 20,
    smooth_angle_deg: float = 40.0,
    use_geonodes: bool = False,
    miter_scale: bool = True,
    weld_threshold: float = 1e-4,
    target_surface=None,
    surface_offset: float = 0.0005,
    shrinkwrap_on_spline: bool = False,
    cyclic: bool = False,
) -> dict:
    """Create a baroque/ornate crested-roof curve with watertight caps and sharp ridge shading.

    Supports both ``BEZIER`` and ``NURBS`` (automatically sets ``use_bezier_u=False`` and
    ``use_endpoint_u=True`` to avoid Blender's Bezier-to-NURBS kink/drop-point trap).
    In GeoNodes mode, explicitly links ``GeometryNodeInputRadius -> CurveToMesh.Scale``
    and enables ``Miter Scale`` (when available in Blender 5.3+) to prevent corner pinching.
    """
    if len(control_points) < 2:
        raise ValueError("control_points must contain at least 2 points")
    st_upper = str(spline_type).upper()
    if st_upper not in ("BEZIER", "NURBS"):
        raise ValueError(f"spline_type must be 'BEZIER' or 'NURBS', got {spline_type!r}")
    _assert_finite((profile_width, profile_height, shoulder_ratio, smooth_angle_deg, weld_threshold, surface_offset), "params")

    coords = []
    pt_radii = []
    for idx, item in enumerate(control_points):
        if len(item) == 2 and not isinstance(item[0], (int, float)):
            co, rad = item
        else:
            co = item
            rad = radii[idx] if radii is not None else 1.0
        _assert_finite(co, f"control_points[{idx}]")
        _assert_finite(rad, f"radii[{idx}]")
        coords.append(Vector(co))
        pt_radii.append(float(rad))

    # Optional surface projection onto target_surface prior to curve creation.
    if target_surface is not None:
        _assert_mesh_object(target_surface, "target_surface")
        if not shrinkwrap_on_spline:
            deps = bpy.context.evaluated_depsgraph_get()
            t_ev = target_surface.evaluated_get(deps)
            mw = t_ev.matrix_world
            inv = mw.inverted_safe()
            nmat = inv.transposed().to_3x3()
            snapped = []
            for p in coords:
                ok, loc, nrm, _fi = t_ev.closest_point_on_mesh(inv @ p)
                if ok:
                    pw = mw @ loc
                    nw = (nmat @ nrm).normalized()
                    snapped.append(pw + nw * surface_offset)
                else:
                    snapped.append(p)
            coords = snapped

    prof_obj = _build_5pt_crested_profile(
        f"{name}_CrestProfile5Pt",
        width=profile_width,
        height=profile_height,
        shoulder_ratio=shoulder_ratio,
    )

    cdata = bpy.data.curves.new(f"{name}_Curve", type="CURVE")
    cdata.dimensions = "3D"
    cdata.resolution_u = int(resolution_u)
    cdata.twist_mode = "MINIMUM"

    if st_upper == "NURBS":
        nsp = cdata.splines.new("NURBS")
        nsp.points.add(len(coords) - 1)
        for i, (pos, rad) in enumerate(zip(coords, pt_radii)):
            pt = nsp.points[i]
            pt.co = (pos.x, pos.y, pos.z, 1.0)
            pt.radius = rad
            pt.tilt = 0.0
        nsp.order_u = min(4, len(coords))
        nsp.use_bezier_u = False
        nsp.use_endpoint_u = not bool(cyclic)
        nsp.use_cyclic_u = bool(cyclic)
    else:
        bsp = cdata.splines.new("BEZIER")
        bsp.bezier_points.add(len(coords) - 1)
        for i, (pos, rad) in enumerate(zip(coords, pt_radii)):
            bp = bsp.bezier_points[i]
            bp.co = pos
            bp.handle_left_type = "AUTO"
            bp.handle_right_type = "AUTO"
            bp.radius = rad
            bp.tilt = 0.0
        bsp.use_cyclic_u = bool(cyclic)

    curve_obj = bpy.data.objects.new(name, cdata)
    _link_to_scene(curve_obj)

    if target_surface is not None and shrinkwrap_on_spline:
        sw = curve_obj.modifiers.new("HS_SplineShrinkwrap", "SHRINKWRAP")
        sw.target = target_surface
        sw.wrap_method = "NEAREST_SURFACEPOINT"
        sw.wrap_mode = "ABOVE_SURFACE"
        sw.offset = float(surface_offset)
        sw.use_apply_on_spline = True

    if use_geonodes:
        ng = bpy.data.node_groups.new(f"GN_{name}_Crest", "GeometryNodeTree")
        ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
        ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")

        n_in = ng.nodes.new("NodeGroupInput")
        n_out = ng.nodes.new("NodeGroupOutput")
        n_prof = ng.nodes.new("GeometryNodeObjectInfo")
        n_prof.inputs["Object"].default_value = prof_obj
        n_rad = ng.nodes.new("GeometryNodeInputRadius")
        n_c2m = ng.nodes.new("GeometryNodeCurveToMesh")
        n_c2m.inputs["Fill Caps"].default_value = True
        if "Miter Scale" in n_c2m.inputs:
            n_c2m.inputs["Miter Scale"].default_value = bool(miter_scale)

        n_merge = ng.nodes.new("GeometryNodeMergeByDistance")
        n_merge.inputs["Distance"].default_value = float(weld_threshold)

        n_smooth = ng.nodes.new("GeometryNodeSetShadeSmooth")
        n_smooth.inputs["Shade Smooth"].default_value = True

        links = ng.links
        links.new(n_in.outputs["Geometry"], n_c2m.inputs["Curve"])
        links.new(n_prof.outputs["Geometry"], n_c2m.inputs["Profile Curve"])
        # Critical Blender 5.3 explicit Radius -> Scale link!
        if "Scale" in n_c2m.inputs:
            links.new(n_rad.outputs["Radius"], n_c2m.inputs["Scale"])
        links.new(n_c2m.outputs["Mesh"], n_merge.inputs["Geometry"])
        links.new(n_merge.outputs["Geometry"], n_smooth.inputs["Geometry"])
        links.new(n_smooth.outputs["Geometry"], n_out.inputs["Geometry"])

        gmod = curve_obj.modifiers.new("HS_GN_CrestSweep", "NODES")
        gmod.node_group = ng
        attach_smooth_by_angle(curve_obj, angle_deg=smooth_angle_deg, use_modifier=True, mod_name="HS_SmoothByAngle")
    else:
        cdata.bevel_mode = "OBJECT"
        cdata.bevel_object = prof_obj
        cdata.use_fill_caps = True
        weld = curve_obj.modifiers.new("HS_WeldCaps", "WELD")
        weld.merge_threshold = float(weld_threshold)
        attach_smooth_by_angle(curve_obj, angle_deg=smooth_angle_deg, use_modifier=True, mod_name="HS_SmoothByAngle")

    metrics = eval_mesh_summary(curve_obj)
    ridges = _measure_ridge_dihedrals(curve_obj)
    status = "pass"
    if metrics["faces"] == 0:
        status = "fail"
    elif metrics["non_manifold_edges"] > 0 or ridges["ridge_edges_gt35"] == 0:
        status = "degraded"

    return {
        "status": status,
        "object": curve_obj,
        "object_name": curve_obj.name,
        "profile_object": prof_obj,
        "profile_name": prof_obj.name,
        "spline_type": st_upper,
        "mode": "geonodes" if use_geonodes else "curve_bevel",
        "metrics": metrics,
        "ridges": ridges,
    }


# ---------------------------------------------------------------------------
# 5. Viscous Organic Drip / Overlay via Blender 5.3 OpenVDB SDF + 4.x Fallback
# ---------------------------------------------------------------------------


def _estimate_sdf_voxels(source_obj, core_obj, voxel_size: float, band_width: int) -> int:
    """Estimate voxel cell count across active operand world AABBs to prevent OOM freezes."""
    pad = float(voxel_size) * max(int(band_width), 2)
    extra_r = 0.0
    if source_obj.type == "CURVE" and source_obj.data.splines:
        radii = []
        for sp in source_obj.data.splines:
            if sp.type == "BEZIER":
                radii.extend(bp.radius for bp in sp.bezier_points)
            else:
                radii.extend(pt.radius for pt in sp.points)
        if radii:
            extra_r = max(radii)

    def _box_cells(obj, margin: float) -> int:
        lo, hi = world_aabb(obj)
        if lo is None or hi is None:
            # Fallback to bound_box for curves without evaluated mesh yet.
            pts = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
            lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
            hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        sx = max((hi.x - lo.x) + 2.0 * margin, voxel_size)
        sy = max((hi.y - lo.y) + 2.0 * margin, voxel_size)
        sz = max((hi.z - lo.z) + 2.0 * margin, voxel_size)
        return int(math.ceil(sx / voxel_size) * math.ceil(sy / voxel_size) * math.ceil(sz / voxel_size))

    total = _box_cells(source_obj, pad + extra_r)
    if core_obj is not None:
        total += _box_cells(core_obj, pad)
    return total


def sdf_drip_overlay(
    source_obj,
    core_obj=None,
    *,
    operation: str = "DIFFERENCE",
    voxel_size: float = 0.008,
    band_width: int = 4,
    smooth_mode: str = "MEAN",
    smooth_width: int = 2,
    smooth_iterations: int = 3,
    fillet_iterations: int = 0,
    adaptivity: float = 0.02,
    profile_resolution: int = 12,
    max_voxels: int = DEFAULT_MAX_VOXELS,
    force_fallback: bool = False,
) -> dict:
    """Create watertight organic drips/overlays using Blender 5.3 OpenVDB SDF or 4.x Voxel Remesh."""
    if source_obj is None or source_obj.type not in ("CURVE", "MESH"):
        raise TypeError("source_obj must be a CURVE or MESH object")
    if core_obj is not None:
        _assert_mesh_object(core_obj, "core_obj")
    if operation not in ("DIFFERENCE", "UNION", "INTERSECT"):
        raise ValueError(f"Unsupported SDF boolean operation: {operation!r}")
    _assert_finite((voxel_size, adaptivity), "params")
    if voxel_size <= 0.0:
        raise ValueError("voxel_size must be > 0")

    est_voxels = _estimate_sdf_voxels(source_obj, core_obj, voxel_size, band_width)
    if est_voxels > max_voxels:
        scale_up = (est_voxels / float(max_voxels)) ** (1.0 / 3.0)
        rec_voxel = round(voxel_size * scale_up * 1.05, 5)
        raise ValueError(
            f"Voxel budget exceeded: estimated {est_voxels:,} cells > limit {max_voxels:,}. "
            f"Increase voxel_size to at least {rec_voxel}."
        )

    use_sdf_5x = (not force_fallback) and _has_sdf_grid_nodes()
    backend = "sdf_grid_5x" if use_sdf_5x else "voxel_remesh_fallback"

    if use_sdf_5x:
        ng = bpy.data.node_groups.new(f"GN_{source_obj.name}_SDFDrip", "GeometryNodeTree")
        ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
        ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
        L = ng.links

        n_in = ng.nodes.new("NodeGroupInput")
        n_out = ng.nodes.new("NodeGroupOutput")

        if source_obj.type == "CURVE":
            n_prof = ng.nodes.new("GeometryNodeCurvePrimitiveCircle")
            n_prof.inputs["Resolution"].default_value = int(profile_resolution)
            n_prof.inputs["Radius"].default_value = 1.0
            n_rad = ng.nodes.new("GeometryNodeInputRadius")
            n_c2m = ng.nodes.new("GeometryNodeCurveToMesh")
            n_c2m.inputs["Fill Caps"].default_value = True
            L.new(n_in.outputs["Geometry"], n_c2m.inputs["Curve"])
            L.new(n_prof.outputs["Curve"], n_c2m.inputs["Profile Curve"])
            if "Scale" in n_c2m.inputs:
                L.new(n_rad.outputs["Radius"], n_c2m.inputs["Scale"])
            mesh_out_sock = n_c2m.outputs["Mesh"]
        else:
            mesh_out_sock = n_in.outputs["Geometry"]

        n_m2sdf = ng.nodes.new("GeometryNodeMeshToSDFGrid")
        n_m2sdf.inputs["Voxel Size"].default_value = float(voxel_size)
        n_m2sdf.inputs["Band Width"].default_value = int(band_width)
        L.new(mesh_out_sock, n_m2sdf.inputs["Mesh"])
        grid_sock = n_m2sdf.outputs["SDF Grid"]

        def _attach_sdf_smooth(sock):
            if smooth_iterations > 0 and smooth_mode == "MEAN" and hasattr(bpy.types, "GeometryNodeSDFGridMean"):
                n_sm = ng.nodes.new("GeometryNodeSDFGridMean")
                n_sm.inputs["Width"].default_value = int(smooth_width)
                n_sm.inputs["Iterations"].default_value = int(smooth_iterations)
                L.new(sock, n_sm.inputs["Grid"])
                return n_sm.outputs["Grid"]
            if smooth_iterations > 0 and smooth_mode == "MEAN_CURVATURE" and hasattr(bpy.types, "GeometryNodeSDFGridMeanCurvature"):
                n_sm = ng.nodes.new("GeometryNodeSDFGridMeanCurvature")
                n_sm.inputs["Iterations"].default_value = int(smooth_iterations)
                L.new(sock, n_sm.inputs["Grid"])
                return n_sm.outputs["Grid"]
            return sock

        # For DIFFERENCE overlays against a hard core, melt/smooth the organic source FIRST
        # so thin carved edges never get eroded away, while keeping razor-crisp core contact.
        if core_obj is not None and operation == "DIFFERENCE":
            grid_sock = _attach_sdf_smooth(grid_sock)

        if core_obj is not None:
            n_core_info = ng.nodes.new("GeometryNodeObjectInfo")
            n_core_info.transform_space = "RELATIVE"
            n_core_info.inputs["Object"].default_value = core_obj
            n_core_sdf = ng.nodes.new("GeometryNodeMeshToSDFGrid")
            n_core_sdf.inputs["Voxel Size"].default_value = float(voxel_size)
            n_core_sdf.inputs["Band Width"].default_value = int(band_width)
            L.new(n_core_info.outputs["Geometry"], n_core_sdf.inputs["Mesh"])

            n_bool = ng.nodes.new("GeometryNodeSDFGridBoolean")
            n_bool.operation = operation
            if operation == "DIFFERENCE":
                L.new(grid_sock, n_bool.inputs["Grid 1"])
                L.new(n_core_sdf.outputs["SDF Grid"], n_bool.inputs["Grid 2"])
            else:
                # UNION / INTERSECT disable Grid 1 and accept multiple links on multi-input 'Grid' (inputs[1]).
                multi_sock = n_bool.inputs[1]
                L.new(grid_sock, multi_sock)
                L.new(n_core_sdf.outputs["SDF Grid"], multi_sock)
            grid_sock = n_bool.outputs["Grid"]

        if fillet_iterations > 0 and hasattr(bpy.types, "GeometryNodeSDFGridFillet"):
            n_fil = ng.nodes.new("GeometryNodeSDFGridFillet")
            n_fil.inputs["Iterations"].default_value = int(fillet_iterations)
            L.new(grid_sock, n_fil.inputs["Grid"])
            grid_sock = n_fil.outputs["Grid"]

        if core_obj is None or operation != "DIFFERENCE":
            grid_sock = _attach_sdf_smooth(grid_sock)

        n_g2m = ng.nodes.new("GeometryNodeGridToMesh")
        # CRITICAL: SDF zero-crossing is 0.0 (default 0.1 erodes/vanishes thin drips).
        n_g2m.inputs["Threshold"].default_value = 0.0
        n_g2m.inputs["Adaptivity"].default_value = float(adaptivity)
        L.new(grid_sock, n_g2m.inputs["Grid"])

        n_shade = ng.nodes.new("GeometryNodeSetShadeSmooth")
        n_shade.inputs["Shade Smooth"].default_value = True
        L.new(n_g2m.outputs["Mesh"], n_shade.inputs["Geometry"])
        L.new(n_shade.outputs["Geometry"], n_out.inputs["Geometry"])

        mod = source_obj.modifiers.new("HS_SDF_Drip", "NODES")
        mod.node_group = ng
        mod_names = [mod.name]
    else:
        # Blender 4.x fallback: CurveToMesh (if curve) -> Voxel Remesh -> Smooth -> optional Boolean.
        mod_names = []
        if source_obj.type == "CURVE":
            ng = bpy.data.node_groups.new(f"GN_{source_obj.name}_CurveTube", "GeometryNodeTree")
            ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
            ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
            L = ng.links
            n_in = ng.nodes.new("NodeGroupInput")
            n_out = ng.nodes.new("NodeGroupOutput")
            n_prof = ng.nodes.new("GeometryNodeCurvePrimitiveCircle")
            n_prof.inputs["Resolution"].default_value = int(profile_resolution)
            n_prof.inputs["Radius"].default_value = 1.0
            n_rad = ng.nodes.new("GeometryNodeInputRadius")
            n_c2m = ng.nodes.new("GeometryNodeCurveToMesh")
            n_c2m.inputs["Fill Caps"].default_value = True
            L.new(n_in.outputs["Geometry"], n_c2m.inputs["Curve"])
            L.new(n_prof.outputs["Curve"], n_c2m.inputs["Profile Curve"])
            if "Scale" in n_c2m.inputs:
                L.new(n_rad.outputs["Radius"], n_c2m.inputs["Scale"])
            L.new(n_c2m.outputs["Mesh"], n_out.inputs["Geometry"])
            gmod = source_obj.modifiers.new("HS_CurveToMesh", "NODES")
            gmod.node_group = ng
            mod_names.append(gmod.name)

        rm = source_obj.modifiers.new("HS_VoxelRemesh", "REMESH")
        rm.mode = "VOXEL"
        rm.voxel_size = float(voxel_size)
        rm.use_smooth_shade = True
        mod_names.append(rm.name)

        if smooth_iterations > 0:
            sm = source_obj.modifiers.new("HS_VoxelSmooth", "SMOOTH")
            sm.factor = 0.5
            sm.iterations = int(max(smooth_iterations, 1))
            mod_names.append(sm.name)

        if core_obj is not None:
            bm = source_obj.modifiers.new("HS_FallbackBool", "BOOLEAN")
            bm.operation = operation
            bm.object = core_obj
            supported = _supported_boolean_solvers()
            bm.solver = "MANIFOLD" if "MANIFOLD" in supported else "EXACT"
            mod_names.append(bm.name)

    metrics = eval_mesh_summary(source_obj)
    status = "pass"
    if metrics["faces"] == 0:
        status = "fail"
    elif metrics["non_manifold_edges"] > 0:
        status = "degraded"

    return {
        "status": status,
        "object": source_obj.name,
        "core": core_obj.name if core_obj else None,
        "backend": backend,
        "estimated_voxels": est_voxels,
        "max_voxels": max_voxels,
        "modifiers": mod_names,
        "metrics": metrics,
    }


# ---------------------------------------------------------------------------
# 6. Parallel-Transport Sweep + Circumradius Bend-Radius Pre-Check
# ---------------------------------------------------------------------------


def _compute_bend_radii(pts: Sequence[Vector], closed: bool = False) -> list[tuple[int, float]]:
    """Compute effective safe bend radius min(circumradius, miter-inscribed radius) at each corner."""
    n = len(pts)
    radii = []
    indices = range(n) if closed else range(1, n - 1)
    for i in indices:
        p_prev = pts[(i - 1) % n]
        p_curr = pts[i]
        p_next = pts[(i + 1) % n]
        v1 = p_curr - p_prev
        v2 = p_next - p_curr
        a = v1.length
        b = v2.length
        c = (p_next - p_prev).length
        if a < 1e-12 or b < 1e-12:
            radii.append((i, 0.0))
            continue
        cos_turn = max(-1.0, min(1.0, v1.normalized().dot(v2.normalized())))
        # Hairpin reversal (~180 deg turn) has 0 bend radius.
        if cos_turn < -0.999999:
            radii.append((i, 0.0))
            continue
        area = 0.5 * v1.cross(v2).length
        if area < 1e-12:
            radii.append((i, math.inf))
            continue
        r_circ = (a * b * c) / (4.0 * area)
        # Exterior turn angle phi in (0, pi); miter fold occurs when profile_half_width * tan(phi/2) > min(a, b).
        phi = math.acos(cos_turn)
        tan_half = math.tan(phi * 0.5)
        r_miter = (min(a, b) / tan_half) if tan_half > 1e-12 else math.inf
        radii.append((i, min(r_circ, r_miter)))
    return radii


def parallel_transport_sweep(
    name: str,
    path_points: Sequence[Sequence[float]],
    *,
    profile_2d: Sequence[tuple[float, float]] | None = None,
    radius: float = 0.02,
    profile_segments: int = 12,
    closed_path: bool = False,
    cap_ends: bool = True,
    twist_total_deg: float = 0.0,
    safety_factor: float = 1.0,
    allow_self_intersection: bool = False,
    smooth_angle_deg: float = 35.0,
) -> dict:
    """Sweep a 2D profile along a 3D polyline using torsion-free parallel transport.

    Refuses to build self-intersecting elbows when ``min_bend_radius < profile_half_width * safety_factor``
    unless ``allow_self_intersection=True`` (in which case verdict is marked ``degraded``).
    """
    if len(path_points) < (3 if closed_path else 2):
        raise ValueError("path_points has too few points for sweep")
    _assert_finite((radius, twist_total_deg, safety_factor, smooth_angle_deg), "params")

    pts = [Vector(p) for p in path_points]
    for idx, p in enumerate(pts):
        _assert_finite(p, f"path_points[{idx}]")

    if profile_2d is None:
        if profile_segments < 3 or radius <= 0.0:
            raise ValueError("profile_segments must be >= 3 and radius > 0")
        prof = [
            (
                radius * math.cos(2.0 * math.pi * k / profile_segments),
                radius * math.sin(2.0 * math.pi * k / profile_segments),
            )
            for k in range(profile_segments)
        ]
    else:
        if len(profile_2d) < 3:
            raise ValueError("profile_2d must have at least 3 vertices")
        prof = [(float(u), float(v)) for u, v in profile_2d]
        for idx, uv in enumerate(prof):
            _assert_finite(uv, f"profile_2d[{idx}]")

    profile_half_width = max(math.hypot(u, v) for u, v in prof)
    bend_list = _compute_bend_radii(pts, closed=closed_path)
    worst_idx = None
    min_bend_radius = math.inf
    for idx, r in bend_list:
        if r < min_bend_radius:
            min_bend_radius = r
            worst_idx = idx

    too_tight = min_bend_radius < profile_half_width * float(safety_factor)
    if too_tight and not allow_self_intersection:
        return {
            "status": "fail",
            "reason": "bend_radius_too_tight",
            "object": None,
            "object_name": None,
            "min_bend_radius": round(min_bend_radius, 6) if math.isfinite(min_bend_radius) else None,
            "profile_half_width": round(profile_half_width, 6),
            "worst_corner_index": worst_idx,
            "message": (
                f"Path bend radius {min_bend_radius:.5f} at corner {worst_idx} is tighter than "
                f"profile half-width {profile_half_width:.5f} (safety={safety_factor}); "
                "widen bend radius or reduce profile width."
            ),
        }

    # Build unit tangents at each vertex.
    n = len(pts)
    tangents: list[Vector] = []
    for i in range(n):
        if closed_path:
            d1 = (pts[i] - pts[(i - 1) % n]).normalized()
            d2 = (pts[(i + 1) % n] - pts[i]).normalized()
            t = d1 + d2
            tangents.append(t.normalized() if t.length > 1e-8 else d2)
        elif i == 0:
            tangents.append((pts[1] - pts[0]).normalized())
        elif i == n - 1:
            tangents.append((pts[-1] - pts[-2]).normalized())
        else:
            d1 = (pts[i] - pts[i - 1]).normalized()
            d2 = (pts[i + 1] - pts[i]).normalized()
            t = d1 + d2
            tangents.append(t.normalized() if t.length > 1e-8 else d2)

    # Initial orthonormal frame perpendicular to tangents[0].
    t0 = tangents[0]
    ref = Vector((0.0, 0.0, 1.0)) if abs(t0.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    n0 = (ref - t0 * ref.dot(t0)).normalized()
    b0 = t0.cross(n0).normalized()

    # Arc-length parameterization for optional progressive twist.
    arc = [0.0]
    for i in range(1, n):
        arc.append(arc[-1] + (pts[i] - pts[i - 1]).length)
    total_len = arc[-1] if arc[-1] > 1e-12 else 1.0
    twist_rad = math.radians(twist_total_deg)

    frames: list[tuple[Vector, Vector]] = [(n0, b0)]
    curr_n = n0
    for i in range(1, n):
        rot = tangents[i - 1].rotation_difference(tangents[i])
        curr_n = rot @ curr_n
        curr_n = (curr_n - tangents[i] * curr_n.dot(tangents[i])).normalized()
        curr_b = tangents[i].cross(curr_n).normalized()
        frames.append((curr_n, curr_b))

    # Build watertight quad-strip mesh via BMesh.
    bm = bmesh.new()
    m = len(prof)
    rings = []
    for i, p in enumerate(pts):
        ni, bi = frames[i]
        ang = twist_rad * (arc[i] / total_len)
        ca, sa = math.cos(ang), math.sin(ang)
        n_tw = ni * ca + bi * sa
        b_tw = -ni * sa + bi * ca
        ring = [bm.verts.new(p + n_tw * u + b_tw * v) for (u, v) in prof]
        rings.append(ring)

    seg_count = n if closed_path else n - 1
    for i in range(seg_count):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        for j in range(m):
            jn = (j + 1) % m
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))

    if not closed_path and cap_ends:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(list(rings[-1]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(me)
    bm.free()
    _set_smooth_polygons(me)
    if hasattr(me, "set_sharp_from_angle"):
        me.set_sharp_from_angle(angle=math.radians(smooth_angle_deg))
    me.update()

    obj = bpy.data.objects.new(name, me)
    _link_to_scene(obj)
    metrics = eval_mesh_summary(obj)

    status = "degraded" if too_tight else ("pass" if metrics["non_manifold_edges"] == 0 else "degraded")
    return {
        "status": status,
        "object": obj,
        "object_name": obj.name,
        "min_bend_radius": round(min_bend_radius, 6) if math.isfinite(min_bend_radius) else None,
        "profile_half_width": round(profile_half_width, 6),
        "worst_corner_index": worst_idx,
        "self_intersection_risk": too_tight,
        "metrics": metrics,
    }


# ---------------------------------------------------------------------------
# 7. Mirror Clean (In-Place / Duplicate Reflection + Winding Reversal)
# ---------------------------------------------------------------------------


def _mesh_signed_volume(obj) -> float:
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        bm.transform(obj.matrix_world)
        return float(bm.calc_volume(signed=True))
    finally:
        bm.free()


def mirror_clean(
    obj,
    *,
    axis: str = "X",
    pivot: str = "WORLD",
    duplicate: bool = False,
    new_name: str | None = None,
) -> dict:
    """Mirror a mesh cleanly across X/Y/Z with positive unit scale and corrected face winding."""
    _assert_mesh_object(obj, "obj")
    ax = axis.upper()
    if ax not in ("X", "Y", "Z"):
        raise ValueError(f"axis must be 'X', 'Y', or 'Z', got {axis!r}")
    if pivot.upper() not in ("WORLD", "OBJECT"):
        raise ValueError(f"pivot must be 'WORLD' or 'OBJECT', got {pivot!r}")

    if duplicate:
        target = obj.copy()
        target.data = obj.data.copy()
        target.name = new_name or f"{obj.name}_Mirrored_{ax}"
        _link_to_scene(target)
    else:
        target = obj
        if target.data.users > 1:
            target.data = target.data.copy()

    vol_before = _mesh_signed_volume(target)
    axis_vec = Vector((1.0, 0.0, 0.0)) if ax == "X" else Vector((0.0, 1.0, 0.0)) if ax == "Y" else Vector((0.0, 0.0, 1.0))
    reflect = Matrix.Scale(-1.0, 4, axis_vec)

    bm = bmesh.new()
    try:
        bm.from_mesh(target.data)
        if pivot.upper() == "WORLD":
            # Reflect in world space and map back to clean positive identity transform.
            mw = target.matrix_world.copy()
            bm.transform(reflect @ mw)
            target.matrix_world = Matrix.Identity(4)
        else:
            # Reflect in local space around object origin while baking scale positively.
            bm.transform(reflect)
        # Reflection reverses orientation; flip face winding so all normals remain outward.
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.normal_update()
        bm.to_mesh(target.data)
        target.data.update()
    finally:
        bm.free()

    vol_after = _mesh_signed_volume(target)
    det_positive = target.matrix_world.determinant() > 0.0
    # Signed volume should stay the same sign (positive for outward closed shells) after winding fix.
    winding_preserved = (vol_before >= 0 and vol_after >= 0) or (abs(vol_before) < 1e-12)

    return {
        "status": "pass" if (det_positive and winding_preserved) else "fail",
        "object": target,
        "object_name": target.name,
        "axis": ax,
        "pivot": pivot.upper(),
        "scale": [round(float(s), 6) for s in target.scale],
        "signed_volume_before": round(vol_before, 8),
        "signed_volume_after": round(vol_after, 8),
        "metrics": eval_mesh_summary(target),
    }


# ---------------------------------------------------------------------------
# 8. Zero-Addon Surface Decal (Subsurf SIMPLE + Shrinkwrap + Shadow=False)
# ---------------------------------------------------------------------------


def place_surface_decal(
    name: str,
    target_obj,
    *,
    location: Sequence[float] = (0.0, 0.0, 0.0),
    normal: Sequence[float] = (0.0, -1.0, 0.0),
    size: tuple[float, float] = (0.12, 0.06),
    subsurf_levels: int = 3,
    offset: float = 0.0008,
) -> dict:
    """Create a zero-addon Shrinkwrap decal plane with shadow casting disabled."""
    _assert_mesh_object(target_obj, "target_obj")
    _assert_finite((*location, *normal, *size, offset), "decal_params")

    nrm = Vector(normal).normalized()
    if nrm.length < 1e-8:
        raise ValueError("normal vector cannot be zero")

    bm = bmesh.new()
    hw, hh = float(size[0]) * 0.5, float(size[1]) * 0.5
    v0 = bm.verts.new((-hw, -hh, 0.0))
    v1 = bm.verts.new((hw, -hh, 0.0))
    v2 = bm.verts.new((hw, hh, 0.0))
    v3 = bm.verts.new((-hw, hh, 0.0))
    bm.faces.new((v0, v1, v2, v3))
    me = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(me)
    bm.free()
    _set_smooth_polygons(me)

    decal = bpy.data.objects.new(name, me)
    _link_to_scene(decal)
    decal.location = Vector(location)
    decal.rotation_euler = nrm.to_track_quat("Z", "Y").to_euler()
    if hasattr(decal, "visible_shadow"):
        decal.visible_shadow = False

    sub = decal.modifiers.new("HS_DecalSubsurf", "SUBSURF")
    sub.subdivision_type = "SIMPLE"
    sub.levels = int(subsurf_levels)
    sub.render_levels = int(subsurf_levels)

    sw = decal.modifiers.new("HS_DecalShrinkwrap", "SHRINKWRAP")
    sw.target = target_obj
    sw.wrap_method = "NEAREST_SURFACEPOINT"
    sw.wrap_mode = "ABOVE_SURFACE"
    sw.offset = float(offset)

    return {
        "status": "pass",
        "object": decal,
        "object_name": decal.name,
        "visible_shadow": getattr(decal, "visible_shadow", None),
        "metrics": eval_mesh_summary(decal),
    }


# ---------------------------------------------------------------------------
# 9. GN Multi-Curve Bicubic NURBS / Catmull-Rom Loft (Pole-Free Class-A Patch)
# ---------------------------------------------------------------------------


def build_nurbs_loft(
    name: str,
    rib_sections: Sequence[Sequence[Sequence[float]]],
    *,
    u_samples: int = 16,
    v_samples: int = 16,
    v_spline_type: str = "CATMULL_ROM",
    cyclic_u: bool = False,
    uv_name: str = "UVMap",
    convert_to_mesh: bool = False,
) -> dict:
    """Loft heterogeneous NURBS cross-section ribs into a 100% quad, 0-pole Class-A surface.

    Uses a 15-node Blender 5.x Geometry Nodes network (``ResampleCurve`` ->
    ``CurveToPoints`` -> ``PointsToCurves`` -> ``CurveSplineType`` -> ``ResampleCurve``
    -> ``MeshGrid`` + ``SampleIndex`` -> ``StoreNamedAttribute(UVMap)``) hosted on a
    Legacy 3D ``CURVE`` object so ribs with different point counts stay live-editable
    and work seamlessly with ``evaluated_get().to_mesh()``.
    """
    if len(rib_sections) < 2:
        raise ValueError("rib_sections must contain at least 2 cross-section ribs")
    nu = int(u_samples)
    nv = int(v_samples)
    if nu < 3 or nv < 2:
        raise ValueError("u_samples must be >= 3 and v_samples must be >= 2")
    vt = str(v_spline_type).upper()
    if vt not in ("CATMULL_ROM", "NURBS", "POLY"):
        raise ValueError(f"v_spline_type must be 'CATMULL_ROM', 'NURBS', or 'POLY', got {v_spline_type!r}")

    cd = bpy.data.curves.new(f"{name}_Ribs", type="CURVE")
    cd.dimensions = "3D"
    for r_idx, rib in enumerate(rib_sections):
        if len(rib) < 2:
            raise ValueError(f"rib_sections[{r_idx}] must contain at least 2 control points")
        sp = cd.splines.new("NURBS")
        sp.points.add(len(rib) - 1)
        for p_idx, pt in enumerate(rib):
            if len(pt) == 4:
                x, y, z, w = pt
            else:
                x, y, z = pt
                w = 1.0
            _assert_finite((x, y, z, w), f"rib_sections[{r_idx}][{p_idx}]")
            sp.points[p_idx].co = (float(x), float(y), float(z), float(w))
        sp.order_u = min(4, len(rib))
        sp.use_bezier_u = False
        sp.use_cyclic_u = bool(cyclic_u)
        sp.use_endpoint_u = not bool(cyclic_u)

    loft_obj = bpy.data.objects.new(name, cd)
    _link_to_scene(loft_obj)

    ng = bpy.data.node_groups.new(f"GN_{name}_Loft", "GeometryNodeTree")
    ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    L = ng.links
    n_in = ng.nodes.new("NodeGroupInput")
    n_out = ng.nodes.new("NodeGroupOutput")

    def _set_resample_count(node, count_val: int) -> None:
        if "Mode" in node.inputs:
            node.inputs["Mode"].default_value = "Count"
        elif hasattr(node, "mode"):
            node.mode = "COUNT"
        node.inputs["Count"].default_value = int(count_val)

    n_res_u = ng.nodes.new("GeometryNodeResampleCurve")
    _set_resample_count(n_res_u, nu)
    L.new(n_in.outputs["Geometry"], n_res_u.inputs["Curve"])

    n_c2p = ng.nodes.new("GeometryNodeCurveToPoints")
    if "Mode" in n_c2p.inputs:
        n_c2p.inputs["Mode"].default_value = "Evaluated"
    elif hasattr(n_c2p, "mode"):
        n_c2p.mode = "EVALUATED"
    L.new(n_res_u.outputs["Curve"], n_c2p.inputs["Curve"])

    n_idx = ng.nodes.new("GeometryNodeInputIndex")
    n_mod = ng.nodes.new("ShaderNodeMath")
    n_mod.operation = "MODULO"
    n_mod.inputs[1].default_value = float(nu)
    L.new(n_idx.outputs["Index"], n_mod.inputs[0])

    n_div = ng.nodes.new("ShaderNodeMath")
    n_div.operation = "DIVIDE"
    n_div.inputs[1].default_value = float(nu)
    L.new(n_idx.outputs["Index"], n_div.inputs[0])

    n_p2c = ng.nodes.new("GeometryNodePointsToCurves")
    L.new(n_c2p.outputs["Points"], n_p2c.inputs["Points"])
    L.new(n_mod.outputs["Value"], n_p2c.inputs["Curve Group ID"])
    L.new(n_div.outputs["Value"], n_p2c.inputs["Weight"])

    n_st = ng.nodes.new("GeometryNodeCurveSplineType")
    n_st.spline_type = vt
    L.new(n_p2c.outputs["Curves"], n_st.inputs["Curve"])

    n_res_v = ng.nodes.new("GeometryNodeResampleCurve")
    _set_resample_count(n_res_v, nv)
    L.new(n_st.outputs["Curve"], n_res_v.inputs["Curve"])

    grid_x = (nu + 1) if cyclic_u else nu
    n_grid = ng.nodes.new("GeometryNodeMeshGrid")
    n_grid.inputs["Vertices X"].default_value = grid_x
    n_grid.inputs["Vertices Y"].default_value = nv

    # In Blender's MeshGrid, Y varies fastest: vertex idx = ix * nv + iy.
    # Resampled longitudinal curves in n_res_v are also laid out as u * nv + v,
    # so wrapping the cyclic seam column (ix == nu -> u == 0) is simply idx % (nu * nv).
    n_gidx = ng.nodes.new("GeometryNodeInputIndex")
    if cyclic_u:
        n_wrap = ng.nodes.new("ShaderNodeMath")
        n_wrap.operation = "MODULO"
        n_wrap.inputs[1].default_value = float(nu * nv)
        L.new(n_gidx.outputs["Index"], n_wrap.inputs[0])
        src_idx_sock = n_wrap.outputs["Value"]
    else:
        src_idx_sock = n_gidx.outputs["Index"]

    n_pos = ng.nodes.new("GeometryNodeInputPosition")
    n_sample = ng.nodes.new("GeometryNodeSampleIndex")
    n_sample.data_type = "FLOAT_VECTOR"
    n_sample.domain = "POINT"
    L.new(n_res_v.outputs["Curve"], n_sample.inputs["Geometry"])
    L.new(n_pos.outputs["Position"], n_sample.inputs["Value"])
    L.new(src_idx_sock, n_sample.inputs["Index"])

    n_setpos = ng.nodes.new("GeometryNodeSetPosition")
    L.new(n_grid.outputs["Mesh"], n_setpos.inputs["Geometry"])
    L.new(n_sample.outputs["Value"], n_setpos.inputs["Position"])

    n_uv = ng.nodes.new("GeometryNodeStoreNamedAttribute")
    n_uv.data_type = "FLOAT2"
    n_uv.domain = "CORNER"
    n_uv.inputs["Name"].default_value = str(uv_name)
    L.new(n_setpos.outputs["Geometry"], n_uv.inputs["Geometry"])
    L.new(n_grid.outputs["UV Map"], n_uv.inputs["Value"])

    geo_sock = n_uv.outputs["Geometry"]
    if cyclic_u:
        n_merge = ng.nodes.new("GeometryNodeMergeByDistance")
        n_merge.inputs["Distance"].default_value = 1e-5
        L.new(geo_sock, n_merge.inputs["Geometry"])
        geo_sock = n_merge.outputs["Geometry"]

    n_smooth = ng.nodes.new("GeometryNodeSetShadeSmooth")
    n_smooth.inputs["Shade Smooth"].default_value = True
    L.new(geo_sock, n_smooth.inputs["Geometry"])
    L.new(n_smooth.outputs["Geometry"], n_out.inputs["Geometry"])

    mod = loft_obj.modifiers.new("HS_GN_NurbsLoft", "NODES")
    mod.node_group = ng

    out_obj = loft_obj
    if convert_to_mesh:
        deps = bpy.context.evaluated_depsgraph_get()
        ev = loft_obj.evaluated_get(deps)
        me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=deps)
        me.name = f"{name}_Mesh"
        mesh_obj = bpy.data.objects.new(f"{name}_Mesh", me)
        mesh_obj.matrix_world = loft_obj.matrix_world.copy()
        _link_to_scene(mesh_obj)
        bpy.data.objects.remove(loft_obj, do_unlink=True)
        mesh_obj.name = name
        out_obj = mesh_obj

    metrics = eval_mesh_summary(out_obj)
    expected_quads = (nu if cyclic_u else (nu - 1)) * (nv - 1)
    expected_boundary = (2 * nu) if cyclic_u else (2 * ((nu - 1) + (nv - 1)))
    strict_non_manifold = metrics["non_manifold_edges"] - metrics["boundary_edges"]
    status = "pass"
    if metrics["faces"] == 0:
        status = "fail"
    elif (
        strict_non_manifold > 0
        or metrics["boundary_edges"] != expected_boundary
        or metrics["quads"] != expected_quads
        or metrics["tris"] > 0
        or metrics["ngons"] > 0
    ):
        status = "degraded"

    return {
        "status": status,
        "object": out_obj,
        "object_name": out_obj.name,
        "rib_count": len(rib_sections),
        "u_samples": nu,
        "v_samples": nv,
        "v_spline_type": vt,
        "cyclic_u": bool(cyclic_u),
        "converted_to_mesh": bool(convert_to_mesh),
        "strict_non_manifold_edges": strict_non_manifold,
        "metrics": metrics,
    }


# ---------------------------------------------------------------------------
# Built-in Headless Self-Test & CLI
# ---------------------------------------------------------------------------


def run_self_test() -> dict:
    """Exercise every atomic op on synthetic geometry in a clean factory scene."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    report = {"blender": bpy.app.version_string, "checks": {}}

    # 1. boolean_bevel_wn (multi-cutter batch union + overshoot warning + bevel_weight_edge)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.0))
    rec = bpy.context.active_object
    rec.name = "Test_Receiver"
    rec.scale = (0.6, 0.2, 0.25)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bpy.ops.mesh.primitive_cube_add(size=0.2, location=(0.15, 0.0, 0.22))
    c1 = bpy.context.active_object
    c1.scale = (1.0, 1.3, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bpy.ops.mesh.primitive_cube_add(size=0.2, location=(-0.05, 0.0, 0.22))
    c2 = bpy.context.active_object
    c2.scale = (1.0, 1.3, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    r_bool = boolean_bevel_wn(rec, [c1, c2], bevel_width=0.006, bevel_segments=2)
    report["checks"]["boolean_bevel_wn"] = {
        "status": r_bool["status"],
        "solver": r_bool["solver_used"],
        "aabb_guard_ok": r_bool["aabb_guard_ok"],
        "non_manifold": r_bool["metrics"]["non_manifold_edges"],
        "faces": r_bool["metrics"]["faces"],
    }

    # 2. curved_carapace_transfer
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=0.45, location=(2.0, 0.0, 0.0))
    guide = bpy.context.active_object
    guide.name = "Test_Guide"
    me_p = bpy.data.meshes.new("Test_PatchMesh")
    bm = bmesh.new()
    grid = []
    for r in range(5):
        row = []
        z = -0.22 + r * 0.11
        for c in range(5):
            th = math.radians(-30 + c * 15)
            row.append(bm.verts.new((2.0 + math.sin(th) * 0.44, -math.cos(th) * 0.44, z)))
        grid.append(row)
    for r in range(4):
        for c in range(4):
            bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me_p)
    bm.free()
    patch = bpy.data.objects.new("Test_Carapace", me_p)
    _link_to_scene(patch)
    r_cara = curved_carapace_transfer(patch, guide, thickness=0.02, bevel_width=0.004)
    report["checks"]["curved_carapace_transfer"] = {
        "status": r_cara["status"],
        "non_manifold": r_cara["metrics"]["non_manifold_edges"],
        "normal_check": r_cara["normal_check"],
    }

    # 3. wrap_relief_via_2d_lattice
    bpy.ops.mesh.primitive_cube_add(size=0.14, location=(2.0, -0.48, 0.0))
    emblem = bpy.context.active_object
    emblem.scale = (1.2, 0.15, 0.8)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    r_lat = wrap_relief_via_2d_lattice(emblem, guide)
    report["checks"]["wrap_relief_via_2d_lattice"] = {
        "status": r_lat["status"],
        "thin_axis": r_lat["thin_axis"],
        "lattice_resolution": list(r_lat["lattice_resolution"]),
    }

    # 4. crested_filigree_curve (Curve + GeoNodes + NURBS Miter Scale)
    pts = [
        ((-0.25, 0.0, -0.15), 0.3),
        ((-0.10, 0.0, 0.05), 1.0),
        ((0.10, 0.0, 0.20), 1.15),
        ((0.25, 0.0, 0.05), 0.7),
        ((0.15, 0.0, -0.10), 0.25),
    ]
    r_fil = crested_filigree_curve("Test_Filigree_Curve", pts, use_geonodes=False)
    r_fil_gn = crested_filigree_curve("Test_Filigree_GN", pts, use_geonodes=True, miter_scale=True)
    r_fil_nurbs = crested_filigree_curve("Test_Filigree_NURBS", pts, spline_type="NURBS", use_geonodes=True, miter_scale=True)
    report["checks"]["crested_filigree_curve"] = {
        "status": r_fil["status"],
        "non_manifold": r_fil["metrics"]["non_manifold_edges"],
        "ridges": r_fil["ridges"],
    }
    report["checks"]["crested_filigree_geonodes"] = {
        "status": r_fil_gn["status"],
        "non_manifold": r_fil_gn["metrics"]["non_manifold_edges"],
        "ridges": r_fil_gn["ridges"],
    }
    report["checks"]["crested_filigree_nurbs_gn"] = {
        "status": r_fil_nurbs["status"],
        "non_manifold": r_fil_nurbs["metrics"]["non_manifold_edges"],
        "ridges": r_fil_nurbs["ridges"],
    }

    # 5. sdf_drip_overlay (5.3 native SDF + forced 4.x fallback)
    bpy.ops.mesh.primitive_cube_add(size=0.35, location=(4.0, 0.0, 0.0))
    core = bpy.context.active_object
    core.name = "Test_DripCore"
    cd = bpy.data.curves.new("Test_DripCurve", type="CURVE")
    cd.dimensions = "3D"
    sp = cd.splines.new("BEZIER")
    drip_pts = [((0.0, -0.18, 0.16), 0.05), ((0.0, -0.18, 0.0), 0.028), ((0.0, -0.18, -0.16), 0.055)]
    sp.bezier_points.add(len(drip_pts) - 1)
    for i, (co, rad) in enumerate(drip_pts):
        bp = sp.bezier_points[i]
        bp.co = Vector(co)
        bp.handle_left_type = "AUTO"
        bp.handle_right_type = "AUTO"
        bp.radius = rad
    drip = bpy.data.objects.new("Test_Drip", cd)
    drip.location = (4.0, 0.0, 0.0)
    _link_to_scene(drip)
    r_sdf = sdf_drip_overlay(drip, core_obj=core, operation="DIFFERENCE", voxel_size=0.012)
    report["checks"]["sdf_drip_overlay"] = {
        "status": r_sdf["status"],
        "backend": r_sdf["backend"],
        "estimated_voxels": r_sdf["estimated_voxels"],
        "non_manifold": r_sdf["metrics"]["non_manifold_edges"],
        "faces": r_sdf["metrics"]["faces"],
    }

    # 6. parallel_transport_sweep (pass on smooth bend + reject on tight elbow)
    smooth_path = [(0.0, 0.0, 0.0), (0.3, 0.0, 0.0), (0.55, 0.15, 0.05), (0.7, 0.4, 0.15)]
    r_sw_ok = parallel_transport_sweep("Test_Sweep_OK", smooth_path, radius=0.025)
    tight_path = [(0.0, 0.0, 0.0), (0.1, 0.0, 0.0), (0.105, 0.005, 0.0), (0.0, 0.01, 0.0)]
    r_sw_rej = parallel_transport_sweep("Test_Sweep_Tight", tight_path, radius=0.05)
    report["checks"]["parallel_transport_sweep"] = {
        "smooth_status": r_sw_ok["status"],
        "smooth_non_manifold": r_sw_ok["metrics"]["non_manifold_edges"],
        "tight_rejected": r_sw_rej["status"] == "fail" and r_sw_rej["reason"] == "bend_radius_too_tight",
    }

    # 7. mirror_clean
    bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=0.1, depth=0.25, location=(0.5, 0.2, 0.0))
    cone = bpy.context.active_object
    r_mir = mirror_clean(cone, axis="X", pivot="WORLD", duplicate=True)
    report["checks"]["mirror_clean"] = {
        "status": r_mir["status"],
        "signed_volume_before": r_mir["signed_volume_before"],
        "signed_volume_after": r_mir["signed_volume_after"],
        "scale": r_mir["scale"],
    }

    # 8. place_surface_decal
    r_dec = place_surface_decal("Test_Decal", guide, location=(2.0, -0.48, 0.0), normal=(0.0, -1.0, 0.0))
    report["checks"]["place_surface_decal"] = {
        "status": r_dec["status"],
        "visible_shadow": r_dec["visible_shadow"],
        "faces": r_dec["metrics"]["faces"],
    }

    # 9. build_nurbs_loft (heterogeneous open Class-A patch + closed tubular loft)
    open_ribs = [
        [(-0.22, 0.0, 0.0), (-0.12, 0.0, 0.06), (0.0, 0.0, 0.08), (0.12, 0.0, 0.06), (0.22, 0.0, 0.0)],
        [(-0.34, 0.3, 0.0), (-0.22, 0.3, 0.13), (0.0, 0.3, 0.18), (0.22, 0.3, 0.13), (0.34, 0.3, 0.0)],
        [(-0.28, 0.65, 0.0), (0.0, 0.65, 0.14), (0.28, 0.65, 0.0)],  # intentionally 3 pts (heterogeneous!)
        [(-0.16, 0.95, 0.0), (-0.08, 0.95, 0.04), (0.0, 0.95, 0.05), (0.08, 0.95, 0.04), (0.16, 0.95, 0.0)],
    ]
    r_loft_open = build_nurbs_loft("Test_Loft_Open", open_ribs, u_samples=12, v_samples=10, cyclic_u=False, convert_to_mesh=True)
    tube_ribs = []
    for y, rx, rz in [(0.0, 0.10, 0.10), (0.35, 0.22, 0.18), (0.75, 0.18, 0.20), (1.10, 0.06, 0.06)]:
        tube_ribs.append([(math.cos(2.0 * math.pi * k / 8.0) * rx, y, math.sin(2.0 * math.pi * k / 8.0) * rz) for k in range(8)])
    r_loft_tube = build_nurbs_loft("Test_Loft_Tube", tube_ribs, u_samples=12, v_samples=10, cyclic_u=True, convert_to_mesh=False)
    report["checks"]["build_nurbs_loft_open"] = {
        "status": r_loft_open["status"],
        "quads": r_loft_open["metrics"]["quads"],
        "tris": r_loft_open["metrics"]["tris"],
        "boundary_edges": r_loft_open["metrics"]["boundary_edges"],
        "strict_non_manifold": r_loft_open["strict_non_manifold_edges"],
    }
    report["checks"]["build_nurbs_loft_tube"] = {
        "status": r_loft_tube["status"],
        "quads": r_loft_tube["metrics"]["quads"],
        "tris": r_loft_tube["metrics"]["tris"],
        "boundary_edges": r_loft_tube["metrics"]["boundary_edges"],
        "strict_non_manifold": r_loft_tube["strict_non_manifold_edges"],
    }

    all_ok = all(
        (v.get("status") == "pass") if "status" in v else (v.get("smooth_status") == "pass" and v.get("tight_rejected"))
        for v in report["checks"].values()
    )
    report["verdict"] = "pass" if all_ok else "fail"
    return report


def main(argv: Sequence[str]) -> None:
    parser = argparse.ArgumentParser(description="Hard-surface atomic ops CLI & self-test.")
    parser.add_argument("--self-test", action="store_true", help="Run built-in Blender verification suite.")
    parser.add_argument("--out", type=Path, help="Output JSON report path.")
    parser.add_argument("--overwrite", action="store_true", help="Allow overwriting an existing --out file.")
    args = parser.parse_args(argv)

    if not args.self_test:
        parser.print_help()
        return

    report = run_self_test()
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        mode = "w" if args.overwrite else "x"
        with args.out.open(mode, encoding="utf-8") as fh:
            json.dump(report, fh, ensure_ascii=False, indent=2, allow_nan=False)
            fh.write("\n")

    failed = [
        k
        for k, v in report["checks"].items()
        if ("status" in v and v["status"] != "pass")
        or ("smooth_status" in v and not (v["smooth_status"] == "pass" and v["tight_rejected"]))
    ]
    print(f"hardsurface_ops self-test verdict={report['verdict']} checks={len(report['checks'])} failed={failed}")
    if report["verdict"] != "pass":
        sys.exit(1)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
