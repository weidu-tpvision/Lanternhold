import { PLAYER, VAULT_GUARDIAN } from '../config/balance';
import type { BoxCollider2D, Vec2XZ } from '../physics/collision';
import { sweepSegmentVsCircle2D, sweepSegmentVsWalls2D } from '../physics/raycast';

type ChargePhase = 'ready' | 'windup' | 'charging' | 'stunned' | 'recovering';
export type GuardianChargeEvent = 'windup' | 'launch' | 'crash';

export class GuardianCharge {
  public phase: ChargePhase = 'ready';
  public remaining = 0;
  public yaw = 0;
  public distance = 0;
  public readonly position: Vec2XZ = { x: 0, z: 0 };
  private direction: Vec2XZ = { x: 0, z: 1 };
  private distanceLeft = 0;
  private endsAtObstacle = false;

  public begin(
    start: Vec2XZ,
    target: Vec2XZ,
    radius: number,
    arena: BoxCollider2D,
    colliders: readonly BoxCollider2D[],
  ): boolean {
    if (this.phase !== 'ready') return false;
    const dx = target.x - start.x;
    const dz = target.z - start.z;
    const length = Math.hypot(dx, dz);
    if (length < VAULT_GUARDIAN.minChargeRange || length > VAULT_GUARDIAN.maxChargeRange) {
      return false;
    }

    const x = dx / length;
    const z = dz / length;
    const xLimit = x === 0 ? Infinity : ((x > 0 ? arena.maxX : arena.minX) - start.x) / x;
    const zLimit = z === 0 ? Infinity : ((z > 0 ? arena.maxZ : arena.minZ) - start.z) / z;
    const range = Math.min(VAULT_GUARDIAN.maxChargeRange, xLimit, zLimit);
    const stop = sweepSegmentVsWalls2D(
      start.x,
      start.z,
      start.x + x * range,
      start.z + z * range,
      colliders,
      radius,
      0,
    );
    const distance = stop === null ? range : range * stop;
    if (distance < 0.3) return false;

    this.position.x = start.x;
    this.position.z = start.z;
    this.direction = { x, z };
    this.yaw = Math.atan2(x, z);
    this.distance = distance;
    this.distanceLeft = distance;
    this.endsAtObstacle = stop !== null;
    this.phase = 'windup';
    this.remaining = VAULT_GUARDIAN.windupSeconds;
    return true;
  }

  public step(
    dt: number,
    player: Vec2XZ | null,
    radius: number,
  ): 'launch' | 'crash' | 'hit' | undefined {
    if (this.phase === 'ready') return;
    if (this.phase !== 'charging') {
      this.remaining = Math.max(0, this.remaining - dt);
      if (this.remaining > 1e-8) return;
      if (this.phase === 'windup') {
        this.phase = 'charging';
        return 'launch';
      }
      this.phase = 'ready';
      return;
    }

    const travel = Math.min(this.distanceLeft, VAULT_GUARDIAN.chargeSpeed * dt);
    const nextX = this.position.x + this.direction.x * travel;
    const nextZ = this.position.z + this.direction.z * travel;
    const hit =
      player &&
      sweepSegmentVsCircle2D(
        this.position.x,
        this.position.z,
        nextX,
        nextZ,
        player.x,
        player.z,
        radius + PLAYER.radius,
      );
    if (hit !== null && (hit < 1 || travel < this.distanceLeft || !this.endsAtObstacle)) {
      this.position.x += this.direction.x * travel * hit;
      this.position.z += this.direction.z * travel * hit;
      this.phase = 'recovering';
      this.remaining = VAULT_GUARDIAN.recoverySeconds;
      return 'hit';
    }

    this.position.x = nextX;
    this.position.z = nextZ;
    this.distanceLeft -= travel;
    if (this.distanceLeft > 1e-8) return;

    this.phase = this.endsAtObstacle ? 'stunned' : 'recovering';
    this.remaining = this.endsAtObstacle
      ? VAULT_GUARDIAN.stunSeconds
      : VAULT_GUARDIAN.recoverySeconds;
    if (this.endsAtObstacle) return 'crash';
  }
}
