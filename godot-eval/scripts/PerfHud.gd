extends CanvasLayer
## Live HUD showing FPS, frame time, and F1-F4 toggles for Godot 4 Forward+ effects.
## Also supports `-- --capture=<path>` for automated 1080p screenshot + frame-time sampling.

@onready var world_env: WorldEnvironment = get_node("../WorldEnvironment")
@onready var status_label: Label = $Panel/Margin/StatusLabel

var _capture_path := ""
var _frame_count := 0
var _frame_times_ms: Array[float] = []
const WARMUP_FRAMES := 30
const MEASURE_FRAMES := 120


func _ready() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--capture="):
			_capture_path = arg.substr("--capture=".length())
	_update_hud_text()


func _unhandled_input(event: InputEvent) -> void:
	if not (event is InputEventKey and event.pressed and not event.echo):
		return
	var env := world_env.environment
	match event.keycode:
		KEY_F1:
			env.sdfgi_enabled = not env.sdfgi_enabled
		KEY_F2:
			env.volumetric_fog_enabled = not env.volumetric_fog_enabled
		KEY_F3:
			env.ssao_enabled = not env.ssao_enabled
		KEY_F4:
			var vp := get_viewport()
			vp.msaa_3d = Viewport.MSAA_DISABLED if vp.msaa_3d != Viewport.MSAA_DISABLED else Viewport.MSAA_4X
		_:
			return
	_update_hud_text()


func _process(delta: float) -> void:
	_frame_count += 1
	var ms := delta * 1000.0
	if _frame_count > WARMUP_FRAMES:
		_frame_times_ms.append(ms)
		if _frame_times_ms.size() > 240:
			_frame_times_ms.pop_front()

	if _frame_count % 10 == 0:
		_update_hud_text()

	if _capture_path != "" and _frame_count >= WARMUP_FRAMES + MEASURE_FRAMES:
		_finish_capture()


func _update_hud_text() -> void:
	var env := world_env.environment
	var vp := get_viewport()
	var msaa_on := vp.msaa_3d != Viewport.MSAA_DISABLED
	var fps := Engine.get_frames_per_second()
	var avg_ms := 0.0
	if _frame_times_ms.size() > 0:
		var total := 0.0
		for v in _frame_times_ms:
			total += v
		avg_ms = total / float(_frame_times_ms.size())

	var adapter := RenderingServer.get_video_adapter_name()
	status_label.text = (
		"Lanternhold — Godot 4.7 Forward+ (Vulkan)\n"
		+ "GPU: %s  |  %dx%d\n" % [adapter, vp.size.x, vp.size.y]
		+ "FPS: %d  |  Frame avg: %.2f ms\n" % [fps, avg_ms]
		+ "[F1] SDFGI: %s   [F2] VolFog: %s   [F3] SSAO: %s   [F4] 4x MSAA: %s\n" % [
			"ON" if env.sdfgi_enabled else "OFF",
			"ON" if env.volumetric_fog_enabled else "OFF",
			"ON" if env.ssao_enabled else "OFF",
			"ON" if msaa_on else "OFF",
		]
		+ "WASD Move · Shift Sprint · Mouse Look · Esc Release Cursor"
	)


func _finish_capture() -> void:
	_update_hud_text()
	var sorted: Array[float] = _frame_times_ms.duplicate()
	sorted.sort()
	var n := sorted.size()
	var p50: float = sorted[int(n * 0.50)] if n > 0 else 0.0
	var p95: float = sorted[mini(n - 1, int(n * 0.95))] if n > 0 else 0.0
	var adapter := RenderingServer.get_video_adapter_name()
	var vp := get_viewport()

	var img := vp.get_texture().get_image()
	var err := img.save_png(_capture_path)
	print(
		"GODOT_BENCH | GPU=%s | %dx%d | frames=%d | p50=%.2f ms | p95=%.2f ms | save_err=%d | path=%s"
		% [adapter, vp.size.x, vp.size.y, n, p50, p95, err, _capture_path]
	)
	get_tree().quit(0 if err == OK else 1)
