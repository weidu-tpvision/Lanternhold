export type RenderMode = 'pathtrace' | 'raster';

export function parsePathTracerSettings(params: URLSearchParams) {
  const samples = Number(params.get('samples'));
  const scale = Number(params.get('scale')?.trim() || 1);
  const bounces = Number(params.get('bounces')?.trim() || 4);

  return {
    targetSamples: Number.isSafeInteger(samples) && samples > 0 ? samples : 64,
    renderScale: Number.isFinite(scale) ? Math.min(1, Math.max(0.25, scale)) : 1,
    bounces: Number.isInteger(bounces) ? Math.min(8, Math.max(1, bounces)) : 4,
  };
}

export function getPathTracerResolution(
  mode: RenderMode,
  width: number,
  height: number,
  renderScale: number,
) {
  if (mode === 'raster') return { width, height };

  return {
    width: Math.floor(width * renderScale),
    height: Math.floor(height * renderScale),
  };
}
