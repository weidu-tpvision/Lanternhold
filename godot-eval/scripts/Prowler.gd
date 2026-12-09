extends CharacterBody3D
## Hub Prowler enemy using Godot's built-in NavigationAgent3D (3D NavMesh)
## and matching Lanternhold's balance.ts Prowler state machine and signals.

signal damaged(remaining_hp: float, max_hp: float)
signal defeated
signal melee_hit_player(damage: float)

enum State { PATROL, CHASE, WINDUP, RECOVERY, DEFEATED }

const MAX_HEALTH := 75.0
const CHASE_SPEED := 4.5
const PATROL_SPEED := 2.2
const DETECT_RANGE := 13.0
const ATTACK_RANGE := 2.15
const ATTACK_REACH_MARGIN := 0.45
const MELEE_CHECK_HEIGHT := 1.15
const WINDUP_SECONDS := 0.8
const RECOVERY_SECONDS := 0.7
const DAMAGE := 15.0
const DEFEAT_FLIP_SECONDS := 0.45

const PATROL_POINTS := [
	Vector3(0.0, 0.0, 0.5),
	Vector3(-2.4, 0.0, -1.6),
	Vector3(2.4, 0.0, -1.6),
]

@onready var nav_agent: NavigationAgent3D = $NavigationAgent3D
@onready var col_shape: CollisionShape3D = $CollisionShape3D

var state: State = State.PATROL
var health := MAX_HEALTH

var _spawn_pos := Vector3(0.0, 0.0, 0.5)
var _patrol_idx := 0
var _state_timer := 0.0
var _hit_flash_timer := 0.0
var _defeat_timer := 0.0
var _path_timer := 0.0
var _anim_time := 0.0

var _visual_root: Node3D
var _arms_group: Node3D
var _body_mat: StandardMaterial3D
var _eye_mat: StandardMaterial3D
var _player: CharacterBody3D
var _sfx: Node


func _ready() -> void:
	_spawn_pos = global_position
	_player = get_node_or_null("../Player")
	_sfx = get_node_or_null("../SoundSynth")
	_build_mesh()


func pose_for_capture() -> void:
	set_physics_process(false)
	global_position = Vector3(0.0, 0.0, 1.35)
	rotation.y = 0.0
	_arms_group.rotation_degrees.x = -125.0


func respawn() -> void:
	global_position = _spawn_pos
	rotation = Vector3.ZERO
	velocity = Vector3.ZERO
	health = MAX_HEALTH
	state = State.PATROL
	_state_timer = 0.0
	_hit_flash_timer = 0.0
	_defeat_timer = 0.0
	_patrol_idx = 0
	visible = true
	col_shape.disabled = false
	_visual_root.position = Vector3.ZERO
	_visual_root.rotation = Vector3.ZERO
	_visual_root.scale = Vector3.ONE
	_arms_group.rotation = Vector3.ZERO
	_body_mat.emission_enabled = false
	_eye_mat.emission_energy_multiplier = 2.0


func apply_damage(amount: float) -> void:
	if state == State.DEFEATED:
		return
	health = maxf(0.0, health - amount)
	_hit_flash_timer = 0.12
	_body_mat.emission_enabled = true
	_body_mat.emission = Color("#a86be0")
	_body_mat.emission_energy_multiplier = 0.9
	damaged.emit(health, MAX_HEALTH)

	if state == State.PATROL:
		state = State.CHASE
		_path_timer = 0.0

	if health <= 0.0:
		state = State.DEFEATED
		_defeat_timer = 0.0
		_hit_flash_timer = 0.0
		_body_mat.emission_enabled = false
		col_shape.disabled = true
		if _sfx and _sfx.has_method("play_sfx"):
			_sfx.play_sfx("defeat")
		defeated.emit()


