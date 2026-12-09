export type RoomZoneId = 'hub' | 'cistern' | 'forge' | 'vault' | 'courtyard';

export interface ZoneRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const WORLD_MAP_BOUNDS: ZoneRect = {
  minX: -23.5,
  maxX: 17.5,
  minZ: -27.5,
  maxZ: 27.5,
};

export const ROOM_BOUNDS: Record<RoomZoneId, ZoneRect> = {
  hub: { minX: -8, maxX: 8, minZ: -8, maxZ: 8 },
  cistern: { minX: -16, maxX: -3.5, minZ: 14, maxZ: 26 },
  forge: { minX: 3.5, maxX: 16, minZ: 14, maxZ: 26 },
  vault: { minX: -8, maxX: 8, minZ: -26, maxZ: -13 },
  courtyard: { minX: -22, maxX: -14.5, minZ: -2.5, maxZ: 2.5 },
};

/**
 * Classifies a world (x, z) coordinate into one of Lanternhold's five lighting zones.
 */
export function getRoomZoneAt(x: number, z: number): RoomZoneId {
  if (x < -14.5 && Math.abs(z) <= 3) return 'courtyard';
  if (z < -8.5 && x < 8.5) return 'vault';
  if (z > 8.5) {
    return x < 0 ? 'cistern' : 'forge';
  }
  return 'hub';
}
