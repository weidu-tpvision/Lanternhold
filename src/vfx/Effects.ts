import * as THREE from 'three';
import { MEDKIT, PLAYER, SPITTER } from '../config/balance';
import type { BoxCollider2D } from '../physics/collision';
import { sweepSegmentVsCircle2D, sweepSegmentVsWalls2D } from '../physics/raycast';

type TracerMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

interface TracerBeam {
  mesh: TracerMesh;
  pool: TracerMesh[];
  life: number;
  maxLife: number;
  initialOpacity: number;
  baseScaleY: number;
}

interface SparkParticle {
  mesh: TracerMesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const SPIKE_DIRS: readonly [number, number, number][] = [
  [0, 0, 0],
  [0, 0, Math.PI / 2],
  [Math.PI / 2, 0, 0],
  [0, 0, Math.PI / 4],
  [0, 0, -Math.PI / 4],
];

export class EffectsManager {
  private readonly scene: THREE.Scene;
  private readonly tracers: TracerBeam[] = [];
  private readonly sparks: SparkParticle[] = [];
  private readonly boltCorePool: TracerMesh[] = [];
  private readonly boltHaloPool: TracerMesh[] = [];
  private readonly spikePool: TracerMesh[] = [];
  private readonly impactCorePool: TracerMesh[] = [];
  private readonly sparkPool: TracerMesh[] = [];
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly sparkGeo = new THREE.OctahedronGeometry(0.055, 0);
  private readonly boltCoreGeo = new THREE.CylinderGeometry(0.012, 0.026, 1, 6);
  private readonly boltHaloGeo = new THREE.CylinderGeometry(0.03, 0.056, 1, 6);
  private readonly spikeGeo = new THREE.OctahedronGeometry(0.082, 0).scale(0.42, 2.35, 0.42);
  private readonly impactCoreGeo = new THREE.OctahedronGeometry(0.105, 0);
  private readonly orbGeo = new THREE.IcosahedronGeometry(SPITTER.orbRadius, 0);
  private readonly orbMat = new THREE.MeshStandardMaterial({
    color: 0xff70d9,
    emissive: 0xd936b3,
    emissiveIntensity: 1.6,
    roughness: 0.2,
    flatShading: true,
  });

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  private acquireMesh(
    pool: TracerMesh[],
    geometry: THREE.BufferGeometry,
    createMaterial: () => THREE.MeshBasicMaterial,
  ): TracerMesh {
    const recycled = pool.pop();
    if (recycled) {
      recycled.scale.set(1, 1, 1);
      recycled.rotation.set(0, 0, 0);
      return recycled;
    }
    return new THREE.Mesh(geometry, createMaterial());
  }

  public spawnOrb(x: number, y: number, z: number, dirX: number, dirZ: number): OrbProjectile {
    const mesh = new THREE.Mesh(this.orbGeo, this.orbMat);
    const orb = new OrbProjectile(mesh, x, y, z, dirX, dirZ);
    this.scene.add(mesh);
    return orb;
  }

  private addTracer(mesh: TracerMesh, pool: TracerMesh[], life: number, baseScaleY = 1): void {
    this.scene.add(mesh);
    this.tracers.push({
      mesh,
      pool,
      life,
      maxLife: life,
      initialOpacity: mesh.material.opacity,
      baseScaleY,
    });
  }

  public spawnBoltTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    this.tmpDir.subVectors(end, start);
    const len = this.tmpDir.length();
    if (len < 0.05) return;

    this.tmpMid.addVectors(start, end).multiplyScalar(0.5);
    this.tmpQuat.setFromUnitVectors(UP_AXIS, this.tmpDir.normalize());

