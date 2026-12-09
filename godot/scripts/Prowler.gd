extends CharacterBody3D
## Reusable Prowler enemy using Godot's NavigationAgent3D (3D NavMesh),
## 3D spatialized audio (SoundSynth.play_sfx_3d), Balance constants, and RunState integration.

signal damaged(remaining_hp: float, max_hp: float)
signal defeated(enemy_id: String)
signal melee_hit_player(damage: float)

enum State { DORMANT, PATROL, CHASE, WINDUP, RECOVERY, DEFEATED }

const MELEE_CHECK_HEIGHT := 1.15

@export var enemy_id := "hub-p1"
@export var encounter_id := "hub"
@export var zone_bounds: Dictionary = {}
@export var spawn_on_escape := false
@export var patrol_points: Array[Vector3] = [
	Vector3(0.0, 0.0, 0.5),
	Vector3(-2.4, 0.0, -1.6),
	Vector3(2.4, 0.0, -1.6),
]

@onready var nav_agent: NavigationAgent3D = $NavigationAgent3D
@onready var col_shape: CollisionShape3D = $CollisionShape3D

var state: State = State.PATROL
var health: float = Balance.PROWLER_MAX_HEALTH

var _spawn_pos := Vector3.ZERO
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


func _ready() -> void:
	add_to_group("enemies")
	_spawn_pos = global_position
	_build_mesh()
	if spawn_on_escape:
		set_dormant()


func set_dormant() -> void:
	state = State.DORMANT
	visible = false
	col_shape.set_deferred("disabled", true)
	velocity = Vector3.ZERO


func activate_from_dormant() -> void:
	if state != State.DORMANT:
		return
	respawn()
	SoundSynth.play_sfx_3d("windup", global_position + Vector3.UP)


func pose_for_capture() -> void:
	set_physics_process(false)
	global_position = Vector3(0.0, 0.0, 1.35)
	rotation.y = 0.0
	_arms_group.rotation_degrees.x = -125.0


func respawn() -> void:
	global_position = _spawn_pos
	rotation = Vector3.ZERO
	velocity = Vector3.ZERO
	health = Balance.PROWLER_MAX_HEALTH
	state = State.DORMANT if spawn_on_escape and not RunState.mara_freed else State.PATROL
	_state_timer = 0.0
	_hit_flash_timer = 0.0
	_defeat_timer = 0.0
	_patrol_idx = 0
	var active := state != State.DORMANT
	visible = active
	col_shape.set_deferred("disabled", not active)
	_visual_root.position = Vector3.ZERO
	_visual_root.rotation = Vector3.ZERO
	_visual_root.scale = Vector3.ONE
	_arms_group.rotation = Vector3.ZERO
	_body_mat.emission_enabled = false
	_eye_mat.emission_energy_multiplier = 2.0


func apply_damage(amount: float) -> void:
	if state == State.DEFEATED or state == State.DORMANT:
		return
	health = maxf(0.0, health - amount)
	_hit_flash_timer = 0.12
	_body_mat.emission_enabled = true
	_body_mat.emission = Color("#a86be0")
	_body_mat.emission_energy_multiplier = 0.9
	damaged.emit(health, Balance.PROWLER_MAX_HEALTH)

	if state == State.PATROL:
		state = State.CHASE
		_path_timer = 0.0

	if health <= 0.0:
		state = State.DEFEATED
		_defeat_timer = 0.0
		_hit_flash_timer = 0.0
		_body_mat.emission_enabled = false
		col_shape.disabled = true
		DefeatBurst.spawn(get_parent(), global_position + Vector3.UP, Color("#d08cff"), 24)
		SoundSynth.play_sfx_3d("defeat", global_position + Vector3.UP)
		RunState.record_enemy_defeated(encounter_id, enemy_id, Balance.PROWLER_STARS)
		defeated.emit(enemy_id)


func _get_player() -> CharacterBody3D:
	if _player == null or not is_instance_valid(_player):
		var players := get_tree().get_nodes_in_group("player")
		if not players.is_empty() and players[0] is CharacterBody3D:
			_player = players[0]
	return _player