func _physics_process(delta: float) -> void:
	if state == State.DEFEATED:
		_defeat_timer += delta
		var progress := clampf(_defeat_timer / DEFEAT_FLIP_SECONDS, 0.0, 1.0)
		_visual_root.rotation.x = progress * TAU
		_visual_root.position.y = sin(progress * PI) * 0.85
		var s := maxf(0.01, 1.0 - maxf(0.0, (progress - 0.65) / 0.35))
		_visual_root.scale = Vector3.ONE * s
		if progress >= 1.0:
			visible = false
		return

	_anim_time += delta
	if _hit_flash_timer > 0.0:
		_hit_flash_timer = maxf(0.0, _hit_flash_timer - delta)
		_body_mat.emission_enabled = _hit_flash_timer > 0.0
		_body_mat.emission_energy_multiplier = 0.9 * (_hit_flash_timer / 0.12)

	if _player == null:
		return

	var to_player := _player.global_position - global_position
	to_player.y = 0.0
	var dist_to_player := to_player.length()
	var player_alive: bool = not _player.has_method("is_alive") or bool(_player.call("is_alive"))

	match state:
		State.PATROL:
			_arms_group.rotation_degrees.x = lerpf(_arms_group.rotation_degrees.x, sin(_anim_time * 4.5) * 18.0, minf(1.0, delta * 10.0))
			if player_alive and dist_to_player <= DETECT_RANGE:
				state = State.CHASE
				_path_timer = 0.0
			else:
				var pt: Vector3 = PATROL_POINTS[_patrol_idx]
				if Vector2(pt.x - global_position.x, pt.z - global_position.z).length() < 0.5:
					_patrol_idx = (_patrol_idx + 1) % PATROL_POINTS.size()
				_move_toward_target(pt, PATROL_SPEED, delta)

		State.CHASE:
			_arms_group.rotation_degrees.x = lerpf(_arms_group.rotation_degrees.x, -40.0 + sin(_anim_time * 8.0) * 24.0, minf(1.0, delta * 12.0))
			if not player_alive:
				state = State.PATROL
			elif dist_to_player <= ATTACK_RANGE and _has_clear_melee_path():
				state = State.WINDUP
				_state_timer = WINDUP_SECONDS
				velocity = Vector3.ZERO
				if _sfx and _sfx.has_method("play_sfx"):
					_sfx.play_sfx("windup")
			else:
				_move_toward_target(_player.global_position, CHASE_SPEED, delta)

		State.WINDUP:
			_face_position(_player.global_position, delta, 10.0)
			_state_timer -= delta
			var t := 1.0 - clampf(_state_timer / WINDUP_SECONDS, 0.0, 1.0)
			_arms_group.rotation_degrees.x = lerpf(-35.0, -145.0, t)
			_eye_mat.emission_energy_multiplier = 2.0 + t * 3.0
			if _state_timer <= 0.0:
				if player_alive and dist_to_player <= ATTACK_RANGE + ATTACK_REACH_MARGIN and _has_clear_melee_path():
					melee_hit_player.emit(DAMAGE)
				state = State.RECOVERY
				_state_timer = RECOVERY_SECONDS
				_eye_mat.emission_energy_multiplier = 2.0

		State.RECOVERY:
			_state_timer -= delta
			_arms_group.rotation_degrees.x = lerpf(_arms_group.rotation_degrees.x, 25.0, minf(1.0, delta * 12.0))
			if _state_timer <= 0.0:
				state = State.CHASE if player_alive else State.PATROL

	if not is_on_floor():
		velocity.y -= 24.0 * delta
	else:
		velocity.y = 0.0
	move_and_slide()


func _has_clear_melee_path() -> bool:
	var chest_offset := Vector3.UP * MELEE_CHECK_HEIGHT
	var query := PhysicsRayQueryParameters3D.create(
		global_position + chest_offset,
		_player.global_position + chest_offset,
		collision_mask,
		[get_rid(), _player.get_rid()]
	)
	return get_world_3d().direct_space_state.intersect_ray(query).is_empty()


func _move_toward_target(target_pos: Vector3, speed: float, delta: float) -> void:
	_path_timer -= delta
	if _path_timer <= 0.0:
		nav_agent.target_position = target_pos
		_path_timer = 0.2

	var next_pos := nav_agent.get_next_path_position()
	var dir := next_pos - global_position
	dir.y = 0.0
	if dir.length_squared() < 0.01:
		dir = target_pos - global_position
		dir.y = 0.0

	if dir.length_squared() > 0.01:
		dir = dir.normalized()
		velocity.x = dir.x * speed
		velocity.z = dir.z * speed
		_face_position(global_position + dir, delta, 9.0)
	else:
		velocity.x = 0.0
		velocity.z = 0.0


