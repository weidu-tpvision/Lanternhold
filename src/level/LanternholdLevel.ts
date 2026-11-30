import * as THREE from 'three';
import type { EnemyZoneBounds } from '../entities/Enemy';
import {
  DoorGate,
  MaraCellAndGuide,
  SealPedestal,
  type ServiceLantern,
} from '../entities/Interactables';
import type { EncounterId } from '../game/Encounter';
import type { SealId } from '../game/RunState';
import { makeBoxFromCenter, type BoxCollider2D, type Vec2XZ } from '../physics/collision';
import { NavGrid } from '../physics/navgrid';
import {
  createContactShadowTexture,
  createEdgeAOTexture,
  createWoodTextures,
  type BrickTextureSet,
} from './ProceduralTextures';

const CISTERN_BASIN = { x: -10, z: 20.25, width: 3.8, depth: 5.0, height: 0.9 };

let cachedLevelTextures: {
  woodTex: BrickTextureSet;
  contactShadowTex: THREE.CanvasTexture;
  edgeAOTex: THREE.CanvasTexture;
} | null = null;

function getLevelTextures() {
  if (!cachedLevelTextures) {
    cachedLevelTextures = {
      woodTex: createWoodTextures(303),
      contactShadowTex: createContactShadowTexture(),
      edgeAOTex: createEdgeAOTexture(),
    };
  }
  return cachedLevelTextures;
}

/**
 * Builds a hand-hewn, irregular low-poly dungeon stone block (~1x1x1 centered at origin).
 * Uses a sculpted polygonal silhouette, low-poly chamfer, and organic vertex
 * perturbation so stones read as carved quarry rock rather than perfect cubes or bricks.
 */
