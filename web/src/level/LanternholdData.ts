import type { EnemyZoneBounds } from '../entities/Enemy';
import type { EncounterId } from '../game/Encounter';
import type { Vec2XZ } from '../physics/collision';

export const WALL_H = 4.6;

export const LEVEL_COLORS = {
  hubStone: 0x63789a,
  darkStone: 0x5c6882,
  pillarStone: 0x667da1,
  cisternWall: 0x587992,
  forgeWall: 0xa6816d,
  vaultWall: 0x726799,
  serviceWall: 0x857d6e,
} as const;

export const CISTERN_BASIN = { x: -10, z: 20.25, width: 3.8, depth: 5.0, height: 0.9 } as const;

export const VAULT_CHECKPOINT_THRESHOLD_Z = -11.5;

export function isInVaultCheckpointArea(x: number, z: number): boolean {
  return Math.abs(x) <= 2 && z >= -13 && z <= VAULT_CHECKPOINT_THRESHOLD_Z;
}

export interface WallBlock {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  color: number;
  stonework?: boolean;
}

export type LevelEnemySpec = {
  id: string;
  encounterId: EncounterId;
  x: number;
  z: number;
  /** Escape enemies are pre-registered in RunState but spawned when Mara is freed */
  spawnOnEscape?: boolean;
  patrolPoints?: Vec2XZ[];
} & (
  | { kind: 'guardian'; zone: EnemyZoneBounds }
  | { kind: 'prowler'; zone?: EnemyZoneBounds; sightObstacleHeight?: number }
  | { kind: 'spitter'; zone?: EnemyZoneBounds }
);

export interface MedkitSpawnSpec {
  x: number;
  z: number;
  preVault: boolean;
}

export interface MaraRouteWaypoint extends Vec2XZ {
  beacon: { x: number; z: number; yaw: number; light: boolean };
}

