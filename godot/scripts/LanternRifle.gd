extends Node3D
## Lantern Rifle viewmodel, hitscan firing, and heat/overheat simulation
## using Balance constants. Rendered on visibility layer 2 inside Player's SubViewport.

signal fired(hit_enemy: bool)
signal heat_changed(heat: float, max_heat: float, overheated: bool)

const REST_AIM_DISTANCE := 6.0
const BARREL_END := Vector3(0.0, 0.0, -0.59)

const BoltTracerScript := preload("res://scripts/BoltTracer.gd")

@onready var viewmodel_camera: Camera3D = get_parent()

var heat := 0.0
var overheated := false

var _fire_cooldown := 0.0
var _cool_delay_timer := 0.0
var _overheat_timer := 0.0
var _recoil := 0.0
var _bob_time := 0.0
var _base_pos := Vector3(0.32, -0.28, -0.52)

var _crystal_mat: StandardMaterial3D
var _muzzle: Marker3D
var _muzzle_flash: MeshInstance3D
var _muzzle_timer := 0.0
var _shot_aim_distance := REST_AIM_DISTANCE


func _ready() -> void:
	position = _base_pos
	_aim_viewmodel(REST_AIM_DISTANCE)
	_build_rifle_mesh()
	_set_layer_recursive(self, 2)


func reset_heat() -> void:
	heat = 0.0
	overheated = false
	_fire_cooldown = 0.0
	_cool_delay_timer = 0.0
	_overheat_timer = 0.0
	_recoil = 0.0
	_muzzle_timer = 0.0
	if _muzzle_flash:
		_muzzle_flash.hide()
	heat_changed.emit(heat, Balance.RIFLE_MAX_HEAT, overheated)


func step_weapon(delta: float, moving_speed: float, trigger_held: bool, cam: Camera3D, world_root: Node3D) -> void:
	if _fire_cooldown > 0.0:
		_fire_cooldown = maxf(0.0, _fire_cooldown - delta)

	if overheated:
		_overheat_timer -= delta
		heat = maxf(0.0, heat - (Balance.RIFLE_MAX_HEAT / Balance.RIFLE_OVERHEAT_LOCK) * delta)
		if _overheat_timer <= 0.0:
			overheated = false
			heat = 0.0
		heat_changed.emit(heat, Balance.RIFLE_MAX_HEAT, overheated)
	elif _cool_delay_timer > 0.0:
		_cool_delay_timer = maxf(0.0, _cool_delay_timer - delta)
	elif heat > 0.0:
		heat = maxf(0.0, heat - Balance.RIFLE_COOL_RATE * delta)
		heat_changed.emit(heat, Balance.RIFLE_MAX_HEAT, overheated)

	# Visual recoil, walk bob, muzzle flash, and crystal glow
	_recoil = lerpf(_recoil, 0.0, minf(1.0, delta * 14.0))
	if moving_speed > 0.4:
		_bob_time += delta * (10.5 if moving_speed > 7.0 else 7.5)
	var bob_scale := 1.0 if Settings.motion_effects else 0.45
	var bob_x := sin(_bob_time) * 0.008 * bob_scale * clampf(moving_speed / 6.0, 0.0, 1.0)
	var bob_y := absf(cos(_bob_time)) * 0.009 * bob_scale * clampf(moving_speed / 6.0, 0.0, 1.0)
	position = _base_pos + Vector3(bob_x, -bob_y + _recoil * 0.015, _recoil * 0.075)

	if _muzzle_timer > 0.0:
		_muzzle_timer = maxf(0.0, _muzzle_timer - delta)
		_muzzle_flash.visible = _muzzle_timer > 0.0
	_aim_viewmodel(_shot_aim_distance if _muzzle_flash.visible else REST_AIM_DISTANCE)
	if not _muzzle_flash.visible:
		rotation_degrees.x += _recoil * 5.5

	if trigger_held and not overheated and _fire_cooldown <= 0.0:
		_fire_shot(cam, world_root)

	if _crystal_mat:
		var heat_ratio := heat / Balance.RIFLE_MAX_HEAT
		_crystal_mat.emission = Color("#ffcf55").lerp(Color("#ff5233"), heat_ratio)
		_crystal_mat.emission_energy_multiplier = 1.6 + heat_ratio * 2.4


func fire_capture_shot(cam: Camera3D, world_root: Node3D) -> void:
	_fire_shot(cam, world_root, true)


func _aim_viewmodel(distance: float) -> void:
	if viewmodel_camera == null:
		return
	look_at(viewmodel_camera.to_global(Vector3.FORWARD * distance), viewmodel_camera.global_basis.y)


