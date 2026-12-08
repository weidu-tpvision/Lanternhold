extends Node3D
## Lantern Rifle viewmodel, hitscan firing, and heat/overheat simulation
## using the exact constants from src/config/balance.ts.
## Rendered on visibility layer 2 inside a dedicated SubViewport so it never clips into walls.

signal fired(hit_enemy: bool)
signal heat_changed(heat: float, max_heat: float, overheated: bool)

const DAMAGE := 25.0
const FIRE_INTERVAL := 0.22
const HEAT_PER_SHOT := 15.0
const MAX_HEAT := 100.0
const COOL_DELAY := 0.35
const COOL_RATE := 45.0
const OVERHEAT_LOCK := 1.4
const MAX_RANGE := 65.0

const BoltTracerScript := preload("res://scripts/BoltTracer.gd")

var heat := 0.0
var overheated := false

var _fire_cooldown := 0.0
var _cool_delay_timer := 0.0
var _overheat_timer := 0.0
var _recoil := 0.0
var _bob_time := 0.0
var _base_pos := Vector3(0.32, -0.28, -0.52)

var _crystal_mat: StandardMaterial3D
var _muzzle_flash: MeshInstance3D
var _muzzle_timer := 0.0


func _ready() -> void:
	position = _base_pos
	rotation_degrees = Vector3(2.0, -7.0, 0.0)
	_build_rifle_mesh()
	_set_layer_recursive(self, 2)


func reset_heat() -> void:
	heat = 0.0
	overheated = false
	_fire_cooldown = 0.0
	_cool_delay_timer = 0.0
	_overheat_timer = 0.0
	_recoil = 0.0
	heat_changed.emit(heat, MAX_HEAT, overheated)


func step_weapon(delta: float, moving_speed: float, trigger_held: bool, cam: Camera3D, world_root: Node3D, sfx: Node) -> void:
	if _fire_cooldown > 0.0:
		_fire_cooldown = maxf(0.0, _fire_cooldown - delta)

	if overheated:
		_overheat_timer -= delta
		heat = maxf(0.0, heat - (MAX_HEAT / OVERHEAT_LOCK) * delta)
		if _overheat_timer <= 0.0:
			overheated = false
			heat = 0.0
		heat_changed.emit(heat, MAX_HEAT, overheated)
	elif _cool_delay_timer > 0.0:
		_cool_delay_timer = maxf(0.0, _cool_delay_timer - delta)
	elif heat > 0.0:
		heat = maxf(0.0, heat - COOL_RATE * delta)
		heat_changed.emit(heat, MAX_HEAT, overheated)

	if trigger_held and not overheated and _fire_cooldown <= 0.0:
		_fire_shot(cam, world_root, sfx)

	# Visual recoil, walk bob, muzzle flash, and crystal glow
	_recoil = lerpf(_recoil, 0.0, minf(1.0, delta * 14.0))
	if moving_speed > 0.4:
		_bob_time += delta * (10.5 if moving_speed > 7.0 else 7.5)
	var bob_x := sin(_bob_time) * 0.008 * clampf(moving_speed / 6.0, 0.0, 1.0)
	var bob_y := absf(cos(_bob_time)) * 0.009 * clampf(moving_speed / 6.0, 0.0, 1.0)
	position = _base_pos + Vector3(bob_x, -bob_y + _recoil * 0.015, _recoil * 0.075)
	rotation_degrees.x = 2.0 + _recoil * 5.5

	if _muzzle_timer > 0.0:
		_muzzle_timer = maxf(0.0, _muzzle_timer - delta)
		_muzzle_flash.visible = _muzzle_timer > 0.0

	if _crystal_mat:
		var heat_ratio := heat / MAX_HEAT
		_crystal_mat.emission = Color("#ffcf55").lerp(Color("#ff5233"), heat_ratio)
		_crystal_mat.emission_energy_multiplier = 1.6 + heat_ratio * 2.4


func _fire_shot(cam: Camera3D, world_root: Node3D, sfx: Node) -> void:
	_fire_cooldown = FIRE_INTERVAL
	_cool_delay_timer = COOL_DELAY
	_recoil = 1.0
	_muzzle_timer = 0.045
	_muzzle_flash.visible = true

	heat = minf(MAX_HEAT, heat + HEAT_PER_SHOT)
	if heat >= MAX_HEAT:
		overheated = true
		_overheat_timer = OVERHEAT_LOCK
		if sfx and sfx.has_method("play_sfx"):
			sfx.play_sfx("overheat")
	elif sfx and sfx.has_method("play_sfx"):
		sfx.play_sfx("fire")
	heat_changed.emit(heat, MAX_HEAT, overheated)

	# Hitscan ray from camera center
	var origin := cam.global_position
	var forward := -cam.global_transform.basis.z
	var target := origin + forward * MAX_RANGE

	var query := PhysicsRayQueryParameters3D.create(origin, target)
	query.collide_with_areas = true
	query.collide_with_bodies = true
	# Exclude the player CharacterBody3D (parent of Camera3D)
	var player_body := cam.get_parent()
	if player_body is CollisionObject3D:
		query.exclude = [player_body.get_rid()]

	var hit := cam.get_world_3d().direct_space_state.intersect_ray(query)
	var hit_point := target
	var hit_enemy := false
	if not hit.is_empty():
		hit_point = hit["position"]
		var collider: Object = hit["collider"]
		if collider and collider.has_method("apply_damage"):
			collider.apply_damage(DAMAGE)
			hit_enemy = true
			if sfx and sfx.has_method("play_sfx"):
				sfx.play_sfx("hit")

	# Spawn visible bolt tracer from right-hand muzzle in world space to hit_point
	var muzzle_world := cam.global_transform * Vector3(0.24, -0.18, -0.78)
	var tracer := Node3D.new()
	tracer.set_script(BoltTracerScript)
	world_root.add_child(tracer)
	tracer.setup(muzzle_world, hit_point, hit_enemy)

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
	_muzzle_flash.position = Vector3(0.0, 0.01, -0.64)
	_muzzle_flash.visible = false
	add_child(_muzzle_flash)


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
