"""Clean-room Cats Blender Plugin replacement for Blender 4.x / 5.x (zero dependencies).

Subcommands:
  audit-bones   Audit armature vs Unity Humanoid / VRChat / VRM 1.0, JP L/R inversions,
                protected structural parents vs zero-weight leaf clutter, and Deform=OFF leaks.
  clean-bones   Safely remove or merge unused leaf clutter while STRICTLY protecting
                structural parents (Hips/Spine/Chest/Neck/Head/Arm/Hand/Leg/Foot/Toe/Eye/Jaw/Twist).
  merge-meshes  Join meshes cleanly preserving UVs, materials, Shape Keys, AND Drivers.
  gen-visemes   Generate all 15 VRChat visemes with real composite mixing (NO fake `Ch` bug!).
  prep-report   Full readiness JSON report combining bone, mesh, viseme, and weight checks.

CLI usage:
  blender --factory-startup --disable-autoexec -b avatar.blend --python-exit-code 1 \
    --python <ovm-rig-perform>/scripts/avatar_prep.py -- gen-visemes \
    --object Head --aa AA --oh OH --ch CH --save out.blend --out work/visemes.json
"""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
import sys

import bpy
import numpy as np


# Ensure sibling helper imports work when invoked via `blender --python ...`
_SCRIPT_DIR = Path(__file__).resolve().parent
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

from safe_apply_modifiers import restore_drivers, snapshot_drivers  # noqa: E402


# Unity Humanoid / VRM 1.0 canonical bone patterns (required + optional)
_HUMANOID_REQUIRED = {
    "hips": [r"^hips?$", r"pelvis", r"センター|下半身|腰"],
    "spine": [r"^spine(\.0*0?1)?$", r"上半身$"],
    "head": [r"^head$", r"頭"],
    "leftUpperArm": [r"(left|l)[._\-\s]*upper[._\-\s]*arm", r"upper[._\-\s]*arm[._\-\s]*(l|left)$", r"左腕$"],
    "leftLowerArm": [r"(left|l)[._\-\s]*(lower[._\-\s]*arm|forearm)", r"(lower[._\-\s]*arm|forearm)[._\-\s]*(l|left)$", r"左ひじ"],
    "leftHand": [r"(left|l)[._\-\s]*(hand|wrist)", r"(hand|wrist)[._\-\s]*(l|left)$", r"左手首"],
    "rightUpperArm": [r"(right|r)[._\-\s]*upper[._\-\s]*arm", r"upper[._\-\s]*arm[._\-\s]*(r|right)$", r"右腕$"],
    "rightLowerArm": [r"(right|r)[._\-\s]*(lower[._\-\s]*arm|forearm)", r"(lower[._\-\s]*arm|forearm)[._\-\s]*(r|right)$", r"右ひじ"],
    "rightHand": [r"(right|r)[._\-\s]*(hand|wrist)", r"(hand|wrist)[._\-\s]*(r|right)$", r"右手首"],
    "leftUpperLeg": [r"(left|l)[._\-\s]*(upper[._\-\s]*leg|thigh)", r"(upper[._\-\s]*leg|thigh)[._\-\s]*(l|left)$", r"左足$"],
    "leftLowerLeg": [r"(left|l)[._\-\s]*(lower[._\-\s]*leg|shin|calf)", r"(lower[._\-\s]*leg|shin|calf)[._\-\s]*(l|left)$", r"左ひざ"],
    "leftFoot": [r"(left|l)[._\-\s]*(foot|ankle)", r"(foot|ankle)[._\-\s]*(l|left)$", r"左足首"],
    "rightUpperLeg": [r"(right|r)[._\-\s]*(upper[._\-\s]*leg|thigh)", r"(upper[._\-\s]*leg|thigh)[._\-\s]*(r|right)$", r"右足$"],
    "rightLowerLeg": [r"(right|r)[._\-\s]*(lower[._\-\s]*leg|shin|calf)", r"(lower[._\-\s]*leg|shin|calf)[._\-\s]*(r|right)$", r"右ひざ"],
    "rightFoot": [r"(right|r)[._\-\s]*(foot|ankle)", r"(foot|ankle)[._\-\s]*(r|right)$", r"右足首"],
}

