extends CanvasLayer
## Live HUD showing FPS/Forward+ toggles, objective pill, crosshair + hit-confirm tick,
## player health bar, red damage flash, and Lantern Rifle heat gauge.
## Also supports `-- --capture=<path>` for automated 1080p screenshot + frame-time sampling.

@onready var world_env: WorldEnvironment = get_node("../WorldEnvironment")
@onready var player: Node = get_node("../Player")
@onready var prowler: Node = get_node("../Prowler")
@onready var viewmodel_viewport: SubViewport = $"../ViewmodelLayer/SubViewportContainer/SubViewport"
@onready var rifle: Node = viewmodel_viewport.get_node("ViewmodelCamera/LanternRifle")
@onready var perf_panel: PanelContainer = $Panel
@onready var status_label: Label = $Panel/Margin/StatusLabel

var _capture_path := ""
var _capture_requested := false
var _frame_count := 0
var _frame_times_ms: Array[float] = []
const WARMUP_FRAMES := 30
const MEASURE_FRAMES := 120

var _objective_panel: PanelContainer
var _objective_label: Label
var _health_bar: ProgressBar
var _health_label: Label
var _heat_bar: ProgressBar
var _heat_label: Label
var _hit_tick: Label
var _damage_flash: ColorRect
var _hit_tick_timer := 0.0
var _damage_flash_alpha := 0.0


func _ready() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--capture="):
			_capture_path = arg.substr("--capture=".length())

	if not _capture_path.is_empty():
		if DisplayServer.get_name() == "headless":
			push_error("--capture requires a display and renderer.")
			get_tree().quit(1)
			return
		player.begin_capture()
		prowler.pose_for_capture()

	_build_combat_hud()
	get_viewport().size_changed.connect(_layout_objective)
	perf_panel.resized.connect(_layout_objective)
	_layout_objective()

	if player:
		if player.has_signal("health_changed"):
			player.health_changed.connect(_on_health_changed)
		if player.has_signal("damage_taken"):
			player.damage_taken.connect(_on_damage_taken)
	if rifle and rifle.has_signal("fired"):
		rifle.fired.connect(_on_rifle_fired)
	if rifle and rifle.has_signal("heat_changed"):
		rifle.heat_changed.connect(_on_heat_changed)
	if prowler and prowler.has_signal("defeated"):
		prowler.defeated.connect(_on_prowler_defeated)

	_update_hud_text()


