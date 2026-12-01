import * as THREE from 'three';
import { getRoomZoneAt, type RoomZoneId } from './RoomZones';

interface RoomBouncePalette {
  ceiling: number;
  floor: number;
  side: number;
}

const ROOM_BOUNCE_PALETTES: Record<RoomZoneId, RoomBouncePalette> = {
  hub: {
    ceiling: 0xffe0a6,
    floor: 0x5c6884,
    side: 0xa69480,
  },
  cistern: {
    ceiling: 0x6cb8d4,
    floor: 0x2b86a8,
    side: 0x4d8ca8,
  },
  forge: {
    ceiling: 0xffa65c,
    floor: 0x994a22,
    side: 0xc46d3a,
  },
  vault: {
    ceiling: 0xb682f0,
    floor: 0x453566,
    side: 0x7658a6,
  },
  courtyard: {
    ceiling: 0xc2e6ff,
    floor: 0x4f7d5b,
    side: 0x8bb8c8,
  },
};

/**
 * Builds L0 + L1 spherical harmonics approximating colored indirect bounce light
 * from the room's ceiling (+Y), floor (-Y), and surrounding stone walls.
 */
function buildRoomSH(palette: RoomBouncePalette): THREE.SphericalHarmonics3 {
  const sh = new THREE.SphericalHarmonics3();
  const ceil = new THREE.Color(palette.ceiling);
  const floor = new THREE.Color(palette.floor);
  const side = new THREE.Color(palette.side);

  // L0 (DC ambient bounce): weighted average of ceiling, floor, and side bounce.
  sh.coefficients[0].set(
    (ceil.r * 0.35 + floor.r * 0.35 + side.r * 0.3) * 1.15,
    (ceil.g * 0.35 + floor.g * 0.35 + side.g * 0.3) * 1.15,
    (ceil.b * 0.35 + floor.b * 0.35 + side.b * 0.3) * 1.15,
  );
  // L1m0 (Y-axis directional bounce): positive = ceiling (+Y), negative = floor (-Y).
  sh.coefficients[1].set(
    (ceil.r - floor.r) * 0.45,
    (ceil.g - floor.g) * 0.45,
    (ceil.b - floor.b) * 0.45,
  );
  return sh;
}

/**
 * Single spatially-blended LightProbe providing per-room indirect diffuse bounce (GI approximation).
 * Three.js r174 sums all LightProbes in a scene globally, so we keep one probe and explicitly
 * blend its spherical-harmonic coefficients as the player moves between rooms.
 */
export class RoomIndirectLight {
  public readonly probe: THREE.LightProbe;
  private readonly roomSH: Record<RoomZoneId, THREE.SphericalHarmonics3>;
  private currentZone: RoomZoneId = 'hub';

  constructor(intensity = 0.28) {
    this.roomSH = {
      hub: buildRoomSH(ROOM_BOUNCE_PALETTES.hub),
      cistern: buildRoomSH(ROOM_BOUNCE_PALETTES.cistern),
      forge: buildRoomSH(ROOM_BOUNCE_PALETTES.forge),
      vault: buildRoomSH(ROOM_BOUNCE_PALETTES.vault),
      courtyard: buildRoomSH(ROOM_BOUNCE_PALETTES.courtyard),
    };
    this.probe = new THREE.LightProbe(this.roomSH.hub.clone(), intensity);
  }

  public get zone(): RoomZoneId {
    return this.currentZone;
  }

  public update(x: number, z: number, dt: number, snap = false): void {
    const targetZone = getRoomZoneAt(x, z);
    this.currentZone = targetZone;
    const targetSH = this.roomSH[targetZone];
    const blend = snap ? 1 : 1 - Math.exp(-Math.max(0, dt) * 4.5);

    for (let i = 0; i < 9; i++) {
      this.probe.sh.coefficients[i].lerp(targetSH.coefficients[i], blend);
    }
  }
}
