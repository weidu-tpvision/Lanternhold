extends Node
## Autoload singleton managing run progression, encounters, seals, Vault checkpoint
## snapshot/restore, combat stats, and saved personal-best clear time.
## Ported from web/src/game/RunState.ts and web/src/game/Encounter.ts with Godot signals.

signal phase_changed(new_phase: String)
signal objective_changed(text: String)
signal stars_changed(stars: int)
signal encounter_cleared(encounter_id: String)
signal seal_activated(seal_id: String)
signal vault_opened
signal mara_freed_signal
signal exit_opened
signal checkpoint_armed_signal

const RECORDS_PATH := "user://records.cfg"

var phase: String = "exploring" # exploring | vault_open | escaping | won | lost
var stars: int = 0
var mara_freed: bool = false
var checkpoint_armed: bool = false
var checkpoint_stars: int = 0

var elapsed_seconds: float = 0.0
var damage_taken_total: float = 0.0
var weak_point_hits: int = 0
var best_time_seconds: float = -1.0

var activated_seals: Dictionary = {} # seal_id -> true
var _credited_enemy_ids: Dictionary = {} # enemy_id -> true
var _pre_vault_stars: int = 0
var _encounters: Dictionary = {} # encounter_id -> { "all": Array, "defeated": Dictionary, "cleared": bool }

# Checkpoint combat stat snapshot
var _checkpoint_elapsed: float = 0.0
var _checkpoint_damage_taken: float = 0.0
var _checkpoint_weak_point_hits: int = 0


func _ready() -> void:
	_load_records()
	reset_run(LevelData.get_encounter_enemy_ids())


func reset_run(encounter_enemy_ids: Dictionary) -> void:
	phase = "exploring"
	stars = 0
	mara_freed = false
	checkpoint_armed = false
	checkpoint_stars = 0
	elapsed_seconds = 0.0
	damage_taken_total = 0.0
	weak_point_hits = 0
	activated_seals.clear()
	_credited_enemy_ids.clear()
	_pre_vault_stars = 0
	_encounters.clear()

	for enc_id in ["hub", "cistern", "forge", "vault", "escape"]:
		var ids: Array = encounter_enemy_ids.get(enc_id, []).duplicate()
		_encounters[enc_id] = {
			"all": ids,
			"defeated": {},
			"cleared": ids.is_empty(),
		}

	phase_changed.emit(phase)
	stars_changed.emit(stars)
	objective_changed.emit(get_objective_text())


func tick_run_timer(delta: float) -> void:
	if phase == "exploring" or phase == "vault_open" or phase == "escaping":
		elapsed_seconds += delta


func record_player_damage(amount: float) -> void:
	if amount > 0.0:
		damage_taken_total += amount


func record_weak_point_hit() -> void:
	weak_point_hits += 1


func is_encounter_cleared(encounter_id: String) -> bool:
	if not _encounters.has(encounter_id):
		return false
	return bool(_encounters[encounter_id]["cleared"])


func get_encounter_remaining(encounter_id: String) -> int:
	if not _encounters.has(encounter_id):
		return 0
	var enc: Dictionary = _encounters[encounter_id]
	return maxi(0, enc["all"].size() - enc["defeated"].size())


func wings_open() -> bool:
	return is_encounter_cleared("hub")


func vault_open() -> bool:
	return activated_seals.has("blue") and activated_seals.has("amber")


func exit_open() -> bool:
	return mara_freed and is_encounter_cleared("escape")


func is_seal_unlocked(seal_id: String) -> bool:
	var enc_id := "cistern" if seal_id == "blue" else "forge"
	return is_encounter_cleared(enc_id)


func is_mara_cell_unlocked() -> bool:
	return is_encounter_cleared("vault")


func record_enemy_defeated(encounter_id: String, enemy_id: String, star_value: int) -> Dictionary:
	var events := {}
	var stars_added := 0

	if not _credited_enemy_ids.has(enemy_id):
		_credited_enemy_ids[enemy_id] = true
		stars += star_value
		if encounter_id == "hub" or encounter_id == "cistern" or encounter_id == "forge":
			_pre_vault_stars += star_value
		stars_added = star_value
		stars_changed.emit(stars)

	if _encounters.has(encounter_id):
		var enc: Dictionary = _encounters[encounter_id]
		if not enc["cleared"] and enc["all"].has(enemy_id):
			enc["defeated"][enemy_id] = true
			if enc["defeated"].size() >= enc["all"].size():
				enc["cleared"] = true
				events["encounter_cleared"] = encounter_id
				encounter_cleared.emit(encounter_id)
				if encounter_id == "escape" and mara_freed:
					events["exit_opened"] = true
					exit_opened.emit()

	objective_changed.emit(get_objective_text())
	return {"stars_added": stars_added, "events": events}


