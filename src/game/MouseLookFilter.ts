export const MAX_VALID_POINTER_DELTA_PX = 250;
export const DEFAULT_MOUSE_SMOOTHING_SECONDS = 0.012;
const RESIDUAL_EPSILON_PX = 1e-3;

export interface LookDelta {
  dx: number;
  dy: number;
}

/**
 * Filters raw Pointer Lock mousemove deltas to eliminate Linux X11 cursor-warp spikes
 * and smooth out mouse-polling vs. display-refresh beat judder (e.g., 125 Hz vs 100 Hz)
 * while conserving 100% of total look rotation.
 */
export class MouseLookFilter {
  private pendingX = 0;
  private pendingY = 0;
  private immediateX = 0;
  private immediateY = 0;
  private skipNextTrustedEvent = false;

  constructor(private readonly smoothingSeconds = DEFAULT_MOUSE_SMOOTHING_SECONDS) {}

  public reset(): void {
    this.pendingX = 0;
    this.pendingY = 0;
    this.immediateX = 0;
    this.immediateY = 0;
    this.skipNextTrustedEvent = false;
  }

  public onPointerLocked(): void {
    this.pendingX = 0;
    this.pendingY = 0;
    this.immediateX = 0;
    this.immediateY = 0;
    this.skipNextTrustedEvent = true;
  }

  public push(dx: number, dy: number, isTrusted = true): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;

    if (!isTrusted) {
      this.immediateX += Math.max(-180, Math.min(180, dx));
      this.immediateY += Math.max(-180, Math.min(180, dy));
      return;
    }

    if (this.skipNextTrustedEvent) {
      this.skipNextTrustedEvent = false;
      return;
    }

    // Discard bogus OS/X11 pointer-warp outliers instead of clamping them into a large snap.
    if (
      Math.abs(dx) > MAX_VALID_POINTER_DELTA_PX ||
      Math.abs(dy) > MAX_VALID_POINTER_DELTA_PX
    ) {
      return;
    }

    this.pendingX += dx;
    this.pendingY += dy;
  }

  public consume(dtSeconds: number): LookDelta {
    let outX = this.immediateX;
    let outY = this.immediateY;
    this.immediateX = 0;
    this.immediateY = 0;

    if (this.pendingX !== 0 || this.pendingY !== 0) {
      const safeDt = Math.max(0, dtSeconds);
      const alpha =
        this.smoothingSeconds <= 0
          ? 1
          : 1 - Math.exp(-safeDt / this.smoothingSeconds);

      const stepX =
        Math.abs(this.pendingX) < RESIDUAL_EPSILON_PX ? this.pendingX : this.pendingX * alpha;
      const stepY =
        Math.abs(this.pendingY) < RESIDUAL_EPSILON_PX ? this.pendingY : this.pendingY * alpha;

      this.pendingX -= stepX;
      this.pendingY -= stepY;

      if (Math.abs(this.pendingX) < RESIDUAL_EPSILON_PX) {
        outX += stepX + this.pendingX;
        this.pendingX = 0;
      } else {
        outX += stepX;
      }

      if (Math.abs(this.pendingY) < RESIDUAL_EPSILON_PX) {
        outY += stepY + this.pendingY;
        this.pendingY = 0;
      } else {
        outY += stepY;
      }
    }

    return { dx: outX, dy: outY };
  }
}
