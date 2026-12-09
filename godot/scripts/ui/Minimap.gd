class_name Minimap
extends Control
## Toggleable (M / Gamepad Select) 2D top-right fortress minimap drawn via Godot _draw().
## Displays fortress walls, Blue/Amber seals, Mara, active enemies, and player facing cone.

const MAP_MIN_X := -23.5
const MAP_MAX_X := 17.5
const MAP_MIN_Z := -27.5
const MAP_MAX_Z := 27.5

var _walls: Array[Dictionary] = []


func _ready() -> void:
	_walls = LevelData.get_walls()
	custom_minimum_size = Vector2(204, 248)
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func _process(_delta: float) -> void:
	if visible:
		queue_redraw()


func _world_to_map(wx: float, wz: float) -> Vector2:
	var pad := 10.0
	var inner_w := size.x - pad * 2.0
	var inner_h := size.y - pad * 2.0
	var u := (wx - MAP_MIN_X) / (MAP_MAX_X - MAP_MIN_X)
	var v := (wz - MAP_MIN_Z) / (MAP_MAX_Z - MAP_MIN_Z)
	return Vector2(pad + u * inner_w, pad + v * inner_h)


func _draw() -> void:
	# Background card
	draw_rect(Rect2(Vector2.ZERO, size), Color(0.06, 0.08, 0.13, 0.78), true)
	draw_rect(Rect2(Vector2.ZERO, size), Color(0.55, 0.65, 0.85, 0.45), false, 1.5)

	var sx := (size.x - 20.0) / (MAP_MAX_X - MAP_MIN_X)
	var sz := (size.y - 20.0) / (MAP_MAX_Z - MAP_MIN_Z)

	# Static walls
	for w in _walls:
		var cx: float = w["x"]
		var cz: float = w["z"]
		var ww: float = w["width"]
		var wd: float = w["depth"]
		var tl := _world_to_map(cx - ww * 0.5, cz - wd * 0.5)
		var col: Color = (w["color"] as Color).lightened(0.15)
		col.a = 0.88
		draw_rect(Rect2(tl, Vector2(maxf(2.0, ww * sx), maxf(2.0, wd * sz))), col, true)

	# Seals
	var blue_pos := _world_to_map(-14.2, 24.0)
	draw_circle(blue_pos, 4.5, Color("#4ecbff") if not RunState.activated_seals.has("blue") else Color("#9cf0ff"))
	var amber_pos := _world_to_map(14.2, 24.0)
	draw_circle(amber_pos, 4.5, Color("#ffb24a") if not RunState.activated_seals.has("amber") else Color("#ffe0a6"))

	# Mara marker
	var mara_pos := _world_to_map(0.0, -24.2)
	if not RunState.mara_freed:
		draw_circle(mara_pos, 4.5, Color("#ffd559"))

	# Active enemies
	for enemy in get_tree().get_nodes_in_group("enemies"):
		if not (enemy is Node3D) or not (enemy as Node3D).visible:
			continue
		var ep := (enemy as Node3D).global_position
		var mp := _world_to_map(ep.x, ep.z)
		var e_col := Color("#c06eff")
		if enemy is Spitter:
			e_col = Color("#34f5c5")
		elif enemy is VaultGuardian:
			e_col = Color("#ff5533")
		draw_circle(mp, 4.2 if enemy is VaultGuardian else 3.2, e_col)

	# Player position & facing indicator
	var players := get_tree().get_nodes_in_group("player")
	if not players.is_empty() and players[0] is Node3D:
		var p := players[0] as Node3D
		var pp := _world_to_map(p.global_position.x, p.global_position.z)
		var fwd := -p.global_transform.basis.z
		var dir2 := Vector2(fwd.x, fwd.z).normalized()
		draw_line(pp, pp + dir2 * 10.0, Color("#fff5cc"), 2.0)
		draw_circle(pp, 4.0, Color("#ffe066"))
