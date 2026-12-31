"""Agile expression prototyping, safe L/R splitting, draft expansion, and Lattice-eye baking.

Subcommands:
  preview-create    Create a temporary PREVIEW_* comparison slider (scale/mix/live).
  preview-bake      Commit a PREVIEW_* slider into a target shape key and clean up.
  preview-discard   Delete one or all PREVIEW_* temporary shape keys.
  split-lr          Smooth midline split into anatomical Left (+X) / Right (-X) keys.
  mirror-lr         Mirror a shape key across X=0 by mutual KD-Tree & reflected deltas.
  verify-lr         Measure actual +X/-X vertex displacement centroids per shape key.
  draft-expand      Fast starter expansion: invert (-1.0), subtract (MouthClosed),
                    combo-delta (dual-parent corrective), or asymmetric social pack.
  bake-lattice-eye  Bake non-spherical Lattice eye rotation into 4-stage chained
                    Relative-To Shape Keys + stepped ramp Driver F-Curves (engine-ready!).

CLI usage:
  blender --factory-startup --disable-autoexec -b scene.blend --python-exit-code 1 \
    --python <ovm-rig-perform>/scripts/expr_tools.py -- split-lr \
    --object Head --key Smile --falloff 0.02 --save out.blend --out work/split.json
"""
import argparse
import json
import math
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils.kdtree import KDTree


def _require_mesh_with_keys(object_name):
    obj = bpy.context.view_layer.objects.get(object_name)
    if obj is None or obj.type != "MESH":
        raise ValueError(f"Mesh object not found in active view layer: {object_name}")
    sk = obj.data.shape_keys
    if sk is None or len(sk.key_blocks) == 0:
        raise ValueError(f"Mesh '{object_name}' has no shape keys")
    return obj, sk


def _read_kb(kb):
    n = len(kb.data)
    buf = np.empty(n * 3, dtype=np.float32)
    kb.data.foreach_get("co", buf)
    return buf.reshape(n, 3).astype(np.float64)


def _write_kb(obj, name, coords, *, overwrite=False, relative_to=None):
    sk = obj.data.shape_keys
    if sk is None:
        obj.shape_key_add(name="Basis", from_mix=False)
        sk = obj.data.shape_keys
    if name in sk.key_blocks:
        if not overwrite:
            raise FileExistsError(f"Shape key '{name}' already exists (pass --overwrite to update)")
        kb = sk.key_blocks[name]
    else:
        kb = obj.shape_key_add(name=name, from_mix=False)
    kb.data.foreach_set("co", coords.astype(np.float32).ravel())
    if relative_to is not None and relative_to in sk.key_blocks:
        kb.relative_key = sk.key_blocks[relative_to]
    return kb


def _displacement_summary(delta, basis_co, eps=1e-6):
    norms = np.linalg.norm(delta, axis=1)
    moved = norms > eps
    count = int(moved.sum())
    if count == 0:
        return {"moved_vertices": 0, "max_displacement": 0.0, "centroid_x": 0.0, "side_bias": "none"}
    weights = norms[moved]
    xs = basis_co[moved, 0]
    cx = float(np.sum(xs * weights) / np.sum(weights))
    pos_energy = float(weights[xs > eps].sum())
    neg_energy = float(weights[xs < -eps].sum())
    if pos_energy > neg_energy * 2.0:
        bias = "+X (anatomical Left)"
    elif neg_energy > pos_energy * 2.0:
        bias = "-X (anatomical Right)"
    else:
        bias = "symmetric/midline"
    return {
        "moved_vertices": count,
        "max_displacement": round(float(norms.max()), 6),
        "centroid_x": round(cx, 6),
        "pos_x_energy": round(pos_energy, 6),
        "neg_x_energy": round(neg_energy, 6),
        "side_bias": bias,
    }


# ---------------------------------------------------------------------------
# PREVIEW_* workflow
# ---------------------------------------------------------------------------

