class_name VaultGuardian
extends CharacterBody3D
## Armored Vault Boss with lit floor charge-path telegraph, wall/pillar crash stun,
## and a dedicated Area3D Back Crystal Weak-Point (2.2x damage + gold hit chime).

signal damaged(remaining_hp: float, max_hp: float)
signal defeated(enemy_id: String)

enum State { PATROL, CHASE, WINDUP, CHARGE, STUNNED, RECOVERY, DEFEATED }

@export var enemy_id := "vault-guardian"
@export var encounter_id := "vault"
@export var patrol_points: Array[Vector3] = [Vector3(-3.2, 0.0, -19.2), Vector3(3.2, 0.0, -19.2)]
@export var zone_bounds: Dictionary = {}

var state: State = State.PATROL
var health: float = Balance.GUARDIAN_MAX_HEALTH

var _nav_agent: NavigationAgent3D
var _col_shape: CollisionShape3D
var _weak_point_area: Area3D
var _spawn_pos := Vector3.ZERO
var _patrol_idx := 0
var _state_timer := 0.0
var _hit_flash_timer := 0.0
var _defeat_timer := 0.0
var _path_timer := 0.0
var _anim_time := 0.0
var _charge_dir := Vector3.FORWARD
var _charge_dist_remaining := 0.0

var _visual_root: Node3D
var _arms_group: Node3D
var _telegraph_strip: MeshInstance3D
var _body_mat: StandardMaterial3D
var _crystal_mat: StandardMaterial3D
var _player: CharacterBody3D


func _ready() -> void:
	add_to_group("enemies")
	_spawn_pos = global_position
	_setup_nodes()
	_build_mesh()


func _setup_nodes() -> void:
	_col_shape = CollisionShape3D.new()
	var cyl := CylinderShape3D.new()
	cyl.radius = 0.88
	cyl.height = 2.35
	_col_shape.shape = cyl
	_col_shape.position.y = 1.18
	add_child(_col_shape)

	_nav_agent = NavigationAgent3D.new()
	_nav_agent.path_desired_distance = 0.5
	_nav_agent.target_desired_distance = 0.8
	add_child(_nav_agent)

	# Dedicated Area3D weak-point on the Guardian's back (hitscan checks Areas too!)
	_weak_point_area = Area3D.new()
	_weak_point_area.name = "WeakPointArea"
	_weak_point_area.position = Vector3(0.0, 1.38, -0.78)
	_weak_point_area.set_meta("guardian_weak_point", self)
	var wp_col := CollisionShape3D.new()
	var wp_shape := SphereShape3D.new()
	wp_shape.radius = 0.56
	wp_col.shape = wp_shape
	_weak_point_area.add_child(wp_col)
	add_child(_weak_point_area)


func respawn() -> void:
	global_position = _spawn_pos
	rotation = Vector3.ZERO
	velocity = Vector3.ZERO
	health = Balance.GUARDIAN_MAX_HEALTH
	state = State.PATROL
	_state_timer = 0.0
	_hit_flash_timer = 0.0
	_defeat_timer = 0.0
	_patrol_idx = 0
	visible = true
	_col_shape.set_deferred("disabled", false)
	_weak_point_area.set_deferred("monitorable", true)
	if _visual_root:
		_visual_root.position = Vector3.ZERO
		_visual_root.rotation = Vector3.ZERO
		_visual_root.scale = Vector3.ONE * Balance.GUARDIAN_SCALE
	if _telegraph_strip:
		_telegraph_strip.visible = false
	if _body_mat:
		_body_mat.emission_enabled = false


func apply_damage(amount: float) -> void:
	_apply_scaled_damage(amount * Balance.GUARDIAN_ARMOR_DAMAGE_SCALE, false)


func apply_weak_point_damage(amount: float) -> void:
	RunState.record_weak_point_hit()
	_apply_scaled_damage(amount * Balance.GUARDIAN_WEAK_POINT_DAMAGE_SCALE, true)


