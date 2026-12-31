# Graphics settings for Godot 4: presets, upscaler, saved to user://graphics.cfg.
# Add as an autoload named GraphicsSettings, then from a menu:
#   GraphicsSettings.set_preset("high")
#   GraphicsSettings.set_option("upscaler", "fsr2")
# Lights and environment nodes that load later: call apply() again.
extends Node

signal changed

const FILE := "user://graphics.cfg"
const PRESETS := {
	"low": {"upscaler": "bilinear", "render_scale": 0.67, "msaa": 0, "fxaa": true, "shadow_size": 1024, "shadow_filter": 0, "ssao": false, "ssil": false, "ssr": false, "glow": false, "volumetric_fog": false, "sdfgi": false},
	"mid": {"upscaler": "off", "render_scale": 1.0, "msaa": 1, "fxaa": true, "shadow_size": 2048, "shadow_filter": 2, "ssao": true, "ssil": false, "ssr": false, "glow": true, "volumetric_fog": false, "sdfgi": false},
	"high": {"upscaler": "off", "render_scale": 1.0, "msaa": 1, "fxaa": true, "shadow_size": 4096, "shadow_filter": 3, "ssao": true, "ssil": true, "ssr": false, "glow": true, "volumetric_fog": true, "sdfgi": true},
	"extreme": {"upscaler": "off", "render_scale": 1.5, "msaa": 2, "fxaa": false, "shadow_size": 8192, "shadow_filter": 5, "ssao": true, "ssil": true, "ssr": true, "glow": true, "volumetric_fog": true, "sdfgi": true},
}
# Share of the output width and height that is really rendered.
const UPSCALE_MODES := {"native": 1.0, "quality": 0.67, "balanced": 0.59, "performance": 0.5, "ultra_performance": 0.33}

var preset := "high"
var options: Dictionary = PRESETS["high"].duplicate()
var frame_limit := 0
var vsync := true
var _authored := {}  # what each environment had switched on by its artist


func _ready() -> void:
	var cfg := ConfigFile.new()
	if cfg.load(FILE) == OK:
		preset = cfg.get_value("graphics", "preset", preset)
		options.merge(cfg.get_value("graphics", "options", {}), true)
		frame_limit = cfg.get_value("graphics", "frame_limit", frame_limit)
		vsync = cfg.get_value("graphics", "vsync", vsync)
	apply.call_deferred()


# Only what this renderer and system can do. Godot has no DLSS or XeSS built in.
func upscalers() -> PackedStringArray:
	var list := PackedStringArray(["off", "bilinear"])
	if RenderingServer.get_current_rendering_method() == "forward_plus":
		list.append_array(["fsr1", "fsr2"])
		if RenderingServer.get_current_rendering_driver_name() == "metal":
			list.append_array(["metalfx_spatial", "metalfx_temporal"])
	return list


func set_preset(name: String) -> void:
	if PRESETS.has(name):
		preset = name
		options = PRESETS[name].duplicate()
		_store()


func set_option(name: String, value: Variant) -> void:
	options[name] = value
	if name == "upscaler" and value != "off" and options["render_scale"] >= 1.0:
		options["render_scale"] = UPSCALE_MODES["quality"]
	elif name == "upscaler" and value == "off":
		options["render_scale"] = 1.0
	preset = "custom"
	_store()


func set_upscale_mode(mode: String) -> void:
	set_option("render_scale", UPSCALE_MODES[mode])


func set_frame(limit: int, sync: bool) -> void:
	frame_limit = limit
	vsync = sync
	_store()


func apply() -> void:
	var view := get_viewport()
	var up: String = options["upscaler"] if options["upscaler"] in upscalers() else "off"
	view.scaling_3d_mode = {"off": Viewport.SCALING_3D_MODE_BILINEAR, "bilinear": Viewport.SCALING_3D_MODE_BILINEAR, "fsr1": Viewport.SCALING_3D_MODE_FSR, "fsr2": Viewport.SCALING_3D_MODE_FSR2, "metalfx_spatial": Viewport.SCALING_3D_MODE_METALFX_SPATIAL, "metalfx_temporal": Viewport.SCALING_3D_MODE_METALFX_TEMPORAL}[up]
	view.scaling_3d_scale = options["render_scale"]
	# FSR 2 and temporal MetalFX bring their own anti-aliasing.
	var temporal := up in ["fsr2", "metalfx_temporal"]
	view.msaa_3d = Viewport.MSAA_DISABLED if temporal else options["msaa"]
	view.screen_space_aa = Viewport.SCREEN_SPACE_AA_FXAA if options["fxaa"] and not temporal else Viewport.SCREEN_SPACE_AA_DISABLED
	RenderingServer.directional_shadow_atlas_set_size(options["shadow_size"], options["shadow_size"] <= 2048)
	view.positional_shadow_atlas_size = options["shadow_size"]
	RenderingServer.directional_soft_shadow_filter_set_quality(options["shadow_filter"])
	RenderingServer.positional_soft_shadow_filter_set_quality(options["shadow_filter"])
	if not _capturing():  # fixed_shots.gd needs both off, or the timings only show the monitor
		Engine.max_fps = frame_limit
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_ENABLED if vsync else DisplayServer.VSYNC_DISABLED)
	for node in get_tree().root.find_children("*", "WorldEnvironment", true, false):
		var env: Environment = node.environment
		if env == null:
			continue
		var keys := {"ssao": "ssao_enabled", "ssil": "ssil_enabled", "ssr": "ssr_enabled", "glow": "glow_enabled", "volumetric_fog": "volumetric_fog_enabled", "sdfgi": "sdfgi_enabled"}
		if not _authored.has(env):
			_authored[env] = {}
			for k in keys:
				_authored[env][k] = env.get(keys[k])
		for k in keys:
			# never switch on what the scene was not designed for
			env.set(keys[k], options[k] and _authored[env][k])
	changed.emit()


func _capturing() -> bool:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--shots="):
			return true
	return false


func _store() -> void:
	var cfg := ConfigFile.new()
	cfg.set_value("graphics", "preset", preset)
	cfg.set_value("graphics", "options", options)
	cfg.set_value("graphics", "frame_limit", frame_limit)
	cfg.set_value("graphics", "vsync", vsync)
	cfg.save(FILE)
	apply()
