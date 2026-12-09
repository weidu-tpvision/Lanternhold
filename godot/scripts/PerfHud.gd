extends CanvasLayer
## Live HUD showing FPS/Forward+ toggles, RunState objective pill & stars,
## crosshair + hit-confirm tick, player health bar, red damage flash, and Lantern Rifle heat gauge.
## Supports `-- --capture=<path>` for automated 1080p screenshot + frame-time sampling.

@onready var world_env: WorldEnvironment = get_node("../WorldEnvironment")
@onready var perf_panel: PanelContainer = $Panel
@onready var status_label: Label = $Panel/Margin/StatusLabel

var _player: Node
var _rifle: Node
var _viewmodel_viewport: SubViewport

var _capture_path := ""
var _capture_requested := false
var _frame_count := 0
var _frame_times_ms: Array[float] = []
const WARMUP_FRAMES := 30
const MEASURE_FRAMES := 120

var _objective_panel: PanelContainer
var _objective_label: Label
var _boss_panel: PanelContainer
var _boss_bar: ProgressBar
var _boss_label: Label
var _interact_panel: PanelContainer
var _interact_label: Label
var _health_bar: ProgressBar
var _health_label: Label
var _heat_bar: ProgressBar
var _heat_label: Label
var _hit_tick: Label
var _damage_flash: ColorRect
var _hit_tick_timer := 0.0
var _damage_flash_alpha := 0.0
var _last_vp_size := Vector2i.ZERO


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--capture="):
			_capture_path = arg.substr("--capture=".length())

	var players := get_tree().get_nodes_in_group("player")
	if not players.is_empty():
		_player = players[0]
		_viewmodel_viewport = _player.get("viewmodel_viewport") as SubViewport
		if _viewmodel_viewport:
			_rifle = _viewmodel_viewport.get_node_or_null("ViewmodelCamera/LanternRifle")

	Settings.apply_to_environment(world_env, get_viewport(), _viewmodel_viewport)
	Settings.settings_changed.connect(_on_settings_changed)

	if not _capture_path.is_empty():
		if DisplayServer.get_name() == "headless":
			push_error("--capture requires a display and renderer.")
			get_tree().quit(1)
			return
		if _player and _player.has_method("begin_capture"):
			_player.begin_capture()
		var enemies := get_tree().get_nodes_in_group("enemies")
		if not enemies.is_empty() and enemies[0].has_method("pose_for_capture"):
			enemies[0].pose_for_capture()

	_build_combat_hud()
	get_viewport().size_changed.connect(_on_viewport_resized)
	perf_panel.resized.connect(_layout_objective)
	_layout_objective()

	if _player:
		if _player.has_signal("health_changed"):
			_player.health_changed.connect(_on_health_changed)
		if _player.has_signal("damage_taken"):
			_player.damage_taken.connect(_on_damage_taken)
		if _player.has_signal("interact_prompt_changed"):
			_player.interact_prompt_changed.connect(_on_interact_prompt_changed)
	if _rifle and _rifle.has_signal("fired"):
		_rifle.fired.connect(_on_rifle_fired)
	if _rifle and _rifle.has_signal("heat_changed"):
		_rifle.heat_changed.connect(_on_heat_changed)

	RunState.objective_changed.connect(_on_objective_changed)
	_on_objective_changed(RunState.get_objective_text())
	_update_hud_text()


