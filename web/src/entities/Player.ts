import * as THREE from 'three';
import { PLAYER } from '../config/balance';
import type { UserSettings } from '../game/Settings';
import { WeaponHeat, type WeaponStepResult } from '../game/WeaponHeat';
import { type BoxCollider2D, type CircleCollider2D, moveWithSlide } from '../physics/collision';
import { raycastWorld, type Vec3 } from '../physics/raycast';

const COOL_CRYSTAL_COLOR = new THREE.Color(0xffb838);
const HOT_CRYSTAL_COLOR = new THREE.Color(0xff4c24);
const COOL_CRYSTAL_EMISSIVE = new THREE.Color(0xf59b14);
const HOT_CRYSTAL_EMISSIVE = new THREE.Color(0xff2a00);
const RIFLE_REST = new THREE.Vector3(0.34, -0.285, -0.55);
const RIFLE_BARREL_LOCAL_Y = 0.025;
const RIFLE_AIM_CONVERGENCE_METERS = 4.5;
export const REFERENCE_ASPECT = 16 / 9;
const MIN_EFFECTIVE_FOV_DEG = 30;

/**
 * Scales vertical FOV for screens wider than 16:9 so horizontal FOV stays consistent
 * instead of stretching into ultrawide fisheye. Screens at or narrower than 16:9 keep
 * the configured vertical FOV unchanged.
 */
export function computeEffectiveFov(
  baseFovDeg: number,
  aspect: number,
  ultrawideBlend = 1.0,
): number {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : REFERENCE_ASPECT;
  if (safeAspect <= REFERENCE_ASPECT) return baseFovDeg;

  const baseHalfRad = ((baseFovDeg * Math.PI) / 180) * 0.5;
  const scale = (REFERENCE_ASPECT / safeAspect) ** ultrawideBlend;
  const effectiveDeg = (2 * Math.atan(Math.tan(baseHalfRad) * scale) * 180) / Math.PI;
  return Math.max(MIN_EFFECTIVE_FOV_DEG, effectiveDeg);
}

function chamferedSection(width: number, height: number, length: number, chamfer: number) {
  const x = width / 2;
  const y = height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-x + chamfer, -y);
  shape.lineTo(x - chamfer, -y);
  shape.lineTo(x, -y + chamfer);
  shape.lineTo(x, y - chamfer);
  shape.lineTo(x - chamfer, y);
  shape.lineTo(-x + chamfer, y);
  shape.lineTo(-x, y - chamfer);
  shape.lineTo(-x, -y + chamfer);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false }).translate(
    0,
    0,
    -length / 2,
  );
}

export interface MovementInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  firing: boolean;
}

export class Player {
  public x: number;
  public z: number;
  public vx = 0;
  public vz = 0;
  public yaw: number;
  public pitch = 0;
  public health: number = PLAYER.maxHealth;

  public readonly weapon = new WeaponHeat();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly viewmodelScene: THREE.Scene;
  public readonly viewmodelCamera: THREE.PerspectiveCamera;
  private readonly weaponGroup: THREE.Group;
  private readonly muzzleAnchor: THREE.Object3D;
  private readonly muzzleFlashMesh: THREE.Mesh;
  private readonly muzzleLight: THREE.PointLight;
  private readonly crystalMat: THREE.MeshStandardMaterial;
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpMuzzle = new THREE.Vector3();

  private baseFov: number;
  private prevX: number;
  private prevZ: number;
  private bobTimer = 0;
  private prevBobTimer = 0;
  private recoilOffset = 0;
  private muzzleFlashTimer = 0;
  private wallTuckOffset = 0;
  private shakeTimer = 0;
  private shakeStrength = 0;
  private prevShakeX = 0;
  private prevShakeY = 0;
  private shakeX = 0;
  private shakeY = 0;
  private pulseTimer = 0;

