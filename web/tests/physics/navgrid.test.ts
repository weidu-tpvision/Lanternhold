import { describe, expect, it } from 'vitest';
import { makeBoxFromCenter } from '../../src/physics/collision';
import { NavGrid } from '../../src/physics/navgrid';

describe('2D A* NavGrid', () => {
  it('routes cleanly around a blocking pillar in the middle of a room', () => {
    const pillar = makeBoxFromCenter(0, 0, 3, 3, 'pillar', 4.6);
    const grid = new NavGrid({ minX: -8, maxX: 8, minZ: -8, maxZ: 8 }, [pillar], 0.75, 0.5);

    const path = grid.findPath(0, 5, 0, -5);
    expect(path.length).toBeGreaterThan(2);
    expect(path[path.length - 1]).toEqual({ x: 0, z: -5 });

    // No intermediate waypoint should land inside the pillar
    for (const pt of path) {
      const insidePillar = Math.abs(pt.x) < 1.5 && Math.abs(pt.z) < 1.5;
      expect(insidePillar).toBe(false);
    }
  });

  it('reuses search buffers after an unreachable goal and across overlapping routes', () => {
    const bounds = { minX: -8, maxX: 8, minZ: -8, maxZ: 8 };
    const walls = [
      makeBoxFromCenter(4, 0, 1, 16, 'divider'),
      makeBoxFromCenter(0, 0, 2, 2, 'pillar'),
    ];
    const grid = new NavGrid(bounds, walls);

    expect(grid.findPath(0, 5, 6, 5)).toEqual([{ x: 6, z: 5 }]);
    const outbound = grid.findPath(0, 5, 0, -5);
    const inbound = grid.findPath(0, -5, 0, 5);
    expect(outbound.length).toBeGreaterThan(1);
    expect(inbound.length).toBeGreaterThan(1);
    expect(outbound).toEqual(new NavGrid(bounds, walls).findPath(0, 5, 0, -5));
    expect(inbound).toEqual(new NavGrid(bounds, walls).findPath(0, -5, 0, 5));
    expect(grid.findPath(0, 5, 0, -5)).toEqual(outbound);
  });
});
