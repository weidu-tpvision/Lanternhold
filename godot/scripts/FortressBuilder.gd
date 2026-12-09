@tool
extends Node3D
## Procedurally constructs the entire Lanternhold fortress from LevelData:
## Hub, Entrance/Exit Hall & Outdoor Courtyard, Blue Cistern (animated water shader),
## Amber Forge (anvil + GPU rising embers), Wing Connector, Vault, and Service Passage.
## Marked @tool so the full 3D fortress renders directly in the Godot Editor viewport.

const WALL_H := LevelData.WALL_H

const COLOR_FLOOR_HUB := Color("#727f98")
const COLOR_SLAB_HUB := Color("#818da4")
const COLOR_FLOOR_CISTERN := Color("#4c6478")
const COLOR_FLOOR_FORGE := Color("#5c4a44")
const COLOR_FLOOR_VAULT := Color("#524a6e")
const COLOR_FLOOR_SERVICE := Color("#6b655c")
const COLOR_FLOOR_COURTYARD := Color("#5e785a")
const COLOR_CEILING := Color("#3b3538")
const COLOR_COFFER := Color("#8d8478")
const COLOR_BEAM := Color("#d9a36a")
const COLOR_BRONZE := Color("#8f6632")
const COLOR_CHAIN := Color("#3b3d4a")
const COLOR_SEAL_BLUE := Color("#4ecbff")
const COLOR_SEAL_AMBER := Color("#ffb24a")
const COLOR_VAULT_CRYSTAL := Color("#b37aff")

const CisternWaterShader := preload("res://shaders/cistern_water.gdshader")

const HUB_PILLARS := [
	Vector2(-4.0, -4.0),
	Vector2(4.0, -4.0),
	Vector2(-4.0, 4.0),
	Vector2(4.0, 4.0),
]

const WALL_TORCHES := [
	# Hub
	{"pos": Vector3(-6.8, 2.55, -7.9), "off": Vector3(0.0, 0.0, 0.16), "color": Color("#ff9f1c")},
	{"pos": Vector3(6.8, 2.55, -7.9), "off": Vector3(0.0, 0.0, 0.16), "color": Color("#ff9f1c")},
	{"pos": Vector3(-7.9, 2.55, -6.4), "off": Vector3(0.16, 0.0, 0.0), "color": Color("#ff9f1c")},
	{"pos": Vector3(7.9, 2.55, -6.4), "off": Vector3(-0.16, 0.0, 0.0), "color": Color("#ff9f1c")},
	# Blue Cistern cool lanterns
	{"pos": Vector3(-15.9, 2.6, 16.5), "off": Vector3(0.16, 0.0, 0.0), "color": Color("#4ecbff")},
	{"pos": Vector3(-15.9, 2.6, 23.5), "off": Vector3(0.16, 0.0, 0.0), "color": Color("#4ecbff")},
	{"pos": Vector3(-9.75, 2.6, 25.9), "off": Vector3(0.0, 0.0, -0.16), "color": Color("#4ecbff")},
	# Amber Forge braziers
	{"pos": Vector3(15.9, 2.6, 16.5), "off": Vector3(-0.16, 0.0, 0.0), "color": Color("#ff8826")},
	{"pos": Vector3(15.9, 2.6, 23.5), "off": Vector3(-0.16, 0.0, 0.0), "color": Color("#ff8826")},
	{"pos": Vector3(9.75, 2.6, 25.9), "off": Vector3(0.0, 0.0, -0.16), "color": Color("#ff8826")},
	# Vault crystal sconces
	{"pos": Vector3(-7.9, 2.7, -19.5), "off": Vector3(0.16, 0.0, 0.0), "color": Color("#b37aff")},
	{"pos": Vector3(7.9, 2.7, -23.2), "off": Vector3(-0.16, 0.0, 0.0), "color": Color("#b37aff")},
	{"pos": Vector3(-4.0, 2.7, -25.9), "off": Vector3(0.0, 0.0, 0.16), "color": Color("#b37aff")},
	{"pos": Vector3(4.0, 2.7, -25.9), "off": Vector3(0.0, 0.0, 0.16), "color": Color("#b37aff")},
]

