"""Zero-dependency read-only Blender 4.x/5.x scene, Cycles GPU & node socket probe.

Examples:
  blender -b --factory-startup model.blend --python scene_probe.py -- --out work/scene_probe.json
  blender -b --factory-startup --python scene_probe.py -- \
    --describe-node GeometryNodeSDFGridBoolean --overrides '{"operation":"UNION"}'
  blender -b --factory-startup --python scene_probe.py -- --bpy BooleanModifier
"""

import argparse
from collections import defaultdict
import difflib
import json
from pathlib import Path
import re
import sys

import bmesh
import bpy

_CORE_BUILTIN_ADDONS = {
    "cycles",
    "hydra_storm",
    "io_anim_bvh",
    "io_curve_svg",
    "io_mesh_uv_layout",
    "io_scene_fbx",
    "io_scene_gltf2",
    "node_wrangler",
    "pose_library",
    "rigify",
    "ui_translate",
}

_BASE_NODE_PROPS = {
    "rna_type", "type", "location", "location_absolute", "width", "height",
    "dimensions", "name", "label", "inputs", "outputs", "internal_links",
    "parent", "use_custom_color", "color", "select", "show_options",
    "show_preview", "hide", "mute", "show_texture", "bl_idname", "bl_label",
    "bl_description", "bl_icon", "bl_static_type", "bl_width_default",
    "bl_width_min", "bl_width_max", "bl_height_default", "bl_height_min",
    "bl_height_max", "warning_propagation",
}


def _safe_json_val(val):
    if val is None or isinstance(val, (bool, int, float, str)):
        return val
    if hasattr(val, "__iter__"):
        try:
            items = list(val)
            if len(items) <= 16 and all(isinstance(x, (bool, int, float, str)) for x in items):
                return items
        except Exception:
            pass
    return repr(val)


def probe_cycles_gpu():
    """Inspect Cycles device config without permanently mutating user preferences."""
    scene = bpy.context.scene
    cycles_addon = bpy.context.preferences.addons.get("cycles")
    info = {
        "render_engine": scene.render.engine,
        "cycles_addon_enabled": cycles_addon is not None,
        "scene_cycles_device": getattr(scene.cycles, "device", None) if hasattr(scene, "cycles") else None,
        "compute_device_type": None,
        "devices": [],
        "enabled_gpu_devices": [],
        "silent_cpu_fallback": False,
    }
    if cycles_addon is None:
        return info

    prefs = cycles_addon.preferences
    info["compute_device_type"] = getattr(prefs, "compute_device_type", None)

    # Snapshot existing device flags before get_devices() refreshes the list.
    prior_use = {(d.id, d.type, d.name): d.use for d in prefs.devices}
    try:
        prefs.get_devices()
        devices = []
        enabled_gpus = []
        for d in prefs.devices:
            key = (d.id, d.type, d.name)
            use_flag = prior_use.get(key, d.use)
            devices.append({"name": d.name, "type": d.type, "use": bool(use_flag)})
            if use_flag and d.type != "CPU":
                enabled_gpus.append(d.name)
        info["devices"] = devices
        info["enabled_gpu_devices"] = enabled_gpus
    except Exception as exc:
        info["probe_error"] = f"{type(exc).__name__}: {exc}"
    finally:
        if prior_use:
            for d in prefs.devices:
                key = (d.id, d.type, d.name)
                if key in prior_use and d.use != prior_use[key]:
                    d.use = prior_use[key]

    if info["scene_cycles_device"] == "GPU" and not info["enabled_gpu_devices"]:
        info["silent_cpu_fallback"] = True
    info["cpu_on_gpu_capable_host"] = bool(
        info["render_engine"] == "CYCLES"
        and info["scene_cycles_device"] == "CPU"
        and bool(info["enabled_gpu_devices"])
    )
    return info


def probe_addons():
    enabled = sorted(bpy.context.preferences.addons.keys())
    core = []
    extensions_or_third_party = []
    for mod in enabled:
        if mod in _CORE_BUILTIN_ADDONS:
            core.append(mod)
        else:
            extensions_or_third_party.append(mod)
    return {
        "total": len(enabled),
        "core_builtin": core,
        "extensions_and_third_party": extensions_or_third_party,
    }