def preview_create(object_name, name, *, source=None, scale=1.0, mix=None, overwrite=True):
    """Create a temporary PREVIEW_<name> comparison slider."""
    obj, sk = _require_mesh_with_keys(object_name)
    preview_name = name if name.startswith("PREVIEW_") else f"PREVIEW_{name}"
    basis_co = _read_kb(sk.key_blocks[0])

    if mix:
        delta = np.zeros_like(basis_co)
        for item in mix:
            if "=" not in item:
                raise ValueError(f"Expected Key=Weight pair in --mix, got '{item}'")
            kname, w_str = item.rsplit("=", 1)
            if kname not in sk.key_blocks:
                raise ValueError(f"Unknown shape key in --mix: '{kname}'")
            delta += (_read_kb(sk.key_blocks[kname]) - basis_co) * float(w_str)
        out_co = basis_co + delta * float(scale)
    elif source:
        if source not in sk.key_blocks:
            raise ValueError(f"Unknown source shape key: '{source}'")
        delta = (_read_kb(sk.key_blocks[source]) - basis_co) * float(scale)
        out_co = basis_co + delta
    else:
        # Capture current active mix across all non-Basis non-muted keys
        delta = np.zeros_like(basis_co)
        for kb in sk.key_blocks[1:]:
            if not kb.mute and abs(kb.value) > 1e-7:
                rel_co = _read_kb(kb.relative_key) if kb.relative_key else basis_co
                delta += (_read_kb(kb) - rel_co) * float(kb.value)
        out_co = basis_co + delta * float(scale)

    kb = _write_kb(obj, preview_name, out_co, overwrite=overwrite)
    kb.value = 1.0
    obj.data.update()
    return {
        "status": "pass",
        "object": obj.name,
        "preview_key": preview_name,
        "stats": _displacement_summary(out_co - basis_co, basis_co),
    }


def preview_bake(object_name, preview_name, target_name, *, overwrite=True):
    """Bake a PREVIEW_* key into target_name and remove the temporary preview key."""
    obj, sk = _require_mesh_with_keys(object_name)
    pname = preview_name if preview_name.startswith("PREVIEW_") else f"PREVIEW_{preview_name}"
    if pname not in sk.key_blocks:
        raise ValueError(f"Preview key not found: '{pname}'")
    coords = _read_kb(sk.key_blocks[pname])
    basis_co = _read_kb(sk.key_blocks[0])
    kb = _write_kb(obj, target_name, coords, overwrite=overwrite)
    kb.value = 0.0
    obj.shape_key_remove(sk.key_blocks[pname])
    obj.data.update()
    return {
        "status": "pass",
        "object": obj.name,
        "baked_target": target_name,
        "removed_preview": pname,
        "stats": _displacement_summary(coords - basis_co, basis_co),
    }


def preview_discard(object_name, preview_name=None, *, discard_all=False):
    """Delete one or all PREVIEW_* shape keys cleanly."""
    obj, sk = _require_mesh_with_keys(object_name)
    targets = []
    if discard_all:
        targets = [kb.name for kb in sk.key_blocks if kb.name.startswith("PREVIEW_")]
    elif preview_name:
        pname = preview_name if preview_name.startswith("PREVIEW_") else f"PREVIEW_{preview_name}"
        if pname not in sk.key_blocks:
            raise ValueError(f"Preview key not found: '{pname}'")
        targets = [pname]
    else:
        raise ValueError("Provide --name <PreviewKey> or --all")

    for name in targets:
        obj.shape_key_remove(sk.key_blocks[name])
    obj.data.update()
    return {"status": "pass", "object": obj.name, "removed_previews": targets}


# ---------------------------------------------------------------------------
# Spatial L/R splitting, mirroring, and verification (+X = Left, -X = Right)
# ---------------------------------------------------------------------------

def _lr_names(base_name, style="arkit"):
    if style == "dot":
        return f"{base_name}.L", f"{base_name}.R"
    if style == "underscore":
        return f"{base_name}_L", f"{base_name}_R"
    return f"{base_name}Left", f"{base_name}Right"