var _mat_cache: Dictionary = {}


func _ready() -> void:
	_rebuild_fortress()
	if not Engine.is_editor_hint():
		var parent := get_parent()
		if parent is NavigationRegion3D:
			(parent as NavigationRegion3D).bake_navigation_mesh(false)


func _rebuild_fortress() -> void:
	_mat_cache.clear()
	for child in get_children():
		remove_child(child)
		child.queue_free()

	_build_floors_and_ceilings()
	_build_all_walls()
	_build_hub_ornaments()
	_build_archways_and_sightlines()
	_build_cistern_features()
	_build_forge_features()
	_build_vault_features()
	_build_courtyard_features()
	_build_wall_torches()
	_build_atmospheric_particles()


func _make_mat(color: Color, roughness := 0.88, metallic := 0.05) -> StandardMaterial3D:
	var key := "%s_%.2f_%.2f" % [color.to_html(), roughness, metallic]
	if _mat_cache.has(key):
		return _mat_cache[key]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = roughness
	mat.metallic = metallic
	_mat_cache[key] = mat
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


func _add_visual_box(parent: Node3D, pos: Vector3, size: Vector3, mat: Material, cast_shadow := false) -> MeshInstance3D:
	var inst := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	inst.mesh = box
	inst.material_override = mat
	inst.position = pos
	inst.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast_shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(inst)
	return inst


func _build_floors_and_ceilings() -> void:
	var root := Node3D.new()
	root.name = "FloorsAndCeilings"
	add_child(root)

	# Continuous collision floor slab covering the entire fortress footprint
	# X: -23..17 (width 40, center -3), Z: -27..27 (depth 54, center 0)
	_add_static_box(root, Vector3(-3.0, -0.1, 0.0), Vector3(42.0, 0.2, 56.0), _make_mat(COLOR_FLOOR_HUB, 0.92, 0.04), false)

	# Room-tinted visual floor overlays (slightly raised 0.01m so each zone reads cleanly)
	_add_visual_box(root, Vector3(-9.75, 0.008, 20.0), Vector3(13.5, 0.016, 13.0), _make_mat(COLOR_FLOOR_CISTERN, 0.72, 0.08))
	_add_visual_box(root, Vector3(9.75, 0.008, 20.0), Vector3(13.5, 0.016, 13.0), _make_mat(COLOR_FLOOR_FORGE, 0.88, 0.06))
	_add_visual_box(root, Vector3(0.0, 0.008, 20.0), Vector3(6.5, 0.016, 4.5), _make_mat(COLOR_FLOOR_HUB * 0.9, 0.90, 0.04))
	_add_visual_box(root, Vector3(0.0, 0.008, -19.5), Vector3(17.0, 0.016, 14.0), _make_mat(COLOR_FLOOR_VAULT, 0.82, 0.08))
	_add_visual_box(root, Vector3(13.75, 0.008, -9.5), Vector3(4.5, 0.016, 23.0), _make_mat(COLOR_FLOOR_SERVICE, 0.92, 0.03))
	_add_visual_box(root, Vector3(-18.5, 0.008, 0.0), Vector3(8.0, 0.016, 7.0), _make_mat(COLOR_FLOOR_COURTYARD, 0.95, 0.02))

	# Staggered Hub flagstones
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
				_add_visual_box(
					root,
					Vector3((start_x + end_x) * 0.5, 0.012, -7.0 + float(row) * 2.0),
					Vector3(width, 0.024, 1.965),
					_make_mat(COLOR_SLAB_HUB * shade, 0.94, 0.03)
				)
				slab_index += 1
			edge += 3.2

	# Indoor ceilings (leaving the outdoor courtyard x: -23..-15 open to the sky!)
	var ceil_mat := _make_mat(COLOR_CEILING, 0.92, 0.02)
	# Hub + Corridors + Cistern + Forge + Vault + Service Passage (x: -17..17, z: -27..27)
	_add_static_box(root, Vector3(0.0, WALL_H + 0.1, 0.0), Vector3(34.0, 0.2, 54.0), ceil_mat, false)

	# Warm recessed coffered bay above the Hub lantern
	var coffer := MeshInstance3D.new()
	var coffer_mesh := PlaneMesh.new()
	coffer_mesh.size = Vector2(8.2, 8.2)
	coffer.mesh = coffer_mesh
	coffer.material_override = _make_mat(COLOR_COFFER, 0.85, 0.04)
	coffer.position = Vector3(0.0, WALL_H - 0.02, 0.0)
	coffer.rotation_degrees.x = 180.0
	coffer.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(coffer)