func _face_position(target_pos: Vector3, delta: float, turn_rate: float) -> void:
	var dx := target_pos.x - global_position.x
	var dz := target_pos.z - global_position.z
	if dx * dx + dz * dz < 1e-4:
		return
	var desired := atan2(dx, dz)
	rotation.y = lerp_angle(rotation.y, desired, minf(1.0, turn_rate * delta))


func _build_mesh() -> void:
	_visual_root = Node3D.new()
	add_child(_visual_root)

	_body_mat = StandardMaterial3D.new()
	_body_mat.albedo_color = Color("#5d3987")
	_body_mat.roughness = 0.65
	_body_mat.metallic = 0.1

	var dark_purple := StandardMaterial3D.new()
	dark_purple.albedo_color = Color("#3a2259")
	dark_purple.roughness = 0.72

	var horn_mat := StandardMaterial3D.new()
	horn_mat.albedo_color = Color("#e8c04d")
	horn_mat.roughness = 0.4
	horn_mat.metallic = 0.25

	_eye_mat = StandardMaterial3D.new()
	_eye_mat.albedo_color = Color("#fff3bd")
	_eye_mat.emission_enabled = true
	_eye_mat.emission = Color("#ffe57a")
	_eye_mat.emission_energy_multiplier = 2.0

	# Stubby legs
	_add_part(_visual_root, Vector3(-0.22, 0.26, 0.0), Vector3(0.28, 0.52, 0.32), dark_purple)
	_add_part(_visual_root, Vector3(0.22, 0.26, 0.0), Vector3(0.28, 0.52, 0.32), dark_purple)
	# Belt trim & chunky torso
	_add_part(_visual_root, Vector3(0.0, 0.56, 0.0), Vector3(0.92, 0.14, 0.62), dark_purple)
	_add_part(_visual_root, Vector3(0.0, 0.96, 0.0), Vector3(0.86, 0.68, 0.56), _body_mat)
	# Head + glowing eyes
	_add_part(_visual_root, Vector3(0.0, 1.48, 0.02), Vector3(0.68, 0.44, 0.50), _body_mat)
	_add_part(_visual_root, Vector3(-0.15, 1.50, 0.27), Vector3(0.16, 0.10, 0.04), _eye_mat, false)
	_add_part(_visual_root, Vector3(0.15, 1.50, 0.27), Vector3(0.16, 0.10, 0.04), _eye_mat, false)

	# Curved gold horns
	for side in [-1.0, 1.0]:
		var horn := MeshInstance3D.new()
		var cone := CylinderMesh.new()
		cone.top_radius = 0.02
		cone.bottom_radius = 0.09
		cone.height = 0.42
		cone.radial_segments = 6
		horn.mesh = cone
		horn.material_override = horn_mat
		horn.position = Vector3(side * 0.38, 1.78, 0.02)
		horn.rotation_degrees.z = side * -28.0
		horn.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		_visual_root.add_child(horn)

	# Articulated arms pivot at shoulder height
	_arms_group = Node3D.new()
	_arms_group.position = Vector3(0.0, 1.18, 0.0)
	_visual_root.add_child(_arms_group)
	for side in [-1.0, 1.0]:
		_add_part(_arms_group, Vector3(side * 0.60, -0.18, 0.08), Vector3(0.24, 0.56, 0.26), _body_mat)
		_add_part(_arms_group, Vector3(side * 0.60, -0.46, 0.16), Vector3(0.28, 0.26, 0.30), dark_purple)


func _add_part(parent: Node3D, pos: Vector3, sz: Vector3, mat: Material, cast_shadow := true) -> void:
	var inst := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = sz
	inst.mesh = box
	inst.material_override = mat
	inst.position = pos
	inst.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast_shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(inst)
