import * as THREE from 'three';
import { VAULT_GUARDIAN } from '../config/balance';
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

export interface WallBlock {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  color: number;
}

export interface LevelEnemySpec {
  id: string;
  encounterId: EncounterId;
  kind: 'prowler' | 'spitter';
  x: number;
  z: number;
  maxHealth?: number;
  scale?: number;
  stars?: number;
  /** Escape enemies are pre-registered in RunState but spawned when Mara is freed */
  spawnOnEscape?: boolean;
  zone?: EnemyZoneBounds;
  patrolPoints?: Vec2XZ[];
}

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
}

export function buildLanternholdLevel(): LanternholdLevelData {
  const group = new THREE.Group();
  const colliders: BoxCollider2D[] = [];

  const WALL_H = 4.6;
  const HUB_STONE = 0x5c6070;
  const DARK_STONE = 0x454957;
  const PILLAR_STONE = 0x73778a;
  const CISTERN_WALL = 0x3b6e8c;
  const FORGE_WALL = 0x8c523b;
  const VAULT_WALL = 0x544a6b;
  const SERVICE_WALL = 0x5c5749;

  // Floor covering full fortress + outdoor courtyard
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(52, 62),
    new THREE.MeshStandardMaterial({ color: 0x3d414d, roughness: 0.9, metalness: 0.05 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(-2, 0, 0);
  group.add(floor);

  // Bright outdoor victory courtyard grass/stone beyond the Exit Gate (x < -14.5)
  const courtyard = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 6),
    new THREE.MeshStandardMaterial({ color: 0x4d7c59, roughness: 0.85 }),
  );
  courtyard.rotation.x = -Math.PI / 2;
  courtyard.position.set(-18.5, 0.015, 0);
  group.add(courtyard);

  // Subtle decorative flagstones for speed sense
  const tileMat = new THREE.MeshStandardMaterial({
    color: 0x4b5060,
    roughness: 0.85,
  });
  const tileGeo = new THREE.BoxGeometry(1.7, 0.03, 1.7);
  for (let gx = -16; gx <= 16; gx += 3) {
    for (let gz = -24; gz <= 24; gz += 3) {
      if ((Math.abs(gx) + Math.abs(gz)) % 6 === 0) {
        const tile = new THREE.Mesh(tileGeo, tileMat);
        tile.position.set(gx, 0.01, gz);
        group.add(tile);
      }
    }
  }

  // Ceiling over indoor fortress (stops at x = -14.5 so outdoor courtyard opens to sky!)
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 58),
    new THREE.MeshStandardMaterial({ color: 0x2b2e3a, roughness: 0.95 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(2.5, WALL_H, 0);
  group.add(ceiling);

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
    { x: -15.5, z: -3.0, width: 13, depth: 1, height: WALL_H, color: DARK_STONE },
    { x: -15.5, z: 3.0, width: 13, depth: 1, height: WALL_H, color: DARK_STONE },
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
    // Low central Blue Cistern Basin (0.9 m high: circle around and shoot over)
    { x: -10.0, z: 20.0, width: 3.0, depth: 3.0, height: 0.9, color: 0x2c82b5 },

    // === AMBER FORGE WING (South-East, x: 3.5..16, z: 14..26) ===
    { x: 3.125, z: 13.5, width: 1.25, depth: 1, height: WALL_H, color: FORGE_WALL },
    { x: 12.125, z: 13.5, width: 9.75, depth: 1, height: WALL_H, color: FORGE_WALL },
    { x: 9.75, z: 26.5, width: 14.5, depth: 1, height: WALL_H, color: FORGE_WALL },
    { x: 16.5, z: 20, width: 1, depth: 12, height: WALL_H, color: FORGE_WALL },
    // West wall with 3.5 m Wing Connector opening (z: 18.25..21.75)
    { x: 3.0, z: 16.125, width: 1, depth: 4.25, height: WALL_H, color: FORGE_WALL },
    { x: 3.0, z: 23.875, width: 1, depth: 4.25, height: WALL_H, color: FORGE_WALL },
    // Forge cover pillars for dodging Spitter orbs
    { x: 7.5, z: 17.4, width: 1.4, depth: 1.4, height: WALL_H, color: 0x6b5349 },
    { x: 7.5, z: 22.6, width: 1.4, depth: 1.4, height: WALL_H, color: 0x6b5349 },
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

    // === SERVICE PASSAGE (East loop from Vault back to Hub — non-overlapping segments) ===
    { x: 12.75, z: -21.25, width: 7.5, depth: 1, height: WALL_H, color: SERVICE_WALL },
    { x: 10.0, z: -16.75, width: 2, depth: 1, height: WALL_H, color: SERVICE_WALL },
    { x: 11.5, z: -9.5, width: 1, depth: 15.5, height: WALL_H, color: SERVICE_WALL },
    { x: 16.0, z: -9.5, width: 1, depth: 22.5, height: WALL_H, color: SERVICE_WALL },
    { x: 10.0, z: -2.25, width: 2, depth: 1, height: WALL_H, color: SERVICE_WALL },
    { x: 12.75, z: 2.25, width: 7.5, depth: 1, height: WALL_H, color: SERVICE_WALL },
  ];

  const materialCache = new Map<number, THREE.MeshStandardMaterial>();
  const getMat = (color: number): THREE.MeshStandardMaterial => {
    let mat = materialCache.get(color);
    if (!mat) {
      // BoxGeometry already has exact flat vertex normals; avoid flatShading dFdx/dFdy grazing artifacts
      mat = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.84,
        metalness: 0.06,
      });
      materialCache.set(color, mat);
    }
    return mat;
  };

  for (const wall of walls) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(wall.width, wall.height, wall.depth),
      getMat(wall.color),
    );
    mesh.position.set(wall.x, wall.height * 0.5, wall.z);
    group.add(mesh);
    colliders.push(makeBoxFromCenter(wall.x, wall.z, wall.width, wall.depth, undefined, wall.height));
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

  // === VAULT GATE SEAL SOCKETS (visible from Hub) ===
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.7, 0.9), getMat(DARK_STONE));
  lintel.position.set(0, 4.1, -8.5);
  group.add(lintel);

  const blueSocketMat = new THREE.MeshStandardMaterial({
    color: 0x4cc9f0,
    emissive: 0x1d70a2,
    emissiveIntensity: 0.2,
    flatShading: true,
  });
  const blueSocket = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), blueSocketMat);
  blueSocket.position.set(-1.1, 4.1, -8.0);
  group.add(blueSocket);

  const amberSocketMat = new THREE.MeshStandardMaterial({
    color: 0xffb703,
    emissive: 0xb85d19,
    emissiveIntensity: 0.2,
    flatShading: true,
  });
  const amberSocket = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), amberSocketMat);
  amberSocket.rotation.z = Math.PI / 4;
  amberSocket.position.set(1.1, 4.1, -8.0);
  group.add(amberSocket);

  // Wing signage crystals above Cistern & Forge entries in Hub
  const cisternSign = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.28, 0),
    new THREE.MeshStandardMaterial({
      color: 0x4fc3f7,
      emissive: 0x1982c4,
      emissiveIntensity: 1.5,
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
      emissiveIntensity: 1.5,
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
  // Shimmering water surface atop the Blue Cistern basin
  const cisternWater = new THREE.Mesh(
    new THREE.BoxGeometry(2.55, 0.08, 2.55),
    new THREE.MeshStandardMaterial({
      color: 0x56cfe1,
      emissive: 0x1a759f,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    }),
  );
  cisternWater.position.set(-10.0, 0.92, 20.0);
  group.add(cisternWater);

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

  // Chunky wooden ceiling rafters across Hub and Vault
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x3b322c, roughness: 0.88 });
  for (const bz of [-4, 0, 4]) {
    const hubBeam = new THREE.Mesh(new THREE.BoxGeometry(16, 0.28, 0.42), beamMat);
    hubBeam.position.set(0, WALL_H - 0.14, bz);
    group.add(hubBeam);
  }
  for (const bz of [-22, -16]) {
    const vaultBeam = new THREE.Mesh(new THREE.BoxGeometry(16, 0.28, 0.42), beamMat);
    vaultBeam.position.set(0, WALL_H - 0.14, bz);
    group.add(vaultBeam);
  }

  // Stylized low-poly storybook trees & lanterns in the Outdoor Victory Courtyard
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0x4ea86a,
    roughness: 0.8,
    flatShading: true,
  });
  for (const [tx, tz] of [[-20.8, -1.9], [-20.8, 1.9]] as const) {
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
  group.add(walkwayShelf);

  const serviceLanternPositions: Vec2XZ[] = [
    { x: 13.75, z: -19.0 },
    { x: 13.75, z: -12.5 },
    { x: 13.75, z: -5.5 },
    { x: 10.5, z: 0 },
  ];
  const serviceLanterns: ServiceLantern[] = [];
  for (const pos of serviceLanternPositions) {
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xffa93a,
      emissiveIntensity: 0.2,
      flatShading: true,
    });
    const bulb = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), bulbMat);
    bulb.position.set(pos.x, 3.6, pos.z);
    group.add(bulb);

    const light = new THREE.PointLight(0xffbe5c, 0, 12, 1.5);
    light.position.set(pos.x, 3.4, pos.z);
    group.add(light);

    serviceLanterns.push({ x: pos.x, z: pos.z, light, bulbMat, lit: false });
  }

  // === PRINCESS MARA CELL & ESCAPE WALKWAY ROUTE ===
  const mara = new MaraCellAndGuide(
    0,
    -24.2,
    [
      { x: 6.5, z: -19.0 },
      { x: 14.9, z: -19.0 },
      { x: 14.9, z: 0 },
      { x: 9.5, z: 0 },
    ],
    serviceLanterns,
  );
  group.add(mara.group);
  colliders.push(mara.collider);

  // === CENTRAL HUB LANTERN & LANDMARK LIGHTING ===
  const hubChain = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 6), getMat(DARK_STONE));
  hubChain.position.set(0, WALL_H - 0.6, 0);
  group.add(hubChain);

  const hubLantern = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.48, 0),
    new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xffa93a,
      emissiveIntensity: 1.9,
      flatShading: true,
    }),
  );
  hubLantern.position.set(0, WALL_H - 1.45, 0);
  group.add(hubLantern);

  group.add(new THREE.HemisphereLight(0xdce8ff, 0x3b3340, 0.72));
  group.add(new THREE.AmbientLight(0xd8e0f0, 0.32));

  const addLight = (color: number, intensity: number, dist: number, x: number, y: number, z: number) => {
    const l = new THREE.PointLight(color, intensity, dist, 1.4);
    l.position.set(x, y, z);
    group.add(l);
  };
  addLight(0xffb85c, 30, 22, 0, 3.1, 0); // Hub
  addLight(0xffe0a3, 14, 14, -11.5, 3.2, 0); // Entrance hall
  addLight(0x4fc3f7, 26, 20, -10, 3.3, 20); // Cistern
  addLight(0xff8c42, 26, 20, 10, 3.3, 20); // Forge
  addLight(0xffe0a3, 12, 12, 0, 3.1, 20); // Wing connector
  addLight(0xc792ff, 26, 20, 0, 3.4, -19.5); // Vault
  addLight(0xa8ffcf, 28, 18, -18.5, 4.0, 0); // Outdoor victory courtyard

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
      x: -13.2,
      z: 18.0,
      zone: cisternZone,
      patrolPoints: [
        { x: -13.5, z: 16.5 },
        { x: -13.5, z: 23.0 },
      ],
    },
    {
      id: 'cistern-p2',
      encounterId: 'cistern',
      kind: 'prowler',
      x: -6.8,
      z: 23.2,
      zone: cisternZone,
      patrolPoints: [
        { x: -6.5, z: 23.5 },
        { x: -12.5, z: 23.5 },
      ],
    },
    // Forge: 1 Spitter + 1 Prowler
    {
      id: 'forge-s1',
      encounterId: 'forge',
      kind: 'spitter',
      x: 13.6,
      z: 20.0,
      zone: forgeZone,
      patrolPoints: [
        { x: 14.0, z: 17.5 },
        { x: 14.0, z: 22.5 },
      ],
    },
    {
      id: 'forge-p1',
      encounterId: 'forge',
      kind: 'prowler',
      x: 9.8,
      z: 23.5,
      zone: forgeZone,
      patrolPoints: [
        { x: 9.8, z: 24.0 },
        { x: 5.5, z: 24.0 },
      ],
    },
    // Vault: Larger Vault Guardian Prowler (125 HP, 3 stars)
    {
      id: 'vault-guardian',
      encounterId: 'vault',
      kind: 'prowler',
      x: 0,
      z: -19.2,
      maxHealth: VAULT_GUARDIAN.maxHealth,
      scale: VAULT_GUARDIAN.scale,
      stars: VAULT_GUARDIAN.stars,
      zone: vaultZone,
      patrolPoints: [
        { x: -3.2, z: -19.2 },
        { x: 3.2, z: -19.2 },
      ],
    },
    // Escape: 1 Prowler + 1 Spitter spawned in Hub once Mara is freed
    {
      id: 'escape-p1',
      encounterId: 'escape',
      kind: 'prowler',
      x: -1.5,
      z: -4.2,
      spawnOnEscape: true,
      zone: hubZone,
      patrolPoints: [
        { x: 0, z: -2.0 },
        { x: 0, z: 2.0 },
      ],
    },
    {
      id: 'escape-s1',
      encounterId: 'escape',
      kind: 'spitter',
      x: -5.6,
      z: 2.4,
      spawnOnEscape: true,
      zone: hubZone,
      patrolPoints: [
        { x: -5.8, z: -1.8 },
        { x: -5.8, z: 2.4 },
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
  };
}
