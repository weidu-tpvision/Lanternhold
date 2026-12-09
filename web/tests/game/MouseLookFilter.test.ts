import { describe, expect, it } from 'vitest';
import { MAX_VALID_POINTER_DELTA_PX, MouseLookFilter } from '../../src/game/MouseLookFilter';

describe('MouseLookFilter', () => {
  it('skips the first trusted event after pointer lock and applies later deltas without smoothing by default', () => {
    const filter = new MouseLookFilter();
    filter.onPointerLocked();

    // First trusted event often carries a bogus X11 cursor-warp jump
    filter.push(140, -90, true);
    expect(filter.consume(0.01)).toEqual({ dx: 0, dy: 0 });

    // Subsequent trusted events pass through normally
    filter.push(12, -4, true);
    expect(filter.consume(0.01)).toEqual({ dx: 12, dy: -4 });
    expect(filter.consume(0.01)).toEqual({ dx: 0, dy: 0 });
  });

  it('drops impossible X11 pointer-warp outliers instead of clamping into a snap', () => {
    const filter = new MouseLookFilter(0);
    filter.push(MAX_VALID_POINTER_DELTA_PX + 1, 0, true);
    filter.push(0, -(MAX_VALID_POINTER_DELTA_PX + 50), true);
    expect(filter.consume(0.01)).toEqual({ dx: 0, dy: 0 });

    filter.push(45, -15, true);
    expect(filter.consume(0.01)).toEqual({ dx: 45, dy: -15 });
  });

  it('smooths 125 Hz mouse vs 100 Hz display beat spikes while conserving 100% of total rotation', () => {
    const filter = new MouseLookFilter(0.012);
    // Simulate 125 Hz mouse (8 ms) sampled at 100 Hz (10 ms): 3 frames of 10 px, 1 frame of 20 px
    const rawInputs = [10, 10, 10, 20, 10, 10, 10, 20];
    const outputs: number[] = [];

    for (const dx of rawInputs) {
      filter.push(dx, 0, true);
      outputs.push(filter.consume(0.01).dx);
    }
    // Drain residual after mouse stops
    for (let i = 0; i < 20; i++) {
      outputs.push(filter.consume(0.01).dx);
    }

    // Peak single-frame spike should be well below the raw 20 px beat jump
    expect(Math.max(...outputs)).toBeLessThan(16);

    // Total rotation must be conserved
    const totalIn = rawInputs.reduce((a, b) => a + b, 0);
    const totalOut = outputs.reduce((a, b) => a + b, 0);
    expect(totalOut).toBeCloseTo(totalIn, 5);
  });

  it('applies untrusted synthetic mouse events immediately without skipping or delaying', () => {
    const filter = new MouseLookFilter(0.012);
    filter.onPointerLocked();
    filter.push(120, -30, false);
    expect(filter.consume(0.01)).toEqual({ dx: 120, dy: -30 });
  });
});
