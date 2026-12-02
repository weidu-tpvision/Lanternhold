import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  FrameTimeRecorder,
  type FrameTimeStats,
  RenderGpuTimer,
  type RenderProfile,
} from '../game/RenderBenchmark';
import type { LanternholdLevelData } from '../level/LanternholdLevel';
import { RoomIndirectLight } from '../level/RoomIndirectLight';
import type { ScreenMode } from '../ui/HudAndMenus';
import { RoomColorGradePass } from './ColorGradePass';

class ScaledBloomPass extends UnrealBloomPass {
  constructor(private readonly scale: number) {
    super(new THREE.Vector2(1, 1), 0.22, 0.42, 1.08);
  }

  override setSize(width: number, height: number): void {
    super.setSize(Math.max(32, width * this.scale), Math.max(32, height * this.scale));
  }
}

export interface LanternholdBenchReport {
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
  enterVaultBenchmark: () => void;
}

declare global {
  interface Window {
    __lanternholdBench?: LanternholdBenchHandle;
  }
}

/**
 * Owns the WebGLRenderer, PMREM environment, HDR EffectComposer passes,
 * room-aware GI/color grading, on-demand shadow culling, and benchmark hooks.
 */
export class RenderPipeline {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly envTexture: THREE.Texture;
  private readonly envRenderTarget: THREE.WebGLRenderTarget;
  private readonly composer: EffectComposer;
  private readonly colorGradePass?: RoomColorGradePass;
  private readonly indirectLight?: RoomIndirectLight;
  private readonly frameTimeRecorder?: FrameTimeRecorder;
  private readonly gpuTimer?: RenderGpuTimer;
  private readonly shadowRefreshes = { hub: 0, vault: 0 };
  private readonly dirtyShadowLights = new Set<THREE.PointLight>();
  private readonly shadowFrustum = new THREE.Frustum();
  private readonly shadowViewProjection = new THREE.Matrix4();
  private readonly shadowInfluence = new THREE.Sphere();
  private readonly pixelRatio: number;

  constructor(
    canvas: HTMLCanvasElement,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    private readonly profile: RenderProfile,
    enableBenchmark: boolean,
  ) {
    this.pixelRatio = profile.pixelRatio ?? Math.min(window.devicePixelRatio, 2);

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
      this.frameTimeRecorder = new FrameTimeRecorder(30, 1200);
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

    if (profile.indirectLight) {
      this.indirectLight = new RoomIndirectLight(0.28);
      scene.add(this.indirectLight.probe);
    }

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

  public installBenchmarkHandle(getMode: () => ScreenMode, enterVaultBenchmark: () => void): void {
    const recorder = this.frameTimeRecorder;
    if (!recorder) return;
    window.__lanternholdBench = {
      getReport: () => this.getBenchmarkReport(recorder, getMode()),
      resetFrameTime: () => {
        recorder.reset();
        this.gpuTimer?.reset();
        this.shadowRefreshes.hub = 0;
        this.shadowRefreshes.vault = 0;
      },
      enterVaultBenchmark,
    };
  }

  private getBenchmarkReport(
    recorder: FrameTimeRecorder,
    mode: ScreenMode,
  ): LanternholdBenchReport {
    const gl = this.renderer.getContext();
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = debugExt
      ? String(gl.getParameter(debugExt.UNMASKED_VENDOR_WEBGL))
      : String(gl.getParameter(gl.VENDOR));
    const rendererName = debugExt
      ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));

    return {
      profile: { ...this.profile },
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        pixelRatio: this.pixelRatio,
      },
      gpu: { vendor, renderer: rendererName },
      renderInfo: {
        calls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        lines: this.renderer.info.render.lines,
        points: this.renderer.info.render.points,
      },
      frameTime: recorder.getStats(),
      gpuFrameTime: this.gpuTimer?.getStats() ?? null,
      shadowRefreshes: { ...this.shadowRefreshes },
      mode,
    };
  }

  public setSize(width: number, height: number): void {
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
  }

  public clearDirtyShadows(): void {
    this.dirtyShadowLights.clear();
  }

  public updateAtmosphere(x: number, z: number, dt: number, snap = false): void {
    this.indirectLight?.update(x, z, dt, snap);
    this.colorGradePass?.update(x, z, dt, snap);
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
    this.shadowFrustum.setFromProjectionMatrix(this.shadowViewProjection);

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

  public renderFrame(params: {
    camera: THREE.PerspectiveCamera;
    viewmodelScene: THREE.Scene;
    viewmodelCamera: THREE.PerspectiveCamera;
    level: LanternholdLevelData;
    playerX: number;
    playerZ: number;
    dt: number;
    renderViewmodel: boolean;
    measuring: boolean;
  }): void {
    const {
      camera,
      viewmodelScene,
      viewmodelCamera,
      level,
      playerX,
      playerZ,
      dt,
      renderViewmodel,
      measuring,
    } = params;

    level.updateWaterReflections(playerX, playerZ);
    this.updateAtmosphere(camera.position.x, camera.position.z, dt);
    this.updateShadowCasting(camera, level, playerX, playerZ);

    const { hub, vault } = level.shadowLights;
    const refreshHub = measuring && hub.shadow.needsUpdate;
    const refreshVault = measuring && vault.shadow.needsUpdate;
    if (this.frameTimeRecorder) this.renderer.info.reset();
    this.gpuTimer?.beginFrame(measuring);
    this.renderer.clear();
    this.composer.render();
    if (renderViewmodel) {
      this.renderer.clearDepth();
      this.renderer.render(viewmodelScene, viewmodelCamera);
    }
    this.gpuTimer?.endFrame();
    if (refreshHub && !hub.shadow.needsUpdate) this.shadowRefreshes.hub++;
    if (refreshVault && !vault.shadow.needsUpdate) this.shadowRefreshes.vault++;
  }

  public dispose(): void {
    this.dirtyShadowLights.clear();
    this.indirectLight?.probe.dispose();
    this.envRenderTarget.dispose();
    for (const pass of this.composer.passes) {
      pass.dispose();
    }
    this.composer.dispose();
    this.gpuTimer?.reset();
    this.renderer.dispose();
    delete window.__lanternholdBench;
  }
}
