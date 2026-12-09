extends Node
## Autoload singleton managing user preferences (persisted in user://settings.cfg)
## including FOV, mouse/gamepad sensitivity, master volume, motion comfort,
## and Godot 4 Forward+ graphics toggles (SDFGI, VolumetricFog, SSAO, MSAA).

signal settings_changed

const SETTINGS_PATH := "user://settings.cfg"

var fov: float = Balance.FOV_DEFAULT
var sensitivity: float = Balance.SENSITIVITY_DEFAULT
var volume: float = Balance.VOLUME_DEFAULT
var camera_shake: bool = false
var motion_effects: bool = false

# Godot 4 Forward+ native graphics toggles
var sdfgi_enabled: bool = true
var volumetric_fog_enabled: bool = true
var ssao_enabled: bool = true
var msaa_4x: bool = true


func _ready() -> void:
	load_settings()
	apply_audio_volume()


func load_settings() -> void:
	var cfg := ConfigFile.new()
	if cfg.load(SETTINGS_PATH) != OK:
		return
	fov = clampf(float(cfg.get_value("gameplay", "fov", Balance.FOV_DEFAULT)), Balance.FOV_MIN, Balance.FOV_MAX)
	sensitivity = clampf(float(cfg.get_value("gameplay", "sensitivity", Balance.SENSITIVITY_DEFAULT)), Balance.SENSITIVITY_MIN, Balance.SENSITIVITY_MAX)
	volume = clampf(float(cfg.get_value("audio", "volume", Balance.VOLUME_DEFAULT)), Balance.VOLUME_MIN, Balance.VOLUME_MAX)
	camera_shake = bool(cfg.get_value("comfort", "camera_shake", false))
	motion_effects = bool(cfg.get_value("comfort", "motion_effects", false))
	sdfgi_enabled = bool(cfg.get_value("graphics", "sdfgi_enabled", true))
	volumetric_fog_enabled = bool(cfg.get_value("graphics", "volumetric_fog_enabled", true))
	ssao_enabled = bool(cfg.get_value("graphics", "ssao_enabled", true))
	msaa_4x = bool(cfg.get_value("graphics", "msaa_4x", true))


func save_settings() -> void:
	var cfg := ConfigFile.new()
	cfg.set_value("gameplay", "fov", fov)
	cfg.set_value("gameplay", "sensitivity", sensitivity)
	cfg.set_value("audio", "volume", volume)
	cfg.set_value("comfort", "camera_shake", camera_shake)
	cfg.set_value("comfort", "motion_effects", motion_effects)
	cfg.set_value("graphics", "sdfgi_enabled", sdfgi_enabled)
	cfg.set_value("graphics", "volumetric_fog_enabled", volumetric_fog_enabled)
	cfg.set_value("graphics", "ssao_enabled", ssao_enabled)
	cfg.set_value("graphics", "msaa_4x", msaa_4x)
	cfg.save(SETTINGS_PATH)


func apply_and_save() -> void:
	fov = clampf(fov, Balance.FOV_MIN, Balance.FOV_MAX)
	sensitivity = clampf(sensitivity, Balance.SENSITIVITY_MIN, Balance.SENSITIVITY_MAX)
	volume = clampf(volume, Balance.VOLUME_MIN, Balance.VOLUME_MAX)
	apply_audio_volume()
	save_settings()
	settings_changed.emit()


func apply_audio_volume() -> void:
	var bus_idx := AudioServer.get_bus_index("Master")
	if bus_idx < 0:
		return
	if volume <= 0.001:
		AudioServer.set_bus_mute(bus_idx, true)
	else:
		AudioServer.set_bus_mute(bus_idx, false)
		AudioServer.set_bus_volume_db(bus_idx, linear_to_db(volume))


func apply_to_environment(world_env: WorldEnvironment, main_viewport: Viewport, viewmodel_viewport: SubViewport = null) -> void:
	if world_env and world_env.environment:
		world_env.environment.sdfgi_enabled = sdfgi_enabled
		world_env.environment.volumetric_fog_enabled = volumetric_fog_enabled
		world_env.environment.ssao_enabled = ssao_enabled
	var msaa_mode := Viewport.MSAA_4X if msaa_4x else Viewport.MSAA_DISABLED
	if main_viewport:
		main_viewport.msaa_3d = msaa_mode
	if viewmodel_viewport:
		viewmodel_viewport.msaa_3d = msaa_mode
