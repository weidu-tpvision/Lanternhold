import { describe, expect, it } from 'vitest';
import { DEFAULT_WHEEL_MOVE_HOLD_SECONDS, WheelMoveController } from '../../src/game/WheelMove';

describe('WheelMoveController', () => {
  it('starts neutral and ignores zero or non-finite wheel deltas', () => {
    const wheel = new WheelMoveController();
    expect(wheel.forward).toBe(false);
    expect(wheel.backward).toBe(false);

    expect(wheel.pushWheelDelta(0)).toBe(false);
    expect(wheel.pushWheelDelta(Number.NaN)).toBe(false);
    expect(wheel.pushWheelDelta(Number.POSITIVE_INFINITY)).toBe(false);
    expect(wheel.forward).toBe(false);
    expect(wheel.backward).toBe(false);
  });

  it('holds forward on scroll up (negative deltaY) and decays cleanly on fixed steps', () => {
    const wheel = new WheelMoveController(0.2);
    expect(wheel.pushWheelDelta(-120)).toBe(true);
    expect(wheel.forward).toBe(true);
    expect(wheel.backward).toBe(false);

    wheel.step(0.1);
    expect(wheel.forward).toBe(true);

    wheel.step(0.1);
    expect(wheel.forward).toBe(false);
    expect(wheel.backward).toBe(false);
  });

  it('switches direction immediately on scroll down and refreshes hold duration', () => {
    const wheel = new WheelMoveController(DEFAULT_WHEEL_MOVE_HOLD_SECONDS);
    wheel.pushWheelDelta(-100);
    wheel.step(0.15);
    expect(wheel.forward).toBe(true);

    wheel.pushWheelDelta(100);
    expect(wheel.forward).toBe(false);
    expect(wheel.backward).toBe(true);

    wheel.step(0.15);
    expect(wheel.backward).toBe(true);

    wheel.step(0.1);
    expect(wheel.backward).toBe(false);
  });

  it('clears active hold on reset()', () => {
    const wheel = new WheelMoveController();
    wheel.pushWheelDelta(-50);
    expect(wheel.forward).toBe(true);

    wheel.reset();
    expect(wheel.forward).toBe(false);
    expect(wheel.backward).toBe(false);
  });
});
