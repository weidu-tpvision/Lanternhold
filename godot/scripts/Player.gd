extends CharacterBody3D
## Modular first-person player controller with Keyboard + Mouse + Gamepad support,
## embedded no-clip SubViewport Lantern Rifle, health/healing, and Settings integration.

signal health_changed(hp: float, max_hp: float)
signal damage_taken(amount: float)
signal died
signal interact_requested
signal interact_prompt_changed(prompt: String)

@onready var camera: Camera3D = $Camera3D
@onready var viewmodel_texture: TextureRect = $ViewmodelLayer/ViewmodelTexture
@onready var viewmodel_viewport: SubViewport = $ViewmodelLayer/ViewmodelTexture/SubViewport
@onready var viewmodel_cam: Camera3D = $ViewmodelLayer/ViewmodelTexture/SubViewport/ViewmodelCamera
@onready var rifle: Node3D = $ViewmodelLayer/ViewmodelTexture/SubViewport/ViewmodelCamera/LanternRifle

var health: float = Balance.PLAYER_MAX_HEALTH

var _pitch := 0.0
var _shake_trauma := 0.0
var _capture_mode := false
var _trigger_held := false
var _wheel_move_direction := 0.0
var _wheel_move_remaining := 0.0
var _spawn_pos := Vector3.ZERO
var _spawn_yaw := 0.0
var _focused_interactable: Node = null
var _last_interact_prompt := ""


func _ready() -> void:
	add_to_group("player")
	_spawn_pos = global_position
	_spawn_yaw = rotation.y
	# Exclude layer 2 from main world camera so the rifle only renders in the no-clip SubViewport
	camera.cull_mask = 0xFFFFF & ~(1 << 1)
	viewmodel_texture.texture = viewmodel_viewport.get_texture()

	Settings.settings_changed.connect(_apply_settings)
	_apply_settings()

	if not get_tree().paused:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	health_changed.emit(health, Balance.PLAYER_MAX_HEALTH)


func _notification(what: int) -> void:
	if what == NOTIFICATION_PAUSED or what == NOTIFICATION_WM_WINDOW_FOCUS_OUT:
		_trigger_held = false
		_wheel_move_remaining = 0.0


func _apply_settings() -> void:
	if camera:
		camera.fov = Settings.fov
	if viewmodel_cam:
		viewmodel_cam.fov = Settings.fov


func begin_capture() -> void:
	_capture_mode = true
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	camera.rotation.x = deg_to_rad(-6.5)
	set_physics_process(false)


func request_capture_shot() -> void:
	set_physics_process(true)


func is_alive() -> bool:
	return health > 0.0


func take_damage(amount: float) -> void:
	if health <= 0.0 or amount <= 0.0:
		return
	health = maxf(0.0, health - amount)
	RunState.record_player_damage(amount)
	health_changed.emit(health, Balance.PLAYER_MAX_HEALTH)
	damage_taken.emit(amount)
	SoundSynth.play_sfx("damage")
	if Settings.camera_shake:
		_shake_trauma = minf(1.0, _shake_trauma + 0.55)
	if not Input.get_connected_joypads().is_empty():
		Input.start_joy_vibration(0, 0.35, 0.65, 0.18)
	if health <= 0.0:
		RunState.mark_lost()
		died.emit()


func heal(amount: float) -> bool:
	if health <= 0.0 or health >= Balance.PLAYER_MAX_HEALTH or amount <= 0.0:
		return false
	health = minf(Balance.PLAYER_MAX_HEALTH, health + amount)
	health_changed.emit(health, Balance.PLAYER_MAX_HEALTH)
	SoundSynth.play_sfx("medkit")
	return true


func reset_to(pos: Vector3, yaw := 0.0) -> void:
	health = Balance.PLAYER_MAX_HEALTH
	global_position = pos
	rotation = Vector3(0.0, yaw, 0.0)
	_pitch = 0.0
	camera.rotation.x = 0.0
	velocity = Vector3.ZERO
	_wheel_move_remaining = 0.0
	health_changed.emit(health, Balance.PLAYER_MAX_HEALTH)
	if rifle and rifle.has_method("reset_heat"):
		rifle.reset_heat()


func reset_fight() -> void:
	reset_to(_spawn_pos, _spawn_yaw)
	var parent := get_parent()
	if parent and parent.has_method("reset_fortress"):
		parent.reset_fortress()
		return
	for enemy in get_tree().get_nodes_in_group("enemies"):
		if enemy.has_method("respawn"):
			enemy.respawn()
	RunState.reset_run(LevelData.get_encounter_enemy_ids())


func _unhandled_input(event: InputEvent) -> void:
	if _capture_mode or get_tree().paused:
		_trigger_held = false
		return

	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		var sens := Balance.PLAYER_BASE_MOUSE_SENSITIVITY * Settings.sensitivity
		rotate_y(-event.relative.x * sens)
		var max_pitch := deg_to_rad(Balance.PLAYER_MAX_PITCH_DEG)
		_pitch = clampf(_pitch - event.relative.y * sens, -max_pitch, max_pitch)
		camera.rotation.x = _pitch
	elif event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_R:
			var parent := get_parent()
			if not event.shift_pressed and RunState.checkpoint_armed and parent and parent.has_method("retry_from_checkpoint"):
				parent.retry_from_checkpoint()
			else:
				reset_fight()
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			if Input.mouse_mode != Input.MOUSE_MODE_CAPTURED:
				Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
			else:
				_trigger_held = true
		else:
			_trigger_held = false
	elif event is InputEventMouseButton and event.pressed and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		if event.button_index == MOUSE_BUTTON_WHEEL_UP or event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			_wheel_move_direction = -1.0 if event.button_index == MOUSE_BUTTON_WHEEL_UP else 1.0
			_wheel_move_remaining = Balance.PLAYER_WHEEL_MOVE_HOLD_SECONDS
			get_viewport().set_input_as_handled()

	if event.is_action_pressed("interact"):
		interact_requested.emit()
		if _focused_interactable and is_instance_valid(_focused_interactable) and _focused_interactable.has_method("interact"):
			_focused_interactable.interact()
			_update_interact_focus()


