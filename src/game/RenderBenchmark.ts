export type RenderPreset = 'baseline' | 'msaa' | 'gtao' | 'msaa-gtao';

export interface RenderProfile {
  preset: RenderPreset;
  msaaSamples: number;
  gtao: boolean;
  fakeAO: boolean;
  pixelRatio: number | null;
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

/**
 * Parses URL query parameters for rendering presets and Milestone 1 A/B experiments.
 * Defaults to world MSAA (4x) with fake contact-shadow decals enabled.
 */
export function parseRenderProfile(search: string): RenderProfile {
  const params = new URLSearchParams(search);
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
    preset,
    msaaSamples,
    gtao,
    fakeAO,
    pixelRatio,
  };
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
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

  public record(deltaMs: number): void {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return;
    if (this.warmupSeen < this.warmupTarget) {
      this.warmupSeen++;
      return;
    }
    if (this.samples.length >= this.maxSamples) {
      this.samples.shift();
    }
    this.samples.push(deltaMs);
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
