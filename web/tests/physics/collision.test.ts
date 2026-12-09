import { describe, expect, it } from 'vitest';
import { type BoxCollider2D, makeBoxFromCenter, moveWithSlide } from '../../src/physics/collision';

describe('2D XZ circle-vs-AABB sliding collision', () => {
  it('stops cleanly against a solid wall without clipping', () => {
    const wall: BoxCollider2D = { minX: 2, maxX: 3, minZ: -5, maxZ: 5, active: true };
    const radius = 0.42;
    const result = moveWithSlide(1.0, 0, 2.0, 0, radius, [wall]);

    expect(result.x).toBeCloseTo(2 - radius, 4);
    expect(result.z).toBeCloseTo(0, 4);
  });

  it('slides smoothly along a wall when moving diagonally', () => {
    const wall: BoxCollider2D = { minX: 2, maxX: 3, minZ: -10, maxZ: 10, active: true };
    const radius = 0.42;
    const result = moveWithSlide(1.5, 0, 1.0, 1.5, radius, [wall]);

    expect(result.x).toBeCloseTo(2 - radius, 4);
    expect(result.z).toBeCloseTo(1.5, 4);
  });

  it('prevents clipping into an inside 90-degree corner', () => {
    const eastWall: BoxCollider2D = { minX: 2, maxX: 3, minZ: -5, maxZ: 5, active: true };
    const southWall: BoxCollider2D = { minX: -5, maxX: 5, minZ: 2, maxZ: 3, active: true };
    const radius = 0.42;
    const result = moveWithSlide(1.4, 1.4, 1.5, 1.5, radius, [eastWall, southWall]);

    expect(result.x).toBeLessThanOrEqual(2 - radius + 1e-4);
    expect(result.z).toBeLessThanOrEqual(2 - radius + 1e-4);
  });

  it('does not tunnel through a thin wall during high-speed movement', () => {
    const thinWall = makeBoxFromCenter(2.0, 0, 0.2, 6);
    const radius = 0.42;
    // Huge single-step delta trying to jump past the wall
    const result = moveWithSlide(0.5, 0, 4.0, 0, radius, [thinWall]);

    expect(result.x).toBeCloseTo(thinWall.minX - radius, 4);
  });

  it('ignores inactive colliders (e.g. open doors)', () => {
    const openDoor: BoxCollider2D = { minX: 2, maxX: 3, minZ: -2, maxZ: 2, active: false };
    const result = moveWithSlide(1.0, 0, 3.0, 0, 0.42, [openDoor]);

    expect(result.x).toBeCloseTo(4.0, 4);
  });
});

describe('Moving against solid bodies', () => {
  const monster = { x: 0, z: 0, radius: 0.5 };
  const playerRadius = 0.42;
  const clearance = monster.radius + playerRadius;

  it('stops a direct sprint at the monster even with a long movement step', () => {
    const result = moveWithSlide(-2, 0, 4, 0, playerRadius, [], [monster]);
    expect(result.x).toBeCloseTo(-clearance, 5);
    expect(result.z).toBe(0);
  });

  it('slides past the side of a monster when there is room', () => {
    const result = moveWithSlide(-2, 0.65, 4, 0, playerRadius, [], [monster]);
    expect(result.x).toBeGreaterThan(1.5);
    expect(result.z).toBeGreaterThan(0.65);
  });

  it('cannot squeeze between a monster and a wall when the gap is too narrow', () => {
    const wall = makeBoxFromCenter(2.5, 0, 1, 10);
    const body = { ...monster, x: 0.7 };
    const result = moveWithSlide(wall.minX - playerRadius, 1, 0, -2, playerRadius, [wall], [body]);
    expect(result.x).toBeLessThanOrEqual(wall.minX - playerRadius + 1e-6);
    expect(result.z).toBeGreaterThan(0);
    expect(Math.hypot(result.x - body.x, result.z - body.z)).toBeGreaterThanOrEqual(
      clearance - 1e-6,
    );
  });

  it('slides along a patrol boundary without pushing back into another body', () => {
    const bounds = { minX: 0, maxX: 8, minZ: -8, maxZ: 8 };
    const body = { x: 0.4, z: 0, radius: 0.5 };
    const result = moveWithSlide(0, 0.93, 0, -0.075, 0.5, [], [body], bounds);

    expect(result.x).toBe(0);
    expect(result.z).toBeLessThan(0.93);
    expect(Math.hypot(result.x - body.x, result.z - body.z)).toBeGreaterThanOrEqual(1 - 1e-6);
  });
});