    // Tapered bright golden-amber energy beam (wider at muzzle, focused toward impact like demo.jpg)
    const coreMesh = this.acquireMesh(
      this.boltCorePool,
      this.boltCoreGeo,
      () =>
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(0xffd044).multiplyScalar(1.45),
          transparent: true,
          opacity: 0.96,
        }),
    );
    coreMesh.material.opacity = 0.96;
    coreMesh.position.copy(this.tmpMid);
    coreMesh.quaternion.copy(this.tmpQuat);
    coreMesh.scale.set(1, len, 1);
    this.addTracer(coreMesh, this.boltCorePool, 0.14, len);

    // Warm golden outer glow cone
    const haloMesh = this.acquireMesh(
      this.boltHaloPool,
      this.boltHaloGeo,
      () =>
        new THREE.MeshBasicMaterial({
          color: 0xff9a1a,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
    );
    haloMesh.material.opacity = 0.42;
    haloMesh.position.copy(this.tmpMid);
    haloMesh.quaternion.copy(this.tmpQuat);
    haloMesh.scale.set(1, len, 1);
    this.addTracer(haloMesh, this.boltHaloPool, 0.15, len);
  }

  public spawnImpactSparks(point: THREE.Vector3, color: number, count = 8): void {
    // Multi-spiked 3D golden-amber starburst flash at impact center (matches demo.jpg)
    for (let i = 0; i < SPIKE_DIRS.length; i++) {
      const [rx, ry, rz] = SPIKE_DIRS[i];
      const spike = this.acquireMesh(
        this.spikePool,
        this.spikeGeo,
        () =>
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
      );
      spike.material.color.setHex(color).multiplyScalar(1.35);
      spike.material.opacity = 0.9;
      spike.position.copy(point);
      spike.rotation.set(rx, ry, rz);
      this.addTracer(spike, this.spikePool, 0.16);
    }

    // Bright glowing central impact core
    const core = this.acquireMesh(
      this.impactCorePool,
      this.impactCoreGeo,
      () =>
        new THREE.MeshBasicMaterial({
          color: 0xfff0a0,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
    );
    core.material.opacity = 0.96;
    core.position.copy(point);
    this.addTracer(core, this.impactCorePool, 0.15);

    // Flying golden diamond sparks
    for (let i = 0; i < count; i++) {
      const mesh = this.acquireMesh(
        this.sparkPool,
        this.sparkGeo,
        () =>
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 1,
          }),
      );
      mesh.material.color.setHex(color);
      mesh.material.opacity = 1;
      mesh.position.copy(point);
      this.scene.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const speed = 2.2 + Math.random() * 3.8;
      this.sparks.push({
        mesh,
        vx: Math.cos(angle) * speed,
        vy: 1.0 + Math.random() * 3.0,
        vz: Math.sin(angle) * speed,
        life: 0.26 + Math.random() * 0.18,
        maxLife: 0.44,
      });
    }
  }

  public step(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.pool.push(t.mesh);
        this.tracers.splice(i, 1);
      } else {
        const ratio = t.life / t.maxLife;
        t.mesh.material.opacity = t.initialOpacity * ratio;
        t.mesh.scale.set(ratio, t.baseScaleY, ratio);
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        this.sparkPool.push(s.mesh);
        this.sparks.splice(i, 1);
      } else {
        s.vy -= 9.5 * dt;
        s.mesh.position.x += s.vx * dt;
        s.mesh.position.y = Math.max(0.05, s.mesh.position.y + s.vy * dt);
        s.mesh.position.z += s.vz * dt;
        const ratio = Math.min(1, s.life / s.maxLife);
        s.mesh.material.opacity = ratio;
        s.mesh.scale.setScalar(ratio);
      }
    }
  }

  public clear(): void {
    for (const t of this.tracers) {
      this.scene.remove(t.mesh);
      t.pool.push(t.mesh);
    }
    this.tracers.length = 0;

    for (const s of this.sparks) {
      this.scene.remove(s.mesh);
      this.sparkPool.push(s.mesh);
    }
    this.sparks.length = 0;
  }

  public dispose(): void {
    this.clear();
    const pools = [
      this.boltCorePool,
      this.boltHaloPool,
      this.spikePool,
      this.impactCorePool,
      this.sparkPool,
    ];
    for (const pool of pools) {
      for (const mesh of pool) {
        mesh.material.dispose();
      }
      pool.length = 0;
    }
    this.sparkGeo.dispose();
    this.boltCoreGeo.dispose();
    this.boltHaloGeo.dispose();
    this.spikeGeo.dispose();
    this.impactCoreGeo.dispose();
    this.orbGeo.dispose();
    this.orbMat.dispose();
  }
}

