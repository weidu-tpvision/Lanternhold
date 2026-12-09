class_name LevelData
extends RefCounted
## Static fortress layout, room colors, enemy spawns, medkits, and Mara's escape route
## ported from web/src/level/LanternholdData.ts.

const WALL_H := 4.6

const COLORS := {
	"hub_stone": Color("#63789a"),
	"dark_stone": Color("#5c6882"),
	"pillar_stone": Color("#667da1"),
	"cistern_wall": Color("#587992"),
	"forge_wall": Color("#a6816d"),
	"vault_wall": Color("#726799"),
	"service_wall": Color("#857d6e"),
	"courtyard_wall": Color("#5c7a67"),
	"cistern_basin": Color("#2c82b5"),
	"forge_pillar": Color("#6b5349"),
	"forge_anvil": Color("#574843"),
}

const CISTERN_BASIN := {
	"x": -10.0,
	"z": 20.25,
	"width": 3.8,
	"depth": 5.0,
	"height": 0.9,
}

const VAULT_CHECKPOINT_THRESHOLD_Z := -11.5

const HUB_ZONE := {"min_x": -7.6, "max_x": 7.6, "min_z": -7.6, "max_z": 7.6}
const CISTERN_ZONE := {"min_x": -15.6, "max_x": -3.8, "min_z": 14.4, "max_z": 25.6}
const FORGE_ZONE := {"min_x": 3.8, "max_x": 15.6, "min_z": 14.4, "max_z": 25.6}
const VAULT_ZONE := {"min_x": -7.5, "max_x": 7.5, "min_z": -25.4, "max_z": -13.4}
const SERVICE_ZONE := {"min_x": 12.2, "max_x": 15.25, "min_z": -18.8, "max_z": 1.05}


static func is_in_vault_checkpoint_area(x: float, z: float) -> bool:
	return absf(x) <= 2.0 and z >= -13.0 and z <= VAULT_CHECKPOINT_THRESHOLD_Z