  constructor(aspect: number, fov: number, spawnX = 0, spawnZ = 5, spawnYaw = 0) {
    this.baseFov = fov;
    this.x = spawnX;
    this.z = spawnZ;
    this.prevX = spawnX;
    this.prevZ = spawnZ;
    this.yaw = spawnYaw;

    const effectiveFov = computeEffectiveFov(fov, aspect);
    this.camera = new THREE.PerspectiveCamera(effectiveFov, aspect, 0.08, 120);
    this.camera.rotation.order = 'YXZ';

    // Separate viewmodel scene/camera rendered after clearDepth() so the rifle never clips walls
    this.viewmodelScene = new THREE.Scene();
    this.viewmodelCamera = new THREE.PerspectiveCamera(effectiveFov, aspect, 0.02, 5);
    // Directional key from upper-left-front (matching Hub lantern) + cool side rim so crystal facets & brass have rich 3D contrast
    const vmHemi = new THREE.HemisphereLight(0xa6c2f0, 0x202436, 0.68);
    const vmDir = new THREE.DirectionalLight(0xffe1ad, 1.35);
    vmDir.position.set(-1.8, 2.6, -0.8);
    const vmRim = new THREE.DirectionalLight(0x96b6ea, 0.9);
    vmRim.position.set(1.8, 0.9, 0.4);
    const vmCrystalLight = new THREE.PointLight(0xffd281, 0.8, 1.1, 1.6);
    vmCrystalLight.position.set(0.16, 0.09, -0.74);
    this.viewmodelScene.add(vmHemi, vmDir, vmRim, vmCrystalLight);

    this.crystalMat = new THREE.MeshStandardMaterial({
      color: COOL_CRYSTAL_COLOR,
      emissive: COOL_CRYSTAL_EMISSIVE,
      emissiveIntensity: 0.42,
      roughness: 0.16,
      metalness: 0.12,
      flatShading: true,
    });
    this.muzzleAnchor = new THREE.Object3D();
    this.muzzleFlashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.075, 0),
      new THREE.MeshBasicMaterial({
        color: 0xfff4b0,
        transparent: true,
        opacity: 0.95,
      }),
    );
    this.muzzleFlashMesh.visible = false;
    this.muzzleLight = new THREE.PointLight(0xffd275, 0, 8, 1.8);
    this.muzzleLight.position.set(0.25, -0.1, -0.8);
    this.camera.add(this.muzzleLight);
    this.weaponGroup = this.createLanternRifleViewModel();
    this.viewmodelScene.add(this.weaponGroup);

    this.syncCameraTransform(false, false);
  }

  private createLanternRifleViewModel(): THREE.Group {
    const group = new THREE.Group();
    // Converge the barrel axis onto the center-screen crosshair ray at a natural combat distance
    // so the firing bolt exits cleanly along the barrel line while keeping a 3/4 hero profile.
    const dx = -RIFLE_REST.x;
    const dy = -(RIFLE_REST.y + RIFLE_BARREL_LOCAL_Y);
    const dz = -RIFLE_AIM_CONVERGENCE_METERS - RIFLE_REST.z;
    const aimYaw = Math.atan2(-dx, -dz);
    const aimPitch = Math.atan2(dy, Math.hypot(dx, dz));
    group.rotation.order = 'YXZ';
    group.rotation.set(aimPitch, aimYaw, 0.025);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x7388a8,
      roughness: 0.45,
      metalness: 0.22,
      flatShading: true,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x4b5c78,
      roughness: 0.5,
      metalness: 0.35,
      flatShading: true,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xe8b246,
      roughness: 0.28,
      metalness: 0.44,
      flatShading: true,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x784f30,
      roughness: 0.74,
      flatShading: true,
    });
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x627799,
      roughness: 0.68,
      flatShading: true,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xebd0b5,
      roughness: 0.62,
      flatShading: true,
    });

    // Visible low-poly sleeve, wide brass cuff, and hand gripping the wooden stock (matches demo.jpg)
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.105, 0.26), sleeveMat);
    sleeve.position.set(-0.11, -0.14, 0.22);
    sleeve.rotation.set(0.24, 0.36, 0.14);
    group.add(sleeve);

    const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.125, 0.065), brassMat);
    cuff.position.set(-0.085, -0.105, 0.1);
    cuff.rotation.set(0.24, 0.36, 0.14);
    group.add(cuff);

    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.095, 0.11), skinMat);
    hand.position.set(-0.055, -0.065, 0.01);
    hand.rotation.set(0.1, 0.22, 0);
    group.add(hand);

    // Warm walnut under-stock
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.09, 0.42), woodMat);
    stock.position.set(0, -0.055, 0.03);
    group.add(stock);

    // Sculpted faceted slate-blue receiver
    const receiver = new THREE.Mesh(chamferedSection(0.125, 0.11, 0.46, 0.024), bodyMat);
    receiver.position.set(0, 0.015, -0.02);
    group.add(receiver);

    // Chamfered top rail
    const topRail = new THREE.Mesh(chamferedSection(0.066, 0.022, 0.44, 0.008), darkMetalMat);
    topRail.position.set(0, 0.071, -0.05);
    group.add(topRail);

    // Ornate stepped brass side-brackets & front collar
    const rearBracket = new THREE.Mesh(chamferedSection(0.145, 0.135, 0.055, 0.028), brassMat);
    rearBracket.position.set(0, 0.012, 0.06);
    group.add(rearBracket);

    const midStrap = new THREE.Mesh(chamferedSection(0.142, 0.075, 0.045, 0.021), brassMat);
    midStrap.position.set(0, -0.015, -0.06);
    group.add(midStrap);

    const frontCollar = new THREE.Mesh(chamferedSection(0.148, 0.138, 0.062, 0.03), brassMat);
    frontCollar.position.set(0, 0.015, -0.17);
    group.add(frontCollar);

    // Brass pedestal cradle for the faceted golden-amber octahedron crystal
    const cradle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.048, 6), brassMat);
    cradle.position.set(0, 0.095, -0.06);
    group.add(cradle);

    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.082, 0), this.crystalMat);
    crystal.position.set(0, 0.18, -0.06);
    crystal.scale.set(0.95, 1.12, 0.95);
    crystal.rotation.y = 0.42; // Crisp vertical ridge separating lit gold & shaded amber facets
    group.add(crystal);

    // Faceted slate-blue barrel with brass tip & crisp front sight
    const barrel = new THREE.Mesh(chamferedSection(0.081, 0.071, 0.3, 0.018), bodyMat);
    barrel.position.set(0, 0.025, -0.35);
    group.add(barrel);

    const barrelTip = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.048, 6), brassMat);
    barrelTip.rotation.x = Math.PI / 2;
    barrelTip.position.set(0, 0.025, -0.48);
    group.add(barrelTip);

    const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.044, 0.026), brassMat);
    frontSight.position.set(0, 0.074, -0.47);
    group.add(frontSight);

    this.muzzleAnchor.position.set(0, 0.025, -0.52);
    group.add(this.muzzleAnchor);

    this.muzzleFlashMesh.position.set(0, 0.025, -0.53);
    group.add(this.muzzleFlashMesh);

    return group;
  }

  public get isAlive(): boolean {
    return this.health > 0;
  }

  public reset(spawnX: number, spawnZ: number, spawnYaw = 0): void {
    this.x = spawnX;
    this.z = spawnZ;
    this.prevX = spawnX;
    this.prevZ = spawnZ;
    this.vx = 0;
    this.vz = 0;
    this.yaw = spawnYaw;
    this.pitch = 0;
    this.health = PLAYER.maxHealth;
    this.weapon.reset();
    this.bobTimer = 0;
    this.prevBobTimer = 0;
    this.recoilOffset = 0;
    this.muzzleFlashTimer = 0;
    this.muzzleLight.intensity = 0;
    this.wallTuckOffset = 0;
    this.shakeTimer = 0;
    this.prevShakeX = 0;
    this.prevShakeY = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.syncCameraTransform(false, false, 1);
    this.updateCrystalVisual(0);
  }

  public takeDamage(amount: number): number {
    if (amount <= 0 || this.health <= 0) return 0;
    const prev = this.health;
    this.health = Math.max(0, this.health - amount);
    const applied = prev - this.health;
    if (applied > 0) {
      this.shakeTimer = 0.22;
      this.shakeStrength = 0.06;
    }
    return applied;
  }

  public heal(amount: number): number {
    if (amount <= 0 || this.health <= 0 || this.health >= PLAYER.maxHealth) return 0;
    const prev = this.health;
    this.health = Math.min(PLAYER.maxHealth, this.health + amount);
    return this.health - prev;
  }

  public applyLookDelta(dx: number, dy: number, sensitivity: number): void {
    const scale = PLAYER.baseMouseSensitivity * sensitivity;
    this.yaw -= dx * scale;
    this.pitch = Math.max(
      -PLAYER.maxPitchRadians,
      Math.min(PLAYER.maxPitchRadians, this.pitch - dy * scale),
    );
  }

  private updateCameraProjection(): void {
    const effectiveFov = computeEffectiveFov(this.baseFov, this.camera.aspect);
    this.camera.fov = effectiveFov;
    this.camera.updateProjectionMatrix();
    this.viewmodelCamera.fov = effectiveFov;
    this.viewmodelCamera.updateProjectionMatrix();
  }

  public applySettings(settings: UserSettings): void {
    if (this.baseFov !== settings.fov) {
      this.baseFov = settings.fov;
      this.updateCameraProjection();
    }
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.viewmodelCamera.aspect = aspect;
    this.updateCameraProjection();
  }

  public getLookRay(): { origin: Vec3; dir: Vec3 } {
    this.tmpForward.set(0, 0, -1).applyEuler(this.camera.rotation).normalize();
    return {
      origin: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
      dir: { x: this.tmpForward.x, y: this.tmpForward.y, z: this.tmpForward.z },
    };
  }

  public getMuzzleWorldPosition(): THREE.Vector3 {
    // Compute exact rotated + translated muzzle tip in camera space, then transform into world space
    this.weaponGroup.updateMatrixWorld(true);
    this.muzzleAnchor.getWorldPosition(this.tmpMuzzle);
    this.camera.updateMatrixWorld(true);
    return this.tmpMuzzle.clone().applyMatrix4(this.camera.matrixWorld);
  }

  public step(
    dt: number,
    input: MovementInput,
    colliders: readonly BoxCollider2D[],
    settings: UserSettings,
    enemies: readonly CircleCollider2D[] = [],
  ): WeaponStepResult {
    const weaponRes = this.weapon.step(dt, input.firing);
    if (weaponRes.fired) {
      this.recoilOffset = 0.055;
      this.muzzleFlashTimer = 0.065;
    }
    this.recoilOffset = Math.max(0, this.recoilOffset - dt * 0.35);
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
      const ratio = this.muzzleFlashTimer / 0.065;
      this.muzzleLight.intensity = ratio * 16;
      this.muzzleFlashMesh.visible = true;
      this.muzzleFlashMesh.scale.set(ratio * 1.1, ratio * 1.1, ratio * 2.2);
      this.muzzleFlashMesh.rotation.z += dt * 40;
    } else {
      this.muzzleLight.intensity = 0;
      this.muzzleFlashMesh.visible = false;
    }

    this.prevShakeX = this.shakeX;
    this.prevShakeY = this.shakeY;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.shakeTimer > 0) {
        const mag = (this.shakeTimer / 0.22) * this.shakeStrength;
        this.shakeX = (Math.random() * 2 - 1) * mag;
        this.shakeY = (Math.random() * 2 - 1) * mag;
      } else {
        this.shakeX = 0;
        this.shakeY = 0;
      }
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }

    const moveZ = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    const moveX = (input.right ? 1 : 0) - (input.left ? 1 : 0);

    let dirX = 0;
    let dirZ = 0;

    if (moveX !== 0 || moveZ !== 0) {
      const forwardX = -Math.sin(this.yaw);
      const forwardZ = -Math.cos(this.yaw);
      const rightX = Math.cos(this.yaw);
      const rightZ = -Math.sin(this.yaw);

      dirX = forwardX * moveZ + rightX * moveX;
      dirZ = forwardZ * moveZ + rightZ * moveX;

      const len = Math.hypot(dirX, dirZ);
      if (len > 1e-6) {
        dirX /= len;
        dirZ /= len;
      }
    }

    // Design doc: Sprint slows to normal movement while firing
    const canSprint = input.sprint && !input.firing;
    const maxSpeed = canSprint ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
    const targetVx = dirX * maxSpeed;
    const targetVz = dirZ * maxSpeed;

    const rate = moveX !== 0 || moveZ !== 0 ? PLAYER.acceleration : PLAYER.deceleration;
    const maxDelta = rate * dt;

    const dvx = targetVx - this.vx;
    const dvz = targetVz - this.vz;
    const dvLen = Math.hypot(dvx, dvz);

    if (dvLen <= maxDelta || dvLen < 1e-6) {
      this.vx = targetVx;
      this.vz = targetVz;
    } else {
      this.vx += (dvx / dvLen) * maxDelta;
      this.vz += (dvz / dvLen) * maxDelta;
    }

    const prevX = this.x;
    const prevZ = this.z;
    this.prevX = prevX;
    this.prevZ = prevZ;
    this.prevBobTimer = this.bobTimer;
    const next = moveWithSlide(
      this.x,
      this.z,
      this.vx * dt,
      this.vz * dt,
      PLAYER.radius,
      colliders,
      enemies,
    );
    this.x = next.x;
    this.z = next.z;

    const actualSpeed = Math.hypot(this.x - prevX, this.z - prevZ) / Math.max(dt, 1e-6);
    if (actualSpeed < 0.05 && moveX === 0 && moveZ === 0) {
      this.vx = 0;
      this.vz = 0;
    }

    if (settings.motionEffects && actualSpeed > 0.5) {
      this.bobTimer += dt * (canSprint ? 12.5 : 9.0);
    } else {
      this.bobTimer = 0;
    }

    // Gently tuck the rifle back when facing a wall very closely
    const look = this.getLookRay();
    const frontWall = raycastWorld(look.origin, look.dir, colliders, 1.0);
    const desiredTuck = frontWall.hitWorld ? Math.max(0, (0.95 - frontWall.distance) * 0.28) : 0;
    this.wallTuckOffset += (desiredTuck - this.wallTuckOffset) * Math.min(1, dt * 18);

    this.updateCrystalVisual(dt);
    this.syncCameraTransform(settings.motionEffects, settings.cameraShake, 1);
    return weaponRes;
  }

  public applyRenderInterpolation(
    alpha: number,
    motionEffects: boolean,
    cameraShake: boolean,
  ): void {
    this.syncCameraTransform(motionEffects, cameraShake, alpha);
  }

  public getHorizontalSpeed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  private updateCrystalVisual(dt: number): void {
    this.pulseTimer += dt * 14;
    if (this.weapon.overheated) {
      const pulse = 0.5 + 0.5 * Math.sin(this.pulseTimer);
      this.crystalMat.color.setHex(0xff6b6b);
      this.crystalMat.emissive.setHex(0xff2a2a);
      this.crystalMat.emissiveIntensity = 1.4 + pulse * 2.2;
      return;
    }

    const r = this.weapon.heatRatio;
    this.crystalMat.color.copy(COOL_CRYSTAL_COLOR).lerp(HOT_CRYSTAL_COLOR, r);
    this.crystalMat.emissive.copy(COOL_CRYSTAL_EMISSIVE).lerp(HOT_CRYSTAL_EMISSIVE, r);
    this.crystalMat.emissiveIntensity = 0.42 + r * 1.35;
  }

  private syncCameraTransform(motionEffects: boolean, cameraShake: boolean, alpha = 1): void {
    const t = Math.max(0, Math.min(1, alpha));
    const renderX = this.prevX + (this.x - this.prevX) * t;
    const renderZ = this.prevZ + (this.z - this.prevZ) * t;
    const renderBob = this.prevBobTimer + (this.bobTimer - this.prevBobTimer) * t;

    const bobOffset = motionEffects ? Math.sin(renderBob) * 0.045 : 0;
    const shakeX = cameraShake ? this.prevShakeX + (this.shakeX - this.prevShakeX) * t : 0;
    const shakeY = cameraShake ? this.prevShakeY + (this.shakeY - this.prevShakeY) * t : 0;

    this.camera.position.set(renderX + shakeX, PLAYER.eyeHeight + bobOffset + shakeY, renderZ);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;

    const zOffset = RIFLE_REST.z + this.recoilOffset + this.wallTuckOffset;
    if (motionEffects) {
      this.weaponGroup.position.set(
        RIFLE_REST.x + Math.cos(renderBob) * 0.008,
        RIFLE_REST.y + Math.sin(renderBob * 2) * 0.008,
        zOffset,
      );
    } else {
      this.weaponGroup.position.set(RIFLE_REST.x, RIFLE_REST.y, zOffset);
    }
  }
}
