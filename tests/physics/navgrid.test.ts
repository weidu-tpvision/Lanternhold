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
});