func _on_settings_changed() -> void:
	Settings.apply_to_environment(world_env, get_viewport(), _viewmodel_viewport)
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
	_objective_panel.offset_left = -260.0
	_objective_panel.offset_right = 260.0
	_objective_panel.offset_top = 18.0
	_objective_panel.offset_bottom = 54.0
	var obj_margin := MarginContainer.new()
	obj_margin.add_theme_constant_override("margin_left", 16)
	obj_margin.add_theme_constant_override("margin_right", 16)
	obj_margin.add_theme_constant_override("margin_top", 6)
	obj_margin.add_theme_constant_override("margin_bottom", 6)
	_objective_label = Label.new()
	_objective_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_objective_label.text = RunState.get_objective_text()
	obj_margin.add_child(_objective_label)
	_objective_panel.add_child(obj_margin)
	add_child(_objective_panel)

	# Vault Guardian Boss Health Bar (appears when inside the Vault)
	_boss_panel = PanelContainer.new()
	_boss_panel.set_anchors_preset(Control.PRESET_CENTER_TOP)
	_boss_panel.offset_left = -220.0
	_boss_panel.offset_right = 220.0
	_boss_panel.offset_top = 64.0
	_boss_panel.offset_bottom = 114.0
	_boss_panel.visible = false
	var boss_margin := MarginContainer.new()
	boss_margin.add_theme_constant_override("margin_left", 14)
	boss_margin.add_theme_constant_override("margin_right", 14)
	boss_margin.add_theme_constant_override("margin_top", 6)
	boss_margin.add_theme_constant_override("margin_bottom", 6)
	var boss_box := VBoxContainer.new()
	_boss_label = Label.new()
	_boss_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_boss_label.text = "VAULT GUARDIAN"
	_boss_label.add_theme_color_override("font_color", Color("#ffd559"))
	_boss_bar = ProgressBar.new()
	_boss_bar.max_value = Balance.GUARDIAN_MAX_HEALTH
	_boss_bar.value = Balance.GUARDIAN_MAX_HEALTH
	_boss_bar.show_percentage = false
	_boss_bar.custom_minimum_size = Vector2(380, 12)
	boss_box.add_child(_boss_label)
	boss_box.add_child(_boss_bar)
	boss_margin.add_child(boss_box)
	_boss_panel.add_child(boss_margin)
	add_child(_boss_panel)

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

	# Bottom-center Interact Prompt pill ([E] Activate Seal / Free Princess Mara)
	_interact_panel = PanelContainer.new()
	_interact_panel.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	_interact_panel.offset_left = -210.0
	_interact_panel.offset_right = 210.0
	_interact_panel.offset_top = -132.0
	_interact_panel.offset_bottom = -94.0
	_interact_panel.visible = false
	var int_margin := MarginContainer.new()
	int_margin.add_theme_constant_override("margin_left", 14)
	int_margin.add_theme_constant_override("margin_right", 14)
	int_margin.add_theme_constant_override("margin_top", 6)
	int_margin.add_theme_constant_override("margin_bottom", 6)
	_interact_label = Label.new()
	_interact_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_interact_label.add_theme_color_override("font_color", Color(1.0, 0.92, 0.62, 1.0))
	int_margin.add_child(_interact_label)
	_interact_panel.add_child(int_margin)
	add_child(_interact_panel)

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
	_health_bar.max_value = Balance.PLAYER_MAX_HEALTH
	_health_bar.value = Balance.PLAYER_MAX_HEALTH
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
	_heat_bar.max_value = Balance.RIFLE_MAX_HEAT
	_heat_bar.value = 0.0
	_heat_bar.show_percentage = false
	_heat_bar.custom_minimum_size = Vector2(220, 14)
	heat_box.add_child(_heat_label)
	heat_box.add_child(_heat_bar)
	heat_margin.add_child(heat_box)
	heat_panel.add_child(heat_margin)
	add_child(heat_panel)


func _on_viewport_resized() -> void:
	Settings.apply_to_environment(world_env, get_viewport(), _viewmodel_viewport)
	_layout_objective()
	_update_hud_text()


func _layout_objective() -> void:
	const TOP_MARGIN := 18.0
	const PANEL_GAP := 12.0
	var available_width := get_viewport().get_visible_rect().size.x
	var centered_right := (available_width + _objective_panel.size.x) * 0.5
	var perf_rect := perf_panel.get_rect()
	_objective_panel.position.y = (
		perf_rect.end.y + PANEL_GAP if centered_right > perf_rect.position.x - PANEL_GAP else TOP_MARGIN
	)
	if _boss_panel:
		_boss_panel.position.y = _objective_panel.position.y + _objective_panel.size.y + 8.0


func _on_objective_changed(text: String) -> void:
	if _objective_label:
		_objective_label.text = text


