"""Deterministic, zero-dependency helper-bone builders (verified 0 Depsgraph cycles!).

Subcommands:
  add-piston          Build an acyclic hydraulic piston (passive sibling targets achieving
                      0.0000 deg coaxial tracking & 0 cycles, or locked-track + copy-loc).
  add-floating-armor  Build a collision-avoidance floating armor bone with Copy Rotation
                      (0.30-0.50) + Limit Rotation blocking inward penetration.
  add-twist-bones     Build upper/lower limb volume-preserving twist helper chain plus
                      optional P2Design bisector corrective bone (zero Python Drivers!).
  add-hair-chains     Build a hub-and-chain secondary physics hierarchy (e.g. Fur-HeadBase
                      -> Head / ChestFur-Base -> Chest) enforcing >=2 connected bones per
                      chain for VRChat PhysBone, clean .L/.R symmetry, and 0 cycles.

CLI usage:
  blender --factory-startup --disable-autoexec -b scene.blend --python-exit-code 1 \
    --python <ovm-rig-perform>/scripts/rig_helpers.py -- add-piston \
    --armature Rig --upper-bone UpperArm.L --lower-bone LowerArm.L \
    --head-a 0.2 0.1 1.4 --head-b 0.2 0.1 1.1 --name ArmPiston.L --out work/piston.json
"""
import argparse
import json
import math
from pathlib import Path
import re
import sys
import tempfile

import bpy
from mathutils import Vector


_RED_EDGE_RE = re.compile(r'"(\d+)"\s*->\s*"(\d+)"[^\]]*color="red4"[^\]]*id="([^"]*)"')
_NODE_LABEL_RE = re.compile(r'"(\d+)"\s*\[[^\]]*label="([^"]*)"')
_BROKEN_SIDE_SUFFIX_RE = re.compile(r"\.([LRlr])\.\d+$")


def check_depsgraph_cycles():
    """Inspect Blender's live Depsgraph for C++-flagged red4 dependency cycle edges."""
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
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
    return {"cycle_edge_count": len(edges), "cycle_edges": edges[:20]}


def _enter_armature_edit(arm_obj):
    ctx = bpy.context
    prev_active = ctx.view_layer.objects.active
    if prev_active and prev_active.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    ctx.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    return prev_active


def _exit_armature_edit(prev_active):
    bpy.ops.object.mode_set(mode="OBJECT")
    if prev_active:
        bpy.context.view_layer.objects.active = prev_active


def _world_to_arm(arm_obj, pt):
    return arm_obj.matrix_world.inverted() @ Vector(pt)


def _measure_piston_coaxial_error(arm_obj, bone_a_name, bone_b_name):
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    ev_arm = arm_obj.evaluated_get(dg)
    pa = ev_arm.pose.bones[bone_a_name]
    pb = ev_arm.pose.bones[bone_b_name]
    # Use float64 atan2(|a x b|, |a . b|) to avoid float32 acos(1-eps) precision loss
    ha = [float(c) for c in pa.head]
    ta = [float(c) for c in pa.tail]
    hb = [float(c) for c in pb.head]
    tb = [float(c) for c in pb.tail]
    va = [ta[i] - ha[i] for i in range(3)]
    vb = [tb[i] - hb[i] for i in range(3)]
    la = math.sqrt(sum(c * c for c in va))
    lb = math.sqrt(sum(c * c for c in vb))
    va = [c / la for c in va]
    vb = [c / lb for c in vb]
    cx = va[1] * vb[2] - va[2] * vb[1]
    cy = va[2] * vb[0] - va[0] * vb[2]
    cz = va[0] * vb[1] - va[1] * vb[0]
    cross_len = math.sqrt(cx * cx + cy * cy + cz * cz)
    dot_abs = abs(sum(va[i] * vb[i] for i in range(3)))
    angle_deg = math.degrees(math.atan2(cross_len, dot_abs))
    # Lateral offset of pb.head from ray(pa.head, va)
    diff = [hb[i] - ha[i] for i in range(3)]
    proj = sum(diff[i] * va[i] for i in range(3))
    perp = [diff[i] - va[i] * proj for i in range(3)]
    perp_len = math.sqrt(sum(c * c for c in perp))
    return round(angle_deg, 6), round(perp_len, 6)


