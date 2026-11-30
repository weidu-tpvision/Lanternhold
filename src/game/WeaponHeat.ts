import { RIFLE } from '../config/balance';

export interface WeaponStepResult {
  fired: boolean;
  triggeredOverheat: boolean;
  overheatCleared: boolean;
}

/**
 * Pure state machine for the Lantern Rifle fire cadence, heat buildup,
 * passive cooling, and overheat lock recovery.
 */
export class WeaponHeat {
  public heat = 0;
  public overheated = false;
  public overheatTimer = 0;
  private fireCooldown = 0;
  private timeSinceLastShot: number = RIFLE.coolDelaySeconds;

  public reset(): void {
    this.heat = 0;
    this.overheated = false;
    this.overheatTimer = 0;
    this.fireCooldown = 0;
    this.timeSinceLastShot = RIFLE.coolDelaySeconds;
  }

  /** Normalized heat in [0, 1] for HUD and barrel glow */
  public get heatRatio(): number {
    if (this.overheated) {
      return Math.max(0, this.overheatTimer / RIFLE.overheatLockSeconds);
    }
    return Math.min(1, this.heat / RIFLE.maxHeat);
  }

  public step(dt: number, triggerHeld: boolean): WeaponStepResult {
    let fired = false;
    let triggeredOverheat = false;
    let overheatCleared = false;

    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    }

    if (this.overheated) {
      this.overheatTimer -= dt;
      if (this.overheatTimer <= 0) {
        this.overheated = false;
        this.overheatTimer = 0;
        this.heat = 0;
        this.timeSinceLastShot = RIFLE.coolDelaySeconds;
        overheatCleared = true;
      }
      return { fired, triggeredOverheat, overheatCleared };
    }

    if (triggerHeld && this.fireCooldown <= 0) {
      // Shot is accepted (including the shot that reaches or exceeds maxHeat)
      fired = true;
      this.fireCooldown = RIFLE.fireIntervalSeconds;
      this.timeSinceLastShot = 0;
      this.heat += RIFLE.heatPerShot;

      if (this.heat >= RIFLE.maxHeat) {
        this.heat = RIFLE.maxHeat;
        this.overheated = true;
        this.overheatTimer = RIFLE.overheatLockSeconds;
        triggeredOverheat = true;
      }
      return { fired, triggeredOverheat, overheatCleared };
    }

    this.timeSinceLastShot += dt;
    if (this.timeSinceLastShot >= RIFLE.coolDelaySeconds && this.heat > 0) {
      this.heat = Math.max(0, this.heat - RIFLE.coolRatePerSecond * dt);
    }

    return { fired, triggeredOverheat, overheatCleared };
  }
}
