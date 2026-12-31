"""Synthetic & defect-injection self-calibration suite for check_quad_mesh.py.

Run only in an unsaved factory-startup background Blender process:
  blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
    --python test_quad_mesh.py
"""

import math
from pathlib import Path
import runpy

import bmesh
import bpy


def _make_box_data(size=1.0, center=(0.0, 0.0, 0.0), invert=False):
    hs = size * 0.5
    cx, cy, cz = center
    pts = [
        (cx - hs, cy - hs, cz - hs),
        (cx + hs, cy - hs, cz - hs),
        (cx + hs, cy + hs, cz - hs),
        (cx - hs, cy + hs, cz - hs),
        (cx - hs, cy - hs, cz + hs),
        (cx + hs, cy - hs, cz + hs),
        (cx + hs, cy + hs, cz + hs),
        (cx - hs, cy + hs, cz + hs),
    ]
    faces = [
        (0, 3, 2, 1),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (2, 3, 7, 6),
        (0, 4, 7, 3),
        (1, 2, 6, 5),
    ]
    if invert:
        faces = [tuple(reversed(f)) for f in faces]
    return pts, faces


def _merge_parts(parts):
    points, faces = [], []
    for p_pts, p_faces in parts:
        off = len(points)
        points.extend(p_pts)
        faces.extend(tuple(i + off for i in f) for f in p_faces)
    return points, faces