func _fire_shot(cam: Camera3D, world_root: Node3D, hold_tracer := false) -> void:
	_fire_cooldown = Balance.RIFLE_FIRE_INTERVAL
	_cool_delay_timer = Balance.RIFLE_COOL_DELAY
	_recoil = 1.0
	_muzzle_timer = 0.045
	_muzzle_flash.visible = true

	heat = minf(Balance.RIFLE_MAX_HEAT, heat + Balance.RIFLE_HEAT_PER_SHOT)
	if heat >= Balance.RIFLE_MAX_HEAT:
		overheated = true
		_overheat_timer = Balance.RIFLE_OVERHEAT_LOCK
		SoundSynth.play_sfx("overheat")
	else:
		SoundSynth.play_sfx("fire")
	heat_changed.emit(heat, Balance.RIFLE_MAX_HEAT, overheated)

	# Hitscan ray from camera center
	var origin := cam.global_position
	var forward := -cam.global_transform.basis.z
	var target := origin + forward * Balance.RIFLE_MAX_RANGE

	var query := PhysicsRayQueryParameters3D.create(origin, target)
	query.collide_with_areas = true
	query.collide_with_bodies = true
	var player_body := cam.get_parent()
	if player_body is CollisionObject3D:
		query.exclude = [player_body.get_rid()]

	var space := cam.get_world_3d().direct_space_state
	var hit := space.intersect_ray(query)
	var hit_point := target
	var hit_enemy := false
	if not hit.is_empty():
		hit_point = hit["position"]
		var collider: Object = hit["collider"]
		if collider is Node and (collider as Node).has_meta("guardian_weak_point"):
			var guardian: Node = (collider as Node).get_meta("guardian_weak_point")
			if guardian and guardian.has_method("apply_weak_point_damage"):
				guardian.apply_weak_point_damage(Balance.RIFLE_DAMAGE)
				hit_enemy = true
				SoundSynth.play_sfx("weak_hit")
				if not Input.get_connected_joypads().is_empty():
					Input.start_joy_vibration(0, 0.45, 0.25, 0.14)
		elif collider and collider.has_method("apply_damage"):
			collider.apply_damage(Balance.RIFLE_DAMAGE)
			hit_enemy = true
			SoundSynth.play_sfx("hit")

	# Keep the crosshair authoritative and angle the viewmodel barrel toward the impact.
	var aim_distance := origin.distance_to(hit_point)
	var aim_local := Vector3.FORWARD * aim_distance
	var target_past_barrel := aim_local.z < position.z and position.distance_to(aim_local) > -BARREL_END.z
	_shot_aim_distance = aim_distance if target_past_barrel else REST_AIM_DISTANCE
	_aim_viewmodel(_shot_aim_distance)
	var muzzle_world := cam.to_global(viewmodel_camera.to_local(_muzzle.global_position))

	# The viewmodel can extend into nearby geometry because it has its own viewport.
	query.to = muzzle_world
	query.collide_with_areas = false
	var show_bolt := target_past_barrel and space.intersect_ray(query).is_empty()
	if show_bolt or not hit.is_empty():
		var tracer := BoltTracerScript.new()
		world_root.add_child(tracer)
		tracer.setup(muzzle_world if show_bolt else hit_point, hit_point, hit_enemy, not hit.is_empty())
		if hold_tracer:
			tracer.set_process(false)

	fired.emit(hit_enemy)


func _build_rifle_mesh() -> void:
	var steel_mat := _mat(Color("#7a8a9e"), 0.35, 0.65)
	var dark_steel_mat := _mat(Color("#434e5e"), 0.45, 0.55)
	var brass_mat := _mat(Color("#d9a236"), 0.32, 0.72)
	var wood_mat := _mat(Color("#8c5e3c"), 0.78, 0.05)

	_crystal_mat = _mat(Color("#ffd966"), 0.2, 0.05)
	_crystal_mat.emission_enabled = true
	_crystal_mat.emission = Color("#ffcf55")
	_crystal_mat.emission_energy_multiplier = 1.8

	# Main barrel & receiver
	_add_box(Vector3(0.0, 0.0, -0.28), Vector3(0.08, 0.09, 0.62), steel_mat)
	_add_box(Vector3(0.0, -0.04, -0.05), Vector3(0.11, 0.11, 0.34), dark_steel_mat)
	# Wooden stock & foregrip
	_add_box(Vector3(0.0, -0.07, 0.22), Vector3(0.09, 0.12, 0.28), wood_mat)
	# Brass bands & front sight
	_add_box(Vector3(0.0, 0.0, -0.18), Vector3(0.125, 0.115, 0.07), brass_mat)
	_add_box(Vector3(0.0, 0.0, -0.42), Vector3(0.105, 0.105, 0.05), brass_mat)
	_add_box(Vector3(0.0, 0.065, -0.54), Vector3(0.02, 0.045, 0.025), brass_mat)
	# Crystal housing & glowing golden octahedron crystal on top
	_add_box(Vector3(0.0, 0.075, -0.18), Vector3(0.10, 0.05, 0.12), brass_mat)

	var crystal := MeshInstance3D.new()
	var oct := SphereMesh.new()
	oct.radius = 0.075
	oct.height = 0.17
	oct.radial_segments = 4
	oct.rings = 1
	crystal.mesh = oct
	crystal.material_override = _crystal_mat
	crystal.position = Vector3(0.0, 0.17, -0.18)
	crystal.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(crystal)

	# Brief muzzle flash star
	_muzzle = Marker3D.new()
	_muzzle.position = BARREL_END
	add_child(_muzzle)
	_muzzle_flash = MeshInstance3D.new()
	var flash_mesh := SphereMesh.new()
	flash_mesh.radius = 0.09
	flash_mesh.height = 0.18
	flash_mesh.radial_segments = 4
	flash_mesh.rings = 1
	_muzzle_flash.mesh = flash_mesh
	var flash_mat := StandardMaterial3D.new()
	flash_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	flash_mat.albedo_color = Color("#fff0a6")
	flash_mat.emission_enabled = true
	flash_mat.emission = Color("#ffd559")
	flash_mat.emission_energy_multiplier = 3.5
	_muzzle_flash.material_override = flash_mat
	_muzzle_flash.position.z = -0.05
	_muzzle_flash.visible = false
	_muzzle.add_child(_muzzle_flash)


func _add_box(pos: Vector3, sz: Vector3, mat: Material) -> void:
	var inst := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = sz
	inst.mesh = box
	inst.material_override = mat
	inst.position = pos
	inst.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(inst)


func _mat(color: Color, roughness: float, metallic: float) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = roughness
	m.metallic = metallic
	return m


func _set_layer_recursive(node: Node, layer: int) -> void:
	if node is VisualInstance3D:
		node.layers = 1 << (layer - 1)
	for child in node.get_children():
		_set_layer_recursive(child, layer)
