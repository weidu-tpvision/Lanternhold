extends CanvasLayer
## Full-game menu overlay (Title Screen, Pause & Settings, Try Again, Victory Recap)
## plus toggleable 2D Minimap (M). Runs with PROCESS_MODE_ALWAYS so UI works while paused.

var _backdrop: ColorRect
var _title_panel: PanelContainer
var _pause_panel: PanelContainer
var _lost_panel: PanelContainer
var _won_panel: PanelContainer
var _minimap: Minimap

var _won_stats_label: Label
var _lost_checkpoint_btn: Button
var _pause_checkpoint_btn: Button

var _fov_slider: HSlider
var _fov_val: Label
var _sens_slider: HSlider
var _sens_val: Label
var _vol_slider: HSlider
var _vol_val: Label
var _shake_check: CheckButton
var _motion_check: CheckButton
var _sdfgi_check: CheckButton
var _volfog_check: CheckButton
var _ssao_check: CheckButton
var _msaa_check: CheckButton
var _scale_btn: Button

const RENDER_SCALE_PRESETS := [0.0, 0.5, 0.67, 0.75, 1.0]

var _in_title := true
var _capture_mode := false


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	layer = 10

	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--capture="):
			_capture_mode = true

	_build_minimap()
	_build_overlays()
	RunState.phase_changed.connect(_on_phase_changed)

	if _capture_mode:
		_in_title = false
		_hide_all_menus()
		return

	_show_title()


func _build_minimap() -> void:
	_minimap = Minimap.new()
	_minimap.set_anchors_preset(Control.PRESET_TOP_LEFT)
	_minimap.offset_left = 18.0
	_minimap.offset_right = 222.0
	_minimap.offset_top = 18.0
	_minimap.offset_bottom = 266.0
	_minimap.visible = true
	add_child(_minimap)


func _build_overlays() -> void:
	_backdrop = ColorRect.new()
	_backdrop.set_anchors_preset(Control.PRESET_FULL_RECT)
	_backdrop.color = Color(0.04, 0.06, 0.11, 0.72)
	add_child(_backdrop)

	_title_panel = _make_centered_panel(460, 320)
	_build_title_ui(_title_panel)

	_pause_panel = _make_centered_panel(520, 540)
	_build_pause_ui(_pause_panel)

	_lost_panel = _make_centered_panel(440, 270)
	_build_lost_ui(_lost_panel)

	_won_panel = _make_centered_panel(480, 360)
	_build_won_ui(_won_panel)


func _make_centered_panel(w: float, h: float) -> PanelContainer:
	var panel := PanelContainer.new()
	panel.set_anchors_preset(Control.PRESET_CENTER)
	panel.offset_left = -w * 0.5
	panel.offset_right = w * 0.5
	panel.offset_top = -h * 0.5
	panel.offset_bottom = h * 0.5
	panel.visible = false
	add_child(panel)
	return panel


func _make_box(panel: PanelContainer) -> VBoxContainer:
	var margin := MarginContainer.new()
	margin.add_theme_constant_override("margin_left", 24)
	margin.add_theme_constant_override("margin_right", 24)
	margin.add_theme_constant_override("margin_top", 20)
	margin.add_theme_constant_override("margin_bottom", 20)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 12)
	margin.add_child(box)
	panel.add_child(margin)
	return box


func _add_header(box: VBoxContainer, text: String, size_px := 28) -> void:
	var lbl := Label.new()
	lbl.text = text
	lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl.add_theme_font_size_override("font_size", size_px)
	lbl.add_theme_color_override("font_color", Color("#ffe082"))
	box.add_child(lbl)


