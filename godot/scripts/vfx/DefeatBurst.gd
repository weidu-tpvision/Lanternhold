class_name DefeatBurst
extends GPUParticles3D
## Short-lived blood-free starlight burst spawned when an enemy is defeated.


static func spawn(parent: Node, world_pos: Vector3, color := Color("#ffd559"), count := 28) -> void:
	if parent == null:
		return
	var burst := DefeatBurst.new()
	burst.amount = count
	burst.one_shot = true
	burst.explosiveness = 0.92
	burst.lifetime = 0.75

	var proc := ParticleProcessMaterial.new()
	proc.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	proc.emission_sphere_radius = 0.35
	proc.direction = Vector3(0.0, 1.0, 0.0)
	proc.spread = 180.0
	proc.initial_velocity_min = 2.2
	proc.initial_velocity_max = 5.2
	proc.gravity = Vector3(0.0, -4.5, 0.0)
	burst.process_material = proc

	var mesh := BoxMesh.new()
	mesh.size = Vector3(0.08, 0.08, 0.08)
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.albedo_color = color.lightened(0.25)
	mat.emission_enabled = true
	mat.emission = color
	mat.emission_energy_multiplier = 4.0
	mesh.material = mat
	burst.draw_pass_1 = mesh

	parent.add_child(burst)
	burst.global_position = world_pos
	burst.emitting = true


func _process(_delta: float) -> void:
	if not emitting:
		queue_free()