_HUMANOID_OPTIONAL = {
    "chest": [r"^chest$", r"spine\.?0*2$", r"上半身2"],
    "upperChest": [r"upper[._\-\s]*chest", r"spine\.?0*3$"],
    "neck": [r"^neck$", r"首"],
    "leftShoulder": [r"(left|l)[._\-\s]*(shoulder|clavicle)", r"(shoulder|clavicle)[._\-\s]*(l|left)$", r"左肩"],
    "rightShoulder": [r"(right|r)[._\-\s]*(shoulder|clavicle)", r"(shoulder|clavicle)[._\-\s]*(r|right)$", r"右肩"],
    "leftToes": [r"(left|l)[._\-\s]*toes?", r"toes?[._\-\s]*(l|left)$", r"左つま先"],
    "rightToes": [r"(right|r)[._\-\s]*toes?", r"toes?[._\-\s]*(r|right)$", r"右つま先"],
    "leftEye": [r"(left|l)[._\-\s]*eye", r"eye[._\-\s]*(l|left)$", r"左目"],
    "rightEye": [r"(right|r)[._\-\s]*eye", r"eye[._\-\s]*(r|right)$", r"右目"],
    "jaw": [r"^jaw$", r"あご|顎"],
}

_PROTECTED_STRUCTURAL_RE = re.compile(
    r"(^|[._\-\s])("
    r"hips?|pelvis|root|spine\d*|chest|upperchest|neck|head|"
    r"shoulder|clavicle|upperarm|lowerarm|forearm|hand|wrist|"
    r"upperleg|thigh|lowerleg|shin|calf|foot|ankle|hock|toes?|"
    r"eye|jaw|twist|roll|aim|cor|helper|armor|piston|"
    r"thumb|index|middle|ring|little|pinky"
    r")(\d*|[._\-\s]|$)",
    re.IGNORECASE,
)

# Real composite mixing recipes for all 15 VRChat visemes (0..14)
# Derived from standard Oculus/VRChat 15-viseme phoneme articulations:
#   3key  : uses (aa, oh, ch) — clean-room starter mix matching VRChat lip-sync dynamics
#   5vowel: uses (aa, ih, ou, e, oh) — Japanese A/I/U/E/O starter mix
#   arkit : uses standard ARKit mouth keys
VISEME_RECIPES_3KEY = {
    "sil": {},
    "pp": {"ch": 0.15},
    "ff": {"ch": 0.35, "oh": 0.15},
    "th": {"aa": 0.35, "ch": 0.35},
    "dd": {"aa": 0.30, "ch": 0.55},
    "kk": {"aa": 0.55, "ch": 0.25},
    "ch": {"ch": 1.00},
    "ss": {"ch": 0.80},
    "nn": {"aa": 0.20, "ch": 0.45},
    "rr": {"ch": 0.45, "oh": 0.35},
    "aa": {"aa": 1.00},
    "e": {"aa": 0.50, "ch": 0.55},
    "ih": {"aa": 0.35, "ch": 0.70},
    "oh": {"oh": 1.00},
    "ou": {"oh": 0.75, "ch": 0.15},
}

VISEME_RECIPES_5VOWEL = {
    "sil": {},
    "pp": {"ou": 0.15},
    "ff": {"ih": 0.30, "ou": 0.20},
    "th": {"aa": 0.30, "ih": 0.40},
    "dd": {"aa": 0.25, "e": 0.45},
    "kk": {"aa": 0.50, "ih": 0.25},
    "ch": {"ih": 0.75, "ou": 0.25},
    "ss": {"ih": 0.85},
    "nn": {"e": 0.35, "ih": 0.25},
    "rr": {"e": 0.30, "ou": 0.45},
    "aa": {"aa": 1.00},
    "e": {"e": 1.00},
    "ih": {"ih": 1.00},
    "oh": {"oh": 1.00},
    "ou": {"ou": 1.00},
}

