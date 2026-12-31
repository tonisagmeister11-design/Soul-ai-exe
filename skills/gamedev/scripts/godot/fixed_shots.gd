# Fixed-camera screenshots and frame times (Godot 4).
# Add as an autoload (Project Settings > Globals). Does nothing without --shots.
#
#   godot --path . --resolution 1920x1080 -- --shots=C:/path/shots.json --out=C:/path/shots/before
#
# 3D shot: {"name":"door","pos":[0,1.7,4],"rot":[0,0,0],"fov":60}
# 2D shot: {"name":"town","pos":[640,360],"zoom":1}
# File:    {"shots":[...], "warmup_frames":120, "timed_frames":300}
# Frames are timed until there are timed_frames of them and MIN_SECONDS have passed.
# timings.csv: slow1_ms is the slowest 1 %, it shows a stutter that the median hides.
# Do not use --headless: it gives no picture.
extends Node

const MIN_SECONDS := 3.0  # a fast game draws 300 frames too quickly to show a stutter

var _camera: Node
var _game_3d: Camera3D  # the game's own camera, noted before ours takes over


func _ready() -> void:
	var file := ""
	var out := "shots"
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--shots="):
			file = arg.trim_prefix("--shots=")
		elif arg.begins_with("--out="):
			out = arg.trim_prefix("--out=")
	if file.is_empty():
		set_process(false)
		return
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_priority = 1000  # run after the game's camera scripts
	_run(file, out)


func _process(_delta: float) -> void:
	if is_instance_valid(_camera):
		_camera.make_current()


func _run(file: String, out: String) -> void:
	var plan = JSON.parse_string(FileAccess.get_file_as_string(file))
	if plan == null:
		push_error("fixed_shots: cannot read " + file)
		get_tree().quit(1)
		return
	for key in plan:
		if key not in ["shots", "warmup_frames", "timed_frames"]:
			push_error("fixed_shots: unknown key " + key)
			get_tree().quit(1)
			return
	DirAccess.make_dir_recursive_absolute(out)
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	Engine.max_fps = 0
	var rows := PackedStringArray(["name,median_ms,worst_ms,triangles,draw_calls,slow1_ms"])
	var warmup := int(plan.get("warmup_frames", 120))
	var timed := int(plan.get("timed_frames", 300))
	await get_tree().process_frame
	_game_3d = get_viewport().get_camera_3d()

	for shot in plan["shots"]:
		_place(shot)
		for i in warmup:
			await get_tree().process_frame
		var ms: Array[float] = []
		var start := Time.get_ticks_usec()
		var last := start
		while ms.size() < timed or last - start < MIN_SECONDS * 1e6:
			await get_tree().process_frame
			var now := Time.get_ticks_usec()
			ms.append((now - last) / 1000.0)
			last = now
		ms.sort()
		rows.append("%s,%.3f,%.3f,%d,%d,%.3f" % [shot["name"], ms[ms.size() / 2], ms[-1],
				RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME),
				RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
				_slowest(ms)])
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png(out.path_join(shot["name"] + ".png"))

	var csv := FileAccess.open(out.path_join("timings.csv"), FileAccess.WRITE)
	csv.store_string("\n".join(rows) + "\n")
	csv.close()
	get_tree().quit()


# 1 % of the measured time is spent in frames that take this long or longer.
func _slowest(sorted_ms: Array[float]) -> float:
	var left := 0.0
	for t in sorted_ms:
		left += t / 100.0
	for i in range(sorted_ms.size() - 1, 0, -1):
		left -= sorted_ms[i]
		if left <= 0.0:
			return sorted_ms[i]
	return sorted_ms[0]


func _place(shot: Dictionary) -> void:
	if is_instance_valid(_camera):
		_camera.queue_free()
	var pos: Array = shot["pos"]
	if pos.size() == 3:
		var cam := Camera3D.new()
		add_child(cam)
		if is_instance_valid(_game_3d):
			# keep the look: environment and exposure can sit on the camera
			cam.environment = _game_3d.environment
			cam.attributes = _game_3d.attributes
			cam.fov = _game_3d.fov
		var rot: Array = shot.get("rot", [0, 0, 0])
		cam.global_position = Vector3(pos[0], pos[1], pos[2])
		cam.rotation_degrees = Vector3(rot[0], rot[1], rot[2])
		cam.fov = shot.get("fov", cam.fov)
		_camera = cam
	else:
		var cam := Camera2D.new()
		add_child(cam)
		cam.global_position = Vector2(pos[0], pos[1])
		var zoom: float = shot.get("zoom", 1.0)
		cam.zoom = Vector2(zoom, zoom)
		_camera = cam
	_camera.make_current()
