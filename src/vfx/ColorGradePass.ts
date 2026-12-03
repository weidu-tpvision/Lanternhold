import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { getRoomZoneAt, type RoomZoneId } from '../level/RoomZones';

export interface RoomGradeConfig {
  shadowTint: number;
  highlightTint: number;
  contrast: number;
  saturation: number;
  vignette: number;
}

export const ROOM_GRADE_CONFIGS: Record<RoomZoneId, RoomGradeConfig> = {
  hub: {
    shadowTint: 0xdfe7ff,
    highlightTint: 0xfff5e2,
    contrast: 1.03,
    saturation: 1.04,
    vignette: 0.13,
  },
  cistern: {
    shadowTint: 0xd6f0ff,
    highlightTint: 0xeafaff,
    contrast: 1.04,
    saturation: 1.05,
    vignette: 0.15,
  },
  forge: {
    shadowTint: 0xffdfc8,
    highlightTint: 0xffe8c6,
    contrast: 1.05,
    saturation: 1.06,
    vignette: 0.15,
  },
  vault: {
    shadowTint: 0xe6dcff,
    highlightTint: 0xf7ecff,
    contrast: 1.04,
    saturation: 1.05,
    vignette: 0.16,
  },
  courtyard: {
    shadowTint: 0xe6f2ff,
    highlightTint: 0xfffdf2,
    contrast: 1.02,
    saturation: 1.06,
    vignette: 0.08,
  },
};

// Keep the encoded RGB components for the display-referred shader uniforms.
export function setDisplayTint(color: THREE.Color, hex: number): THREE.Color {
  return color.setHex(hex, THREE.LinearSRGBColorSpace);
}

/**
 * Backend-agnostic room color-grading state shared by the WebGL ShaderPass and WebGPU TSL node.
 */
export class RoomColorGradeState {
  public readonly shadowTint = setDisplayTint(new THREE.Color(), ROOM_GRADE_CONFIGS.hub.shadowTint);
  public readonly highlightTint = setDisplayTint(
    new THREE.Color(),
    ROOM_GRADE_CONFIGS.hub.highlightTint,
  );
  public contrast = ROOM_GRADE_CONFIGS.hub.contrast;
  public saturation = ROOM_GRADE_CONFIGS.hub.saturation;
  public vignette = ROOM_GRADE_CONFIGS.hub.vignette;

  private readonly targetShadow = new THREE.Color();
  private readonly targetHighlight = new THREE.Color();
  private currentZone: RoomZoneId = 'hub';

  public get zone(): RoomZoneId {
    return this.currentZone;
  }

  public update(x: number, z: number, dt: number, snap = false): void {
    const targetZone = getRoomZoneAt(x, z);
    this.currentZone = targetZone;
    const cfg = ROOM_GRADE_CONFIGS[targetZone];
    const blend = snap ? 1 : 1 - Math.exp(-Math.max(0, dt) * 4.0);

    setDisplayTint(this.targetShadow, cfg.shadowTint);
    setDisplayTint(this.targetHighlight, cfg.highlightTint);

    this.shadowTint.lerp(this.targetShadow, blend);
    this.highlightTint.lerp(this.targetHighlight, blend);
    this.contrast += (cfg.contrast - this.contrast) * blend;
    this.saturation += (cfg.saturation - this.saturation) * blend;
    this.vignette += (cfg.vignette - this.vignette) * blend;
  }
}

export const COLOR_GRADE_SHADER = {
  name: 'LanternholdColorGradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uShadowTint: { value: setDisplayTint(new THREE.Color(), ROOM_GRADE_CONFIGS.hub.shadowTint) },
    uHighlightTint: {
      value: setDisplayTint(new THREE.Color(), ROOM_GRADE_CONFIGS.hub.highlightTint),
    },
    uContrast: { value: ROOM_GRADE_CONFIGS.hub.contrast },
    uSaturation: { value: ROOM_GRADE_CONFIGS.hub.saturation },
    uVignette: { value: ROOM_GRADE_CONFIGS.hub.vignette },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;

    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      // Display-referred sRGB split-tone tinting (runs after OutputPass ACES + sRGB encoding).
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float highlightMix = smoothstep(0.18, 0.85, luma);
      vec3 gradeTint = mix(uShadowTint, uHighlightTint, highlightMix);
      col *= gradeTint;

      // Subtle contrast & saturation polish around perceptual midpoint.
      col = (col - 0.5) * uContrast + 0.5;
      float gradedLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(gradedLuma), col, uSaturation);

      // Gentle radial vignette framing dungeon corridors without obscuring HUD/aim.
      vec2 centered = vUv - 0.5;
      float dist = length(centered);
      float vig = 1.0 - smoothstep(0.42, 0.92, dist) * uVignette;
      col *= vig;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), texel.a);
    }
  `,
};

/**
 * Post-OutputPass filmic color grading pass that smoothly blends room-specific
 * split-tone palettes, contrast, saturation, and vignette as the player explores Lanternhold.
 */
export class RoomColorGradePass extends ShaderPass {
  private readonly state = new RoomColorGradeState();

  constructor() {
    super(COLOR_GRADE_SHADER);
  }

  public get zone(): RoomZoneId {
    return this.state.zone;
  }

  public update(x: number, z: number, dt: number, snap = false): void {
    this.state.update(x, z, dt, snap);
    (this.uniforms.uShadowTint.value as THREE.Color).copy(this.state.shadowTint);
    (this.uniforms.uHighlightTint.value as THREE.Color).copy(this.state.highlightTint);
    this.uniforms.uContrast.value = this.state.contrast;
    this.uniforms.uSaturation.value = this.state.saturation;
    this.uniforms.uVignette.value = this.state.vignette;
  }
}
