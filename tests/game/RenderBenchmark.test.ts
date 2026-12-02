import { describe, expect, it } from 'vitest';
import { FrameTimeRecorder, parseRenderProfile } from '../../src/game/RenderBenchmark';

describe('parseRenderProfile', () => {
  it('defaults to 4x world MSAA with fakeAO enabled and no GTAO', () => {
    expect(parseRenderProfile('')).toEqual({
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
      preset: 'gtao',
      msaaSamples: 2,
      gtao: true,
      fakeAO: true,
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
