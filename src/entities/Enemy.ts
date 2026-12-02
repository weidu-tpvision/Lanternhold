import * as THREE from 'three';
import { ENEMY_COMMON, PLAYER, PROWLER, SPITTER, VAULT_GUARDIAN } from '../config/balance';
import { GuardianCharge, type GuardianChargeEvent } from '../game/GuardianCharge';
import { createContactShadowTexture } from '../level/ProceduralTextures';
import {
  type BoxCollider2D,
  type CircleCollider2D,
  moveWithSlide,
  type Vec2XZ,
} from '../physics/collision';
import type { NavGrid } from '../physics/navgrid';
import { type CylinderHurtbox, hasLineOfSight2D, type Vec3 } from '../physics/raycast';

let sharedContactShadowTex: THREE.CanvasTexture | null = null;
function getEnemyContactShadowTex(): THREE.CanvasTexture {
  if (!sharedContactShadowTex) {
    sharedContactShadowTex = createContactShadowTexture();
  }
  return sharedContactShadowTex;
}

function chamferedBox(
  width: number,
  height: number,
  depth: number,
  bevel = 0.045,
): THREE.BufferGeometry {
  const hw = Math.max(0.01, width * 0.5 - bevel);
  const hh = Math.max(0.01, height * 0.5 - bevel);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, depth - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

export type EnemyState = 'patrol' | 'chase' | 'windup' | 'recovery' | 'defeated';

export interface EnemyZoneBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface EnemyStepContext {
  dt: number;
  playerX: number;
  playerZ: number;
  playerAlive: boolean;
  colliders: readonly BoxCollider2D[];
  navGrid: NavGrid;
  otherEnemies?: readonly (CircleCollider2D & { id?: string })[];
  onMeleeHitPlayer: (damage: number) => void;
  onSpawnOrb: (x: number, y: number, z: number, dirX: number, dirZ: number) => void;
  onProwlerWindup: () => void;
  onProwlerSwing: () => void;
  onSpitterWindup: () => void;
  onSpitterFire: () => void;
  onGuardianCharge: (event: GuardianChargeEvent, x: number, z: number) => void;
}

export interface ProwlerOptions {
  maxHealth?: number;
  scale?: number;
  stars?: number;
  zone?: EnemyZoneBounds;
  patrolPoints?: Vec2XZ[];
  sightObstacleHeight?: number;
}

export interface SpitterOptions {
  zone?: EnemyZoneBounds;
  patrolPoints?: Vec2XZ[];
}

export abstract class Enemy {
  public readonly id: string;
  public readonly kind: 'prowler' | 'spitter';
  public x: number;
  public z: number;
  public yaw = 0;
  public health: number;
  public readonly maxHealth: number;
  public readonly stars: number;
  public state: EnemyState = 'patrol';
  public removed = false;

  public readonly group: THREE.Group;
  protected readonly visualRoot: THREE.Group;
  protected readonly bodyMat: THREE.MeshStandardMaterial;
  protected readonly accentMat: THREE.MeshStandardMaterial;
  protected readonly baseBodyColor: number;
  protected readonly baseAccentEmissive: number;

  public readonly radius: number;
  protected readonly baseScale: number;
  protected readonly hurtboxRadius: number;
  protected readonly hurtboxHeight: number;
  protected readonly zone?: EnemyZoneBounds;
  protected readonly patrolPoints: Vec2XZ[];
  protected patrolIndex = 0;

  protected stateTimer = 0;
  protected hitFlashTimer = 0;
  protected defeatTimer = 0;
  protected pathRefreshTimer = 0;
  protected path: Vec2XZ[] = [];
  protected lastKnownPlayerPos: Vec2XZ | null = null;
  protected investigateTimer = 0;
  protected animTime = Math.random() * Math.PI * 2;
  private prevX: number;
  private prevZ: number;
  private prevYaw = 0;
  private defeatEmitted = false;
  private readonly collisionBodies: CircleCollider2D[] = [];
  private readonly playerBody: CircleCollider2D = { x: 0, z: 0, radius: PLAYER.radius };
  private readonly contactShadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  constructor(params: {
    id: string;
    kind: 'prowler' | 'spitter';
    x: number;
    z: number;
    maxHealth: number;
    stars: number;
    collisionRadius: number;
    hurtboxRadius: number;
    hurtboxHeight: number;
    bodyColor: number;
    accentColor: number;
    accentEmissive: number;
    baseScale?: number;
    zone?: EnemyZoneBounds;
    patrolPoints?: Vec2XZ[];
  }) {
    this.id = params.id;
    this.kind = params.kind;
    this.x = params.x;
    this.z = params.z;
    this.prevX = params.x;
    this.prevZ = params.z;
    this.health = params.maxHealth;
    this.maxHealth = params.maxHealth;
    this.stars = params.stars;
    this.radius = params.collisionRadius;
    this.baseScale = params.baseScale ?? 1;
    this.hurtboxRadius = params.hurtboxRadius;
    this.hurtboxHeight = params.hurtboxHeight;
    this.zone = params.zone;
    this.patrolPoints =
      params.patrolPoints && params.patrolPoints.length > 0
        ? params.patrolPoints
        : [{ x: params.x, z: params.z }];

    this.baseBodyColor = params.bodyColor;
    this.baseAccentEmissive = params.accentEmissive;

    this.bodyMat = new THREE.MeshStandardMaterial({
      color: params.bodyColor,
      roughness: 0.65,
      metalness: 0.1,
      flatShading: true,
    });
    this.accentMat = new THREE.MeshStandardMaterial({
      color: params.accentColor,
      emissive: params.accentEmissive,
      emissiveIntensity: 1.1,
      roughness: 0.25,
      flatShading: true,
    });

    this.group = new THREE.Group();
    this.group.position.set(this.x, 0, this.z);
    this.visualRoot = new THREE.Group();
    this.group.add(this.visualRoot);

    // Grounded soft contact shadow under the enemy's feet
    const shadowSize = params.collisionRadius * 3.1;
    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(shadowSize, shadowSize),
      new THREE.MeshBasicMaterial({
        map: getEnemyContactShadowTex(),
        transparent: true,
        depthWrite: false,
      }),
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.025;
    this.visualRoot.add(this.contactShadow);
  }

  public enableFloorContactShadow(): void {
    this.group.add(this.contactShadow);
    this.contactShadow.scale.setScalar(this.baseScale);
    this.contactShadow.material.opacity = 0.8;
  }

  public get isAlive(): boolean {
    return this.state !== 'defeated';
  }

  public getHurtbox(): CylinderHurtbox {
    return {
      x: this.x,
      z: this.z,
      radius: this.hurtboxRadius,
      minY: 0,
      maxY: this.hurtboxHeight,
    };
  }

  public applyDamage(
    amount: number,
    attackerX: number,
    attackerZ: number,
  ): { defeatedNow: boolean; stars: number } {
    if (!this.isAlive) {
      return { defeatedNow: false, stars: 0 };
    }

    this.health = Math.max(0, this.health - amount);
    this.hitFlashTimer = 0.12;

    // Alert enemy to investigate the player's last position on direct hit
    this.lastKnownPlayerPos = { x: attackerX, z: attackerZ };
    this.investigateTimer = ENEMY_COMMON.investigateTimeoutSeconds;
    if (this.state === 'patrol') {
      this.state = 'chase';
      this.pathRefreshTimer = 0;
    }

    if (this.health <= 0) {
      this.state = 'defeated';
      this.defeatTimer = 0;
      this.hitFlashTimer = 0;
      this.bodyMat.emissive.setHex(0x000000);
      this.bodyMat.emissiveIntensity = 0;
      const defeatedNow = !this.defeatEmitted;
      this.defeatEmitted = true;
      return { defeatedNow, stars: defeatedNow ? this.stars : 0 };
    }

    return { defeatedNow: false, stars: 0 };
  }

  public step(ctx: EnemyStepContext): void {
    if (this.removed) return;

    if (this.state === 'defeated') {
      this.defeatTimer += ctx.dt;
      const progress = Math.min(1, this.defeatTimer / ENEMY_COMMON.defeatFlipSeconds);
      // Single blood-free flip and shrink-vanish
      this.visualRoot.rotation.x = progress * Math.PI * 2;
      this.visualRoot.position.y = Math.sin(progress * Math.PI) * 0.85;
      const s = Math.max(0.01, 1 - Math.max(0, (progress - 0.65) / 0.35));
      this.visualRoot.scale.setScalar(this.baseScale * s);
      if (this.contactShadow.parent === this.group) {
        this.contactShadow.scale.setScalar(this.baseScale * s);
        this.contactShadow.material.opacity = 0.8 * (1 - progress);
      }

      if (progress >= 1) {
        this.removed = true;
        this.group.visible = false;
      }
      return;
    }

    this.prevX = this.x;
    this.prevZ = this.z;
    this.prevYaw = this.yaw;
    this.animTime += ctx.dt;

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - ctx.dt);
      this.bodyMat.emissive.setHex(this.hitFlashTimer > 0 ? 0x8e5cb0 : 0x000000);
      this.bodyMat.emissiveIntensity = 0.18 * (this.hitFlashTimer / 0.12);
    }

    this.stepBehavior(ctx);

    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = this.yaw;
  }

  public applyRenderInterpolation(alpha: number): void {
    if (this.removed) return;
    const t = Math.max(0, Math.min(1, alpha));
    let dyaw = this.yaw - this.prevYaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this.group.position.set(
      this.prevX + (this.x - this.prevX) * t,
      0,
      this.prevZ + (this.z - this.prevZ) * t,
    );
    this.group.rotation.y = this.prevYaw + dyaw * t;
  }

  protected abstract stepBehavior(ctx: EnemyStepContext): void;

  protected isInsideZone(x: number, z: number): boolean {
    if (!this.zone) return true;
    return x >= this.zone.minX && x <= this.zone.maxX && z >= this.zone.minZ && z <= this.zone.maxZ;
  }

  protected faceToward(tx: number, tz: number, dt: number, turnRate = 9): void {
    const desired = Math.atan2(tx - this.x, tz - this.z);
    let diff = desired - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const step = Math.max(-turnRate * dt, Math.min(turnRate * dt, diff));
    this.yaw += step;
  }

  protected moveAlongPath(
    targetX: number,
    targetZ: number,
    speed: number,
    ctx: EnemyStepContext,
  ): void {
    this.pathRefreshTimer -= ctx.dt;
    if (this.pathRefreshTimer <= 0 || this.path.length === 0) {
      this.path = ctx.navGrid.findPath(this.x, this.z, targetX, targetZ);
      this.pathRefreshTimer = ENEMY_COMMON.pathRefreshSeconds;
    }

    while (this.path.length > 0) {
      const wp = this.path[0];
      if (Math.hypot(wp.x - this.x, wp.z - this.z) < 0.35) {
        this.path.shift();
      } else {
        break;
      }
    }

    const nextPt = this.path.length > 0 ? this.path[0] : { x: targetX, z: targetZ };
    const dx = nextPt.x - this.x;
    const dz = nextPt.z - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return;

    const moveDist = Math.min(dist, speed * ctx.dt);
    const nx = (dx / dist) * moveDist;
    const nz = (dz / dist) * moveDist;

    this.collisionBodies.length = 0;
    if (ctx.playerAlive) {
      this.playerBody.x = ctx.playerX;
      this.playerBody.z = ctx.playerZ;
      this.collisionBodies.push(this.playerBody);
    }
    if (ctx.otherEnemies) {
      for (let i = 0; i < ctx.otherEnemies.length; i++) {
        const other = ctx.otherEnemies[i];
        if (other.id === this.id) continue;
        this.collisionBodies.push(other);
      }
    }

    const moved = moveWithSlide(
      this.x,
      this.z,
      nx,
      nz,
      this.radius,
      ctx.colliders,
      this.collisionBodies,
    );

    const x = this.zone ? Math.max(this.zone.minX, Math.min(this.zone.maxX, moved.x)) : moved.x;
    const z = this.zone ? Math.max(this.zone.minZ, Math.min(this.zone.maxZ, moved.z)) : moved.z;
    if (
      !ctx.playerAlive ||
      Math.hypot(x - ctx.playerX, z - ctx.playerZ) >= this.radius + PLAYER.radius - 1e-6
    ) {
      this.x = x;
      this.z = z;
    }

    this.faceToward(nextPt.x, nextPt.z, ctx.dt);
  }

  protected stepPatrol(speed: number, ctx: EnemyStepContext): void {
    const pt = this.patrolPoints[this.patrolIndex];
    const dist = Math.hypot(pt.x - this.x, pt.z - this.z);
    if (dist < 0.45) {
      this.patrolIndex = (this.patrolIndex + 1) % this.patrolPoints.length;
      return;
    }
    this.moveAlongPath(pt.x, pt.z, speed, ctx);
  }
}