VISEME_RECIPES_ARKIT = {
    "sil": {},
    "pp": {"mouthClose": 0.65, "mouthPressLeft": 0.40, "mouthPressRight": 0.40},
    "ff": {"mouthFunnel": 0.20, "mouthLowerDownLeft": 0.25, "mouthLowerDownRight": 0.25},
    "th": {"jawOpen": 0.25, "mouthSmileLeft": 0.25, "mouthSmileRight": 0.25},
    "dd": {"jawOpen": 0.30, "mouthSmileLeft": 0.30, "mouthSmileRight": 0.30},
    "kk": {"jawOpen": 0.50, "mouthStretchLeft": 0.20, "mouthStretchRight": 0.20},
    "ch": {"jawOpen": 0.20, "mouthFunnel": 0.55, "mouthStretchLeft": 0.35, "mouthStretchRight": 0.35},
    "ss": {"jawOpen": 0.15, "mouthSmileLeft": 0.45, "mouthSmileRight": 0.45},
    "nn": {"jawOpen": 0.22, "mouthClose": 0.25},
    "rr": {"jawOpen": 0.22, "mouthFunnel": 0.45, "mouthPucker": 0.25},
    "aa": {"jawOpen": 0.90},
    "e": {"jawOpen": 0.45, "mouthSmileLeft": 0.45, "mouthSmileRight": 0.45},
    "ih": {"jawOpen": 0.30, "mouthSmileLeft": 0.60, "mouthSmileRight": 0.60},
    "oh": {"jawOpen": 0.55, "mouthFunnel": 0.70},
    "ou": {"jawOpen": 0.25, "mouthPucker": 0.85, "mouthFunnel": 0.35},
}

_SHORT_NAME_MAP = {"ih": "i", "oh": "o", "ou": "u"}


def _bound_meshes(arm_obj):
    meshes = []
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        if o.parent == arm_obj or any(
            m.type == "ARMATURE" and m.object == arm_obj for m in o.modifiers
        ):
            meshes.append(o)
    return meshes


def _bone_weight_counts(arm_obj, meshes):
    counts = defaultdict(int)
    for m_obj in meshes:
        vg_names = {vg.index: vg.name for vg in m_obj.vertex_groups}
        for v in m_obj.data.vertices:
            for g in v.groups:
                if g.weight > 1e-5:
                    name = vg_names.get(g.group)
                    if name:
                        counts[name] += 1
    return counts


def _constraint_and_driver_bones(arm_obj):
    used = set()
    for o in bpy.data.objects:
        for c in o.constraints:
            sub = getattr(c, "subtarget", "")
            if sub and getattr(c, "target", None) == arm_obj:
                used.add(sub)
        if o.type == "ARMATURE" and o.pose:
            for pb in o.pose.bones:
                for c in pb.constraints:
                    sub = getattr(c, "subtarget", "")
                    if sub and getattr(c, "target", None) == arm_obj:
                        used.add(sub)
    bone_path_re = re.compile(r'pose\.bones\["([^"]+)"\]')
    for db in list(bpy.data.objects) + list(bpy.data.meshes) + list(bpy.data.shape_keys) + list(bpy.data.armatures):
        ad = getattr(db, "animation_data", None)
        if not ad:
            continue
        for fc in ad.drivers:
            for var in fc.driver.variables:
                for t in var.targets:
                    if t.bone_target and (t.id is None or t.id == arm_obj):
                        used.add(t.bone_target)
                    if t.data_path:
                        used.update(bone_path_re.findall(t.data_path))
    return used


def _match_humanoid_slots(bone_names):
    matched = {}
    used = set()
    for slot_dict in (_HUMANOID_REQUIRED, _HUMANOID_OPTIONAL):
        for slot, patterns in slot_dict.items():
            for pat in patterns:
                rx = re.compile(pat, re.IGNORECASE)
                hits = [b for b in bone_names if b not in used and rx.search(b)]
                if hits:
                    # Prefer shortest exact-looking match
                    hits.sort(key=len)
                    matched[slot] = hits[0]
                    used.add(hits[0])
                    break
    return matched


