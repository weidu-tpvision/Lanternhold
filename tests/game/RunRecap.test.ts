import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClearTimeRecord, formatClearTime, RunMetrics } from '../../src/game/RunRecap';

afterEach(() => vi.unstubAllGlobals());

describe('Run recap', () => {
  it('accumulates active time, damage and weak-point hits without mutating earlier snapshots', () => {
    const metrics = new RunMetrics();
    metrics.step(59.8);
    metrics.recordDamage(15);
    const earlier = metrics.summarize();
    metrics.step(1.7);
    metrics.recordDamage(22);
    metrics.recordWeakPointHit();
    metrics.recordWeakPointHit();

    expect(earlier).toEqual({ clearTimeTenths: 598, damageTaken: 15, weakPointHits: 0 });
    expect(metrics.summarize()).toEqual({
      clearTimeTenths: 615,
      damageTaken: 37,
      weakPointHits: 2,
    });
    expect(formatClearTime(615)).toBe('1:01.5');
  });

  it('snapshots and restores metrics at the Vault checkpoint', () => {
    const metrics = new RunMetrics();
    expect(metrics.restoreCheckpoint()).toBe(false);

    metrics.step(42.3);
    metrics.recordDamage(15);
    metrics.saveCheckpoint();

    // Damage and weak-point hits from a failed Vault attempt should roll back.
    metrics.step(18.5);
    metrics.recordDamage(85);
    metrics.recordWeakPointHit();
    metrics.recordWeakPointHit();

    expect(metrics.restoreCheckpoint()).toBe(true);
    expect(metrics.summarize()).toEqual({
      clearTimeTenths: 423,
      damageTaken: 15,
      weakPointHits: 0,
    });
  });

  it('loads the fastest clear across sessions and saves only faster times', () => {
    const stored = new Map<string, string>([['lanternhold_best_clear_tenths_v1', '1000']]);
    const setItem = vi.fn((key: string, value: string) => stored.set(key, value));
    vi.stubGlobal('window', {
      localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem },
    });

    expect(new ClearTimeRecord().record(1220)).toEqual({
      bestTimeTenths: 1220,
      newPersonalBest: true,
    });
    const reloaded = new ClearTimeRecord();
    expect(reloaded.record(1400)).toEqual({ bestTimeTenths: 1220, newPersonalBest: false });
    expect(reloaded.record(1220)).toEqual({ bestTimeTenths: 1220, newPersonalBest: false });
    expect(setItem).toHaveBeenCalledOnce();
    expect(reloaded.record(1180)).toEqual({ bestTimeTenths: 1180, newPersonalBest: true });
    expect(setItem).toHaveBeenCalledTimes(2);
  });

  it('keeps the best result for the session if storage fails', () => {
    vi.stubGlobal('window', {
      get localStorage() {
        throw new Error('Storage disabled');
      },
    });
    const record = new ClearTimeRecord();
    expect(record.record(1290)).toEqual({ bestTimeTenths: 1290, newPersonalBest: true });
    expect(record.record(1540)).toEqual({ bestTimeTenths: 1290, newPersonalBest: false });
  });
});
