class_name Spitter
extends CharacterBody3D
## Ranged crystalline sentry enemy with charge-ring telegraph, clear-LOS check,
## SpitterOrb projectile firing, NavigationAgent3D movement, and blood-free flip defeat.

signal damaged(remaining_hp: float, max_hp: float)
signal defeated(enemy_id: String)

enum State { DORMANT, PATROL, ENGAGE, WINDUP, RECOVERY, DEFEATED }

@export var enemy_id := "forge-s1"
@export var encounter_id := "forge"
@export var patrol_points: Array[Vector3] = []
@export var zone_bounds: Dictionary = {}
@export var spawn_on_escape := false

var state: State = State.PATROL
var health: float = Balance.SPITTER_MAX_HEALTH

var _nav_agent: NavigationAgent3D
var _col_shape: CollisionShape3D
var _spawn_pos := Vector3.ZERO
var _patrol_idx := 0
var _state_timer := 0.0
var _hit_flash_timer := 0.0
var _defeat_timer := 0.0
var _path_timer := 0.0
var _anim_time := 0.0

var _visual_root: Node3D
var _charge_ring: MeshInstance3D
var _body_mat: StandardMaterial3D
var _ring_mat: StandardMaterial3D
var _player: CharacterBody3D


func _ready() -> void:
	add_to_group("enemies")
	_spawn_pos = global_position
	_setup_nodes()
	_build_mesh()
	if spawn_on_escape:
		set_dormant()


func _setup_nodes() -> void:
	_col_shape = CollisionShape3D.new()
	var cyl := CylinderShape3D.new()
	cyl.radius = Balance.SPITTER_HURTBOX_RADIUS
	cyl.height = Balance.SPITTER_HURTBOX_HEIGHT
	_col_shape.shape = cyl
	_col_shape.position.y = Balance.SPITTER_HURTBOX_HEIGHT * 0.5
	add_child(_col_shape)

	_nav_agent = NavigationAgent3D.new()
	_nav_agent.path_desired_distance = 0.4
	_nav_agent.target_desired_distance = 0.6
	add_child(_nav_agent)


func set_dormant() -> void:
	state = State.DORMANT
	visible = false
	_col_shape.set_deferred("disabled", true)
	velocity = Vector3.ZERO


func activate_from_dormant() -> void:
	if state != State.DORMANT:
		return
	respawn()
	SoundSynth.play_sfx_3d("windup", global_position + Vector3.UP)


func respawn() -> void:
	global_position = _spawn_pos
	rotation = Vector3.ZERO
	velocity = Vector3.ZERO
	health = Balance.SPITTER_MAX_HEALTH
	state = State.DORMANT if spawn_on_escape and not RunState.mara_freed else State.PATROL
	_state_timer = 0.0
	_hit_flash_timer = 0.0
	_defeat_timer = 0.0
	_patrol_idx = 0
	var active := state != State.DORMANT
	visible = active
	_col_shape.set_deferred("disabled", not active)
	if _visual_root:
		_visual_root.position = Vector3.ZERO
		_visual_root.rotation = Vector3.ZERO
		_visual_root.scale = Vector3.ONE
	if _body_mat:
		_body_mat.emission_enabled = false
	if _charge_ring:
		_charge_ring.visible = false


func apply_damage(amount: float) -> void:
	if state == State.DEFEATED or state == State.DORMANT:
		return
	health = maxf(0.0, health - amount)
	_hit_flash_timer = 0.12
	_body_mat.emission_enabled = true
	_body_mat.emission = Color("#59ffd6")
	_body_mat.emission_energy_multiplier = 1.1
	damaged.emit(health, Balance.SPITTER_MAX_HEALTH)

	if state == State.PATROL:
		state = State.ENGAGE
		_path_timer = 0.0

	if health <= 0.0:
		state = State.DEFEATED
		_defeat_timer = 0.0
		_hit_flash_timer = 0.0
		_body_mat.emission_enabled = false
		_charge_ring.visible = false
		_col_shape.set_deferred("disabled", true)
		DefeatBurst.spawn(get_parent(), global_position + Vector3.UP * 1.1, Color("#34f5c5"), 26)
		SoundSynth.play_sfx_3d("defeat", global_position + Vector3.UP)
		RunState.record_enemy_defeated(encounter_id, enemy_id, Balance.SPITTER_STARS)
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
	var pad := 3.5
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
		_body_mat.emission_energy_multiplier = 1.1 * (_hit_flash_timer / 0.12)

	var player := _get_player()
	if player == null:
		return

	var to_player := player.global_position - global_position
	to_player.y = 0.0
	var dist := to_player.length()
	var player_alive: bool = not player.has_method("is_alive") or bool(player.call("is_alive"))
	var has_los := player_alive and dist <= Balance.SPITTER_DETECT_RANGE and _has_clear_los(player)

	match state:
		State.PATROL:
			_charge_ring.visible = false
			if has_los and _is_player_in_detect_zone(player.global_position):
				state = State.ENGAGE
				_path_timer = 0.0
			elif not patrol_points.is_empty():
				var pt: Vector3 = patrol_points[_patrol_idx % patrol_points.size()]
				if Vector2(pt.x - global_position.x, pt.z - global_position.z).length() < 0.5:
					_patrol_idx = (_patrol_idx + 1) % patrol_points.size()
				_move_toward_target(pt, Balance.SPITTER_PATROL_SPEED, delta)

		State.ENGAGE:
			_charge_ring.visible = false
			if not player_alive:
				state = State.PATROL
			elif has_los and dist <= Balance.SPITTER_PREFERRED_FIRE_RANGE:
				state = State.WINDUP
				_state_timer = Balance.SPITTER_WINDUP_SECONDS
				velocity = Vector3.ZERO
				SoundSynth.play_sfx_3d("windup", global_position + Vector3.UP * 1.4)
			else:
				_move_toward_target(player.global_position, Balance.SPITTER_MOVE_SPEED, delta)

		State.WINDUP:
			_face_position(player.global_position, delta, 10.0)
			_state_timer -= delta
			var t := 1.0 - clampf(_state_timer / Balance.SPITTER_WINDUP_SECONDS, 0.0, 1.0)
			_charge_ring.visible = true
			var ring_scale := lerpf(0.45, 1.25, t)
			_charge_ring.scale = Vector3.ONE * ring_scale
			_charge_ring.rotation.z += delta * 6.0
			var near_release := _state_timer <= Balance.SPITTER_RELEASE_CUE_SECONDS
			_ring_mat.emission = Color("#fff28c") if near_release else Color("#34f5c5")
			_ring_mat.emission_energy_multiplier = 5.5 if near_release else (2.0 + t * 2.0)

			if _state_timer <= 0.0:
				_charge_ring.visible = false
				if player_alive and _has_clear_los(player):
					_fire_orb(player)
				state = State.RECOVERY
				_state_timer = Balance.SPITTER_RECOVERY_SECONDS

		State.RECOVERY:
			_charge_ring.visible = false
			_state_timer -= delta
			if _state_timer <= 0.0:
				state = State.ENGAGE if player_alive else State.PATROL

	if not is_on_floor():
		velocity.y -= 24.0 * delta
	else:
		velocity.y = 0.0
	move_and_slide()