func _build_combat_hud() -> void:
	# Red damage flash vignette (full screen, click-through)
	_damage_flash = ColorRect.new()
	_damage_flash.set_anchors_preset(Control.PRESET_FULL_RECT)
	_damage_flash.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_damage_flash.color = Color(0.85, 0.12, 0.12, 0.0)
	add_child(_damage_flash)

	# Top-center objective pill
	_objective_panel = PanelContainer.new()
	_objective_panel.set_anchors_preset(Control.PRESET_CENTER_TOP)
	_objective_panel.offset_left = -220.0
	_objective_panel.offset_right = 220.0
	_objective_panel.offset_top = 18.0
	_objective_panel.offset_bottom = 54.0
	var obj_margin := MarginContainer.new()
	obj_margin.add_theme_constant_override("margin_left", 16)
	obj_margin.add_theme_constant_override("margin_right", 16)
	obj_margin.add_theme_constant_override("margin_top", 6)
	obj_margin.add_theme_constant_override("margin_bottom", 6)
	_objective_label = Label.new()
	_objective_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_objective_label.text = "Defeat the Prowler in the Central Hub"
	obj_margin.add_child(_objective_label)
	_objective_panel.add_child(obj_margin)
	add_child(_objective_panel)

	# Center crosshair + hit-confirm tick
	var cross := Label.new()
	cross.set_anchors_preset(Control.PRESET_CENTER)
	cross.offset_left = -12.0
	cross.offset_right = 12.0
	cross.offset_top = -14.0
	cross.offset_bottom = 14.0
	cross.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	cross.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	cross.text = "+"
	cross.add_theme_font_size_override("font_size", 22)
	cross.add_theme_color_override("font_color", Color(1.0, 0.96, 0.85, 0.85))
	add_child(cross)

	_hit_tick = Label.new()
	_hit_tick.set_anchors_preset(Control.PRESET_CENTER)
	_hit_tick.offset_left = -16.0
	_hit_tick.offset_right = 16.0
	_hit_tick.offset_top = -18.0
	_hit_tick.offset_bottom = 18.0
	_hit_tick.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_hit_tick.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_hit_tick.text = "×"
	_hit_tick.add_theme_font_size_override("font_size", 28)
	_hit_tick.add_theme_color_override("font_color", Color(1.0, 0.84, 0.3, 1.0))
	_hit_tick.visible = false
	add_child(_hit_tick)

	# Bottom-left Health panel
	var hp_panel := PanelContainer.new()
	hp_panel.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	hp_panel.offset_left = 20.0
	hp_panel.offset_right = 270.0
	hp_panel.offset_top = -84.0
	hp_panel.offset_bottom = -20.0
	var hp_box := VBoxContainer.new()
	var hp_margin := MarginContainer.new()
	hp_margin.add_theme_constant_override("margin_left", 12)
	hp_margin.add_theme_constant_override("margin_right", 12)
	hp_margin.add_theme_constant_override("margin_top", 8)
	hp_margin.add_theme_constant_override("margin_bottom", 8)
	_health_label = Label.new()
	_health_label.text = "HEALTH  100 / 100"
	_health_bar = ProgressBar.new()
	_health_bar.max_value = 100.0
	_health_bar.value = 100.0
	_health_bar.show_percentage = false
	_health_bar.custom_minimum_size = Vector2(220, 14)
	hp_box.add_child(_health_label)
	hp_box.add_child(_health_bar)
	hp_margin.add_child(hp_box)
	hp_panel.add_child(hp_margin)
	add_child(hp_panel)

	# Bottom-right Rifle Heat panel
	var heat_panel := PanelContainer.new()
	heat_panel.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	heat_panel.offset_left = -270.0
	heat_panel.offset_right = -20.0
	heat_panel.offset_top = -84.0
	heat_panel.offset_bottom = -20.0
	var heat_box := VBoxContainer.new()
	var heat_margin := MarginContainer.new()
	heat_margin.add_theme_constant_override("margin_left", 12)
	heat_margin.add_theme_constant_override("margin_right", 12)
	heat_margin.add_theme_constant_override("margin_top", 8)
	heat_margin.add_theme_constant_override("margin_bottom", 8)
	_heat_label = Label.new()
	_heat_label.text = "LANTERN RIFLE  READY"
	_heat_bar = ProgressBar.new()
	_heat_bar.max_value = 100.0
	_heat_bar.value = 0.0
	_heat_bar.show_percentage = false
	_heat_bar.custom_minimum_size = Vector2(220, 14)
	heat_box.add_child(_heat_label)
	heat_box.add_child(_heat_bar)
	heat_margin.add_child(heat_box)
	heat_panel.add_child(heat_margin)
	add_child(heat_panel)


func _layout_objective() -> void:
	const TOP_MARGIN := 18.0
	const PANEL_GAP := 12.0
	var available_width := get_viewport().get_visible_rect().size.x
	var centered_left := (available_width - _objective_panel.size.x) * 0.5
	var perf_bottom_right := perf_panel.get_rect().end
	_objective_panel.position.y = (
		perf_bottom_right.y + PANEL_GAP if centered_left < perf_bottom_right.x + PANEL_GAP else TOP_MARGIN
	)


func _on_health_changed(hp: float, max_hp: float) -> void:
	if _health_bar:
		_health_bar.max_value = max_hp
		_health_bar.value = hp
	if _health_label:
		_health_label.text = "HEALTH  %d / %d" % [int(round(hp)), int(round(max_hp))]
	if hp <= 0.0 and _objective_label:
		_objective_label.text = "You were defeated — Press R to retry"
	elif hp >= max_hp and _objective_label:
		_objective_label.text = "Defeat the Prowler in the Central Hub"


func _on_damage_taken() -> void:
	_damage_flash_alpha = 0.36


func _on_rifle_fired(hit_enemy: bool) -> void:
	if hit_enemy:
		_hit_tick_timer = 0.14
		if _hit_tick:
			_hit_tick.visible = true


func _on_heat_changed(heat: float, max_heat: float, overheated: bool) -> void:
	if _heat_bar:
		_heat_bar.max_value = max_heat
		_heat_bar.value = heat
	if _heat_label:
		_heat_label.text = "LANTERN RIFLE  OVERHEATED" if overheated else "LANTERN RIFLE  READY"


