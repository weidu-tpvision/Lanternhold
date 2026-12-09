import { describe, expect, it } from 'vitest';
import { computeEffectiveFov, Player, REFERENCE_ASPECT } from '../../src/entities/Player';
import { DEFAULT_SETTINGS } from '../../src/game/Settings';

function horizontalFovDeg(verticalFovDeg: number, aspect: number): number {
  const halfRad = ((verticalFovDeg * Math.PI) / 180) * 0.5;
  return (2 * Math.atan(Math.tan(halfRad) * aspect) * 180) / Math.PI;
}

describe('Dynamic aspect-aware FOV scaling', () => {
  it('keeps configured vertical FOV unchanged at 16:9 and narrower aspects', () => {
    expect(computeEffectiveFov(78, 16 / 9)).toBeCloseTo(78, 6);
    expect(computeEffectiveFov(78, 16 / 10)).toBeCloseTo(78, 6);
    expect(computeEffectiveFov(78, 4 / 3)).toBeCloseTo(78, 6);
  });

  it('preserves 16:9 horizontal FOV on 21:9 ultrawide screens (3440x1440)', () => {
    const ultrawideAspect = 3440 / 1440;
    const baseFov = 78;
    const effectiveFov = computeEffectiveFov(baseFov, ultrawideAspect);

    expect(effectiveFov).toBeLessThan(baseFov);
    expect(effectiveFov).toBeCloseTo(62.15, 2);

    const refHfov = horizontalFovDeg(baseFov, REFERENCE_ASPECT);
    const ultrawideHfov = horizontalFovDeg(effectiveFov, ultrawideAspect);
    expect(ultrawideHfov).toBeCloseTo(refHfov, 4);
  });

  it('updates both world and viewmodel cameras dynamically on resize and FOV setting changes', () => {
    const player = new Player(16 / 9, 78, 0, 0, 0);
    expect(player.camera.fov).toBeCloseTo(78, 5);
    expect(player.viewmodelCamera.fov).toBeCloseTo(78, 5);

    const ultrawideAspect = 3440 / 1440;
    player.setAspect(ultrawideAspect);
    const expectedUltrawide78 = computeEffectiveFov(78, ultrawideAspect);
    expect(player.camera.fov).toBeCloseTo(expectedUltrawide78, 5);
    expect(player.viewmodelCamera.fov).toBeCloseTo(expectedUltrawide78, 5);

    player.applySettings({ ...DEFAULT_SETTINGS, fov: 85 });
    const expectedUltrawide85 = computeEffectiveFov(85, ultrawideAspect);
    expect(player.camera.fov).toBeCloseTo(expectedUltrawide85, 5);
    expect(player.viewmodelCamera.fov).toBeCloseTo(expectedUltrawide85, 5);

    // Resizing back to 16:9 restores the exact configured FOV
    player.setAspect(16 / 9);
    expect(player.camera.fov).toBeCloseTo(85, 5);
    expect(player.viewmodelCamera.fov).toBeCloseTo(85, 5);
  });

  it('clamps extreme aspect ratios to a safe minimum vertical FOV', () => {
    expect(computeEffectiveFov(78, 10)).toBeGreaterThanOrEqual(30);
  });
});
