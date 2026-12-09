@tool
extends Node3D
## Procedurally constructs Lanternhold's Central Hub from the same dimensions and colors
## as src/level/LanternholdData.ts and src/level/LanternholdLevel.ts.
## Marked @tool so the full 3D Hub appears immediately when you open Hub.tscn in the Godot Editor.

const WALL_H := 4.6

const COLOR_HUB_STONE := Color("#63789a")
const COLOR_PILLAR_STONE := Color("#667da1")
const COLOR_FLOOR := Color("#727f98")
const COLOR_SLAB := Color("#818da4")
const COLOR_CEILING := Color("#3b3538")
const COLOR_COFFER := Color("#8d8478")
const COLOR_BEAM := Color("#d9a36a")
const COLOR_BRONZE := Color("#8f6632")
const COLOR_CHAIN := Color("#3b3d4a")
const COLOR_GATE_WOOD := Color("#6b4a33")
const COLOR_VAULT_SEAL_BLUE := Color("#4ecbff")
const COLOR_VAULT_SEAL_AMBER := Color("#ffb24a")

# Hub perimeter walls from src/level/LanternholdData.ts (interior x: -8..8, z: -8..8)
const HUB_WALLS := [
	# North wall (Vault gate opening x: -2..2)
	{"x": -5.5, "z": -8.5, "w": 7.0, "d": 1.0},
	{"x": 5.5, "z": -8.5, "w": 7.0, "d": 1.0},
	# West wall (Exit opening z: -2.5..2.5)
	{"x": -8.5, "z": -5.25, "w": 1.0, "d": 5.5},
	{"x": -8.5, "z": 5.25, "w": 1.0, "d": 5.5},
	# East wall (Service opening z: -1.75..1.75)
	{"x": 8.5, "z": -4.875, "w": 1.0, "d": 6.25},
	{"x": 8.5, "z": 4.875, "w": 1.0, "d": 6.25},
	# South wall (Cistern & Forge openings)
	{"x": -8.125, "z": 8.5, "w": 1.75, "d": 1.0},
	{"x": 0.0, "z": 8.5, "w": 7.5, "d": 1.0},
	{"x": 8.125, "z": 8.5, "w": 1.75, "d": 1.0},
	# Close off the 4 wing openings for this standalone Hub walkthrough
	{"x": -9.0, "z": 0.0, "w": 0.5, "d": 5.0},
	{"x": 9.0, "z": 0.0, "w": 0.5, "d": 3.5},
	{"x": -5.5, "z": 9.0, "w": 3.5, "d": 0.5},
	{"x": 5.5, "z": 9.0, "w": 3.5, "d": 0.5},
]

const PILLAR_COORDS := [
	Vector2(-4.0, -4.0),
	Vector2(4.0, -4.0),
	Vector2(-4.0, 4.0),
	Vector2(4.0, 4.0),
]

const WALL_TORCHES := [
	{"pos": Vector3(-6.8, 2.55, -7.9), "off": Vector3(0.0, 0.0, 0.16)},
	{"pos": Vector3(6.8, 2.55, -7.9), "off": Vector3(0.0, 0.0, 0.16)},
	{"pos": Vector3(-7.9, 2.55, -6.4), "off": Vector3(0.16, 0.0, 0.0)},
	{"pos": Vector3(7.9, 2.55, -6.4), "off": Vector3(-0.16, 0.0, 0.0)},
]


func _ready() -> void:
	_rebuild_hub()
	if not Engine.is_editor_hint():
		var parent := get_parent()
		if parent is NavigationRegion3D:
			# Bake Godot's 3D NavMesh synchronously once Hub geometry is built
			(parent as NavigationRegion3D).bake_navigation_mesh(false)


func _rebuild_hub() -> void:
	for child in get_children():
		remove_child(child)
		child.queue_free()

	_build_floor_and_ceiling()
	_build_walls()
	_build_pillars()
	_build_ceiling_rafters()
	_build_vault_gate()
	_build_wall_torches()
	_build_hanging_lantern()


func _make_mat(color: Color, roughness := 0.88, metallic := 0.05) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = roughness
	mat.metallic = metallic
	return mat