export class Prowler extends Enemy {
  protected readonly armsGroup: THREE.Group;
  private readonly scaleFactor: number;
  private readonly sightObstacleHeight?: number;

  constructor(id: string, x: number, z: number, options: ProwlerOptions = {}) {
    const scale = options.scale ?? 1.0;
    super({
      id,
      kind: 'prowler',
      x,
      z,
      maxHealth: options.maxHealth ?? PROWLER.maxHealth,
      stars: options.stars ?? PROWLER.stars,
      collisionRadius: PROWLER.collisionRadius * scale,
      hurtboxRadius: PROWLER.hurtboxRadius * scale,
      hurtboxHeight: PROWLER.hurtboxHeight * scale,
      bodyColor: 0x503a6e,
      accentColor: 0xffd147,
      accentEmissive: 0xffa61a,
      baseScale: scale,
      zone: options.zone,
      patrolPoints: options.patrolPoints,
    });
    this.scaleFactor = scale;
    this.sightObstacleHeight = options.sightObstacleHeight;
    this.armsGroup = this.buildMesh();
    this.visualRoot.scale.setScalar(this.scaleFactor);
  }

  private buildMesh(): THREE.Group {
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x3b2956,
      roughness: 0.62,
      metalness: 0.16,
      flatShading: true,
    });
    const hornBaseMat = new THREE.MeshStandardMaterial({
      color: 0xb8862e,
      roughness: 0.45,
      metalness: 0.4,
      flatShading: true,
    });
    const hornMat = new THREE.MeshStandardMaterial({
      color: 0xffd25a,
      emissive: 0xd98a18,
      emissiveIntensity: 0.35,
      roughness: 0.35,
      metalness: 0.25,
      flatShading: true,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xfff0a0,
      emissive: 0xffb824,
      emissiveIntensity: 1.5,
      flatShading: true,
    });

    const addPart = (mesh: THREE.Mesh, parent: THREE.Object3D = this.visualRoot) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // Sturdy wide-set chamfered legs & boots (matches demo.jpg stance)
    const legGeo = chamferedBox(0.32, 0.38, 0.38, 0.035);
    const legL = addPart(new THREE.Mesh(legGeo, armorMat));
    legL.position.set(-0.3, 0.19, 0);
    const legR = addPart(new THREE.Mesh(legGeo, armorMat));
    legR.position.set(0.3, 0.19, 0);

    // Broad chunky storybook beast torso + belt plate with beveled edges
    const torso = addPart(new THREE.Mesh(chamferedBox(1.04, 0.84, 0.72, 0.06), this.bodyMat));
    torso.position.y = 0.8;

    const belt = addPart(new THREE.Mesh(chamferedBox(1.08, 0.16, 0.76, 0.025), armorMat));
    belt.position.y = 0.46;

    // Snug low-set chamfered head nestled between broad shoulders (matches demo.jpg)
    const head = addPart(new THREE.Mesh(chamferedBox(0.76, 0.52, 0.64, 0.05), this.bodyMat));
    head.position.set(0, 1.42, 0.1);

    const brow = addPart(new THREE.Mesh(chamferedBox(0.8, 0.12, 0.68, 0.025), armorMat));
    brow.position.set(0, 1.64, 0.12);

    // 3-segment outward-curving bull-style golden horns (matches demo.jpg)
    const addCurvedHorn = (side: -1 | 1) => {
      const hGroup = new THREE.Group();
      hGroup.position.set(side * 0.36, 1.62, 0.1);

      const seg1 = addPart(
        new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.2, 6), hornBaseMat),
        hGroup,
      );
      seg1.position.set(side * 0.08, 0.05, 0);
      seg1.rotation.z = side * -1.05;

      const seg2 = addPart(
        new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.088, 0.22, 6), hornMat),
        hGroup,
      );
      seg2.position.set(side * 0.2, 0.18, 0);
      seg2.rotation.z = side * -0.45;

      const tip = addPart(new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.22, 6), hornMat), hGroup);
      tip.position.set(side * 0.24, 0.35, 0);
      tip.rotation.z = side * 0.12;

      this.visualRoot.add(hGroup);
    };
    addCurvedHorn(-1);
    addCurvedHorn(1);

    // Larger Vault Guardian wears a glowing center crown crest so it reads instantly as the boss
    if (this.scaleFactor > 1.15) {
      const crest = addPart(new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), this.accentMat));
      crest.position.set(0, 1.94, 0.12);
    }

    // Expressive angled glowing golden eyes (+Z is forward)
    const eyeGeo = new THREE.BoxGeometry(0.15, 0.095, 0.06);
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.18, 1.46, 0.43);
    eyeL.rotation.z = -0.14;
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.18, 1.46, 0.43);
    eyeR.rotation.z = 0.14;
    this.visualRoot.add(eyeL, eyeR);

    // Chunky V-angled arms with chamfered shoulders, forearms & broad blocky fists
    const arms = new THREE.Group();
    arms.position.set(0, 1.16, 0.06);
    const shoulderGeo = chamferedBox(0.34, 0.32, 0.34, 0.035);
    const forearmGeo = chamferedBox(0.3, 0.48, 0.32, 0.035);
    const fistGeo = chamferedBox(0.34, 0.24, 0.34, 0.035);

    for (const side of [-1, 1] as const) {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 0.64, 0.02, 0.04);
      armPivot.rotation.z = side * 0.34; // Characteristic outward monster stance

      addPart(new THREE.Mesh(shoulderGeo, armorMat), armPivot);
      const forearm = addPart(new THREE.Mesh(forearmGeo, this.bodyMat), armPivot);
      forearm.position.set(side * 0.08, -0.32, 0.16);
      forearm.rotation.x = -0.45;

      const fist = addPart(new THREE.Mesh(fistGeo, armorMat), armPivot);
      fist.position.set(side * 0.1, -0.54, 0.28);
      fist.rotation.x = -0.45;

      arms.add(armPivot);
    }

    this.visualRoot.add(arms);
    return arms;
  }

  protected stepBehavior(ctx: EnemyStepContext): void {
    const distToPlayer = Math.hypot(ctx.playerX - this.x, ctx.playerZ - this.z);
    const canSeePlayer =
      ctx.playerAlive &&
      distToPlayer <= PROWLER.detectRange &&
      this.isInsideZone(ctx.playerX, ctx.playerZ) &&
      hasLineOfSight2D(
        this.x,
        this.z,
        ctx.playerX,
        ctx.playerZ,
        ctx.colliders,
        this.sightObstacleHeight,
      );

    if (canSeePlayer) {
      this.lastKnownPlayerPos = { x: ctx.playerX, z: ctx.playerZ };
      this.investigateTimer = ENEMY_COMMON.investigateTimeoutSeconds;
    }

    if (this.state === 'windup') {
      this.stateTimer -= ctx.dt;
      this.faceToward(ctx.playerX, ctx.playerZ, ctx.dt, 7);
      // Clear visual telegraph: raise arms high & brighten glow
      const progress = 1 - Math.max(0, this.stateTimer / PROWLER.windupSeconds);
      const lift = Math.sin((progress * Math.PI) / 2);
      this.armsGroup.rotation.x = -lift * 2.55;
      this.accentMat.emissiveIntensity = 1.2 + progress * 2.4;
      this.visualRoot.position.y = Math.sin(progress * Math.PI) * 0.14;

      if (this.stateTimer <= 0) {
        ctx.onProwlerSwing();
        // Re-check melee range and LOS when the swing actually lands
        const swingDist = Math.hypot(ctx.playerX - this.x, ctx.playerZ - this.z);
        const meleeReach = PROWLER.attackRange * this.scaleFactor + PROWLER.attackReachMargin;
        if (
          ctx.playerAlive &&
          swingDist <= meleeReach &&
          hasLineOfSight2D(
            this.x,
            this.z,
            ctx.playerX,
            ctx.playerZ,
            ctx.colliders,
            this.sightObstacleHeight,
          )
        ) {
          ctx.onMeleeHitPlayer(PROWLER.damage);
        }
        this.state = 'recovery';
        this.stateTimer = PROWLER.recoverySeconds;
        this.armsGroup.rotation.x = 0.65; // Follow-through lunge
        this.accentMat.emissiveIntensity = 0.7;
      }
      return;
    }

    if (this.state === 'recovery') {
      this.stateTimer -= ctx.dt;
      const t = Math.max(0, this.stateTimer / PROWLER.recoverySeconds);
      this.armsGroup.rotation.x = t * 0.65;
      this.visualRoot.position.y = 0;
      if (this.stateTimer <= 0) {
        this.accentMat.emissiveIntensity = 1.1;
        this.state = 'chase';
      }
      return;
    }

    // Idle/walk arm bob
    this.armsGroup.rotation.x = Math.sin(this.animTime * 6) * 0.22;
    this.visualRoot.position.y = Math.abs(Math.sin(this.animTime * 6)) * 0.08;

    if (this.state === 'patrol') {
      if (canSeePlayer) {
        this.state = 'chase';
        this.pathRefreshTimer = 0;
      } else {
        this.stepPatrol(PROWLER.patrolSpeed, ctx);
      }
      return;
    }

    // Chase state
    if (canSeePlayer && distToPlayer <= PROWLER.attackRange * this.scaleFactor) {
      this.state = 'windup';
      this.stateTimer = PROWLER.windupSeconds;
      ctx.onProwlerWindup();
      return;
    }

    if (this.lastKnownPlayerPos) {
      this.moveAlongPath(
        this.lastKnownPlayerPos.x,
        this.lastKnownPlayerPos.z,
        PROWLER.chaseSpeed,
        ctx,
      );
      if (!canSeePlayer) {
        this.investigateTimer -= ctx.dt;
        const arrived =
          Math.hypot(this.lastKnownPlayerPos.x - this.x, this.lastKnownPlayerPos.z - this.z) < 0.6;
        if (this.investigateTimer <= 0 || arrived) {
          this.lastKnownPlayerPos = null;
          this.state = 'patrol';
          this.pathRefreshTimer = 0;
        }
      }
    } else {
      this.state = 'patrol';
    }
  }
}

