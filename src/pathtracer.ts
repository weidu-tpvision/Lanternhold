import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GradientEquirectTexture, WebGLPathTracer } from 'three-gpu-pathtracer';
import { loadCisternArch } from './level/CisternArch';
import { buildLanternholdLevel } from './level/LanternholdLevel';
import { getPathTracerResolution, parsePathTracerSettings, type RenderMode } from './vfx/PathTracerSettings';

type ViewId = 'hub' | 'cistern' | 'cistern-arch';

interface CameraPreset {
  position: [number, number, number];
  lookAt: [number, number, number];
  fov: number;
}

const CAMERA_PRESETS: Record<ViewId, CameraPreset> = {
  hub: {
    position: [0, 1.78, 6.2],
    lookAt: [0, 1.72, -4.5],
    fov: 70,
  },
  cistern: {
    position: [-6.6, 1.9, 14.4],
    lookAt: [-10.5, 0.85, 20.8],
    fov: 70,
  },
  'cistern-arch': {
    position: [-10.7, 1.92, 14.85],
    lookAt: [-7.2, 1.68, 18.65],
    fov: 65,
  },
};

export interface PathTracerStatus {
  ready: boolean;
  mode: RenderMode;
  view: ViewId;
  samples: number;
  targetSamples: number;
  elapsedMs: number;
  width: number;
  height: number;
  bounces: number;
  gpuRenderer: string;
}

declare global {
  interface Window {
    __pathtracerStatus?: PathTracerStatus;
  }
}

const params = new URLSearchParams(window.location.search);
const requestedView = params.get('view');
let currentView: ViewId = requestedView === 'cistern' || requestedView === 'cistern-arch' ? requestedView : 'hub';
let currentMode: RenderMode = params.get('mode') === 'raster' ? 'raster' : 'pathtrace';
const { targetSamples, renderScale, bounces } = parsePathTracerSettings(params);

const canvas = document.querySelector<HTMLCanvasElement>('#pt-canvas');
const statsEl = document.querySelector<HTMLDivElement>('#pt-stats');
if (!canvas || !statsEl) {
  throw new Error('Missing pathtracer canvas or HUD elements');
}