def add_piston(
    armature_name,
    upper_bone,
    lower_bone,
    head_a,
    head_b,
    *,
    name="Piston",
    mode="passive-targets",
    lock_axis="LOCK_X",
    target_len=0.05,
    test_bend_deg=40.0,
    test_bend_axis="X",
):
    """Build an acyclic hydraulic piston and verify 0.0000 deg coaxial alignment & 0 cycles."""
    arm_obj = bpy.data.objects.get(armature_name)
    if arm_obj is None or arm_obj.type != "ARMATURE":
        raise ValueError(f"Armature not found: {armature_name}")

    pa_local = _world_to_arm(arm_obj, head_a)
    pb_local = _world_to_arm(arm_obj, head_b)
    span = pb_local - pa_local
    dist = float(span.length)
    if dist < 1e-5:
        raise ValueError("Piston endpoints head_a and head_b must be distinct")
    dir_ab = span.normalized()
    half_len = dist * 0.55

    prev_active = _enter_armature_edit(arm_obj)
    created_bones = []
    try:
        ebones = arm_obj.data.edit_bones
        if upper_bone not in ebones:
            raise ValueError(f"Upper bone not found: '{upper_bone}'")
        if lower_bone not in ebones:
            raise ValueError(f"Lower bone not found: '{lower_bone}'")
        eb_up = ebones[upper_bone]
        eb_lo = ebones[lower_bone]

        if mode == "passive-targets":
            tgt_a_name = f"TGT_{name}_A"
            tgt_b_name = f"TGT_{name}_B"
            def_a_name = f"DEF_{name}_A"
            def_b_name = f"DEF_{name}_B"

            tgt_a = ebones.new(tgt_a_name)
            tgt_a.head = pa_local
            tgt_a.tail = pa_local + dir_ab * min(target_len, dist * 0.25)
            tgt_a.parent = eb_up
            tgt_a.use_deform = False

            tgt_b = ebones.new(tgt_b_name)
            tgt_b.head = pb_local
            tgt_b.tail = pb_local - dir_ab * min(target_len, dist * 0.25)
            tgt_b.parent = eb_lo
            tgt_b.use_deform = False

            def_a = ebones.new(def_a_name)
            def_a.head = pa_local
            def_a.tail = pa_local + dir_ab * half_len
            def_a.parent = eb_up
            def_a.use_deform = True

            def_b = ebones.new(def_b_name)
            def_b.head = pb_local
            def_b.tail = pb_local - dir_ab * half_len
            def_b.parent = eb_lo
            def_b.use_deform = True

            created_bones = [tgt_a_name, tgt_b_name, def_a_name, def_b_name]
        elif mode == "locked-track":
            tgt_b_name = f"TGT_{name}_B"
            def_a_name = f"DEF_{name}_A"
            def_b_name = f"DEF_{name}_B"

            tgt_b = ebones.new(tgt_b_name)
            tgt_b.head = pb_local
            tgt_b.tail = pb_local - dir_ab * min(target_len, dist * 0.25)
            tgt_b.parent = eb_lo
            tgt_b.use_deform = False

            def_a = ebones.new(def_a_name)
            def_a.head = pa_local
            def_a.tail = pa_local + dir_ab * half_len
            def_a.parent = eb_up
            def_a.use_deform = True

            # Flipped inner rod parented to outer cylinder (zero cycle!)
            def_b = ebones.new(def_b_name)
            def_b.head = pb_local
            def_b.tail = pb_local - dir_ab * half_len
            def_b.parent = def_a
            def_b.use_deform = True

            created_bones = [tgt_b_name, def_a_name, def_b_name]
        else:
            raise ValueError(f"Unsupported piston mode: '{mode}'")
    finally:
        _exit_armature_edit(prev_active)

    # Wire acyclic constraints in Pose space
    pbones = arm_obj.pose.bones
    if mode == "passive-targets":
        c_a = pbones[def_a_name].constraints.new("DAMPED_TRACK")
        c_a.target = arm_obj
        c_a.subtarget = tgt_b_name
        c_a.track_axis = "TRACK_Y"

        c_b = pbones[def_b_name].constraints.new("DAMPED_TRACK")
        c_b.target = arm_obj
        c_b.subtarget = tgt_a_name
        c_b.track_axis = "TRACK_Y"
    else:
        c_a = pbones[def_a_name].constraints.new("LOCKED_TRACK")
        c_a.target = arm_obj
        c_a.subtarget = tgt_b_name
        c_a.track_axis = "TRACK_Y"
        c_a.lock_axis = lock_axis

        c_b = pbones[def_b_name].constraints.new("COPY_LOCATION")
        c_b.target = arm_obj
        c_b.subtarget = tgt_b_name

    cycles = check_depsgraph_cycles()
    rest_angle, rest_offset = _measure_piston_coaxial_error(arm_obj, def_a_name, def_b_name)

    # Live non-rest bend verification inside try/finally
    bend_angle, bend_offset = rest_angle, rest_offset
    if abs(test_bend_deg) > 1e-4:
        pb_lo = pbones[lower_bone]
        orig_mode = pb_lo.rotation_mode
        orig_rot_e = pb_lo.rotation_euler.copy()
        orig_rot_q = pb_lo.rotation_quaternion.copy()
        try:
            pb_lo.rotation_mode = "XYZ"
            axis_i = "XYZ".index(test_bend_axis)
            pb_lo.rotation_euler[axis_i] = orig_rot_e[axis_i] + math.radians(test_bend_deg)
            bend_angle, bend_offset = _measure_piston_coaxial_error(arm_obj, def_a_name, def_b_name)
        finally:
            pb_lo.rotation_euler = orig_rot_e
            pb_lo.rotation_quaternion = orig_rot_q
            pb_lo.rotation_mode = orig_mode
            bpy.context.view_layer.update()

    ok = cycles["cycle_edge_count"] == 0 and bend_angle < 1e-3 and bend_offset < 1e-4
    return {
        "status": "pass" if ok else "fail",
        "armature": arm_obj.name,
        "mode": mode,
        "created_bones": created_bones,
        "rest_length": round(dist, 6),
        "rest_coaxial_error_deg": rest_angle,
        "rest_lateral_offset": rest_offset,
        "bend_test_deg": test_bend_deg,
        "bend_coaxial_error_deg": bend_angle,
        "bend_lateral_offset": bend_offset,
        "depsgraph_cycles": cycles,
    }


