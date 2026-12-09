import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  type ActiveRenderBackend,
  FrameTimeRecorder,
  type FrameTimeStats,
  RenderGpuTimer,
  type RenderProfile,
  type RequestedRenderBackend,
} from '../game/RenderBenchmark';
import type { LanternholdLevelData } from '../level/LanternholdLevel';
import { RoomIndirectLight } from '../level/RoomIndirectLight';
import type { ScreenMode } from '../ui/HudAndMenus';
import { RoomColorGradePass } from './ColorGradePass';
import type { LevelEffectsFactory } from './WebGPULevelEffects';

class ScaledBloomPass extends UnrealBloomPass {
  constructor(private readonly scale: number) {
    super(new THREE.Vector2(1, 1), 0.22, 0.42, 1.08);
  }

  override setSize(width: number, height: number): void {
    super.setSize(Math.max(32, width * this.scale), Math.max(32, height * this.scale));
  }
}

export interface LanternholdBenchReport {
  backend: {
    requested: RequestedRenderBackend;
    active: ActiveRenderBackend;
    fallbackReason: string | null;
  };
  profile: RenderProfile;
  viewport: { width: number; height: number; pixelRatio: number };
  gpu: { vendor: string; renderer: string };
  renderInfo: { calls: number; triangles: number; lines: number; points: number };
  frameTime: FrameTimeStats;
  gpuFrameTime: FrameTimeStats | null;
  shadowRefreshes: { hub: number; vault: number };
  mode: ScreenMode;
}

export interface LanternholdBenchHandle {
  getReport: () => LanternholdBenchReport;
  resetFrameTime: () => void;
  pauseFrames: () => void;
  stepFrame: (timestamp: number, render?: boolean) => void;
  resumeFrames: () => void;
  enterVaultBenchmark: () => void;
}

type BenchmarkControls = Pick<
  LanternholdBenchHandle,
  'enterVaultBenchmark' | 'pauseFrames' | 'stepFrame' | 'resumeFrames'
>;

declare global {
  interface Window {
    __lanternholdBench?: LanternholdBenchHandle;
  }
}

export interface RenderFrameParams {
  camera: THREE.PerspectiveCamera;
  viewmodelScene: THREE.Scene;
  viewmodelCamera: THREE.PerspectiveCamera;
  level: LanternholdLevelData;
  playerX: number;
  playerZ: number;
  dt: number;
  renderViewmodel: boolean;
  measuring: boolean;
}

export interface RenderPipeline {
  readonly activeBackend: ActiveRenderBackend;
  readonly adapterLabel: string | null;
  readonly fallbackReason: string | null;
  readonly canvas: HTMLCanvasElement;
  readonly envTexture: THREE.Texture;
  readonly profile: RenderProfile;
  readonly levelEffects?: LevelEffectsFactory;
  validateFrame?(params: RenderFrameParams): Promise<void>;
  installBenchmarkHandle(getMode: () => ScreenMode, controls: BenchmarkControls): void;
  setSize(width: number, height: number): void;
  clearDirtyShadows(): void;
  updateAtmosphere(x: number, z: number, dt: number, snap?: boolean): void;
  invalidateShadowsAt(
    shadowLights: LanternholdLevelData['shadowLights'],
    x: number,
    z: number,
    radius: number,
  ): void;
  invalidateDoorShadow(
    shadowLights: LanternholdLevelData['shadowLights'],
    door: LanternholdLevelData['doors']['vault'],
  ): void;
  recordFrameDelta(rawDeltaMs: number): boolean;
  renderFrame(params: RenderFrameParams): void;
  dispose(): void;
}

/**
 * Shared render pipeline logic (on-demand shadow culling, room GI probe, frame-time recording,
 * and benchmark reporting) extended by both WebGLRenderPipeline and WebGPURenderPipeline.
 */
export const AUTO_MAX_RENDER_HEIGHT = 1080;

export function computeEffectivePixelRatio(
  cssHeight: number,
  explicitPixelRatio?: number | null,
): number {
  if (explicitPixelRatio != null) return explicitPixelRatio;
  const rawDpr = Math.min(window.devicePixelRatio || 1, 2);
  const maxDprFor1080p = cssHeight > 0 ? AUTO_MAX_RENDER_HEIGHT / cssHeight : rawDpr;
  return Math.max(0.5, Math.min(rawDpr, maxDprFor1080p));
}

export abstract class BaseRenderPipeline implements RenderPipeline {
  public abstract readonly activeBackend: ActiveRenderBackend;
  public abstract readonly envTexture: THREE.Texture;
  public readonly adapterLabel: string | null = null;
  public readonly levelEffects?: LevelEffectsFactory;
  public readonly fallbackReason: string | null;
  public readonly canvas: HTMLCanvasElement;