export class VaultGuardian extends Prowler {
  private readonly charge = new GuardianCharge();
  private readonly arena: EnemyZoneBounds;
  private readonly lane: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshBasicMaterial>;
  private readonly weakPoint: THREE.Mesh;
  private readonly aimRay = new THREE.Ray();
  private readonly weakPointSphere = new THREE.Sphere(new THREE.Vector3(), 0.3);
  private readonly hitPoint = new THREE.Vector3();

  constructor(id: string, x: number, z: number, arena: EnemyZoneBounds, patrolPoints?: Vec2XZ[]) {
    super(id, x, z, {
      maxHealth: VAULT_GUARDIAN.maxHealth,
      scale: VAULT_GUARDIAN.scale,
      stars: VAULT_GUARDIAN.stars,
      zone: arena,
      patrolPoints,
    });
    this.arena = arena;

    const arrow = new THREE.Shape();
    arrow.moveTo(-0.5, 0);
    arrow.lineTo(0.5, 0);
    arrow.lineTo(0.5, -0.85);
    arrow.lineTo(0, -1);
    arrow.lineTo(-0.5, -0.85);
    arrow.closePath();
    this.lane = new THREE.Mesh(
      new THREE.ShapeGeometry(arrow).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff9348, transparent: true, depthWrite: false }),
    );
    this.lane.position.y = 0.035;
    this.lane.visible = false;
    this.group.add(this.lane);

    this.weakPoint = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.23),
      new THREE.MeshStandardMaterial({
        color: 0x79f5ff,
        emissive: 0x35ccff,
        emissiveIntensity: 2.8,
        flatShading: true,
      }),
    );
    this.weakPoint.position.set(0, 1.48, -0.47);
    this.weakPoint.scale.set(1, 1.16, 0.85);
    this.weakPoint.visible = false;
    this.visualRoot.add(this.weakPoint);
  }

  public canTakeDamageFrom(x: number, z: number): boolean {
    return this.isInsideZone(x, z);
  }

  public getWeakPointHit(origin: Vec3, dir: Vec3, maxDistance: number): number | null {
    if (!this.weakPoint.visible) return null;
    const fromFront =
      (origin.x - this.x) * Math.sin(this.yaw) + (origin.z - this.z) * Math.cos(this.yaw);
    if (fromFront >= 0) return null;

    // Compute weak-point center directly from simulation state so hit detection
    // never depends on the previous frame's interpolated group transform.
    const lx = this.weakPoint.position.x * this.visualRoot.scale.x;
    const ly = this.weakPoint.position.y * this.visualRoot.scale.y;
    const lz = this.weakPoint.position.z * this.visualRoot.scale.z;
    const rx = this.visualRoot.rotation.x;
    const cosRx = Math.cos(rx);
    const sinRx = Math.sin(rx);
    const ry = ly * cosRx - lz * sinRx + this.visualRoot.position.y;
    const rz = ly * sinRx + lz * cosRx;
    const cosYaw = Math.cos(this.yaw);
    const sinYaw = Math.sin(this.yaw);
    this.weakPointSphere.center.set(
      this.x + lx * cosYaw + rz * sinYaw,
      ry,
      this.z - lx * sinYaw + rz * cosYaw,
    );
    this.aimRay.origin.set(origin.x, origin.y, origin.z);
    this.aimRay.direction.set(dir.x, dir.y, dir.z);
    const hit = this.aimRay.intersectSphere(this.weakPointSphere, this.hitPoint);
    if (!hit) return null;
    const distance = this.aimRay.origin.distanceTo(hit);
    return distance < maxDistance ? distance : null;
  }

  public override applyDamage(amount: number, attackerX: number, attackerZ: number) {
    const result = super.applyDamage(amount, attackerX, attackerZ);
    if (result.defeatedNow) {
      this.lane.visible = false;
      this.weakPoint.visible = false;
    }
    return result;
  }

  protected override stepBehavior(ctx: EnemyStepContext): void {
    const target = { x: ctx.playerX, z: ctx.playerZ };
    const previousPhase = this.charge.phase;
    if (previousPhase === 'ready') {
      if (
        (this.state === 'patrol' || this.state === 'chase') &&
        ctx.playerAlive &&
        this.canTakeDamageFrom(target.x, target.z) &&
        hasLineOfSight2D(this.x, this.z, target.x, target.z, ctx.colliders) &&
        this.charge.begin(this, target, this.radius, this.arena, ctx.colliders)
      ) {
        this.state = 'chase';
        this.lastKnownPlayerPos = target;
        this.investigateTimer = ENEMY_COMMON.investigateTimeoutSeconds;
        this.yaw = this.charge.yaw;
        this.lane.scale.set(2 * (this.radius + PLAYER.radius), 1, this.charge.distance);
        this.lane.visible = true;
        this.lane.material.opacity = 0.28;
        this.visualRoot.position.y = 0;
        ctx.onGuardianCharge('windup', this.x, this.z);
      } else {
        super.stepBehavior(ctx);
      }
      return;
    }

    const event = this.charge.step(ctx.dt, ctx.playerAlive ? target : null, this.radius);
    this.x = this.charge.position.x;
    this.z = this.charge.position.z;
    this.lane.visible = this.charge.phase === 'windup';
    this.weakPoint.visible = this.charge.phase === 'stunned';

    switch (this.charge.phase) {
      case 'windup': {
        const progress = 1 - this.charge.remaining / VAULT_GUARDIAN.windupSeconds;
        this.visualRoot.rotation.x = 0.38 * progress;
        this.armsGroup.rotation.x = 0.9 * progress;
        this.lane.material.opacity = 0.28 + progress * 0.3;
        this.accentMat.emissiveIntensity = 1.4 + progress * 2.5;
        break;
      }
      case 'charging':
        this.visualRoot.rotation.x = 0.44;
        this.armsGroup.rotation.x = 1.1;
        break;
      case 'stunned':
        this.visualRoot.rotation.x = 0.26;
        this.visualRoot.scale.y = VAULT_GUARDIAN.scale * 0.82;
        this.armsGroup.rotation.x = -0.35;
        this.accentMat.emissiveIntensity = 0.35;
        this.weakPoint.rotation.y += ctx.dt * 2.4;
        break;
      case 'recovering':
      case 'ready':
        this.visualRoot.rotation.x = 0;
        this.visualRoot.scale.y = VAULT_GUARDIAN.scale;
        this.armsGroup.rotation.x = 0;
        this.accentMat.emissiveIntensity = 1.1;
        this.pathRefreshTimer = 0;
        break;
    }

    if (event === 'hit') {
      ctx.onMeleeHitPlayer(VAULT_GUARDIAN.chargeDamage);
    } else if (event === 'launch') {
      ctx.onGuardianCharge(event, this.x, this.z);
    } else if (event === 'crash') {
      const impactOffset = this.radius - 0.13;
      ctx.onGuardianCharge(
        event,
        this.x + Math.sin(this.yaw) * impactOffset,
        this.z + Math.cos(this.yaw) * impactOffset,
      );
    }
  }
}

