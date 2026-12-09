import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RoomIndirectLight } from '../../src/level/RoomIndirectLight';
import { getRoomZoneAt } from '../../src/level/RoomZones';
import {
  COLOR_GRADE_SHADER,
  RoomColorGradePass,
  RoomColorGradeState,
} from '../../src/vfx/ColorGradePass';

describe('RoomZones, RoomIndirectLight, and RoomColorGradePass', () => {
  it('classifies all five Lanternhold lighting zones accurately', () => {
    expect(getRoomZoneAt(0, 0)).toBe('hub');
    expect(getRoomZoneAt(-10, 20)).toBe('cistern');
    expect(getRoomZoneAt(-15, 20)).toBe('cistern');
    expect(getRoomZoneAt(12, 20)).toBe('forge');
    expect(getRoomZoneAt(0, -19.5)).toBe('vault');
    expect(getRoomZoneAt(-18, 0)).toBe('courtyard');
    expect(getRoomZoneAt(-18, 2.4)).toBe('courtyard');
    // Service corridor east of Vault remains neutral hub lighting.
    expect(getRoomZoneAt(10, -19)).toBe('hub');
  });

  it('smoothly blends and snaps LightProbe SH coefficients between rooms', () => {
    const gi = new RoomIndirectLight(0.28);
    expect(gi.probe.intensity).toBeCloseTo(0.28);
    const hubDC = gi.probe.sh.coefficients[0].clone();

    // Smooth blend toward Cistern moves SH coefficients partway on a small dt.
    gi.update(-10, 20, 0.1, false);
    expect(gi.zone).toBe('cistern');
    expect(gi.probe.sh.coefficients[0].equals(hubDC)).toBe(false);

    // Snapping to Vault immediately converges.
    gi.update(0, -19.5, 0, true);
    expect(gi.zone).toBe('vault');
    const vaultDC = gi.probe.sh.coefficients[0].clone();
    gi.update(0, -19.5, 0.5, false);
    expect(gi.probe.sh.coefficients[0].distanceTo(vaultDC)).toBeLessThan(1e-6);

    gi.probe.dispose();
  });

  it('blends and snaps RoomColorGradePass uniforms and uses valid GLSL smoothstep ordering', () => {
    const pass = new RoomColorGradePass();
    const hubVignette = pass.uniforms.uVignette.value as number;

    pass.update(-18, 0, 0, true);
    expect(pass.zone).toBe('courtyard');
    expect(pass.uniforms.uVignette.value as number).toBeLessThan(hubVignette);
    // Verify all constant-edge smoothstep calls obey GLSL's edge0 < edge1 requirement.
    const matches = COLOR_GRADE_SHADER.fragmentShader.matchAll(
      /smoothstep\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,/g,
    );
    let count = 0;
    for (const m of matches) {
      count++;
      expect(Number(m[1])).toBeLessThan(Number(m[2]));
    }
    expect(count).toBeGreaterThanOrEqual(2);

    pass.dispose();
  });

  it('passes display-encoded RGB tint multipliers to the shader', () => {
    const pass = new RoomColorGradePass();
    const shadow = pass.uniforms.uShadowTint.value as THREE.Color;
    const highlight = pass.uniforms.uHighlightTint.value as THREE.Color;

    expect(shadow.toArray()).toEqual([223 / 255, 231 / 255, 1]);
    expect(highlight.toArray()).toEqual([1, 245 / 255, 226 / 255]);

    pass.update(12, 20, 0, true);
    expect(shadow.toArray()).toEqual([1, 223 / 255, 200 / 255]);
    expect(highlight.toArray()).toEqual([1, 232 / 255, 198 / 255]);

    pass.dispose();
  });

  it('keeps RoomColorGradeState in sync across zones for both WebGL and WebGPU pipelines', () => {
    const state = new RoomColorGradeState();
    expect(state.zone).toBe('hub');
    state.update(0, -19.5, 0, true);
    expect(state.zone).toBe('vault');
    expect(state.vignette).toBeCloseTo(0.16);
    state.update(-18, 0, 0.1, false);
    expect(state.zone).toBe('courtyard');
    expect(state.vignette).toBeLessThan(0.16);
  });
});
