extends Node
## Autoload procedural sound synthesizer generating in-memory AudioStreamWAV clips
## with both 2D UI/weapon audio and 3D spatialized world audio (AudioStreamPlayer3D).

const SAMPLE_RATE := 22050

var _clips: Dictionary = {}
var _players_2d: Array[AudioStreamPlayer] = []
var _players_3d: Array[AudioStreamPlayer3D] = []
var _next_2d := 0
var _next_3d := 0


func _ready() -> void:
	for i in range(6):
		var p := AudioStreamPlayer.new()
		p.volume_db = -6.0
		add_child(p)
		_players_2d.append(p)

	for i in range(6):
		var p3 := AudioStreamPlayer3D.new()
		p3.volume_db = -4.0
		p3.unit_size = 6.0
		p3.max_distance = 32.0
		p3.attenuation_model = AudioStreamPlayer3D.ATTENUATION_INVERSE_DISTANCE
		add_child(p3)
		_players_3d.append(p3)

	_clips["fire"] = _make_sweep(740.0, 260.0, 0.11, 0.45, true)
	_clips["hit"] = _make_sweep(980.0, 1420.0, 0.08, 0.38, false)
	_clips["weak_hit"] = _make_chord([1174.66, 1567.98], 0.14, 0.42)
	_clips["overheat"] = _make_sweep(420.0, 140.0, 0.28, 0.42, true)
	_clips["windup"] = _make_sweep(210.0, 340.0, 0.22, 0.35, false)
	_clips["damage"] = _make_sweep(180.0, 75.0, 0.18, 0.55, true)
	_clips["defeat"] = _make_chord([523.25, 659.25, 783.99], 0.34, 0.35)
	_clips["medkit"] = _make_chord([440.0, 554.37, 659.25], 0.24, 0.34)
	_clips["seal"] = _make_chord([392.0, 523.25, 659.25, 783.99], 0.48, 0.38)
	_clips["door"] = _make_sweep(130.0, 95.0, 0.45, 0.42, true)
	_clips["victory"] = _make_chord([523.25, 659.25, 783.99, 1046.5], 0.65, 0.4)


func play_sfx(clip_name: String) -> void:
	if not _clips.has(clip_name) or _players_2d.is_empty():
		return
	var p := _players_2d[_next_2d]
	_next_2d = (_next_2d + 1) % _players_2d.size()
	p.stream = _clips[clip_name]
	p.play()


func play_sfx_3d(clip_name: String, world_pos: Vector3) -> void:
	if not _clips.has(clip_name) or _players_3d.is_empty():
		return
	var p3 := _players_3d[_next_3d]
	_next_3d = (_next_3d + 1) % _players_3d.size()
	p3.global_position = world_pos
	p3.stream = _clips[clip_name]
	p3.play()


func _make_sweep(f_start: float, f_end: float, duration: float, amp: float, add_noise: bool) -> AudioStreamWAV:
	var count := int(SAMPLE_RATE * duration)
	var data := PackedByteArray()
	data.resize(count * 2)
	var phase := 0.0
	var rng := RandomNumberGenerator.new()
	rng.seed = int(f_start * 13.0)

	for i in range(count):
		var t := float(i) / float(maxi(1, count - 1))
		var freq := lerpf(f_start, f_end, t)
		phase += TAU * freq / float(SAMPLE_RATE)
		var env := pow(1.0 - t, 1.5) * minf(1.0, t * 28.0)
		var sample := sin(phase) * 0.75 + sin(phase * 2.0) * 0.25
		if add_noise:
			sample = sample * 0.78 + rng.randf_range(-1.0, 1.0) * 0.22
		var val := int(clampf(sample * env * amp, -1.0, 1.0) * 32767.0)
		data.encode_s16(i * 2, val)

	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.data = data
	return wav


func _make_chord(freqs: Array, duration: float, amp: float) -> AudioStreamWAV:
	var count := int(SAMPLE_RATE * duration)
	var data := PackedByteArray()
	data.resize(count * 2)
	for i in range(count):
		var t := float(i) / float(maxi(1, count - 1))
		var env := pow(1.0 - t, 1.4) * minf(1.0, t * 20.0)
		var sample := 0.0
		for f in freqs:
			sample += sin(TAU * float(f) * float(i) / float(SAMPLE_RATE))
		sample /= float(maxi(1, freqs.size()))
		var val := int(clampf(sample * env * amp, -1.0, 1.0) * 32767.0)
		data.encode_s16(i * 2, val)

	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.data = data
	return wav