def main():
    if not bpy.app.background or bpy.data.filepath:
        raise RuntimeError("Use blender -b --factory-startup without a file")

    audit = runpy.run_path(str(Path(__file__).with_name("check_quad_mesh.py")))
    cage_candidates = [
        Path(__file__).with_name("cage.py"),
        Path(__file__).resolve().parents[2] / "ovm-poly-topology" / "scripts" / "cage.py",
    ]
    cage_path = next((p for p in cage_candidates if p.exists()), None)
    cage_mod = runpy.run_path(str(cage_path)) if cage_path is not None else None

    def fixture_survey(points, faces=(), edges=(), **kwargs):
        mesh = bpy.data.meshes.new("Fixture")
        mesh.from_pydata(points, edges, faces)
        try:
            return audit["survey"](mesh, **kwargs)
        finally:
            bpy.data.meshes.remove(mesh)

    def fixture_inspect(name, points, faces=(), edges=(), scale=(1, 1, 1), modifiers=(), **kwargs):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(points, edges, faces)
        obj = bpy.data.objects.new(name, mesh)
        obj.scale = scale
        bpy.context.collection.objects.link(obj)
        for mod_spec in modifiers:
            if len(mod_spec) == 2:
                mod_name, mod_type = mod_spec
                mod_props = {}
            else:
                mod_name, mod_type, mod_props = mod_spec
            mod = obj.modifiers.new(mod_name, mod_type)
            for attr, val in mod_props.items():
                setattr(mod, attr, val)
        bpy.context.view_layer.update()
        try:
            graph = bpy.context.evaluated_depsgraph_get()
            result = audit["inspect_object"](obj, graph, None, **kwargs)
            # Prove read-only inspection never mutates source mesh polygons.
            assert len(obj.data.polygons) == len(faces), (
                f"{name}: source mesh mutated ({len(obj.data.polygons)} != {len(faces)})"
            )
            return result
        finally:
            bpy.data.objects.remove(obj, do_unlink=True)
            bpy.data.meshes.remove(mesh)

    # --- 1. Original topology checks (preserved from test_mesh.py) ---
    points = [(0, 0, 0), (1, 0, 0), (0, 1, 0), (-1, 0, 0), (0, -1, 0)]
    first = (0, 1, 2)
    island = fixture_survey(points, [first, (0, 3, 4)])
    assert island["face_islands"] == 2
    assert island["sample_indices"]["nonmanifold_surface_vertices"] == [0]

    flipped = fixture_survey(points, [first, (0, 3, 2)])
    assert flipped["counts"]["inconsistent_winding_edges"] == 1
    assert flipped["sample_indices"]["isolated_vertices"] == [4]

    triple = fixture_survey(points, [first, (0, 2, 3), (0, 2, 4)])
    assert triple["counts"]["multi_face_edges"] == 1
    assert triple["sample_indices"]["tiny_faces"] == [2]

    wire = fixture_survey([points[0]] * 2, edges=[(0, 1)])
    assert wire["counts"] == {"wire_edges": 1, "short_edges": 1}

    folded = fixture_survey([(0, 0, 0), (2, 0, 0), (0.2, 0.2, 0), (0, 1, 0)], [(0, 1, 2, 3)])
    assert folded["counts"]["nonconvex_or_flat_quads"] == 1

    assert fixture_survey([], [])["face_islands"] == 0

    # Plane + Solidify modifier: cage open (4 boundary edges), evaluated closed (6 quads, 0 issues).
    plane_pts = [(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)]
    row = fixture_inspect("PlaneWall", plane_pts, [(0, 1, 2, 3)], modifiers=[("Wall", "SOLIDIFY")])
    assert row["cage"]["counts"] == {"boundary_edges": 4}
    assert row["evaluated"]["quad"] == 6 and not row["evaluated"]["counts"]
    assert row["verdict"] == "pass"

    # Hidden object MUST report degraded (never pass!).
    bpy.ops.mesh.primitive_plane_add()
    obj = bpy.context.object
    obj.hide_set(True)
    hidden = audit["inspect_object"](obj, bpy.context.evaluated_depsgraph_get(), None)
    assert hidden["evaluated"] is None and "skipped" in hidden
    assert hidden["verdict"] == "degraded", f"Expected degraded on hidden object, got {hidden['verdict']}"
    bpy.data.objects.remove(obj, do_unlink=True)

    # --- 2. Defect-injection self-calibration (calib-style: 0 false positives + true fail) ---

    # 2a. Healthy closed quad cube baseline -> PASS
    cube_pts, cube_faces = _make_box_data(size=2.0, invert=False)
    healthy = fixture_inspect("HealthyCube", cube_pts, cube_faces)
    assert healthy["verdict"] == "pass", f"Healthy baseline false positive: {healthy}"

    # 2b. Healthy open eyelid patch -> PASS (open boundaries are legal!)
    # Uses sibling cage.py when installed alongside ovm-poly-topology, or inline 2-island quad
    # fallback so standalone `ovm-review-tech` remains 100% self-contained.
    if cage_mod is not None:
        eye_cage, _ = cage_mod["eye_patch"]()
        eye_row = fixture_inspect("EyePatch", eye_cage.points, eye_cage.faces)
        assert eye_row["cage"]["vertices"] == 128
        assert eye_row["cage"]["edges"] == 224
        assert eye_row["cage"]["quad"] == 96
        assert eye_row["cage"]["face_islands"] == 2
        assert eye_row["cage"]["counts"] == {"boundary_edges": 64}
        eye_pts, eye_faces = eye_cage.points, eye_cage.faces
    else:
        eye_pts, eye_faces = _merge_parts([
            ([(-2, 0, 0), (-1, 0, 0), (-1, 1, 0), (-2, 1, 0)], [(0, 1, 2, 3)]),
            ([(1, 0, 0), (2, 0, 0), (2, 1, 0), (1, 1, 0)], [(0, 1, 2, 3)]),
        ])
        eye_row = fixture_inspect("EyePatchStandalone", eye_pts, eye_faces)
        assert eye_row["cage"]["face_islands"] == 2
        assert eye_row["cage"]["counts"] == {"boundary_edges": 8}
    assert eye_row["verdict"] == "pass", f"Open eyelid patch false positive: {eye_row}"
    eye_strict = fixture_inspect("EyePatchStrict", eye_pts, eye_faces, strict_closed=True)
    assert eye_strict["verdict"] == "fail"

    # 2c. Healthy nested hollow cavity (outer +2 cube, inner -1 cavity) -> EXEMPT, PASS!
    hollow_pts, hollow_faces = _merge_parts([
        _make_box_data(size=2.0, center=(0, 0, 0), invert=False),
        _make_box_data(size=1.0, center=(0, 0, 0), invert=True),
    ])
    hollow = fixture_inspect("HollowShell", hollow_pts, hollow_faces)
    assert hollow["verdict"] == "pass", f"Nested cavity false positive: {hollow}"
    assert len(hollow["evaluated"]["shell_orientation"]["nested_cavities"]) == 1
    assert not hollow["evaluated"]["shell_orientation"]["inverted"]

    # 2d. Defect injection: standalone inverted closed cube -> MUST be FAIL (not degraded!)
    inv_pts, inv_faces = _make_box_data(size=2.0, invert=True)
    inv_row = fixture_inspect("InvertedCube", inv_pts, inv_faces)
    assert inv_row["verdict"] == "fail", f"Failed to catch inverted cube: {inv_row}"
    assert inv_row["evaluated"]["counts"]["inverted_shells"] == 1

    # 2e. Defect injection: large +2 outward cube + external smaller -1 inverted cube
    # Aggregate signed volume is +8 - 1 = +7 > 0, yet per-shell check MUST catch inverted shell!
    mixed_pts, mixed_faces = _merge_parts([
        _make_box_data(size=2.0, center=(0, 0, 0), invert=False),
        _make_box_data(size=1.0, center=(5, 0, 0), invert=True),
    ])
    mixed = fixture_inspect("MixedVolumeCancel", mixed_pts, mixed_faces)
    assert mixed["verdict"] == "fail", f"Failed to catch external inverted shell: {mixed}"
    assert mixed["evaluated"]["counts"]["inverted_shells"] == 1

    # 2f. Defect injection: same-island self-piercing ribbon -> MUST be FAIL
    ribbon_rows = [
        [(-1, 0, 0), (1, 0, 0)],
        [(-1, 2, 0), (1, 2, 0)],
        [(-1, 2, 2), (1, 2, 2)],
        [(-1, 0, 1), (1, 0, 1)],
        [(-1, 1, -1), (1, 1, -1)],
    ]
    r_pts = [p for row_p in ribbon_rows for p in row_p]
    r_faces = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(len(ribbon_rows) - 1)]
    pierce = fixture_inspect("SelfPiercingRibbon", r_pts, r_faces)
    assert pierce["verdict"] == "fail", f"Failed to catch same-island self-intersection: {pierce}"
    assert pierce["evaluated"]["counts"]["same_island_self_intersections"] >= 1

    # 2g. Cross-island overlap (two separate cubes intersecting) -> split cleanly from same_island!
    cross_pts, cross_faces = _merge_parts([
        _make_box_data(size=2.0, center=(0, 0, 0), invert=False),
        _make_box_data(size=2.0, center=(1.0, 0, 0), invert=False),
    ])
    cross = fixture_inspect("CrossIslandBoxes", cross_pts, cross_faces)
    assert cross["evaluated"]["counts"].get("same_island_self_intersections", 0) == 0
    assert cross["evaluated"]["counts"]["cross_island_intersections"] > 0
    assert cross["verdict"] == "pass"  # Cross-island overlap is a warning, not a same-island defect!
    assert any("cross_island_intersections" in w for w in cross["warnings"])

    # 2h. Defect injection: negative scale -> MUST be FAIL
    neg = fixture_inspect("NegScaleCube", cube_pts, cube_faces, scale=(-1, 1, 1))
    assert neg["verdict"] == "fail" and neg["negative_scale"] is True

    # 2i. Degraded budget guard: --max-bvh-tris exceeded -> MUST be DEGRADED (never pass!)
    deg = fixture_inspect("BudgetExceeded", cube_pts, cube_faces, max_bvh_tris=2)
    assert deg["verdict"] == "degraded", f"Expected degraded when BVH cap exceeded: {deg}"

    # 2j. Non-finite coordinate injection -> MUST raise ValueError
    raised = False
    try:
        fixture_survey([(math.nan, 0.0, 0.0), (1.0, 0.0, 0.0), (0.0, 1.0, 0.0)], [(0, 1, 2)])
    except ValueError:
        raised = True
    assert raised, "Non-finite coordinate was not rejected"

    # 2k. Inverted-hull toon outline (SOLIDIFY with use_flip_normals=True, use_rim=False):
    #     - Healthy outward cage + flip-normals outline -> PASS with explicit warning (no false fail!)
    #     - Inverted cage + flip-normals outline -> MUST still FAIL on cage.inverted_shells!
    outline_mod = ("Outline", "SOLIDIFY", {"thickness": 0.05, "offset": 1.0, "use_flip_normals": True, "use_rim": False})
    toon_ok = fixture_inspect("ToonOutlineHealthy", cube_pts, cube_faces, modifiers=[outline_mod])
    assert toon_ok["has_flip_normals_solidify"] is True
    assert toon_ok["evaluated"]["counts"].get("inverted_shells", 0) == 1
    assert toon_ok["verdict"] == "pass", f"Inverted-hull outline false fail: {toon_ok}"
    assert any("use_flip_normals=True" in w for w in toon_ok["warnings"])

    toon_bad = fixture_inspect("ToonOutlineBadCage", inv_pts, inv_faces, modifiers=[outline_mod])
    assert toon_bad["cage"]["counts"].get("inverted_shells", 0) == 1
    assert toon_bad["verdict"] == "fail", f"Inverted cage wrongly exempted by solidify outline: {toon_bad}"

    # Verify backward-compatible face_islands(bm) helper export.
    bm_check = bmesh.new()
    try:
        bmesh.ops.create_cube(bm_check, size=1.0)
        assert audit["face_islands"](bm_check) == 1
    finally:
        bm_check.free()

    print("ovm-quad-mesh-check CALIB OK (11/11 calibration cases passed)")


if __name__ == "__main__":
    main()
