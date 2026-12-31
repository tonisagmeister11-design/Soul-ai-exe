# Makes a room ready for baking, also one that is built by code (Godot 4).
#   const Prepare = preload("res://addons/bake_lightmaps/prepare.gd")
#   Prepare.save(room, "res://room.scn")      # then bake that file, see plugin.gd
#
# Run it from the editor binary (godot --path . ...): exported games cannot unwrap.
# Nodes that move belong to the group "dynamic": they stay out of the map and get light from its probes.
# Remove fake bounce lamps, SDFGI and SSIL first, or bounced light is counted twice.
extends RefCounted

const TEXEL := 0.04  # metres per lightmap pixel; 0.02 is sharper and four times as large


static func save(root: Node3D, path: String, texel := TEXEL) -> Error:
	if not root.is_inside_tree():
		push_error("prepare: add the room to the tree first, the unwrap needs its real scale")
		return ERR_UNCONFIGURED
	var baked := 0
	var skipped := 0
	for node in root.find_children("*", "GeometryInstance3D", true, false):
		if node.is_in_group("dynamic"):
			node.gi_mode = GeometryInstance3D.GI_MODE_DYNAMIC
		elif node is MeshInstance3D and node.mesh != null and _solid(node) and _unwrap(node, texel):
			node.gi_mode = GeometryInstance3D.GI_MODE_STATIC
			baked += 1
		else:
			node.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
			skipped += 1
	for light in root.find_children("*", "Light3D", true, false):
		if light.is_in_group("dynamic"):
			light.light_bake_mode = Light3D.BAKE_DISABLED
		elif light is DirectionalLight3D:
			light.light_bake_mode = Light3D.BAKE_DYNAMIC  # sharp live sun, baked bounce
		else:
			light.light_bake_mode = Light3D.BAKE_STATIC   # lamp fully baked, no cost per frame
	if root.find_children("*", "LightmapGI", true, false).is_empty():
		var gi := LightmapGI.new()
		gi.name = "LightmapGI"
		gi.quality = LightmapGI.BAKE_QUALITY_HIGH
		gi.directional = true  # keeps normal maps visible
		root.add_child(gi)
	if root.find_children("*", "ReflectionProbe", true, false).is_empty():
		push_warning("prepare: no ReflectionProbe; a lightmap gives no reflections")
	for node in root.find_children("*", "", true, false):
		if node.owner == null:
			node.owner = root
	var scene := PackedScene.new()
	var err := scene.pack(root)
	if err == OK:
		err = ResourceSaver.save(scene, path, ResourceSaver.FLAG_COMPRESS)
	print("prepare: %d meshes to bake, %d left out, %s: %s" % [baked, skipped, path, error_string(err)])
	return err


# Leaves and glass would bake as solid cards.
static func _solid(node: MeshInstance3D) -> bool:
	for i in node.mesh.get_surface_count():
		var m := node.get_active_material(i) as BaseMaterial3D
		if m != null and m.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED:
			return false
	return node.skin == null and node.mesh.get_surface_count() > 0


# Every instance gets its own copy: the map size depends on the scale of the instance.
static func _unwrap(node: MeshInstance3D, texel: float) -> bool:
	var mesh := node.mesh
	if mesh is ArrayMesh and mesh.get_blend_shape_count() == 0:
		if mesh.surface_get_format(0) & Mesh.ARRAY_FORMAT_TEX_UV2 and mesh.lightmap_size_hint != Vector2i.ZERO:
			return true
		mesh = mesh.duplicate()
	elif mesh is PrimitiveMesh:
		var copy := ArrayMesh.new()
		copy.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, mesh.get_mesh_arrays())
		copy.surface_set_material(0, mesh.material)
		mesh = copy
	else:
		return false
	if mesh.lightmap_unwrap(node.global_transform, texel) != OK:
		push_warning("prepare: cannot unwrap " + str(node.get_path()))
		return false
	node.mesh = mesh
	return true