def split_lr(object_name, key_name, *, falloff=0.02, style="arkit", overwrite=False):
    """Split a symmetric shape key into anatomical Left (+X) and Right (-X) keys."""
    obj, sk = _require_mesh_with_keys(object_name)
    if key_name not in sk.key_blocks:
        raise ValueError(f"Shape key not found: '{key_name}'")
    basis_co = _read_kb(sk.key_blocks[0])
    delta = _read_kb(sk.key_blocks[key_name]) - basis_co

    xs = basis_co[:, 0]
    if falloff <= 0.0:
        w_left = (xs > 0.0).astype(np.float64) + 0.5 * (xs == 0.0).astype(np.float64)
    else:
        t = np.clip(xs / float(falloff), -1.0, 1.0)
        # Smooth cosine ramp: -falloff -> 0.0, 0 -> 0.5, +falloff -> 1.0
        w_left = 0.5 * (1.0 + np.sin(0.5 * math.pi * t))
    w_right = 1.0 - w_left

    left_name, right_name = _lr_names(key_name, style=style)
    created = {}
    skipped = []
    for out_name, w in ((left_name, w_left), (right_name, w_right)):
        if out_name in sk.key_blocks and not overwrite:
            skipped.append(out_name)
            continue
        side_delta = delta * w[:, None]
        kb = _write_kb(obj, out_name, basis_co + side_delta, overwrite=overwrite)
        kb.value = 0.0
        created[out_name] = _displacement_summary(side_delta, basis_co)

    obj.data.update()
    return {
        "status": "pass",
        "object": obj.name,
        "source_key": key_name,
        "falloff": falloff,
        "created": created,
        "skipped_existing": skipped,
    }


def mirror_lr(object_name, source_key, target_key, *, tolerance=None, overwrite=False):
    """Mirror a shape key across local X=0 using mutual KD-Tree pairing & reflected deltas."""
    obj, sk = _require_mesh_with_keys(object_name)
    if source_key not in sk.key_blocks:
        raise ValueError(f"Source shape key not found: '{source_key}'")
    basis_co = _read_kb(sk.key_blocks[0])
    src_delta = _read_kb(sk.key_blocks[source_key]) - basis_co
    n = len(basis_co)

    tol = float(tolerance) if tolerance is not None else max(
        float(np.linalg.norm(np.ptp(basis_co, axis=0))) * 1e-4, 1e-5
    )
    tree = KDTree(n)
    for i, co in enumerate(basis_co):
        tree.insert(co, i)
    tree.balance()

    reflected_basis = basis_co.copy()
    reflected_basis[:, 0] *= -1.0

    dst_delta = np.zeros_like(src_delta)
    matched = 0
    unmatched = 0
    for i in range(n):
        co, idx, dist = tree.find(reflected_basis[i])
        if dist <= tol:
            d = src_delta[idx].copy()
            d[0] *= -1.0  # Reflect relative displacement vector across X=0!
            dst_delta[i] = d
            matched += 1
        else:
            unmatched += 1

    kb = _write_kb(obj, target_key, basis_co + dst_delta, overwrite=overwrite)
    kb.value = 0.0
    obj.data.update()
    return {
        "status": "pass",
        "object": obj.name,
        "source_key": source_key,
        "target_key": target_key,
        "tolerance": tol,
        "matched_vertices": matched,
        "unmatched_vertices": unmatched,
        "source_stats": _displacement_summary(src_delta, basis_co),
        "target_stats": _displacement_summary(dst_delta, basis_co),
    }


def _implied_side_from_name(name):
    """Infer intended Left/Right side from EN/JP/CN shape-key naming conventions."""
    low = name.lower()
    is_left = (
        low.endswith((".l", "_l", "-l", "left"))
        or "左" in name
        or "_l_" in low
        or ".l." in low
        or "left" in low
    )
    is_right = (
        low.endswith((".r", "_r", "-r", "right"))
        or "右" in name
        or "_r_" in low
        or ".r." in low
        or "right" in low
    )
    if is_left and not is_right:
        return "+X (anatomical Left)"
    if is_right and not is_left:
        return "-X (anatomical Right)"
    return None