def add_floating_armor(
    armature_name,
    parent_bone,
    driver_bone,
    head,
    tail,
    *,
    name="Armor_Helper",
    influence=0.35,
    min_deg=(0.0, -15.0, -15.0),
    max_deg=(75.0, 15.0, 15.0),
):
    """Build a floating collision-avoidance armor bone with Copy Rotation + Limit Rotation."""
    arm_obj = bpy.data.objects.get(armature_name)
    if arm_obj is None or arm_obj.type != "ARMATURE":
        raise ValueError(f"Armature not found: {armature_name}")

    h_local = _world_to_arm(arm_obj, head)
    t_local = _world_to_arm(arm_obj, tail)
    if (t_local - h_local).length < 1e-5:
        raise ValueError("Armor bone head and tail must be distinct")

    prev_active = _enter_armature_edit(arm_obj)
    try:
        ebones = arm_obj.data.edit_bones
        if parent_bone not in ebones:
            raise ValueError(f"Parent bone not found: '{parent_bone}'")
        if driver_bone not in ebones:
            raise ValueError(f"Driver bone not found: '{driver_bone}'")
        eb = ebones.new(name)
        eb.head = h_local
        eb.tail = t_local
        eb.parent = ebones[parent_bone]
        eb.use_deform = True
        bone_name = eb.name
    finally:
        _exit_armature_edit(prev_active)

    pb = arm_obj.pose.bones[bone_name]
    c_rot = pb.constraints.new("COPY_ROTATION")
    c_rot.target = arm_obj
    c_rot.subtarget = driver_bone
    c_rot.target_space = "LOCAL"
    c_rot.owner_space = "LOCAL"
    c_rot.mix_mode = "ADD"
    c_rot.influence = float(influence)

    c_lim = pb.constraints.new("LIMIT_ROTATION")
    c_lim.owner_space = "LOCAL"
    c_lim.use_transform_limit = True
    c_lim.use_limit_x = True
    c_lim.use_limit_y = True
    c_lim.use_limit_z = True
    c_lim.min_x, c_lim.min_y, c_lim.min_z = [math.radians(a) for a in min_deg]
    c_lim.max_x, c_lim.max_y, c_lim.max_z = [math.radians(a) for a in max_deg]

    cycles = check_depsgraph_cycles()
    return {
        "status": "pass" if cycles["cycle_edge_count"] == 0 else "fail",
        "armature": arm_obj.name,
        "bone": bone_name,
        "parent_bone": parent_bone,
        "driver_bone": driver_bone,
        "copy_rotation_influence": influence,
        "limit_deg": {"min": list(min_deg), "max": list(max_deg)},
        "depsgraph_cycles": cycles,
    }


