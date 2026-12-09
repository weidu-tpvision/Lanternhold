extends Node3D
## Short-lived glowing Lantern Rifle energy bolt tracer and impact starburst.

var _lifetime := 0.11
var _age := 0.0
var _bolt_mat: StandardMaterial3D
var _spark_mat: StandardMaterial3D
var _sparks: Node3D


func setup(from_pos: Vector3, to_pos: Vector3, hit_enemy: bool, hit_surface: bool) -> void:
	var distance := from_pos.distance_to(to_pos)
	if distance > 0.05:
		_build_bolt(from_pos, to_pos, distance)
	if hit_surface:
		_build_impact(to_pos, hit_enemy)


func _build_bolt(from_pos: Vector3, to_pos: Vector3, distance: float) -> void:
	_bolt_mat = StandardMaterial3D.new()
	_bolt_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_bolt_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_bolt_mat.albedo_color = Color(1.0, 0.88, 0.45, 0.95)
	_bolt_mat.emission_enabled = true
	_bolt_mat.emission = Color("#ffcf55")
	_bolt_mat.emission_energy_multiplier = 2.8

	var bolt := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.018
	cyl.bottom_radius = 0.032
	cyl.height = distance
	cyl.radial_segments = 6
	bolt.mesh = cyl
	bolt.material_override = _bolt_mat
	bolt.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(bolt)

	var mid := (from_pos + to_pos) * 0.5
	var dir := (to_pos - from_pos) / distance
	var up_ref := Vector3.UP if absf(dir.dot(Vector3.UP)) < 0.98 else Vector3.RIGHT
	bolt.global_position = mid
	bolt.look_at(to_pos, up_ref)
	bolt.rotate_object_local(Vector3.RIGHT, PI * 0.5)


func _build_impact(to_pos: Vector3, hit_enemy: bool) -> void:
	_sparks = Node3D.new()
	add_child(_sparks)
	_sparks.global_position = to_pos

	_spark_mat = StandardMaterial3D.new()
	_spark_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_spark_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	var spark_color := Color("#ffe57a") if hit_enemy else Color("#ffd27a")
	_spark_mat.albedo_color = spark_color
	_spark_mat.emission_enabled = true
	_spark_mat.emission = spark_color
	_spark_mat.emission_energy_multiplier = 3.2 if hit_enemy else 2.2

	var core := MeshInstance3D.new()
	var oct := SphereMesh.new()
	oct.radius = 0.14 if hit_enemy else 0.09
	oct.height = oct.radius * 2.0
	oct.radial_segments = 4
	oct.rings = 1
	core.mesh = oct
	core.material_override = _spark_mat
	core.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_sparks.add_child(core)

	for i in range(4):
		var shard := MeshInstance3D.new()
		var box := BoxMesh.new()
		box.size = Vector3(0.055, 0.055, 0.055)
		shard.mesh = box
		shard.material_override = _spark_mat
		var angle := float(i) * PI * 0.5 + 0.4
		shard.position = Vector3(cos(angle) * 0.12, sin(angle) * 0.12, 0.0)
		shard.rotation = Vector3(angle, angle * 0.7, 0.0)
		shard.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_sparks.add_child(shard)


func _process(delta: float) -> void:
	_age += delta
	var t := clampf(_age / _lifetime, 0.0, 1.0)
	if t >= 1.0:
		queue_free()
		return
	var alpha := 1.0 - t
	if _bolt_mat:
		_bolt_mat.albedo_color.a = alpha * 0.95
	if _spark_mat:
		_spark_mat.albedo_color.a = alpha
	if _sparks:
		_sparks.scale = Vector3.ONE * (1.0 + t * 0.65)
