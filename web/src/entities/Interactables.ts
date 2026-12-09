import * as THREE from 'three';
import type { SealId } from '../game/RunState';
import { type BrickTextureSet, createDoorTextures } from '../level/ProceduralTextures';
import { type BoxCollider2D, makeBoxFromCenter, type Vec2XZ } from '../physics/collision';
import type { CylinderHurtbox } from '../physics/raycast';

let sharedDoorTex: BrickTextureSet | null = null;
function getDoorTextures(): BrickTextureSet {
  if (!sharedDoorTex) {
    sharedDoorTex = createDoorTextures();
  }
  return sharedDoorTex;
}

export interface InteractTarget {
  kind: 'seal' | 'mara_cell';
  id: string;
  sealId?: SealId;
  hurtbox: CylinderHurtbox;
}

export class DoorGate {
  public readonly id: string;
  public readonly collider: BoxCollider2D;
  public readonly group: THREE.Group;
  private readonly panel: THREE.Mesh;
  private isOpen = false;
  private openProgress = 0;
  private readonly height: number;

  constructor(params: {
    id: string;
    x: number;
    z: number;
    width: number;
    depth: number;
    colliderSpan?: number;
    height?: number;
    color?: number;
    accentColor?: number;
    chamferedTop?: boolean;
  }) {
    this.id = params.id;
    this.height = params.height ?? 3.9;
    const isEastWest = params.width > params.depth;
    const colliderWidth = isEastWest ? (params.colliderSpan ?? params.width) : params.width;
    const colliderDepth = isEastWest ? params.depth : (params.colliderSpan ?? params.depth);
    this.collider = makeBoxFromCenter(
      params.x,
      params.z,
      colliderWidth,
      colliderDepth,
      params.id,
      this.height,
    );

    this.group = new THREE.Group();
    this.group.position.set(params.x, 0, params.z);

    const doorTex = getDoorTextures();
    const panelMat = new THREE.MeshStandardMaterial({
      color: params.color ?? 0x454c66,
      map: doorTex.map,
      normalMap: doorTex.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: doorTex.roughnessMap,
      roughness: 0.72,
      metalness: 0.28,
    });
    this.panel = new THREE.Mesh(
      new THREE.BoxGeometry(params.width, this.height, params.depth),
      panelMat,
    );
    this.panel.position.y = this.height * 0.5;
    this.panel.castShadow = true;
    this.panel.receiveShadow = true;
    this.group.add(this.panel);

    // Architectural stone doorframe + glowing accent outline (stays in place when gate opens)
    const span = isEastWest ? params.width : params.depth;
    const thick = (isEastWest ? params.depth : params.width) + 0.34;
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x5c647d,
      roughness: 0.78,
      metalness: 0.08,
    });

    const postW = 0.36;
    const postGeo = isEastWest
      ? new THREE.BoxGeometry(postW, this.height + 0.35, thick)
      : new THREE.BoxGeometry(thick, this.height + 0.35, postW);
    const leftPost = new THREE.Mesh(postGeo, frameMat);
    const rightPost = new THREE.Mesh(postGeo, frameMat);
    if (isEastWest) {
      leftPost.position.set(-span * 0.5 - postW * 0.35, (this.height + 0.35) * 0.5, 0);
      rightPost.position.set(span * 0.5 + postW * 0.35, (this.height + 0.35) * 0.5, 0);
    } else {
      leftPost.position.set(0, (this.height + 0.35) * 0.5, -span * 0.5 - postW * 0.35);
      rightPost.position.set(0, (this.height + 0.35) * 0.5, span * 0.5 + postW * 0.35);
    }
    this.group.add(leftPost, rightPost);

    const headerGeo = isEastWest
      ? new THREE.BoxGeometry(span + postW * 2.1, 0.42, thick + 0.08)
      : new THREE.BoxGeometry(thick + 0.08, 0.42, span + postW * 2.1);
    const header = new THREE.Mesh(headerGeo, frameMat);
    header.position.y = this.height + 0.16;
    this.group.add(header);

    if (params.accentColor !== undefined) {
      const glowMat = new THREE.MeshStandardMaterial({
        color: params.accentColor,
        emissive: params.accentColor,
        emissiveIntensity: params.chamferedTop ? 1.25 : 0.78,
        roughness: 0.3,
      });
      // Subtle crisp glowing rune outline inside the doorway frame
      const trimT = 0.07;
      const trimDepth = thick + 0.04;
      if (isEastWest && params.chamferedTop) {
        const x = span * 0.5;
        const y = this.height;
        const cut = 0.65;
        const outer: [number, number][] = [
          [-x, 0],
          [-x, y - cut],
          [-x + cut, y],
          [x - cut, y],
          [x, y - cut],
          [x, 0],
        ];
        const inner: [number, number][] = [
          [x - 0.1, 0],
          [x - 0.1, y - cut - 0.04],
          [x - cut - 0.04, y - 0.1],
          [-x + cut + 0.04, y - 0.1],
          [-x + 0.1, y - cut - 0.04],
          [-x + 0.1, 0],
        ];
        const outline = new THREE.Shape(
          [...outer, ...inner].map(([px, py]) => new THREE.Vector2(px, py)),
        );
        const geo = new THREE.ExtrudeGeometry(outline, { depth: trimDepth, bevelEnabled: false });
        geo.translate(0, 0, -trimDepth * 0.5);
        this.group.add(new THREE.Mesh(geo, glowMat));
        return;
      }
      const sideTrimGeo = isEastWest
        ? new THREE.BoxGeometry(trimT, this.height - 0.1, trimDepth)
        : new THREE.BoxGeometry(trimDepth, this.height - 0.1, trimT);
      const tLeft = new THREE.Mesh(sideTrimGeo, glowMat);
      const tRight = new THREE.Mesh(sideTrimGeo, glowMat);
      if (isEastWest) {
        tLeft.position.set(-span * 0.5 + 0.02, this.height * 0.5, 0);
        tRight.position.set(span * 0.5 - 0.02, this.height * 0.5, 0);
      } else {
        tLeft.position.set(0, this.height * 0.5, -span * 0.5 + 0.02);
        tRight.position.set(0, this.height * 0.5, span * 0.5 - 0.02);
      }
      const topTrimGeo = isEastWest
        ? new THREE.BoxGeometry(span + 0.08, trimT, trimDepth)
        : new THREE.BoxGeometry(trimDepth, trimT, span + 0.08);
      const tTop = new THREE.Mesh(topTrimGeo, glowMat);
      tTop.position.y = this.height - 0.04;
      this.group.add(tLeft, tRight, tTop);
    }
  }

  public get opened(): boolean {
    return this.isOpen;
  }

  public get isClosed(): boolean {
    return !this.isOpen && this.openProgress === 0;
  }

  public setOpen(open: boolean, instant = false): void {
    this.isOpen = open;
    this.collider.active = !open;
    if (instant) {
      this.openProgress = open ? 1 : 0;
      this.panel.position.y = this.height * 0.5 + this.openProgress * (this.height - 0.15);
    }
  }

  public step(dt: number): boolean {
    const target = this.isOpen ? 1 : 0;
    if (this.openProgress === target) return false;
    const speed = 1.65;
    if (this.openProgress < target) {
      this.openProgress = Math.min(1, this.openProgress + dt * speed);
    } else {
      this.openProgress = Math.max(0, this.openProgress - dt * speed);
    }
    this.panel.position.y = this.height * 0.5 + this.openProgress * (this.height - 0.15);
    return true;
  }
}

