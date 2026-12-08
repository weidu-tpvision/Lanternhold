extends Node
## Lightweight procedural sound synthesizer generating in-memory AudioStreamWAV clips
## so the Godot 4 prototype has zero external audio asset dependencies (mirroring SoundEngine.ts).

const SAMPLE_RATE := 22050

var _clips: Dictionary = {}
var _players: Array[AudioStreamPlayer] = []
var _next_player := 0


func _ready() -> void:
	for i in range(6):
		var p := AudioStreamPlayer.new()
		p.volume_db = -8.0
		add_child(p)
		_players.append(p)

	_clips["fire"] = _make_sweep(740.0, 260.0, 0.11, 0.45, true)
	_clips["hit"] = _make_sweep(980.0, 1420.0, 0.08, 0.38, false)
	_clips["overheat"] = _make_sweep(420.0, 140.0, 0.28, 0.42, true)
	_clips["windup"] = _make_sweep(210.0, 340.0, 0.22, 0.35, false)
	_clips["damage"] = _make_sweep(180.0, 75.0, 0.18, 0.55, true)
	_clips["defeat"] = _make_chord([523.25, 659.25, 783.99], 0.34, 0.35)


func play_sfx(clip_name: String) -> void:
	if not _clips.has(clip_name) or _players.is_empty():
		return
	var p := _players[_next_player]
	_next_player = (_next_player + 1) % _players.size()
	p.stream = _clips[clip_name]
	p.play()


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