func _add_static_box(parent: Node3D, pos: Vector3, size: Vector3, mat: Material, cast_shadow := true) -> StaticBody3D:
	var body := StaticBody3D.new()
	body.position = pos

	var mesh_inst := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	mesh_inst.mesh = box
	mesh_inst.material_override = mat
	mesh_inst.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast_shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	body.add_child(mesh_inst)

	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	col.shape = shape
	body.add_child(col)

	parent.add_child(body)
	return body


func _build_floor_and_ceiling() -> void:
	var root := Node3D.new()
	root.name = "FloorAndCeiling"
	add_child(root)

	# Base slate floor (with 3D collision)
	_add_static_box(root, Vector3(0.0, -0.1, 0.0), Vector3(19.0, 0.2, 19.0), _make_mat(COLOR_FLOOR, 0.92, 0.04), false)

	# Staggered Hub flagstones (matching LanternholdLevel.ts)
	var slab_index := 0
	for row in range(8):
		var stagger := 0.0 if row % 2 == 0 else 1.6
		var edge := -8.0 - stagger
		while edge < 8.0:
			var start_x := maxf(-8.0, edge)
			var end_x := minf(8.0, edge + 3.2)
			var width := end_x - start_x - 0.036
			if width > 0.05:
				var shade := 0.86 + float((row * 7 + slab_index * 3) % 9) * 0.024
				var slab := MeshInstance3D.new()
				var box := BoxMesh.new()
				box.size = Vector3(width, 0.024, 1.965)
				slab.mesh = box
				slab.material_override = _make_mat(COLOR_SLAB * shade, 0.94, 0.03)
				slab.position = Vector3((start_x + end_x) * 0.5, 0.012, -7.0 + float(row) * 2.0)
				slab.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				root.add_child(slab)
				slab_index += 1
			edge += 3.2

	# Indoor ceiling + warm recessed coffered bay above the lantern
	_add_static_box(root, Vector3(0.0, WALL_H + 0.1, 0.0), Vector3(19.0, 0.2, 19.0), _make_mat(COLOR_CEILING, 0.92, 0.02), false)

	var coffer := MeshInstance3D.new()
	var coffer_mesh := PlaneMesh.new()
	coffer_mesh.size = Vector2(8.2, 8.2)
	coffer.mesh = coffer_mesh
	coffer.material_override = _make_mat(COLOR_COFFER, 0.85, 0.04)
	coffer.position = Vector3(0.0, WALL_H - 0.02, 0.0)
	coffer.rotation_degrees.x = 180.0
	coffer.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(coffer)


func _build_walls() -> void:
	var root := Node3D.new()
	root.name = "Walls"
	add_child(root)

	var mortar_mat := _make_mat(COLOR_HUB_STONE * 0.72, 0.94, 0.02)
	var stone_mats: Array[StandardMaterial3D] = [
		_make_mat(COLOR_HUB_STONE * 0.94, 0.88, 0.05),
		_make_mat(COLOR_HUB_STONE * 1.00, 0.86, 0.05),
		_make_mat(COLOR_HUB_STONE * 1.07, 0.85, 0.05),
	]

	var seed_val := 7719
	for w in HUB_WALLS:
		var cx: float = w["x"]
		var cz: float = w["z"]
		var ww: float = w["w"]
		var wd: float = w["d"]
		_add_static_box(root, Vector3(cx, WALL_H * 0.5, cz), Vector3(ww, WALL_H, wd), mortar_mat, true)

		# Raised hand-cut stone blocks along the interior wall faces
		var along_x := ww >= wd
		var span := ww if along_x else wd
		var thickness := wd if along_x else ww
		if span < 1.2:
			continue

		var rows := 5
		var row_h := WALL_H / float(rows)
		for r in range(rows):
			var cols := maxi(2, int(round(span / 1.35)))
			var col_w := (span - 0.08) / float(cols)
			var offset := (col_w * 0.35) if (r % 2 == 1) else 0.0
			for c in range(cols):
				seed_val = (seed_val * 1664525 + 1013904223) & 0x7FFFFFFF
				var mat := stone_mats[seed_val % stone_mats.size()]
				var local_u := -span * 0.5 + 0.04 + (float(c) + 0.5) * col_w + (offset if c < cols - 1 else 0.0)
				local_u = clampf(local_u, -span * 0.5 + col_w * 0.45, span * 0.5 - col_w * 0.45)
				var protrude := 0.05 + float((seed_val >> 8) % 4) * 0.012
				var block := MeshInstance3D.new()
				var bmesh := BoxMesh.new()
				if along_x:
					bmesh.size = Vector3(col_w - 0.05, row_h - 0.05, thickness + protrude * 2.0)
					block.position = Vector3(cx + local_u, (float(r) + 0.5) * row_h, cz)
				else:
					bmesh.size = Vector3(thickness + protrude * 2.0, row_h - 0.05, col_w - 0.05)
					block.position = Vector3(cx, (float(r) + 0.5) * row_h, cz + local_u)
				block.mesh = bmesh
				block.material_override = mat
				block.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				root.add_child(block)


