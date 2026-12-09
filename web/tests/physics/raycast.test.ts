import { describe, expect, it } from 'vitest';
import { makeBoxFromCenter } from '../../src/physics/collision';
import {
  hasLineOfSight2D,
  raycastWorld,
  rayVsCylinderY,
  sweepSegmentVsCircle2D,
  sweepSegmentVsWalls2D,
} from '../../src/physics/raycast';

describe('Raycast and swept projectile checks', () => {
  it('stops hitscan rays at the nearest wall before hitting an enemy behind cover', () => {
    const pillar = makeBoxFromCenter(0, -4, 2, 2, 'pillar', 4.6);
    const origin = { x: 0, y: 1.6, z: 0 };
    const dir = { x: 0, y: 0, z: -1 };

    const worldHit = raycastWorld(origin, dir, [pillar], 50);
    const enemyHit = rayVsCylinderY(
      origin,
      dir,
      { x: 0, z: -7, radius: 0.68, minY: 0, maxY: 1.75 },
      50,
    );

    expect(worldHit.hitWorld).toBe(true);
    expect(worldHit.distance).toBeCloseTo(3.0, 4);
    expect(enemyHit).not.toBeNull();
    expect(worldHit.distance).toBeLessThan(enemyHit!);
  });

  it('allows shooting over a low basin while still blocking on tall walls', () => {
    const lowBasin = makeBoxFromCenter(0, -4, 2.2, 2.2, 'basin', 0.9);
    const origin = { x: 0, y: 1.6, z: 0 };
    const dir = { x: 0, y: 0, z: -1 };

    const worldHit = raycastWorld(origin, dir, [lowBasin], 20);
    expect(worldHit.hitWorld).toBe(false);
    expect(hasLineOfSight2D(0, 0, 0, -8, [lowBasin])).toBe(true);
  });

  it('catches swept Spitter orbs against a thin pillar without tunneling', () => {
    const thinWall = makeBoxFromCenter(0, -5, 2, 0.3, 'thin', 4.6);
    const t = sweepSegmentVsWalls2D(0, 0, 0, -10, [thinWall], 0.24);
    expect(t).not.toBeNull();
    // Front face at z = -4.85, expanded by orbRadius 0.24 -> hit at z = -4.61 => t = 0.461
    expect(t!).toBeCloseTo(0.461, 4);
  });

  it('detects swept orb collision with player circle', () => {
    const t = sweepSegmentVsCircle2D(0, -4, 0, 4, 0.2, 0, 0.42 + 0.24);
    expect(t).not.toBeNull();
    expect(t!).toBeGreaterThan(0.3);
    expect(t!).toBeLessThan(0.5);
  });

  it('lets a grazing Spitter orb pass cleanly beside a tightened 1.15 m column while blocking direct hits', () => {
    const column = makeBoxFromCenter(0, -5, 1.4 * 0.82, 1.4 * 0.82, 'pillar', 4.6);
    // Direct hit through column center -> blocked
    expect(sweepSegmentVsWalls2D(0.4, 0, 0.4, -10, [column], 0.24)).not.toBeNull();
    // Grazing orb with center at x = 0.85 (outer edge 0.61 m > 0.574 m column face) -> passes cleanly
    expect(sweepSegmentVsWalls2D(0.85, 0, 0.85, -10, [column], 0.24)).toBeNull();
  });
});
