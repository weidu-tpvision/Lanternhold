import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createVolumetricLightShaft } from '../../src/vfx/VolumetricLight';
import {
  createWebGPUCisternReflector,
  createWebGPUVolumetricLightShaft,
} from '../../src/vfx/WebGPULevelEffects';

describe('createVolumetricLightShaft', () => {
  it('positions and configures a non-shadowing additive cone from source to target', () => {
    const shaft = createVolumetricLightShaft({
      from: [0, 3.2, 0],
      to: [0, 0.2, 0],
      fromRadius: 0.45,
      toRadius: 2.6,
      color: 0xffcf78,
      opacity: 0.2,
    });

    expect(shaft.mesh.position.x).toBeCloseTo(0);
    expect(shaft.mesh.position.y).toBeCloseTo(1.7);
    expect(shaft.mesh.position.z).toBeCloseTo(0);
    expect(shaft.mesh.castShadow).toBe(false);
    expect(shaft.mesh.receiveShadow).toBe(false);
    expect(shaft.material.transparent).toBe(true);
    expect(shaft.material.depthWrite).toBe(false);
    expect(shaft.material.blending).toBe(THREE.AdditiveBlending);
    expect(shaft.material.side).toBe(THREE.FrontSide);

    shaft.setTime(4.25);
    expect(shaft.material.uniforms.uTime.value).toBeCloseTo(4.25);

    shaft.setIntensityScale(0.5);
    expect(shaft.material.uniforms.uIntensityScale.value).toBeCloseTo(0.5);

    shaft.setIntensityScale(-2);
    expect(shaft.material.uniforms.uIntensityScale.value).toBe(0);

    shaft.mesh.geometry.dispose();
    shaft.material.dispose();
  });

  it('orients angled and upward shafts along the from->to axis', () => {
    const upward = createVolumetricLightShaft({
      from: [12, 1.5, 20],
      to: [12, 4.5, 20],
      fromRadius: 0.5,
      toRadius: 1.9,
      color: 0xff9b48,
      opacity: 0.18,
    });

    // Local +Y (cone top, vUv.y = 1) should map to the `from` direction (downward in world Y).
    const localUpInWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(upward.mesh.quaternion);
    expect(localUpInWorld.y).toBeCloseTo(-1);

    upward.mesh.geometry.dispose();
    upward.material.dispose();
  });

  it('builds a TSL volumetric shaft and Cistern reflector for WebGPU without errors', () => {
    const shaft = createWebGPUVolumetricLightShaft({
      from: [0, 3.2, 0],
      to: [0, 0.2, 0],
      fromRadius: 0.45,
      toRadius: 2.6,
      color: 0xffcf78,
      opacity: 0.2,
    });

    expect(shaft.mesh.position.y).toBeCloseTo(1.7);
    expect(shaft.material.transparent).toBe(true);
    expect(shaft.material.depthWrite).toBe(false);
    expect(shaft.material.blending).toBe(THREE.AdditiveBlending);
    expect(() => shaft.setTime(2.5)).not.toThrow();
    expect(() => shaft.setIntensityScale(0.75)).not.toThrow();

    shaft.mesh.geometry.dispose();
    shaft.material.dispose();

    const reflectorMesh = createWebGPUCisternReflector(4, 3, 0x7cb8cc);
    expect(reflectorMesh.children.length).toBe(1);
    reflectorMesh.geometry.dispose();
    (reflectorMesh.material as THREE.Material).dispose();
  });
});