def _driver_count(id_block):
    ad = getattr(id_block, "animation_data", None)
    return len(ad.drivers) if ad and ad.drivers else 0


def _collect_effective_render_visible_names(view_layer):
    """Return set of object names renderable in active view_layer plus collection states."""
    render_visible_objs = set()
    collection_rows = []

    def _walk(lc, parent_excluded, parent_vp_hidden, parent_ren_hidden):
        coll = lc.collection
        excluded = parent_excluded or bool(lc.exclude)
        vp_hidden = parent_vp_hidden or bool(lc.hide_viewport) or bool(coll.hide_viewport)
        ren_hidden = parent_ren_hidden or bool(coll.hide_render)
        is_root = lc == view_layer.layer_collection
        if not is_root and (excluded or vp_hidden or ren_hidden):
            collection_rows.append({
                "name": coll.name,
                "exclude": excluded,
                "hide_viewport": vp_hidden,
                "hide_render": ren_hidden,
                "mismatch": (not excluded) and (vp_hidden != ren_hidden),
            })
        if not excluded and not ren_hidden:
            for obj in coll.objects:
                if not obj.hide_render:
                    render_visible_objs.add(obj.name)
        for child in lc.children:
            _walk(child, excluded, vp_hidden, ren_hidden)

    _walk(view_layer.layer_collection, False, False, False)
    return render_visible_objs, collection_rows


def probe_objects(filter_names=None, render_visible_names=None):
    ctx = bpy.context
    objs = list(ctx.view_layer.objects)
    if filter_names:
        wanted = set(filter_names)
        objs = [o for o in objs if o.name in wanted]
    if render_visible_names is None:
        render_visible_names, _ = _collect_effective_render_visible_names(ctx.view_layer)

    rows = []
    for obj in sorted(objs, key=lambda o: o.name):
        vp_vis = bool(obj.visible_get())
        ren_vis = obj.name in render_visible_names
        rec = {
            "name": obj.name,
            "type": obj.type,
            "visible": vp_vis,
            "render_visible": ren_vis,
            "selected": bool(obj.select_get()),
            "negative_scale": obj.matrix_world.determinant() < 0.0,
            "modifiers": [
                {"name": m.name, "type": m.type, "show_viewport": bool(m.show_viewport)}
                for m in obj.modifiers
            ],
            "drivers_object": _driver_count(obj),
            "drivers_data": _driver_count(obj.data) if obj.data else 0,
        }
        if obj.type == "MESH" and obj.data is not None:
            me = obj.data
            rec["vertices"] = len(me.vertices)
            rec["faces"] = len(me.polygons)
            rec["vertex_groups"] = len(obj.vertex_groups)
            rec["armature_targets"] = [
                m.object.name for m in obj.modifiers if m.type == "ARMATURE" and m.object
            ]
            sk = me.shape_keys
            if sk and sk.key_blocks:
                keys = [kb.name for kb in sk.key_blocks]
                rec["shape_keys"] = {
                    "count": len(keys),
                    "preview_keys": [k for k in keys if k.startswith("PREVIEW_")],
                    "drivers": _driver_count(sk),
                }
            else:
                rec["shape_keys"] = {"count": 0, "preview_keys": [], "drivers": 0}
            if me.is_editmode:
                bm = bmesh.from_edit_mesh(me)
                rec["edit_selection"] = {
                    "verts": sum(1 for v in bm.verts if v.select),
                    "edges": sum(1 for e in bm.edges if e.select),
                    "faces": sum(1 for f in bm.faces if f.select),
                }
        elif obj.type == "ARMATURE" and obj.data is not None:
            rec["bones"] = len(obj.data.bones)
            if obj.pose:
                rec["selected_pose_bones"] = [
                    pb.name for pb in obj.pose.bones if getattr(pb.bone, "select", False)
                ]
        rows.append(rec)
    return rows


def _material_has_nodes(mat):
    if bpy.app.version >= (5, 0, 0):
        return mat.node_tree is not None
    return bool(mat.use_nodes and mat.node_tree)