static func get_walls() -> Array[Dictionary]:
	return [
		# === HUB (interior x: -8..8, z: -8..8) ===
		{"x": -5.5, "z": -8.5, "width": 7.0, "depth": 1.0, "height": WALL_H, "color": COLORS["hub_stone"]},
		{"x": 5.5, "z": -8.5, "width": 7.0, "depth": 1.0, "height": WALL_H, "color": COLORS["hub_stone"]},
		{"x": -8.5, "z": -5.25, "width": 1.0, "depth": 5.5, "height": WALL_H, "color": COLORS["hub_stone"]},
		{"x": -8.5, "z": 5.25, "width": 1.0, "depth": 5.5, "height": WALL_H, "color": COLORS["hub_stone"]},
		{"x": 8.5, "z": -4.875, "width": 1.0, "depth": 6.25, "height": WALL_H, "color": COLORS["hub_stone"]},
		{"x": 8.5, "z": 4.875, "width": 1.0, "depth": 6.25, "height": WALL_H, "color": COLORS["hub_stone"]},
		{"x": -8.125, "z": 8.5, "width": 1.75, "depth": 1.0, "height": WALL_H, "color": COLORS["hub_stone"]},
		{"x": 0.0, "z": 8.5, "width": 7.5, "depth": 1.0, "height": WALL_H, "color": COLORS["hub_stone"]},
		{"x": 8.125, "z": 8.5, "width": 1.75, "depth": 1.0, "height": WALL_H, "color": COLORS["hub_stone"]},
		# Hub 4 pillars
		{"x": -4.0, "z": -4.0, "width": 1.4, "depth": 1.4, "height": WALL_H, "color": COLORS["pillar_stone"]},
		{"x": 4.0, "z": -4.0, "width": 1.4, "depth": 1.4, "height": WALL_H, "color": COLORS["pillar_stone"]},
		{"x": -4.0, "z": 4.0, "width": 1.4, "depth": 1.4, "height": WALL_H, "color": COLORS["pillar_stone"]},
		{"x": 4.0, "z": 4.0, "width": 1.4, "depth": 1.4, "height": WALL_H, "color": COLORS["pillar_stone"]},

		# === ENTRANCE & EXIT HALL (West of Hub, x: -22..-9, z: -2.5..2.5) ===
		{"x": -12.0, "z": -3.0, "width": 6.0, "depth": 1.0, "height": WALL_H, "color": COLORS["dark_stone"]},
		{"x": -12.0, "z": 3.0, "width": 6.0, "depth": 1.0, "height": WALL_H, "color": COLORS["dark_stone"]},
		{"x": -18.5, "z": -3.0, "width": 7.0, "depth": 1.0, "height": 2.15, "color": COLORS["dark_stone"], "stonework": true},
		{"x": -18.5, "z": 3.0, "width": 7.0, "depth": 1.0, "height": 2.15, "color": COLORS["dark_stone"], "stonework": true},
		{"x": -22.5, "z": 0.0, "width": 1.0, "depth": 7.0, "height": 2.2, "color": COLORS["courtyard_wall"]},

		# === CISTERN CORRIDOR ===
		{"x": -7.75, "z": 11.0, "width": 1.0, "depth": 4.0, "height": WALL_H, "color": COLORS["cistern_wall"]},
		{"x": -3.25, "z": 11.0, "width": 1.0, "depth": 4.0, "height": WALL_H, "color": COLORS["cistern_wall"]},

		# === FORGE CORRIDOR ===
		{"x": 3.25, "z": 11.0, "width": 1.0, "depth": 4.0, "height": WALL_H, "color": COLORS["forge_wall"]},
		{"x": 7.75, "z": 11.0, "width": 1.0, "depth": 4.0, "height": WALL_H, "color": COLORS["forge_wall"]},

		# === BLUE CISTERN WING ===
		{"x": -12.125, "z": 13.5, "width": 9.75, "depth": 1.0, "height": WALL_H, "color": COLORS["cistern_wall"]},
		{"x": -3.125, "z": 13.5, "width": 1.25, "depth": 1.0, "height": WALL_H, "color": COLORS["cistern_wall"]},
		{"x": -9.75, "z": 26.5, "width": 14.5, "depth": 1.0, "height": WALL_H, "color": COLORS["cistern_wall"]},
		{"x": -16.5, "z": 20.0, "width": 1.0, "depth": 12.0, "height": WALL_H, "color": COLORS["cistern_wall"]},
		{"x": -3.0, "z": 16.125, "width": 1.0, "depth": 4.25, "height": WALL_H, "color": COLORS["cistern_wall"]},
		{"x": -3.0, "z": 23.875, "width": 1.0, "depth": 4.25, "height": WALL_H, "color": COLORS["cistern_wall"]},
		{"x": CISTERN_BASIN["x"], "z": CISTERN_BASIN["z"], "width": CISTERN_BASIN["width"], "depth": CISTERN_BASIN["depth"], "height": CISTERN_BASIN["height"], "color": COLORS["cistern_basin"]},

		# === AMBER FORGE WING ===
		{"x": 3.125, "z": 13.5, "width": 1.25, "depth": 1.0, "height": WALL_H, "color": COLORS["forge_wall"]},
		{"x": 12.125, "z": 13.5, "width": 9.75, "depth": 1.0, "height": WALL_H, "color": COLORS["forge_wall"]},
		{"x": 9.75, "z": 26.5, "width": 14.5, "depth": 1.0, "height": WALL_H, "color": COLORS["forge_wall"]},
		{"x": 16.5, "z": 20.0, "width": 1.0, "depth": 12.0, "height": WALL_H, "color": COLORS["forge_wall"]},
		{"x": 3.0, "z": 16.125, "width": 1.0, "depth": 4.25, "height": WALL_H, "color": COLORS["forge_wall"]},
		{"x": 3.0, "z": 23.875, "width": 1.0, "depth": 4.25, "height": WALL_H, "color": COLORS["forge_wall"]},
		{"x": 8.2, "z": 17.55, "width": 1.5, "depth": 1.5, "height": WALL_H, "color": COLORS["forge_pillar"]},
		{"x": 8.85, "z": 22.1, "width": 1.5, "depth": 1.5, "height": WALL_H, "color": COLORS["forge_pillar"]},
		{"x": 12.0, "z": 20.0, "width": 1.6, "depth": 1.6, "height": 1.15, "color": COLORS["forge_anvil"]},

		# === WING CONNECTOR ===
		{"x": 0.0, "z": 17.75, "width": 5.0, "depth": 1.0, "height": WALL_H, "color": COLORS["dark_stone"]},
		{"x": 0.0, "z": 22.25, "width": 5.0, "depth": 1.0, "height": WALL_H, "color": COLORS["dark_stone"]},

		# === VAULT CORRIDOR ===
		{"x": -2.5, "z": -10.5, "width": 1.0, "depth": 3.0, "height": WALL_H, "color": COLORS["vault_wall"]},
		{"x": 2.5, "z": -10.5, "width": 1.0, "depth": 3.0, "height": WALL_H, "color": COLORS["vault_wall"]},

		# === VAULT & MARA ===
		{"x": -5.5, "z": -12.5, "width": 7.0, "depth": 1.0, "height": WALL_H, "color": COLORS["vault_wall"]},
		{"x": 5.5, "z": -12.5, "width": 7.0, "depth": 1.0, "height": WALL_H, "color": COLORS["vault_wall"]},
		{"x": 0.0, "z": -26.5, "width": 18.0, "depth": 1.0, "height": WALL_H, "color": COLORS["vault_wall"]},
		{"x": -8.5, "z": -19.5, "width": 1.0, "depth": 13.0, "height": WALL_H, "color": COLORS["vault_wall"]},
		{"x": 8.5, "z": -23.375, "width": 1.0, "depth": 5.25, "height": WALL_H, "color": COLORS["vault_wall"]},
		{"x": 8.5, "z": -15.125, "width": 1.0, "depth": 4.25, "height": WALL_H, "color": COLORS["vault_wall"]},
		{"x": -4.25, "z": -16.2, "width": 1.5, "depth": 1.5, "height": WALL_H, "color": COLORS["vault_wall"]},
		{"x": 4.25, "z": -16.2, "width": 1.5, "depth": 1.5, "height": WALL_H, "color": COLORS["vault_wall"]},

		# === SERVICE PASSAGE ===
		{"x": 12.75, "z": -21.25, "width": 7.5, "depth": 1.0, "height": WALL_H, "color": COLORS["service_wall"]},
		{"x": 10.0, "z": -16.75, "width": 2.0, "depth": 1.0, "height": WALL_H, "color": COLORS["service_wall"]},
		{"x": 11.5, "z": -9.5, "width": 1.0, "depth": 15.5, "height": WALL_H, "color": COLORS["service_wall"]},
		{"x": 16.0, "z": -9.5, "width": 1.0, "depth": 22.5, "height": WALL_H, "color": COLORS["service_wall"]},
		{"x": 10.0, "z": -2.25, "width": 2.0, "depth": 1.0, "height": WALL_H, "color": COLORS["service_wall"]},
		{"x": 12.75, "z": 2.25, "width": 7.5, "depth": 1.0, "height": WALL_H, "color": COLORS["service_wall"]},
		{"x": 12.56, "z": -11.4, "width": 0.85, "depth": 1.35, "height": 2.35, "color": COLORS["service_wall"]},
		{"x": 15.0, "z": -8.3, "width": 0.85, "depth": 1.35, "height": 1.8, "color": COLORS["service_wall"]},
	]


