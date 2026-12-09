import { describe, expect, it } from 'vitest';
import {
  FrameTimeRecorder,
  getWebGPURenderProfile,
  parseRenderProfile,
} from '../../src/game/RenderBenchmark';
import { probeWebGPUAvailability } from '../../src/vfx/RenderPipeline';

describe('parseRenderProfile', () => {
  it('defaults to WebGL with 4x world MSAA, fakeAO enabled, and no GTAO', () => {
    expect(parseRenderProfile('')).toEqual({
      backend: 'webgl',
      preset: 'msaa',
      msaaSamples: 4,
      gtao: false,
      fakeAO: true,
      pixelRatio: null,
      resolveDepth: false,
      bloomScale: 1,
      floorContactShadows: false,
      volumetricLights: true,
      waterReflections: true,
      colorGrade: true,
      indirectLight: true,
    });
  });

  it('parses explicit baseline preset with MSAA disabled', () => {
    expect(parseRenderProfile('?render=baseline&dpr=1')).toEqual({
      backend: 'webgl',
      preset: 'baseline',
      msaaSamples: 0,
      gtao: false,
      fakeAO: true,
      pixelRatio: 1,
      resolveDepth: false,
      bloomScale: 1,
      floorContactShadows: false,
      volumetricLights: true,
      waterReflections: true,
      colorGrade: true,
      indirectLight: true,
    });
  });

  it('parses gtao preset and automatically disables fakeAO decals', () => {
    expect(parseRenderProfile('?render=gtao')).toEqual({
      backend: 'webgl',
      preset: 'gtao',
      msaaSamples: 0,
      gtao: true,
      fakeAO: false,
      pixelRatio: null,
      resolveDepth: false,
      bloomScale: 1,
      floorContactShadows: false,
      volumetricLights: true,
      waterReflections: true,
      colorGrade: true,
      indirectLight: true,
    });
  });

  it('supports explicit parameter overrides', () => {
    expect(parseRenderProfile('?render=gtao&fakeAO=1&msaa=2&dpr=1.5')).toEqual({
      backend: 'webgl',
      preset: 'gtao',
      msaaSamples: 2,
      gtao: true,
      fakeAO: true,
      fakeAOOverride: true,
      pixelRatio: 1.5,
      resolveDepth: false,
      bloomScale: 1,
      floorContactShadows: false,
      volumetricLights: true,
      waterReflections: true,
      colorGrade: true,
      indirectLight: true,
    });
  });

  it('parses backend selection (webgl, webgpu, webgpu-force, auto) and falls back to webgl for unknown values', () => {
    expect(parseRenderProfile('?backend=webgl').backend).toBe('webgl');
    expect(parseRenderProfile('?backend=webgpu').backend).toBe('webgpu');
    expect(parseRenderProfile('?backend=WEBGPU').backend).toBe('webgpu');
    expect(parseRenderProfile('?backend=webgpu-force').backend).toBe('webgpu-force');
    expect(parseRenderProfile('?backend=force-webgpu').backend).toBe('webgpu-force');
    expect(parseRenderProfile('?backend=auto').backend).toBe('auto');
    expect(parseRenderProfile('?backend=vulkan').backend).toBe('webgl');
  });

  it('can isolate bloom, MSAA depth resolve, floor contact shadows, volumetric lights, water reflections, color grading, and GI', () => {
    expect(
      parseRenderProfile(
        '?bloom=0&bloomScale=0.5&resolveDepth=1&floorContactShadows=1&volumetric=0&reflections=0&colorGrade=0&gi=0',
      ),
    ).toMatchObject({
      bloomScale: 0,
      resolveDepth: true,
      floorContactShadows: true,
      volumetricLights: false,
      waterReflections: false,
      colorGrade: false,
      indirectLight: false,
    });
    expect(
      parseRenderProfile('?bloomScale=0.5&volumetric=1&reflections=1&colorGrade=1&gi=1'),
    ).toMatchObject({
      bloomScale: 0.5,
      volumetricLights: true,
      waterReflections: true,
      colorGrade: true,
      indirectLight: true,
    });
  });
});

describe('getWebGPURenderProfile', () => {
  it('reports the supported sample count and restores contact AO when GTAO is unavailable', () => {
    expect(
      getWebGPURenderProfile(
        parseRenderProfile('?backend=auto&render=gtao&msaa=2&resolveDepth=1&bloomScale=0.5'),
      ),
    ).toMatchObject({
      backend: 'auto',
      msaaSamples: 4,
      gtao: false,
      fakeAO: true,
      resolveDepth: false,
      bloomScale: 0.5,
    });
  });

  it('honors an explicit contact AO opt-out', () => {
    expect(
      getWebGPURenderProfile(parseRenderProfile('?backend=webgpu&render=gtao&fakeAO=0')),
    ).toMatchObject({
      msaaSamples: 0,
      gtao: false,
      fakeAO: false,
    });
  });
});

describe('FrameTimeRecorder', () => {
  it('skips warmup frames and computes p50/p95/over-budget accurately', () => {
    const recorder = new FrameTimeRecorder(2, 100);
    // Warmup frames (ignored)
    recorder.record(50);
    recorder.record(40);
    expect(recorder.getStats().sampleCount).toBe(0);

    // 20 measured frames: 18 at 10ms, 1 at 16ms, 1 at 20ms (over 16.67ms budget)
    for (let i = 0; i < 18; i++) recorder.record(10);
    recorder.record(16);
    recorder.record(20);

    const stats = recorder.getStats();
    expect(stats.warmupFrames).toBe(2);
    expect(stats.sampleCount).toBe(20);
    expect(stats.medianMs).toBe(10);
    expect(stats.p95Ms).toBe(16);
    expect(stats.p99Ms).toBe(20);
    expect(stats.fps).toBe(100);
    expect(stats.overBudgetPct).toBe(5);

    recorder.reset();
    expect(recorder.getStats().sampleCount).toBe(0);
  });
});

describe('probeWebGPUAvailability', () => {
  it('reports WebGPU unavailable cleanly in Node environments without navigator.gpu', async () => {
    const result = await probeWebGPUAvailability();
    expect(result.available).toBe(false);
    expect(result.reason).toBeTruthy();
  });

  it('rejects software fallback adapters (e.g. SwiftShader) so WebGL 2 is used instead', async () => {
    const prevNavigator = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        gpu: {
          requestAdapter: async () => ({
            info: { vendor: 'google', architecture: 'swiftshader', isFallbackAdapter: true },
          }),
        },
      },
    });
    try {
      const result = await probeWebGPUAvailability();
      expect(result.available).toBe(false);
      expect(result.isSoftware).toBe(true);
      expect(result.reason).toContain('software fallback adapter');

      const forced = await probeWebGPUAvailability({ allowSoftware: true });
      expect(forced.available).toBe(true);
      expect(forced.isSoftware).toBe(true);
      expect(forced.adapterLabel).toBe('google / swiftshader');
    } finally {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNavigator });
    }
  });

  it('accepts hardware WebGPU adapters', async () => {
    const prevNavigator = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        gpu: {
          requestAdapter: async () => ({
            info: { vendor: 'nvidia', architecture: 'ampere', isFallbackAdapter: false },
          }),
        },
      },
    });
    try {
      const result = await probeWebGPUAvailability();
      expect(result).toEqual({
        available: true,
        isSoftware: false,
        adapterLabel: 'nvidia / ampere',
        reason: null,
      });
    } finally {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNavigator });
    }
  });
});