def audit_bones(armature_name):
    """Audit armature bones against Unity Humanoid / VRChat / VRM 1.0 rules."""
    arm_obj = bpy.data.objects.get(armature_name)
    if arm_obj is None or arm_obj.type != "ARMATURE":
        raise ValueError(f"Armature not found: {armature_name}")

    meshes = _bound_meshes(arm_obj)
    weight_counts = _bone_weight_counts(arm_obj, meshes)
    ref_bones = _constraint_and_driver_bones(arm_obj)
    all_bones = list(arm_obj.data.bones)
    bone_names = [b.name for b in all_bones]

    humanoid_map = _match_humanoid_slots(bone_names)
    missing_required = [s for s in _HUMANOID_REQUIRED if s not in humanoid_map]

    jp_lr_flags = []
    lr_spatial_inversions = []
    non_deform_leaks = {}
    zero_weight_protected = {}
    zero_weight_leaf_clutter = []

    jp_left_re = re.compile(r"左")
    jp_right_re = re.compile(r"右")
    en_left_re = re.compile(r"(^|[._\-\s])(l|left)($|[._\-\s\d])|(\.l$|_l$)", re.IGNORECASE)
    en_right_re = re.compile(r"(^|[._\-\s])(r|right)($|[._\-\s\d])|(\.r$|_r$)", re.IGNORECASE)

    for b in all_bones:
        wcount = weight_counts.get(b.name, 0)
        head_x = float((arm_obj.matrix_world @ b.head_local).x)

        if jp_left_re.search(b.name) or jp_right_re.search(b.name):
            jp_lr_flags.append({"bone": b.name, "world_head_x": round(head_x, 4)})
        # Anatomical rule: +X = Left, -X = Right (ignoring midline |x| < 1e-3)
        if abs(head_x) > 1e-3:
            is_left_name = bool(jp_left_re.search(b.name) or (en_left_re.search(b.name) and not en_right_re.search(b.name)))
            is_right_name = bool(jp_right_re.search(b.name) or (en_right_re.search(b.name) and not en_left_re.search(b.name)))
            if is_left_name and head_x < 0:
                lr_spatial_inversions.append({
                    "bone": b.name, "named": "Left", "world_head_x": round(head_x, 4),
                    "note": "Named Left but positioned on -X (anatomical Right)"
                })
            elif is_right_name and head_x > 0:
                lr_spatial_inversions.append({
                    "bone": b.name, "named": "Right", "world_head_x": round(head_x, 4),
                    "note": "Named Right but positioned on +X (anatomical Left)"
                })

        if not b.use_deform and wcount > 0:
            non_deform_leaks[b.name] = wcount

        if wcount == 0:
            reasons = []
            if len(b.children) > 0:
                reasons.append(f"has_{len(b.children)}_children")
            if b.name in ref_bones:
                reasons.append("constraint_or_driver_ref")
            if _PROTECTED_STRUCTURAL_RE.search(b.name) or b.name in humanoid_map.values():
                reasons.append("structural_or_humanoid")
            if reasons:
                zero_weight_protected[b.name] = reasons
            else:
                zero_weight_leaf_clutter.append(b.name)

    handoff_warnings = []
    if "jaw" in humanoid_map:
        handoff_warnings.append(
            f"Jaw bone '{humanoid_map['jaw']}' detected: clear Unity Humanoid Jaw slot for VRChat to prevent stuck ':O' mouth."
        )
    if "leftEye" in humanoid_map or "rightEye" in humanoid_map:
        handoff_warnings.append(
            "Eye bones detected: clear Unity Humanoid LeftEye/RightEye slots if using ARKit/VRCFT blendshape eye tracking."
        )

    issues = []
    if missing_required:
        issues.append(f"Missing required Humanoid slots: {missing_required}")
    if lr_spatial_inversions:
        issues.append(f"{len(lr_spatial_inversions)} bone(s) have inverted anatomical L/R coordinates")
    if non_deform_leaks:
        issues.append(f"{len(non_deform_leaks)} Deform=OFF bone(s) carry mesh weights")

    return {
        "status": "pass" if not issues else "fail",
        "armature": arm_obj.name,
        "total_bones": len(all_bones),
        "deform_bones": sum(1 for b in all_bones if b.use_deform),
        "bound_meshes": [m.name for m in meshes],
        "humanoid_mapping_candidates": humanoid_map,
        "missing_required_humanoid": missing_required,
        "japanese_lr_bones": jp_lr_flags,
        "lr_spatial_inversions": lr_spatial_inversions,
        "non_deform_weight_leaks": non_deform_leaks,
        "zero_weight_protected_structural": zero_weight_protected,
        "zero_weight_leaf_clutter": zero_weight_leaf_clutter,
        "handoff_warnings": handoff_warnings,
        "issues": issues,
    }