func _build_all_walls() -> void:
	var root := Node3D.new()
	root.name = "Walls"
	add_child(root)

	var seed_val := 7719
	for w in LevelData.get_walls():
		var cx: float = w["x"]
		var cz: float = w["z"]
		var ww: float = w["width"]
		var wd: float = w["depth"]
		var wh: float = w["height"]
		var col: Color = w["color"]

		# Skip the 4 Hub pillars here — we render them as sculpted octagonal columns below
		if absf(ww - 1.4) < 0.05 and absf(wd - 1.4) < 0.05 and absf(cx) == 4.0 and absf(cz) == 4.0:
			continue

		var mortar_mat := _make_mat(col * 0.74, 0.94, 0.02)
		_add_static_box(root, Vector3(cx, wh * 0.5, cz), Vector3(ww, wh, wd), mortar_mat, true)

		# Hand-cut raised stone courses on tall walls (skip low basin/anvil/courtyard back wall)
		var along_x := ww >= wd
		var span := ww if along_x else wd
		var thickness := wd if along_x else ww
		if span < 1.3 or wh < 1.8:
			continue

		var stone_mats: Array[StandardMaterial3D] = [
			_make_mat(col * 0.93, 0.88, 0.05),
			_make_mat(col * 1.00, 0.86, 0.05),
			_make_mat(col * 1.07, 0.85, 0.05),
		]
		var rows := maxi(2, int(round(wh / 0.92)))
		var row_h := wh / float(rows)
		for r in range(rows):
			var cols := maxi(2, int(round(span / 1.5)))
			var col_w := (span - 0.08) / float(cols)
			var offset := (col_w * 0.35) if (r % 2 == 1) else 0.0
			for c in range(cols):
				seed_val = (seed_val * 1664525 + 1013904223) & 0x7FFFFFFF
				var mat := stone_mats[seed_val % stone_mats.size()]
				var local_u := -span * 0.5 + 0.04 + (float(c) + 0.5) * col_w + (offset if c < cols - 1 else 0.0)
				local_u = clampf(local_u, -span * 0.5 + col_w * 0.45, span * 0.5 - col_w * 0.45)
				var protrude := 0.045 + float((seed_val >> 8) % 4) * 0.012
				var size := Vector3(col_w - 0.05, row_h - 0.05, thickness + protrude * 2.0) if along_x else Vector3(thickness + protrude * 2.0, row_h - 0.05, col_w - 0.05)
				var pos := Vector3(cx + local_u, (float(r) + 0.5) * row_h, cz) if along_x else Vector3(cx, (float(r) + 0.5) * row_h, cz + local_u)
				_add_visual_box(root, pos, size, mat, false)