func _build_pillars() -> void:
	var root := Node3D.new()
	root.name = "Pillars"
	add_child(root)

	var trim_mat := _make_mat(COLOR_PILLAR_STONE * 0.95, 0.84, 0.06)
	var drum_light_mat := _make_mat(COLOR_PILLAR_STONE * 1.03, 0.84, 0.06)
	var drum_dark_mat := _make_mat(COLOR_PILLAR_STONE * 0.93, 0.84, 0.06)
	var joint_mat := _make_mat(COLOR_PILLAR_STONE * 0.68, 0.90, 0.04)

	var r := 0.7
	var oct_rot := PI / 8.0

	for coord in PILLAR_COORDS:
		var p_body := StaticBody3D.new()
		p_body.position = Vector3(coord.x, 0.0, coord.y)

		var col := CollisionShape3D.new()
		var col_shape := BoxShape3D.new()
		col_shape.size = Vector3(1.4, WALL_H, 1.4)
		col.shape = col_shape
		col.position.y = WALL_H * 0.5
		p_body.add_child(col)

		# Stepped octagonal plinth base + collar
		_add_oct_part(p_body, r * 1.18, r * 1.24, 0.34, 0.17, oct_rot, trim_mat)
		_add_oct_part(p_body, r * 0.96, r * 1.12, 0.24, 0.46, oct_rot, drum_dark_mat)

		# 5 stacked octagonal drums
		var shaft_bottom := 0.58
		var shaft_top := WALL_H - 0.62
		var drum_step := (shaft_top - shaft_bottom) / 5.0
		for i in range(5):
			var y_bot := shaft_bottom + float(i) * drum_step
			var drum_h := drum_step - 0.04
			var mat := drum_light_mat if i % 2 == 0 else drum_dark_mat
			_add_oct_part(p_body, r * 0.86, r * 0.89, drum_h, y_bot + drum_h * 0.5 + 0.02, oct_rot, mat)
			if i < 4:
				_add_oct_part(p_body, r * 0.81, r * 0.81, 0.05, y_bot + drum_step, oct_rot, joint_mat)

		# Flared capital + abacus slab
		_add_oct_part(p_body, r * 1.25, r * 0.92, 0.26, WALL_H - 0.49, oct_rot, drum_dark_mat)
		_add_oct_part(p_body, r * 1.38, r * 1.29, 0.36, WALL_H - 0.18, oct_rot, trim_mat)

		root.add_child(p_body)


func _add_oct_part(parent: Node3D, r_top: float, r_bot: float, h: float, y_center: float, rot_y: float, mat: Material) -> void:
	var inst := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = r_top
	cyl.bottom_radius = r_bot
	cyl.height = h
	cyl.radial_segments = 8
	cyl.rings = 1
	inst.mesh = cyl
	inst.material_override = mat
	inst.position.y = y_center
	inst.rotation.y = rot_y
	inst.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	parent.add_child(inst)


