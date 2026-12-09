class_name MaraCell
extends StaticBody3D
## Princess Mara's Vault cell, interactive rescue ([E]), and illuminated escape guide
## that glides along LevelData.get_mara_route() lighting up golden Service Passage beacons.

var _bars_root: Node3D
var _mara_root: Node3D
var _cell_col: CollisionShape3D
var _lanterns: Array[Dictionary] = []
var _route: Array[Dictionary] = []
var _route_idx := 0
var _mara_active := false
var _anim_time := 0.0
var _bars_tween: Tween


func _ready() -> void:
	add_to_group("interactables")
	_route = LevelData.get_mara_route()
	_build_cell_and_mara()
	_build_escape_lanterns()


func _build_cell_and_mara() -> void:
	_cell_col = CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(2.8, 3.0, 2.2)
	_cell_col.shape = shape
	_cell_col.position.y = 1.5
	add_child(_cell_col)

	var iron_mat := StandardMaterial3D.new()
	iron_mat.albedo_color = Color("#4d5366")
	iron_mat.roughness = 0.45
	iron_mat.metallic = 0.72

	# Sliding front cell bars
	_bars_root = Node3D.new()
	add_child(_bars_root)
	for i in range(6):
		var bx := -1.2 + float(i) * 0.48
		var bar := MeshInstance3D.new()
		var cyl := CylinderMesh.new()
		cyl.top_radius = 0.05
		cyl.bottom_radius = 0.05
		cyl.height = 3.0
		cyl.radial_segments = 6
		bar.mesh = cyl
		bar.material_override = iron_mat
		bar.position = Vector3(bx, 1.5, 1.0)
		_bars_root.add_child(bar)

	# Stylized Princess Mara figure (royal gold & teal cloak + glowing lantern)
	_mara_root = Node3D.new()
	add_child(_mara_root)

	var cloak_mat := StandardMaterial3D.new()
	cloak_mat.albedo_color = Color("#2f9bb8")
	cloak_mat.roughness = 0.65

	var gold_mat := StandardMaterial3D.new()
	gold_mat.albedo_color = Color("#ffd559")
	gold_mat.emission_enabled = true
	gold_mat.emission = Color("#ffba3b")
	gold_mat.emission_energy_multiplier = 2.0

	var skin_mat := StandardMaterial3D.new()
	skin_mat.albedo_color = Color("#f5d2b8")
	skin_mat.roughness = 0.7

	var dress := MeshInstance3D.new()
	var dm := CylinderMesh.new()
	dm.top_radius = 0.24
	dm.bottom_radius = 0.44
	dm.height = 1.15
	dm.radial_segments = 8
	dress.mesh = dm
	dress.material_override = cloak_mat
	dress.position.y = 0.58
	_mara_root.add_child(dress)

	var head := MeshInstance3D.new()
	var hm := SphereMesh.new()
	hm.radius = 0.22
	hm.height = 0.44
	head.mesh = hm
	head.material_override = skin_mat
	head.position.y = 1.38
	_mara_root.add_child(head)

	var crown := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.19
	cm.bottom_radius = 0.16
	cm.height = 0.14
	cm.radial_segments = 6
	crown.mesh = cm
	crown.material_override = gold_mat
	crown.position.y = 1.62
	_mara_root.add_child(crown)

	var mara_light := OmniLight3D.new()
	mara_light.light_color = Color("#ffd873")
	mara_light.light_energy = 2.0
	mara_light.omni_range = 7.5
	mara_light.position = Vector3(0.0, 1.5, 0.35)
	_mara_root.add_child(mara_light)