export const LEVEL_WALLS: readonly WallBlock[] = [
  // === HUB (interior x: -8..8, z: -8..8) ===
  // Hub North wall (z: -9..-8, Vault gate opening x: -2..2)
  { x: -5.5, z: -8.5, width: 7, depth: 1, height: WALL_H, color: LEVEL_COLORS.hubStone },
  { x: 5.5, z: -8.5, width: 7, depth: 1, height: WALL_H, color: LEVEL_COLORS.hubStone },
  // Hub West wall (x: -9..-8, z: -8..-2.5 and 2.5..8 — stops cleanly at North/South walls)
  { x: -8.5, z: -5.25, width: 1, depth: 5.5, height: WALL_H, color: LEVEL_COLORS.hubStone },
  { x: -8.5, z: 5.25, width: 1, depth: 5.5, height: WALL_H, color: LEVEL_COLORS.hubStone },
  // Hub East wall (x: 8..9, z: -8..-1.75 and 1.75..8)
  { x: 8.5, z: -4.875, width: 1, depth: 6.25, height: WALL_H, color: LEVEL_COLORS.hubStone },
  { x: 8.5, z: 4.875, width: 1, depth: 6.25, height: WALL_H, color: LEVEL_COLORS.hubStone },
  // Hub South wall (z: 8..9, Cistern opening x: -7.25..-3.75, Forge opening x: 3.75..7.25)
  { x: -8.125, z: 8.5, width: 1.75, depth: 1, height: WALL_H, color: LEVEL_COLORS.hubStone },
  { x: 0, z: 8.5, width: 7.5, depth: 1, height: WALL_H, color: LEVEL_COLORS.hubStone },
  { x: 8.125, z: 8.5, width: 1.75, depth: 1, height: WALL_H, color: LEVEL_COLORS.hubStone },
  // Hub 4 pillars
  { x: -4.0, z: -4.0, width: 1.4, depth: 1.4, height: WALL_H, color: LEVEL_COLORS.pillarStone },
  { x: 4.0, z: -4.0, width: 1.4, depth: 1.4, height: WALL_H, color: LEVEL_COLORS.pillarStone },
  { x: -4.0, z: 4.0, width: 1.4, depth: 1.4, height: WALL_H, color: LEVEL_COLORS.pillarStone },
  { x: 4.0, z: 4.0, width: 1.4, depth: 1.4, height: WALL_H, color: LEVEL_COLORS.pillarStone },

  // === ENTRANCE & EXIT HALL (West of Hub, x: -22..-9, z: -2.5..2.5) ===
  { x: -12, z: -3.0, width: 6, depth: 1, height: WALL_H, color: LEVEL_COLORS.darkStone },
  { x: -12, z: 3.0, width: 6, depth: 1, height: WALL_H, color: LEVEL_COLORS.darkStone },
  {
    x: -18.5,
    z: -3.0,
    width: 7,
    depth: 1,
    height: 2.15,
    color: LEVEL_COLORS.darkStone,
    stonework: true,
  },
  {
    x: -18.5,
    z: 3.0,
    width: 7,
    depth: 1,
    height: 2.15,
    color: LEVEL_COLORS.darkStone,
    stonework: true,
  },
  { x: -22.5, z: 0, width: 1, depth: 7, height: 2.2, color: 0x5c7a67 },

  // === CISTERN CORRIDOR (x: -7.25..-3.75, z: 9..13 — meets Hub & Cistern edge-to-edge) ===
  { x: -7.75, z: 11.0, width: 1, depth: 4, height: WALL_H, color: LEVEL_COLORS.cisternWall },
  { x: -3.25, z: 11.0, width: 1, depth: 4, height: WALL_H, color: LEVEL_COLORS.cisternWall },

  // === FORGE CORRIDOR (x: 3.75..7.25, z: 9..13) ===
  { x: 3.25, z: 11.0, width: 1, depth: 4, height: WALL_H, color: LEVEL_COLORS.forgeWall },
  { x: 7.75, z: 11.0, width: 1, depth: 4, height: WALL_H, color: LEVEL_COLORS.forgeWall },

  // === BLUE CISTERN WING (South-West, x: -16..-3.5, z: 14..26) ===
  { x: -12.125, z: 13.5, width: 9.75, depth: 1, height: WALL_H, color: LEVEL_COLORS.cisternWall },
  { x: -3.125, z: 13.5, width: 1.25, depth: 1, height: WALL_H, color: LEVEL_COLORS.cisternWall },
  { x: -9.75, z: 26.5, width: 14.5, depth: 1, height: WALL_H, color: LEVEL_COLORS.cisternWall },
  { x: -16.5, z: 20, width: 1, depth: 12, height: WALL_H, color: LEVEL_COLORS.cisternWall },
  // East wall with 3.5 m Wing Connector opening (z: 18.25..21.75)
  { x: -3.0, z: 16.125, width: 1, depth: 4.25, height: WALL_H, color: LEVEL_COLORS.cisternWall },
  { x: -3.0, z: 23.875, width: 1, depth: 4.25, height: WALL_H, color: LEVEL_COLORS.cisternWall },
  // Two routes around the basin, with a clear shot over its rim.
  { ...CISTERN_BASIN, color: 0x2c82b5 },

  // === AMBER FORGE WING (South-East, x: 3.5..16, z: 14..26) ===
  { x: 3.125, z: 13.5, width: 1.25, depth: 1, height: WALL_H, color: LEVEL_COLORS.forgeWall },
  { x: 12.125, z: 13.5, width: 9.75, depth: 1, height: WALL_H, color: LEVEL_COLORS.forgeWall },
  { x: 9.75, z: 26.5, width: 14.5, depth: 1, height: WALL_H, color: LEVEL_COLORS.forgeWall },
  { x: 16.5, z: 20, width: 1, depth: 12, height: WALL_H, color: LEVEL_COLORS.forgeWall },
  // West wall with 3.5 m Wing Connector opening (z: 18.25..21.75)
  { x: 3.0, z: 16.125, width: 1, depth: 4.25, height: WALL_H, color: LEVEL_COLORS.forgeWall },
  { x: 3.0, z: 23.875, width: 1, depth: 4.25, height: WALL_H, color: LEVEL_COLORS.forgeWall },
  // Stagger the pillars so each one covers a different angle across the Forge.
  { x: 8.2, z: 17.55, width: 1.5, depth: 1.5, height: WALL_H, color: 0x6b5349 },
  { x: 8.85, z: 22.1, width: 1.5, depth: 1.5, height: WALL_H, color: 0x6b5349 },
  { x: 12.0, z: 20.0, width: 1.6, depth: 1.6, height: 1.15, color: 0x574843 },

  // === WING CONNECTOR (x: -2.5..2.5, z: 18.25..21.75 — meets Cistern & Forge cleanly) ===
  { x: 0, z: 17.75, width: 5, depth: 1, height: WALL_H, color: LEVEL_COLORS.darkStone },
  { x: 0, z: 22.25, width: 5, depth: 1, height: WALL_H, color: LEVEL_COLORS.darkStone },

  // === VAULT CORRIDOR (x: -2..2, z: -12..-9) ===
  { x: -2.5, z: -10.5, width: 1, depth: 3, height: WALL_H, color: LEVEL_COLORS.vaultWall },
  { x: 2.5, z: -10.5, width: 1, depth: 3, height: WALL_H, color: LEVEL_COLORS.vaultWall },

  // === VAULT & MARA (North, x: -8..8, z: -26..-13) ===
  { x: -5.5, z: -12.5, width: 7, depth: 1, height: WALL_H, color: LEVEL_COLORS.vaultWall },
  { x: 5.5, z: -12.5, width: 7, depth: 1, height: WALL_H, color: LEVEL_COLORS.vaultWall },
  { x: 0, z: -26.5, width: 18, depth: 1, height: WALL_H, color: LEVEL_COLORS.vaultWall },
  { x: -8.5, z: -19.5, width: 1, depth: 13, height: WALL_H, color: LEVEL_COLORS.vaultWall },
  // East wall with 3.5 m Service Passage opening (z: -20.75..-17.25)
  { x: 8.5, z: -23.375, width: 1, depth: 5.25, height: WALL_H, color: LEVEL_COLORS.vaultWall },
  { x: 8.5, z: -15.125, width: 1, depth: 4.25, height: WALL_H, color: LEVEL_COLORS.vaultWall },
  // Cover on either side of the Vault aisle can stop the Guardian's charge.
  { x: -4.25, z: -16.2, width: 1.5, depth: 1.5, height: WALL_H, color: LEVEL_COLORS.vaultWall },
  { x: 4.25, z: -16.2, width: 1.5, depth: 1.5, height: WALL_H, color: LEVEL_COLORS.vaultWall },

  // === SERVICE PASSAGE (East loop from Vault back to Hub — non-overlapping segments) ===
  { x: 12.75, z: -21.25, width: 7.5, depth: 1, height: WALL_H, color: LEVEL_COLORS.serviceWall },
  { x: 10.0, z: -16.75, width: 2, depth: 1, height: WALL_H, color: LEVEL_COLORS.serviceWall },
  { x: 11.5, z: -9.5, width: 1, depth: 15.5, height: WALL_H, color: LEVEL_COLORS.serviceWall },
  { x: 16.0, z: -9.5, width: 1, depth: 22.5, height: WALL_H, color: LEVEL_COLORS.serviceWall },
  { x: 10.0, z: -2.25, width: 2, depth: 1, height: WALL_H, color: LEVEL_COLORS.serviceWall },
  { x: 12.75, z: 2.25, width: 7.5, depth: 1, height: WALL_H, color: LEVEL_COLORS.serviceWall },
  // Alternate cover on the two sides of the Spitter's firing lane.
  { x: 12.56, z: -11.4, width: 0.85, depth: 1.35, height: 2.35, color: LEVEL_COLORS.serviceWall },
  { x: 15.0, z: -8.3, width: 0.85, depth: 1.35, height: 1.8, color: LEVEL_COLORS.serviceWall },
];