def clean_bones(armature_name, *, dry_run=False, protect=()):
    """Safely remove unused leaf clutter bones while STRICTLY protecting structural parents."""
    audit = audit_bones(armature_name)
    protect_set = set(protect)
    candidates = [b for b in audit["zero_weight_leaf_clutter"] if b not in protect_set]
    protected_skipped = {
        k: v for k, v in audit["zero_weight_protected_structural"].items()
    }
    for b in audit["zero_weight_leaf_clutter"]:
        if b in protect_set:
            protected_skipped[b] = ["explicit_protect"]

    removed = []
    if not dry_run and candidates:
        arm_obj = bpy.data.objects[armature_name]
        ctx = bpy.context
        prev_active = ctx.view_layer.objects.active
        prev_mode = prev_active.mode if prev_active else "OBJECT"
        if prev_active and prev_mode != "OBJECT":
            bpy.ops.object.mode_set(mode="OBJECT")
        ctx.view_layer.objects.active = arm_obj
        bpy.ops.object.mode_set(mode="EDIT")
        try:
            ebones = arm_obj.data.edit_bones
            for name in candidates:
                eb = ebones.get(name)
                if eb is not None and len(eb.children) == 0:
                    ebones.remove(eb)
                    removed.append(name)
        finally:
            bpy.ops.object.mode_set(mode="OBJECT")
            if prev_active:
                ctx.view_layer.objects.active = prev_active

    return {
        "status": "pass",
        "armature": armature_name,
        "dry_run": dry_run,
        "removed_bones": removed if not dry_run else [],
        "would_remove_bones": candidates if dry_run else [],
        "protected_zero_weight_bones_kept": protected_skipped,
    }