def _material_signature(mat):
    if not _material_has_nodes(mat):
        return ("no_nodes", tuple(round(c, 4) for c in mat.diffuse_color))
    nodes = sorted(n.bl_idname for n in mat.node_tree.nodes)
    links = sorted(
        (l.from_node.bl_idname, l.from_socket.identifier, l.to_node.bl_idname, l.to_socket.identifier)
        for l in mat.node_tree.links
    )
    return (tuple(nodes), tuple(links))


def probe_materials():
    """Locale-safe Principled BSDF discovery (by bl_idname) & duplicate sibling check."""
    mat_rows = []
    by_stem = defaultdict(list)
    stem_re = re.compile(r"\.\d{3,}$")

    for mat in sorted(bpy.data.materials, key=lambda m: m.name):
        bsdf_nodes = []
        has_nodes = _material_has_nodes(mat)
        if has_nodes:
            for node in mat.node_tree.nodes:
                if node.bl_idname == "ShaderNodeBsdfPrincipled":
                    bsdf_nodes.append({"name": node.name, "label": node.label, "bl_idname": node.bl_idname})
        mat_rows.append({
            "name": mat.name,
            "users": mat.users,
            "has_node_tree": has_nodes,
            "principled_bsdf_nodes": bsdf_nodes,
        })
        stem = stem_re.sub("", mat.name)
        by_stem[stem].append(mat)

    sibling_groups = []
    for stem, mats in sorted(by_stem.items()):
        if len(mats) < 2:
            continue
        sigs = {_material_signature(m) for m in mats}
        sibling_groups.append({
            "stem": stem,
            "materials": [m.name for m in mats],
            "status": "identical_duplicate" if len(sigs) == 1 else "diverged_sibling",
        })

    return {"count": len(mat_rows), "materials": mat_rows, "sibling_groups": sibling_groups}


def _guess_tree_types(bl_idname):
    if bl_idname.startswith(("GeometryNode", "FunctionNode")):
        return ["GeometryNodeTree", "ShaderNodeTree", "CompositorNodeTree"]
    if bl_idname.startswith("CompositorNode"):
        return ["CompositorNodeTree", "ShaderNodeTree", "GeometryNodeTree"]
    if bl_idname.startswith("ShaderNode"):
        return ["ShaderNodeTree", "GeometryNodeTree", "CompositorNodeTree"]
    return ["GeometryNodeTree", "ShaderNodeTree", "CompositorNodeTree"]


def describe_node_type(bl_idname, tree_type=None, overrides=None):
    """Instantiate a node in a temporary scratch tree, read live sockets, then destroy tree."""
    overrides = overrides or {}
    candidates = [tree_type] if tree_type else _guess_tree_types(bl_idname)
    last_err = None

    for ttype in candidates:
        nt = bpy.data.node_groups.new("_ovm_probe_scratch", ttype)
        try:
            try:
                node = nt.nodes.new(bl_idname)
            except Exception as exc:
                last_err = f"{ttype}: {type(exc).__name__}: {exc}"
                continue

            applied_overrides = {}
            override_errors = {}
            for key, val in overrides.items():
                if hasattr(node, key):
                    try:
                        setattr(node, key, val)
                        applied_overrides[key] = _safe_json_val(getattr(node, key))
                    except Exception as exc:
                        override_errors[key] = f"{type(exc).__name__}: {exc}"
                else:
                    sock = node.inputs.get(key)
                    if sock is not None and hasattr(sock, "default_value"):
                        try:
                            sock.default_value = val
                            applied_overrides[f"input:{key}"] = _safe_json_val(sock.default_value)
                        except Exception as exc:
                            override_errors[key] = f"{type(exc).__name__}: {exc}"
                    else:
                        override_errors[key] = "property or input socket not found"

            node_props = {}
            for prop in node.bl_rna.properties:
                pid = prop.identifier
                if pid in _BASE_NODE_PROPS or prop.is_readonly:
                    continue
                entry = {"type": prop.type, "value": _safe_json_val(getattr(node, pid, None))}
                if prop.type == "ENUM":
                    entry["enum_items"] = [e.identifier for e in prop.enum_items]
                node_props[pid] = entry

            def _ser_sockets(sockets):
                out = []
                for idx, s in enumerate(sockets):
                    item = {
                        "index": idx,
                        "name": s.name,
                        "identifier": s.identifier,
                        "type": s.type,
                        "enabled": bool(s.enabled),
                        "is_multi_input": bool(getattr(s, "is_multi_input", False)),
                    }
                    if hasattr(s, "default_value"):
                        item["default_value"] = _safe_json_val(s.default_value)
                        dprop = s.bl_rna.properties.get("default_value")
                        if dprop and dprop.type == "ENUM":
                            item["enum_items"] = [e.identifier for e in dprop.enum_items]
                    out.append(item)
                return out

            return {
                "found": True,
                "bl_idname": bl_idname,
                "tree_type": ttype,
                "applied_overrides": applied_overrides,
                "override_errors": override_errors,
                "properties": node_props,
                "inputs": _ser_sockets(node.inputs),
                "outputs": _ser_sockets(node.outputs),
            }
        finally:
            bpy.data.node_groups.remove(nt)

    return {"found": False, "bl_idname": bl_idname, "error": last_err or "Unknown node type"}