async function startDemo(canvas: HTMLCanvasElement, statsEl: HTMLDivElement): Promise<void> {
  const cisternArch = params.get('arch') === '0' ? undefined : await loadCisternArch();
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const gl = renderer.getContext();
  const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuRenderer = debugExt
    ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL))
    : String(gl.getParameter(gl.RENDERER));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x212638);

  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.08, 120);

  // Build the real Lanternhold level: disable fake AO / volumetric cones / planar reflector for path tracing
  // (and keep them enabled for the rasterized comparison scene).
  const ptLevel = buildLanternholdLevel({
    fakeAO: false,
    volumetricLights: false,
    waterReflections: false,
    cisternArch,
  });
  // Open the Cistern entry door so both views are unobstructed.
  ptLevel.doors.cisternEntry.setOpen(true, true);
  ptLevel.doors.forgeEntry.setOpen(true, true);
  scene.add(ptLevel.group);

  // Enhance water glossiness in the path-traced scene to showcase physically-based reflections.
  ptLevel.group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    if (mat instanceof THREE.MeshStandardMaterial && mat.color.getHex() === 0x3591af) {
      mat.roughness = 0.06;
      mat.metalness = 0.15;
      mat.needsUpdate = true;
    }
  });

  // Equirectangular environment for WebGLPathTracer (subtle cool night ambient).
  const envTexture = new GradientEquirectTexture(64);
  envTexture.topColor.setHex(0x283554);
  envTexture.bottomColor.setHex(0x161a26);
  envTexture.update();
  scene.environment = envTexture;
  scene.environmentIntensity = 0.32;

  // Separate WebGL 2 rasterized scene with Lanternhold's full real-time pipeline (4x MSAA + volumetric + reflections).
  const rasterScene = new THREE.Scene();
  rasterScene.background = new THREE.Color(0x212638);
  rasterScene.fog = new THREE.FogExp2(0x212638, 0.014);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRt = pmrem.fromScene(roomEnv, 0.04);
  roomEnv.dispose();
  pmrem.dispose();
  rasterScene.environment = envRt.texture;
  rasterScene.environmentIntensity = 0.16;

  const rasterLevel = buildLanternholdLevel({
    fakeAO: true,
    volumetricLights: true,
    waterReflections: true,
    cisternArch,
  });
  rasterLevel.doors.cisternEntry.setOpen(true, true);
  rasterLevel.doors.forgeEntry.setOpen(true, true);
  rasterScene.add(rasterLevel.group);

  const composerTarget = new THREE.WebGLRenderTarget(
    Math.max(1, window.innerWidth),
    Math.max(1, window.innerHeight),
    { type: THREE.HalfFloatType, samples: 4, resolveDepthBuffer: false },
  );
  const composer = new EffectComposer(renderer, composerTarget);
  composer.setPixelRatio(1);
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(rasterScene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.22, 0.42, 1.08));
  composer.addPass(new OutputPass());

  const pathTracer = new WebGLPathTracer(renderer);
  pathTracer.bounces = bounces;
  pathTracer.multipleImportanceSampling = true;
  pathTracer.filterGlossyFactor = 0.5;
  pathTracer.renderScale = renderScale;
  pathTracer.tiles.set(2, 2);
  // Present the first complete sample before a one-sample render stops.
  pathTracer.minSamples = 1;
  pathTracer.fadeDuration = 0;

  let startTime = performance.now();
  let ready = false;

  function applyCameraPreset(view: ViewId): void {
    const preset = CAMERA_PRESETS[view];
    camera.fov = preset.fov;
    camera.position.set(...preset.position);
    camera.lookAt(...preset.lookAt);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    rasterLevel.updateWaterReflections(preset.position[0], preset.position[2]);
  }

  function updateButtons(): void {
    document.querySelector('#btn-hub')?.classList.toggle('active', currentView === 'hub');
    document.querySelector('#btn-cistern')?.classList.toggle('active', currentView === 'cistern');
    document.querySelector('#btn-cistern-arch')?.classList.toggle('active', currentView === 'cistern-arch');
    document.querySelector('#btn-pathtrace')?.classList.toggle('active', currentMode === 'pathtrace');
    document.querySelector('#btn-raster')?.classList.toggle('active', currentMode === 'raster');
  }

  function resetConvergence(): void {
    startTime = performance.now();
    if (ready) {
      pathTracer.updateCamera();
    }
  }

  document.querySelector('#btn-hub')?.addEventListener('click', () => {
    currentView = 'hub';
    applyCameraPreset(currentView);
    updateButtons();
    resetConvergence();
  });
  document.querySelector('#btn-cistern')?.addEventListener('click', () => {
    currentView = 'cistern';
    applyCameraPreset(currentView);
    updateButtons();
    resetConvergence();
  });
  document.querySelector('#btn-cistern-arch')?.addEventListener('click', () => {
    currentView = 'cistern-arch';
    applyCameraPreset(currentView);
    updateButtons();
    resetConvergence();
  });
  document.querySelector('#btn-pathtrace')?.addEventListener('click', () => {
    currentMode = 'pathtrace';
    updateButtons();
    resetConvergence();
  });
  document.querySelector('#btn-raster')?.addEventListener('click', () => {
    currentMode = 'raster';
    updateButtons();
    startTime = performance.now();
  });

  applyCameraPreset(currentView);
  updateButtons();

  // Build BVH synchronously once for the frozen level geometry.
  pathTracer.setScene(scene, camera);
  ready = true;
  startTime = performance.now();

  function publishStatus(elapsedMs: number): void {
    const { width, height } = getPathTracerResolution(currentMode, canvas.width, canvas.height, renderScale);
    const samples = currentMode === 'pathtrace' ? Math.floor(pathTracer.samples) : 1;
    window.__pathtracerStatus = {
      ready,
      mode: currentMode,
      view: currentView,
      samples,
      targetSamples,
      elapsedMs: Math.round(elapsedMs),
      width,
      height,
      bounces,
      gpuRenderer,
    };
    const secs = (elapsedMs / 1000).toFixed(1);
    statsEl.innerHTML =
      currentMode === 'pathtrace'
        ? `Mode: <b>Path Traced</b> (${bounces} bounces)<br>View: <b>${currentView}</b> · ${width}×${height}<br>Samples: <b>${samples} / ${targetSamples}</b> · ${secs}s`
        : `Mode: <b>WebGL 2 Raster</b> (4× MSAA)<br>View: <b>${currentView}</b> · ${window.innerWidth}×${window.innerHeight}<br>Real-time single frame`;
  }

  function animate(): void {
    requestAnimationFrame(animate);
    const now = performance.now();
    if (currentMode === 'pathtrace') {
      if (pathTracer.samples < targetSamples) {
        pathTracer.renderSample();
        publishStatus(now - startTime);
      }
    } else {
      composer.render();
      publishStatus(now - startTime);
    }
  }

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    resetConvergence();
  });

  animate();
}

void startDemo(canvas, statsEl);