def merge_meshes(object_names, *, target_name=None, unify_uv_name=None):
    """Join meshes cleanly preserving UVs, materials, Shape Keys, AND ALL Drivers."""
    ctx = bpy.context
    if len(object_names) < 2:
        raise ValueError("merge-meshes requires at least 2 mesh objects")
    objs = []
    for name in object_names:
        o = ctx.view_layer.objects.get(name)
        if o is None or o.type != "MESH":
            raise ValueError(f"Visible mesh not found in active view layer: {name}")
        objs.append(o)

    primary = objs[0]

    # 1. Snapshot ALL drivers from EVERY input mesh before join
    all_driver_snaps = []
    old_sk_refs = []
    old_mesh_refs = []
    old_obj_refs = []
    for o in objs:
        all_driver_snaps.extend(snapshot_drivers(o))
        old_obj_refs.append(o)
        old_mesh_refs.append(o.data)
        if o.data.shape_keys is not None:
            old_sk_refs.append(o.data.shape_keys)

    # Deduplicate driver snapshots by (owner, data_path, array_index) keeping first
    dedup_snaps = []
    seen_keys = set()
    for s in all_driver_snaps:
        k = (s["owner"], s["data_path"], s["array_index"])
        if k not in seen_keys:
            seen_keys.add(k)
            dedup_snaps.append(s)

    # 2. Ensure Basis shape key exists on ALL inputs if ANY input has shape keys
    any_sk = any(o.data.shape_keys is not None for o in objs)
    if any_sk:
        for o in objs:
            if o.data.shape_keys is None:
                o.shape_key_add(name="Basis", from_mix=False)

    # 3. Optional UV layer name unification so join merges matching UV channels cleanly
    if unify_uv_name:
        for o in objs:
            if len(o.data.uv_layers) > 0:
                o.data.uv_layers[0].name = unify_uv_name

    # 4. Perform join cleanly
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    ctx.view_layer.objects.active = primary
    bpy.ops.object.join()

    if target_name:
        primary.name = target_name

    # 5. Restore all snapshotted drivers onto merged mesh
    id_remap = {}
    for ref in old_obj_refs:
        id_remap[ref] = primary
    for ref in old_mesh_refs:
        id_remap[ref] = primary.data
    if primary.data.shape_keys is not None:
        for ref in old_sk_refs:
            id_remap[ref] = primary.data.shape_keys

    restored, failed = restore_drivers(primary, dedup_snaps, id_remap=id_remap)
    ctx.view_layer.update()

    return {
        "status": "pass" if not failed else "fail",
        "merged_object": primary.name,
        "merged_source_count": len(object_names),
        "vertex_count": len(primary.data.vertices),
        "polygon_count": len(primary.data.polygons),
        "material_slots": [m.name if m else None for m in primary.data.materials],
        "uv_layers": [uv.name for uv in primary.data.uv_layers],
        "shape_key_count": len(primary.data.shape_keys.key_blocks) if primary.data.shape_keys else 0,
        "drivers_snapshotted": len(dedup_snaps),
        "drivers_restored": restored,
        "failed_drivers": failed,
    }


def _read_key_coords(kb):
    n = len(kb.data)
    buf = np.empty(n * 3, dtype=np.float32)
    kb.data.foreach_get("co", buf)
    return buf.reshape(n, 3).astype(np.float64)


def _resolve_source_key(key_blocks, requested_name):
    """Exact lookup only — NEVER silently fall back to empty key (defeats Cats fake `Ch` bug)."""
    if requested_name in key_blocks:
        return key_blocks[requested_name]
    lower_map = {kb.name.lower(): kb.name for kb in key_blocks}
    suggestion = lower_map.get(requested_name.lower())
    hint = f" (did you mean exact name '{suggestion}'?)" if suggestion else ""
    raise ValueError(
        f"Source shape key '{requested_name}' does not exist{hint}. "
        "Refusing to generate empty visemes."
    )


