import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Prowler } from '../../src/entities/Enemy';
import { Player } from '../../src/entities/Player';
import { Game } from '../../src/Game';
import { DEFAULT_SETTINGS } from '../../src/game/Settings';
import { NavGrid } from '../../src/physics/navgrid';
import { OrbProjectile } from '../../src/vfx/Effects';

vi.mock('../../src/level/ProceduralTextures', async () => {
  const { Texture } = await import('three');
  return {
    createContactShadowTexture: () => new Texture(),
  };
});

describe('Render pose interpolation', () => {
  it('keeps the scripted camera when a fixed step enters the epilogue', () => {
    const player = new Player(16 / 9, 75);
    const victoryPosition = new THREE.Vector3(-21.1, 1.74, 0.05);
    const victoryTarget = new THREE.Vector3(-16.8, 1.39, 0);
    const game = Object.assign(Object.create(Game.prototype), {
      mode: 'playing',
      accumulator: 0,
      lastTimestamp: 0,
      player,
      settings: DEFAULT_SETTINGS,
      enemies: [],
      orbs: [],
      medkits: [],
      runState: { activatedSeals: new Set(), getObjectiveText: () => '' },
      level: {
        doors: Object.fromEntries(
          ['cisternEntry', 'forgeEntry', 'vault', 'service', 'exit'].map((id) => [id, {}]),
        ),
        seals: { blue: {}, amber: {} },
        mara: { getPosition: () => ({ x: 0, z: 0 }) },
        shadowLights: { hub: {}, vault: {} },
        updateWaterReflections: vi.fn(),
      },
      advanceRunClock: vi.fn(),
      input: {
        consumeLookDelta: () => ({ dx: 0, dy: 0 }),
        readMovementInput: vi.fn(),
      },
      findLookedAtInteractable: () => null,
      ui: { updateHud: vi.fn(), updateMinimap: vi.fn(), isMinimapVisible: () => true },
      renderPipeline: {
        recordFrameDelta: () => false,
        renderFrame: vi.fn(),
      },
    });
    game.stepSimulation = () => {
      game.mode = 'epilogue';
      player.camera.position.copy(victoryPosition);
      player.camera.lookAt(victoryTarget);
    };

    vi.stubGlobal('window', { requestAnimationFrame: vi.fn() });
    try {
      game.loop(20);
    } finally {
      vi.unstubAllGlobals();
    }

    expect(game.renderPipeline.renderFrame).toHaveBeenCalledOnce();
    expect(player.camera.position).toEqual(victoryPosition);
    const expectedDirection = victoryTarget.clone().sub(victoryPosition).normalize();
    expect(
      player.camera.getWorldDirection(new THREE.Vector3()).distanceTo(expectedDirection),
    ).toBeLessThan(1e-10);
  });

  it('interpolates Player camera position between previous and current simulation steps', () => {
    const player = new Player(16 / 9, 75, 0, 0, 0);
    player.step(
      1 / 60,
      { forward: true, backward: false, left: false, right: false, sprint: false, firing: false },
      [],
      { ...DEFAULT_SETTINGS, motionEffects: false, cameraShake: false },
    );

    const endZ = player.z;
    expect(endZ).toBeLessThan(0);

    player.applyRenderInterpolation(0.5, false, false);
    expect(player.camera.position.z).toBeCloseTo(endZ * 0.5, 5);

    player.applyRenderInterpolation(0, false, false);
    expect(player.camera.position.z).toBeCloseTo(0, 5);

    player.applyRenderInterpolation(1.5, false, false);
    expect(player.camera.position.z).toBeCloseTo(endZ, 5);

    // Resetting teleports without interpolating from the old position.
    player.reset(5, -3, Math.PI / 2);
    player.applyRenderInterpolation(0.25, false, false);
    expect(player.camera.position.x).toBeCloseTo(5, 5);
    expect(player.camera.position.z).toBeCloseTo(-3, 5);
  });

  it('interpolates Enemy position and shortest-arc yaw', () => {
    const navGrid = new NavGrid({ minX: -10, maxX: 10, minZ: -10, maxZ: 10 }, [], 1, 0.5);
    const prowler = new Prowler('p1', 0, 0);
    prowler.step({
      dt: 1 / 60,
      playerX: 4,
      playerZ: 0,
      playerAlive: true,
      colliders: [],
      navGrid,
      onMeleeHitPlayer: () => {},
      onSpawnOrb: () => {},
      onProwlerWindup: () => {},
      onProwlerSwing: () => {},
      onSpitterWindup: () => {},
      onSpitterFire: () => {},
      onGuardianCharge: () => {},
    });

    const endX = prowler.x;
    const endYaw = prowler.yaw;
    prowler.applyRenderInterpolation(0.5);
    expect(prowler.group.position.x).toBeCloseTo(endX * 0.5, 5);
    expect(prowler.group.rotation.y).toBeCloseTo(endYaw * 0.5, 5);
  });

  it('interpolates OrbProjectile position smoothly between steps', () => {
    const mesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.2, 0),
      new THREE.MeshStandardMaterial(),
    );
    const orb = new OrbProjectile(mesh, 1, 1.3, 2, 1, 0);
    orb.step(1 / 60, [], 20, 20);
    const endX = orb.x;
    expect(endX).toBeGreaterThan(1);

    orb.applyRenderInterpolation(0.5);
    expect(orb.mesh.position.x).toBeCloseTo(1 + (endX - 1) * 0.5, 5);
    expect(orb.mesh.position.z).toBeCloseTo(2, 5);

    mesh.geometry.dispose();
    mesh.material.dispose();
  });
});
