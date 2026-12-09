class_name DoorGate
extends Node3D
## Sliding fortress gate with stone frame, glowing accent trim, StaticBody3D collision,
## smooth Tween open/close animation, and 3D spatialized sound.

@export var gate_id := ""
@export var gate_size := Vector3(3.5, 3.9, 0.45)
@export var panel_color := Color("#454c66")
@export var accent_color := Color("#4ecbff")

var is_open := false

var _panel_body: StaticBody3D
var _panel_col: CollisionShape3D
var _trim_mat: StandardMaterial3D
var _tween: Tween


func _ready() -> void:
	_build_gate()


func _build_gate() -> void:
	var is_ew := gate_size.x > gate_size.z
	var span := gate_size.x if is_ew else gate_size.z
	var thick := (gate_size.z if is_ew else gate_size.x) + 0.34
	var h := gate_size.y

	# Moving door panel + collision
	_panel_body = StaticBody3D.new()
	_panel_body.position = Vector3(0.0, h * 0.5, 0.0)
	add_child(_panel_body)

	var p_mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = gate_size
	p_mesh.mesh = box
	var p_mat := StandardMaterial3D.new()
	p_mat.albedo_color = panel_color
	p_mat.roughness = 0.72
	p_mat.metallic = 0.28
	p_mesh.material_override = p_mat
	p_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	_panel_body.add_child(p_mesh)

	_panel_col = CollisionShape3D.new()
	var col_shape := BoxShape3D.new()
	col_shape.size = gate_size
	_panel_col.shape = col_shape
	_panel_body.add_child(_panel_col)

	# Stationary frame posts + glowing rune trim
	var frame_mat := StandardMaterial3D.new()
	frame_mat.albedo_color = Color("#5c647d")
	frame_mat.roughness = 0.78
	frame_mat.metallic = 0.08

	_trim_mat = StandardMaterial3D.new()
	_trim_mat.albedo_color = accent_color
	_trim_mat.emission_enabled = true
	_trim_mat.emission = accent_color
	_trim_mat.emission_energy_multiplier = 1.6
	_trim_mat.roughness = 0.25

	var post_w := 0.32
	var post_sz := Vector3(post_w, h + 0.3, thick) if is_ew else Vector3(thick, h + 0.3, post_w)
	var trim_sz := Vector3(0.08, h - 0.1, thick + 0.06) if is_ew else Vector3(thick + 0.06, h - 0.1, 0.08)

	for side in [-1.0, 1.0]:
		var post := MeshInstance3D.new()
		var pb := BoxMesh.new()
		pb.size = post_sz
		post.mesh = pb
		post.material_override = frame_mat
		post.position = Vector3(side * (span * 0.5 + post_w * 0.35), (h + 0.3) * 0.5, 0.0) if is_ew else Vector3(0.0, (h + 0.3) * 0.5, side * (span * 0.5 + post_w * 0.35))
		add_child(post)

		var trim := MeshInstance3D.new()
		var tb := BoxMesh.new()
		tb.size = trim_sz
		trim.mesh = tb
		trim.material_override = _trim_mat
		trim.position = Vector3(side * (span * 0.5 - 0.02), h * 0.5, 0.0) if is_ew else Vector3(0.0, h * 0.5, side * (span * 0.5 - 0.02))
		add_child(trim)


func set_open(open_now: bool, silent := false) -> void:
	if is_open == open_now:
		return
	is_open = open_now
	if _panel_col:
		_panel_col.set_deferred("disabled", is_open)

	var target_y := (gate_size.y * 1.52) if is_open else (gate_size.y * 0.5)
	if _tween and _tween.is_valid():
		_tween.kill()
	_tween = create_tween()
	_tween.tween_property(_panel_body, "position:y", target_y, 0.65).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)

	if _trim_mat:
		_trim_mat.emission_energy_multiplier = 0.55 if is_open else 1.8

	if not silent:
		SoundSynth.play_sfx_3d("door", global_position + Vector3(0.0, 1.8, 0.0))
