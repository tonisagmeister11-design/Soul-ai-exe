"""Explicit vertex rows for Blender quad control cages.

The pure-geometry Cage class uses only the Python standard library; Blender
`bpy` is imported lazily inside `Cage.to_object()` and `demo()`.
"""
import argparse
import math
from pathlib import Path
import sys


class Cage:
    def __init__(self):
        self.points = []
        self.faces = []
        self._sides = set()
        self._sets = set()

    def row(self, coords):
        values = [tuple(map(float, p)) for p in coords]
        if not values or any(len(p) != 3 or not all(map(math.isfinite, p)) for p in values):
            raise ValueError("Expected a nonempty row of finite XYZ triples")
        start = len(self.points)
        self.points.extend(values)
        return list(range(start, len(self.points)))

    def _append(self, faces):
        sides, keys = set(), set()
        for face in faces:
            key = frozenset(face)
            if len(key) != 4 or min(key) < 0 or max(key) >= len(self.points):
                raise ValueError(f"Invalid quad indices: {face}")
            if key in self._sets or key in keys:
                raise ValueError(f"Repeated face: {face}")
            keys.add(key)
            for a, b in zip(face, face[1:] + face[:1]):
                if (a, b) in self._sides or (a, b) in sides:
                    raise ValueError(f"Repeated directed edge: {a} -> {b}")
                if self.points[a] == self.points[b]:
                    raise ValueError(f"Zero-length edge: {a} -> {b}")
                sides.add((a, b))
        self._sides.update(sides)
        self._sets.update(keys)
        self.faces.extend(faces)

    def bridge(self, a, b, *, closed=False, flip=False):
        """Two ordered, disjoint index rows. Do not repeat a closed ring's first ID."""
        n = len(a)
        if n != len(b) or n < (3 if closed else 2):
            raise ValueError("Match the number of segments before bridging")
        if len(set(a) | set(b)) != n * 2:
            raise ValueError("Split shared corners out of the strip first")
        quads = []
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            face = (a[i], a[j], b[j], b[i])
            quads.append(face[::-1] if flip else face)
        self._append(quads)

    def mirror_x(self, seam):
        """Mirror once across X=0. Only IDs explicitly in seam are shared by both sides."""
        n = len(self.points)
        seam = set(seam)
        if any(i < 0 or i >= n or self.points[i][0] != 0 for i in seam):
            raise ValueError("Set seam points to X=0 before mirroring")
        other = [i for i in range(n) if i not in seam]
        ids = {i: i for i in seam}
        ids.update({i: n + j for j, i in enumerate(other)})
        self.points.extend([(-self.points[i][0], *self.points[i][1:]) for i in other])
        try:
            self._append([tuple(ids[i] for i in reversed(face)) for face in self.faces])
        except ValueError:
            del self.points[n:]
            raise
        return ids

    def to_object(self, name):
        """Create a new Blender mesh object. Never replaces an existing data block."""
        import bpy
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.points, [], self.faces)
        mesh.update()
        if mesh.validate():
            bpy.data.meshes.remove(mesh)
            raise ValueError("Blender corrected the mesh. Recheck the source indices.")
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj


def eye_patch():
    """Return a clean mirrored eyelid practice cage and its 4 concentric loop rows."""
    # Clockwise in the front view, starting at the inner canthus.
    outline = [
        (-15, 0), (-13, 4), (-10, 7), (-6, 8.5), (-1, 9),
        (4, 8.5), (9, 7), (13, 4.5), (15, 1), (14, -2.5),
        (11, -5), (6, -7), (1, -7.5), (-5, -7), (-10, -5), (-13, -3),
    ]
    cage = Cage()
    rows = []
    # mm in sketch, meters in Blender; recede toward the outer corner.
    for sx, sz, setback in [(0.96, 0.94, 1.6), (1, 1, 0), (1.09, 1.15, -0.5), (1.36, 1.73, 1.8)]:
        coords = []
        for dx, dz in outline:
            u, z = sx * dx, sz * dz
            y = 0.17 * u + 0.013 * u * u + 0.009 * z * z + setback
            coords.append(((24 + u) / 1000, y / 1000, z / 1000))
        rows.append(cage.row(coords))
    for a, b in zip(rows, rows[1:]):
        cage.bridge(a, b, closed=True)
    ids = cage.mirror_x([])
    return cage, [row + [ids[i] for i in row] for row in rows]


def demo(argv):
    import bpy
    parser = argparse.ArgumentParser(description="Save an open eyelid practice patch in a new .blend")
    parser.add_argument("--out", type=Path, required=True)
    dest = parser.parse_args(argv).out.absolute()
    if not bpy.app.background or bpy.data.filepath:
        raise RuntimeError("Run in a fresh Blender background process without a .blend")
    if dest.suffix != ".blend" or dest.exists() or dest.is_symlink():
        raise ValueError("Choose a new .blend path")
    dest.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    cage, rows = eye_patch()
    obj = cage.to_object("EyePatch")
    for name, row in zip(["Return", "Rim", "Lid", "Orbit"], rows):
        obj.vertex_groups.new(name=name).add(row, 1.0, "REPLACE")
    obj.modifiers.new("Preview", "SUBSURF").levels = 1
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            region = area.spaces.active.region_3d
            region.view_perspective = "ORTHO"
            region.view_rotation = (math.sqrt(0.5), math.sqrt(0.5), 0, 0)
            region.view_distance = 0.13
    if bpy.ops.wm.save_as_mainfile(filepath=str(dest), check_existing=True) != {"FINISHED"}:
        raise RuntimeError("Save failed")
    print(f"Saved EyePatch demo ({len(cage.points)}V/{len(cage.faces)}F) -> {dest}")


if __name__ == "__main__":
    demo(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
