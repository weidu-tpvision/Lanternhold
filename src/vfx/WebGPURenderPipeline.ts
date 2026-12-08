import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import BloomNode from 'three/examples/jsm/tsl/display/BloomNode.js';
import {
  cameraViewMatrix,
  clamp,
  dot,
  float,
  getShIrradianceAt,
  length,
  lightPosition,
  max,
  mix,
  nodeObject,
  normalView,
  pass,
  reference,
  renderGroup,
  renderOutput,
  screenUV,
  shadowPositionWorld,
  smoothstep,
  texture,
  transformedNormalWorld,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import {
  LightProbeNode,
  type Node,
  type NodeBuilder,
  PMREMGenerator,
  PointLightNode,
  PostProcessing,
  WebGPURenderer,
} from 'three/webgpu';
import {
  type ActiveRenderBackend,
  FrameTimeRecorder,
  type FrameTimeStats,
  getWebGPURenderProfile,
  type RenderProfile,
} from '../game/RenderBenchmark';
import { RoomColorGradeState } from './ColorGradePass';
import { BaseRenderPipeline, type RenderFrameParams } from './RenderPipeline';
import { WEBGPU_LEVEL_EFFECTS } from './WebGPULevelEffects';

interface WebGPUBackendLike {
  isWebGPUBackend?: boolean;
  device?: GPUDevice;
}

class ScaledBloomNode extends BloomNode {
  constructor(
    input: Node,
    private readonly scale: number,
  ) {
    super(input, 0.22, 0.42, 1.08);
  }

  override setSize(width: number, height: number): void {
    super.setSize(Math.max(32, width * this.scale), Math.max(32, height * this.scale));
  }
}

class FragmentLightProbeNode extends LightProbeNode {
  override setup(builder: NodeBuilder): void {
    // r174's normalWorld is a vertex varying. A flat normal uses fragment derivatives.
    const worldNormal = normalView.transformDirection(cameraViewMatrix);
    const irradiance = builder.getContext().irradiance as ReturnType<typeof vec3>;
    irradiance.addAssign(getShIrradianceAt(worldNormal, this.lightProbe));
  }
}

interface ShadowNodeBuilderLike extends NodeBuilder {
  createRenderTarget(width: number, height: number): THREE.RenderTarget;
}

interface PointShadowNodeLike {
  light: THREE.PointLight;
  shadow: Omit<THREE.PointLightShadow, 'map'> & {
    filterNode?: unknown;
    map: THREE.RenderTarget | null;
  };
  shadowMap: THREE.RenderTarget | null;
  setupShadow: (builder: ShadowNodeBuilderLike) => unknown;
  setupShadowCoord: (builder: ShadowNodeBuilderLike, shadowPosition: unknown) => unknown;
  getShadowFilterFn: (type: THREE.ShadowMapType | null) => unknown;
  setupShadowFilter: (
    builder: ShadowNodeBuilderLike,
    inputs: {
      filterFn: unknown;
      shadowTexture: THREE.Texture;
      depthTexture: THREE.DepthTexture;
      shadowCoord: unknown;
      shadow: PointShadowNodeLike['shadow'];
    },
  ) => ReturnType<typeof float>;
}

class OpaquePointLightNode extends PointLightNode {
  override setupShadowNode() {
    const pointShadowNode = super.setupShadowNode();
    // r174's ShadowNode.setupShadow() samples shadowMap.texture with shadowCoord.xy, which is a
    // 3D world-space offset for PointLight (not a 2D atlas UV), and its clear pass leaves unwritten
    // color texels at alpha = 0, erasing point-light shadows. Use the depth-compare result directly.
    const shadowNodeImpl = pointShadowNode as unknown as PointShadowNodeLike;
    shadowNodeImpl.setupShadow = function (
      this: PointShadowNodeLike,
      builder: ShadowNodeBuilderLike,
    ) {
      const { renderer } = builder;
      const { light, shadow } = this;

      const depthTexture = new THREE.DepthTexture(shadow.mapSize.width, shadow.mapSize.height);
      depthTexture.compareFunction = THREE.LessCompare;

      const shadowMap = builder.createRenderTarget(shadow.mapSize.width, shadow.mapSize.height);
      shadowMap.depthTexture = depthTexture;

      shadow.camera.updateProjectionMatrix();

      const shadowIntensity = (
        reference('intensity', 'float', shadow) as unknown as {
          setGroup: (group: typeof renderGroup) => ReturnType<typeof float>;
        }
      ).setGroup(renderGroup);
      const normalBias = (
        reference('normalBias', 'float', shadow) as unknown as {
          setGroup: (group: typeof renderGroup) => ReturnType<typeof float>;
        }
      ).setGroup(renderGroup);

      const shadowPosition = shadowPositionWorld
        .add(transformedNormalWorld.mul(normalBias))
        .sub(lightPosition(light));
      const shadowCoord = this.setupShadowCoord(builder, shadowPosition);
      const filterFn = shadow.filterNode || this.getShadowFilterFn(renderer.shadowMap.type) || null;
      if (filterFn === null) {
        throw new Error('THREE.WebGPURenderer: Shadow map type not supported yet.');
      }

      const shadowNode = this.setupShadowFilter(builder, {
        filterFn,
        shadowTexture: shadowMap.texture,
        depthTexture,
        shadowCoord,
        shadow,
      });

      this.shadowMap = shadowMap;
      this.shadow.map = shadowMap;

      return mix(float(1), shadowNode, shadowIntensity).toVar();
    };
    return pointShadowNode;
  }
}

/**
 * WebGPU render pipeline powered by Three.js WebGPURenderer and TSL PostProcessing.
 * Mirrors the WebGL 2 M1–M4 look (4x MSAA, HDR selective bloom, ACES tone mapping,
 * display-referred room color grading, LightProbe GI, and a separate viewmodel layer).
 */
export class WebGPURenderPipeline extends BaseRenderPipeline {
  public readonly activeBackend: ActiveRenderBackend = 'webgpu';
  public override readonly adapterLabel: string | null;
  public override readonly levelEffects = WEBGPU_LEVEL_EFFECTS;
  public readonly renderer: WebGPURenderer;
  public readonly envTexture: THREE.Texture;

  private readonly envRenderTarget: THREE.RenderTarget;
  private readonly scenePass: ReturnType<typeof pass>;
  private readonly bloomPass?: ScaledBloomNode;
  private readonly viewmodelTarget: THREE.RenderTarget;
  private readonly uShowViewmodel = uniform(0);
  private readonly drawingSize = new THREE.Vector2();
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
    private readonly device: GPUDevice,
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

    this.scenePass = pass(scene, camera, {
      type: THREE.HalfFloatType,
      samples: profile.msaaSamples,
    });
    const sceneColor = this.scenePass.getTextureNode('output');
    let hdrColor = sceneColor.rgb;
    if (profile.bloomScale > 0) {
      const bloomPass = nodeObject(new ScaledBloomNode(sceneColor, profile.bloomScale));
      this.bloomPass = bloomPass;
      hdrColor = hdrColor.add(bloomPass.rgb);
    }

    // Apply renderer ACESFilmicToneMapping + sRGB encoding before display-referred color grading.
    const displayColor = renderOutput(vec4(hdrColor, 1));
    let worldRgb = displayColor.rgb;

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
      worldRgb = clamp(saturated.mul(vig), 0.0, 1.0);
    }

    this.viewmodelTarget = new THREE.RenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: profile.msaaSamples,
    });
    const weapon = texture(this.viewmodelTarget.texture);
    // The target accumulates premultiplied linear color. Tone map straight color before blending.
    const weaponDisplay = renderOutput(vec4(weapon.rgb.div(max(weapon.a, 0.0001)), weapon.a));
    this.postProcessing.outputNode = vec4(
      mix(worldRgb, weaponDisplay.rgb, weapon.a.mul(this.uShowViewmodel)),
      1,
    );
    this.resizeViewmodelTarget();
  }

  public static async create(
    canvas: HTMLCanvasElement,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    requestedProfile: RenderProfile,
    enableBenchmark: boolean,
    adapterLabel: string | null = null,
  ): Promise<WebGPURenderPipeline> {
    const profile = getWebGPURenderProfile(requestedProfile);
    const pixelRatio = profile.pixelRatio ?? Math.min(window.devicePixelRatio, 2);

    const renderer = new WebGPURenderer({
      canvas,
      antialias: profile.msaaSamples > 0,
      samples: profile.msaaSamples,
      powerPreference: 'high-performance',
      trackTimestamp: enableBenchmark,
    });

    await renderer.init();

    // Ensure Three.js initialized a real WebGPU backend rather than silently falling back internally.
    const backend = renderer.backend as unknown as WebGPUBackendLike | undefined;
    if (!backend?.isWebGPUBackend || !backend.device) {
      renderer.dispose();
      throw new Error('WebGPURenderer did not initialize with a WebGPU backend');
    }

    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.setClearColor(0x000000, 0);
    renderer.library.lightNodes.delete(THREE.LightProbe);
    renderer.library.addLight(FragmentLightProbeNode, THREE.LightProbe);
    renderer.library.lightNodes.delete(THREE.PointLight);
    renderer.library.addLight(OpaquePointLightNode, THREE.PointLight);

    const pmrem = new PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    let envRenderTarget: THREE.RenderTarget | undefined;
    try {
      try {
        envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
      } finally {
        roomEnv.dispose();
        pmrem.dispose();
      }
      return new WebGPURenderPipeline(
        canvas,
        scene,
        camera,
        profile,
        enableBenchmark,
        renderer,
        backend.device,
        envRenderTarget,
        adapterLabel,
      );
    } catch (error) {
      envRenderTarget?.dispose();
      renderer.dispose();
      throw error;
    }
  }

  public override setSize(width: number, height: number): void {
    this.renderer.setSize(width, height);
    this.resizeViewmodelTarget();
  }

  private resizeViewmodelTarget(): void {
    this.renderer.getDrawingBufferSize(this.drawingSize);
    this.viewmodelTarget.setSize(Math.max(1, this.drawingSize.x), Math.max(1, this.drawingSize.y));
  }

  public async validateFrame(params: RenderFrameParams): Promise<void> {
    this.device.pushErrorScope('validation');
    let validationError: GPUError | null;
    try {
      this.renderFrame(params);
    } finally {
      validationError = await this.device.popErrorScope();
    }
    if (validationError) throw new Error(validationError.message);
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

    this.uShowViewmodel.value = renderViewmodel ? 1 : 0;
    if (renderViewmodel) {
      this.renderer.setRenderTarget(this.viewmodelTarget);
      try {
        this.renderer.render(viewmodelScene, viewmodelCamera);
      } finally {
        this.renderer.setRenderTarget(null);
      }
    }
    this.postProcessing.render();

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
    this.scenePass.dispose();
    this.bloomPass?.dispose();
    this.viewmodelTarget.dispose();
    this.postProcessing.dispose();
    this.gpuFrameSamples?.reset();
    this.renderer.dispose();
  }
}