export const MARA_ROUTE: readonly MaraRouteWaypoint[] = [
  { x: 6.5, z: -19, beacon: { x: 7.2, z: -19, yaw: Math.PI / 2, light: false } },
  { x: 13.75, z: -19, beacon: { x: 13.5, z: -18.65, yaw: 0, light: true } },
  { x: 13.75, z: -12.5, beacon: { x: 13.75, z: -12.5, yaw: 0, light: true } },
  { x: 13.75, z: -6, beacon: { x: 13.3, z: -5.5, yaw: 0, light: true } },
  { x: 13.75, z: 0, beacon: { x: 12.9, z: 0, yaw: -Math.PI / 2, light: true } },
  { x: 9.5, z: 0, beacon: { x: 9.45, z: 0, yaw: -Math.PI / 2, light: false } },
];

const HUB_ZONE: EnemyZoneBounds = { minX: -7.6, maxX: 7.6, minZ: -7.6, maxZ: 7.6 };
const CISTERN_ZONE: EnemyZoneBounds = { minX: -15.6, maxX: -3.8, minZ: 14.4, maxZ: 25.6 };
const FORGE_ZONE: EnemyZoneBounds = { minX: 3.8, maxX: 15.6, minZ: 14.4, maxZ: 25.6 };
const VAULT_ZONE: EnemyZoneBounds = { minX: -7.5, maxX: 7.5, minZ: -25.4, maxZ: -13.4 };
const SERVICE_ZONE: EnemyZoneBounds = { minX: 12.2, maxX: 15.25, minZ: -18.8, maxZ: 1.05 };

