// Older records used capped simulation time and cannot be compared to elapsed play time.
const BEST_TIME_KEY = 'lanternhold_best_clear_tenths_v2';

export interface RunSummary {
  clearTimeTenths: number;
  damageTaken: number;
  weakPointHits: number;
}

export interface VictoryRecap extends RunSummary {
  stars: number;
  bestTimeTenths: number;
  newPersonalBest: boolean;
}

export class RunMetrics {
  private seconds = 0;
  private damage = 0;
  private weakPointHits = 0;
  private checkpoint: { seconds: number; damage: number; weakPointHits: number } | null = null;

  public step(dt: number): void {
    this.seconds += dt;
  }

  public recordDamage(applied: number): void {
    this.damage += applied;
  }

  public recordWeakPointHit(): void {
    this.weakPointHits++;
  }

  public saveCheckpoint(): void {
    this.checkpoint = {
      seconds: this.seconds,
      damage: this.damage,
      weakPointHits: this.weakPointHits,
    };
  }

  public restoreCheckpoint(): boolean {
    if (!this.checkpoint) return false;
    this.seconds = this.checkpoint.seconds;
    this.damage = this.checkpoint.damage;
    this.weakPointHits = this.checkpoint.weakPointHits;
    return true;
  }

  public summarize(): RunSummary {
    return {
      clearTimeTenths: Math.max(1, Math.round(this.seconds * 10)),
      damageTaken: this.damage,
      weakPointHits: this.weakPointHits,
    };
  }
}

export class ClearTimeRecord {
  private sessionBest = Infinity;

  public record(clearTimeTenths: number): Pick<VictoryRecap, 'bestTimeTenths' | 'newPersonalBest'> {
    let previous = this.sessionBest;
    try {
      const saved = Number(window.localStorage.getItem(BEST_TIME_KEY));
      if (Number.isSafeInteger(saved) && saved > 0) {
        previous = Math.min(previous, saved);
      }
    } catch {
      // The session best still works when browser storage is unavailable.
    }

    this.sessionBest = Math.min(previous, clearTimeTenths);
    const newPersonalBest = clearTimeTenths < previous;
    if (newPersonalBest) {
      try {
        window.localStorage.setItem(BEST_TIME_KEY, String(clearTimeTenths));
      } catch {
        // Keep the new record for the rest of the session.
      }
    }
    return { bestTimeTenths: this.sessionBest, newPersonalBest };
  }
}

export function formatClearTime(tenths: number): string {
  const minutes = Math.floor(tenths / 600);
  const seconds = String(Math.floor(tenths / 10) % 60).padStart(2, '0');
  return `${minutes}:${seconds}.${tenths % 10}`;
}