export class SealPedestal {
  public readonly sealId: SealId;
  public readonly x: number;
  public readonly z: number;
  public readonly collider: BoxCollider2D;
  public readonly group: THREE.Group;
  private readonly emblem: THREE.Mesh;
  private readonly emblemMat: THREE.MeshStandardMaterial;
  private readonly light: THREE.PointLight;
  private animTime = 0;

  constructor(sealId: SealId, x: number, z: number) {
    this.sealId = sealId;
    this.x = x;
    this.z = z;
    this.collider = makeBoxFromCenter(x, z, 1.3, 1.3, `seal-${sealId}`, 1.1);
    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);

    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x565c70,
      roughness: 0.75,
      flatShading: true,
    });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.76, 1.05, 6), baseMat);
    base.position.y = 0.525;
    this.group.add(base);

    const isBlue = sealId === 'blue';
    const color = isBlue ? 0x4fc3f7 : 0xffb703;
    const emissive = isBlue ? 0x1982c4 : 0xd97706;

    this.emblemMat = new THREE.MeshStandardMaterial({
      color,
      emissive,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      flatShading: true,
    });

    // Distinct shape + color for accessibility: Blue Octahedron vs Amber Rotated Crest Cube
    const geo = isBlue
      ? new THREE.OctahedronGeometry(0.42, 0)
      : new THREE.BoxGeometry(0.56, 0.56, 0.56);
    this.emblem = new THREE.Mesh(geo, this.emblemMat);
    this.emblem.position.y = 1.65;
    if (!isBlue) {
      this.emblem.rotation.z = Math.PI / 4;
      this.emblem.rotation.x = Math.PI / 5;
    }
    this.group.add(this.emblem);

    this.light = new THREE.PointLight(color, 4, 8, 1.5);
    this.light.position.set(0, 1.9, 0);
    this.group.add(this.light);
  }

  public getInteractTarget(): InteractTarget {
    return {
      kind: 'seal',
      id: `seal-${this.sealId}`,
      sealId: this.sealId,
      hurtbox: {
        x: this.x,
        z: this.z,
        radius: 0.95,
        minY: 0,
        maxY: 2.3,
      },
    };
  }

  public step(dt: number, unlocked: boolean, activated: boolean): void {
    this.animTime += dt;
    if (activated) {
      this.emblem.rotation.y += dt * 2.8;
      this.emblem.position.y = 1.78 + Math.sin(this.animTime * 4) * 0.09;
      this.emblemMat.emissiveIntensity = 2.4;
      this.light.intensity = 18;
    } else if (unlocked) {
      this.emblem.rotation.y += dt * 1.4;
      this.emblem.position.y = 1.65 + Math.sin(this.animTime * 3) * 0.1;
      this.emblemMat.emissiveIntensity = 1.1 + Math.sin(this.animTime * 5) * 0.35;
      this.light.intensity = 11;
    } else {
      this.emblem.rotation.y += dt * 0.35;
      this.emblem.position.y = 1.55;
      this.emblemMat.emissiveIntensity = 0.25;
      this.light.intensity = 3;
    }
  }
}

