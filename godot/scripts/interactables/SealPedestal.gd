class_name SealPedestal
extends StaticBody3D
## Interactive Blue Cistern / Amber Forge magic seal pedestal.
## Displays locked, ready, and activated states with floating rotating crystal
## and a Godot GPUParticles3D burst when activated.

@export var seal_id := "blue" # "blue" | "amber"

var _crystal: MeshInstance3D
var _crystal_mat: StandardMaterial3D
var _light: OmniLight3D
var _burst: GPUParticles3D
var _anim_time := 0.0


func _ready() -> void:
	add_to_group("interactables")
	_build_pedestal()
	_sync_visuals()


func _build_pedestal() -> void:
	var col := CollisionShape3D.new()
	var shape := CylinderShape3D.new()
	shape.radius = 0.72
	shape.height = 1.8
	col.shape = shape
	col.position.y = 0.9
	add_child(col)

	var stone_mat := StandardMaterial3D.new()
	stone_mat.albedo_color = Color("#5d687f")
	stone_mat.roughness = 0.82
	stone_mat.metallic = 0.08

	var base := MeshInstance3D.new()
	var bm := CylinderMesh.new()
	bm.top_radius = 0.56
	bm.bottom_radius = 0.74
	bm.height = 1.1
	bm.radial_segments = 8
	base.mesh = bm
	base.material_override = stone_mat
	base.position.y = 0.55
	add_child(base)

	var accent := Color("#4ecbff") if seal_id == "blue" else Color("#ffb24a")
	_crystal_mat = StandardMaterial3D.new()
	_crystal_mat.albedo_color = accent
	_crystal_mat.roughness = 0.2
	_crystal_mat.emission_enabled = true
	_crystal_mat.emission = accent
	_crystal_mat.emission_energy_multiplier = 0.6

	_crystal = MeshInstance3D.new()
	var oct := SphereMesh.new()
	oct.radius = 0.34
	oct.height = 0.78
	oct.radial_segments = 4
	oct.rings = 1
	_crystal.mesh = oct
	_crystal.material_override = _crystal_mat
	_crystal.position.y = 1.65
	add_child(_crystal)

	_light = OmniLight3D.new()
	_light.light_color = accent
	_light.light_energy = 1.0
	_light.omni_range = 6.5
	_light.position.y = 1.8
	add_child(_light)

	# One-shot GPU particle burst on activation
	_burst = GPUParticles3D.new()
	_burst.position.y = 1.65
	_burst.one_shot = true
	_burst.emitting = false
	_burst.explosiveness = 0.9
	_burst.amount = 32
	_burst.lifetime = 0.9
	var proc := ParticleProcessMaterial.new()
	proc.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	proc.emission_sphere_radius = 0.25
	proc.direction = Vector3(0.0, 1.0, 0.0)
	proc.spread = 180.0
	proc.initial_velocity_min = 2.0
	proc.initial_velocity_max = 4.5
	proc.gravity = Vector3(0.0, -3.5, 0.0)
	_burst.process_material = proc
	var pmesh := BoxMesh.new()
	pmesh.size = Vector3(0.07, 0.07, 0.07)
	var pmat := StandardMaterial3D.new()
	pmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	pmat.albedo_color = accent.lightened(0.3)
	pmat.emission_enabled = true
	pmat.emission = accent
	pmat.emission_energy_multiplier = 4.0
	pmesh.material = pmat
	_burst.draw_pass_1 = pmesh
	add_child(_burst)


func _process(delta: float) -> void:
	_anim_time += delta
	_sync_visuals()
	if _crystal:
		var activated := RunState.activated_seals.has(seal_id)
		var speed := 2.4 if activated else 1.1
		_crystal.rotation.y += delta * speed
		_crystal.position.y = 1.65 + sin(_anim_time * 2.5) * 0.09


func _sync_visuals() -> void:
	if _crystal_mat == null or _light == null:
		return
	var activated := RunState.activated_seals.has(seal_id)
	var unlocked := RunState.is_seal_unlocked(seal_id)
	if activated:
		_crystal_mat.emission_energy_multiplier = 3.8
		_light.light_energy = 3.2
	elif unlocked:
		_crystal_mat.emission_energy_multiplier = 1.7 + sin(_anim_time * 4.0) * 0.4
		_light.light_energy = 1.8
	else:
		_crystal_mat.emission_energy_multiplier = 0.35
		_light.light_energy = 0.45


func get_interact_prompt() -> String:
	var label := "Blue Cistern Seal" if seal_id == "blue" else "Amber Forge Seal"
	if RunState.activated_seals.has(seal_id):
		return ""
	if not RunState.is_seal_unlocked(seal_id):
		return "%s (Clear room enemies first)" % label
	return "[E] Activate %s" % label


func interact() -> bool:
	if RunState.try_activate_seal(seal_id):
		SoundSynth.play_sfx_3d("seal", global_position + Vector3(0.0, 1.6, 0.0))
		if _burst:
			_burst.restart()
			_burst.emitting = true
		return true
	return false
