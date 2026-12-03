export type RenderPreset = 'baseline' | 'msaa' | 'gtao' | 'msaa-gtao';
export type RequestedRenderBackend = 'webgl' | 'webgpu' | 'webgpu-force' | 'auto';
export type ActiveRenderBackend = 'webgl' | 'webgpu';

export interface RenderProfile {
  backend: RequestedRenderBackend;
  preset: RenderPreset;
  msaaSamples: number;
  gtao: boolean;
  fakeAO: boolean;
  fakeAOOverride?: boolean;
  pixelRatio: number | null;
  resolveDepth: boolean;
  bloomScale: number;
  floorContactShadows: boolean;
  volumetricLights: boolean;
  waterReflections: boolean;
  colorGrade: boolean;
  indirectLight: boolean;
}

export interface FrameTimeStats {
  warmupFrames: number;
  sampleCount: number;
  meanMs: number;
  medianMs: number;
  p95Ms: number;
  p99Ms: number;
  minMs: number;
  maxMs: number;
  fps: number;
  overBudgetPct: number;
}

const FRAME_BUDGET_MS = 1000 / 60;

function parseBoolParam(raw: string | null): boolean | null {
  if (raw === null) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true' || normalized === 'on') return true;
  if (normalized === '0' || normalized === 'false' || normalized === 'off') return false;
  return null;
}

function parseBackendParam(raw: string | null): RequestedRenderBackend {
  if (raw === null) return 'webgl';
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'force-webgpu' || normalized === 'webgpu-force') {
    return 'webgpu-force';
  }
  if (normalized === 'webgpu' || normalized === 'auto' || normalized === 'webgl') {
    return normalized;
  }
  return 'webgl';
}

/**
 * Parses URL query parameters for rendering presets and Milestone 1 A/B experiments.
 * Defaults to WebGL 2 with 4x world MSAA and fake contact-shadow decals enabled.
 */
export function parseRenderProfile(search: string): RenderProfile {
  const params = new URLSearchParams(search);
  const backend = parseBackendParam(params.get('backend'));
  const rawPreset = (params.get('render') ?? 'msaa').trim().toLowerCase();

  let preset: RenderPreset = 'msaa';
  let msaaSamples = 4;
  let gtao = false;
  let fakeAO = true;

  if (rawPreset === 'baseline') {
    preset = 'baseline';
    msaaSamples = 0;
  } else if (rawPreset === 'msaa') {
    preset = 'msaa';
    msaaSamples = 4;
  } else if (rawPreset === 'gtao') {
    preset = 'gtao';
    msaaSamples = 0;
    gtao = true;
    fakeAO = false;
  } else if (rawPreset === 'msaa-gtao') {
    preset = 'msaa-gtao';
    msaaSamples = 4;
    gtao = true;
    fakeAO = false;
  }

  const msaaOverride = params.get('msaa');
  if (msaaOverride !== null) {
    const parsed = Number(msaaOverride);
    if (Number.isFinite(parsed) && parsed >= 0) {
      msaaSamples = Math.min(8, Math.round(parsed));
    }
  }

  const gtaoOverride = parseBoolParam(params.get('gtao'));
  if (gtaoOverride !== null) {
    gtao = gtaoOverride;
    if (params.get('fakeAO') === null) {
      fakeAO = !gtao;
    }
  }

  const fakeAOOverride = parseBoolParam(params.get('fakeAO'));
  if (fakeAOOverride !== null) {
    fakeAO = fakeAOOverride;
  }

  let pixelRatio: number | null = null;
  const dprOverride = params.get('dpr');
  if (dprOverride !== null) {
    const parsed = Number(dprOverride);
    if (Number.isFinite(parsed) && parsed > 0) {
      pixelRatio = Math.min(2, Math.max(0.5, parsed));
    }
  }

  return {
    backend,
    preset,
    msaaSamples,
    gtao,
    fakeAO,
    ...(fakeAOOverride === null ? {} : { fakeAOOverride }),
    pixelRatio,
    resolveDepth: parseBoolParam(params.get('resolveDepth')) ?? false,
    bloomScale:
      parseBoolParam(params.get('bloom')) === false
        ? 0
        : params.get('bloomScale') === '0.5'
          ? 0.5
          : 1,
    floorContactShadows: parseBoolParam(params.get('floorContactShadows')) ?? false,
    volumetricLights: parseBoolParam(params.get('volumetric')) ?? true,
    waterReflections: parseBoolParam(params.get('reflections')) ?? true,
    colorGrade: parseBoolParam(params.get('colorGrade')) ?? true,
    indirectLight: parseBoolParam(params.get('gi')) ?? true,
  };
}