func _build_ceiling_rafters() -> void:
	var root := Node3D.new()
	root.name = "CeilingRafters"
	add_child(root)

	var beam_mat := _make_mat(COLOR_BEAM, 0.78, 0.04)

	for bz in [-4.0, 4.0]:
		var beam := MeshInstance3D.new()
		var box := BoxMesh.new()
		box.size = Vector3(16.0, 0.42, 0.46)
		beam.mesh = box
		beam.material_override = beam_mat
		beam.position = Vector3(0.0, WALL_H - 0.21, bz)
		beam.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		root.add_child(beam)

	for bx in [-4.0, 4.0]:
		var beam := MeshInstance3D.new()
		var box := BoxMesh.new()
		box.size = Vector3(0.46, 0.42, 16.0)
		beam.mesh = box
		beam.material_override = beam_mat
		beam.position = Vector3(bx, WALL_H - 0.21, 0.0)
		beam.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		root.add_child(beam)

	for coord in PILLAR_COORDS:
		var inward_x := 1.0 if coord.x < 0.0 else -1.0
		var inward_z := 1.0 if coord.y < 0.0 else -1.0

		var brace_x := MeshInstance3D.new()
		var bx_mesh := BoxMesh.new()
		bx_mesh.size = Vector3(0.34, 1.9, 0.36)
		brace_x.mesh = bx_mesh
		brace_x.material_override = beam_mat
		brace_x.position = Vector3(coord.x + inward_x * 0.72, WALL_H - 0.94, coord.y)
		brace_x.rotation.z = inward_x * -PI / 4.0
		brace_x.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		root.add_child(brace_x)

		var brace_z := MeshInstance3D.new()
		var bz_mesh := BoxMesh.new()
		bz_mesh.size = Vector3(0.34, 1.9, 0.36)
		brace_z.mesh = bz_mesh
		brace_z.material_override = beam_mat
		brace_z.position = Vector3(coord.x, WALL_H - 0.94, coord.y + inward_z * 0.72)
		brace_z.rotation.x = inward_z * PI / 4.0
		brace_z.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		root.add_child(brace_z)


func _build_vault_gate() -> void:
	var root := Node3D.new()
	root.name = "VaultGate"
	add_child(root)

	# Closed Vault gate at North Hub opening (x: -2..2, z: -8.35)
	_add_static_box(root, Vector3(0.0, 1.9, -8.35), Vector3(4.0, 3.8, 0.35), _make_mat(COLOR_GATE_WOOD, 0.82, 0.08), true)
	_add_static_box(root, Vector3(0.0, 4.2, -8.35), Vector3(4.2, 0.8, 0.7), _make_mat(COLOR_HUB_STONE * 0.85, 0.88, 0.05), true)

	# Blue & Amber seal sockets above the Vault gate
	for info in [
		{"x": -0.95, "color": COLOR_VAULT_SEAL_BLUE},
		{"x": 0.95, "color": COLOR_VAULT_SEAL_AMBER},
	]:
		var gem := MeshInstance3D.new()
		var mesh := BoxMesh.new()
		mesh.size = Vector3(0.42, 0.42, 0.22)
		gem.mesh = mesh
		var mat := _make_mat(info["color"], 0.25, 0.1)
		mat.emission_enabled = true
		mat.emission = info["color"]
		mat.emission_energy_multiplier = 2.0
		gem.material_override = mat
		gem.position = Vector3(info["x"], 3.9, -8.0)
		gem.rotation_degrees.z = 45.0
		root.add_child(gem)


