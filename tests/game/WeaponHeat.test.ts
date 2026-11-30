import { describe, expect, it } from 'vitest';
import { RIFLE } from '../../src/config/balance';
import { WeaponHeat } from '../../src/game/WeaponHeat';

describe('Lantern Rifle WeaponHeat', () => {
  it('fires 7 shots before overheating (shot reaching cap still fires)', () => {
    const weapon = new WeaponHeat();
    let shots = 0;
    let overheatedOnShot = -1;

    // Simulate holding trigger in 1/60s steps for 2 seconds
    const dt = 1 / 60;
    for (let i = 0; i < 120; i++) {
      const res = weapon.step(dt, true);
      if (res.fired) {
        shots++;
        if (res.triggeredOverheat) {
          overheatedOnShot = shots;
          break;
        }
      }
    }

    expect(shots).toBe(7);
    expect(overheatedOnShot).toBe(7);
    expect(weapon.overheated).toBe(true);
  });

  it('locks firing during overheat and clears heat completely on recovery', () => {
    const weapon = new WeaponHeat();
    const dt = 1 / 60;

    // Fire until overheated
    while (!weapon.overheated) {
      weapon.step(dt, true);
    }

    // Holding trigger during lock must not fire
    let cleared = false;
    let firedDuringLock = false;
    const lockSteps = Math.ceil((RIFLE.overheatLockSeconds + 0.05) / dt);
    for (let i = 0; i < lockSteps; i++) {
      const res = weapon.step(dt, true);
      if (res.fired && !cleared) firedDuringLock = true;
      if (res.overheatCleared) {
        cleared = true;
        break;
      }
    }

    expect(firedDuringLock).toBe(false);
    expect(cleared).toBe(true);
    expect(weapon.overheated).toBe(false);
    expect(weapon.heat).toBe(0);

    // Next step with trigger held should fire immediately
    const next = weapon.step(dt, true);
    expect(next.fired).toBe(true);
  });

  it('waits coolDelaySeconds before cooling at coolRatePerSecond', () => {
    const weapon = new WeaponHeat();
    const first = weapon.step(1 / 60, true);
    expect(first.fired).toBe(true);
    expect(weapon.heat).toBe(RIFLE.heatPerShot);

    // Wait 0.2s (< 0.35s delay) -> heat should not drop yet
    weapon.step(0.2, false);
    expect(weapon.heat).toBe(RIFLE.heatPerShot);

    // Wait another 0.2s (now past delay) -> heat should start cooling
    weapon.step(0.2, false);
    expect(weapon.heat).toBeLessThan(RIFLE.heatPerShot);
  });
});