static func get_mara_route() -> Array[Dictionary]:
	return [
		{"pos": Vector3(6.5, 0.0, -19.0), "beacon": {"pos": Vector3(7.2, 0.0, -19.0), "yaw": PI * 0.5, "light": false}},
		{"pos": Vector3(13.75, 0.0, -19.0), "beacon": {"pos": Vector3(13.5, 0.0, -18.65), "yaw": 0.0, "light": true}},
		{"pos": Vector3(13.75, 0.0, -12.5), "beacon": {"pos": Vector3(13.75, 0.0, -12.5), "yaw": 0.0, "light": true}},
		{"pos": Vector3(13.75, 0.0, -6.0), "beacon": {"pos": Vector3(13.3, 0.0, -5.5), "yaw": 0.0, "light": true}},
		{"pos": Vector3(13.75, 0.0, 0.0), "beacon": {"pos": Vector3(12.9, 0.0, 0.0), "yaw": -PI * 0.5, "light": true}},
		{"pos": Vector3(9.5, 0.0, 0.0), "beacon": {"pos": Vector3(9.45, 0.0, 0.0), "yaw": -PI * 0.5, "light": false}},
	]


static func get_enemy_specs() -> Array[Dictionary]:
	return [
		{
			"id": "hub-p1",
			"encounter_id": "hub",
			"kind": "prowler",
			"pos": Vector3(2.2, 0.0, 0.0),
			"zone": HUB_ZONE,
			"patrol_points": [Vector3(2.2, 0.0, -2.2), Vector3(2.2, 0.0, 2.2)],
		},
		{
			"id": "cistern-p1",
			"encounter_id": "cistern",
			"kind": "prowler",
			"pos": Vector3(-13.6, 0.0, 18.9),
			"zone": CISTERN_ZONE,
			"sight_obstacle_height": CISTERN_BASIN["height"],
			"patrol_points": [Vector3(-13.6, 0.0, 18.9), Vector3(-13.6, 0.0, 22.3)],
		},
		{
			"id": "cistern-p2",
			"encounter_id": "cistern",
			"kind": "prowler",
			"pos": Vector3(-6.15, 0.0, 23.5),
			"zone": CISTERN_ZONE,
			"sight_obstacle_height": CISTERN_BASIN["height"],
			"patrol_points": [Vector3(-6.15, 0.0, 21.65), Vector3(-6.15, 0.0, 24.1)],
		},
		{
			"id": "forge-s1",
			"encounter_id": "forge",
			"kind": "spitter",
			"pos": Vector3(13.5, 0.0, 24.3),
			"zone": FORGE_ZONE,
			"patrol_points": [Vector3(13.5, 0.0, 24.3), Vector3(11.0, 0.0, 24.3)],
		},
		{
			"id": "forge-p1",
			"encounter_id": "forge",
			"kind": "prowler",
			"pos": Vector3(5.1, 0.0, 23.2),
			"zone": FORGE_ZONE,
			"patrol_points": [Vector3(5.1, 0.0, 21.8), Vector3(6.8, 0.0, 24.1)],
		},
		{
			"id": "vault-guardian",
			"encounter_id": "vault",
			"kind": "guardian",
			"pos": Vector3(0.0, 0.0, -19.2),
			"zone": VAULT_ZONE,
			"patrol_points": [Vector3(-3.2, 0.0, -19.2), Vector3(3.2, 0.0, -19.2)],
		},
		{
			"id": "escape-p1",
			"encounter_id": "escape",
			"kind": "prowler",
			"pos": Vector3(-5.25, 0.0, 1.15),
			"spawn_on_escape": true,
			"zone": HUB_ZONE,
			"patrol_points": [Vector3(-5.25, 0.0, 1.15), Vector3(-5.25, 0.0, -1.8)],
		},
		{
			"id": "escape-s1",
			"encounter_id": "escape",
			"kind": "spitter",
			"pos": Vector3(13.7, 0.0, -5.8),
			"spawn_on_escape": true,
			"zone": SERVICE_ZONE,
			"patrol_points": [Vector3(13.7, 0.0, -5.8), Vector3(13.7, 0.0, -3.1)],
		},
	]


static func get_encounter_enemy_ids() -> Dictionary:
	var result := {
		"hub": [],
		"cistern": [],
		"forge": [],
		"vault": [],
		"escape": [],
	}
	for spec in get_enemy_specs():
		var enc_id: String = spec["encounter_id"]
		if result.has(enc_id):
			result[enc_id].append(spec["id"])
	return result


static func get_medkit_spawns() -> Array[Dictionary]:
	return [
		{"pos": Vector3(-14.5, 0.0, 15.6), "pre_vault": true},
		{"pos": Vector3(14.5, 0.0, 15.6), "pre_vault": true},
		{"pos": Vector3(-5.5, 0.0, -14.8), "pre_vault": false},
	]
