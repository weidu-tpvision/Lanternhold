extends Node3D
## Orchestrates the full Lanternhold fortress run:
## spawns gates, seal pedestals, medkits, and Mara's cell; reacts to RunState signals;
## arms the Vault checkpoint and detects the Outdoor Courtyard victory trigger.

var _gates: Dictionary = {}
var _mara_cell: MaraCell
var _player: CharacterBody3D
var _victory_played := false


func _ready() -> void:
	var players := get_tree().get_nodes_in_group("player")
	if not players.is_empty() and players[0] is CharacterBody3D:
		_player = players[0]

	_spawn_gates()
	_spawn_seals()
	_spawn_medkits()
	_spawn_mara_cell()

	RunState.encounter_cleared.connect(_on_encounter_cleared)
	RunState.vault_opened.connect(_on_vault_opened)
	RunState.mara_freed_signal.connect(_on_mara_freed)
	RunState.exit_opened.connect(_on_exit_opened)
	RunState.phase_changed.connect(_on_phase_changed)

	# Defer run init one frame so all scene enemies are in the "enemies" group
	call_deferred("_init_run_state")


func _init_run_state() -> void:
	var enc_map := {
		"hub": [],
		"cistern": [],
		"forge": [],
		"vault": [],
		"escape": [],
	}
	for enemy in get_tree().get_nodes_in_group("enemies"):
		var enc_id: String = str(enemy.get("encounter_id"))
		var eid: String = str(enemy.get("enemy_id"))
		if enc_map.has(enc_id) and not eid.is_empty():
			enc_map[enc_id].append(eid)

	RunState.reset_run(enc_map)
	_victory_played = false
	_sync_all_gates(true)


func reset_fortress() -> void:
	for enemy in get_tree().get_nodes_in_group("enemies"):
		if enemy.has_method("respawn"):
			enemy.respawn()
	for medkit in get_tree().get_nodes_in_group("medkits"):
		if medkit.has_method("reset_pickup"):
			medkit.reset_pickup()
	if _mara_cell:
		_mara_cell.reset_cell()
	_init_run_state()


func _spawn_gates() -> void:
	var root := Node3D.new()
	root.name = "Gates"
	add_child(root)

	var specs := [
		{"id": "cistern", "pos": Vector3(-5.5, 0.0, 8.5), "size": Vector3(3.5, 3.9, 0.45), "accent": Color("#4ecbff")},
		{"id": "forge", "pos": Vector3(5.5, 0.0, 8.5), "size": Vector3(3.5, 3.9, 0.45), "accent": Color("#ffb24a")},
		{"id": "vault", "pos": Vector3(0.0, 0.0, -8.5), "size": Vector3(4.0, 3.9, 0.45), "accent": Color("#b37aff")},
		{"id": "service", "pos": Vector3(8.5, 0.0, -19.0), "size": Vector3(0.45, 3.9, 3.5), "accent": Color("#ffd27a")},
		{"id": "exit", "pos": Vector3(-8.5, 0.0, 0.0), "size": Vector3(0.45, 3.9, 5.0), "accent": Color("#59e08c")},
	]
	for s in specs:
		var gate := DoorGate.new()
		gate.name = "%sGate" % String(s["id"]).capitalize()
		gate.gate_id = s["id"]
		gate.gate_size = s["size"]
		gate.accent_color = s["accent"]
		gate.position = s["pos"]
		root.add_child(gate)
		_gates[s["id"]] = gate


func _spawn_seals() -> void:
	var root := Node3D.new()
	root.name = "Seals"
	add_child(root)

	var blue_seal := SealPedestal.new()
	blue_seal.name = "BlueSeal"
	blue_seal.seal_id = "blue"
	blue_seal.position = Vector3(-14.2, 0.0, 24.0)
	root.add_child(blue_seal)

	var amber_seal := SealPedestal.new()
	amber_seal.name = "AmberSeal"
	amber_seal.seal_id = "amber"
	amber_seal.position = Vector3(14.2, 0.0, 24.0)
	root.add_child(amber_seal)


func _spawn_medkits() -> void:
	var root := Node3D.new()
	root.name = "Medkits"
	add_child(root)

	for i in range(LevelData.get_medkit_spawns().size()):
		var spec: Dictionary = LevelData.get_medkit_spawns()[i]
		var kit := MedkitPickup.new()
		kit.name = "Medkit_%d" % i
		kit.pre_vault = bool(spec["pre_vault"])
		kit.position = spec["pos"]
		root.add_child(kit)


func _spawn_mara_cell() -> void:
	_mara_cell = MaraCell.new()
	_mara_cell.name = "MaraCell"
	_mara_cell.position = Vector3(0.0, 0.0, -24.2)
	add_child(_mara_cell)


func _sync_all_gates(silent := false) -> void:
	(_gates["cistern"] as DoorGate).set_open(RunState.wings_open(), silent)
	(_gates["forge"] as DoorGate).set_open(RunState.wings_open(), silent)
	(_gates["vault"] as DoorGate).set_open(RunState.vault_open(), silent)
	(_gates["service"] as DoorGate).set_open(RunState.mara_freed, silent)
	(_gates["exit"] as DoorGate).set_open(RunState.exit_open(), silent)


func _on_encounter_cleared(encounter_id: String) -> void:
	if encounter_id == "hub":
		(_gates["cistern"] as DoorGate).set_open(true)
		(_gates["forge"] as DoorGate).set_open(true)


func _on_vault_opened() -> void:
	(_gates["vault"] as DoorGate).set_open(true)


func _on_mara_freed() -> void:
	(_gates["service"] as DoorGate).set_open(true)
	if RunState.exit_open():
		(_gates["exit"] as DoorGate).set_open(true)


func _on_exit_opened() -> void:
	(_gates["exit"] as DoorGate).set_open(true)


func _on_phase_changed(new_phase: String) -> void:
	if new_phase == "won" and not _victory_played:
		_victory_played = true
		SoundSynth.play_sfx("victory")


func _physics_process(_delta: float) -> void:
	if _player == null or not is_instance_valid(_player):
		return
	var pos := _player.global_position

	# Arm Vault checkpoint when stepping through the Vault corridor
	if RunState.phase == "vault_open" and not RunState.checkpoint_armed:
		if LevelData.is_in_vault_checkpoint_area(pos.x, pos.z):
			RunState.arm_vault_checkpoint()

	# Outdoor Victory Courtyard trigger
	if RunState.phase == "escaping" and RunState.exit_open():
		if pos.x <= -15.5 and absf(pos.z) <= 3.0:
			RunState.try_win(_player.call("is_alive"))