function createDungeonStoneVariant(variantSeed: number): THREE.BufferGeometry {
  let s = (variantSeed * 2654435761) >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  // Slightly irregular 8-point chiseled stone contour (not a perfect rectangle)
  const hw = 0.435;
  const hh = 0.435;
  const j = () => (rand() - 0.5) * 0.06;
  const pts: [number, number][] = [
    [-hw + j(), -hh + j()],
    [0 + j(), -hh - 0.015 + j() * 0.5],
    [hw + j(), -hh + j()],
    [hw + 0.015 + j() * 0.5, 0 + j()],
    [hw + j(), hh + j()],
    [0 + j(), hh + 0.015 + j() * 0.5],
    [-hw + j(), hh + j()],
    [-hw - 0.015 + j() * 0.5, 0 + j()],
  ];

  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.78,
    bevelEnabled: true,
    bevelThickness: 0.11,
    bevelSize: 0.06,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.center();

  // Subtly tilt & chisel front/back vertices so flat faces catch light like hand-cut rock
  const pos = geo.attributes.position;
  const tiltX = (rand() - 0.5) * 0.14;
  const tiltY = (rand() - 0.5) * 0.14;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    if (z > 0.15) {
      z += x * tiltX + y * tiltY;
      pos.setZ(i, z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

export interface WallBlock {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  color: number;
  stonework?: boolean;
}

export type LevelEnemySpec = {
  id: string;
  encounterId: EncounterId;
  x: number;
  z: number;
  /** Escape enemies are pre-registered in RunState but spawned when Mara is freed */
  spawnOnEscape?: boolean;
  patrolPoints?: Vec2XZ[];
} & (
  | { kind: 'guardian'; zone: EnemyZoneBounds }
  | { kind: 'prowler'; zone?: EnemyZoneBounds; sightObstacleHeight?: number }
  | { kind: 'spitter'; zone?: EnemyZoneBounds }
);

export interface VaultSocketVisuals {
  blueMat: THREE.MeshStandardMaterial;
  amberMat: THREE.MeshStandardMaterial;
}

export interface MedkitSpawnSpec {
  x: number;
  z: number;
  preVault: boolean;
}

export interface LanternholdLevelData {
  group: THREE.Group;
  colliders: BoxCollider2D[];
  navGrid: NavGrid;
  spawn: { x: number; z: number; yaw: number };
  checkpointSpawn: { x: number; z: number; yaw: number };
  vaultThresholdZ: number;
  exitThresholdX: number;
  doors: {
    cisternEntry: DoorGate;
    forgeEntry: DoorGate;
    vault: DoorGate;
    service: DoorGate;
    exit: DoorGate;
  };
  seals: Record<SealId, SealPedestal>;
  vaultSockets: VaultSocketVisuals;
  mara: MaraCellAndGuide;
  enemySpecs: LevelEnemySpec[];
  medkitSpawns: MedkitSpawnSpec[];
  stepAtmosphere: (dt: number) => void;
}

export function buildLanternholdLevel(): LanternholdLevelData {
  const group = new THREE.Group();
  const colliders: BoxCollider2D[] = [];

  const WALL_H = 4.6;
  const HUB_STONE = 0x63789a;
  const DARK_STONE = 0x5c6882;
  const PILLAR_STONE = 0x667da1;
  const CISTERN_WALL = 0x587992;
  const FORGE_WALL = 0xa6816d;
  const VAULT_WALL = 0x726799;
  const SERVICE_WALL = 0x857d6e;

  const { woodTex, contactShadowTex, edgeAOTex } = getLevelTextures();

  // Clean matte storybook slate floor (matches demo.jpg without harsh dark tile grid)
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(52, 62),
    new THREE.MeshStandardMaterial({
      color: 0x727f98,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(-2, 0, 0);
  floor.receiveShadow = true;
  group.add(floor);

  // Bright outdoor victory courtyard grass/stone beyond the Exit Gate (x < -14.5)
  const courtyard = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 6),
    new THREE.MeshStandardMaterial({ color: 0x4d7c59, roughness: 0.85 }),
  );
  courtyard.rotation.x = -Math.PI / 2;
  courtyard.position.set(-18.5, 0.015, 0);
  courtyard.receiveShadow = true;
  group.add(courtyard);

  const pathStoneGeo = new THREE.BoxGeometry(0.98, 0.035, 1.5);
  const pathStoneMat = new THREE.MeshStandardMaterial({ color: 0x778387, roughness: 0.93 });
  for (let i = 0; i < 6; i++) {
    const stone = new THREE.Mesh(pathStoneGeo, pathStoneMat);
    stone.position.set(-20.9 + i * 1.15, 0.025, i % 2 === 0 ? 0.08 : -0.05);
    stone.rotation.y = i % 2 === 0 ? 0.07 : -0.06;
    stone.receiveShadow = true;
    group.add(stone);
  }

  // Broad, staggered Hub flagstones with narrow joints above the underlying floor.
  const hubSlabs = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ roughness: 0.94 }),
    4 * (5 + 6),
  );
  const slabTransform = new THREE.Object3D();
  const slabColor = new THREE.Color();
  let slabIndex = 0;
  for (let row = 0; row < 8; row++) {
    const stagger = row % 2 === 0 ? 0 : 1.6;
    for (let edge = -8 - stagger; edge < 8; edge += 3.2) {
      const start = Math.max(-8, edge);
      const end = Math.min(8, edge + 3.2);
      slabTransform.position.set((start + end) / 2, 0.012, -7 + row * 2);
      slabTransform.scale.set(end - start - 0.034, 1, 1.965);
      slabTransform.updateMatrix();
      slabColor.setHex(0x818da4).multiplyScalar(0.86 + ((row * 7 + slabIndex * 3) % 9) * 0.024);
      hubSlabs.setMatrixAt(slabIndex, slabTransform.matrix);
      hubSlabs.setColorAt(slabIndex++, slabColor);
    }
  }
  hubSlabs.receiveShadow = true;
  group.add(hubSlabs);

  // Scattered flagstones in the rest of the fortress.
  const tileMat = new THREE.MeshStandardMaterial({
    color: 0x6f7b94,
    roughness: 0.88,
  });
  const tileGeo = new THREE.BoxGeometry(1.45, 0.035, 1.45);
  for (let gx = -15; gx <= 15; gx += 3.5) {
    for (let gz = -24; gz <= 24; gz += 3.5) {
      if (Math.abs(gx) < 8.75 && Math.abs(gz) < 8.75) continue;
      if ((Math.round(Math.abs(gx)) + Math.round(Math.abs(gz))) % 7 === 0) {
        const tile = new THREE.Mesh(tileGeo, tileMat);
        tile.position.set(gx, 0.015, gz);
        tile.receiveShadow = true;
        group.add(tile);
      }
    }
  }

  // Ceiling over indoor fortress (stops at x = -14.5 so outdoor courtyard opens to sky!)
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 58),
    new THREE.MeshStandardMaterial({ color: 0x3b3538, roughness: 0.92 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(2.5, WALL_H, 0);
  group.add(ceiling);

  // Warm recessed coffered ceiling bay over the Central Hub lantern
  const hubCoffer = new THREE.Mesh(
    new THREE.PlaneGeometry(8.2, 8.2),
    new THREE.MeshStandardMaterial({ color: 0x74727a, roughness: 0.85 }),
  );
  hubCoffer.rotation.x = Math.PI / 2;
  hubCoffer.position.set(0, WALL_H - 0.02, 0);
  group.add(hubCoffer);

  const walls: WallBlock[] = [
    // === HUB (interior x: -8..8, z: -8..8) ===
    // Hub North wall (z: -9..-8, Vault gate opening x: -2..2)
    { x: -5.5, z: -8.5, width: 7, depth: 1, height: WALL_H, color: HUB_STONE },
    { x: 5.5, z: -8.5, width: 7, depth: 1, height: WALL_H, color: HUB_STONE },
    // Hub West wall (x: -9..-8, z: -8..-2.5 and 2.5..8 — stops cleanly at North/South walls)
    { x: -8.5, z: -5.25, width: 1, depth: 5.5, height: WALL_H, color: HUB_STONE },
    { x: -8.5, z: 5.25, width: 1, depth: 5.5, height: WALL_H, color: HUB_STONE },
    // Hub East wall (x: 8..9, z: -8..-1.75 and 1.75..8)
    { x: 8.5, z: -4.875, width: 1, depth: 6.25, height: WALL_H, color: HUB_STONE },
    { x: 8.5, z: 4.875, width: 1, depth: 6.25, height: WALL_H, color: HUB_STONE },
    // Hub South wall (z: 8..9, Cistern opening x: -7.25..-3.75, Forge opening x: 3.75..7.25)
    { x: -8.125, z: 8.5, width: 1.75, depth: 1, height: WALL_H, color: HUB_STONE },
    { x: 0, z: 8.5, width: 7.5, depth: 1, height: WALL_H, color: HUB_STONE },
    { x: 8.125, z: 8.5, width: 1.75, depth: 1, height: WALL_H, color: HUB_STONE },
    // Hub 4 pillars
    { x: -4.0, z: -4.0, width: 1.4, depth: 1.4, height: WALL_H, color: PILLAR_STONE },
    { x: 4.0, z: -4.0, width: 1.4, depth: 1.4, height: WALL_H, color: PILLAR_STONE },
    { x: -4.0, z: 4.0, width: 1.4, depth: 1.4, height: WALL_H, color: PILLAR_STONE },
    { x: 4.0, z: 4.0, width: 1.4, depth: 1.4, height: WALL_H, color: PILLAR_STONE },

    // === ENTRANCE & EXIT HALL (West of Hub, x: -22..-9, z: -2.5..2.5) ===
    { x: -12, z: -3.0, width: 6, depth: 1, height: WALL_H, color: DARK_STONE },
    { x: -12, z: 3.0, width: 6, depth: 1, height: WALL_H, color: DARK_STONE },
    { x: -18.5, z: -3.0, width: 7, depth: 1, height: 2.15, color: DARK_STONE, stonework: true },
    { x: -18.5, z: 3.0, width: 7, depth: 1, height: 2.15, color: DARK_STONE, stonework: true },
    { x: -22.5, z: 0, width: 1, depth: 7, height: 2.2, color: 0x5c7a67 },

    // === CISTERN CORRIDOR (x: -7.25..-3.75, z: 9..13 — meets Hub & Cistern edge-to-edge) ===
    { x: -7.75, z: 11.0, width: 1, depth: 4, height: WALL_H, color: CISTERN_WALL },
    { x: -3.25, z: 11.0, width: 1, depth: 4, height: WALL_H, color: CISTERN_WALL },

    // === FORGE CORRIDOR (x: 3.75..7.25, z: 9..13) ===
    { x: 3.25, z: 11.0, width: 1, depth: 4, height: WALL_H, color: FORGE_WALL },
    { x: 7.75, z: 11.0, width: 1, depth: 4, height: WALL_H, color: FORGE_WALL },

    // === BLUE CISTERN WING (South-West, x: -16..-3.5, z: 14..26) ===
    { x: -12.125, z: 13.5, width: 9.75, depth: 1, height: WALL_H, color: CISTERN_WALL },
    { x: -3.125, z: 13.5, width: 1.25, depth: 1, height: WALL_H, color: CISTERN_WALL },
    { x: -9.75, z: 26.5, width: 14.5, depth: 1, height: WALL_H, color: CISTERN_WALL },
    { x: -16.5, z: 20, width: 1, depth: 12, height: WALL_H, color: CISTERN_WALL },
    // East wall with 3.5 m Wing Connector opening (z: 18.25..21.75)
    { x: -3.0, z: 16.125, width: 1, depth: 4.25, height: WALL_H, color: CISTERN_WALL },
    { x: -3.0, z: 23.875, width: 1, depth: 4.25, height: WALL_H, color: CISTERN_WALL },
    // Two routes around the basin, with a clear shot over its rim.
    { ...CISTERN_BASIN, color: 0x2c82b5 },

    // === AMBER FORGE WING (South-East, x: 3.5..16, z: 14..26) ===
    { x: 3.125, z: 13.5, width: 1.25, depth: 1, height: WALL_H, color: FORGE_WALL },
    { x: 12.125, z: 13.5, width: 9.75, depth: 1, height: WALL_H, color: FORGE_WALL },
    { x: 9.75, z: 26.5, width: 14.5, depth: 1, height: WALL_H, color: FORGE_WALL },
    { x: 16.5, z: 20, width: 1, depth: 12, height: WALL_H, color: FORGE_WALL },
    // West wall with 3.5 m Wing Connector opening (z: 18.25..21.75)
    { x: 3.0, z: 16.125, width: 1, depth: 4.25, height: WALL_H, color: FORGE_WALL },
    { x: 3.0, z: 23.875, width: 1, depth: 4.25, height: WALL_H, color: FORGE_WALL },
    // Stagger the pillars so each one covers a different angle across the Forge.
    { x: 8.2, z: 17.55, width: 1.5, depth: 1.5, height: WALL_H, color: 0x6b5349 },
    { x: 8.85, z: 22.1, width: 1.5, depth: 1.5, height: WALL_H, color: 0x6b5349 },
    { x: 12.0, z: 20.0, width: 1.6, depth: 1.6, height: 1.15, color: 0x574843 },

    // === WING CONNECTOR (x: -2.5..2.5, z: 18.25..21.75 — meets Cistern & Forge cleanly) ===
    { x: 0, z: 17.75, width: 5, depth: 1, height: WALL_H, color: DARK_STONE },
    { x: 0, z: 22.25, width: 5, depth: 1, height: WALL_H, color: DARK_STONE },

    // === VAULT CORRIDOR (x: -2..2, z: -12..-9) ===
    { x: -2.5, z: -10.5, width: 1, depth: 3, height: WALL_H, color: VAULT_WALL },
    { x: 2.5, z: -10.5, width: 1, depth: 3, height: WALL_H, color: VAULT_WALL },

    // === VAULT & MARA (North, x: -8..8, z: -26..-13) ===
    { x: -5.5, z: -12.5, width: 7, depth: 1, height: WALL_H, color: VAULT_WALL },
    { x: 5.5, z: -12.5, width: 7, depth: 1, height: WALL_H, color: VAULT_WALL },
    { x: 0, z: -26.5, width: 18, depth: 1, height: WALL_H, color: VAULT_WALL },
    { x: -8.5, z: -19.5, width: 1, depth: 13, height: WALL_H, color: VAULT_WALL },
    // East wall with 3.5 m Service Passage opening (z: -20.75..-17.25)
    { x: 8.5, z: -23.375, width: 1, depth: 5.25, height: WALL_H, color: VAULT_WALL },
    { x: 8.5, z: -15.125, width: 1, depth: 4.25, height: WALL_H, color: VAULT_WALL },
    // Cover on either side of the Vault aisle can stop the Guardian's charge.
    { x: -4.25, z: -16.2, width: 1.5, depth: 1.5, height: WALL_H, color: VAULT_WALL },
    { x: 4.25, z: -16.2, width: 1.5, depth: 1.5, height: WALL_H, color: VAULT_WALL },

    // === SERVICE PASSAGE (East loop from Vault back to Hub — non-overlapping segments) ===
    { x: 12.75, z: -21.25, width: 7.5, depth: 1, height: WALL_H, color: SERVICE_WALL },
    { x: 10.0, z: -16.75, width: 2, depth: 1, height: WALL_H, color: SERVICE_WALL },
    { x: 11.5, z: -9.5, width: 1, depth: 15.5, height: WALL_H, color: SERVICE_WALL },
    { x: 16.0, z: -9.5, width: 1, depth: 22.5, height: WALL_H, color: SERVICE_WALL },
    { x: 10.0, z: -2.25, width: 2, depth: 1, height: WALL_H, color: SERVICE_WALL },
    { x: 12.75, z: 2.25, width: 7.5, depth: 1, height: WALL_H, color: SERVICE_WALL },
    // Alternate cover on the two sides of the Spitter's firing lane.
    { x: 12.56, z: -11.4, width: 0.85, depth: 1.35, height: 2.35, color: SERVICE_WALL },
    { x: 15.0, z: -8.3, width: 0.85, depth: 1.35, height: 1.8, color: SERVICE_WALL },
  ];

  const materialCache = new Map<number, THREE.MeshStandardMaterial>();
  const getMat = (color: number): THREE.MeshStandardMaterial => {
    let mat = materialCache.get(color);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.86,
        metalness: 0.06,
      });
      materialCache.set(color, mat);
    }
    return mat;
  };

  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
  });

  // Helper to build an octagonal stacked-drum storybook stone column (matches demo.jpg)
  const addSculptedPillar = (wall: WallBlock) => {
    const pGroup = new THREE.Group();
    pGroup.position.set(wall.x, 0, wall.z);

    // Soft darkened AO ring where the column meets the floor
    const baseAO = new THREE.Mesh(
      new THREE.PlaneGeometry(wall.width * 2.1, wall.depth * 2.1),
      contactShadowMat,
    );
    baseAO.rotation.x = -Math.PI / 2;
    baseAO.position.y = 0.022;
    pGroup.add(baseAO);

    const baseColor = new THREE.Color(wall.color);
    const makeColumnMat = (shade: number) =>
      new THREE.MeshStandardMaterial({
        color: baseColor.clone().multiplyScalar(shade),
        roughness: 0.84,
        metalness: 0.06,
        flatShading: true,
      });

    const trimMat = makeColumnMat(0.95);
    const drumLightMat = makeColumnMat(1.03);
    const drumDarkMat = makeColumnMat(0.93);
    const jointMat = makeColumnMat(0.68);
    const r = wall.width * 0.5;
    const octRot = Math.PI / 8; // Align flat octagonal faces cleanly with room axes

    const addOctPart = (
      rTop: number,
      rBot: number,
      h: number,
      yCenter: number,
      mat: THREE.Material,
    ) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, 8), mat);
      m.position.y = yCenter;
      m.rotation.y = octRot;
      m.castShadow = true;
      m.receiveShadow = true;
      pGroup.add(m);
    };

    // Stepped octagonal plinth base + chamfered collar
    addOctPart(r * 1.18, r * 1.24, 0.34, 0.17, trimMat);
    addOctPart(r * 0.96, r * 1.12, 0.24, 0.46, drumDarkMat);

    // 5 stacked octagonal stone drums with crisp recessed horizontal joints
    const shaftBottom = 0.58;
    const shaftTop = wall.height - 0.62;
    const shaftH = shaftTop - shaftBottom;
    const drums = 5;
    const drumStep = shaftH / drums;
    for (let i = 0; i < drums; i++) {
      const yBot = shaftBottom + i * drumStep;
      const drumH = drumStep - 0.04;
      const mat = i % 2 === 0 ? drumLightMat : drumDarkMat;
      // Subtle chamfered stone drum
      addOctPart(r * 0.86, r * 0.89, drumH, yBot + drumH * 0.5 + 0.02, mat);
      if (i < drums - 1) {
        addOctPart(r * 0.81, r * 0.81, 0.05, yBot + drumStep, jointMat);
      }
    }

    // Flared octagonal capital + thick top abacus slab meeting the wooden rafters
    addOctPart(r * 1.25, r * 0.92, 0.26, wall.height - 0.49, drumDarkMat);
    addOctPart(r * 1.38, r * 1.29, 0.36, wall.height - 0.18, trimMat);

    group.add(pGroup);
  };

  const VARIANT_COUNT = 4;
  const variantMatrices: THREE.Matrix4[][] = Array.from({ length: VARIANT_COUNT }, () => []);
  const variantColors: THREE.Color[][] = Array.from({ length: VARIANT_COUNT }, () => []);
  const mortarMatCache = new Map<number, THREE.MeshStandardMaterial>();
  const getMortarMat = (color: number): THREE.MeshStandardMaterial => {
    let mat = mortarMatCache.get(color);
    if (!mat) {
      // Shade the solid mortar backing below the raised stone faces.
      const backing = new THREE.Color(color).multiplyScalar(0.72);
      mat = new THREE.MeshStandardMaterial({
        color: backing,
        roughness: 0.94,
        metalness: 0.02,
      });
      mortarMatCache.set(color, mat);
    }
    return mat;
  };

  // Deterministic PRNG for organic hand-cut dungeon stone masonry
  let brickSeed = 7719;
  const nextBrickRand = (): number => {
    brickSeed = (brickSeed * 1664525 + 1013904223) >>> 0;
    return brickSeed / 4294967296;
  };

  const dummyObj = new THREE.Object3D();
  const addWallStoneBlocks = (wall: WallBlock) => {
    const alongX = wall.width >= wall.depth;
    const span = alongX ? wall.width : wall.depth;
    const thickness = alongX ? wall.depth : wall.width;
    const margin = 0.04;
    const usableSpan = span - margin * 2;
    if (usableSpan < 0.45) return;

    // Overlap the beveled skirts so the broader stone faces are separated by narrow joints.
    const rows = Math.ceil(wall.height / 0.92);
    const rowH = wall.height / rows;
    const overlap = 0.045;
    const baseColor = new THREE.Color(wall.color);
    const baseRotY = alongX ? 0 : Math.PI / 2;

    const pushStone = (
      side: -1 | 1,
      centerAlong: number,
      yCenter: number,
      stoneW: number,
      stoneH: number,
    ) => {
      // Keep neighboring faces close in depth to limit exposed side facets.
      const protrude = 0.055 + nextBrickRand() * 0.045;
      const blockDepth = 0.36;
      const faceOffset = side * (thickness * 0.5 + protrude - blockDepth * 0.5);

      if (alongX) {
        dummyObj.position.set(wall.x + centerAlong, yCenter, wall.z + faceOffset);
      } else {
        dummyObj.position.set(wall.x + faceOffset, yCenter, wall.z + centerAlong);
      }

      dummyObj.scale.set(stoneW, stoneH, blockDepth);
      // Organic hand-stacked rock tilt so every stone catches light differently
      dummyObj.rotation.set(
        (nextBrickRand() - 0.5) * 0.045,
        baseRotY + (nextBrickRand() - 0.5) * 0.045,
        (nextBrickRand() - 0.5) * 0.04,
      );
      dummyObj.updateMatrix();

      const vIdx = Math.floor(nextBrickRand() * VARIANT_COUNT);
      variantMatrices[vIdx].push(dummyObj.matrix.clone());

      // Subtle quarry-stone shade & cool slate variation
      const shade = 0.84 + nextBrickRand() * 0.28;
      const c = baseColor.clone().multiplyScalar(shade);
      c.r = Math.min(1, c.r + (nextBrickRand() - 0.52) * 0.03);
      c.b = Math.min(1, c.b + (nextBrickRand() - 0.42) * 0.05);
      variantColors[vIdx].push(c);
    };

    for (const side of [-1, 1] as const) {
      for (let r = 0; r < rows; r++) {
        const rowBottom = r * rowH;
        const startOffset = r % 2 === 1 ? 0.55 : 0;

        let cursor = -usableSpan * 0.5;
        let col = 0;
        while (cursor < usableSpan * 0.5 - 0.08) {
          const targetW =
            col === 0 && startOffset > 0
              ? startOffset + nextBrickRand() * 0.4
              : 0.78 + nextBrickRand() * 0.95;
          const remaining = usableSpan * 0.5 - cursor;
          const rawW = remaining < 1.0 ? remaining : Math.min(targetW, remaining);
          const stoneW = rawW + overlap;

          if (rawW > 0.25) {
            const centerAlong = cursor + rawW * 0.5;
            const splitDouble = rawW >= 0.7 && nextBrickRand() < 0.42;
            if (splitDouble) {
              const splitRatio = 0.42 + nextBrickRand() * 0.16;
              const lowerH = rowH * splitRatio + overlap;
              const upperH = rowH * (1 - splitRatio) + overlap;
              pushStone(side, centerAlong, rowBottom + rowH * splitRatio * 0.5, stoneW, lowerH);
              pushStone(
                side,
                centerAlong,
                rowBottom + rowH * (splitRatio + (1 - splitRatio) * 0.5),
                stoneW,
                upperH,
              );
            } else {
              const stoneH = rowH + overlap;
              pushStone(side, centerAlong, rowBottom + rowH * 0.5, stoneW, stoneH);
            }
          }

          cursor += rawW;
          col++;
        }
      }
    }
  };

  for (const wall of walls) {
    const isTallPillar =
      wall.height >= 4.0 &&
      wall.width <= 1.6 &&
      wall.depth <= 1.6 &&
      Math.abs(wall.width - wall.depth) < 0.05;

    if (isTallPillar) {
      addSculptedPillar(wall);
      // Tighten collider to match the octagonal shaft apothem (~1.15 m) so orbs/shots don't clip invisible air
      colliders.push(
        makeBoxFromCenter(
          wall.x,
          wall.z,
          wall.width * 0.82,
          wall.depth * 0.82,
          undefined,
          wall.height,
        ),
      );
      continue;
    } else if (wall.height >= 4.0 || wall.stonework) {
      // Dark recessed mortar backing core + real 3D protruding stone blocks
      const coreMesh = new THREE.Mesh(
        new THREE.BoxGeometry(wall.width, wall.height, wall.depth),
        getMortarMat(wall.color),
      );
      coreMesh.position.set(wall.x, wall.height * 0.5, wall.z);
      coreMesh.receiveShadow = true;
      coreMesh.castShadow = true;
      group.add(coreMesh);
      addWallStoneBlocks(wall);
    } else {
      const geo = new THREE.BoxGeometry(wall.width, wall.height, wall.depth);
      const mesh = new THREE.Mesh(geo, getMat(wall.color));
      mesh.position.set(wall.x, wall.height * 0.5, wall.z);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      group.add(mesh);
    }
    colliders.push(makeBoxFromCenter(wall.x, wall.z, wall.width, wall.depth, undefined, wall.height));
  }

  // Render all 4 sculpted dungeon stone variants in 4 InstancedMesh draw calls
  const stoneBlockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.04,
    flatShading: true,
  });
  for (let v = 0; v < VARIANT_COUNT; v++) {
    const mats = variantMatrices[v];
    const cols = variantColors[v];
    if (mats.length === 0) continue;
    const stoneBlockGeo = createDungeonStoneVariant(v + 1);
    const instancedStones = new THREE.InstancedMesh(stoneBlockGeo, stoneBlockMat, mats.length);
    for (let i = 0; i < mats.length; i++) {
      instancedStones.setMatrixAt(i, mats[i]);
      instancedStones.setColorAt(i, cols[i]);
    }
    instancedStones.instanceMatrix.needsUpdate = true;
    if (instancedStones.instanceColor) {
      instancedStones.instanceColor.needsUpdate = true;
    }
    instancedStones.castShadow = true;
    instancedStones.receiveShadow = true;
    group.add(instancedStones);
  }

  // === DOORS ===
  const doors = {
    cisternEntry: new DoorGate({
      id: 'door-cistern',
      x: -5.5,
      z: 8.5,
      width: 3.5,
      depth: 0.5,
      accentColor: 0x4fc3f7,
    }),
    forgeEntry: new DoorGate({
      id: 'door-forge',
      x: 5.5,
      z: 8.5,
      width: 3.5,
      depth: 0.5,
      accentColor: 0xffb703,
    }),
    vault: new DoorGate({
      id: 'door-vault',
      x: 0,
      z: -8.5,
      width: 4.0,
      depth: 0.6,
      color: 0x453b5e,
      accentColor: 0xd4a5ff,
      chamferedTop: true,
    }),
    service: new DoorGate({
      id: 'door-service',
      x: 8.5,
      z: -19.0,
      width: 0.6,
      depth: 3.5,
      color: 0x5c5340,
      accentColor: 0xffd166,
    }),
    exit: new DoorGate({
      id: 'door-exit',
      x: -14.5,
      z: 0,
      width: 0.6,
      depth: 5.0,
      color: 0x3b5246,
      accentColor: 0x74e39a,
    }),
  };

  for (const door of Object.values(doors)) {
    group.add(door.group);
    colliders.push(door.collider);
  }

  // === VAULT GATE SEAL SOCKETS (framed stone medallions visible from Hub) ===
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.82, 1.05), getMat(DARK_STONE));
  lintel.position.set(0, 4.15, -8.5);
  group.add(lintel);

  const medallionMat = getMat(PILLAR_STONE);
  const medallionGeo = new THREE.CylinderGeometry(0.52, 0.63, 0.32, 6).rotateX(Math.PI / 2);
  const blueMedallion = new THREE.Mesh(medallionGeo, medallionMat);
  blueMedallion.position.set(-1.35, 4.12, -7.95);
  const amberMedallion = new THREE.Mesh(medallionGeo, medallionMat);
  amberMedallion.position.set(1.35, 4.12, -7.95);
  group.add(blueMedallion, amberMedallion);

  const blueSocketMat = new THREE.MeshStandardMaterial({
    color: 0x4cc9f0,
    emissive: 0x1d8cf0,
    emissiveIntensity: 0.65,
    flatShading: true,
  });
  const blueSocket = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), blueSocketMat);
  blueSocket.position.set(-1.35, 4.12, -7.75);
  group.add(blueSocket);

  const amberSocketMat = new THREE.MeshStandardMaterial({
    color: 0xffb703,
    emissive: 0xe67e00,
    emissiveIntensity: 0.65,
    flatShading: true,
  });
  const amberSocket = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.48, 0.48), amberSocketMat);
  amberSocket.rotation.z = Math.PI / 4;
  amberSocket.position.set(1.35, 4.12, -7.75);
  group.add(amberSocket);

  // Wing signage crystals above Cistern & Forge entries in Hub
  const cisternSign = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.28, 0),
    new THREE.MeshStandardMaterial({
      color: 0x4fc3f7,
      emissive: 0x1982c4,
      emissiveIntensity: 0.9,
      flatShading: true,
    }),
  );
  cisternSign.position.set(-5.5, 4.1, 7.9);
  group.add(cisternSign);

  const forgeSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.4, 0.4),
    new THREE.MeshStandardMaterial({
      color: 0xffb703,
      emissive: 0xd97706,
      emissiveIntensity: 0.9,
      flatShading: true,
    }),
  );
  forgeSign.rotation.z = Math.PI / 4;
  forgeSign.position.set(5.5, 4.1, 7.9);
  group.add(forgeSign);

  // Subtle colored floor threshold strips at key junctions (Cistern, Forge, Vault Checkpoint)
  const addFloorStrip = (x: number, z: number, w: number, d: number, color: number) => {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.03, d),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.75,
        roughness: 0.4,
      }),
    );
    strip.position.set(x, 0.02, z);
    group.add(strip);
  };
  addFloorStrip(-5.5, 7.6, 3.0, 0.22, 0x4fc3f7); // Blue Cistern entry guide
  addFloorStrip(5.5, 7.6, 3.0, 0.22, 0xffb703); // Amber Forge entry guide
  addFloorStrip(0, -11.5, 3.6, 0.28, 0xc792ff); // Vault Checkpoint threshold line

  // === STORYBOOK PROPS: CISTERN WATER, FORGE EMBERS, CEILING BEAMS & COURTYARD TREES ===
  const basin = CISTERN_BASIN;
  const rimWidth = 0.16;
  const rimInset = 0.012;
  const rimMat = getMat(0x68869e);
  const shortRim = new THREE.BoxGeometry(basin.width - 2 * rimInset, 0.13, rimWidth);
  const longRim = new THREE.BoxGeometry(rimWidth, 0.13, basin.depth - 2 * (rimWidth + rimInset));
  for (const side of [-1, 1]) {
    const end = new THREE.Mesh(shortRim, rimMat);
    end.position.set(basin.x, basin.height - 0.015, basin.z + side * ((basin.depth - rimWidth) / 2 - rimInset));
    end.receiveShadow = true;
    const edge = new THREE.Mesh(longRim, rimMat);
    edge.position.set(basin.x + side * ((basin.width - rimWidth) / 2 - rimInset), basin.height - 0.015, basin.z);
    edge.receiveShadow = true;
    group.add(end, edge);
  }

  // Water sits just above the basin mesh and inside the stone rim.
  const cisternWater = new THREE.Mesh(
    new THREE.PlaneGeometry(basin.width - 2 * rimWidth - rimInset, basin.depth - 2 * rimWidth - rimInset),
    new THREE.MeshStandardMaterial({
      color: 0x3591af,
      emissive: 0x1a759f,
      emissiveIntensity: 0.55,
      roughness: 0.34,
    }),
  );
  cisternWater.rotation.x = -Math.PI / 2;
  cisternWater.position.set(basin.x, basin.height + 0.004, basin.z);
  cisternWater.receiveShadow = true;
  group.add(cisternWater);

  const rippleGeo = new THREE.RingGeometry(0.94, 1.0, 32).rotateX(-Math.PI / 2);
  const cisternRipples = [-0.95, 0.45, 0.95].map((zOffset) => {
    const ripple = new THREE.Mesh(
      rippleGeo,
      new THREE.MeshBasicMaterial({ color: 0x9de8ef, transparent: true, depthWrite: false }),
    );
    ripple.position.set(basin.x, basin.height + 0.012, basin.z + zOffset);
    group.add(ripple);
    return ripple;
  });

  // Glowing amber embers atop the Forge anvil/hearth
  const forgeEmbers = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.45, 0),
    new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xff6b00,
      emissiveIntensity: 1.9,
      flatShading: true,
    }),
  );
  forgeEmbers.position.set(12.0, 1.48, 20.0);
  forgeEmbers.scale.set(1.2, 0.7, 1.2);
  group.add(forgeEmbers);

  const sparkCount = 24;
  const forgeSparks = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.055),
    new THREE.MeshBasicMaterial(),
    sparkCount,
  );
  forgeSparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  forgeSparks.boundingSphere = new THREE.Sphere(new THREE.Vector3(12, 2.5, 20), 2.9);
  const sparkTint = new THREE.Color();
  for (let i = 0; i < sparkCount; i++) {
    sparkTint.setHex(i % 3 === 0 ? 0xffc460 : 0xe77832).multiplyScalar(1.4);
    forgeSparks.setColorAt(i, sparkTint);
  }
  group.add(forgeSparks);

  const sparkTransform = new THREE.Object3D();
  let atmosphereTime = 0;
  const stepAtmosphere = (dt: number) => {
    atmosphereTime += dt;
    for (let i = 0; i < cisternRipples.length; i++) {
      const progress = (atmosphereTime / 3.8 + i / cisternRipples.length) % 1;
      const ripple = cisternRipples[i];
      ripple.scale.set(0.18 + progress * 1.16, 1, 0.18 + progress * 1.02);
      ripple.material.opacity = Math.sin(progress * Math.PI) * 0.38;
    }

    for (let i = 0; i < sparkCount; i++) {
      const progress = (atmosphereTime * (0.32 + (i % 5) * 0.035) + i * 0.618) % 1;
      const angle = i * 2.4 + progress * 1.35;
      const drift = 0.26 + progress * (0.48 + (i % 4) * 0.13);
      sparkTransform.position.set(
        12 + Math.cos(angle) * drift - progress * 0.36,
        1.49 + progress * 2.35,
        20 + Math.sin(angle) * drift,
      );
      sparkTransform.rotation.set(progress * 2.4, angle, i);
      sparkTransform.scale.setScalar(Math.sin(progress * Math.PI) * (0.52 + (i % 4) * 0.16));
      sparkTransform.updateMatrix();
      forgeSparks.setMatrixAt(i, sparkTransform.matrix);
    }
    forgeSparks.instanceMatrix.needsUpdate = true;
  };
  stepAtmosphere(0);

  // Chunky warm honey-oak wooden ceiling rafters + angled diagonal knee braces across Hub and Vault
  const beamMat = new THREE.MeshStandardMaterial({
    color: 0xb57c47,
    map: woodTex.map,
    normalMap: woodTex.normalMap,
    normalScale: new THREE.Vector2(0.2, 0.2),
    roughnessMap: woodTex.roughnessMap,
    roughness: 0.82,
  });
  for (const bz of [-4, 4]) {
    const hubBeamX = new THREE.Mesh(new THREE.BoxGeometry(16, 0.42, 0.46), beamMat);
    hubBeamX.position.set(0, WALL_H - 0.21, bz);
    hubBeamX.castShadow = true;
    hubBeamX.receiveShadow = true;
    group.add(hubBeamX);
  }
  for (const bx of [-4, 4]) {
    const hubBeamZ = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 16), beamMat);
    hubBeamZ.position.set(bx, WALL_H - 0.21, 0);
    hubBeamZ.castShadow = true;
    hubBeamZ.receiveShadow = true;
    group.add(hubBeamZ);
  }
  // Angled diagonal timber knee-braces supporting the Hub rafters from the 4 pillars
  const braceGeo = new THREE.BoxGeometry(0.34, 1.9, 0.36);
  const pillarCoords: [number, number][] = [
    [-4, -4],
    [4, -4],
    [-4, 4],
    [4, 4],
  ];
  for (const [px, pz] of pillarCoords) {
    const inwardX = px < 0 ? 1 : -1;
    const inwardZ = pz < 0 ? 1 : -1;

    const braceX = new THREE.Mesh(braceGeo, beamMat);
    braceX.position.set(px + inwardX * 0.72, WALL_H - 0.94, pz);
    braceX.rotation.z = inwardX * -Math.PI / 4;
    braceX.castShadow = true;
    group.add(braceX);

    const braceZ = new THREE.Mesh(braceGeo, beamMat);
    braceZ.position.set(px, WALL_H - 0.94, pz + inwardZ * 0.72);
    braceZ.rotation.x = inwardZ * Math.PI / 4;
    braceZ.castShadow = true;
    group.add(braceZ);
  }

  // Subtle floor-wall Ambient Occlusion strips around the Hub & Vault perimeters
  const edgeAOMat = new THREE.MeshBasicMaterial({
    map: edgeAOTex,
    transparent: true,
    depthWrite: false,
  });
  const addFloorEdgeAO = (x: number, z: number, len: number, rotY: number) => {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.25), edgeAOMat);
    strip.rotation.order = 'YXZ';
    strip.rotation.x = -Math.PI / 2;
    strip.rotation.y = rotY;
    strip.position.set(x, 0.02, z);
    group.add(strip);
  };
  // Hub perimeter floor AO
  addFloorEdgeAO(0, -7.38, 16, 0);
  addFloorEdgeAO(0, 7.38, 16, Math.PI);
  addFloorEdgeAO(-7.38, 0, 16, Math.PI / 2);
  addFloorEdgeAO(7.38, 0, 16, -Math.PI / 2);
  // Vault perimeter floor AO
  addFloorEdgeAO(0, -25.38, 16, 0);
  addFloorEdgeAO(0, -13.62, 16, Math.PI);
  addFloorEdgeAO(-7.38, -19.5, 13, Math.PI / 2);
  addFloorEdgeAO(7.38, -19.5, 13, -Math.PI / 2);
  for (const bz of [-22, -16]) {
    const vaultBeam = new THREE.Mesh(new THREE.BoxGeometry(16, 0.36, 0.44), beamMat);
    vaultBeam.position.set(0, WALL_H - 0.18, bz);
    group.add(vaultBeam);
  }

  // Stylized warm wall sconces / torches in Hub & Vault
  const sconceMetalMat = new THREE.MeshStandardMaterial({
    color: 0x3b4052,
    roughness: 0.5,
    metalness: 0.6,
  });
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xffe494,
    emissive: 0xff9f1c,
    emissiveIntensity: 1.4,
    flatShading: true,
  });
  const addWallTorch = (x: number, z: number, offsetX: number, offsetZ: number) => {
    const tGroup = new THREE.Group();
    tGroup.position.set(x, 2.55, z);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.16), sconceMetalMat);
    tGroup.add(bracket);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.08, 0.18, 6), sconceMetalMat);
    cup.position.set(offsetX, 0.14, offsetZ);
    tGroup.add(cup);
    const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), flameMat);
    flame.position.set(offsetX, 0.34, offsetZ);
    flame.scale.set(0.85, 1.35, 0.85);
    tGroup.add(flame);
    group.add(tGroup);
  };
  addWallTorch(-6.8, -7.9, 0, 0.16);
  addWallTorch(6.8, -7.9, 0, 0.16);
  addWallTorch(-7.9, -6.4, 0.16, 0);
  addWallTorch(7.9, -6.4, -0.16, 0);
  addWallTorch(-7.9, -19.5, 0.16, 0);
  addWallTorch(7.9, -23.0, -0.16, 0);

  // Stylized low-poly storybook trees & lanterns in the Outdoor Victory Courtyard
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0x4ea86a,
    roughness: 0.8,
    flatShading: true,
  });
  for (const [tx, tz] of [[-17.35, -2.02], [-18.25, 2.04]] as const) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.4, 6), trunkMat);
    trunk.position.set(tx, 0.7, tz);
    const foliage = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.2, 6), leafMat);
    foliage.position.set(tx, 2.2, tz);
    group.add(trunk, foliage);
  }

  // === SEALS ===
  const seals: Record<SealId, SealPedestal> = {
    blue: new SealPedestal('blue', -14.2, 24.0),
    amber: new SealPedestal('amber', 14.2, 24.0),
  };
  group.add(seals.blue.group, seals.amber.group);
  colliders.push(seals.blue.collider, seals.amber.collider);

  // === SERVICE PASSAGE ELEVATED WALKWAY & LANTERNS ===
  const walkwayMat = new THREE.MeshStandardMaterial({
    color: 0x7d6b4e,
    roughness: 0.75,
  });
  const walkwayShelf = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.2, 20.5), walkwayMat);
  walkwayShelf.position.set(15.1, 2.05, -9.5);
  const approachShelf = new THREE.Mesh(new THREE.BoxGeometry(5.75, 0.2, 0.8), walkwayMat);
  approachShelf.position.set(11.825, 2.05, -19);
  const hubShelf = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.2, 0.8), walkwayMat);
  hubShelf.position.set(11.95, 2.05, 0);
  group.add(walkwayShelf, approachShelf, hubShelf);

  const maraRoute = [
    { x: 6.5, z: -19, beacon: { x: 7.2, z: -19, yaw: Math.PI / 2, light: false } },
    { x: 14.9, z: -19, beacon: { x: 13.5, z: -18.65, yaw: 0, light: true } },
    { x: 14.9, z: -12.5, beacon: { x: 13.75, z: -12.5, yaw: 0, light: true } },
    { x: 14.9, z: -6, beacon: { x: 13.3, z: -5.5, yaw: 0, light: true } },
    { x: 14.9, z: 0, beacon: { x: 12.9, z: 0, yaw: -Math.PI / 2, light: true } },
    { x: 9.5, z: 0, beacon: { x: 9.45, z: 0, yaw: -Math.PI / 2, light: false } },
  ];

  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(-0.45, 0.18);
  arrowShape.lineTo(0, -0.37);
  arrowShape.lineTo(0.45, 0.18);
  arrowShape.lineTo(0.31, 0.33);
  arrowShape.lineTo(0, -0.05);
  arrowShape.lineTo(-0.31, 0.33);
  arrowShape.closePath();
  const arrowGeo = new THREE.ShapeGeometry(arrowShape).rotateX(-Math.PI / 2);
  const bulbGeo = new THREE.OctahedronGeometry(0.24);
  const capGeo = new THREE.CylinderGeometry(0.13, 0.19, 0.14, 6);
  const capMat = getMat(0x75604a);

  const serviceLanterns: ServiceLantern[] = maraRoute.map(({ beacon }, routeIndex) => {
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xffa93a,
      emissiveIntensity: 0.14,
      flatShading: true,
    });
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(beacon.x, 3.43, beacon.z);
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.set(beacon.x, 3.69, beacon.z);
    const arrowMat = new THREE.MeshBasicMaterial({
      color: 0xffce70,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const arrow = new THREE.Mesh(arrowGeo, arrowMat);
    arrow.position.set(beacon.x, 0.042, beacon.z);
    arrow.rotation.y = beacon.yaw;
    group.add(bulb, cap, arrow);

    const light = beacon.light ? new THREE.PointLight(0xffc270, 0, 9.5, 1.5) : null;
    if (light) {
      light.position.set(beacon.x, 3.18, beacon.z);
      group.add(light);
    }

    return { routeIndex, light, bulbMat, arrowMat, glow: 0 };
  });

  // === PRINCESS MARA CELL & ESCAPE WALKWAY ROUTE ===
  const mara = new MaraCellAndGuide(
    0,
    -24.2,
    maraRoute,
    serviceLanterns,
  );
  group.add(mara.group);
  colliders.push(mara.collider);

  // === CENTRAL HUB LANTERN (12-ribbed bronze-framed golden octahedron matching demo.jpg) ===
  const chainMat = new THREE.MeshStandardMaterial({
    color: 0x3b3d4a,
    roughness: 0.45,
    metalness: 0.68,
  });
  const lanternBronzeMat = new THREE.MeshStandardMaterial({
    color: 0x8f6632,
    roughness: 0.4,
    metalness: 0.62,
    flatShading: true,
  });

  // Ceiling anchor plate + iron chain links
  const ceilingPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.08, 6), chainMat);
  ceilingPlate.position.set(0, WALL_H - 0.04, 0);
  group.add(ceilingPlate);

  for (let i = 0; i < 4; i++) {
    const link = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.022, 5, 8), chainMat);
    link.position.set(0, WALL_H - 0.16 - i * 0.16, 0);
    link.rotation.y = i % 2 === 0 ? 0 : Math.PI / 2;
    group.add(link);
  }

  const hubLanternGroup = new THREE.Group();
  hubLanternGroup.position.set(0, WALL_H - 1.38, 0);

  const lanternRadius = 0.56;
  const lanternCore = new THREE.Mesh(
    new THREE.OctahedronGeometry(lanternRadius * 0.96, 0),
    new THREE.MeshStandardMaterial({
      color: 0xffd966,
      emissive: 0xff9f24,
      emissiveIntensity: 1.25,
      roughness: 0.25,
      flatShading: true,
    }),
  );
  hubLanternGroup.add(lanternCore);

  // Build 12 crisp 3D bronze frame struts along every edge of the octahedron
  const octVerts = [
    new THREE.Vector3(0, lanternRadius, 0), // 0: top
    new THREE.Vector3(0, -lanternRadius, 0), // 1: bottom
    new THREE.Vector3(lanternRadius, 0, 0), // 2: +X
    new THREE.Vector3(-lanternRadius, 0, 0), // 3: -X
    new THREE.Vector3(0, 0, lanternRadius), // 4: +Z
    new THREE.Vector3(0, 0, -lanternRadius), // 5: -Z
  ];
  const octEdges: [number, number][] = [
    [0, 2], [0, 3], [0, 4], [0, 5], // upper pyramid ribs
    [1, 2], [1, 3], [1, 4], [1, 5], // lower pyramid ribs
    [2, 4], [4, 3], [3, 5], [5, 2], // equator ribs
  ];
  const upVec = new THREE.Vector3(0, 1, 0);
  for (const [aIdx, bIdx] of octEdges) {
    const a = octVerts[aIdx];
    const b = octVerts[bIdx];
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const strut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, len, 5),
      lanternBronzeMat,
    );
    strut.position.addVectors(a, b).multiplyScalar(0.5);
    strut.quaternion.setFromUnitVectors(upVec, dir.normalize());
    hubLanternGroup.add(strut);
  }

  // Top hanging ring & bottom bronze finial
  const topFinial = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 5, 8), lanternBronzeMat);
  topFinial.position.y = lanternRadius + 0.06;
  hubLanternGroup.add(topFinial);

  const botFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), lanternBronzeMat);
  botFinial.position.y = -lanternRadius - 0.02;
  hubLanternGroup.add(botFinial);

  group.add(hubLanternGroup);

  group.add(new THREE.HemisphereLight(0xa6bee8, 0x44485e, 0.83));
  group.add(new THREE.AmbientLight(0x91a8d2, 0.19));

  const addLight = (
    color: number,
    intensity: number,
    dist: number,
    x: number,
    y: number,
    z: number,
    castShadow = false,
  ) => {
    const l = new THREE.PointLight(color, intensity, dist, 1.45);
    l.position.set(x, y, z);
    if (castShadow) {
      l.castShadow = true;
      l.shadow.mapSize.set(1024, 1024);
      l.shadow.bias = -0.002;
      l.shadow.normalBias = 0.04;
      l.shadow.radius = 2.5;
    }
    group.add(l);
  };
  addLight(0xffcd82, 24, 8.5, 0, 3.05, 0, true); // Central lantern
  addLight(0xffb36d, 5.5, 5.2, -6.5, 2.8, -7.2);
  addLight(0xffb36d, 5.5, 5.2, 6.5, 2.8, -7.2);
  addLight(0xb2c7e8, 10, 14, 0, 2.4, 5.4); // Cool fill across the Hub floor and north wall
  addLight(0x9571e3, 4, 4.1, 0, 2.7, -7.25);
  addLight(0x52c7ff, 3, 3.5, -5.5, 2.8, 7.55);
  addLight(0xffb95e, 3, 3.5, 5.5, 2.8, 7.55);
  addLight(0xffe0a3, 13, 8, -11.5, 3.2, 0); // Entrance hall
  addLight(0x88d6f1, 26, 17, -10, 2.8, 20.25); // Cistern
  addLight(0xffb477, 27, 15, 11.6, 2.7, 20); // Forge hearth
  addLight(0xffe0a3, 15, 13, 0, 3.1, 20); // Wing connector
  addLight(0xc792ff, 44, 24, 0, 3.4, -19.5, true); // Vault with soft shadows
  addLight(0xb3dcef, 14, 14, -18.5, 4.0, 0); // Outdoor victory courtyard

  // === BAKED 2D A* NAVGRID (doors excluded so enemies patrol inside rooms cleanly) ===
  const staticWallsOnly = colliders.filter((c) => !c.id?.startsWith('door-'));
  const navGrid = new NavGrid(
    { minX: -22, maxX: 17, minZ: -27, maxZ: 27 },
    staticWallsOnly,
    0.75,
    0.5,
  );

  // === ALL 8 ENEMIES MATCHING GAME_DESIGN.md ===
  const hubZone: EnemyZoneBounds = { minX: -7.6, maxX: 7.6, minZ: -7.6, maxZ: 7.6 };
  const cisternZone: EnemyZoneBounds = { minX: -15.6, maxX: -3.8, minZ: 14.4, maxZ: 25.6 };
  const forgeZone: EnemyZoneBounds = { minX: 3.8, maxX: 15.6, minZ: 14.4, maxZ: 25.6 };
  const vaultZone: EnemyZoneBounds = { minX: -7.5, maxX: 7.5, minZ: -25.4, maxZ: -13.4 };
  const serviceZone: EnemyZoneBounds = { minX: 12.2, maxX: 15.25, minZ: -18.8, maxZ: 1.05 };

  const enemySpecs: LevelEnemySpec[] = [
    // Hub: 1 isolated melee Prowler
    {
      id: 'hub-p1',
      encounterId: 'hub',
      kind: 'prowler',
      x: 2.2,
      z: 0,
      zone: hubZone,
      patrolPoints: [
        { x: 2.2, z: -2.2 },
        { x: 2.2, z: 2.2 },
      ],
    },
    // Cistern: 2 Prowlers around central basin
    {
      id: 'cistern-p1',
      encounterId: 'cistern',
      kind: 'prowler',
      x: -13.6,
      z: 18.9,
      zone: cisternZone,
      sightObstacleHeight: CISTERN_BASIN.height,
      patrolPoints: [
        { x: -13.6, z: 18.9 },
        { x: -13.6, z: 22.3 },
      ],
    },
    {
      id: 'cistern-p2',
      encounterId: 'cistern',
      kind: 'prowler',
      x: -6.15,
      z: 23.5,
      zone: cisternZone,
      sightObstacleHeight: CISTERN_BASIN.height,
      patrolPoints: [
        { x: -6.15, z: 21.65 },
        { x: -6.15, z: 24.1 },
      ],
    },
    // Forge: 1 Spitter + 1 Prowler
    {
      id: 'forge-s1',
      encounterId: 'forge',
      kind: 'spitter',
      x: 13.5,
      z: 24.3,
      zone: forgeZone,
      patrolPoints: [
        { x: 13.5, z: 24.3 },
        { x: 11.0, z: 24.3 },
      ],
    },
    {
      id: 'forge-p1',
      encounterId: 'forge',
      kind: 'prowler',
      x: 5.1,
      z: 23.2,
      zone: forgeZone,
      patrolPoints: [
        { x: 5.1, z: 21.8 },
        { x: 6.8, z: 24.1 },
      ],
    },
    // Vault Guardian
    {
      id: 'vault-guardian',
      encounterId: 'vault',
      kind: 'guardian',
      x: 0,
      z: -19.2,
      zone: vaultZone,
      patrolPoints: [
        { x: -3.2, z: -19.2 },
        { x: 3.2, z: -19.2 },
      ],
    },
    // The service sentry and the Hub guard create two fights along the escape.
    {
      id: 'escape-p1',
      encounterId: 'escape',
      kind: 'prowler',
      x: -5.25,
      z: 1.15,
      spawnOnEscape: true,
      zone: hubZone,
      patrolPoints: [
        { x: -5.25, z: 1.15 },
        { x: -5.25, z: -1.8 },
      ],
    },
    {
      id: 'escape-s1',
      encounterId: 'escape',
      kind: 'spitter',
      x: 13.7,
      z: -5.8,
      spawnOnEscape: true,
      zone: serviceZone,
      patrolPoints: [
        { x: 13.7, z: -5.8 },
        { x: 13.7, z: -3.1 },
      ],
    },
  ];

  const medkitSpawns: MedkitSpawnSpec[] = [
    { x: -14.5, z: 15.6, preVault: true }, // Cistern side alcove
    { x: 14.5, z: 15.6, preVault: true }, // Forge side alcove
    { x: -5.5, z: -14.8, preVault: false }, // Visible from Vault entry
  ];

  return {
    group,
    colliders,
    navGrid,
    spawn: { x: -11.6, z: 0, yaw: -Math.PI / 2 },
    checkpointSpawn: { x: 0, z: -10.5, yaw: 0 },
    vaultThresholdZ: -11.5,
    exitThresholdX: -16.0,
    doors,
    seals,
    vaultSockets: { blueMat: blueSocketMat, amberMat: amberSocketMat },
    mara,
    enemySpecs,
    medkitSpawns,
    stepAtmosphere,
  };
}