func _build_title_ui(panel: PanelContainer) -> void:
	var box := _make_box(panel)
	_add_header(box, "LANTERNHOLD", 36)

	var sub := Label.new()
	sub.text = "Godot 4 Edition · Vulkan Forward+\nActivate both magic seals, defeat the Vault Guardian,\nand escape Lanternhold with Princess Mara."
	sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	sub.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(sub)

	var play_btn := Button.new()
	play_btn.text = "Enter Lanternhold"
	play_btn.custom_minimum_size.y = 42
	play_btn.pressed.connect(_start_game)
	box.add_child(play_btn)

	var settings_btn := Button.new()
	settings_btn.text = "Settings & Graphics"
	settings_btn.custom_minimum_size.y = 36
	settings_btn.pressed.connect(_open_pause_menu)
	box.add_child(settings_btn)

	var quit_btn := Button.new()
	quit_btn.text = "Quit"
	quit_btn.custom_minimum_size.y = 36
	quit_btn.pressed.connect(func(): get_tree().quit())
	box.add_child(quit_btn)


func _build_pause_ui(panel: PanelContainer) -> void:
	var box := _make_box(panel)
	_add_header(box, "Paused & Settings", 26)

	# FOV
	var fov_row := HBoxContainer.new()
	var fov_lbl := Label.new()
	fov_lbl.text = "Field of View"
	fov_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_fov_val = Label.new()
	fov_row.add_child(fov_lbl)
	fov_row.add_child(_fov_val)
	box.add_child(fov_row)
	_fov_slider = HSlider.new()
	_fov_slider.min_value = Balance.FOV_MIN
	_fov_slider.max_value = Balance.FOV_MAX
	_fov_slider.step = 1.0
	_fov_slider.value_changed.connect(_on_slider_changed)
	box.add_child(_fov_slider)

	# Sensitivity
	var sens_row := HBoxContainer.new()
	var sens_lbl := Label.new()
	sens_lbl.text = "Look Sensitivity"
	sens_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_sens_val = Label.new()
	sens_row.add_child(sens_lbl)
	sens_row.add_child(_sens_val)
	box.add_child(sens_row)
	_sens_slider = HSlider.new()
	_sens_slider.min_value = Balance.SENSITIVITY_MIN
	_sens_slider.max_value = Balance.SENSITIVITY_MAX
	_sens_slider.step = 0.05
	_sens_slider.value_changed.connect(_on_slider_changed)
	box.add_child(_sens_slider)

	# Volume
	var vol_row := HBoxContainer.new()
	var vol_lbl := Label.new()
	vol_lbl.text = "Master Volume"
	vol_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_vol_val = Label.new()
	vol_row.add_child(vol_lbl)
	vol_row.add_child(_vol_val)
	box.add_child(vol_row)
	_vol_slider = HSlider.new()
	_vol_slider.min_value = 0.0
	_vol_slider.max_value = 1.0
	_vol_slider.step = 0.05
	_vol_slider.value_changed.connect(_on_slider_changed)
	box.add_child(_vol_slider)

	# Toggles grid
	var grid := GridContainer.new()
	grid.columns = 2
	_shake_check = CheckButton.new()
	_shake_check.text = "Camera Shake"
	_shake_check.toggled.connect(_on_toggle_changed)
	_motion_check = CheckButton.new()
	_motion_check.text = "Motion Effects"
	_motion_check.toggled.connect(_on_toggle_changed)
	_sdfgi_check = CheckButton.new()
	_sdfgi_check.text = "SDFGI (Real-time GI)"
	_sdfgi_check.toggled.connect(_on_toggle_changed)
	_volfog_check = CheckButton.new()
	_volfog_check.text = "Volumetric Fog"
	_volfog_check.toggled.connect(_on_toggle_changed)
	_ssao_check = CheckButton.new()
	_ssao_check.text = "SSAO"
	_ssao_check.toggled.connect(_on_toggle_changed)
	_msaa_check = CheckButton.new()
	_msaa_check.text = "4x MSAA"
	_msaa_check.toggled.connect(_on_toggle_changed)
	for c in [_shake_check, _motion_check, _sdfgi_check, _volfog_check, _ssao_check, _msaa_check]:
		grid.add_child(c)
	box.add_child(grid)

	_scale_btn = Button.new()
	_scale_btn.pressed.connect(_cycle_render_scale)
	box.add_child(_scale_btn)

	# Action buttons
	var resume_btn := Button.new()
	resume_btn.text = "Resume Game"
	resume_btn.custom_minimum_size.y = 38
	resume_btn.pressed.connect(_resume_game)
	box.add_child(resume_btn)

	_pause_checkpoint_btn = Button.new()
	_pause_checkpoint_btn.text = "Retry from Vault Checkpoint"
	_pause_checkpoint_btn.pressed.connect(_retry_checkpoint)
	box.add_child(_pause_checkpoint_btn)

	var restart_btn := Button.new()
	restart_btn.text = "Restart Full Run"
	restart_btn.pressed.connect(_restart_full_run)
	box.add_child(restart_btn)

	var quit_btn := Button.new()
	quit_btn.text = "Quit"
	quit_btn.pressed.connect(func(): get_tree().quit())
	box.add_child(quit_btn)