func _build_wall_torches() -> void:
	var root := Node3D.new()
	root.name = "WallTorches"
	add_child(root)

	var metal_mat := _make_mat(COLOR_CHAIN, 0.5, 0.6)
	var flame_mat := _make_mat(Color("#ffe494"), 0.25, 0.0)
	flame_mat.emission_enabled = true
	flame_mat.emission = Color("#ff9f1c")
	flame_mat.emission_energy_multiplier = 2.6

	for t in WALL_TORCHES:
		var holder := Node3D.new()
		holder.position = t["pos"]
		var off: Vector3 = t["off"]

		var bracket := MeshInstance3D.new()
		var b_mesh := BoxMesh.new()
		b_mesh.size = Vector3(0.16, 0.36, 0.16)
		bracket.mesh = b_mesh
		bracket.material_override = metal_mat
		holder.add_child(bracket)

		var cup := MeshInstance3D.new()
		var c_mesh := CylinderMesh.new()
		c_mesh.top_radius = 0.14
		c_mesh.bottom_radius = 0.08
		c_mesh.height = 0.18
		c_mesh.radial_segments = 6
		cup.mesh = c_mesh
		cup.material_override = metal_mat
		cup.position = off + Vector3(0.0, 0.14, 0.0)
		holder.add_child(cup)

		var flame := MeshInstance3D.new()
		var f_mesh := SphereMesh.new()
		f_mesh.radius = 0.13
		f_mesh.height = 0.32
		f_mesh.radial_segments = 4
		f_mesh.rings = 2
		flame.mesh = f_mesh
		flame.material_override = flame_mat
		flame.position = off + Vector3(0.0, 0.34, 0.0)
		holder.add_child(flame)

		root.add_child(holder)


func _build_hanging_lantern() -> void:
	var root := Node3D.new()
	root.name = "CentralLantern"
	add_child(root)

	var chain_mat := _make_mat(COLOR_CHAIN, 0.45, 0.68)
	var bronze_mat := _make_mat(COLOR_BRONZE, 0.4, 0.62)

	# Ceiling anchor + chain links
	var plate := MeshInstance3D.new()
	var p_mesh := CylinderMesh.new()
	p_mesh.top_radius = 0.16
	p_mesh.bottom_radius = 0.18
	p_mesh.height = 0.08
	p_mesh.radial_segments = 6
	plate.mesh = p_mesh
	plate.material_override = chain_mat
	plate.position = Vector3(0.0, WALL_H - 0.04, 0.0)
	root.add_child(plate)

	for i in range(4):
		var link := MeshInstance3D.new()
		var l_mesh := TorusMesh.new()
		l_mesh.inner_radius = 0.042
		l_mesh.outer_radius = 0.085
		l_mesh.rings = 8
		l_mesh.ring_segments = 6
		link.mesh = l_mesh
		link.material_override = chain_mat
		link.position = Vector3(0.0, WALL_H - 0.16 - float(i) * 0.16, 0.0)
		link.rotation_degrees.x = 90.0
		link.rotation_degrees.y = 0.0 if i % 2 == 0 else 90.0
		root.add_child(link)

	# Glowing octahedron lantern core (approximated cleanly with 4-segment sphere)
	var core := MeshInstance3D.new()
	var core_mesh := SphereMesh.new()
	core_mesh.radius = 0.54
	core_mesh.height = 1.08
	core_mesh.radial_segments = 4
	core_mesh.rings = 1
	core.mesh = core_mesh
	var core_mat := _make_mat(Color("#ffd966"), 0.25, 0.05)
	core_mat.emission_enabled = true
	core_mat.emission = Color("#ffaa33")
	core_mat.emission_energy_multiplier = 2.4
	core.material_override = core_mat
	core.position = Vector3(0.0, WALL_H - 1.38, 0.0)
	core.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(core)

	# Top & bottom bronze finials (disable cast_shadow so hardware inside the lantern doesn't block the OmniLight3D)
	var top_ring := MeshInstance3D.new()
	var tr_mesh := CylinderMesh.new()
	tr_mesh.top_radius = 0.08
	tr_mesh.bottom_radius = 0.12
	tr_mesh.height = 0.12
	tr_mesh.radial_segments = 6
	top_ring.mesh = tr_mesh
	top_ring.material_override = bronze_mat
	top_ring.position = Vector3(0.0, WALL_H - 0.80, 0.0)
	top_ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(top_ring)

	var bot_finial := MeshInstance3D.new()
	var bf_mesh := CylinderMesh.new()
	bf_mesh.top_radius = 0.09
	bf_mesh.bottom_radius = 0.01
	bf_mesh.height = 0.14
	bf_mesh.radial_segments = 4
	bot_finial.mesh = bf_mesh
	bot_finial.material_override = bronze_mat
	bot_finial.position = Vector3(0.0, WALL_H - 1.96, 0.0)
	bot_finial.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(bot_finial)