def gen_visemes(
    object_name,
    *,
    mode="3key",
    sources=None,
    recipe_path=None,
    prefix="vrc.v_",
    naming="cats",
    overwrite=False,
    sil_epsilon=0.0,
):
    """Generate all 15 VRChat visemes with real composite mixing & non-zero source verification."""
    obj = bpy.context.view_layer.objects.get(object_name)
    if obj is None or obj.type != "MESH":
        raise ValueError(f"Mesh object not found: {object_name}")
    sk = obj.data.shape_keys
    if sk is None or len(sk.key_blocks) < 2:
        raise ValueError(f"Mesh '{object_name}' has no shape keys to build visemes from")

    key_blocks = sk.key_blocks
    basis = key_blocks[0]
    basis_co = _read_key_coords(basis)

    if recipe_path:
        recipe = json.loads(Path(recipe_path).read_text(encoding="utf-8"))
        source_map = {k: k for weights in recipe.values() for k in weights}
    elif mode == "3key":
        recipe = VISEME_RECIPES_3KEY
        source_map = sources or {}
        for req in ("aa", "oh", "ch"):
            if req not in source_map or not source_map[req]:
                raise ValueError(f"Mode '3key' requires --{req} <ShapeKeyName>")
    elif mode == "5vowel":
        recipe = VISEME_RECIPES_5VOWEL
        source_map = sources or {}
        for req in ("aa", "ih", "ou", "e", "oh"):
            if req not in source_map or not source_map[req]:
                raise ValueError(f"Mode '5vowel' requires --{req} <ShapeKeyName>")
    elif mode == "arkit":
        recipe = VISEME_RECIPES_ARKIT
        source_map = {k: k for weights in recipe.values() for k in weights if k in key_blocks}
        if not source_map:
            raise ValueError("Mode 'arkit' found none of the standard ARKit mouth keys on mesh")
    else:
        raise ValueError(f"Unsupported viseme mode: {mode}")

    # Validate every required source key exists and actually displaces vertices!
    deltas = {}
    source_stats = {}
    for logical, actual_name in source_map.items():
        kb = _resolve_source_key(key_blocks, actual_name)
        delta = _read_key_coords(kb) - basis_co
        max_disp = float(np.linalg.norm(delta, axis=1).max()) if len(delta) else 0.0
        if max_disp <= 1e-7:
            raise ValueError(
                f"Source shape key '{actual_name}' has 0 vertex displacement vs Basis! "
                "Refusing to build empty visemes."
            )
        deltas[logical] = delta
        source_stats[logical] = {"key": actual_name, "max_displacement": round(max_disp, 6)}

    created = []
    skipped = []
    viseme_stats = {}
    for vis_id, weights in recipe.items():
        suffix = _SHORT_NAME_MAP.get(vis_id, vis_id) if naming == "short" else vis_id
        out_name = f"{prefix}{suffix}"
        if out_name in key_blocks and not overwrite:
            skipped.append(out_name)
            continue

        combined = np.zeros_like(basis_co)
        for logical, weight in weights.items():
            if logical in deltas:
                combined += deltas[logical] * float(weight)

        if vis_id == "sil" and sil_epsilon > 0.0 and len(combined) > 0:
            combined[0, 2] += float(sil_epsilon)

        final_co = (basis_co + combined).astype(np.float32)
        if out_name in key_blocks:
            kb = key_blocks[out_name]
        else:
            kb = obj.shape_key_add(name=out_name, from_mix=False)
        kb.data.foreach_set("co", final_co.ravel())
        kb.value = 0.0
        max_disp = float(np.linalg.norm(combined, axis=1).max()) if len(combined) else 0.0
        created.append(out_name)
        viseme_stats[out_name] = {
            "max_displacement": round(max_disp, 6),
            "weights": weights,
        }

    obj.data.update()
    non_sil_empty = [
        k for k, v in viseme_stats.items()
        if not k.endswith("sil") and v["max_displacement"] <= 1e-7
    ]
    return {
        "status": "pass" if not non_sil_empty else "fail",
        "object": obj.name,
        "mode": mode,
        "sources_verified": source_stats,
        "created_or_updated": created,
        "skipped_existing": skipped,
        "non_sil_empty_warnings": non_sil_empty,
        "viseme_stats": viseme_stats,
    }