func try_activate_seal(seal_id: String) -> bool:
	if phase == "won" or phase == "lost":
		return false
	if not is_seal_unlocked(seal_id) or activated_seals.has(seal_id):
		return false

	activated_seals[seal_id] = true
	seal_activated.emit(seal_id)

	if vault_open() and phase == "exploring":
		phase = "vault_open"
		phase_changed.emit(phase)
		vault_opened.emit()

	objective_changed.emit(get_objective_text())
	return true


func try_free_mara() -> bool:
	if phase != "vault_open" or mara_freed or not is_mara_cell_unlocked():
		return false

	mara_freed = true
	phase = "escaping"
	phase_changed.emit(phase)
	mara_freed_signal.emit()
	if is_encounter_cleared("escape"):
		exit_opened.emit()
	objective_changed.emit(get_objective_text())
	return true


func try_win(player_alive: bool) -> bool:
	if not player_alive:
		return false
	if phase != "escaping" or not exit_open():
		return false
	phase = "won"
	if best_time_seconds < 0.0 or elapsed_seconds < best_time_seconds:
		best_time_seconds = elapsed_seconds
		_save_records()
	phase_changed.emit(phase)
	objective_changed.emit(get_objective_text())
	return true


func mark_lost() -> void:
	if phase != "won":
		phase = "lost"
		phase_changed.emit(phase)
		objective_changed.emit(get_objective_text())


func arm_vault_checkpoint() -> bool:
	if checkpoint_armed or phase != "vault_open":
		return false
	checkpoint_armed = true
	checkpoint_stars = _pre_vault_stars
	_checkpoint_elapsed = elapsed_seconds
	_checkpoint_damage_taken = damage_taken_total
	_checkpoint_weak_point_hits = weak_point_hits
	checkpoint_armed_signal.emit()
	return true


func restore_vault_checkpoint() -> bool:
	if not checkpoint_armed:
		return false

	phase = "vault_open"
	mara_freed = false
	activated_seals["blue"] = true
	activated_seals["amber"] = true

	for enc_id in ["hub", "cistern", "forge"]:
		_force_clear_encounter(enc_id)
	for enc_id in ["vault", "escape"]:
		_reset_encounter(enc_id)
		for eid in _encounters[enc_id]["all"]:
			_credited_enemy_ids.erase(eid)

	stars = checkpoint_stars
	elapsed_seconds = _checkpoint_elapsed
	damage_taken_total = _checkpoint_damage_taken
	weak_point_hits = _checkpoint_weak_point_hits

	phase_changed.emit(phase)
	stars_changed.emit(stars)
	objective_changed.emit(get_objective_text())
	return true


func get_objective_text() -> String:
	if phase == "won":
		return "You rescued Princess Mara and escaped Lanternhold!"
	if phase == "lost":
		return "Defeated — try again!"
	if not is_encounter_cleared("hub"):
		return "Defeat the monster in the central hub to open the wings"
	if phase == "exploring":
		var has_blue := activated_seals.has("blue")
		var has_amber := activated_seals.has("amber")
		if not has_blue and not has_amber:
			return "Activate the Blue Cistern and Amber Forge seals (in either order)"
		if not has_blue:
			return "Find and activate the Blue Cistern seal"
		if not has_amber:
			return "Find and activate the Amber Forge seal"
	if phase == "vault_open":
		if not is_encounter_cleared("vault"):
			return "Enter the Vault and defeat the Guardian"
		return "Press E at the cell to free Princess Mara"
	if not exit_open():
		return "One guard remains. Defeat it to open the exit." if get_encounter_remaining("escape") == 1 else "Follow Mara's lanterns and defeat both exit guards"
	return "The exit gate is open — escape Lanternhold with Mara!"


func _force_clear_encounter(encounter_id: String) -> void:
	if not _encounters.has(encounter_id):
		return
	var enc: Dictionary = _encounters[encounter_id]
	for eid in enc["all"]:
		enc["defeated"][eid] = true
	enc["cleared"] = true


func _reset_encounter(encounter_id: String) -> void:
	if not _encounters.has(encounter_id):
		return
	var enc: Dictionary = _encounters[encounter_id]
	enc["defeated"].clear()
	enc["cleared"] = enc["all"].is_empty()


func _load_records() -> void:
	var cfg := ConfigFile.new()
	if cfg.load(RECORDS_PATH) != OK:
		return
	best_time_seconds = float(cfg.get_value("records", "best_time_seconds", -1.0))


func _save_records() -> void:
	var cfg := ConfigFile.new()
	cfg.set_value("records", "best_time_seconds", best_time_seconds)
	cfg.save(RECORDS_PATH)