def verify_lr(object_name, keys=()):
    """Measure real +X/-X vertex displacement side per shape key and flag JP/EN L/R inversions."""
    obj, sk = _require_mesh_with_keys(object_name)
    basis_co = _read_kb(sk.key_blocks[0])
    names = list(keys) if keys else [kb.name for kb in sk.key_blocks[1:]]
    results = {}
    inversions = []
    for name in names:
        if name not in sk.key_blocks:
            raise ValueError(f"Unknown shape key: '{name}'")
        delta = _read_kb(sk.key_blocks[name]) - basis_co
        summary = _displacement_summary(delta, basis_co)
        implied = _implied_side_from_name(name)
        if implied:
            summary["name_implies"] = implied
            if summary["side_bias"] in ("+X (anatomical Left)", "-X (anatomical Right)") and summary["side_bias"] != implied:
                summary["lr_inversion_suspected"] = True
                inversions.append({
                    "key": name,
                    "name_implies": implied,
                    "actual_side_bias": summary["side_bias"],
                    "centroid_x": summary["centroid_x"],
                })
        results[name] = summary
    return {
        "status": "pass",
        "object": obj.name,
        "checked_keys": len(names),
        "suspected_lr_inversions_count": len(inversions),
        "suspected_lr_inversions": inversions,
        "keys": results,
    }


# ---------------------------------------------------------------------------
# Fast Draft Expansion (invert, subtract, combo-delta, asymmetric pack)
# ---------------------------------------------------------------------------

def draft_expand(
    object_name,
    *,
    invert=None,
    subtract=None,
    combo_delta=None,
    out_key=None,
    asymmetric_pack=False,
    smile=None,
    blink=None,
    brow_up=None,
    brow_down=None,
    falloff=0.02,
    overwrite=False,
):
    """Expand core sculpted shape keys into drafts, inverses, subtractions, or combo correctives."""
    obj, sk = _require_mesh_with_keys(object_name)
    basis_co = _read_kb(sk.key_blocks[0])
    created = {}
    skipped = []

    if invert:
        if not out_key:
            raise ValueError("--invert requires --out-key")
        if invert not in sk.key_blocks:
            raise ValueError(f"Unknown shape key: '{invert}'")
        delta = -(_read_kb(sk.key_blocks[invert]) - basis_co)
        kb = _write_kb(obj, out_key, basis_co + delta, overwrite=overwrite)
        kb.value = 0.0
        created[out_key] = _displacement_summary(delta, basis_co)

    if subtract:
        if not out_key:
            raise ValueError("--subtract requires --out-key")
        key_a, key_b = subtract
        for k in (key_a, key_b):
            if k not in sk.key_blocks:
                raise ValueError(f"Unknown shape key: '{k}'")
        # e.g. MouthClosed = MouthApeShape(+1) + JawOpen(-1)
        delta = (_read_kb(sk.key_blocks[key_a]) - basis_co) - (_read_kb(sk.key_blocks[key_b]) - basis_co)
        kb = _write_kb(obj, out_key, basis_co + delta, overwrite=overwrite)
        kb.value = 0.0
        created[out_key] = _displacement_summary(delta, basis_co)

    if combo_delta:
        if not out_key:
            raise ValueError("--combo-delta requires --out-key")
        pa, pb, sculpted = combo_delta
        for k in (pa, pb, sculpted):
            if k not in sk.key_blocks:
                raise ValueError(f"Unknown shape key: '{k}'")
        # Pure additive corrective delta:
        #   Basis + delta_A + delta_B + delta_corr == sculpted
        # => delta_corr = (sculpted - Basis) - (pa - Basis) - (pb - Basis)
        da = _read_kb(sk.key_blocks[pa]) - basis_co
        db = _read_kb(sk.key_blocks[pb]) - basis_co
        ds = _read_kb(sk.key_blocks[sculpted]) - basis_co
        d_corr = ds - da - db
        kb = _write_kb(obj, out_key, basis_co + d_corr, overwrite=overwrite)
        kb.value = 0.0
        created[out_key] = _displacement_summary(d_corr, basis_co)

    if asymmetric_pack:
        xs = basis_co[:, 0]
        t = np.clip(xs / max(float(falloff), 1e-6), -1.0, 1.0)
        w_l = 0.5 * (1.0 + np.sin(0.5 * math.pi * t))
        w_r = 1.0 - w_l

        def _delta_of(kname):
            return (_read_kb(sk.key_blocks[kname]) - basis_co) if (kname and kname in sk.key_blocks) else None

        d_smile = _delta_of(smile)
        d_blink = _delta_of(blink)
        d_bup = _delta_of(brow_up)
        d_bdown = _delta_of(brow_down)

        drafts = []
        if d_blink is not None:
            drafts.append(("Draft_WinkLeft", d_blink * w_l[:, None]))
            drafts.append(("Draft_WinkRight", d_blink * w_r[:, None]))
        if d_smile is not None:
            # Asymmetric smirk: strong one side + subtle 20% counter side
            drafts.append(("Draft_SmirkLeft", d_smile * (w_l + 0.2 * w_r)[:, None]))
            drafts.append(("Draft_SmirkRight", d_smile * (w_r + 0.2 * w_l)[:, None]))
        if d_bup is not None and d_bdown is not None:
            # Classic cocked brow: one brow raised, opposite brow lowered
            drafts.append(("Draft_CockedBrowLeft", d_bup * w_l[:, None] + d_bdown * w_r[:, None]))
            drafts.append(("Draft_CockedBrowRight", d_bup * w_r[:, None] + d_bdown * w_l[:, None]))
        elif d_bup is not None:
            drafts.append(("Draft_BrowRaiseLeft", d_bup * w_l[:, None]))
            drafts.append(("Draft_BrowRaiseRight", d_bup * w_r[:, None]))
        if d_blink is not None and d_smile is not None:
            drafts.append(("Draft_WinkSmileLeft", d_blink * w_l[:, None] + d_smile * 0.85))
            drafts.append(("Draft_WinkSmileRight", d_blink * w_r[:, None] + d_smile * 0.85))

        if not drafts:
            raise ValueError(
                "Asymmetric pack needs at least one valid seed key (--smile/--blink/--brow-up/--brow-down)"
            )
        for dname, dvec in drafts:
            if dname in sk.key_blocks and not overwrite:
                skipped.append(dname)
                continue
            kb = _write_kb(obj, dname, basis_co + dvec, overwrite=overwrite)
            kb.value = 0.0
            created[dname] = _displacement_summary(dvec, basis_co)

    obj.data.update()
    return {
        "status": "pass",
        "object": obj.name,
        "created": created,
        "skipped_existing": skipped,
    }