export class OrbProjectile {
  public x: number;
  public y: number;
  public z: number;
  private prevX: number;
  private prevZ: number;
  public readonly vx: number;
  public readonly vz: number;
  public alive = true;
  private life: number = SPITTER.orbLifetimeSeconds;
  constructor(
    public readonly mesh: THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshStandardMaterial>,
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
  ) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.prevX = x;
    this.prevZ = z;
    this.vx = dirX * SPITTER.orbSpeed;
    this.vz = dirZ * SPITTER.orbSpeed;

    this.mesh.position.set(x, y, z);
  }

  /**
   * Advances orb with swept segment collision against walls and the player.
   * Returns 'player' | 'wall' | 'expired' | null.
   */
  public step(
    dt: number,
    colliders: readonly BoxCollider2D[],
    playerX: number,
    playerZ: number,
  ): 'player' | 'wall' | 'expired' | null {
    if (!this.alive) return null;

    this.prevX = this.x;
    this.prevZ = this.z;
    this.life -= dt;
    if (this.life <= 0) {
      this.alive = false;
      return 'expired';
    }

    const nextX = this.x + this.vx * dt;
    const nextZ = this.z + this.vz * dt;

    const wallT = sweepSegmentVsWalls2D(
      this.x,
      this.z,
      nextX,
      nextZ,
      colliders,
      SPITTER.orbRadius,
      1.35,
    );
    const playerT = sweepSegmentVsCircle2D(
      this.x,
      this.z,
      nextX,
      nextZ,
      playerX,
      playerZ,
      PLAYER.radius + SPITTER.orbRadius,
    );

    if (playerT !== null && (wallT === null || playerT <= wallT)) {
      this.x += (nextX - this.x) * playerT;
      this.z += (nextZ - this.z) * playerT;
      this.mesh.position.set(this.x, this.y, this.z);
      this.alive = false;
      return 'player';
    }

    if (wallT !== null) {
      this.x += (nextX - this.x) * wallT;
      this.z += (nextZ - this.z) * wallT;
      this.mesh.position.set(this.x, this.y, this.z);
      this.alive = false;
      return 'wall';
    }

    this.x = nextX;
    this.z = nextZ;
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.y += dt * 5;
    this.mesh.rotation.x += dt * 3;
    return null;
  }

  public remove(): void {
    this.mesh.removeFromParent();
  }

  public applyRenderInterpolation(alpha: number): void {
    if (!this.alive) return;
    const t = Math.max(0, Math.min(1, alpha));
    this.mesh.position.set(
      this.prevX + (this.x - this.prevX) * t,
      this.y,
      this.prevZ + (this.z - this.prevZ) * t,
    );
  }
}

export class MedkitPickup {
  public readonly x: number;
  public readonly z: number;
  public collected = false;
  public readonly group: THREE.Group;
  private animTime = Math.random() * Math.PI * 2;

  constructor(x: number, z: number) {
    this.x = x;
    this.z = z;
    this.group = new THREE.Group();
    this.group.position.set(x, 0.72, z);

    const boxMat = new THREE.MeshStandardMaterial({
      color: 0xf4f7fb,
      roughness: 0.45,
      flatShading: true,
    });
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0x38c172,
      emissive: 0x26a65b,
      emissiveIntensity: 0.9,
      roughness: 0.3,
      flatShading: true,
    });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.34), boxMat);
    this.group.add(body);

    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.28, 0.38), crossMat);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.11, 0.38), crossMat);
    this.group.add(crossV, crossH);
  }

  public step(dt: number, playerX: number, playerZ: number, playerHealth: number): boolean {
    if (this.collected) return false;

    this.animTime += dt * 2.6;
    this.group.position.y = 0.72 + Math.sin(this.animTime) * 0.12;
    this.group.rotation.y += dt * 1.4;

    const dist = Math.hypot(playerX - this.x, playerZ - this.z);
    // Stay available if touched at full health
    if (dist <= MEDKIT.pickupRadius && playerHealth < PLAYER.maxHealth) {
      this.collected = true;
      this.group.visible = false;
      return true;
    }

    return false;
  }
}
