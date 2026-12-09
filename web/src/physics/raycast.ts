import type { BoxCollider2D } from './collision';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CylinderHurtbox {
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
}

/**
 * Slab intersection of a 3D ray (origin + t * dir) with an axis-aligned box.
 * Returns the nearest hit distance t in [0, maxDist], or null if no hit.
 */
export function rayVsBox3D(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  maxDist: number,
): number | null {
  let tMin = 0;
  let tMax = maxDist;

  // X slab
  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Z slab
  if (Math.abs(dz) < 1e-8) {
    if (oz < minZ || oz > maxZ) return null;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= maxDist ? tMin : null;
}

/**
 * Raycast against all active level walls, floor (y=0), and ceiling.
 * Returns nearest hit distance (clamped to maxDist).
 */
export function raycastWorld(
  origin: Vec3,
  dir: Vec3,
  colliders: readonly BoxCollider2D[],
  maxDist: number,
  ceilingY = 4.6,
): { distance: number; hitWorld: boolean } {
  let nearest = maxDist;
  let hitWorld = false;

  // Floor plane (y = 0)
  if (dir.y < -1e-6 && origin.y > 0) {
    const t = -origin.y / dir.y;
    if (t >= 0 && t < nearest) {
      nearest = t;
      hitWorld = true;
    }
  }

  // Ceiling plane
  if (dir.y > 1e-6 && origin.y < ceilingY) {
    const t = (ceilingY - origin.y) / dir.y;
    if (t >= 0 && t < nearest) {
      nearest = t;
      hitWorld = true;
    }
  }

  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.active === false) continue;
    const h = b.height ?? ceilingY;
    const t = rayVsBox3D(
      origin.x,
      origin.y,
      origin.z,
      dir.x,
      dir.y,
      dir.z,
      b.minX,
      b.maxX,
      0,
      h,
      b.minZ,
      b.maxZ,
      nearest,
    );
    if (t !== null && t < nearest) {
      nearest = t;
      hitWorld = true;
    }
  }

  return { distance: nearest, hitWorld };
}

/**
 * Ray intersection with an upright finite cylinder hurtbox (y in [minY, maxY]).
 */
export function rayVsCylinderY(
  origin: Vec3,
  dir: Vec3,
  cyl: CylinderHurtbox,
  maxDist: number,
): number | null {
  const rx = origin.x - cyl.x;
  const rz = origin.z - cyl.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  const b = 2 * (rx * dir.x + rz * dir.z);
  const c = rx * rx + rz * rz - cyl.radius * cyl.radius;

  let bestT: number | null = null;

  if (a > 1e-8) {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sqrtDisc = Math.sqrt(disc);
    const t0 = (-b - sqrtDisc) / (2 * a);
    const t1 = (-b + sqrtDisc) / (2 * a);

    for (const t of [t0, t1]) {
      if (t >= 0 && t <= maxDist) {
        const yAtT = origin.y + dir.y * t;
        if (yAtT >= cyl.minY && yAtT <= cyl.maxY) {
          if (bestT === null || t < bestT) bestT = t;
        }
      }
    }
  }

  // Check top/bottom caps
  if (Math.abs(dir.y) > 1e-8) {
    for (const capY of [cyl.minY, cyl.maxY]) {
      const t = (capY - origin.y) / dir.y;
      if (t >= 0 && t <= maxDist) {
        const hx = origin.x + dir.x * t - cyl.x;
        const hz = origin.z + dir.z * t - cyl.z;
        if (hx * hx + hz * hz <= cyl.radius * cyl.radius) {
          if (bestT === null || t < bestT) bestT = t;
        }
      }
    }
  }

  return bestT;
}

/**
 * 2D XZ segment-vs-AABB check for line-of-sight or swept projectile vs walls.
 * Expands each AABB by `expandRadius` (0 for thin LOS ray, orbRadius for swept orbs).
 */
export function sweepSegmentVsWalls2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  colliders: readonly BoxCollider2D[],
  expandRadius = 0,
  minObstacleHeight = 1.35,
): number | null {
  const dx = bx - ax;
  const dz = bz - az;
  let bestT: number | null = null;

  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
    if (box.active === false) continue;
    const h = box.height ?? 4.6;
    if (h < minObstacleHeight) continue;

    const minX = box.minX - expandRadius;
    const maxX = box.maxX + expandRadius;
    const minZ = box.minZ - expandRadius;
    const maxZ = box.maxZ + expandRadius;

    let tMin = 0;
    let tMax = 1;

    if (Math.abs(dx) < 1e-8) {
      if (ax < minX || ax > maxX) continue;
    } else {
      const inv = 1 / dx;
      let t1 = (minX - ax) * inv;
      let t2 = (maxX - ax) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }

    if (Math.abs(dz) < 1e-8) {
      if (az < minZ || az > maxZ) continue;
    } else {
      const inv = 1 / dz;
      let t1 = (minZ - az) * inv;
      let t2 = (maxZ - az) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }

    if (tMin >= 0 && tMin <= 1) {
      if (bestT === null || tMin < bestT) {
        bestT = tMin;
      }
    }
  }

  return bestT;
}

export function hasLineOfSight2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  colliders: readonly BoxCollider2D[],
  minObstacleHeight = 1.35,
): boolean {
  return sweepSegmentVsWalls2D(ax, az, bx, bz, colliders, 0, minObstacleHeight) === null;
}

/**
 * Swept 2D XZ segment vs circle (used for orb-vs-player collision).
 * Returns normalized hit fraction t in [0, 1] or null.
 */
export function sweepSegmentVsCircle2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  combinedRadius: number,
): number | null {
  const dx = bx - ax;
  const dz = bz - az;
  const fx = ax - cx;
  const fz = az - cz;

  const rSq = combinedRadius * combinedRadius;
  if (fx * fx + fz * fz <= rSq) return 0;

  const a = dx * dx + dz * dz;
  if (a < 1e-10) return null;

  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - rSq;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}