def lookup_bpy(query):
    """Inspect a bpy.types struct or bpy.ops operator RNA schema with fuzzy fallback."""
    clean = query.strip()
    if clean.startswith("bpy.ops."):
        parts = clean.split(".")
        if len(parts) == 4:
            mod = getattr(bpy.ops, parts[2], None)
            op = getattr(mod, parts[3], None) if mod else None
            if op is not None:
                rna = op.get_rna_type()
                params = {}
                for p in rna.properties:
                    if p.identifier == "rna_type":
                        continue
                    rec = {"type": p.type, "readonly": bool(p.is_readonly)}
                    if p.type == "ENUM":
                        rec["enum_items"] = [e.identifier for e in p.enum_items]
                    params[p.identifier] = rec
                return {"found": True, "kind": "operator", "query": clean, "parameters": params}

    type_name = clean.replace("bpy.types.", "")
    cls = getattr(bpy.types, type_name, None)
    if cls is not None and hasattr(cls, "bl_rna"):
        props = {}
        for p in cls.bl_rna.properties:
            if p.identifier == "rna_type":
                continue
            rec = {"type": p.type, "readonly": bool(p.is_readonly)}
            if p.type == "ENUM":
                rec["enum_items"] = [e.identifier for e in p.enum_items]
            props[p.identifier] = rec
        return {"found": True, "kind": "type", "query": type_name, "properties": props}

    suggestions = difflib.get_close_matches(type_name, dir(bpy.types), n=6, cutoff=0.5)
    return {"found": False, "query": query, "did_you_mean": suggestions}