def add_twist_bones(
    armature_name,
    upper_bone,
    lower_bone,
    *,
    end_bone=None,
    side_suffix="",
    twist_segments=1,
    add_corrective=True,
    corrective_scale_z=1.20,
):
    """Build volume-preserving upper/lower twist helpers + optional P2Design bisector corrective bone."""
    arm_obj = bpy.data.objects.get(armature_name)
    if arm_obj is None or arm_obj.type != "ARMATURE":
        raise ValueError(f"Armature not found: {armature_name}")
    if twist_segments < 1:
        raise ValueError("twist_segments must be >= 1")

    suf = f".{side_suffix}" if (side_suffix and not side_suffix.startswith(".")) else side_suffix
    prev_active = _enter_armature_edit(arm_obj)
    upper_twists = []
    lower_twists = []
    cor_name = None
    try:
        ebones = arm_obj.data.edit_bones
        if upper_bone not in ebones:
            raise ValueError(f"Upper bone not found: '{upper_bone}'")
        if lower_bone not in ebones:
            raise ValueError(f"Lower bone not found: '{lower_bone}'")
        if end_bone and end_bone not in ebones:
            raise ValueError(f"End bone not found: '{end_bone}'")

        eb_up = ebones[upper_bone]
        eb_lo = ebones[lower_bone]
        up_vec = eb_up.tail - eb_up.head
        lo_vec = eb_lo.tail - eb_lo.head
        up_roll = eb_up.roll
        lo_roll = eb_lo.roll

        # Upper-limb twist bones (parent = upper_bone's parent if available, else upper_bone)
        up_parent = eb_up.parent if eb_up.parent is not None else eb_up
        for i in range(twist_segments):
            frac0 = i / (twist_segments + 1)
            frac1 = (i + 1) / (twist_segments + 1)
            tname = f"Roll_{upper_bone}" if twist_segments == 1 else f"Roll_{upper_bone}_{i + 1}"
            if suf and not tname.endswith(suf):
                tname += suf
            eb = ebones.new(tname)
            eb.head = eb_up.head + up_vec * frac0
            eb.tail = eb_up.head + up_vec * frac1
            eb.roll = up_roll
            eb.parent = up_parent
            eb.use_deform = True
            upper_twists.append((eb.name, (i + 1) / (twist_segments + 1)))

        # Lower-limb (forearm/shin) twist bones (parent = lower_bone, driven by end_bone roll)
        for i in range(twist_segments):
            frac0 = (i + 1) / (twist_segments + 1)
            frac1 = min(1.0, frac0 + 1.0 / (twist_segments + 1))
            tname = f"Roll_{lower_bone}" if twist_segments == 1 else f"Roll_{lower_bone}_{i + 1}"
            if suf and not tname.endswith(suf):
                tname += suf
            eb = ebones.new(tname)
            eb.head = eb_lo.head + lo_vec * frac0
            eb.tail = eb_lo.head + lo_vec * frac1
            eb.roll = lo_roll
            eb.parent = eb_lo
            eb.use_deform = True
            lower_twists.append((eb.name, (i + 1) / (twist_segments + 1)))

        # Optional P2Design bisector corrective bone at the joint hinge (eb_lo.head)
        if add_corrective:
            cname = f"Cor_{lower_bone}"
            if suf and not cname.endswith(suf):
                cname += suf
            eb = ebones.new(cname)
            eb.head = eb_lo.head
            eb.tail = eb_lo.head + lo_vec.normalized() * (lo_vec.length * 0.25)
            eb.roll = lo_roll
            eb.parent = eb_up
            eb.use_deform = True
            cor_name = eb.name
    finally:
        _exit_armature_edit(prev_active)

    pbones = arm_obj.pose.bones
    wired = []

    # Upper twist: swing follows upper_bone via Damped Track, roll damped via Copy Rotation Y
    for tname, weight in upper_twists:
        pb = pbones[tname]
        c_aim = pb.constraints.new("DAMPED_TRACK")
        c_aim.target = arm_obj
        c_aim.subtarget = lower_bone
        c_aim.track_axis = "TRACK_Y"

        c_roll = pb.constraints.new("COPY_ROTATION")
        c_roll.target = arm_obj
        c_roll.subtarget = upper_bone
        c_roll.use_x = False
        c_roll.use_y = True
        c_roll.use_z = False
        c_roll.target_space = "LOCAL"
        c_roll.owner_space = "LOCAL"
        c_roll.mix_mode = "ADD"
        c_roll.influence = float(weight)
        wired.append({"bone": tname, "type": "upper_twist", "source": upper_bone, "roll_weight": round(weight, 3)})

    # Lower twist: inherits lower_bone swing by parenting, copies distal end_bone Y roll
    roll_source = end_bone or lower_bone
    for tname, weight in lower_twists:
        pb = pbones[tname]
        if end_bone:
            c_roll = pb.constraints.new("COPY_ROTATION")
            c_roll.target = arm_obj
            c_roll.subtarget = end_bone
            c_roll.use_x = False
            c_roll.use_y = True
            c_roll.use_z = False
            c_roll.target_space = "LOCAL"
            c_roll.owner_space = "LOCAL"
            c_roll.mix_mode = "ADD"
            c_roll.influence = float(weight)
        wired.append({"bone": tname, "type": "lower_twist", "source": roll_source, "roll_weight": round(weight, 3)})

    # P2Design bisector corrective bone: Copy Rotation 0.5 + Transformation Rot X -> Scale Z
    if cor_name:
        pb = pbones[cor_name]
        c_half = pb.constraints.new("COPY_ROTATION")
        c_half.target = arm_obj
        c_half.subtarget = lower_bone
        c_half.target_space = "LOCAL"
        c_half.owner_space = "LOCAL"
        c_half.influence = 0.5

        c_vol = pb.constraints.new("TRANSFORM")
        c_vol.target = arm_obj
        c_vol.subtarget = lower_bone
        c_vol.target_space = "LOCAL"
        c_vol.owner_space = "LOCAL"
        c_vol.map_from = "ROTATION"
        c_vol.map_to = "SCALE"
        c_vol.from_min_x_rot = 0.0
        c_vol.from_max_x_rot = math.radians(90.0)
        c_vol.map_to_z_from = "X"
        c_vol.to_min_z_scale = 1.0
        c_vol.to_max_z_scale = float(corrective_scale_z)
        c_vol.mix_mode_scale = "MULTIPLY"
        wired.append({
            "bone": cor_name,
            "type": "bisector_corrective",
            "source": lower_bone,
            "half_rot": 0.5,
            "scale_z_at_90deg": corrective_scale_z,
        })

    cycles = check_depsgraph_cycles()
    return {
        "status": "pass" if cycles["cycle_edge_count"] == 0 else "fail",
        "armature": arm_obj.name,
        "helpers": wired,
        "depsgraph_cycles": cycles,
    }


