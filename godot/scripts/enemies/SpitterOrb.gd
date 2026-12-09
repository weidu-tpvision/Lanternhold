class_name SpitterOrb
extends Area3D
## Glowing plasma orb fired by Spitter enemies. Deals damage on player contact
## and dissipates on hitting walls/pillars or after Balance.SPITTER_ORB_LIFETIME.

var velocity := Vector3.ZERO
var _lifetime := Balance.SPITTER_ORB_LIFETIME


func _ready() -> void:
	add_to_group("projectiles")
	var col := CollisionShape3D.new()
	var shape := SphereShape3D.new()
	shape.radius = Balance.SPITTER_ORB_RADIUS
	col.shape = shape
	add_child(col)

	var mesh_inst := MeshInstance3D.new()
	var sphere := SphereMesh.new()
	sphere.radius = Balance.SPITTER_ORB_RADIUS
	sphere.height = Balance.SPITTER_ORB_RADIUS * 2.0
	sphere.radial_segments = 10
	sphere.rings = 6
	mesh_inst.mesh = sphere
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.albedo_color = Color("#9dffea")
	mat.emission_enabled = true
	mat.emission = Color("#34f5c5")
	mat.emission_energy_multiplier = 3.8
	mesh_inst.material_override = mat
	add_child(mesh_inst)

	var light := OmniLight3D.new()
	light.light_color = Color("#34f5c5")
	light.light_energy = 1.6
	light.omni_range = 4.5
	add_child(light)

	body_entered.connect(_on_body_entered)


func _physics_process(delta: float) -> void:
	global_position += velocity * delta
	_lifetime -= delta
	if _lifetime <= 0.0:
		queue_free()


func _on_body_entered(body: Node3D) -> void:
	if body.is_in_group("enemies"):
		return
	if body.is_in_group("player") and body.has_method("take_damage"):
		body.take_damage(Balance.SPITTER_ORB_DAMAGE)
	queue_free()
