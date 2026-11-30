/**
 * Pure 2D XZ sliding collision for flat-floor levels.
 * Engine-agnostic and deterministic.
 */

export interface BoxCollider2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Height of the obstacle from y=0 (defaults to 4.6 m full wall) */
  height?: number;
  /** Optional identifier for dynamic doors or debugging */
  id?: string;
  /** Disabled colliders (e.g. opened doors) are skipped */
  active?: boolean;
}

export interface Vec2XZ {
  x: number;
  z: number;
}

export interface CircleCollider2D extends Vec2XZ {
  radius: number;
}

function resolveCircleVsBodies(
  position: Vec2XZ,
  previous: Vec2XZ,
  radius: number,
  bodies: readonly CircleCollider2D[],
): Vec2XZ | null {
  let { x, z } = position;
  for (const body of bodies) {
    let nx = x - body.x;
    let nz = z - body.z;
    let distance = Math.hypot(nx, nz);
    const clearance = radius + body.radius;
    if (distance >= clearance - 1e-6) continue;

    if (distance < 1e-8) {
      // If the centers coincide, keep the moving actor on its original side.
      nx = previous.x - body.x;
      nz = previous.z - body.z;
      distance = Math.hypot(nx, nz);
      if (distance < 1e-8) {
        nx = 1;
        distance = 1;
      }
    }

    x = body.x + (nx / distance) * clearance;
    z = body.z + (nz / distance) * clearance;
  }
  return x === position.x && z === position.z ? null : { x, z };
}

export function makeBoxFromCenter(
  centerX: number,
  centerZ: number,
  sizeX: number,
  sizeZ: number,
  id?: string,
  height = 4.6,
): BoxCollider2D {
  const halfX = sizeX * 0.5;
  const halfZ = sizeZ * 0.5;
  return {
    minX: centerX - halfX,
    maxX: centerX + halfX,
    minZ: centerZ - halfZ,
    maxZ: centerZ + halfZ,
    height,
    id,
    active: true,
  };
}

/**
 * Push a circle out of all active AABB colliders using iterative depenetration.
 */
export function resolveCircleVsAABBs(
  x: number,
  z: number,
  radius: number,
  colliders: readonly BoxCollider2D[],
  iterations = 4,
): Vec2XZ {
  let px = x;
  let pz = z;
  const radiusSq = radius * radius;

  for (let iter = 0; iter < iterations; iter++) {
    let anyCollision = false;

    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      if (box.active === false) continue;

      const closestX = Math.max(box.minX, Math.min(px, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(pz, box.maxZ));

      const diffX = px - closestX;
      const diffZ = pz - closestZ;
      const distSq = diffX * diffX + diffZ * diffZ;

      if (distSq >= radiusSq) {
        continue;
      }

      anyCollision = true;

      if (distSq > 1e-10) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        px += (diffX / dist) * push;
        pz += (diffZ / dist) * push;
      } else {
        // Circle center is inside the AABB: push out via the shallowest face
        const leftPen = px - box.minX;
        const rightPen = box.maxX - px;
        const topPen = pz - box.minZ;
        const bottomPen = box.maxZ - pz;
        const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);

        if (minPen === leftPen) {
          px = box.minX - radius;
        } else if (minPen === rightPen) {
          px = box.maxX + radius;
        } else if (minPen === topPen) {
          pz = box.minZ - radius;
        } else {
          pz = box.maxZ + radius;
        }
      }
    }

    if (!anyCollision) {
      break;
    }
  }

  return { x: px, z: pz };
}

/**
 * Move a circle by (dx, dz) with automatic substepping so fast movement
 * cannot tunnel through walls or bodies, and smooth sliding along corners.
 */
export function moveWithSlide(
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
  colliders: readonly BoxCollider2D[],
  bodies: readonly CircleCollider2D[] = [],
): Vec2XZ {
  const dist = Math.hypot(dx, dz);
  const maxStep = Math.max(radius * 0.45, 0.05);
  const steps = Math.max(1, Math.ceil(dist / maxStep));
  const stepX = dx / steps;
  const stepZ = dz / steps;

  let position = { x, z };

  for (let s = 0; s < steps; s++) {
    let next = resolveCircleVsAABBs(position.x + stepX, position.z + stepZ, radius, colliders);
    // Alternate corrections so being squeezed next to a wall cannot push an actor through it.
    for (let attempt = 0; attempt <= 4; attempt++) {
      const separated = resolveCircleVsBodies(next, position, radius, bodies);
      if (!separated) {
        position = next;
        break;
      }
      if (attempt < 4) next = resolveCircleVsAABBs(separated.x, separated.z, radius, colliders);
    }
  }

  return position;
}