func _on_interact_prompt_changed(prompt: String) -> void:
	if _interact_panel and _interact_label:
		_interact_label.text = prompt
		_interact_panel.visible = not prompt.is_empty()


func _on_health_changed(hp: float, max_hp: float) -> void:
	if _health_bar:
		_health_bar.max_value = max_hp
		_health_bar.value = hp
	if _health_label:
		_health_label.text = "HEALTH  %d / %d" % [int(round(hp)), int(round(max_hp))]


func _on_damage_taken(_amount: float) -> void:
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


func _unhandled_input(event: InputEvent) -> void:
	if not (event is InputEventKey and event.pressed and not event.echo):
		return
	match event.keycode:
		KEY_F1:
			Settings.sdfgi_enabled = not Settings.sdfgi_enabled
		KEY_F2:
			Settings.volumetric_fog_enabled = not Settings.volumetric_fog_enabled
		KEY_F3:
			Settings.ssao_enabled = not Settings.ssao_enabled
		KEY_F4:
			Settings.msaa_4x = not Settings.msaa_4x
		_:
			return
	Settings.apply_and_save()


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

	var vp := get_viewport()
	if vp and vp.size != _last_vp_size:
		_last_vp_size = vp.size
		Settings.apply_to_environment(world_env, vp, _viewmodel_viewport)
		_layout_objective()
		_update_hud_text()

	if _frame_count % 10 == 0:
		_update_hud_text()
	_update_boss_bar()

	if not _capture_path.is_empty() and _frame_count == WARMUP_FRAMES + MEASURE_FRAMES:
		_capture_requested = true
		if _rifle and _rifle.has_signal("fired"):
			_rifle.fired.connect(_capture_rendered_shot, CONNECT_ONE_SHOT)
		if _player and _player.has_method("request_capture_shot"):
			_player.request_capture_shot()


func _update_boss_bar() -> void:
	if _boss_panel == null or _player == null or not (_player is Node3D):
		return
	var in_vault := (_player as Node3D).global_position.z <= -11.5
	if not in_vault:
		_boss_panel.visible = false
		return
	var guardian: VaultGuardian = null
	for e in get_tree().get_nodes_in_group("enemies"):
		if e is VaultGuardian:
			guardian = e
			break
	if guardian == null or guardian.health <= 0.0:
		_boss_panel.visible = false
		return
	_boss_panel.visible = true
	_boss_bar.max_value = Balance.GUARDIAN_MAX_HEALTH
	_boss_bar.value = guardian.health
	var stunned := guardian.state == VaultGuardian.State.STUNNED
	_boss_label.text = "VAULT GUARDIAN — STUNNED! AIM AT BACK CRYSTAL!" if stunned else "VAULT GUARDIAN  (%d / %d)" % [int(round(guardian.health)), int(round(Balance.GUARDIAN_MAX_HEALTH))]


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
	var s := vp.scaling_3d_scale
	var r_w := int(round(float(vp.size.x) * s))
	var r_h := int(round(float(vp.size.y) * s))
	var scale_pct := int(round(s * 100.0))
	var res_line := (
		"Win %dx%d → 3D %dx%d (%d%% FSR)" % [vp.size.x, vp.size.y, r_w, r_h, scale_pct]
		if scale_pct < 99
		else "3D %dx%d (100%%)" % [vp.size.x, vp.size.y]
	)
	status_label.text = (
		"Lanternhold — Godot 4.7 Forward+ (Vulkan)\n"
		+ "GPU: %s  |  Stars: %d\n" % [adapter, RunState.stars]
		+ "%s  |  FPS: %d  |  Avg: %.2f ms\n" % [res_line, fps, avg_ms]
		+ "[F1] SDFGI: %s   [F2] VolFog: %s   [F3] SSAO: %s   [F4] 4x MSAA: %s\n" % [
			"ON" if env.sdfgi_enabled else "OFF",
			"ON" if env.volumetric_fog_enabled else "OFF",
			"ON" if env.ssao_enabled else "OFF",
			"ON" if msaa_on else "OFF",
		]
		+ "LMB/Space/RT Fire · E Interact · M Minimap · Esc Pause\n"
		+ "Mouse Wheel: Move Forward/Back"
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