  protected readonly indirectLight?: RoomIndirectLight;
  protected readonly frameTimeRecorder?: FrameTimeRecorder;
  protected readonly shadowRefreshes = { hub: 0, vault: 0 };
  protected pixelRatio: number;

  private readonly dirtyShadowLights = new Set<THREE.PointLight>();
  private readonly shadowFrustum = new THREE.Frustum();
  private readonly shadowViewProjection = new THREE.Matrix4();
  private readonly shadowInfluence = new THREE.Sphere();

  constructor(
    canvas: HTMLCanvasElement,
    scene: THREE.Scene,
    public readonly profile: RenderProfile,
    enableBenchmark: boolean,
    fallbackReason: string | null = null,
  ) {
    this.canvas = canvas;
    this.fallbackReason = fallbackReason;
    this.pixelRatio = computeEffectivePixelRatio(window.innerHeight, profile.pixelRatio);

    if (enableBenchmark) {
      this.frameTimeRecorder = new FrameTimeRecorder(30, 1200);
    }

    if (profile.indirectLight) {
      this.indirectLight = new RoomIndirectLight(0.28);
      scene.add(this.indirectLight.probe);
    }
  }

  public installBenchmarkHandle(getMode: () => ScreenMode, controls: BenchmarkControls): void {
    const recorder = this.frameTimeRecorder;
    if (!recorder) return;
    window.__lanternholdBench = {
      getReport: () => this.getBenchmarkReport(recorder, getMode()),
      resetFrameTime: () => {
        recorder.reset();
        this.resetGpuTimer();
        this.shadowRefreshes.hub = 0;
        this.shadowRefreshes.vault = 0;
      },
      ...controls,
    };
  }

  private getBenchmarkReport(
    recorder: FrameTimeRecorder,
    mode: ScreenMode,
  ): LanternholdBenchReport {
    return {
      backend: {
        requested: this.profile.backend,
        active: this.activeBackend,
        fallbackReason: this.fallbackReason,
      },
      profile: { ...this.profile },
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        pixelRatio: this.pixelRatio,
      },
      gpu: this.getGpuInfo(),
      renderInfo: this.getRenderInfo(),
      frameTime: recorder.getStats(),
      gpuFrameTime: this.getGpuFrameTimeStats(),
      shadowRefreshes: { ...this.shadowRefreshes },
      mode,
    };
  }

  public abstract setSize(width: number, height: number): void;

  public clearDirtyShadows(): void {
    this.dirtyShadowLights.clear();
  }

  public updateAtmosphere(x: number, z: number, dt: number, snap = false): void {
    this.indirectLight?.update(x, z, dt, snap);
    this.updateColorGrade(x, z, dt, snap);
  }

  private maybeDirtyShadowLight(
    light: THREE.PointLight,
    x: number,
    z: number,
    radius: number,
  ): void {
    if (this.dirtyShadowLights.has(light)) return;
    const dx = x - light.position.x;
    const dz = z - light.position.z;
    const reach = light.distance + radius;
    if (dx * dx + dz * dz <= reach * reach) this.dirtyShadowLights.add(light);
  }

  public invalidateShadowsAt(
    shadowLights: LanternholdLevelData['shadowLights'],
    x: number,
    z: number,
    radius: number,
  ): void {
    this.maybeDirtyShadowLight(shadowLights.hub, x, z, radius);
    this.maybeDirtyShadowLight(shadowLights.vault, x, z, radius);
  }

  public invalidateDoorShadow(
    shadowLights: LanternholdLevelData['shadowLights'],
    door: LanternholdLevelData['doors']['vault'],
  ): void {
    const { minX, maxX, minZ, maxZ } = door.collider;
    this.invalidateShadowsAt(
      shadowLights,
      door.group.position.x,
      door.group.position.z,
      Math.hypot(maxX - minX, maxZ - minZ) / 2,
    );
  }

  private isShadowLightOccluded(
    light: THREE.PointLight,
    level: LanternholdLevelData,
    playerX: number,
    playerZ: number,
  ): boolean {
    if (light !== level.shadowLights.vault) return false;
    const { vault, service } = level.doors;
    if (!vault.isClosed || !service.isClosed) return false;
    // The Vault and its entry corridor (x < 8.5, z < -8.5) are sealed off while both doors are closed.
    return !(playerX < 8.5 && playerZ < -8.5);
  }

  private updateShadowCasting(
    camera: THREE.PerspectiveCamera,
    level: LanternholdLevelData,
    playerX: number,
    playerZ: number,
  ): void {
    if (this.dirtyShadowLights.size === 0) return;
    camera.updateWorldMatrix(true, false);
    this.shadowViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.shadowFrustum.setFromProjectionMatrix(this.shadowViewProjection, camera.coordinateSystem);

    for (const light of this.dirtyShadowLights) {
      if (this.isShadowLightOccluded(light, level, playerX, playerZ)) continue;
      this.shadowInfluence.center.copy(light.position);
      this.shadowInfluence.radius = light.distance;
      if (this.shadowFrustum.intersectsSphere(this.shadowInfluence)) {
        light.shadow.needsUpdate = true;
        this.dirtyShadowLights.delete(light);
      }
    }
  }

  public recordFrameDelta(rawDeltaMs: number): boolean {
    return this.frameTimeRecorder?.record(rawDeltaMs) ?? false;
  }

  public renderFrame(params: RenderFrameParams): void {
    const { camera, level, playerX, playerZ, dt, measuring } = params;

    level.updateWaterReflections(playerX, playerZ);
    this.updateAtmosphere(camera.position.x, camera.position.z, dt);
    this.updateShadowCasting(camera, level, playerX, playerZ);

    const { hub, vault } = level.shadowLights;
    const refreshHub = measuring && hub.shadow.needsUpdate;
    const refreshVault = measuring && vault.shadow.needsUpdate;

    this.renderPassFrame(params);

    if (refreshHub && !hub.shadow.needsUpdate) this.shadowRefreshes.hub++;
    if (refreshVault && !vault.shadow.needsUpdate) this.shadowRefreshes.vault++;
  }

  public dispose(): void {
    this.dirtyShadowLights.clear();
    this.indirectLight?.probe.dispose();
    this.disposeBackend();
    delete window.__lanternholdBench;
  }

  protected abstract getGpuInfo(): { vendor: string; renderer: string };
  protected abstract getRenderInfo(): {
    calls: number;
    triangles: number;
    lines: number;
    points: number;
  };
  protected abstract getGpuFrameTimeStats(): FrameTimeStats | null;
  protected abstract resetGpuTimer(): void;
  protected abstract updateColorGrade(x: number, z: number, dt: number, snap: boolean): void;
  protected abstract renderPassFrame(params: RenderFrameParams): void;
  protected abstract disposeBackend(): void;
}

