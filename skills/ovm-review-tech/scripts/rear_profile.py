"""Sample the +Y silhouette of a head mesh and hair collections/objects looking down world Z."""
import argparse
from bisect import bisect_left, bisect_right
import json
import math
from pathlib import Path
import sys


def envelope(meshes, xs):
    """Find the backmost +Y and its owner at each world X. Only triangle edges count."""
    xs = sorted(set(xs))
    if not xs or not all(map(math.isfinite, xs)):
        raise ValueError("Provide finite X positions")
    hits = dict.fromkeys(xs)
    for name, points, triangles in meshes:
        if not all(math.isfinite(x) and math.isfinite(y) for x, y in points):
            raise ValueError(f"{name}: non-finite projected vertex")
        for i, j, k in triangles:
            for a, b in ((i, j), (j, k), (k, i)):
                (x0, y0), (x1, y1) = points[a], points[b]
                if x0 > x1:
                    x0, x1, y0, y1 = x1, x0, y1, y0
                for pos in range(bisect_left(xs, x0), bisect_right(xs, x1)):
                    x = xs[pos]
                    if x0 == x1:
                        y = max(y0, y1)
                    else:
                        y = y0 + (x - x0) / (x1 - x0) * (y1 - y0)
                    hit = hits[x]
                    if hit is None or y > hit["y"] or (y == hit["y"] and name < hit["object"]):
                        hits[x] = {"y": y, "object": name}
    return hits


def profiles(skin, hair, xs):
    xs = tuple(xs)
    base = envelope(skin, xs)
    outer = envelope(hair, xs)
    rows = []
    for x, head in base.items():
        tuft = outer[x]
        gap = tuft["y"] - head["y"] if tuft and head else None
        rows.append({"x": x, "skin": head, "hair": tuft, "hair_minus_skin_y": gap})
    return rows


def project(obj, graph):
    evaluated = obj.evaluated_get(graph)
    if obj.data.is_editmode or not evaluated.is_evaluated:
        raise ValueError(f"{obj.name}: expected an evaluated mesh in Object Mode")
    try:
        mesh = evaluated.to_mesh()
        if mesh is None or not mesh.polygons:
            raise ValueError(f"{obj.name}: no evaluated surface")
        mesh.calc_loop_triangles()
        world = evaluated.matrix_world
        points = [(world @ v.co).xy[:] for v in mesh.vertices]
        return obj.name, points, [tri.vertices[:] for tri in mesh.loop_triangles]
    finally:
        evaluated.to_mesh_clear()


def inspect(skin_name, collections, xs, hair_objects=()):
    import bpy

    ctx = bpy.context
    scene = ctx.scene
    skin = ctx.view_layer.objects.get(skin_name)
    if not skin or skin.type != "MESH" or not skin.visible_get():
        raise ValueError("Pick a visible skin mesh in the active view layer")
    collections = list(collections or ())
    hair_objects = list(hair_objects or ())
    if not collections and not hair_objects:
        raise ValueError("Specify at least one hair collection (--hair) or hair mesh (--hair-object)")
    hair = {}
    for name in collections:
        if scene.collection.name == name:
            group = scene.collection
        else:
            group = next((c for c in scene.collection.children_recursive if c.name == name), None)
        if not group:
            raise ValueError(f"Missing scene collection: {name}")
        members = [o for o in group.all_objects if o.type == "MESH"]
        if skin in members:
            raise ValueError(
                f"{name}: collection also contains skin '{skin_name}'; "
                "move hair to its own collection or pass --hair-object"
            )
        if not members:
            raise ValueError(f"{name}: choose a mesh hair collection without the skin")
        for obj in members:
            if obj.name not in ctx.view_layer.objects or not obj.visible_get():
                raise ValueError(f"{obj.name}: hidden or excluded, check the requested layer")
            hair[obj.name] = obj
    for obj_name in hair_objects:
        obj = ctx.view_layer.objects.get(obj_name)
        if not obj or obj.type != "MESH" or not obj.visible_get():
            raise ValueError(f"{obj_name}: pick a visible hair mesh in the active view layer")
        if obj == skin:
            raise ValueError(f"{obj_name}: hair object must not be the same as --skin")
        hair[obj.name] = obj

    levels = sorted({
        m.levels
        for o in [skin, *hair.values()]
        for m in o.modifiers
        if m.type == "SUBSURF" and m.show_viewport
    })
    graph = ctx.evaluated_depsgraph_get()
    rows = profiles([project(skin, graph)], (project(o, graph) for o in hair.values()), xs)
    return {
        "blender": bpy.app.version_string,
        "file": Path(bpy.data.filepath).name,
        "scene": scene.name,
        "view_layer": ctx.view_layer.name,
        "frame": scene.frame_current_final,
        "projection": "World XY, rear +Y, evaluated meshes in Blender units",
        "viewport_subsurf_levels": levels,
        "unit_system": scene.unit_settings.system,
        "scale_length": scene.unit_settings.scale_length,
        "skin": skin_name,
        "hair_collections": collections,
        "hair_objects": hair_objects,
        "hair_meshes": len(hair),
        "rows": rows,
    }


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skin", required=True, help="Exact name of the visible head mesh")
    parser.add_argument("--hair", action="append", default=[], help="Hair collection. Repeatable.")
    parser.add_argument("--hair-object", action="append", default=[], help="Visible hair mesh name. Repeatable.")
    parser.add_argument("--x", type=float, nargs="+", required=True, help="World X positions in Blender units")
    parser.add_argument("--out", type=Path, help="New JSON file path (never overwrites unless --force)")
    parser.add_argument("--force", action="store_true", help="Allow overwriting an existing --out file")
    args = parser.parse_args(argv)
    if not args.hair and not args.hair_object:
        parser.error("Provide at least one --hair collection or --hair-object")
    result = inspect(args.skin, args.hair, args.x, hair_objects=args.hair_object)
    data = json.dumps(result, indent=2, ensure_ascii=False, allow_nan=False)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        mode = "w" if args.force else "x"
        with args.out.open(mode, encoding="utf-8") as f:
            f.write(data + "\n")
        print(f"rear_profile: skin={result['skin']} hair_meshes={result['hair_meshes']} samples={len(result['rows'])}")
        for row in result["rows"][:8]:
            sy = f"{row['skin']['y']:.4f}" if row["skin"] else "null"
            hy = f"{row['hair']['y']:.4f}({row['hair']['object']})" if row["hair"] else "null"
            gap = f"{row['hair_minus_skin_y']:+.4f}" if row["hair_minus_skin_y"] is not None else "null"
            print(f"  x={row['x']:+.4f}  skin_y={sy}  hair_y={hy}  delta={gap}")
    else:
        print(data)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