def probe_scene(filter_objects=None, describe_nodes=(), tree_type=None,
                overrides=None, bpy_queries=()):
    ctx = bpy.context
    active = ctx.view_layer.objects.active
    render_visible_names, collection_rows = _collect_effective_render_visible_names(ctx.view_layer)
    object_rows = probe_objects(filter_objects, render_visible_names=render_visible_names)
    vp_hidden_ren_vis = [o["name"] for o in object_rows if (not o["visible"]) and o["render_visible"]]
    ren_hidden_vp_vis = [o["name"] for o in object_rows if o["visible"] and (not o["render_visible"])]
    report = {
        "blender": {
            "version_string": bpy.app.version_string,
            "version": list(bpy.app.version),
            "build_hash": bpy.app.build_hash.decode("utf-8", errors="replace"),
            "python": sys.version.split()[0],
            "background": bool(bpy.app.background),
        },
        "context": {
            "filepath": bpy.data.filepath,
            "scene": ctx.scene.name,
            "view_layer": ctx.view_layer.name,
            "frame": ctx.scene.frame_current_final,
            "unit_system": ctx.scene.unit_settings.system,
            "scale_length": ctx.scene.unit_settings.scale_length,
            "mode": ctx.mode,
            "active_object": active.name if active else None,
            "selected_objects": sorted(o.name for o in ctx.selected_objects),
        },
        "addons": probe_addons(),
        "cycles": probe_cycles_gpu(),
        "visibility": {
            "collections": collection_rows,
            "viewport_hidden_but_render_visible": vp_hidden_ren_vis,
            "render_hidden_but_viewport_visible": ren_hidden_vp_vis,
        },
        "objects": object_rows,
        "materials": probe_materials(),
    }
    if describe_nodes:
        report["described_nodes"] = [
            describe_node_type(name, tree_type=tree_type, overrides=overrides)
            for name in describe_nodes
        ]
    if bpy_queries:
        report["bpy_lookups"] = [lookup_bpy(q) for q in bpy_queries]
    return report


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--object", action="append", help="Filter object inventory to exact names.")
    parser.add_argument("--describe-node", action="append", default=[],
                        help="Introspect node bl_idname in a scratch tree (repeatable).")
    parser.add_argument("--tree-type", choices=("ShaderNodeTree", "GeometryNodeTree", "CompositorNodeTree"),
                        help="Optional node tree type for --describe-node.")
    parser.add_argument("--overrides", help="JSON dict of property/socket overrides for --describe-node.")
    parser.add_argument("--bpy", action="append", default=[],
                        help="Inspect bpy.types.<Name> or bpy.ops.<mod>.<op> RNA schema.")
    parser.add_argument("--out", type=Path, help="Output JSON report path.")
    parser.add_argument("--force", action="store_true", help="Allow overwriting an existing --out file.")
    args = parser.parse_args(argv)

    overrides = json.loads(args.overrides) if args.overrides else None
    report = probe_scene(
        filter_objects=args.object,
        describe_nodes=args.describe_node,
        tree_type=args.tree_type,
        overrides=overrides,
        bpy_queries=args.bpy,
    )

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        mode = "w" if args.force else "x"
        with args.out.open(mode, encoding="utf-8") as f:
            json.dump(report, f, indent=2, ensure_ascii=False, allow_nan=False)
            f.write("\n")

    # Compact <=10-line stdout summary.
    b = report["blender"]
    c = report["cycles"]
    ad = report["addons"]
    objs = report["objects"]
    sk_total = sum(o.get("shape_keys", {}).get("count", 0) for o in objs)
    drv_total = sum(
        o["drivers_object"] + o["drivers_data"] + o.get("shape_keys", {}).get("drivers", 0)
        for o in objs
    )
    out_note = f" report={args.out}" if args.out else ""
    print(f"scene_probe: Blender {b['version_string']} (Py {b['python']}) mode={report['context']['mode']}{out_note}")
    print(f"  objects={len(objs)} shapekeys={sk_total} drivers={drv_total} "
          f"addons={ad['total']} (3p/ext={len(ad['extensions_and_third_party'])})")
    if c["silent_cpu_fallback"]:
        gpu_flag = "SILENT_CPU_FALLBACK!"
    elif c.get("cpu_on_gpu_capable_host"):
        gpu_flag = f"CPU_WITH_GPU_AVAILABLE! (gpus={len(c['enabled_gpu_devices'])})"
    else:
        gpu_flag = f"gpus={len(c['enabled_gpu_devices'])}"
    print(f"  engine={c['render_engine']} cycles_dev={c['scene_cycles_device']} "
          f"compute={c['compute_device_type']} {gpu_flag}")
    vis = report.get("visibility", {})
    vh_rv = len(vis.get("viewport_hidden_but_render_visible", []))
    rh_vv = len(vis.get("render_hidden_but_viewport_visible", []))
    if vh_rv or rh_vv:
        print(f"  visibility_mismatch: viewport_hidden_render_visible={vh_rv} render_hidden_viewport_visible={rh_vv}")
    if report["materials"]["sibling_groups"]:
        print(f"  material_siblings={len(report['materials']['sibling_groups'])}")
    for dn in report.get("described_nodes", [])[:4]:
        if dn["found"]:
            ins = ", ".join(
                f"{s['name']}({s['type']}{'*' if s['is_multi_input'] else ''})"
                for s in dn["inputs"] if s["enabled"]
            )
            print(f"  node {dn['bl_idname']} [{dn['tree_type']}]: inputs=[{ins}]")
        else:
            print(f"  node {dn['bl_idname']}: NOT FOUND ({dn.get('error')})")
    for bl in report.get("bpy_lookups", [])[:2]:
        if bl["found"]:
            keys = list((bl.get("properties") or bl.get("parameters") or {}).keys())[:8]
            print(f"  bpy {bl['query']} ({bl['kind']}): {', '.join(keys)}")
        else:
            print(f"  bpy {bl['query']}: NOT FOUND did_you_mean={bl.get('did_you_mean')}")


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
