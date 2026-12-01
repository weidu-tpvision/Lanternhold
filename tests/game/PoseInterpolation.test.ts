import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Prowler } from '../../src/entities/Enemy';
import { Player } from '../../src/entities/Player';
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