export function getWebGPURenderProfile(profile: RenderProfile): RenderProfile {
  return {
    ...profile,
    msaaSamples: profile.msaaSamples >= 2 ? 4 : 0,
    fakeAO: profile.fakeAOOverride ?? (profile.gtao || profile.fakeAO),
    gtao: false,
    resolveDepth: false,
  };
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

/**
 * Records real browser frame deltas after a configurable warmup window
 * and computes p50/p95/p99 frame-time metrics against the 60 FPS (16.67ms) budget.
 */
export class FrameTimeRecorder {
  private readonly warmupTarget: number;
  private readonly maxSamples: number;
  private warmupSeen = 0;
  private samples: number[] = [];

  constructor(warmupTarget = 30, maxSamples = 1200) {
    this.warmupTarget = Math.max(0, warmupTarget);
    this.maxSamples = Math.max(1, maxSamples);
  }

  public record(deltaMs: number): boolean {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return false;
    if (this.warmupSeen < this.warmupTarget) {
      this.warmupSeen++;
      return false;
    }
    if (this.samples.length >= this.maxSamples) {
      this.samples.shift();
    }
    this.samples.push(deltaMs);
    return true;
  }

  public reset(): void {
    this.warmupSeen = 0;
    this.samples = [];
  }

  public getStats(): FrameTimeStats {
    const n = this.samples.length;
    if (n === 0) {
      return {
        warmupFrames: this.warmupSeen,
        sampleCount: 0,
        meanMs: 0,
        medianMs: 0,
        p95Ms: 0,
        p99Ms: 0,
        minMs: 0,
        maxMs: 0,
        fps: 0,
        overBudgetPct: 0,
      };
    }

    const sorted = [...this.samples].sort((a, b) => a - b);
    let sum = 0;
    let overBudget = 0;
    for (let i = 0; i < n; i++) {
      const v = sorted[i];
      sum += v;
      if (v > FRAME_BUDGET_MS) overBudget++;
    }
    const meanMs = sum / n;
    const medianMs = percentile(sorted, 50);

    return {
      warmupFrames: this.warmupSeen,
      sampleCount: n,
      meanMs: Number(meanMs.toFixed(2)),
      medianMs: Number(medianMs.toFixed(2)),
      p95Ms: Number(percentile(sorted, 95).toFixed(2)),
      p99Ms: Number(percentile(sorted, 99).toFixed(2)),
      minMs: Number(sorted[0].toFixed(2)),
      maxMs: Number(sorted[n - 1].toFixed(2)),
      fps: medianMs > 0 ? Number((1000 / medianMs).toFixed(1)) : 0,
      overBudgetPct: Number(((overBudget / n) * 100).toFixed(1)),
    };
  }
}

/** Asynchronous GPU timings for the full render, when supported by the browser. */
export class RenderGpuTimer {
  private readonly extension: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly pending: WebGLQuery[] = [];
  private readonly samples = new FrameTimeRecorder(0);
  private active: WebGLQuery | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.extension = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  public beginFrame(measuring: boolean): void {
    const ext = this.extension;
    if (!ext || !measuring) return;
    this.collect();
    if (this.pending.length >= 8) return;
    this.active = this.gl.createQuery();
    if (this.active) this.gl.beginQuery(ext.TIME_ELAPSED_EXT, this.active);
  }

  public endFrame(): void {
    if (!this.extension || !this.active) return;
    this.gl.endQuery(this.extension.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
  }

  public getStats(): FrameTimeStats | null {
    this.collect();
    const stats = this.samples.getStats();
    return stats.sampleCount ? stats : null;
  }

  public reset(): void {
    for (const query of this.pending) this.gl.deleteQuery(query);
    this.pending.length = 0;
    this.samples.reset();
  }

  private collect(): void {
    const ext = this.extension;
    if (!ext) return;
    const disjoint = this.gl.getParameter(ext.GPU_DISJOINT_EXT);
    while (this.pending.length) {
      const query = this.pending[0];
      if (!disjoint && !this.gl.getQueryParameter(query, this.gl.QUERY_RESULT_AVAILABLE)) break;
      if (!disjoint) {
        this.samples.record(this.gl.getQueryParameter(query, this.gl.QUERY_RESULT) / 1e6);
      }
      this.gl.deleteQuery(query);
      this.pending.shift();
    }
  }
}