func _physics_process(delta: float) -> void:
	if _capture_mode:
		set_physics_process(false)
		rifle.fire_capture_shot(camera, get_parent())
		return

	if health <= 0.0:
		velocity = Vector3.ZERO
		return

	RunState.tick_run_timer(delta)

	# Gamepad right-stick camera look (Godot-native controller support)
	var look_x := Input.get_joy_axis(0, JOY_AXIS_RIGHT_X)
	var look_y := Input.get_joy_axis(0, JOY_AXIS_RIGHT_Y)
	if absf(look_x) > 0.16 or absf(look_y) > 0.16:
		var gp_speed := Balance.PLAYER_BASE_GAMEPAD_LOOK_SPEED * Settings.sensitivity
		if absf(look_x) > 0.16:
			rotate_y(-look_x * gp_speed * delta)
		if absf(look_y) > 0.16:
			var max_pitch := deg_to_rad(Balance.PLAYER_MAX_PITCH_DEG)
			_pitch = clampf(_pitch - look_y * gp_speed * delta, -max_pitch, max_pitch)
			camera.rotation.x = _pitch

	var input_dir := Input.get_vector("move_left", "move_right", "move_forward", "move_back")
	_wheel_move_remaining = maxf(0.0, _wheel_move_remaining - delta)
	if _wheel_move_remaining > 0.0:
		var opposing_action := "move_back" if _wheel_move_direction < 0.0 else "move_forward"
		input_dir.x = Input.get_axis("move_left", "move_right")
		input_dir.y = _wheel_move_direction * (1.0 - Input.get_action_strength(opposing_action))
	var target_speed := Balance.PLAYER_SPRINT_SPEED if Input.is_action_pressed("sprint") else Balance.PLAYER_WALK_SPEED
	var wish_dir := (transform.basis * Vector3(input_dir.x, 0.0, input_dir.y))
	if wish_dir.length_squared() > 1.0:
		wish_dir = wish_dir.normalized()

	var horiz := Vector3(velocity.x, 0.0, velocity.z)
	if wish_dir.length_squared() > 0.001:
		horiz = horiz.move_toward(wish_dir * target_speed, Balance.PLAYER_ACCELERATION * delta)
	else:
		horiz = horiz.move_toward(Vector3.ZERO, Balance.PLAYER_DECELERATION * delta)

	velocity.x = horiz.x
	velocity.z = horiz.z

	if not is_on_floor():
		velocity.y -= 24.0 * delta
	else:
		velocity.y = 0.0

	move_and_slide()

	if _shake_trauma > 0.0:
		_shake_trauma = maxf(0.0, _shake_trauma - delta * 2.8)
		var mag := _shake_trauma * _shake_trauma * 0.06
		camera.position = Vector3(randf_range(-mag, mag), Balance.PLAYER_EYE_HEIGHT + randf_range(-mag, mag), 0.0)
	else:
		camera.position = Vector3(0.0, Balance.PLAYER_EYE_HEIGHT, 0.0)

	viewmodel_cam.fov = camera.fov
	var fire_action := Input.is_action_pressed("fire") and (Input.mouse_mode == Input.MOUSE_MODE_CAPTURED or not Input.get_connected_joypads().is_empty())
	var fire_input := _trigger_held or fire_action
	if rifle and rifle.has_method("step_weapon"):
		rifle.step_weapon(delta, Vector2(velocity.x, velocity.z).length(), fire_input, camera, get_parent())

	_update_interact_focus()


func _update_interact_focus() -> void:
	var best_node: Node = null
	var best_score := -1.0
	var cam_pos := camera.global_position
	var cam_fwd := -camera.global_transform.basis.z

	for node in get_tree().get_nodes_in_group("interactables"):
		if not (node is Node3D) or not node.has_method("get_interact_prompt"):
			continue
		var prompt: String = str(node.call("get_interact_prompt"))
		if prompt.is_empty():
			continue
		var target_pos := (node as Node3D).global_position + Vector3(0.0, 1.3, 0.0)
		var to_target := target_pos - cam_pos
		var dist := to_target.length()
		if dist > Balance.INTERACT_MAX_RANGE or dist < 0.01:
			continue
		var facing := cam_fwd.dot(to_target / dist)
		if facing < 0.45:
			continue
		var score := facing - (dist / Balance.INTERACT_MAX_RANGE) * 0.35
		if score > best_score:
			best_score = score
			best_node = node

	_focused_interactable = best_node
	var next_prompt := ""
	if best_node and best_node.has_method("get_interact_prompt"):
		next_prompt = str(best_node.call("get_interact_prompt"))
	if next_prompt != _last_interact_prompt:
		_last_interact_prompt = next_prompt
		interact_prompt_changed.emit(next_prompt)