func _apply_scaled_damage(final_amount: float, is_weak_point: bool) -> void:
	if state == State.DEFEATED:
		return
	# Must step inside the Vault to damage the Guardian
	var player := _get_player()
	if player and player.global_position.z > -11.8:
		return

	health = maxf(0.0, health - final_amount)
	_hit_flash_timer = 0.14
	_body_mat.emission_enabled = true
	_body_mat.emission = Color("#ffd559") if is_weak_point else Color("#8f6be0")
	_body_mat.emission_energy_multiplier = 1.6 if is_weak_point else 0.7
	damaged.emit(health, Balance.GUARDIAN_MAX_HEALTH)

	if state == State.PATROL:
		state = State.CHASE

	if health <= 0.0:
		state = State.DEFEATED
		_defeat_timer = 0.0
		_hit_flash_timer = 0.0
		_telegraph_strip.visible = false
		_body_mat.emission_enabled = false
		_col_shape.set_deferred("disabled", true)
		_weak_point_area.set_deferred("monitorable", false)
		DefeatBurst.spawn(get_parent(), global_position + Vector3.UP * 1.4, Color("#ffd559"), 48)
		SoundSynth.play_sfx_3d("defeat", global_position + Vector3.UP * 1.4)
		RunState.record_enemy_defeated(encounter_id, enemy_id, Balance.GUARDIAN_STARS)
		defeated.emit(enemy_id)


func _get_player() -> CharacterBody3D:
	if _player == null or not is_instance_valid(_player):
		var players := get_tree().get_nodes_in_group("player")
		if not players.is_empty() and players[0] is CharacterBody3D:
			_player = players[0]
	return _player