func _fire_orb(player: CharacterBody3D) -> void:
	var spawn_pos := global_position + Vector3(0.0, 1.35, 0.0) + (transform.basis.z * 0.55)
	var target_pos := player.global_position + Vector3(0.0, 1.25, 0.0)
	var dir := (target_pos - spawn_pos).normalized()
	var orb := SpitterOrb.new()
	orb.velocity = dir * Balance.SPITTER_ORB_SPEED
	get_parent().add_child(orb)
	orb.global_position = spawn_pos
	SoundSynth.play_sfx_3d("fire", spawn_pos)


func _has_clear_los(player: CharacterBody3D) -> bool:
	var origin := global_position + Vector3(0.0, 1.35, 0.0)
	var target := player.global_position + Vector3(0.0, 1.25, 0.0)
	var query := PhysicsRayQueryParameters3D.create(origin, target, collision_mask, [get_rid(), player.get_rid()])
	return get_world_3d().direct_space_state.intersect_ray(query).is_empty()


func _move_toward_target(target_pos: Vector3, speed: float, delta: float) -> void:
	_path_timer -= delta
	if _path_timer <= 0.0:
		_nav_agent.target_position = target_pos
		_path_timer = Balance.ENEMY_PATH_REFRESH_SECONDS

	var next_pos := _nav_agent.get_next_path_position()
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
	rotation.y = lerp_angle(rotation.y, atan2(dx, dz), minf(1.0, turn_rate * delta))


func _build_mesh() -> void:
	_visual_root = Node3D.new()
	add_child(_visual_root)

	_body_mat = StandardMaterial3D.new()
	_body_mat.albedo_color = Color("#1e7d74")
	_body_mat.roughness = 0.45
	_body_mat.metallic = 0.18

	var dark_teal := StandardMaterial3D.new()
	dark_teal.albedo_color = Color("#114a47")
	dark_teal.roughness = 0.65

	var eye_mat := StandardMaterial3D.new()
	eye_mat.albedo_color = Color("#b8fff0")
	eye_mat.emission_enabled = true
	eye_mat.emission = Color("#34f5c5")
	eye_mat.emission_energy_multiplier = 2.6

	# Tapered hovering robe/pedestal body
	var body := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.34
	cyl.bottom_radius = 0.22
	cyl.height = 1.1
	cyl.radial_segments = 6
	body.mesh = cyl
	body.material_override = _body_mat
	body.position.y = 0.72
	_visual_root.add_child(body)

	# Shoulder mantle
	var mantle := MeshInstance3D.new()
	var mb := BoxMesh.new()
	mb.size = Vector3(0.92, 0.26, 0.48)
	mantle.mesh = mb
	mantle.material_override = dark_teal
	mantle.position.y = 1.24
	_visual_root.add_child(mantle)

	# Glowing crystalline head
	var head := MeshInstance3D.new()
	var oct := SphereMesh.new()
	oct.radius = 0.30
	oct.height = 0.62
	oct.radial_segments = 4
	oct.rings = 1
	head.mesh = oct
	head.material_override = eye_mat
	head.position.y = 1.62
	_visual_root.add_child(head)

	# Expanding charge-ring telegraph in front of chest
	_ring_mat = StandardMaterial3D.new()
	_ring_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_ring_mat.albedo_color = Color("#9dffea")
	_ring_mat.emission_enabled = true
	_ring_mat.emission = Color("#34f5c5")
	_ring_mat.emission_energy_multiplier = 3.0

	_charge_ring = MeshInstance3D.new()
	var torus := TorusMesh.new()
	torus.inner_radius = 0.32
	torus.outer_radius = 0.42
	torus.rings = 12
	torus.ring_segments = 6
	_charge_ring.mesh = torus
	_charge_ring.material_override = _ring_mat
	_charge_ring.position = Vector3(0.0, 1.35, 0.48)
	_charge_ring.rotation_degrees.x = 90.0
	_charge_ring.visible = false
	_visual_root.add_child(_charge_ring)