export class Spitter extends Enemy {
  private readonly orbCore: THREE.Mesh;
  private readonly windupRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.39, 0.025, 6, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffc7ec,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );

  constructor(id: string, x: number, z: number, options: SpitterOptions = {}) {
    super({
      id,
      kind: 'spitter',
      x,
      z,
      maxHealth: SPITTER.maxHealth,
      stars: SPITTER.stars,
      collisionRadius: SPITTER.collisionRadius,
      hurtboxRadius: SPITTER.hurtboxRadius,
      hurtboxHeight: SPITTER.hurtboxHeight,
      bodyColor: 0x398894,
      accentColor: 0xff7ae0,
      accentEmissive: 0xd936b3,
      zone: options.zone,
      patrolPoints: options.patrolPoints,
    });
    this.orbCore = this.buildMesh();
    this.windupRing.position.copy(this.orbCore.position);
    this.windupRing.position.z += 0.12;
    this.windupRing.visible = false;
    this.visualRoot.add(this.windupRing);
  }

  public override applyDamage(amount: number, attackerX: number, attackerZ: number) {
    const result = super.applyDamage(amount, attackerX, attackerZ);
    if (result.defeatedNow) this.windupRing.visible = false;
    return result;
  }

  private buildMesh(): THREE.Mesh {
    // Stylized hovering crystal sentinel distinct from the broad Prowler
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), this.bodyMat);
    body.position.y = 1.15;
    body.scale.set(0.88, 1.35, 0.88);
    body.castShadow = true;
    this.visualRoot.add(body);

    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.48, 5), this.bodyMat);
    crown.position.y = 1.88;
    crown.castShadow = true;
    this.visualRoot.add(crown);

    // Floating side crystal fins
    const finGeo = new THREE.OctahedronGeometry(0.22, 0);
    const finL = new THREE.Mesh(finGeo, this.bodyMat);
    finL.position.set(-0.62, 1.28, -0.05);
    finL.scale.set(0.55, 1.5, 0.8);
    finL.castShadow = true;
    const finR = new THREE.Mesh(finGeo, this.bodyMat);
    finR.position.set(0.62, 1.28, -0.05);
    finR.scale.set(0.55, 1.5, 0.8);
    finR.castShadow = true;
    this.visualRoot.add(finL, finR);

    // Charging orb core at the front (+Z)
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 0), this.accentMat);
    core.position.set(0, 1.25, 0.56);
    this.visualRoot.add(core);

    return core;
  }

  protected stepBehavior(ctx: EnemyStepContext): void {
    const distToPlayer = Math.hypot(ctx.playerX - this.x, ctx.playerZ - this.z);
    const hasLOS =
      ctx.playerAlive &&
      distToPlayer <= SPITTER.detectRange &&
      this.isInsideZone(ctx.playerX, ctx.playerZ) &&
      hasLineOfSight2D(this.x, this.z, ctx.playerX, ctx.playerZ, ctx.colliders);

    if (hasLOS) {
      this.lastKnownPlayerPos = { x: ctx.playerX, z: ctx.playerZ };
      this.investigateTimer = ENEMY_COMMON.investigateTimeoutSeconds;
    }

    // Gentle hover bob
    this.visualRoot.position.y = Math.sin(this.animTime * 3.5) * 0.1;

    if (this.state === 'windup') {
      // Stops to shoot and charges its glowing orb
      this.stateTimer -= ctx.dt;
      this.faceToward(ctx.playerX, ctx.playerZ, ctx.dt, 10);
      const progress = 1 - Math.max(0, this.stateTimer / SPITTER.windupSeconds);
      this.orbCore.scale.setScalar(1 + progress * 1.15);
      this.accentMat.emissiveIntensity = 1.1 + progress * 3.0;
      const flash = Math.max(0, 1 - this.stateTimer / SPITTER.releaseCueSeconds);
      this.windupRing.visible = flash > 0;
      this.windupRing.scale.setScalar(1.7 - flash * 0.35);
      this.windupRing.material.opacity = flash;

      if (this.stateTimer <= 0) {
        // A player who breaks the firing lane during the windup has earned a cooling window.
        if (hasLOS) {
          const dx = ctx.playerX - this.x;
          const dz = ctx.playerZ - this.z;
          const len = Math.hypot(dx, dz) || 1;
          ctx.onSpawnOrb(
            this.x + (dx / len) * 0.65,
            1.25,
            this.z + (dz / len) * 0.65,
            dx / len,
            dz / len,
          );
          ctx.onSpitterFire();
        }
        this.windupRing.visible = false;
        this.orbCore.scale.setScalar(0.5);
        this.accentMat.emissiveIntensity = 0.6;
        this.state = 'recovery';
        this.stateTimer = SPITTER.recoverySeconds;
      }
      return;
    }

    if (this.state === 'recovery') {
      this.stateTimer -= ctx.dt;
      const t = 1 - Math.max(0, this.stateTimer / SPITTER.recoverySeconds);
      this.orbCore.scale.setScalar(0.5 + t * 0.5);
      if (this.stateTimer <= 0) {
        this.accentMat.emissiveIntensity = 1.1;
        this.state = 'chase';
      }
      return;
    }

    this.orbCore.scale.setScalar(1);

    if (this.state === 'patrol') {
      if (hasLOS) {
        this.state = 'chase';
        this.pathRefreshTimer = 0;
      } else {
        this.stepPatrol(SPITTER.patrolSpeed, ctx);
      }
      return;
    }

    // Chase / reposition to firing line
    if (hasLOS && distToPlayer <= SPITTER.preferredFireRange) {
      this.state = 'windup';
      this.stateTimer = SPITTER.windupSeconds;
      ctx.onSpitterWindup();
      return;
    }

    if (this.lastKnownPlayerPos) {
      this.moveAlongPath(
        this.lastKnownPlayerPos.x,
        this.lastKnownPlayerPos.z,
        SPITTER.moveSpeed,
        ctx,
      );
      if (!hasLOS) {
        this.investigateTimer -= ctx.dt;
        const arrived =
          Math.hypot(this.lastKnownPlayerPos.x - this.x, this.lastKnownPlayerPos.z - this.z) < 0.7;
        if (this.investigateTimer <= 0 || arrived) {
          this.lastKnownPlayerPos = null;
          this.state = 'patrol';
          this.pathRefreshTimer = 0;
        }
      }
    } else {
      this.state = 'patrol';
    }
  }
}
