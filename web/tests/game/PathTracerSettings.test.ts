import { describe, expect, it } from 'vitest';
import { getPathTracerResolution, parsePathTracerSettings } from '../../src/vfx/PathTracerSettings';

describe('path-tracer settings', () => {
  it.each(['', 'samples=no&scale=no&bounces=no', 'samples=-1&scale=Infinity&bounces=2.5'])(
    'uses defaults for absent or invalid settings (%s)',
    (query) => {
      expect(parsePathTracerSettings(new URLSearchParams(query))).toEqual({
        targetSamples: 64,
        renderScale: 1,
        bounces: 4,
      });
    },
  );

  it('accepts valid settings and clamps out-of-range numbers', () => {
    expect(parsePathTracerSettings(new URLSearchParams('samples=1&scale=0.5&bounces=3'))).toEqual({
      targetSamples: 1,
      renderScale: 0.5,
      bounces: 3,
    });
    expect(parsePathTracerSettings(new URLSearchParams('scale=0.1&bounces=0'))).toMatchObject({
      renderScale: 0.25,
      bounces: 1,
    });
    expect(parsePathTracerSettings(new URLSearchParams('scale=2&bounces=12'))).toMatchObject({
      renderScale: 1,
      bounces: 8,
    });
  });

  it('reports the full raster resolution and the scaled path-tracer resolution', () => {
    expect(getPathTracerResolution('raster', 1281, 721, 0.5)).toEqual({ width: 1281, height: 721 });
    expect(getPathTracerResolution('pathtrace', 1281, 721, 0.5)).toEqual({
      width: 640,
      height: 360,
    });
  });
});