func _build_hub_ornaments() -> void:
	var root := Node3D.new()
	root.name = "HubOrnaments"
	add_child(root)

	# Sculpted octagonal Hub pillars
	var p_col: Color = LevelData.COLORS["pillar_stone"]
	var trim_mat := _make_mat(p_col * 0.95, 0.84, 0.06)
	var drum_light_mat := _make_mat(p_col * 1.03, 0.84, 0.06)
	var drum_dark_mat := _make_mat(p_col * 0.93, 0.84, 0.06)
	var joint_mat := _make_mat(p_col * 0.68, 0.90, 0.04)
	var r := 0.7
	var oct_rot := PI / 8.0

	for coord in HUB_PILLARS:
		var p_body := StaticBody3D.new()
		p_body.position = Vector3(coord.x, 0.0, coord.y)

		var col := CollisionShape3D.new()
		var col_shape := BoxShape3D.new()
		col_shape.size = Vector3(1.4, WALL_H, 1.4)
		col.shape = col_shape
		col.position.y = WALL_H * 0.5
		p_body.add_child(col)

		_add_oct_part(p_body, r * 1.18, r * 1.24, 0.34, 0.17, oct_rot, trim_mat)
		_add_oct_part(p_body, r * 0.96, r * 1.12, 0.24, 0.46, oct_rot, drum_dark_mat)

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

		_add_oct_part(p_body, r * 1.25, r * 0.92, 0.26, WALL_H - 0.49, oct_rot, drum_dark_mat)
		_add_oct_part(p_body, r * 1.38, r * 1.29, 0.36, WALL_H - 0.18, oct_rot, trim_mat)
		root.add_child(p_body)

	# Ceiling rafters & diagonal braces
	var beam_mat := _make_mat(COLOR_BEAM, 0.78, 0.04)
	for bz in [-4.0, 4.0]:
		_add_visual_box(root, Vector3(0.0, WALL_H - 0.21, bz), Vector3(16.0, 0.42, 0.46), beam_mat, true)
	for bx in [-4.0, 4.0]:
		_add_visual_box(root, Vector3(bx, WALL_H - 0.21, 0.0), Vector3(0.46, 0.42, 16.0), beam_mat, true)

	for coord in HUB_PILLARS:
		var inward_x := 1.0 if coord.x < 0.0 else -1.0
		var inward_z := 1.0 if coord.y < 0.0 else -1.0
		var brace_x := _add_visual_box(root, Vector3(coord.x + inward_x * 0.72, WALL_H - 0.94, coord.y), Vector3(0.34, 1.9, 0.36), beam_mat, true)
		brace_x.rotation.z = inward_x * -PI / 4.0
		var brace_z := _add_visual_box(root, Vector3(coord.x, WALL_H - 0.94, coord.y + inward_z * 0.72), Vector3(0.34, 1.9, 0.36), beam_mat, true)
		brace_z.rotation.x = inward_z * PI / 4.0

	# Central hanging lantern
	_build_hanging_lantern(root, Vector3(0.0, WALL_H, 0.0), Color("#ffd966"), Color("#ffaa33"))


func _build_archways_and_sightlines() -> void:
	var root := Node3D.new()
	root.name = "ArchwaysAndSightlines"
	add_child(root)

	var lintel_mat := _make_mat(LevelData.COLORS["hub_stone"] * 0.84, 0.88, 0.05)

	# Lintel beams above corridor openings (x, z, w, d)
	var lintels := [
		{"pos": Vector3(0.0, 4.2, -8.5), "size": Vector3(4.4, 0.8, 1.15)}, # Vault entrance
		{"pos": Vector3(-5.5, 4.2, 8.5), "size": Vector3(3.8, 0.8, 1.15)}, # Cistern entrance
		{"pos": Vector3(5.5, 4.2, 8.5), "size": Vector3(3.8, 0.8, 1.15)}, # Forge entrance
		{"pos": Vector3(-8.5, 4.2, 0.0), "size": Vector3(1.15, 0.8, 5.2)}, # Exit hall
		{"pos": Vector3(8.5, 4.2, 0.0), "size": Vector3(1.15, 0.8, 3.8)}, # Service passage return
		{"pos": Vector3(8.5, 4.2, -19.0), "size": Vector3(1.15, 0.8, 3.8)}, # Vault -> Service passage
	]
	for l in lintels:
		_add_static_box(root, l["pos"], l["size"], lintel_mat, true)

	# Glowing color-coded landmark gems above Hub doorways so players read wings instantly
	_add_emissive_gem(root, Vector3(-0.95, 3.9, -7.95), COLOR_SEAL_BLUE, 0.42)
	_add_emissive_gem(root, Vector3(0.95, 3.9, -7.95), COLOR_SEAL_AMBER, 0.42)
	_add_emissive_gem(root, Vector3(-5.5, 3.95, 7.95), COLOR_SEAL_BLUE, 0.48)
	_add_emissive_gem(root, Vector3(5.5, 3.95, 7.95), COLOR_SEAL_AMBER, 0.48)