func _on_prowler_defeated() -> void:
	if _objective_label:
		_objective_label.text = "Hub cleared! Press R to respawn Prowler"


func _unhandled_input(event: InputEvent) -> void:
	if not (event is InputEventKey and event.pressed and not event.echo):
		return
	var env := world_env.environment
	match event.keycode:
		KEY_F1:
			env.sdfgi_enabled = not env.sdfgi_enabled
		KEY_F2:
			env.volumetric_fog_enabled = not env.volumetric_fog_enabled
		KEY_F3:
			env.ssao_enabled = not env.ssao_enabled
		KEY_F4:
			var vp := get_viewport()
			vp.msaa_3d = Viewport.MSAA_DISABLED if vp.msaa_3d != Viewport.MSAA_DISABLED else Viewport.MSAA_4X
			viewmodel_viewport.msaa_3d = vp.msaa_3d
		_:
			return
	_update_hud_text()


func _process(delta: float) -> void:
	_frame_count += 1
	var ms := delta * 1000.0
	if _frame_count > WARMUP_FRAMES and not _capture_requested:
		_frame_times_ms.append(ms)
		if _frame_times_ms.size() > 240:
			_frame_times_ms.pop_front()

	if _hit_tick_timer > 0.0:
		_hit_tick_timer = maxf(0.0, _hit_tick_timer - delta)
		if _hit_tick:
			_hit_tick.visible = _hit_tick_timer > 0.0

	if _damage_flash_alpha > 0.0:
		_damage_flash_alpha = maxf(0.0, _damage_flash_alpha - delta * 1.4)
		if _damage_flash:
			_damage_flash.color.a = _damage_flash_alpha

	if _frame_count % 10 == 0:
		_update_hud_text()

	if not _capture_path.is_empty() and _frame_count == WARMUP_FRAMES + MEASURE_FRAMES:
		_capture_requested = true
		rifle.fired.connect(_capture_rendered_shot, CONNECT_ONE_SHOT)
		player.request_capture_shot()


func _update_hud_text() -> void:
	var env := world_env.environment
	var vp := get_viewport()
	var msaa_on := vp.msaa_3d != Viewport.MSAA_DISABLED
	var fps := Engine.get_frames_per_second()
	var avg_ms := 0.0
	if _frame_times_ms.size() > 0:
		var total := 0.0
		for v in _frame_times_ms:
			total += v
		avg_ms = total / float(_frame_times_ms.size())

	var adapter := RenderingServer.get_video_adapter_name()
	status_label.text = (
		"Lanternhold — Godot 4.7 Forward+ (Vulkan)\n"
		+ "GPU: %s  |  %dx%d\n" % [adapter, vp.size.x, vp.size.y]
		+ "FPS: %d  |  Frame avg: %.2f ms\n" % [fps, avg_ms]
		+ "[F1] SDFGI: %s   [F2] VolFog: %s   [F3] SSAO: %s   [F4] 4x MSAA: %s\n" % [
			"ON" if env.sdfgi_enabled else "OFF",
			"ON" if env.volumetric_fog_enabled else "OFF",
			"ON" if env.ssao_enabled else "OFF",
			"ON" if msaa_on else "OFF",
		]
		+ "LMB/Space Fire · R Respawn · Esc Release Cursor"
	)


func _capture_rendered_shot(_hit_enemy: bool) -> void:
	_update_hud_text()
	await RenderingServer.frame_post_draw
	var sorted: Array[float] = _frame_times_ms.duplicate()
	sorted.sort()
	var n := sorted.size()
	var p50: float = sorted[int(n * 0.50)] if n > 0 else 0.0
	var p95: float = sorted[mini(n - 1, int(n * 0.95))] if n > 0 else 0.0
	var adapter := RenderingServer.get_video_adapter_name()
	var vp := get_viewport()

	var img := vp.get_texture().get_image()
	var err := img.save_png(_capture_path)
	print(
		"GODOT_BENCH | GPU=%s | %dx%d | frames=%d | p50=%.2f ms | p95=%.2f ms | save_err=%d | path=%s"
		% [adapter, vp.size.x, vp.size.y, n, p50, p95, err, _capture_path]
	)
	get_tree().quit(0 if err == OK else 1)