/**
 * Classic WebGL 2 render pipeline (Milestones 1–4 baseline):
 * WebGLRenderer, PMREM environment, HDR EffectComposer (4x MSAA, optional GTAO,
 * ScaledBloomPass, OutputPass, RoomColorGradePass), and depth-cleared viewmodel pass.
 */
export class WebGLRenderPipeline extends BaseRenderPipeline {
  public readonly activeBackend: ActiveRenderBackend = 'webgl';
  public readonly renderer: THREE.WebGLRenderer;
  public readonly envTexture: THREE.Texture;

  private readonly envRenderTarget: THREE.WebGLRenderTarget;
  private readonly composer: EffectComposer;
  private readonly colorGradePass?: RoomColorGradePass;
  private readonly gpuTimer?: RenderGpuTimer;

  constructor(
    canvas: HTMLCanvasElement,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    profile: RenderProfile,
    enableBenchmark: boolean,
    fallbackReason: string | null = null,
  ) {
    super(canvas, scene, profile, enableBenchmark, fallbackReason);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;

    if (enableBenchmark) {
      const gl = this.renderer.getContext();
      if ('beginQuery' in gl) this.gpuTimer = new RenderGpuTimer(gl);
      this.renderer.info.autoReset = false;
    }

    // Lightweight procedural environment map for soft stone, brass, and crystal reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    pmrem.dispose();
    this.envTexture = this.envRenderTarget.texture;
    scene.environment = this.envTexture;
    scene.environmentIntensity = 0.16;

    // HDR post-processing pipeline for selective emissive bloom (lanterns, torches, bolts, seals)
    const composerTarget =
      profile.msaaSamples > 0
        ? new THREE.WebGLRenderTarget(
            Math.max(1, Math.floor(window.innerWidth * this.pixelRatio)),
            Math.max(1, Math.floor(window.innerHeight * this.pixelRatio)),
            {
              type: THREE.HalfFloatType,
              samples: profile.msaaSamples,
              // Post-processing reads world color. GTAO renders its own depth.
              resolveDepthBuffer: profile.resolveDepth,
            },
          )
        : undefined;
    this.composer = new EffectComposer(this.renderer, composerTarget);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.composer.addPass(new RenderPass(scene, camera));
    if (profile.gtao) {
      const gtaoPass = new GTAOPass(
        scene,
        camera,
        Math.max(1, Math.floor(window.innerWidth * this.pixelRatio)),
        Math.max(1, Math.floor(window.innerHeight * this.pixelRatio)),
      );
      gtaoPass.output = GTAOPass.OUTPUT.Default;
      gtaoPass.updateGtaoMaterial({
        radius: 0.45,
        distanceExponent: 1.5,
        thickness: 1.0,
        scale: 1.0,
        samples: 16,
      });
      this.composer.addPass(gtaoPass);
    }
    if (profile.bloomScale > 0) {
      this.composer.addPass(new ScaledBloomPass(profile.bloomScale));
    }
    this.composer.addPass(new OutputPass());
    if (profile.colorGrade) {
      this.colorGradePass = new RoomColorGradePass();
      this.composer.addPass(this.colorGradePass);
    }
  }

