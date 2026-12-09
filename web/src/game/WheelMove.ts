export const DEFAULT_WHEEL_MOVE_HOLD_SECONDS = 0.22;

export type WheelMoveDirection = -1 | 0 | 1;

/**
 * Converts discrete mouse wheel scroll events into a fixed-duration forward/backward
 * movement hold that decays inside the deterministic 60 Hz simulation loop.
 */
export class WheelMoveController {
  private direction: WheelMoveDirection = 0;
  private remainingSeconds = 0;

  constructor(private readonly holdSeconds = DEFAULT_WHEEL_MOVE_HOLD_SECONDS) {}

  public get forward(): boolean {
    return this.direction > 0;
  }

  public get backward(): boolean {
    return this.direction < 0;
  }

  public pushWheelDelta(deltaY: number): boolean {
    if (!Number.isFinite(deltaY) || deltaY === 0) return false;
    this.direction = deltaY < 0 ? 1 : -1;
    this.remainingSeconds = this.holdSeconds;
    return true;
  }

  public step(dtSeconds: number): void {
    if (this.remainingSeconds <= 0) return;
    const safeDt = Math.max(0, dtSeconds);
    this.remainingSeconds = Math.max(0, this.remainingSeconds - safeDt);
    if (this.remainingSeconds === 0) {
      this.direction = 0;
    }
  }

  public reset(): void {
    this.direction = 0;
    this.remainingSeconds = 0;
  }
}
