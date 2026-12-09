extends SceneTree

var _failed := false


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	var main_scene: String = ProjectSettings.get_setting("application/run/main_scene")
	if change_scene_to_file(main_scene) != OK:
		push_error("Could not load %s." % main_scene)
		quit(1)
		return
	await scene_changed
	await process_frame

	var fortress := current_scene
	var player := fortress.get_node("Player")
	var menus := fortress.get_node("GameMenus")
	var run_state := root.get_node("RunState")
	var enemies := get_nodes_in_group("enemies")
	var medkit: Area3D = get_first_node_in_group("medkits")
	var viewmodel: SubViewport = player.viewmodel_viewport

	_check(paused and root.gui_get_focus_owner() == menus._play_btn, "Title button has focus.")
	await _accept()
	_check(not paused, "Accept starts the game.")

	player._trigger_held = true
	menus._open_pause_menu()
	_check(paused and root.gui_get_focus_owner() == menus._resume_btn, "Resume button has focus.")
	_check(not player._trigger_held, "Pausing clears held mouse fire.")
	player._trigger_held = true
	player.notification(Node.NOTIFICATION_WM_WINDOW_FOCUS_OUT)
	_check(not player._trigger_held, "Window focus loss clears held mouse fire.")

	root.size = Vector2i(3840, 2160)
	await process_frame
	await process_frame
	_check(viewmodel.size == Vector2i(1920, 1080), "Auto scales the rifle viewport to 1080p at 4K.")
	_check(viewmodel.transparent_bg, "The rifle viewport has a transparent background.")
	_check(viewmodel.scaling_3d_mode == Viewport.SCALING_3D_MODE_BILINEAR, "The rifle viewport uses bilinear scaling.")
	_check(player.viewmodel_texture.size == Vector2(3840, 2160), "The rifle texture still covers the window.")
	root.size = Vector2i(1280, 720)
	await process_frame
	await process_frame
	_check(viewmodel.size == Vector2i(1280, 720), "The rifle viewport follows a smaller window while paused.")
	await _accept()
	_check(not paused and is_zero_approx(player.rifle.heat), "Resuming leaves the rifle idle.")

	_defeat_encounter(enemies, "hub")
	_check(run_state.wings_open(), "Clearing the hub opens the wings.")
	player.reset_to(medkit.global_position)
	await _wait_for_physics()
	_check(medkit.overlaps_body(player) and not medkit.collected, "A full-health player leaves the medkit available.")
	player.take_damage(5.0)
	await _wait_for_physics()
	_check(medkit.collected and is_equal_approx(player.health, Balance.PLAYER_MAX_HEALTH), "Damage during overlap activates the medkit.")

	_defeat_encounter(enemies, "cistern")
	_defeat_encounter(enemies, "forge")
	_check(run_state.try_activate_seal("blue"), "Blue seal activates.")
	_check(run_state.try_activate_seal("amber"), "Amber seal activates.")
	player.reset_to(Vector3(0.0, 0.0, -11.8))
	await _wait_for_physics()
	_check(run_state.checkpoint_armed, "Crossing the Vault threshold arms the checkpoint.")
	var checkpoint_stars: int = run_state.stars
	player.take_damage(Balance.PLAYER_MAX_HEALTH)
	_check(run_state.phase == "lost" and paused, "Lethal damage opens the defeat menu.")
	_check(root.gui_get_focus_owner() == menus._lost_checkpoint_btn, "Checkpoint retry has focus.")
	await _accept()
	_check(run_state.phase == "vault_open" and not paused, "Checkpoint retry resumes the Vault.")
	_check(is_equal_approx(player.health, Balance.PLAYER_MAX_HEALTH), "Checkpoint retry restores health.")
	_check(run_state.stars == checkpoint_stars, "Checkpoint retry restores stars.")

	_defeat_encounter(enemies, "vault")
	_check(run_state.try_free_mara(), "Mara can be rescued after the Guardian is defeated.")
	_defeat_encounter(enemies, "escape")
	_check(run_state.exit_open(), "Clearing the escape wave opens the exit.")
	player.reset_to(Vector3(-16.0, 0.0, 0.0))
	await _wait_for_physics()
	_check(run_state.phase == "won" and paused, "Reaching the courtyard opens the victory recap.")
	_check(root.gui_get_focus_owner() == menus._play_again_btn, "Play Again has focus.")
	await _accept()
	_check(run_state.phase == "exploring" and not paused and run_state.stars == 0, "Play Again starts a fresh run.")
	_check(not medkit.collected and medkit.monitoring, "Play Again restores collected medkits.")

	# Let the final audio cues finish before the headless audio driver shuts down.
	await create_timer(0.75).timeout
	if not _failed:
		print("Godot smoke test passed.")
	quit(1 if _failed else 0)


func _accept() -> void:
	var event := InputEventAction.new()
	event.action = &"ui_accept"
	event.pressed = true
	root.push_input(event)
	var release := event.duplicate() as InputEventAction
	release.pressed = false
	root.push_input(release)
	await process_frame


func _wait_for_physics() -> void:
	for frame in range(4):
		await physics_frame
		await process_frame


func _defeat_encounter(enemies: Array[Node], encounter_id: String) -> void:
	for enemy in enemies:
		if enemy.encounter_id == encounter_id:
			enemy.apply_damage(1000.0)


func _check(passed: bool, expectation: String) -> void:
	if not passed:
		_failed = true
		push_error(expectation)