func _build_lost_ui(panel: PanelContainer) -> void:
	var box := _make_box(panel)
	_add_header(box, "You Were Defeated", 28)

	var msg := Label.new()
	msg.text = "Shake it off and try again—Mara is still waiting!"
	msg.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	box.add_child(msg)

	_lost_checkpoint_btn = Button.new()
	_lost_checkpoint_btn.text = "Retry from Vault Checkpoint"
	_lost_checkpoint_btn.custom_minimum_size.y = 40
	_lost_checkpoint_btn.pressed.connect(_retry_checkpoint)
	box.add_child(_lost_checkpoint_btn)

	var restart_btn := Button.new()
	restart_btn.text = "Restart Full Run"
	restart_btn.custom_minimum_size.y = 38
	restart_btn.pressed.connect(_restart_full_run)
	box.add_child(restart_btn)


func _build_won_ui(panel: PanelContainer) -> void:
	var box := _make_box(panel)
	_add_header(box, "Princess Mara Rescued!", 30)

	_won_stats_label = Label.new()
	_won_stats_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_won_stats_label.add_theme_font_size_override("font_size", 16)
	box.add_child(_won_stats_label)

	var again_btn := Button.new()
	again_btn.text = "Play Again"
	again_btn.custom_minimum_size.y = 40
	again_btn.pressed.connect(_restart_full_run)
	box.add_child(again_btn)

	var quit_btn := Button.new()
	quit_btn.text = "Quit"
	quit_btn.custom_minimum_size.y = 36
	quit_btn.pressed.connect(func(): get_tree().quit())
	box.add_child(quit_btn)


func _sync_settings_controls() -> void:
	_fov_slider.set_value_no_signal(Settings.fov)
	_fov_val.text = "%d°" % int(round(Settings.fov))
	_sens_slider.set_value_no_signal(Settings.sensitivity)
	_sens_val.text = "%.2fx" % Settings.sensitivity
	_vol_slider.set_value_no_signal(Settings.volume)
	_vol_val.text = "%d%%" % int(round(Settings.volume * 100.0))
	_shake_check.set_pressed_no_signal(Settings.camera_shake)
	_motion_check.set_pressed_no_signal(Settings.motion_effects)
	_sdfgi_check.set_pressed_no_signal(Settings.sdfgi_enabled)
	_volfog_check.set_pressed_no_signal(Settings.volumetric_fog_enabled)
	_ssao_check.set_pressed_no_signal(Settings.ssao_enabled)
	_msaa_check.set_pressed_no_signal(Settings.msaa_4x)
	_update_scale_button_text()


func _update_scale_button_text() -> void:
	if _scale_btn == null:
		return
	if Settings.render_scale <= 0.01:
		var eff := int(round(Settings.get_effective_render_scale(get_viewport().size) * 100.0))
		_scale_btn.text = "3D Render Scale: Auto 1080p (Currently %d%% FSR)" % eff if eff < 99 else "3D Render Scale: Auto 1080p (100%)"
	else:
		_scale_btn.text = "3D Render Scale: %d%%" % int(round(Settings.render_scale * 100.0))


func _cycle_render_scale() -> void:
	var best_idx := 0
	var best_diff := 99.0
	for i in range(RENDER_SCALE_PRESETS.size()):
		var diff := absf(Settings.render_scale - float(RENDER_SCALE_PRESETS[i]))
		if diff < best_diff:
			best_diff = diff
			best_idx = i
	Settings.render_scale = float(RENDER_SCALE_PRESETS[(best_idx + 1) % RENDER_SCALE_PRESETS.size()])
	Settings.apply_and_save()
	_update_scale_button_text()