export interface ServiceLantern {
  routeIndex: number;
  light: THREE.PointLight | null;
  bulbMat: THREE.MeshStandardMaterial;
  arrowMat: THREE.MeshBasicMaterial;
  glow: number;
}

export class MaraCellAndGuide {
  public readonly x: number;
  public readonly z: number;
  public readonly collider: BoxCollider2D;
  public readonly group: THREE.Group;
  private readonly barsGroup: THREE.Group;
  private readonly maraGroup: THREE.Group;
  private readonly route: Vec2XZ[];
  private readonly lanterns: ServiceLantern[];
  private readonly handLight = new THREE.PointLight(0xffcf70, 12, 10, 1.5);

  private freed = false;
  private celebratingOutside = false;
  private routeIndex = 0;
  private animTime = 0;

  constructor(cellX: number, cellZ: number, escapeRoute: Vec2XZ[], lanterns: ServiceLantern[]) {
    this.x = cellX;
    this.z = cellZ;
    this.collider = makeBoxFromCenter(cellX, cellZ, 2.2, 2.2, 'mara-cell', 3.0);
    this.route = escapeRoute;
    this.lanterns = lanterns;

    this.group = new THREE.Group();

    // Glowing magical cell bars at (cellX, cellZ)
    this.barsGroup = new THREE.Group();
    this.barsGroup.position.set(cellX, 0, cellZ);
    const barMat = new THREE.MeshStandardMaterial({
      color: 0x90e0ef,
      emissive: 0x00b4d8,
      emissiveIntensity: 0.9,
      transparent: true,
      opacity: 0.85,
      flatShading: true,
    });
    const barGeo = new THREE.CylinderGeometry(0.045, 0.045, 3.0, 6);
    const numBars = 8;
    for (let i = 0; i < numBars; i++) {
      const angle = (i / numBars) * Math.PI * 2;
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.set(Math.cos(angle) * 1.1, 1.5, Math.sin(angle) * 1.1);
      this.barsGroup.add(bar);
    }
    const baseRing = new THREE.Mesh(
      new THREE.CylinderGeometry(1.25, 1.35, 0.22, 8),
      new THREE.MeshStandardMaterial({ color: 0x5c6278, roughness: 0.7, flatShading: true }),
    );
    baseRing.position.y = 0.11;
    this.barsGroup.add(baseRing);
    this.group.add(this.barsGroup);

    // Chunky stylized Princess Mara holding a warm lantern
    this.maraGroup = this.buildMaraMesh();
    this.maraGroup.position.set(cellX, 0.22, cellZ);
    this.group.add(this.maraGroup);
  }