def prep_report(armature_name, mesh_names=()):
    """Combined readiness report for armature and bound meshes."""
    bone_audit = audit_bones(armature_name)
    arm_obj = bpy.data.objects[armature_name]
    targets = [bpy.data.objects[n] for n in mesh_names] if mesh_names else _bound_meshes(arm_obj)
    mesh_reports = []
    for o in targets:
        if o.type != "MESH":
            continue
        sk = o.data.shape_keys
        sk_names = [kb.name for kb in sk.key_blocks] if sk else []
        vrc_visemes = [n for n in sk_names if n.startswith("vrc.v_")]
        preview_keys = [n for n in sk_names if n.startswith("PREVIEW_")]
        mesh_reports.append({
            "object": o.name,
            "vertices": len(o.data.vertices),
            "polygons": len(o.data.polygons),
            "materials": len(o.data.materials),
            "uv_layers": [u.name for u in o.data.uv_layers],
            "modifiers": [{"name": m.name, "type": m.type} for m in o.modifiers],
            "shape_key_count": len(sk_names),
            "vrc_viseme_count": len(vrc_visemes),
            "stray_preview_keys": preview_keys,
            "driver_count": len(snapshot_drivers(o)),
        })
    return {
        "status": bone_audit["status"],
        "armature_audit": bone_audit,
        "meshes": mesh_reports,
    }


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_ab = sub.add_parser("audit-bones", help="Audit armature against Unity/VRC/VRM rules")
    p_ab.add_argument("--armature", required=True)
    p_ab.add_argument("--out", type=Path)

    p_cb = sub.add_parser("clean-bones", help="Safely remove zero-weight leaf clutter only")
    p_cb.add_argument("--armature", required=True)
    p_cb.add_argument("--dry-run", action="store_true")
    p_cb.add_argument("--protect", nargs="+", default=[])
    p_cb.add_argument("--save", type=Path)
    p_cb.add_argument("--out", type=Path)

    p_mm = sub.add_parser("merge-meshes", help="Join meshes preserving UVs, Shape Keys, and Drivers")
    p_mm.add_argument("--objects", nargs="+", required=True)
    p_mm.add_argument("--target-name")
    p_mm.add_argument("--unify-uv")
    p_mm.add_argument("--save", type=Path)
    p_mm.add_argument("--out", type=Path)

    p_gv = sub.add_parser("gen-visemes", help="Generate 15 VRChat visemes with real composite mixing")
    p_gv.add_argument("--object", required=True)
    p_gv.add_argument("--mode", choices=["3key", "5vowel", "arkit"], default="3key")
    p_gv.add_argument("--aa")
    p_gv.add_argument("--oh")
    p_gv.add_argument("--ch")
    p_gv.add_argument("--ih")
    p_gv.add_argument("--ou")
    p_gv.add_argument("--e")
    p_gv.add_argument("--recipe", type=Path)
    p_gv.add_argument("--prefix", default="vrc.v_")
    p_gv.add_argument("--naming", choices=["cats", "short"], default="cats")
    p_gv.add_argument("--overwrite", action="store_true")
    p_gv.add_argument("--sil-epsilon", type=float, default=0.0)
    p_gv.add_argument("--save", type=Path)
    p_gv.add_argument("--out", type=Path)

    p_pr = sub.add_parser("prep-report", help="Generate full avatar readiness JSON report")
    p_pr.add_argument("--armature", required=True)
    p_pr.add_argument("--objects", nargs="+", default=[])
    p_pr.add_argument("--out", type=Path)

    args = parser.parse_args(argv)
    if args.cmd == "audit-bones":
        report = audit_bones(args.armature)
    elif args.cmd == "clean-bones":
        report = clean_bones(args.armature, dry_run=args.dry_run, protect=args.protect)
    elif args.cmd == "merge-meshes":
        report = merge_meshes(args.objects, target_name=args.target_name, unify_uv_name=args.unify_uv)
    elif args.cmd == "gen-visemes":
        sources = {k: getattr(args, k) for k in ("aa", "oh", "ch", "ih", "ou", "e") if getattr(args, k)}
        report = gen_visemes(
            args.object,
            mode=args.mode,
            sources=sources,
            recipe_path=args.recipe,
            prefix=args.prefix,
            naming=args.naming,
            overwrite=args.overwrite,
            sil_epsilon=args.sil_epsilon,
        )
    elif args.cmd == "prep-report":
        report = prep_report(args.armature, args.objects)
    else:
        raise ValueError(f"Unknown command: {args.cmd}")

    save_path = getattr(args, "save", None)
    if save_path:
        bpy.ops.wm.save_as_mainfile(filepath=str(save_path.resolve()))
        report["saved_blend"] = str(save_path.resolve())

    payload = json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    if args.out:
        with args.out.open("x", encoding="utf-8") as stream:
            stream.write(payload)
        print(f"[{args.cmd}] status={report['status']} -> {args.out}")
    else:
        print(payload, end="")


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