func _build_escape_lanterns() -> void:
	var cap_mat := StandardMaterial3D.new()
	cap_mat.albedo_color = Color("#75604a")
	cap_mat.roughness = 0.6
	cap_mat.metallic = 0.4

	var root := Node3D.new()
	root.name = "EscapeLanterns"
	# Attach in parent (Fortress) space via top_level so world coordinates match LevelData directly
	root.top_level = true
	add_child(root)

	for i in range(_route.size()):
		var b: Dictionary = _route[i]["beacon"]
		var pos: Vector3 = b["pos"]

		var bulb_mat := StandardMaterial3D.new()
		bulb_mat.albedo_color = Color("#fff3c4")
		bulb_mat.emission_enabled = true
		bulb_mat.emission = Color("#ffa93a")
		bulb_mat.emission_energy_multiplier = 0.18

		var bulb := MeshInstance3D.new()
		var bm := SphereMesh.new()
		bm.radius = 0.24
		bm.height = 0.48
		bm.radial_segments = 4
		bm.rings = 1
		bulb.mesh = bm
		bulb.material_override = bulb_mat
		bulb.position = Vector3(pos.x, 3.43, pos.z)
		root.add_child(bulb)

		var cap := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.13
		cm.bottom_radius = 0.19
		cm.height = 0.14
		cm.radial_segments = 6
		cap.mesh = cm
		cap.material_override = cap_mat
		cap.position = Vector3(pos.x, 3.69, pos.z)
		root.add_child(cap)

		var light: OmniLight3D = null
		if bool(b["light"]):
			light = OmniLight3D.new()
			light.light_color = Color("#ffc270")
			light.light_energy = 0.0
			light.omni_range = 9.5
			light.position = Vector3(pos.x, 3.18, pos.z)
			root.add_child(light)

		_lanterns.append({"mat": bulb_mat, "light": light, "lit": false})


func _process(delta: float) -> void:
	_anim_time += delta
	if _mara_root:
		_mara_root.position.y = sin(_anim_time * 2.4) * 0.05

	if _mara_active and _route_idx < _route.size():
		var target_world: Vector3 = _route[_route_idx]["pos"]
		var target_local := to_local(target_world)
		target_local.y = _mara_root.position.y
		var to_target := target_local - _mara_root.position
		var dist := Vector2(to_target.x, to_target.z).length()
		if dist < 0.35:
			_light_lantern(_route_idx)
			_route_idx += 1
		else:
			var step_dir := Vector3(to_target.x, 0.0, to_target.z).normalized()
			_mara_root.position += step_dir * minf(dist, 6.2 * delta)


func _light_lantern(idx: int) -> void:
	if idx < 0 or idx >= _lanterns.size():
		return
	var entry: Dictionary = _lanterns[idx]
	if bool(entry["lit"]):
		return
	entry["lit"] = true
	var mat: StandardMaterial3D = entry["mat"]
	mat.emission_energy_multiplier = 3.2
	var light: OmniLight3D = entry["light"]
	if light:
		light.light_energy = 2.6


func get_interact_prompt() -> String:
	if RunState.mara_freed:
		return ""
	if not RunState.is_mara_cell_unlocked():
		return "Princess Mara's Cell (Defeat Vault Guardian first)"
	return "[E] Free Princess Mara"


func interact() -> bool:
	if RunState.try_free_mara():
		_mara_active = true
		_route_idx = 0
		_cell_col.set_deferred("disabled", true)
		if _bars_tween and _bars_tween.is_valid():
			_bars_tween.kill()
		_bars_tween = create_tween()
		_bars_tween.tween_property(_bars_root, "position:y", 3.2, 0.7).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
		SoundSynth.play_sfx_3d("seal", global_position + Vector3(0.0, 1.5, 0.0))
		return true
	return false


func reset_cell() -> void:
	_mara_active = false
	_route_idx = 0
	if _bars_tween and _bars_tween.is_valid():
		_bars_tween.kill()
	if _bars_root:
		_bars_root.position = Vector3.ZERO
	if _mara_root:
		_mara_root.position = Vector3.ZERO
	if _cell_col:
		_cell_col.set_deferred("disabled", false)
	for entry in _lanterns:
		entry["lit"] = false
		(entry["mat"] as StandardMaterial3D).emission_energy_multiplier = 0.18
		var light: OmniLight3D = entry["light"]
		if light:
			light.light_energy = 0.0