func _is_player_in_detect_zone(player_pos: Vector3) -> bool:
	if zone_bounds.is_empty():
		return true
	var pad := 3.0
	return (
		player_pos.x >= float(zone_bounds["min_x"]) - pad
		and player_pos.x <= float(zone_bounds["max_x"]) + pad
		and player_pos.z >= float(zone_bounds["min_z"]) - pad
		and player_pos.z <= float(zone_bounds["max_z"]) + pad
	)


func _physics_process(delta: float) -> void:
	if state == State.DORMANT:
		return

	if state == State.DEFEATED:
		_defeat_timer += delta
		var progress := clampf(_defeat_timer / Balance.ENEMY_DEFEAT_FLIP_SECONDS, 0.0, 1.0)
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

	var player := _get_player()
	if player == null:
		return

	var to_player := player.global_position - global_position
	to_player.y = 0.0
	var dist_to_player := to_player.length()
	var player_alive: bool = not player.has_method("is_alive") or bool(player.call("is_alive"))

	match state:
		State.PATROL:
			_arms_group.rotation_degrees.x = lerpf(_arms_group.rotation_degrees.x, sin(_anim_time * 4.5) * 18.0, minf(1.0, delta * 10.0))
			if player_alive and dist_to_player <= Balance.PROWLER_DETECT_RANGE and _is_player_in_detect_zone(player.global_position):
				state = State.CHASE
				_path_timer = 0.0
			elif not patrol_points.is_empty():
				var pt: Vector3 = patrol_points[_patrol_idx % patrol_points.size()]
				if Vector2(pt.x - global_position.x, pt.z - global_position.z).length() < 0.5:
					_patrol_idx = (_patrol_idx + 1) % patrol_points.size()
				_move_toward_target(pt, Balance.PROWLER_PATROL_SPEED, delta)

		State.CHASE:
			_arms_group.rotation_degrees.x = lerpf(_arms_group.rotation_degrees.x, -40.0 + sin(_anim_time * 8.0) * 24.0, minf(1.0, delta * 12.0))
			if not player_alive:
				state = State.PATROL
			elif dist_to_player <= Balance.PROWLER_ATTACK_RANGE and _has_clear_melee_path(player):
				state = State.WINDUP
				_state_timer = Balance.PROWLER_WINDUP_SECONDS
				velocity = Vector3.ZERO
				SoundSynth.play_sfx_3d("windup", global_position + Vector3.UP)
			else:
				_move_toward_target(player.global_position, Balance.PROWLER_CHASE_SPEED, delta)

		State.WINDUP:
			_face_position(player.global_position, delta, 10.0)
			_state_timer -= delta
			var t := 1.0 - clampf(_state_timer / Balance.PROWLER_WINDUP_SECONDS, 0.0, 1.0)
			_arms_group.rotation_degrees.x = lerpf(-35.0, -145.0, t)
			_eye_mat.emission_energy_multiplier = 2.0 + t * 3.0
			if _state_timer <= 0.0:
				if player_alive and dist_to_player <= Balance.PROWLER_ATTACK_RANGE + Balance.PROWLER_ATTACK_REACH_MARGIN and _has_clear_melee_path(player):
					melee_hit_player.emit(Balance.PROWLER_DAMAGE)
					if player.has_method("take_damage"):
						player.take_damage(Balance.PROWLER_DAMAGE)
				state = State.RECOVERY
				_state_timer = Balance.PROWLER_RECOVERY_SECONDS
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


func _has_clear_melee_path(player: CharacterBody3D) -> bool:
	var chest_offset := Vector3.UP * MELEE_CHECK_HEIGHT
	var query := PhysicsRayQueryParameters3D.create(
		global_position + chest_offset,
		player.global_position + chest_offset,
		collision_mask,
		[get_rid(), player.get_rid()]
	)
	return get_world_3d().direct_space_state.intersect_ray(query).is_empty()


func _move_toward_target(target_pos: Vector3, speed: float, delta: float) -> void:
	_path_timer -= delta
	if _path_timer <= 0.0:
		nav_agent.target_position = target_pos
		_path_timer = Balance.ENEMY_PATH_REFRESH_SECONDS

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