  private buildMaraMesh(): THREE.Group {
    const g = new THREE.Group();

    const cloakMat = new THREE.MeshStandardMaterial({
      color: 0x6c63ff,
      roughness: 0.6,
      flatShading: true,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xffd6b0,
      roughness: 0.65,
      flatShading: true,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xd99b26,
      emissiveIntensity: 0.5,
      roughness: 0.3,
      flatShading: true,
    });
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xfff5cc,
      emissive: 0xffb703,
      emissiveIntensity: 2.0,
      flatShading: true,
    });

    const robe = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.2, 6), cloakMat);
    robe.position.y = 0.6;
    g.add(robe);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.38), skinMat);
    head.position.y = 1.38;
    g.add(head);

    const hairMat = new THREE.MeshStandardMaterial({ color: 0x5a362c, roughness: 0.9 });
    const hair = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.32, 0.15), hairMat);
    hair.position.set(0, 1.43, -0.14);
    const fringe = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.08, 0.36), hairMat);
    fringe.position.set(0, 1.55, 0.012);
    g.add(hair, fringe);

    const eyeGeo = new THREE.BoxGeometry(0.031, 0.045, 0.012);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x33243b });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(side * 0.081, 1.41, 0.193);
      g.add(eye);
    }

    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.24, 5), goldMat);
    crown.position.y = 1.68;
    g.add(crown);

    const handLantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), lanternMat);
    handLantern.position.set(0.36, 1.05, 0.26);
    g.add(handLantern);

    this.handLight.position.set(0.36, 1.2, 0.26);
    g.add(this.handLight);

    return g;
  }

  public getInteractTarget(): InteractTarget {
    return {
      kind: 'mara_cell',
      id: 'mara-cell',
      hurtbox: {
        x: this.x,
        z: this.z,
        radius: 1.45,
        minY: 0,
        maxY: 2.8,
      },
    };
  }

  public setFreed(): void {
    if (this.freed) return;
    this.freed = true;
    this.barsGroup.visible = false;
    this.collider.active = false;
    this.routeIndex = 0;
    this.stepLanterns(0);
  }

  public getPosition(): { x: number; z: number } {
    return { x: this.maraGroup.position.x, z: this.maraGroup.position.z };
  }

  public placeOutsideForVictory(x: number, z: number): void {
    this.freed = true;
    this.celebratingOutside = true;
    this.barsGroup.visible = false;
    this.collider.active = false;
    this.maraGroup.position.set(x, 0.02, z);
    this.maraGroup.rotation.y = -Math.PI / 2; // Face the courtyard camera.
    this.handLight.intensity = 3.2;
  }

  public step(dt: number): void {
    this.animTime += dt;
    if (this.celebratingOutside) {
      this.maraGroup.position.y = 0.02 + Math.abs(Math.sin(this.animTime * 4.5)) * 0.22;
      return;
    }
    if (!this.freed) {
      this.maraGroup.position.y = 0.22 + Math.sin(this.animTime * 2.2) * 0.04;
      return;
    }

    // Let Mara settle onto the floor after leaving her cell, with a small walking bob.
    let targetY = 0.036;
    if (this.routeIndex < this.route.length) {
      const target = this.route[this.routeIndex];
      const dx = target.x - this.maraGroup.position.x;
      const dz = target.z - this.maraGroup.position.z;
      const dist = Math.hypot(dx, dz);
      const speed = 5.4;

      if (dist < 0.3) {
        this.routeIndex++;
      } else {
        this.maraGroup.position.x += (dx / dist) * Math.min(dist, speed * dt);
        this.maraGroup.position.z += (dz / dist) * Math.min(dist, speed * dt);
        this.maraGroup.rotation.y = Math.atan2(dx, dz);
        targetY += Math.abs(Math.sin(this.animTime * 11)) * 0.047;
      }
    }
    this.maraGroup.position.y += (targetY - this.maraGroup.position.y) * Math.min(1, dt * 12);

    this.stepLanterns(dt);
  }

  private stepLanterns(dt: number): void {
    const currentIndex = Math.min(this.routeIndex, this.route.length - 1);
    for (const lantern of this.lanterns) {
      if (lantern.routeIndex > currentIndex) {
        lantern.arrowMat.opacity = 0.18; // Keep a faint route visible if the player sprints ahead.
        continue;
      }
      lantern.glow = Math.min(1, lantern.glow + dt * 3);
      const current = lantern.routeIndex === currentIndex;
      const highlight = current ? 0.16 * (1 + Math.sin(this.animTime * 5)) : 0;
      lantern.bulbMat.emissiveIntensity = 0.14 + lantern.glow * (2.1 + highlight);
      lantern.arrowMat.opacity = 0.18 + lantern.glow * (0.34 + highlight);
      if (lantern.light) lantern.light.intensity = lantern.glow * (12 + highlight * 4);
    }
  }
}