def _split_side_suffix(name: str):
    """Return (stem, side_suffix) where side_suffix is '.L', '.R', or ''."""
    if _BROKEN_SIDE_SUFFIX_RE.search(name):
        raise ValueError(
            f"Bone name '{name}' ends with a broken duplicate side suffix (e.g. '.L.001') "
            "which silently breaks Blender Armature X-Mirror & Symmetrize. Put indices BEFORE '.L'/'.R'."
        )
    if name.endswith(".L") or name.endswith(".l"):
        return name[:-2], ".L"
    if name.endswith(".R") or name.endswith(".r"):
        return name[:-2], ".R"
    return name, ""


def add_hair_chains(
    arm_name,
    parent_bone,
    chains,
    *,
    hub_name="Fur-HeadBase",
    hub_head=None,
    hub_tail=None,
    min_bones=2,
    deform_chains=True,
    hub_deform=False,
):
    """Build a hub-and-chain secondary physics hierarchy for hair, fur tufts, ribbons, or tassels.

    Parents every chain root disconnected (``use_connect=False``) to a single hub bone so
    one ``VRCPhysBone`` (``Multi-Child Type = Ignore``) or SpringBone group drives all chains.
    Enforces ``min_bones`` connected bones per chain (default 2 for VRChat PhysBone, where
    1-bone chains freeze silently; pass 1 only for VRM virtual-tail leaves) and guards against
    broken ``.L.001`` / ``.R.001`` duplicate suffixes that break Blender Armature X-Mirror.
    """
    arm_obj = bpy.data.objects.get(arm_name)
    if not arm_obj or arm_obj.type != "ARMATURE":
        raise ValueError(f"Armature '{arm_name}' not found")
    if not chains:
        raise ValueError("chains must be a non-empty list of chain specs")
    if int(min_bones) < 1:
        raise ValueError("min_bones must be >= 1")
    if _BROKEN_SIDE_SUFFIX_RE.search(hub_name):
        raise ValueError(f"hub_name '{hub_name}' has a broken duplicate side suffix")

    # Validate & expand specs (including optional deterministic .L <-> .R mirroring)
    expanded = []
    for idx, spec in enumerate(chains):
        cname = str(spec.get("name", "")).strip()
        pts = spec.get("points")
        if not cname:
            raise ValueError(f"chains[{idx}] missing 'name'")
        stem, side = _split_side_suffix(cname)
        if not pts or len(pts) < int(min_bones) + 1:
            n_segs = (len(pts) - 1) if pts else 0
            raise ValueError(
                f"Chain '{cname}' produces {n_segs} bone(s), below min_bones={min_bones} "
                "(VRChat VRCPhysBone requires >=2 connected bones per dynamic chain; pass >=3 points)."
            )
        norm_pts = [Vector((float(p[0]), float(p[1]), float(p[2]))) for p in pts]
        expanded.append((stem, side, norm_pts))
        if spec.get("mirror"):
            if not side:
                raise ValueError(f"Chain '{cname}' set mirror=True but has no '.L' or '.R' suffix")
            opp = ".R" if side == ".L" else ".L"
            # Mirror X in armature local space (consistent with Blender Armature X-Mirror)
            mir_pts = []
            for p_w in norm_pts:
                p_loc = _world_to_arm(arm_obj, p_w)
                p_mir_loc = Vector((-p_loc.x, p_loc.y, p_loc.z))
                mir_pts.append(arm_obj.matrix_world @ p_mir_loc)
            expanded.append((stem, opp, mir_pts))

    prev_active = _enter_armature_edit(arm_obj)
    created_chains = []
    try:
        ebones = arm_obj.data.edit_bones
        if parent_bone not in ebones:
            raise ValueError(f"Parent bone '{parent_bone}' not in '{arm_name}'")
        p_eb = ebones[parent_bone]

        if hub_name in ebones:
            hub_eb = ebones[hub_name]
            hub_reused = True
        else:
            hub_eb = ebones.new(hub_name)
            h_loc = _world_to_arm(arm_obj, hub_head) if hub_head is not None else p_eb.head.copy()
            if hub_tail is not None:
                t_loc = _world_to_arm(arm_obj, hub_tail)
            else:
                h_dir = (p_eb.tail - p_eb.head)
                if h_dir.length < 1e-5:
                    h_dir = Vector((0.0, 0.0, 0.05))
                t_loc = h_loc + h_dir.normalized() * min(0.06, max(0.02, h_dir.length * 0.35))
            hub_eb.head = h_loc
            hub_eb.tail = t_loc
            hub_eb.parent = p_eb
            hub_eb.use_connect = False
            hub_eb.use_deform = bool(hub_deform)
            hub_reused = False

        for stem, side, w_pts in expanded:
            chain_bone_names = []
            prev_eb = None
            for seg_idx in range(len(w_pts) - 1):
                bname = f"{stem}_{seg_idx + 1:02d}{side}"
                if bname in ebones:
                    ebones.remove(ebones[bname])
                eb = ebones.new(bname)
                p0 = _world_to_arm(arm_obj, w_pts[seg_idx])
                p1 = _world_to_arm(arm_obj, w_pts[seg_idx + 1])
                if (p1 - p0).length < 1e-5:
                    raise ValueError(f"Zero-length segment in chain '{stem}{side}' at index {seg_idx}")
                eb.head = p0
                eb.tail = p1
                eb.use_deform = bool(deform_chains)
                if prev_eb is None:
                    eb.parent = hub_eb
                    eb.use_connect = False
                else:
                    eb.parent = prev_eb
                    eb.use_connect = True
                prev_eb = eb
                chain_bone_names.append(eb.name)
            created_chains.append({
                "chain": f"{stem}{side}",
                "bone_count": len(chain_bone_names),
                "bones": chain_bone_names,
                "parent_hub": hub_eb.name,
            })

        broken_existing = sorted(b.name for b in ebones if _BROKEN_SIDE_SUFFIX_RE.search(b.name))
    finally:
        _exit_armature_edit(prev_active)

    cycles = check_depsgraph_cycles()
    status = "pass" if (cycles["cycle_edge_count"] == 0 and not broken_existing) else "fail"
    return {
        "status": status,
        "armature": arm_obj.name,
        "parent_bone": parent_bone,
        "hub_bone": hub_name,
        "hub_reused": hub_reused,
        "min_bones_enforced": int(min_bones),
        "chains_created": created_chains,
        "broken_side_suffix_bones": broken_existing,
        "depsgraph_cycles": cycles,
    }


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_pi = sub.add_parser("add-piston", help="Build acyclic 0-cycle hydraulic piston")
    p_pi.add_argument("--armature", required=True)
    p_pi.add_argument("--upper-bone", required=True)
    p_pi.add_argument("--lower-bone", required=True)
    p_pi.add_argument("--head-a", type=float, nargs=3, required=True)
    p_pi.add_argument("--head-b", type=float, nargs=3, required=True)
    p_pi.add_argument("--name", default="Piston")
    p_pi.add_argument("--mode", choices=["passive-targets", "locked-track"], default="passive-targets")
    p_pi.add_argument("--lock-axis", default="LOCK_X", choices=["LOCK_X", "LOCK_Y", "LOCK_Z"])
    p_pi.add_argument("--test-bend-deg", type=float, default=40.0)
    p_pi.add_argument("--test-bend-axis", default="X", choices=["X", "Y", "Z"])
    p_pi.add_argument("--save", type=Path)
    p_pi.add_argument("--out", type=Path)

    p_fa = sub.add_parser("add-floating-armor", help="Build collision-avoidance floating armor bone")
    p_fa.add_argument("--armature", required=True)
    p_fa.add_argument("--parent-bone", required=True)
    p_fa.add_argument("--driver-bone", required=True)
    p_fa.add_argument("--head", type=float, nargs=3, required=True)
    p_fa.add_argument("--tail", type=float, nargs=3, required=True)
    p_fa.add_argument("--name", default="Armor_Helper")
    p_fa.add_argument("--influence", type=float, default=0.35)
    p_fa.add_argument("--min-deg", type=float, nargs=3, default=[0.0, -15.0, -15.0])
    p_fa.add_argument("--max-deg", type=float, nargs=3, default=[75.0, 15.0, 15.0])
    p_fa.add_argument("--save", type=Path)
    p_fa.add_argument("--out", type=Path)

    p_tw = sub.add_parser("add-twist-bones", help="Build limb twist + bisector corrective chain")
    p_tw.add_argument("--armature", required=True)
    p_tw.add_argument("--upper-bone", required=True)
    p_tw.add_argument("--lower-bone", required=True)
    p_tw.add_argument("--end-bone")
    p_tw.add_argument("--side", default="")
    p_tw.add_argument("--twist-segments", type=int, default=1)
    p_tw.add_argument("--no-corrective", action="store_true")
    p_tw.add_argument("--corrective-scale-z", type=float, default=1.20)
    p_tw.add_argument("--save", type=Path)
    p_tw.add_argument("--out", type=Path)

    p_hc = sub.add_parser("add-hair-chains", help="Build hub + multi-bone secondary physics chains (VRChat/VRM safe)")
    p_hc.add_argument("--armature", required=True)
    p_hc.add_argument("--parent-bone", required=True, help="Host bone for hub (e.g. Head or Chest)")
    p_hc.add_argument("--hub-name", default="Fur-HeadBase", help="Dedicated hub bone name")
    p_hc.add_argument("--hub-head", type=float, nargs=3)
    p_hc.add_argument("--hub-tail", type=float, nargs=3)
    p_hc.add_argument("--chains-json", type=Path, required=True, help="JSON file: list of {name, points, mirror?}")
    p_hc.add_argument("--min-bones", type=int, default=2, help="Min connected bones per chain (2 for VRChat, 1 for VRM)")
    p_hc.add_argument("--save", type=Path)
    p_hc.add_argument("--out", type=Path)

    args = parser.parse_args(argv)
    if args.cmd == "add-piston":
        report = add_piston(
            args.armature,
            args.upper_bone,
            args.lower_bone,
            args.head_a,
            args.head_b,
            name=args.name,
            mode=args.mode,
            lock_axis=args.lock_axis,
            test_bend_deg=args.test_bend_deg,
            test_bend_axis=args.test_bend_axis,
        )
    elif args.cmd == "add-floating-armor":
        report = add_floating_armor(
            args.armature,
            args.parent_bone,
            args.driver_bone,
            args.head,
            args.tail,
            name=args.name,
            influence=args.influence,
            min_deg=tuple(args.min_deg),
            max_deg=tuple(args.max_deg),
        )
    elif args.cmd == "add-twist-bones":
        report = add_twist_bones(
            args.armature,
            args.upper_bone,
            args.lower_bone,
            end_bone=args.end_bone,
            side_suffix=args.side,
            twist_segments=args.twist_segments,
            add_corrective=not args.no_corrective,
            corrective_scale_z=args.corrective_scale_z,
        )
    elif args.cmd == "add-hair-chains":
        with args.chains_json.open("r", encoding="utf-8") as fh:
            chains_data = json.load(fh)
        report = add_hair_chains(
            args.armature,
            args.parent_bone,
            chains_data,
            hub_name=args.hub_name,
            hub_head=args.hub_head,
            hub_tail=args.hub_tail,
            min_bones=args.min_bones,
        )
    else:
        raise ValueError(f"Unknown command: {args.cmd}")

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