func _physics_process(delta: float) -> void:
	if state == State.DEFEATED:
		_defeat_timer += delta
		var progress := clampf(_defeat_timer / 0.65, 0.0, 1.0)
		_visual_root.rotation.x = progress * TAU
		_visual_root.position.y = sin(progress * PI) * 1.1
		var s := maxf(0.01, Balance.GUARDIAN_SCALE * (1.0 - maxf(0.0, (progress - 0.65) / 0.35)))
		_visual_root.scale = Vector3.ONE * s
		if progress >= 1.0:
			visible = false
		return

	_anim_time += delta
	if _hit_flash_timer > 0.0:
		_hit_flash_timer = maxf(0.0, _hit_flash_timer - delta)
		_body_mat.emission_enabled = _hit_flash_timer > 0.0
		_body_mat.emission_energy_multiplier = 1.0 * (_hit_flash_timer / 0.14)

	var player := _get_player()
	if player == null:
		return

	var player_in_vault := player.global_position.z <= -11.8
	var player_alive: bool = not player.has_method("is_alive") or bool(player.call("is_alive"))
	var to_player := player.global_position - global_position
	to_player.y = 0.0
	var dist := to_player.length()

	match state:
		State.PATROL:
			_telegraph_strip.visible = false
			if player_alive and player_in_vault:
				state = State.CHASE
				_path_timer = 0.0
			elif not patrol_points.is_empty():
				var pt: Vector3 = patrol_points[_patrol_idx % patrol_points.size()]
				if Vector2(pt.x - global_position.x, pt.z - global_position.z).length() < 0.6:
					_patrol_idx = (_patrol_idx + 1) % patrol_points.size()
				_move_toward_target(pt, 2.2, delta)

		State.CHASE:
			_telegraph_strip.visible = false
			if not player_alive or not player_in_vault:
				state = State.PATROL
			elif dist >= Balance.GUARDIAN_MIN_CHARGE_RANGE and dist <= Balance.GUARDIAN_MAX_CHARGE_RANGE:
				state = State.WINDUP
				_state_timer = Balance.GUARDIAN_WINDUP_SECONDS
				velocity = Vector3.ZERO
				_charge_dir = to_player.normalized()
				rotation.y = atan2(_charge_dir.x, _charge_dir.z)
				_telegraph_strip.visible = true
				SoundSynth.play_sfx_3d("windup", global_position + Vector3.UP * 1.4)
			elif dist < Balance.GUARDIAN_MIN_CHARGE_RANGE:
				# Close-range slam windup
				state = State.WINDUP
				_state_timer = Balance.GUARDIAN_WINDUP_SECONDS * 0.75
				velocity = Vector3.ZERO
				_charge_dir = to_player.normalized() if dist > 0.05 else transform.basis.z
				rotation.y = atan2(_charge_dir.x, _charge_dir.z)
				_telegraph_strip.visible = true
				SoundSynth.play_sfx_3d("windup", global_position + Vector3.UP * 1.4)
			else:
				_move_toward_target(player.global_position, 3.6, delta)

		State.WINDUP:
			_state_timer -= delta
			var t := 1.0 - clampf(_state_timer / Balance.GUARDIAN_WINDUP_SECONDS, 0.0, 1.0)
			_arms_group.rotation_degrees.x = lerpf(-20.0, -135.0, t)
			if _state_timer <= 0.0:
				_telegraph_strip.visible = false
				state = State.CHARGE
				_charge_dist_remaining = Balance.GUARDIAN_MAX_CHARGE_RANGE + 2.0

		State.CHARGE:
			velocity.x = _charge_dir.x * Balance.GUARDIAN_CHARGE_SPEED
			velocity.z = _charge_dir.z * Balance.GUARDIAN_CHARGE_SPEED
			_arms_group.rotation_degrees.x = -85.0
			_charge_dist_remaining -= Balance.GUARDIAN_CHARGE_SPEED * delta

			if dist <= 1.55 and player_alive:
				if player.has_method("take_damage"):
					player.take_damage(Balance.GUARDIAN_CHARGE_DAMAGE)
				velocity = Vector3.ZERO
				state = State.RECOVERY
				_state_timer = Balance.GUARDIAN_RECOVERY_SECONDS
			elif _charge_dist_remaining <= 0.0:
				velocity = Vector3.ZERO
				state = State.RECOVERY
				_state_timer = Balance.GUARDIAN_RECOVERY_SECONDS

		State.STUNNED:
			velocity = Vector3.ZERO
			_state_timer -= delta
			# Shudder & glow crystal brightly while stunned so player aims at the back!
			_visual_root.position.x = sin(_anim_time * 38.0) * 0.06
			_arms_group.rotation_degrees.x = 35.0
			_crystal_mat.emission_energy_multiplier = 4.5 + sin(_anim_time * 12.0) * 1.2
			if _state_timer <= 0.0:
				_visual_root.position.x = 0.0
				_crystal_mat.emission_energy_multiplier = 2.6
				state = State.RECOVERY
				_state_timer = 0.45

		State.RECOVERY:
			velocity = Vector3.ZERO
			_state_timer -= delta
			_arms_group.rotation_degrees.x = lerpf(_arms_group.rotation_degrees.x, 0.0, minf(1.0, delta * 8.0))
			if _state_timer <= 0.0:
				state = State.CHASE if (player_alive and player_in_vault) else State.PATROL

	if not is_on_floor():
		velocity.y -= 24.0 * delta
	else:
		velocity.y = 0.0
	move_and_slide()

	# Detect wall/pillar crash during CHARGE -> enter STUNNED!
	if state == State.CHARGE:
		for i in range(get_slide_collision_count()):
			var col := get_slide_collision(i)
			var n := col.get_normal()
			if absf(n.y) < 0.35 and n.dot(_charge_dir) < -0.35:
				velocity = Vector3.ZERO
				state = State.STUNNED
				_state_timer = Balance.GUARDIAN_STUN_SECONDS
				SoundSynth.play_sfx_3d("door", global_position + Vector3.UP)
				break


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
		rotation.y = lerp_angle(rotation.y, atan2(dir.x, dir.z), minf(1.0, 7.0 * delta))
	else:
		velocity.x = 0.0
		velocity.z = 0.0