  public override setSize(width: number, height: number): void {
    this.pixelRatio = computeEffectivePixelRatio(height, this.profile.pixelRatio);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.composer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
  }

  protected override getGpuInfo(): { vendor: string; renderer: string } {
    const gl = this.renderer.getContext();
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = debugExt
      ? String(gl.getParameter(debugExt.UNMASKED_VENDOR_WEBGL))
      : String(gl.getParameter(gl.VENDOR));
    const rendererName = debugExt
      ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    return { vendor, renderer: rendererName };
  }

  protected override getRenderInfo(): {
    calls: number;
    triangles: number;
    lines: number;
    points: number;
  } {
    return {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      lines: this.renderer.info.render.lines,
      points: this.renderer.info.render.points,
    };
  }

  protected override getGpuFrameTimeStats(): FrameTimeStats | null {
    return this.gpuTimer?.getStats() ?? null;
  }

  protected override resetGpuTimer(): void {
    this.gpuTimer?.reset();
  }

  protected override updateColorGrade(x: number, z: number, dt: number, snap: boolean): void {
    this.colorGradePass?.update(x, z, dt, snap);
  }

  protected override renderPassFrame(params: RenderFrameParams): void {
    const { viewmodelScene, viewmodelCamera, renderViewmodel, measuring } = params;
    if (this.frameTimeRecorder) this.renderer.info.reset();
    this.gpuTimer?.beginFrame(measuring);
    this.renderer.clear();
    this.composer.render();
    if (renderViewmodel) {
      this.renderer.clearDepth();
      this.renderer.render(viewmodelScene, viewmodelCamera);
    }
    this.gpuTimer?.endFrame();
  }

  protected override disposeBackend(): void {
    this.envRenderTarget.dispose();
    for (const pass of this.composer.passes) {
      pass.dispose();
    }
    this.composer.dispose();
    this.gpuTimer?.reset();
    this.renderer.dispose();
  }
}

export interface WebGPUProbeResult {
  available: boolean;
  isSoftware: boolean;
  adapterLabel: string | null;
  reason: string | null;
}

export interface WebGPUProbeOptions {
  /** When true, accepts software fallback adapters (e.g., SwiftShader) for forced WebGPU testing. */
  allowSoftware?: boolean;
}

interface GPUAdapterInfoLike {
  vendor?: string;
  architecture?: string;
  description?: string;
  isFallbackAdapter?: boolean;
}

interface GPUAdapterLike {
  isFallbackAdapter?: boolean;
  info?: GPUAdapterInfoLike;
}

function isSoftwareWebGPUAdapter(adapter: GPUAdapterLike): boolean {
  if (adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter) return true;
  const sig =
    `${adapter.info?.vendor ?? ''} ${adapter.info?.architecture ?? ''} ${adapter.info?.description ?? ''}`.toLowerCase();
  return sig.includes('swiftshader') || sig.includes('llvmpipe') || sig.includes('lavapipe');
}

function formatAdapterLabel(adapter: GPUAdapterLike): string | null {
  const vendor = adapter.info?.vendor?.trim();
  const detail = adapter.info?.description?.trim() || adapter.info?.architecture?.trim();
  if (vendor && detail) return `${vendor} / ${detail}`;
  return detail || vendor || null;
}

/**
 * Probes whether a WebGPU adapter is available before binding a canvas context.
 * Rejects software fallback adapters (e.g., SwiftShader) unless `allowSoftware` is true.
 */
