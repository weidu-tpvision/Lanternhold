import * as THREE from 'three';
import { ENEMY_COMMON, PROWLER, SPITTER } from '../config/balance';
import { createContactShadowTexture } from '../level/ProceduralTextures';
import { moveWithSlide, type BoxCollider2D, type Vec2XZ } from '../physics/collision';
import type { NavGrid } from '../physics/navgrid';
import { hasLineOfSight2D, type CylinderHurtbox } from '../physics/raycast';

let sharedContactShadowTex: THREE.CanvasTexture | null = null;
function getEnemyContactShadowTex(): THREE.CanvasTexture {
  if (!sharedContactShadowTex) {
    sharedContactShadowTex = createContactShadowTexture();
  }
  return sharedContactShadowTex;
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
  onMeleeHitPlayer: (damage: number) => void;
  onSpawnOrb: (x: number, y: number, z: number, dirX: number, dirZ: number) => void;
  onProwlerWindup: () => void;
  onProwlerSwing: () => void;
  onSpitterWindup: () => void;
  onSpitterFire: () => void;
}

export interface ProwlerOptions {
  maxHealth?: number;
  scale?: number;
  stars?: number;
  zone?: EnemyZoneBounds;
  patrolPoints?: Vec2XZ[];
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

  protected readonly collisionRadius: number;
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
  private defeatEmitted = false;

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
    zone?: EnemyZoneBounds;
    patrolPoints?: Vec2XZ[];
  }) {
    this.id = params.id;
    this.kind = params.kind;
    this.x = params.x;
    this.z = params.z;
    this.health = params.maxHealth;
    this.maxHealth = params.maxHealth;
    this.stars = params.stars;
    this.collisionRadius = params.collisionRadius;
    this.hurtboxRadius = params.hurtboxRadius;
    this.hurtboxHeight = params.hurtboxHeight;
    this.zone = params.zone;
    this.patrolPoints = params.patrolPoints && params.patrolPoints.length > 0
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
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(shadowSize, shadowSize),
      new THREE.MeshBasicMaterial({
        map: getEnemyContactShadowTex(),
        transparent: true,
        depthWrite: false,
      }),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.025;
    this.visualRoot.add(contactShadow);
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
      this.visualRoot.scale.setScalar(s);

      if (progress >= 1) {
        this.removed = true;
        this.group.visible = false;
      }
      return;
    }

    this.animTime += ctx.dt;

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - ctx.dt);
      this.bodyMat.emissive.setHex(this.hitFlashTimer > 0 ? 0xffffff : 0x000000);
      this.bodyMat.emissiveIntensity = this.hitFlashTimer > 0 ? 0.75 : 0;
    }

    this.stepBehavior(ctx);

    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = this.yaw;
  }

  protected abstract stepBehavior(ctx: EnemyStepContext): void;

  protected isInsideZone(x: number, z: number): boolean {
    if (!this.zone) return true;
    return (
      x >= this.zone.minX &&
      x <= this.zone.maxX &&
      z >= this.zone.minZ &&
      z <= this.zone.maxZ
    );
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

    const moved = moveWithSlide(
      this.x,
      this.z,
      nx,
      nz,
      this.collisionRadius,
      ctx.colliders,
    );

    if (this.zone) {
      this.x = Math.max(this.zone.minX, Math.min(this.zone.maxX, moved.x));
      this.z = Math.max(this.zone.minZ, Math.min(this.zone.maxZ, moved.z));
    } else {
      this.x = moved.x;
      this.z = moved.z;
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
  private readonly armsGroup: THREE.Group;
  private readonly scaleFactor: number;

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
      bodyColor: 0x4d3b6b,
      accentColor: 0xffcb3d,
      accentEmissive: 0xff9f1c,
      zone: options.zone,
      patrolPoints: options.patrolPoints,
    });
    this.scaleFactor = scale;
    this.armsGroup = this.buildMesh();
    this.visualRoot.scale.setScalar(this.scaleFactor);
  }

  private buildMesh(): THREE.Group {
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x35284d,
      roughness: 0.62,
      metalness: 0.16,
      flatShading: true,
    });

    const addPart = (mesh: THREE.Mesh, parent: THREE.Object3D = this.visualRoot) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // Sturdy stubby legs & blocky feet
    const legGeo = new THREE.BoxGeometry(0.32, 0.42, 0.36);
    const legL = addPart(new THREE.Mesh(legGeo, armorMat));
    legL.position.set(-0.27, 0.21, 0);
    const legR = addPart(new THREE.Mesh(legGeo, armorMat));
    legR.position.set(0.27, 0.21, 0);

    // Broad chunky storybook beast torso + belt plate
    const torso = addPart(new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.92, 0.76), this.bodyMat));
    torso.position.y = 0.86;

    const belt = addPart(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 0.8), armorMat));
    belt.position.y = 0.48;

    // Wide blocky head with overhanging brow ridge
    const head = addPart(new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.56, 0.66), this.bodyMat));
    head.position.set(0, 1.52, 0.14);

    const brow = addPart(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.14, 0.72), armorMat));
    brow.position.set(0, 1.72, 0.16);

    // Two-segment curved golden horns
    const hornBaseGeo = new THREE.CylinderGeometry(0.08, 0.12, 0.24, 5);
    const hornTipGeo = new THREE.ConeGeometry(0.085, 0.28, 5);

    const leftHornBase = addPart(new THREE.Mesh(hornBaseGeo, this.accentMat));
    leftHornBase.position.set(-0.34, 1.84, 0.1);
    leftHornBase.rotation.z = 0.58;
    const leftHornTip = addPart(new THREE.Mesh(hornTipGeo, this.accentMat));
    leftHornTip.position.set(-0.44, 2.04, 0.1);
    leftHornTip.rotation.z = 0.15;

    const rightHornBase = addPart(new THREE.Mesh(hornBaseGeo, this.accentMat));
    rightHornBase.position.set(0.34, 1.84, 0.1);
    rightHornBase.rotation.z = -0.58;
    const rightHornTip = addPart(new THREE.Mesh(hornTipGeo, this.accentMat));
    rightHornTip.position.set(0.44, 2.04, 0.1);
    rightHornTip.rotation.z = -0.15;

    // Larger Vault Guardian wears a glowing center crown crest so it reads instantly as the boss
    if (this.scaleFactor > 1.15) {
      const crest = addPart(new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), this.accentMat));
      crest.position.set(0, 2.04, 0.14);
    }

    // Glowing amber eyes (+Z is forward for Enemy mesh)
    const eyeGeo = new THREE.BoxGeometry(0.16, 0.11, 0.08);
    const eyeL = new THREE.Mesh(eyeGeo, this.accentMat);
    eyeL.position.set(-0.18, 1.56, 0.47);
    const eyeR = new THREE.Mesh(eyeGeo, this.accentMat);
    eyeR.position.set(0.18, 1.56, 0.47);
    this.visualRoot.add(eyeL, eyeR);

    // Segmented chunky arms & gauntlets pivoting for readable windup telegraph
    const arms = new THREE.Group();
    arms.position.set(0, 1.24, 0.08);
    const shoulderGeo = new THREE.BoxGeometry(0.34, 0.34, 0.36);
    const forearmGeo = new THREE.BoxGeometry(0.3, 0.58, 0.32);

    const shL = addPart(new THREE.Mesh(shoulderGeo, armorMat), arms);
    shL.position.set(-0.68, 0.02, 0.04);
    const faL = addPart(new THREE.Mesh(forearmGeo, this.bodyMat), arms);
    faL.position.set(-0.72, -0.34, 0.18);
    faL.rotation.x = -0.25;

    const shR = addPart(new THREE.Mesh(shoulderGeo, armorMat), arms);
    shR.position.set(0.68, 0.02, 0.04);
    const faR = addPart(new THREE.Mesh(forearmGeo, this.bodyMat), arms);
    faR.position.set(0.72, -0.34, 0.18);
    faR.rotation.x = -0.25;

    this.visualRoot.add(arms);

    return arms;
  }

  protected stepBehavior(ctx: EnemyStepContext): void {
    const distToPlayer = Math.hypot(ctx.playerX - this.x, ctx.playerZ - this.z);
    const canSeePlayer =
      ctx.playerAlive &&
      distToPlayer <= PROWLER.detectRange &&
      this.isInsideZone(ctx.playerX, ctx.playerZ) &&
      hasLineOfSight2D(this.x, this.z, ctx.playerX, ctx.playerZ, ctx.colliders);

    if (canSeePlayer) {
      this.lastKnownPlayerPos = { x: ctx.playerX, z: ctx.playerZ };
      this.investigateTimer = ENEMY_COMMON.investigateTimeoutSeconds;
    }

    if (this.state === 'windup') {
      this.stateTimer -= ctx.dt;
      this.faceToward(ctx.playerX, ctx.playerZ, ctx.dt, 7);
      // Clear visual telegraph: raise arms high & brighten glow
      const progress = 1 - Math.max(0, this.stateTimer / PROWLER.windupSeconds);
      this.armsGroup.rotation.x = -progress * 2.1;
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
          hasLineOfSight2D(this.x, this.z, ctx.playerX, ctx.playerZ, ctx.colliders)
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

export class Spitter extends Enemy {
  private readonly orbCore: THREE.Mesh;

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
      bodyColor: 0x2a6f77,
      accentColor: 0xff70d9,
      accentEmissive: 0xc2259a,
      zone: options.zone,
      patrolPoints: options.patrolPoints,
    });
    this.orbCore = this.buildMesh();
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

      if (this.stateTimer <= 0) {
        if (ctx.playerAlive) {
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
