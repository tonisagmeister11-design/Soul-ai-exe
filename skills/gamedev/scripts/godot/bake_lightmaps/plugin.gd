# Bakes every LightmapGI of a scene without a click (Godot 4, desktop editor).
# 1. Copy this folder to res://addons/bake_lightmaps
# 2. project.godot:  [editor_plugins]
#                    enabled=PackedStringArray("res://addons/bake_lightmaps/plugin.cfg")
# 3. godot --path . --editor -- --bake=res://room.tscn
#
# Needs a window and a GPU with Forward+ or Mobile: not --headless. Does nothing without --bake.
# Exit code 0: baked and saved. 1: failed, reason in the log.
# There is no public bake call. This uses the one behind the "Bake Lightmaps" button, found in 4.8.
# If another version does not have it, the script says so: ask the user to press the button.
@tool
extends EditorPlugin


func _enter_tree() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--bake="):
			_run.call_deferred(arg.trim_prefix("--bake="))


func _run(path: String) -> void:
	await get_tree().process_frame
	var files := EditorInterface.get_resource_filesystem()
	while files.is_scanning():
		await get_tree().process_frame
	if not ResourceLoader.exists(path, "PackedScene"):
		return _fail("no scene at " + path)
	# At start the editor also opens the main scene or the last tabs, so ask again until ours stays in front.
	var root: Node = null
	var steady := 0
	for i in 1200:
		if i % 60 == 0 and steady == 0:
			EditorInterface.open_scene_from_path(path)
		await get_tree().process_frame
		root = EditorInterface.get_edited_scene_root()
		steady = steady + 1 if root != null and root.scene_file_path == path and root.is_inside_tree() else 0
		if steady == 60:
			break
	if steady < 60:
		return _fail("the editor did not open " + path)

	var nodes := root.find_children("*", "LightmapGI", true, false)
	if root is LightmapGI:
		nodes.push_front(root)
	if nodes.is_empty():
		return _fail("no LightmapGI in " + path)
	var button := get_tree().root.find_children("*", "LightmapGIEditorPlugin", true, false)
	if button.is_empty() or not button[0].has_method("_bake"):
		return _fail("this Godot version hides the bake call; press Bake Lightmaps in the editor")

	for i in nodes.size():
		var node: LightmapGI = nodes[i]
		# An existing data file is what tells the editor where to save.
		var file := path.get_basename() + ("" if i == 0 else "_%d" % i) + ".lmbake"
		var data := LightmapGIData.new()
		if ResourceSaver.save(data, file) != OK:
			return _fail("cannot write " + file)
		data.take_over_path(file)
		node.light_data = data
		EditorInterface.edit_node(node)
		await get_tree().process_frame
		await get_tree().process_frame
		var start := Time.get_ticks_msec()
		button[0].call("_bake")
		if node.light_data == null or node.light_data.get_user_count() == 0:
			return _fail("%s baked nothing; meshes need UV2 and Global Illumination mode Static" % node.name)
		print("bake_lightmaps: %s, %d meshes, %.1f s" % [node.name, node.light_data.get_user_count(), (Time.get_ticks_msec() - start) / 1000.0])
	if EditorInterface.save_scene() != OK:
		return _fail("cannot save " + path)
	print("bake_lightmaps: saved " + path)
	get_tree().quit(0)


func _fail(why: String) -> void:
	printerr("bake_lightmaps: FAILED, " + why)
	get_tree().quit(1)
