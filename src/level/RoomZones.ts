export type RoomZoneId = 'hub' | 'cistern' | 'forge' | 'vault' | 'courtyard';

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
