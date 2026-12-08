extends CharacterBody3D
## First-person controller with Lanternhold's balance.ts movement, health,
## and Lantern Rifle firing (Left Click or Space).

signal health_changed(hp: float, max_hp: float)
signal damage_taken

@export var walk_speed := 6.0
@export var sprint_speed := 9.0
@export var acceleration := 55.0
@export var deceleration := 65.0
@export var mouse_sensitivity := 0.0022
@export var max_pitch_deg := 82.0

const MAX_HEALTH := 100.0

@onready var camera: Camera3D = $Camera3D
@onready var viewmodel_cam: Camera3D = get_node("../ViewmodelLayer/SubViewportContainer/SubViewport/ViewmodelCamera")
@onready var rifle: Node3D = get_node("../ViewmodelLayer/SubViewportContainer/SubViewport/ViewmodelCamera/LanternRifle")
@onready var prowler: Node3D = get_node("../Prowler")
@onready var sfx: Node = get_node("../SoundSynth")

var health := MAX_HEALTH

var _pitch := 0.0
var _capture_mode := false
var _capture_shot_fired := false
var _capture_frames := 0
var _trigger_held := false
var _spawn_pos := Vector3(0.0, 0.0, 5.6)


func _ready() -> void:
	_spawn_pos = global_position
	# Exclude layer 2 from main world camera so the rifle only renders in the no-clip SubViewport
	camera.cull_mask = 0xFFFFF & ~(1 << 1)

	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--capture"):
			_capture_mode = true

	if prowler and prowler.has_signal("melee_hit_player"):
		prowler.melee_hit_player.connect(_on_prowler_melee_hit)

	if not _capture_mode:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	health_changed.emit(health, MAX_HEALTH)


func is_alive() -> bool:
	return health > 0.0


func reset_fight() -> void:
	health = MAX_HEALTH
	global_position = _spawn_pos
	rotation = Vector3.ZERO
	_pitch = 0.0
	camera.rotation.x = 0.0
	velocity = Vector3.ZERO
	health_changed.emit(health, MAX_HEALTH)
	if rifle and rifle.has_method("reset_heat"):
		rifle.reset_heat()
	if prowler and prowler.has_method("respawn"):
		prowler.respawn()


func _on_prowler_melee_hit(amount: float) -> void:
	if health <= 0.0:
		return
	health = maxf(0.0, health - amount)
	health_changed.emit(health, MAX_HEALTH)
	damage_taken.emit()
	if sfx and sfx.has_method("play_sfx"):
		sfx.play_sfx("damage")


func _unhandled_input(event: InputEvent) -> void:
	if _capture_mode:
		return

	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		rotate_y(-event.relative.x * mouse_sensitivity)
		_pitch = clampf(_pitch - event.relative.y * mouse_sensitivity, deg_to_rad(-max_pitch_deg), deg_to_rad(max_pitch_deg))
		camera.rotation.x = _pitch
	elif event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_ESCAPE:
			Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
			_trigger_held = false
		elif event.keycode == KEY_R:
			reset_fight()
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			if Input.mouse_mode != Input.MOUSE_MODE_CAPTURED:
				Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
			else:
				_trigger_held = true
		else:
			_trigger_held = false


func _physics_process(delta: float) -> void:
	if _capture_mode:
		_capture_frames += 1
		# Aim slightly down at the Prowler chest and fire one shot right before the capture frame
		camera.rotation.x = deg_to_rad(-6.5)
		var fire_now := (not _capture_shot_fired) and (_capture_frames >= 146)
		if fire_now:
			_capture_shot_fired = true
		if rifle and rifle.has_method("step_weapon"):
			rifle.step_weapon(delta, 0.0, fire_now, camera, get_parent(), sfx)
		if viewmodel_cam:
			viewmodel_cam.fov = camera.fov
		return

	if health <= 0.0:
		velocity = Vector3.ZERO
		return

	var input_dir := Vector2.ZERO
	if Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP):
		input_dir.y -= 1.0
	if Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN):
		input_dir.y += 1.0
	if Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT):
		input_dir.x -= 1.0
	if Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT):
		input_dir.x += 1.0

	var target_speed := sprint_speed if Input.is_key_pressed(KEY_SHIFT) else walk_speed
	var wish_dir := (transform.basis * Vector3(input_dir.x, 0.0, input_dir.y)).normalized()

	var horiz := Vector3(velocity.x, 0.0, velocity.z)
	if wish_dir.length_squared() > 0.001:
		horiz = horiz.move_toward(wish_dir * target_speed, acceleration * delta)
	else:
		horiz = horiz.move_toward(Vector3.ZERO, deceleration * delta)

	velocity.x = horiz.x
	velocity.z = horiz.z

	if not is_on_floor():
		velocity.y -= 24.0 * delta
	else:
		velocity.y = 0.0

	move_and_slide()

	var fire_input := _trigger_held or (Input.mouse_mode == Input.MOUSE_MODE_CAPTURED and Input.is_key_pressed(KEY_SPACE))
	if rifle and rifle.has_method("step_weapon"):
		rifle.step_weapon(delta, Vector2(velocity.x, velocity.z).length(), fire_input, camera, get_parent(), sfx)
	if viewmodel_cam:
		viewmodel_cam.fov = camera.fov