func _build_cistern_features() -> void:
	var root := Node3D.new()
	root.name = "CisternFeatures"
	add_child(root)

	# Animated Godot ShaderMaterial water surface inside the Cistern Basin
	var water := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(LevelData.CISTERN_BASIN["width"] - 0.36, LevelData.CISTERN_BASIN["depth"] - 0.36)
	plane.subdivide_width = 16
	plane.subdivide_depth = 20
	water.mesh = plane
	var water_mat := ShaderMaterial.new()
	water_mat.shader = CisternWaterShader
	water.material_override = water_mat
	water.position = Vector3(LevelData.CISTERN_BASIN["x"], LevelData.CISTERN_BASIN["height"] + 0.02, LevelData.CISTERN_BASIN["z"])
	water.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(water)

	# Stone rim coping around the water basin
	var rim_mat := _make_mat(Color("#7fa4bd"), 0.72, 0.08)
	var bx: float = LevelData.CISTERN_BASIN["x"]
	var bz: float = LevelData.CISTERN_BASIN["z"]
	var bw: float = LevelData.CISTERN_BASIN["width"]
	var bd: float = LevelData.CISTERN_BASIN["depth"]
	var bh: float = LevelData.CISTERN_BASIN["height"]
	_add_visual_box(root, Vector3(bx, bh + 0.04, bz - bd * 0.5 + 0.12), Vector3(bw + 0.12, 0.12, 0.24), rim_mat)
	_add_visual_box(root, Vector3(bx, bh + 0.04, bz + bd * 0.5 - 0.12), Vector3(bw + 0.12, 0.12, 0.24), rim_mat)
	_add_visual_box(root, Vector3(bx - bw * 0.5 + 0.12, bh + 0.04, bz), Vector3(0.24, 0.12, bd), rim_mat)
	_add_visual_box(root, Vector3(bx + bw * 0.5 - 0.12, bh + 0.04, bz), Vector3(0.24, 0.12, bd), rim_mat)


func _build_forge_features() -> void:
	var root := Node3D.new()
	root.name = "ForgeFeatures"
	add_child(root)

	# Glowing molten ember hearth on top of the Forge anvil/hearth block (x: 12.0, z: 20.0)
	var ember_mat := _make_mat(Color("#ff6a1a"), 0.35, 0.1)
	ember_mat.emission_enabled = true
	ember_mat.emission = Color("#ff7b1c")
	ember_mat.emission_energy_multiplier = 3.0
	_add_visual_box(root, Vector3(12.0, 1.18, 20.0), Vector3(1.15, 0.12, 1.15), ember_mat)

	# Forge wall chimney hood on east wall
	var hood_mat := _make_mat(Color("#473b38"), 0.85, 0.25)
	_add_visual_box(root, Vector3(15.3, 3.2, 20.0), Vector3(1.4, 2.2, 3.4), hood_mat, true)


func _build_vault_features() -> void:
	var root := Node3D.new()
	root.name = "VaultFeatures"
	add_child(root)

	# Hanging royal crystal chandelier in the Vault center
	_build_hanging_lantern(root, Vector3(0.0, WALL_H, -19.2), Color("#d7b5ff"), COLOR_VAULT_CRYSTAL)

	# Decorative purple floor runner from Vault entrance to Mara's cell alcove
	_add_visual_box(root, Vector3(0.0, 0.018, -19.5), Vector3(2.8, 0.014, 12.0), _make_mat(Color("#4a2d6b"), 0.9, 0.02))