// === ALL 8 ENEMIES MATCHING GAME_DESIGN.md ===
export const LEVEL_ENEMY_SPECS: readonly LevelEnemySpec[] = [
  // Hub: 1 isolated melee Prowler
  {
    id: 'hub-p1',
    encounterId: 'hub',
    kind: 'prowler',
    x: 2.2,
    z: 0,
    zone: HUB_ZONE,
    patrolPoints: [
      { x: 2.2, z: -2.2 },
      { x: 2.2, z: 2.2 },
    ],
  },
  // Cistern: 2 Prowlers around central basin
  {
    id: 'cistern-p1',
    encounterId: 'cistern',
    kind: 'prowler',
    x: -13.6,
    z: 18.9,
    zone: CISTERN_ZONE,
    sightObstacleHeight: CISTERN_BASIN.height,
    patrolPoints: [
      { x: -13.6, z: 18.9 },
      { x: -13.6, z: 22.3 },
    ],
  },
  {
    id: 'cistern-p2',
    encounterId: 'cistern',
    kind: 'prowler',
    x: -6.15,
    z: 23.5,
    zone: CISTERN_ZONE,
    sightObstacleHeight: CISTERN_BASIN.height,
    patrolPoints: [
      { x: -6.15, z: 21.65 },
      { x: -6.15, z: 24.1 },
    ],
  },
  // Forge: 1 Spitter + 1 Prowler
  {
    id: 'forge-s1',
    encounterId: 'forge',
    kind: 'spitter',
    x: 13.5,
    z: 24.3,
    zone: FORGE_ZONE,
    patrolPoints: [
      { x: 13.5, z: 24.3 },
      { x: 11.0, z: 24.3 },
    ],
  },
  {
    id: 'forge-p1',
    encounterId: 'forge',
    kind: 'prowler',
    x: 5.1,
    z: 23.2,
    zone: FORGE_ZONE,
    patrolPoints: [
      { x: 5.1, z: 21.8 },
      { x: 6.8, z: 24.1 },
    ],
  },
  // Vault Guardian
  {
    id: 'vault-guardian',
    encounterId: 'vault',
    kind: 'guardian',
    x: 0,
    z: -19.2,
    zone: VAULT_ZONE,
    patrolPoints: [
      { x: -3.2, z: -19.2 },
      { x: 3.2, z: -19.2 },
    ],
  },
  // The service sentry and the Hub guard create two fights along the escape.
  {
    id: 'escape-p1',
    encounterId: 'escape',
    kind: 'prowler',
    x: -5.25,
    z: 1.15,
    spawnOnEscape: true,
    zone: HUB_ZONE,
    patrolPoints: [
      { x: -5.25, z: 1.15 },
      { x: -5.25, z: -1.8 },
    ],
  },
  {
    id: 'escape-s1',
    encounterId: 'escape',
    kind: 'spitter',
    x: 13.7,
    z: -5.8,
    spawnOnEscape: true,
    zone: SERVICE_ZONE,
    patrolPoints: [
      { x: 13.7, z: -5.8 },
      { x: 13.7, z: -3.1 },
    ],
  },
];

export const LEVEL_MEDKIT_SPAWNS: readonly MedkitSpawnSpec[] = [
  { x: -14.5, z: 15.6, preVault: true }, // Cistern side alcove
  { x: 14.5, z: 15.6, preVault: true }, // Forge side alcove
  { x: -5.5, z: -14.8, preVault: false }, // Visible from Vault entry
];
