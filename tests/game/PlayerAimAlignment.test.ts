import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Player } from '../../src/entities/Player';

describe('Player rifle viewmodel aim alignment', () => {
  it('aligns the barrel axis to intersect the crosshair ray at combat convergence distance', () => {
    const player = new Player(16 / 9, 75, 0, 0, 0);
    player.viewmodelScene.updateMatrixWorld(true);

    const weaponGroup = player.viewmodelScene.children.find(
      (child): child is THREE.Group => child instanceof THREE.Group,
    );
    expect(weaponGroup).toBeDefined();

    // Local barrel points along -Z at y = 0.025.
    const barrelRear = new THREE.Vector3(0, 0.025, -0.2).applyMatrix4(weaponGroup!.matrixWorld);
    const barrelTip = new THREE.Vector3(0, 0.025, -0.52).applyMatrix4(weaponGroup!.matrixWorld);
    const barrelDir = barrelTip.clone().sub(barrelRear).normalize();

    // Project barrel ray to z = -4.5m (where crosshair ray is (0, 0, -4.5)).
    const t = (-4.5 - barrelTip.z) / barrelDir.z;
    expect(t).toBeGreaterThan(0);
    const pointAtConvergence = barrelTip.clone().addScaledVector(barrelDir, t);

    expect(Math.abs(pointAtConvergence.x)).toBeLessThan(0.005);
    expect(Math.abs(pointAtConvergence.y)).toBeLessThan(0.005);
  });
});