func _build_courtyard_features() -> void:
	var root := Node3D.new()
	root.name = "CourtyardFeatures"
	add_child(root)

	# Stylized storybook pine silhouettes framing the outdoor victory courtyard
	# Inner courtyard walls are at z = ±2.5 and x = -22.0; keep inner trees cleanly clear of walls
	var trunk_mat := _make_mat(Color("#5e412c"), 0.9, 0.02)
	var foliage_mat := _make_mat(Color("#3b6e4c"), 0.85, 0.02)
	var tree_specs := [
		# Two compact inner courtyard pines (radius 0.64 -> clear of z=±2.5 and x=-22.0)
		{"pos": Vector3(-17.8, 0.0, -1.68), "r": 0.64, "h": 2.1},
		{"pos": Vector3(-18.6, 0.0, 1.68), "r": 0.64, "h": 2.1},
		# Taller scenic backdrop pines outside the low courtyard parapet walls
		{"pos": Vector3(-24.4, 0.0, -2.6), "r": 1.15, "h": 3.4},
		{"pos": Vector3(-24.4, 0.0, 2.6), "r": 1.15, "h": 3.4},
		{"pos": Vector3(-20.2, 0.0, -4.8), "r": 1.05, "h": 3.1},
		{"pos": Vector3(-20.2, 0.0, 4.8), "r": 1.05, "h": 3.1},
	]
	for t in tree_specs:
		var pos: Vector3 = t["pos"]
		var r: float = t["r"]
		var h: float = t["h"]

		var trunk := MeshInstance3D.new()
		var tc := CylinderMesh.new()
		tc.top_radius = 0.13
		tc.bottom_radius = 0.19
		tc.height = 1.3
		tc.radial_segments = 6
		trunk.mesh = tc
		trunk.material_override = trunk_mat
		trunk.position = pos + Vector3(0.0, 0.65, 0.0)
		root.add_child(trunk)

		var crown := MeshInstance3D.new()
		var cc := CylinderMesh.new()
		cc.top_radius = 0.04
		cc.bottom_radius = r
		cc.height = h
		cc.radial_segments = 6
		crown.mesh = cc
		crown.material_override = foliage_mat
		crown.position = pos + Vector3(0.0, 1.2 + h * 0.5, 0.0)
		root.add_child(crown)


func _build_wall_torches() -> void:
	var root := Node3D.new()
	root.name = "WallTorches"
	add_child(root)

	var metal_mat := _make_mat(COLOR_CHAIN, 0.5, 0.6)
	for t in WALL_TORCHES:
		var holder := Node3D.new()
		holder.position = t["pos"]
		var off: Vector3 = t["off"]
		var flame_color: Color = t["color"]

		_add_visual_box(holder, Vector3.ZERO, Vector3(0.16, 0.36, 0.16), metal_mat)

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
		var flame_mat := StandardMaterial3D.new()
		flame_mat.albedo_color = flame_color.lightened(0.35)
		flame_mat.emission_enabled = true
		flame_mat.emission = flame_color
		flame_mat.emission_energy_multiplier = 2.8
		flame.material_override = flame_mat
		flame.position = off + Vector3(0.0, 0.34, 0.0)
		holder.add_child(flame)

		root.add_child(holder)