func _on_slider_changed(_val: float) -> void:
	Settings.fov = _fov_slider.value
	Settings.sensitivity = _sens_slider.value
	Settings.volume = _vol_slider.value
	_fov_val.text = "%d°" % int(round(Settings.fov))
	_sens_val.text = "%.2fx" % Settings.sensitivity
	_vol_val.text = "%d%%" % int(round(Settings.volume * 100.0))
	Settings.apply_and_save()


func _on_toggle_changed(_pressed: bool) -> void:
	Settings.camera_shake = _shake_check.button_pressed
	Settings.motion_effects = _motion_check.button_pressed
	Settings.sdfgi_enabled = _sdfgi_check.button_pressed
	Settings.volumetric_fog_enabled = _volfog_check.button_pressed
	Settings.ssao_enabled = _ssao_check.button_pressed
	Settings.msaa_4x = _msaa_check.button_pressed
	Settings.apply_and_save()


func _hide_all_menus() -> void:
	_backdrop.visible = false
	_title_panel.visible = false
	_pause_panel.visible = false
	_lost_panel.visible = false
	_won_panel.visible = false
	get_tree().paused = false


func _show_title() -> void:
	_in_title = true
	_hide_all_menus()
	_backdrop.visible = true
	_title_panel.visible = true
	get_tree().paused = true
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


func _start_game() -> void:
	_in_title = false
	_hide_all_menus()
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _open_pause_menu() -> void:
	_sync_settings_controls()
	_hide_all_menus()
	_backdrop.visible = true
	_pause_panel.visible = true
	_pause_checkpoint_btn.visible = RunState.checkpoint_armed and not _in_title
	get_tree().paused = true
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


func _resume_game() -> void:
	if _in_title:
		_show_title()
		return
	_hide_all_menus()
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _retry_checkpoint() -> void:
	var root := get_parent()
	if root and root.has_method("retry_from_checkpoint") and root.retry_from_checkpoint():
		_in_title = false
		_hide_all_menus()
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _restart_full_run() -> void:
	var players := get_tree().get_nodes_in_group("player")
	if not players.is_empty() and players[0].has_method("reset_fight"):
		players[0].reset_fight()
	_in_title = false
	_hide_all_menus()
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _format_time(sec: float) -> String:
	var total := int(round(maxf(0.0, sec)))
	var m := total / 60
	var s := total % 60
	return "%d:%02d" % [m, s]


func _on_phase_changed(new_phase: String) -> void:
	if _capture_mode:
		return
	if new_phase == "lost":
		_hide_all_menus()
		_backdrop.visible = true
		_lost_panel.visible = true
		_lost_checkpoint_btn.visible = RunState.checkpoint_armed
		get_tree().paused = true
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	elif new_phase == "won":
		_hide_all_menus()
		_backdrop.visible = true
		_won_panel.visible = true
		var best_str := _format_time(RunState.best_time_seconds) if RunState.best_time_seconds >= 0.0 else "--:--"
		_won_stats_label.text = (
			"Clear Time: %s   (Best: %s)\n" % [_format_time(RunState.elapsed_seconds), best_str]
			+ "Stars Earned: %d / 10\n" % RunState.stars
			+ "Damage Taken: %d\n" % int(round(RunState.damage_taken_total))
			+ "Guardian Weak-Point Hits: %d" % RunState.weak_point_hits
		)
		get_tree().paused = true
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


func _unhandled_input(event: InputEvent) -> void:
	if _capture_mode:
		return
	if event.is_action_pressed("toggle_minimap") and not get_tree().paused:
		_minimap.visible = not _minimap.visible
		get_viewport().set_input_as_handled()
		return
	if event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_ESCAPE:
		if _in_title:
			if _pause_panel.visible:
				_show_title()
			get_viewport().set_input_as_handled()
			return
		if RunState.phase == "lost" or RunState.phase == "won":
			return
		if _pause_panel.visible:
			_resume_game()
		else:
			_open_pause_menu()
		get_viewport().set_input_as_handled()
