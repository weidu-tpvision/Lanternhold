import * as THREE from 'three';
import {
  abs,
  clamp,
  color,
  cos,
  dot,
  float,
  length,
  normalize,
  normalView,
  positionView,
  positionWorld,
  pow,
  reflector,
  sin,
  smoothstep,
  uniform,
  uv,
} from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { VolumetricShaftHandle, VolumetricShaftSpec } from './VolumetricLight';

export interface LevelEffectsFactory {
  createVolumetricLightShaft: (spec: VolumetricShaftSpec) => VolumetricShaftHandle<THREE.Material>;
  createCisternReflector: (width: number, depth: number, tintHex: number) => THREE.Mesh;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const TWO_PI = Math.PI * 2;

/**
 * TSL equivalent of Lanternhold's procedural volumetric light-shaft cone for WebGPURenderer.
 * Matches the GLSL Fresnel edge falloff, source/tail vertical fade, camera-proximity dissolve,
 * Tyndall streaks, and world-space dust drift.
 */
export function createWebGPUVolumetricLightShaft(
  spec: VolumetricShaftSpec,
): VolumetricShaftHandle<MeshBasicNodeMaterial> {
  const fromVec = new THREE.Vector3(spec.from[0], spec.from[1], spec.from[2]);
  const toVec = new THREE.Vector3(spec.to[0], spec.to[1], spec.to[2]);
  const axis = new THREE.Vector3().subVectors(fromVec, toVec);
  const height = Math.max(0.05, axis.length());

  const geometry = new THREE.CylinderGeometry(spec.fromRadius, spec.toRadius, height, 24, 1, true);

  const uTime = uniform(0);
  const uIntensityScale = uniform(1.0);
  const uOpacity = float(spec.opacity);
  const uEdgePower = float(spec.edgePower ?? 2.1);
  const uFalloffPower = float(spec.falloffPower ?? 1.45);
  const uPulseSpeed = float(spec.pulseSpeed ?? 1.1);
  const uPhase = float(spec.phase ?? 0);
  const uDriftDir = float(spec.driftDirection ?? -1);

  const vUv = uv();
  const viewDist = length(positionView);
  const viewDir = normalize(positionView.negate());
  const ndotv = abs(dot(normalize(normalView), viewDir));
  const edgeFade = pow(clamp(ndotv, 0.0, 1.0), uEdgePower);

  const sourceFade = float(1.0).sub(smoothstep(float(0.9), float(1.0), vUv.y));
  const tailFade = pow(smoothstep(float(0.0), float(0.96), vUv.y), uFalloffPower);
  const verticalFade = sourceFade.mul(tailFade);

  const cameraFade = smoothstep(float(0.9), float(2.8), viewDist);

  const angle = vUv.x.mul(TWO_PI);
  const streaks = float(0.72)
    .add(sin(angle.mul(6.0).add(uTime.mul(0.22)).add(uPhase)).mul(0.18))
    .add(sin(angle.mul(11.0).sub(uTime.mul(0.17)).add(uPhase.mul(1.7))).mul(0.1));

  const driftY = positionWorld.y.sub(uTime.mul(0.22).mul(uDriftDir));
  const dust = float(0.9)
    .add(sin(positionWorld.x.mul(1.9).add(driftY.mul(2.1)).add(uPhase)).mul(0.06))
    .add(cos(positionWorld.z.mul(2.3).sub(driftY.mul(1.7)).add(uTime.mul(0.35))).mul(0.04));

  const pulse = float(0.95).add(sin(uTime.mul(uPulseSpeed).add(uPhase)).mul(0.05));

  const alpha = uOpacity
    .mul(uIntensityScale)
    .mul(edgeFade)
    .mul(verticalFade)
    .mul(cameraFade)
    .mul(streaks)
    .mul(dust)
    .mul(pulse);

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    fog: false,
  });
  material.colorNode = color(spec.color);
  material.opacityNode = alpha;

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.addVectors(fromVec, toVec).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP_AXIS, axis.normalize());
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 2;

  return {
    mesh,
    material,
    setTime: (timeSeconds: number) => {
      uTime.value = timeSeconds;
    },
    setIntensityScale: (scale: number) => {
      uIntensityScale.value = Math.max(0, scale);
    },
  };
}

/**
 * TSL planar reflector mesh for the Cistern water basin under WebGPURenderer.
 */
export function createWebGPUCisternReflector(
  width: number,
  depth: number,
  tintHex: number,
): THREE.Mesh {
  const reflection = reflector({
    resolution: 0.5,
    bounces: false,
  });
  const material = new MeshBasicNodeMaterial();
  material.colorNode = reflection.mul(color(tintHex));

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
  // Child target automatically inherits mesh's world position and -PI/2 X rotation.
  mesh.add(reflection.target);
  return mesh;
}

export const WEBGPU_LEVEL_EFFECTS: LevelEffectsFactory = {
  createVolumetricLightShaft: createWebGPUVolumetricLightShaft,
  createCisternReflector: createWebGPUCisternReflector,
};
