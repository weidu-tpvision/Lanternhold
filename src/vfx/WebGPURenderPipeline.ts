import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import {
  clamp,
  dot,
  float,
  length,
  mix,
  pass,
  renderOutput,
  screenUV,
  smoothstep,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import { PMREMGenerator, PostProcessing, WebGPURenderer } from 'three/webgpu';
import {
  type ActiveRenderBackend,
  FrameTimeRecorder,
  type FrameTimeStats,
  type RenderProfile,
} from '../game/RenderBenchmark';
import { RoomColorGradeState } from './ColorGradePass';
import { BaseRenderPipeline, type RenderFrameParams } from './RenderPipeline';
import { WEBGPU_LEVEL_EFFECTS } from './WebGPULevelEffects';

interface WebGPUBackendLike {
  isWebGPUBackend?: boolean;
  device?: {
    adapterInfo?: {
      vendor?: string;
      architecture?: string;
      device?: string;
      description?: string;
    };
  };
}

/**
 * WebGPU render pipeline powered by Three.js WebGPURenderer and TSL PostProcessing.
 * Mirrors the WebGL 2 M1–M4 look (4x MSAA, HDR selective bloom, ACES tone mapping,
 * display-referred room color grading, LightProbe GI, and depth-cleared viewmodel overlay).
 */
export class WebGPURenderPipeline extends BaseRenderPipeline {
  public readonly activeBackend: ActiveRenderBackend = 'webgpu';
  public override readonly adapterLabel: string | null;
  public override readonly levelEffects = WEBGPU_LEVEL_EFFECTS;
  public readonly renderer: WebGPURenderer;
  public readonly envTexture: THREE.Texture;

  private readonly envRenderTarget: THREE.RenderTarget;
  private readonly postProcessing: PostProcessing;
  private readonly colorGradeState?: RoomColorGradeState;
  private readonly uShadowTint?: ReturnType<typeof uniform<THREE.Color>>;
  private readonly uHighlightTint?: ReturnType<typeof uniform<THREE.Color>>;
  private readonly uContrast?: ReturnType<typeof uniform<number>>;
  private readonly uSaturation?: ReturnType<typeof uniform<number>>;
  private readonly uVignette?: ReturnType<typeof uniform<number>>;
  private readonly gpuFrameSamples?: FrameTimeRecorder;
  private timestampPending = false;
  private disposed = false;

  private constructor(
    canvas: HTMLCanvasElement,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    profile: RenderProfile,
    enableBenchmark: boolean,
    renderer: WebGPURenderer,
    envRenderTarget: THREE.RenderTarget,
    adapterLabel: string | null,
  ) {
    super(canvas, scene, profile, enableBenchmark, null);
    this.adapterLabel = adapterLabel;
    this.renderer = renderer;
    this.envRenderTarget = envRenderTarget;
    this.envTexture = envRenderTarget.texture;
    scene.environment = this.envTexture;
    scene.environmentIntensity = 0.16;

    if (enableBenchmark) {
      this.gpuFrameSamples = new FrameTimeRecorder(0, 1200);
      this.renderer.info.autoReset = false;
    }

    // WebGPU standard guarantees MSAA sampleCount of 1 (none) or 4.
    const msaaSamples = profile.msaaSamples >= 2 ? 4 : 0;
    const scenePass = pass(scene, camera, {
      type: THREE.HalfFloatType,
      samples: msaaSamples,
    });
    const sceneColor = scenePass.getTextureNode('output');

    const hdrColor =
      profile.bloomScale > 0 ? sceneColor.add(bloom(sceneColor, 0.22, 0.42, 1.08)) : sceneColor;

    // Apply renderer ACESFilmicToneMapping + sRGB encoding before display-referred color grading.
    const displayColor = renderOutput(hdrColor);

    this.postProcessing = new PostProcessing(this.renderer);
    this.postProcessing.outputColorTransform = false;

    if (profile.colorGrade) {
      this.colorGradeState = new RoomColorGradeState();
      this.uShadowTint = uniform(this.colorGradeState.shadowTint.clone());
      this.uHighlightTint = uniform(this.colorGradeState.highlightTint.clone());
      this.uContrast = uniform(this.colorGradeState.contrast);
      this.uSaturation = uniform(this.colorGradeState.saturation);
      this.uVignette = uniform(this.colorGradeState.vignette);

      const lumaWeights = vec3(0.2126, 0.7152, 0.0722);
      const baseRgb = displayColor.rgb;
      const luma = dot(baseRgb, lumaWeights);
      const highlightMix = smoothstep(float(0.18), float(0.85), luma);
      const gradeTint = mix(this.uShadowTint, this.uHighlightTint, highlightMix);
      const tinted = baseRgb.mul(gradeTint);

      const contrasted = tinted.sub(0.5).mul(this.uContrast).add(0.5);
      const gradedLuma = dot(contrasted, lumaWeights);
      const saturated = mix(vec3(gradedLuma), contrasted, this.uSaturation);

      const dist = length(screenUV.sub(0.5));
      const vig = float(1.0).sub(smoothstep(float(0.42), float(0.92), dist).mul(this.uVignette));
      const finalRgb = clamp(saturated.mul(vig), 0.0, 1.0);

      this.postProcessing.outputNode = vec4(finalRgb, displayColor.a);
    } else {
      this.postProcessing.outputNode = displayColor;
    }
  }

  public static async create(
    canvas: HTMLCanvasElement,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    profile: RenderProfile,
    enableBenchmark: boolean,
    adapterLabel: string | null = null,
  ): Promise<WebGPURenderPipeline> {
    const pixelRatio = profile.pixelRatio ?? Math.min(window.devicePixelRatio, 2);
    const msaaSamples = profile.msaaSamples >= 2 ? 4 : 0;

    const renderer = new WebGPURenderer({
      canvas,
      antialias: msaaSamples > 0,
      samples: msaaSamples,
      powerPreference: 'high-performance',
      trackTimestamp: enableBenchmark,
    });

    await renderer.init();

    // Ensure Three.js initialized a real WebGPU backend rather than silently falling back internally.
    const backend = renderer.backend as unknown as WebGPUBackendLike | undefined;
    if (!backend?.isWebGPUBackend) {
      renderer.dispose();
      throw new Error('WebGPURenderer did not initialize with a WebGPU backend');
    }

    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;

    const pmrem = new PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    pmrem.dispose();

    return new WebGPURenderPipeline(
      canvas,
      scene,
      camera,
      profile,
      enableBenchmark,
      renderer,
      envRenderTarget,
      adapterLabel,
    );
  }

  public override setSize(width: number, height: number): void {
    this.renderer.setSize(width, height);
  }

  protected override getGpuInfo(): { vendor: string; renderer: string } {
    const backend = this.renderer.backend as unknown as WebGPUBackendLike | undefined;
    const info = backend?.device?.adapterInfo;
    const vendor = info?.vendor || 'WebGPU';
    const rendererName =
      info?.description || info?.device || info?.architecture || 'WebGPU Adapter';
    return { vendor, renderer: rendererName };
  }

  protected override getRenderInfo(): {
    calls: number;
    triangles: number;
    lines: number;
    points: number;
  } {
    return {
      calls: this.renderer.info.render.drawCalls,
      triangles: this.renderer.info.render.triangles,
      lines: this.renderer.info.render.lines,
      points: this.renderer.info.render.points,
    };
  }

  protected override getGpuFrameTimeStats(): FrameTimeStats | null {
    const stats = this.gpuFrameSamples?.getStats();
    return stats && stats.sampleCount > 0 ? stats : null;
  }

  protected override resetGpuTimer(): void {
    this.gpuFrameSamples?.reset();
  }

  protected override updateColorGrade(x: number, z: number, dt: number, snap: boolean): void {
    if (!this.colorGradeState) return;
    this.colorGradeState.update(x, z, dt, snap);
    this.uShadowTint?.value.copy(this.colorGradeState.shadowTint);
    this.uHighlightTint?.value.copy(this.colorGradeState.highlightTint);
    if (this.uContrast) this.uContrast.value = this.colorGradeState.contrast;
    if (this.uSaturation) this.uSaturation.value = this.colorGradeState.saturation;
    if (this.uVignette) this.uVignette.value = this.colorGradeState.vignette;
  }

  protected override renderPassFrame(params: RenderFrameParams): void {
    const { viewmodelScene, viewmodelCamera, renderViewmodel, measuring } = params;
    if (this.frameTimeRecorder) this.renderer.info.reset();

    this.postProcessing.render();

    if (renderViewmodel) {
      const prevAutoClear = this.renderer.autoClear;
      const prevAutoClearColor = this.renderer.autoClearColor;
      const prevAutoClearDepth = this.renderer.autoClearDepth;
      this.renderer.autoClear = true;
      this.renderer.autoClearColor = false;
      this.renderer.autoClearDepth = true;
      this.renderer.render(viewmodelScene, viewmodelCamera);
      this.renderer.autoClear = prevAutoClear;
      this.renderer.autoClearColor = prevAutoClearColor;
      this.renderer.autoClearDepth = prevAutoClearDepth;
    }

    if (this.gpuFrameSamples && measuring && !this.timestampPending) {
      this.timestampPending = true;
      void this.renderer
        .resolveTimestampsAsync(THREE.TimestampQuery.RENDER)
        .then((ms) => {
          if (!this.disposed && typeof ms === 'number' && ms > 0) {
            this.gpuFrameSamples?.record(ms);
          }
        })
        .catch(() => {
          // Timestamp queries may be unavailable on some adapters/drivers.
        })
        .finally(() => {
          this.timestampPending = false;
        });
    }
  }

  protected override disposeBackend(): void {
    this.disposed = true;
    this.envRenderTarget.dispose();
    this.postProcessing.dispose();
    this.gpuFrameSamples?.reset();
    this.renderer.dispose();
  }
}