export async function probeWebGPUAvailability(
  options: WebGPUProbeOptions = {},
): Promise<WebGPUProbeResult> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
    return {
      available: false,
      isSoftware: false,
      adapterLabel: null,
      reason: 'navigator.gpu is unavailable in this browser',
    };
  }
  try {
    let adapter = (await navigator.gpu.requestAdapter({
      powerPreference: 'high-performance',
    })) as GPUAdapterLike | null;
    if (!adapter) {
      // Chrome's GPU process may still be initializing Vulkan/Dawn on the first tick of page load.
      await new Promise((resolve) => setTimeout(resolve, 250));
      adapter = (await navigator.gpu.requestAdapter({
        powerPreference: 'high-performance',
      })) as GPUAdapterLike | null;
    }
    if (!adapter) {
      return {
        available: false,
        isSoftware: false,
        adapterLabel: null,
        reason: 'navigator.gpu.requestAdapter() returned null',
      };
    }
    const isSoftware = isSoftwareWebGPUAdapter(adapter);
    const adapterLabel = formatAdapterLabel(adapter);
    if (isSoftware && !options.allowSoftware) {
      const desc = adapterLabel ?? 'software';
      return {
        available: false,
        isSoftware: true,
        adapterLabel,
        reason: `WebGPU returned a software fallback adapter (${desc})`,
      };
    }
    return { available: true, isSoftware, adapterLabel, reason: null };
  } catch (err) {
    return {
      available: false,
      isSoftware: false,
      adapterLabel: null,
      reason: `WebGPU adapter probe failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function cloneReplacementCanvas(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const replacement = canvas.cloneNode(false) as HTMLCanvasElement;
  canvas.parentNode?.replaceChild(replacement, canvas);
  return replacement;
}

/**
 * Creates the requested render pipeline (WebGL 2 or WebGPU) with automatic fallback to WebGL 2
 * when WebGPU is unavailable or fails initialization (unless `backend === 'webgpu-force'`).
 */
export async function createRenderPipeline(
  canvas: HTMLCanvasElement,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  profile: RenderProfile,
  enableBenchmark: boolean,
  fallbackReason: string | null = null,
): Promise<RenderPipeline> {
  if (fallbackReason !== null) {
    console.warn(`[Lanternhold] ${fallbackReason}; falling back to WebGL 2.`);
    return new WebGLRenderPipeline(
      cloneReplacementCanvas(canvas),
      scene,
      camera,
      profile,
      enableBenchmark,
      fallbackReason,
    );
  }
  if (profile.backend === 'webgl') {
    const pipeline = new WebGLRenderPipeline(canvas, scene, camera, profile, enableBenchmark, null);
    console.info('[Lanternhold] Active renderer: WebGL 2');
    return pipeline;
  }

  const forceWebGPU = profile.backend === 'webgpu-force';
  const probe = await probeWebGPUAvailability({ allowSoftware: forceWebGPU });
  if (!probe.available) {
    if (forceWebGPU) {
      throw new Error(`Forced WebGPU unavailable: ${probe.reason ?? 'unknown reason'}`);
    }
    if (profile.backend === 'webgpu') {
      console.warn(`[Lanternhold] WebGPU unavailable (${probe.reason}); falling back to WebGL 2.`);
    }
    const pipeline = new WebGLRenderPipeline(
      canvas,
      scene,
      camera,
      profile,
      enableBenchmark,
      probe.reason,
    );
    console.info(`[Lanternhold] Active renderer: WebGL 2 (fallback: ${probe.reason})`);
    return pipeline;
  }

  try {
    const { WebGPURenderPipeline } = await import('./WebGPURenderPipeline');
    const adapterTag = probe.adapterLabel
      ? probe.isSoftware
        ? `${probe.adapterLabel} · software`
        : probe.adapterLabel
      : null;
    return await WebGPURenderPipeline.create(
      canvas,
      scene,
      camera,
      profile,
      enableBenchmark,
      adapterTag,
    );
  } catch (err) {
    const reason = `WebGPU init failed: ${err instanceof Error ? err.message : String(err)}`;
    if (forceWebGPU) {
      throw new Error(`Forced WebGPU failed (no fallback): ${reason}`);
    }
    console.warn(`[Lanternhold] ${reason}; falling back to WebGL 2.`);
    // A failed WebGPU init may have already bound a 'webgpu' context to the original canvas.
    const fallbackCanvas = cloneReplacementCanvas(canvas);
    const pipeline = new WebGLRenderPipeline(
      fallbackCanvas,
      scene,
      camera,
      profile,
      enableBenchmark,
      reason,
    );
    console.info(`[Lanternhold] Active renderer: WebGL 2 (fallback: ${reason})`);
    return pipeline;
  }
}