func _build_mesh() -> void:
	_visual_root = Node3D.new()
	_visual_root.scale = Vector3.ONE * Balance.GUARDIAN_SCALE
	add_child(_visual_root)

	_body_mat = StandardMaterial3D.new()
	_body_mat.albedo_color = Color("#3d3559")
	_body_mat.roughness = 0.48
	_body_mat.metallic = 0.42

	var armor_mat := StandardMaterial3D.new()
	armor_mat.albedo_color = Color("#635985")
	armor_mat.roughness = 0.36
	armor_mat.metallic = 0.58

	var eye_mat := StandardMaterial3D.new()
	eye_mat.albedo_color = Color("#ffd559")
	eye_mat.emission_enabled = true
	eye_mat.emission = Color("#ff8826")
	eye_mat.emission_energy_multiplier = 3.0

	_crystal_mat = StandardMaterial3D.new()
	_crystal_mat.albedo_color = Color("#fff28c")
	_crystal_mat.emission_enabled = true
	_crystal_mat.emission = Color("#ffd559")
	_crystal_mat.emission_energy_multiplier = 2.6

	# Heavy armored legs & torso
	_add_part(_visual_root, Vector3(-0.28, 0.3, 0.0), Vector3(0.36, 0.6, 0.4), armor_mat)
	_add_part(_visual_root, Vector3(0.28, 0.3, 0.0), Vector3(0.36, 0.6, 0.4), armor_mat)
	_add_part(_visual_root, Vector3(0.0, 0.98, 0.0), Vector3(1.12, 0.84, 0.78), _body_mat)
	_add_part(_visual_root, Vector3(0.0, 1.06, 0.32), Vector3(0.86, 0.62, 0.24), armor_mat)
	# Armored helm & glowing visor
	_add_part(_visual_root, Vector3(0.0, 1.56, 0.04), Vector3(0.76, 0.48, 0.58), armor_mat)
	_add_part(_visual_root, Vector3(0.0, 1.56, 0.34), Vector3(0.54, 0.12, 0.06), eye_mat, false)

	# Glowing Golden Back Crystal Weak-Point (visual matches WeakPointArea)
	var crystal := MeshInstance3D.new()
	var oct := SphereMesh.new()
	oct.radius = 0.34
	oct.height = 0.76
	oct.radial_segments = 4
	oct.rings = 1
	crystal.mesh = oct
	crystal.material_override = _crystal_mat
	crystal.position = Vector3(0.0, 1.04, -0.56)
	crystal.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_visual_root.add_child(crystal)

	# Heavy arms
	_arms_group = Node3D.new()
	_arms_group.position = Vector3(0.0, 1.24, 0.0)
	_visual_root.add_child(_arms_group)
	for side in [-1.0, 1.0]:
		_add_part(_arms_group, Vector3(side * 0.72, -0.22, 0.1), Vector3(0.32, 0.68, 0.34), armor_mat)

	# Lit floor charge-path telegraph beam (projects 10m forward along +Z)
	_telegraph_strip = MeshInstance3D.new()
	var strip_mesh := PlaneMesh.new()
	strip_mesh.size = Vector2(1.6, 10.5)
	_telegraph_strip.mesh = strip_mesh
	var strip_mat := StandardMaterial3D.new()
	strip_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	strip_mat.albedo_color = Color(1.0, 0.38, 0.18, 0.55)
	strip_mat.emission_enabled = true
	strip_mat.emission = Color("#ff5522")
	strip_mat.emission_energy_multiplier = 2.5
	strip_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_telegraph_strip.material_override = strip_mat
	_telegraph_strip.position = Vector3(0.0, 0.045, 5.5)
	_telegraph_strip.visible = false
	add_child(_telegraph_strip)


func _add_part(parent: Node3D, pos: Vector3, sz: Vector3, mat: Material, cast_shadow := true) -> void:
	var inst := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = sz
	inst.mesh = box
	inst.material_override = mat
	inst.position = pos
	inst.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast_shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(inst)