func _build_atmospheric_particles() -> void:
	var root := Node3D.new()
	root.name = "AtmosphericParticles"
	add_child(root)

	# 1. Amber Forge rising embers (Godot GPUParticles3D)
	var embers := GPUParticles3D.new()
	embers.position = Vector3(12.0, 1.35, 20.0)
	embers.amount = 36
	embers.lifetime = 2.6
	embers.visibility_aabb = AABB(Vector3(-4, -1, -4), Vector3(8, 6, 8))
	var ember_proc := ParticleProcessMaterial.new()
	ember_proc.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	ember_proc.emission_box_extents = Vector3(1.2, 0.2, 1.2)
	ember_proc.direction = Vector3(0.0, 1.0, 0.0)
	ember_proc.spread = 22.0
	ember_proc.initial_velocity_min = 0.65
	ember_proc.initial_velocity_max = 1.35
	ember_proc.gravity = Vector3(0.0, 0.25, 0.0)
	ember_proc.scale_min = 0.6
	ember_proc.scale_max = 1.2
	embers.process_material = ember_proc
	var ember_quad := BoxMesh.new()
	ember_quad.size = Vector3(0.045, 0.045, 0.045)
	var ember_mat := StandardMaterial3D.new()
	ember_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	ember_mat.albedo_color = Color("#ffd27a")
	ember_mat.emission_enabled = true
	ember_mat.emission = Color("#ff8826")
	ember_mat.emission_energy_multiplier = 3.5
	ember_quad.material = ember_mat
	embers.draw_pass_1 = ember_quad
	root.add_child(embers)

	# 2. Floating warm lantern dust motes in the Hub
	var motes := GPUParticles3D.new()
	motes.position = Vector3(0.0, 2.2, 0.0)
	motes.amount = 28
	motes.lifetime = 5.0
	motes.visibility_aabb = AABB(Vector3(-7, -2, -7), Vector3(14, 5, 14))
	var mote_proc := ParticleProcessMaterial.new()
	mote_proc.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	mote_proc.emission_box_extents = Vector3(5.5, 1.5, 5.5)
	mote_proc.direction = Vector3(0.0, 1.0, 0.0)
	mote_proc.spread = 180.0
	mote_proc.initial_velocity_min = 0.04
	mote_proc.initial_velocity_max = 0.12
	mote_proc.gravity = Vector3.ZERO
	motes.process_material = mote_proc
	var mote_mesh := BoxMesh.new()
	mote_mesh.size = Vector3(0.03, 0.03, 0.03)
	var mote_mat := StandardMaterial3D.new()
	mote_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mote_mat.albedo_color = Color(1.0, 0.9, 0.65, 0.75)
	mote_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mote_mesh.material = mote_mat
	motes.draw_pass_1 = mote_mesh
	root.add_child(motes)


func _build_hanging_lantern(parent: Node3D, ceiling_pos: Vector3, core_albedo: Color, core_emission: Color) -> void:
	var root := Node3D.new()
	root.position = ceiling_pos
	parent.add_child(root)

	var chain_mat := _make_mat(COLOR_CHAIN, 0.45, 0.68)
	var bronze_mat := _make_mat(COLOR_BRONZE, 0.4, 0.62)

	var plate := MeshInstance3D.new()
	var p_mesh := CylinderMesh.new()
	p_mesh.top_radius = 0.16
	p_mesh.bottom_radius = 0.18
	p_mesh.height = 0.08
	p_mesh.radial_segments = 6
	plate.mesh = p_mesh
	plate.material_override = chain_mat
	plate.position.y = -0.04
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
		link.position.y = -0.16 - float(i) * 0.16
		link.rotation_degrees.x = 90.0
		link.rotation_degrees.y = 0.0 if i % 2 == 0 else 90.0
		root.add_child(link)

	var core := MeshInstance3D.new()
	var core_mesh := SphereMesh.new()
	core_mesh.radius = 0.54
	core_mesh.height = 1.08
	core_mesh.radial_segments = 4
	core_mesh.rings = 1
	core.mesh = core_mesh
	var core_mat := StandardMaterial3D.new()
	core_mat.albedo_color = core_albedo
	core_mat.roughness = 0.25
	core_mat.emission_enabled = true
	core_mat.emission = core_emission
	core_mat.emission_energy_multiplier = 2.4
	core.material_override = core_mat
	core.position.y = -1.38
	core.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(core)

	var top_ring := MeshInstance3D.new()
	var tr_mesh := CylinderMesh.new()
	tr_mesh.top_radius = 0.08
	tr_mesh.bottom_radius = 0.12
	tr_mesh.height = 0.12
	tr_mesh.radial_segments = 6
	top_ring.mesh = tr_mesh
	top_ring.material_override = bronze_mat
	top_ring.position.y = -0.80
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
	bot_finial.position.y = -1.96
	bot_finial.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(bot_finial)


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


func _add_emissive_gem(parent: Node3D, pos: Vector3, color: Color, sz: float) -> void:
	var gem := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = Vector3(sz, sz, 0.22)
	gem.mesh = mesh
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = 0.25
	mat.emission_enabled = true
	mat.emission = color
	mat.emission_energy_multiplier = 2.2
	gem.material_override = mat
	gem.position = pos
	gem.rotation_degrees.z = 45.0
	parent.add_child(gem)
