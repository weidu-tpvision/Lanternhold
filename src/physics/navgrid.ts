import type { BoxCollider2D, Vec2XZ } from './collision';
import { hasLineOfSight2D } from './raycast';

/**
 * Lightweight 2D A* navigation grid built directly from BoxCollider2D walls.
 * Designed for flat-floor levels so enemies navigate cleanly around pillars and corners.
 */
export class NavGrid {
  private readonly minX: number;
  private readonly minZ: number;
  private readonly cellSize: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly blocked: Uint8Array;
  private readonly colliders: readonly BoxCollider2D[];
  // Reusable A* scratch buffers stamped per search to avoid per-query allocations.
  private readonly gScore: Float32Array;
  private readonly fScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly gStamp: Uint32Array;
  private readonly closedStamp: Uint32Array;
  private readonly openStamp: Uint32Array;
  private readonly openList: number[] = [];
  private searchStamp = 0;

  constructor(
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
    colliders: readonly BoxCollider2D[],
    cellSize = 0.75,
    agentRadius = 0.52,
  ) {
    this.minX = bounds.minX;
    this.minZ = bounds.minZ;
    this.cellSize = cellSize;
    this.cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / cellSize));
    this.rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / cellSize));
    const total = this.cols * this.rows;
    this.blocked = new Uint8Array(total);
    this.colliders = colliders;
    this.gScore = new Float32Array(total);
    this.fScore = new Float32Array(total);
    this.cameFrom = new Int32Array(total);
    this.gStamp = new Uint32Array(total);
    this.closedStamp = new Uint32Array(total);
    this.openStamp = new Uint32Array(total);

    this.bake(agentRadius);
  }

  private bake(agentRadius: number): void {
    for (let r = 0; r < this.rows; r++) {
      const wz = this.minZ + (r + 0.5) * this.cellSize;
      for (let c = 0; c < this.cols; c++) {
        const wx = this.minX + (c + 0.5) * this.cellSize;
        for (let i = 0; i < this.colliders.length; i++) {
          const box = this.colliders[i];
          if (box.active === false) continue;
          if (
            wx >= box.minX - agentRadius &&
            wx <= box.maxX + agentRadius &&
            wz >= box.minZ - agentRadius &&
            wz <= box.maxZ + agentRadius
          ) {
            this.blocked[r * this.cols + c] = 1;
            break;
          }
        }
      }
    }
  }

  private worldToCell(x: number, z: number): { c: number; r: number } {
    const c = Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.minX) / this.cellSize)));
    const r = Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.minZ) / this.cellSize)));
    return { c, r };
  }

  private cellToWorld(c: number, r: number): Vec2XZ {
    return {
      x: this.minX + (c + 0.5) * this.cellSize,
      z: this.minZ + (r + 0.5) * this.cellSize,
    };
  }

  private isWalkable(c: number, r: number): boolean {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return false;
    return this.blocked[r * this.cols + c] === 0;
  }

  private findNearestWalkable(c: number, r: number): { c: number; r: number } | null {
    if (this.isWalkable(c, r)) return { c, r };
    for (let radius = 1; radius <= 4; radius++) {
      for (let dr = -radius; dr <= radius; dr++) {
        for (let dc = -radius; dc <= radius; dc++) {
          if (this.isWalkable(c + dc, r + dr)) {
            return { c: c + dc, r: r + dr };
          }
        }
      }
    }
    return null;
  }

  public findPath(startX: number, startZ: number, goalX: number, goalZ: number): Vec2XZ[] {
    // Fast path: direct unobstructed line of sight across all obstacles (including low basins)
    if (hasLineOfSight2D(startX, startZ, goalX, goalZ, this.colliders, 0.1)) {
      return [{ x: goalX, z: goalZ }];
    }

    const rawStart = this.worldToCell(startX, startZ);
    const rawGoal = this.worldToCell(goalX, goalZ);
    const start = this.findNearestWalkable(rawStart.c, rawStart.r);
    const goal = this.findNearestWalkable(rawGoal.c, rawGoal.r);
    if (!start || !goal) {
      return [{ x: goalX, z: goalZ }];
    }

    const startIdx = start.r * this.cols + start.c;
    const goalIdx = goal.r * this.cols + goal.c;
    if (startIdx === goalIdx) {
      return [{ x: goalX, z: goalZ }];
    }

    this.searchStamp += 1;
    if (this.searchStamp === 0xffffffff) {
      this.gStamp.fill(0);
      this.closedStamp.fill(0);
      this.openStamp.fill(0);
      this.searchStamp = 1;
    }
    const stamp = this.searchStamp;
    const { gScore, fScore, cameFrom, gStamp, closedStamp, openStamp, openList } = this;
    openList.length = 0;

    gScore[startIdx] = 0;
    gStamp[startIdx] = stamp;
    cameFrom[startIdx] = -1;
    fScore[startIdx] = Math.hypot(goal.c - start.c, goal.r - start.r);
    openList.push(startIdx);
    openStamp[startIdx] = stamp;

    const dirs: readonly [number, number, number][] = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.4142],
      [1, -1, 1.4142],
      [-1, 1, 1.4142],
      [-1, -1, 1.4142],
    ];

    let iterations = 0;
    const maxIterations = 2500;

    while (openList.length > 0 && iterations++ < maxIterations) {
      // Pop lowest fScore
      let bestPos = 0;
      let current = openList[0];
      let bestF = fScore[current];
      for (let i = 1; i < openList.length; i++) {
        const idx = openList[i];
        if (fScore[idx] < bestF) {
          bestF = fScore[idx];
          current = idx;
          bestPos = i;
        }
      }
      openList[bestPos] = openList[openList.length - 1];
      openList.pop();
      openStamp[current] = 0;

      if (current === goalIdx) {
        const path: Vec2XZ[] = [];
        let trace = current;
        while (trace !== -1 && trace !== startIdx) {
          const tc = trace % this.cols;
          const tr = Math.floor(trace / this.cols);
          path.push(this.cellToWorld(tc, tr));
          trace = cameFrom[trace];
        }
        path.reverse();
        if (path.length > 0) {
          path[path.length - 1] = { x: goalX, z: goalZ };
        }
        return path;
      }

      closedStamp[current] = stamp;
      const cc = current % this.cols;
      const cr = Math.floor(current / this.cols);

      for (let d = 0; d < dirs.length; d++) {
        const [dc, dr, cost] = dirs[d];
        const nc = cc + dc;
        const nr = cr + dr;
        if (!this.isWalkable(nc, nr)) continue;

        // Prevent corner-cutting across diagonal blocked cells
        if (dc !== 0 && dr !== 0) {
          if (!this.isWalkable(cc + dc, cr) || !this.isWalkable(cc, cr + dr)) continue;
        }

        const nIdx = nr * this.cols + nc;
        if (closedStamp[nIdx] === stamp) continue;

        const tentativeG = gScore[current] + cost;
        if (gStamp[nIdx] !== stamp || tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = current;
          gScore[nIdx] = tentativeG;
          gStamp[nIdx] = stamp;
          fScore[nIdx] = tentativeG + Math.hypot(goal.c - nc, goal.r - nr);
          if (openStamp[nIdx] !== stamp) {
            openList.push(nIdx);
            openStamp[nIdx] = stamp;
          }
        }
      }
    }

    return [{ x: goalX, z: goalZ }];
  }
}
