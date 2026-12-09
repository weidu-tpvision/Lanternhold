class_name MedkitPickup
extends Area3D
## Floating, spinning medkit pickup that automatically heals the player on contact
## when health is below max. Supports reset for Vault checkpoint retries.

@export var pre_vault := true

var collected := false

var _visual: Node3D
var _anim_time := 0.0


func _ready() -> void:
	add_to_group("medkits")
	_build_medkit()


func _build_medkit() -> void:
	var col := CollisionShape3D.new()
	var shape := SphereShape3D.new()
	shape.radius = Balance.MEDKIT_PICKUP_RADIUS
	col.shape = shape
	col.position.y = 0.75
	add_child(col)

	_visual = Node3D.new()
	_visual.position.y = 0.75
	add_child(_visual)

	var body_mat := StandardMaterial3D.new()
	body_mat.albedo_color = Color("#f0f5fa")
	body_mat.roughness = 0.35

	var cross_mat := StandardMaterial3D.new()
	cross_mat.albedo_color = Color("#39d98a")
	cross_mat.emission_enabled = true
	cross_mat.emission = Color("#2ed47a")
	cross_mat.emission_energy_multiplier = 2.0

	var box_inst := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = Vector3(0.56, 0.42, 0.32)
	box_inst.mesh = box
	box_inst.material_override = body_mat
	_visual.add_child(box_inst)

	# Green glowing cross on front & back
	for sz in [Vector3(0.28, 0.09, 0.35), Vector3(0.09, 0.28, 0.35)]:
		var bar := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = sz
		bar.mesh = bm
		bar.material_override = cross_mat
		_visual.add_child(bar)

	var light := OmniLight3D.new()
	light.light_color = Color("#39d98a")
	light.light_energy = 1.1
	light.omni_range = 4.2
	_visual.add_child(light)


func _process(delta: float) -> void:
	if collected or _visual == null:
		return
	_anim_time += delta
	_visual.rotation.y += delta * 1.8
	_visual.position.y = 0.75 + sin(_anim_time * 3.0) * 0.1


func _physics_process(_delta: float) -> void:
	if collected or not monitoring:
		return
	for body in get_overlapping_bodies():
		if body.is_in_group("player") and body.has_method("heal") and body.heal(Balance.MEDKIT_HEAL_AMOUNT):
			collected = true
			visible = false
			set_deferred("monitoring", false)
			return


func reset_pickup() -> void:
	collected = false
	visible = true
	set_deferred("monitoring", true)
