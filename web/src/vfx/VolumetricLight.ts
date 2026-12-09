import * as THREE from 'three';

export interface VolumetricShaftSpec {
  /** Top (source) world position of the light beam. */
  from: readonly [number, number, number];
  /** Bottom (target) world position of the light beam. */
  to: readonly [number, number, number];
  /** Radius at the `from` end. */
  fromRadius: number;
  /** Radius at the `to` end. */
  toRadius: number;
  /** Linear-friendly tint color (kept below bloom threshold so shafts stay soft). */
  color: number;
  /** Peak additive opacity before edge, vertical, and camera-proximity fades. */
  opacity: number;
  /** Exponent for Fresnel silhouette softness (higher = narrower, softer core). */
  edgePower?: number;
  /** Exponent for vertical falloff from `from` toward `to`. */
  falloffPower?: number;
  /** Subtle ambient pulse speed in rad/s. */
  pulseSpeed?: number;
  /** Phase offset so multiple shafts do not pulse in lockstep. */
  phase?: number;
  /** Vertical drift direction of the subtle dust/ray animation (+1 rises, -1 falls). */
  driftDirection?: number;
}

export interface VolumetricShaftHandle<TMaterial extends THREE.Material = THREE.ShaderMaterial> {
  mesh: THREE.Mesh<THREE.CylinderGeometry, TMaterial>;
  material: TMaterial;
  setTime: (timeSeconds: number) => void;
  setIntensityScale: (scale: number) => void;
}

const VOLUMETRIC_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  varying float vViewDist;

  void main() {
    vUv = uv;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vec4 mvPosition = viewMatrix * worldPosition;
    vViewDist = length(mvPosition.xyz);
    vViewDir = normalize(-mvPosition.xyz);
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const VOLUMETRIC_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uIntensityScale;
  uniform float uEdgePower;
  uniform float uFalloffPower;
  uniform float uTime;
  uniform float uPulseSpeed;
  uniform float uPhase;
  uniform float uDriftDir;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  varying float vViewDist;

  const float TWO_PI = 6.28318530718;

  void main() {
    // Soft Fresnel edge falloff removes hard cone silhouettes.
    float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
    float edgeFade = pow(clamp(ndotv, 0.0, 1.0), uEdgePower);

    // Smooth entry near the source (vUv.y = 1) and progressive attenuation toward vUv.y = 0.
    float sourceFade = 1.0 - smoothstep(0.90, 1.0, vUv.y);
    float tailFade = pow(smoothstep(0.0, 0.96, vUv.y), uFalloffPower);
    float verticalFade = sourceFade * tailFade;

    // Dissolve smoothly when the player walks into the beam so aim & enemies stay clear.
    float cameraFade = smoothstep(0.9, 2.8, vViewDist);

    // Distinct Tyndall ray streaks around the cone circumference.
    float angle = vUv.x * TWO_PI;
    float streaks = 0.72
      + 0.18 * sin(angle * 6.0 + uTime * 0.22 + uPhase)
      + 0.10 * sin(angle * 11.0 - uTime * 0.17 + uPhase * 1.7);

    // Gentle drifting dust modulation in world space.
    float driftY = vWorldPos.y - uTime * 0.22 * uDriftDir;
    float dust = 0.90
      + 0.06 * sin(vWorldPos.x * 1.9 + driftY * 2.1 + uPhase)
      + 0.04 * cos(vWorldPos.z * 2.3 - driftY * 1.7 + uTime * 0.35);

    float pulse = 0.95 + 0.05 * sin(uTime * uPulseSpeed + uPhase);

    float alpha = uOpacity * uIntensityScale * edgeFade * verticalFade * cameraFade * streaks * dust * pulse;
    if (alpha <= 0.001) discard;

    // AdditiveBlending uses SRC_ALPHA * rgb + ONE * dst, so output un-premultiplied color.
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const UP_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * Builds a single lightweight volumetric light-shaft cone oriented from `spec.from` to `spec.to`.
 */
export function createVolumetricLightShaft(spec: VolumetricShaftSpec): VolumetricShaftHandle {
  const fromVec = new THREE.Vector3(spec.from[0], spec.from[1], spec.from[2]);
  const toVec = new THREE.Vector3(spec.to[0], spec.to[1], spec.to[2]);
  const axis = new THREE.Vector3().subVectors(fromVec, toVec);
  const height = Math.max(0.05, axis.length());

  const geometry = new THREE.CylinderGeometry(spec.fromRadius, spec.toRadius, height, 24, 1, true);

  const material = new THREE.ShaderMaterial({
    vertexShader: VOLUMETRIC_VERTEX_SHADER,
    fragmentShader: VOLUMETRIC_FRAGMENT_SHADER,
    uniforms: {
      uColor: { value: new THREE.Color(spec.color) },
      uOpacity: { value: spec.opacity },
      uIntensityScale: { value: 1.0 },
      uEdgePower: { value: spec.edgePower ?? 2.1 },
      uFalloffPower: { value: spec.falloffPower ?? 1.45 },
      uTime: { value: 0 },
      uPulseSpeed: { value: spec.pulseSpeed ?? 1.1 },
      uPhase: { value: spec.phase ?? 0 },
      uDriftDir: { value: spec.driftDirection ?? -1 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    fog: false,
  });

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
      material.uniforms.uTime.value = timeSeconds;
    },
    setIntensityScale: (scale: number) => {
      material.uniforms.uIntensityScale.value = Math.max(0, scale);
    },
  };
}