# ---------------------------------------------------------------------------
# Nukorio 4-stage Chained Relative-To Shape Keys for Lattice Eyes
# ---------------------------------------------------------------------------

_AXIS_MAP = {
    "LOC_X": ("location", 0),
    "LOC_Y": ("location", 1),
    "LOC_Z": ("location", 2),
    "ROT_X": ("rotation_euler", 0),
    "ROT_Y": ("rotation_euler", 1),
    "ROT_Z": ("rotation_euler", 2),
}


def _get_ctrl_target(ctrl_obj, bone_name):
    if bone_name:
        if ctrl_obj.type != "ARMATURE" or bone_name not in ctrl_obj.pose.bones:
            raise ValueError(f"Pose bone '{bone_name}' not found on '{ctrl_obj.name}'")
        return ctrl_obj.pose.bones[bone_name]
    return ctrl_obj


def bake_lattice_eye(
    object_name,
    *,
    control_object_name,
    control_bone=None,
    lattice_mod_name=None,
    axis="ROT_Z",
    steps=4,
    max_value=0.20,
    prefix="Eye_Look",
    remove_lattice=False,
    overwrite=True,
):
    """Bake non-spherical Lattice eye sweep into N chained Relative-To Shape Keys + stepped drivers."""
    if axis not in _AXIS_MAP:
        raise ValueError(f"Unsupported axis '{axis}', choose from {sorted(_AXIS_MAP)}")
    if steps < 2:
        raise ValueError("steps must be >= 2 (recommended: 4)")
    if abs(max_value) < 1e-6:
        raise ValueError("max_value must be non-zero")

    ctx = bpy.context
    obj = ctx.view_layer.objects.get(object_name)
    if obj is None or obj.type != "MESH":
        raise ValueError(f"Mesh object not found: {object_name}")
    ctrl_obj = ctx.view_layer.objects.get(control_object_name)
    if ctrl_obj is None:
        raise ValueError(f"Control object not found: {control_object_name}")

    lat_mod = None
    if lattice_mod_name:
        lat_mod = obj.modifiers.get(lattice_mod_name)
    else:
        for m in obj.modifiers:
            if m.type == "LATTICE" and m.show_viewport:
                lat_mod = m
                break
    if lat_mod is None or lat_mod.type != "LATTICE":
        raise ValueError(f"Active LATTICE modifier not found on '{object_name}'")

    target_pose = _get_ctrl_target(ctrl_obj, control_bone)
    attr_name, comp_idx = _AXIS_MAP[axis]

    # Save original rotation mode & transform value
    orig_rot_mode = getattr(target_pose, "rotation_mode", "XYZ")
    if attr_name == "rotation_euler" and orig_rot_mode == "QUATERNION":
        target_pose.rotation_mode = "XYZ"
    orig_val = float(getattr(target_pose, attr_name)[comp_idx])

    step_values = [float(max_value) * k / steps for k in range(steps + 1)]
    sampled_coords = []
    rest_world_inv = None

    try:
        for k, val in enumerate(step_values):
            vec = getattr(target_pose, attr_name)
            vec[comp_idx] = val
            ctx.view_layer.update()
            dg = ctx.evaluated_depsgraph_get()
            ev = obj.evaluated_get(dg)
            if not ev.is_evaluated:
                raise ValueError(f"Object '{object_name}' is not evaluated in depsgraph")
            if k == 0:
                rest_world_inv = ev.matrix_world.inverted().copy()
            ev_mesh = ev.to_mesh()
            try:
                n = len(ev_mesh.vertices)
                if n != len(obj.data.vertices):
                    raise ValueError(
                        f"Evaluated vertex count ({n}) differs from base mesh ({len(obj.data.vertices)}). "
                        "Apply topology-changing modifiers before baking Lattice eye."
                    )
                buf = np.empty(n * 3, dtype=np.float32)
                ev_mesh.vertices.foreach_get("co", buf)
                pts = buf.reshape(n, 3).astype(np.float64)
                # Map into rest local space (handles both object-transform and bone-deform cases!)
                rel_mat = rest_world_inv @ ev.matrix_world
                r3 = np.array(rel_mat.to_3x3(), dtype=np.float64)
                t3 = np.array(rel_mat.translation, dtype=np.float64)
                pts_rest = pts @ r3.T + t3
                sampled_coords.append(pts_rest)
            finally:
                ev.to_mesh_clear()
    finally:
        vec = getattr(target_pose, attr_name)
        vec[comp_idx] = orig_val
        if orig_rot_mode == "QUATERNION":
            target_pose.rotation_mode = orig_rot_mode
        ctx.view_layer.update()

    # Ensure Basis reflects the Lattice-deformed rest pose (k=0) if Lattice will be removed
    if obj.data.shape_keys is None:
        obj.shape_key_add(name="Basis", from_mix=False)
    sk = obj.data.shape_keys
    if remove_lattice:
        sk.key_blocks[0].data.foreach_set("co", sampled_coords[0].astype(np.float32).ravel())
        obj.data.vertices.foreach_set("co", sampled_coords[0].astype(np.float32).ravel())

    created_keys = []
    prev_name = sk.key_blocks[0].name
    for k in range(1, steps + 1):
        kname = f"{prefix}_{k}"
        kb = _write_kb(obj, kname, sampled_coords[k], overwrite=overwrite, relative_to=prev_name)
        kb.value = 0.0
        # Attach zero-script AVERAGE driver with 2-point linear stepped ramp F-Curve
        try:
            sk.driver_remove(f'key_blocks["{kname}"].value')
        except Exception:
            pass
        fc = kb.driver_add("value")
        fc.extrapolation = "CONSTANT"
        drv = fc.driver
        drv.type = "AVERAGE"
        while len(drv.variables):
            drv.variables.remove(drv.variables[0])
        while len(fc.modifiers):
            fc.modifiers.remove(fc.modifiers[0])
        while len(fc.keyframe_points):
            fc.keyframe_points.remove(fc.keyframe_points[-1])

        var = drv.variables.new()
        var.name = "ctrl"
        var.type = "TRANSFORMS"
        t = var.targets[0]
        t.id = ctrl_obj
        if control_bone:
            t.bone_target = control_bone
            t.transform_space = "LOCAL_SPACE"
        else:
            # On an Object (especially unparented), LOCAL_SPACE evaluates to 0.0;
            # TRANSFORM_SPACE reads the object's transform channel reliably.
            t.transform_space = "TRANSFORM_SPACE"
        t.transform_type = axis

        t0, t1 = step_values[k - 1], step_values[k]
        pts_kf = [(t0, 0.0), (t1, 1.0)] if t0 < t1 else [(t1, 1.0), (t0, 0.0)]
        for x_val, y_val in pts_kf:
            kp = fc.keyframe_points.insert(x_val, y_val, options={"FAST"})
            kp.interpolation = "LINEAR"
        fc.update()

        created_keys.append({
            "name": kname,
            "relative_to": prev_name,
            "ramp_start": round(t0, 6),
            "ramp_end": round(t1, 6),
        })
        prev_name = kname

    if remove_lattice:
        obj.modifiers.remove(lat_mod)

    obj.data.update()
    ctx.view_layer.update()

    # Measure chord accuracy improvement vs naive 1-step linear interpolation at midpoint (step // 2)
    mid_k = steps // 2
    naive_mid = sampled_coords[0] + (sampled_coords[-1] - sampled_coords[0]) * (mid_k / steps)
    naive_err = float(np.linalg.norm(sampled_coords[mid_k] - naive_mid, axis=1).max())

    return {
        "status": "pass",
        "object": obj.name,
        "control_object": ctrl_obj.name,
        "control_bone": control_bone,
        "axis": axis,
        "steps": steps,
        "max_value": max_value,
        "lattice_removed": remove_lattice,
        "chained_keys": created_keys,
        "midstep_chord_error_avoided": round(naive_err, 6),
    }


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_pc = sub.add_parser("preview-create")
    p_pc.add_argument("--object", required=True)
    p_pc.add_argument("--name", required=True)
    p_pc.add_argument("--source")
    p_pc.add_argument("--scale", type=float, default=1.0)
    p_pc.add_argument("--mix", nargs="+")
    p_pc.add_argument("--save", type=Path)
    p_pc.add_argument("--out", type=Path)

    p_pb = sub.add_parser("preview-bake")
    p_pb.add_argument("--object", required=True)
    p_pb.add_argument("--name", required=True)
    p_pb.add_argument("--target", required=True)
    p_pb.add_argument("--save", type=Path)
    p_pb.add_argument("--out", type=Path)

    p_pd = sub.add_parser("preview-discard")
    p_pd.add_argument("--object", required=True)
    p_pd.add_argument("--name")
    p_pd.add_argument("--all", action="store_true", dest="discard_all")
    p_pd.add_argument("--save", type=Path)
    p_pd.add_argument("--out", type=Path)

    p_sp = sub.add_parser("split-lr")
    p_sp.add_argument("--object", required=True)
    p_sp.add_argument("--key", required=True)
    p_sp.add_argument("--falloff", type=float, default=0.02)
    p_sp.add_argument("--style", choices=["arkit", "dot", "underscore"], default="arkit")
    p_sp.add_argument("--overwrite", action="store_true")
    p_sp.add_argument("--save", type=Path)
    p_sp.add_argument("--out", type=Path)

    p_mr = sub.add_parser("mirror-lr")
    p_mr.add_argument("--object", required=True)
    p_mr.add_argument("--source", required=True)
    p_mr.add_argument("--target", required=True)
    p_mr.add_argument("--tolerance", type=float)
    p_mr.add_argument("--overwrite", action="store_true")
    p_mr.add_argument("--save", type=Path)
    p_mr.add_argument("--out", type=Path)

    p_vl = sub.add_parser("verify-lr")
    p_vl.add_argument("--object", required=True)
    p_vl.add_argument("--keys", nargs="+", default=[])
    p_vl.add_argument("--out", type=Path)

    p_de = sub.add_parser("draft-expand")
    p_de.add_argument("--object", required=True)
    p_de.add_argument("--invert")
    p_de.add_argument("--subtract", nargs=2)
    p_de.add_argument("--combo-delta", nargs=3, metavar=("PARENT_A", "PARENT_B", "SCULPTED"))
    p_de.add_argument("--out-key")
    p_de.add_argument("--asymmetric-pack", action="store_true")
    p_de.add_argument("--smile")
    p_de.add_argument("--blink")
    p_de.add_argument("--brow-up")
    p_de.add_argument("--brow-down")
    p_de.add_argument("--falloff", type=float, default=0.02)
    p_de.add_argument("--overwrite", action="store_true")
    p_de.add_argument("--save", type=Path)
    p_de.add_argument("--out", type=Path)

    p_bl = sub.add_parser("bake-lattice-eye")
    p_bl.add_argument("--object", required=True)
    p_bl.add_argument("--control-object", required=True)
    p_bl.add_argument("--control-bone")
    p_bl.add_argument("--lattice-mod")
    p_bl.add_argument("--axis", default="ROT_Z", choices=sorted(_AXIS_MAP))
    p_bl.add_argument("--steps", type=int, default=4)
    p_bl.add_argument("--max-value", type=float, default=0.20)
    p_bl.add_argument("--prefix", default="Eye_Look")
    p_bl.add_argument("--remove-lattice", action="store_true")
    p_bl.add_argument("--save", type=Path)
    p_bl.add_argument("--out", type=Path)

    for sp in (p_pc, p_pb, p_pd, p_sp, p_mr, p_vl, p_de, p_bl):
        sp.add_argument("--force", action="store_true", help="Allow overwriting an existing --out file.")

    args = parser.parse_args(argv)
    if args.cmd == "preview-create":
        report = preview_create(args.object, args.name, source=args.source, scale=args.scale, mix=args.mix)
    elif args.cmd == "preview-bake":
        report = preview_bake(args.object, args.name, args.target)
    elif args.cmd == "preview-discard":
        report = preview_discard(args.object, args.name, discard_all=args.discard_all)
    elif args.cmd == "split-lr":
        report = split_lr(args.object, args.key, falloff=args.falloff, style=args.style, overwrite=args.overwrite)
    elif args.cmd == "mirror-lr":
        report = mirror_lr(args.object, args.source, args.target, tolerance=args.tolerance, overwrite=args.overwrite)
    elif args.cmd == "verify-lr":
        report = verify_lr(args.object, args.keys)
    elif args.cmd == "draft-expand":
        report = draft_expand(
            args.object,
            invert=args.invert,
            subtract=args.subtract,
            combo_delta=args.combo_delta,
            out_key=args.out_key,
            asymmetric_pack=args.asymmetric_pack,
            smile=args.smile,
            blink=args.blink,
            brow_up=args.brow_up,
            brow_down=args.brow_down,
            falloff=args.falloff,
            overwrite=args.overwrite,
        )
    elif args.cmd == "bake-lattice-eye":
        report = bake_lattice_eye(
            args.object,
            control_object_name=args.control_object,
            control_bone=args.control_bone,
            lattice_mod_name=args.lattice_mod,
            axis=args.axis,
            steps=args.steps,
            max_value=args.max_value,
            prefix=args.prefix,
            remove_lattice=args.remove_lattice,
        )
    else:
        raise ValueError(f"Unknown command: {args.cmd}")

    save_path = getattr(args, "save", None)
    if save_path:
        bpy.ops.wm.save_as_mainfile(filepath=str(save_path.resolve()))
        report["saved_blend"] = str(save_path.resolve())

    payload = json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        mode = "w" if args.force else "x"
        with args.out.open(mode, encoding="utf-8") as stream:
            stream.write(payload)
        print(f"expr_tools {args.cmd}: object={report.get('object')} status={report.get('status')} out={args.out}")
        if args.cmd == "verify-lr":
            print(f"  checked_keys={report.get('checked_keys')} suspected_lr_inversions={report.get('suspected_lr_inversions_count')}")
    else:
        print(payload, end="")


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
