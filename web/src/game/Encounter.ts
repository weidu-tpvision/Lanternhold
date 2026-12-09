export type EncounterId = 'hub' | 'cistern' | 'forge' | 'vault' | 'escape';

/**
 * Tracks all enemies assigned to a specific encounter and fires a single
 * cleared transition once every registered enemy has been defeated.
 *
 * Pre-registering enemy IDs before spawning ensures delayed arrivals
 * (such as the escape encounter) cannot clear the encounter prematurely.
 */
export class Encounter {
  public readonly id: EncounterId;
  private readonly enemyIds = new Set<string>();
  private readonly defeatedIds = new Set<string>();
  private clearedFlag = false;

  constructor(id: EncounterId, initialEnemyIds: readonly string[] = []) {
    this.id = id;
    for (const enemyId of initialEnemyIds) {
      this.enemyIds.add(enemyId);
    }
  }

  public registerEnemy(enemyId: string): void {
    this.enemyIds.add(enemyId);
  }

  public get totalCount(): number {
    return this.enemyIds.size;
  }

  public get defeatedCount(): number {
    return this.defeatedIds.size;
  }

  public get remainingCount(): number {
    return Math.max(0, this.enemyIds.size - this.defeatedIds.size);
  }

  public get isCleared(): boolean {
    return this.clearedFlag;
  }

  /**
   * Marks an enemy defeated. Returns true ONLY on the transition that clears the encounter.
   */
  public markEnemyDefeated(enemyId: string): boolean {
    if (!this.enemyIds.has(enemyId)) return false;
    if (this.defeatedIds.has(enemyId)) return false;

    this.defeatedIds.add(enemyId);
    if (
      !this.clearedFlag &&
      this.enemyIds.size > 0 &&
      this.defeatedIds.size >= this.enemyIds.size
    ) {
      this.clearedFlag = true;
      return true;
    }
    return false;
  }

  /** Used for checkpoint restoration where pre-vault encounters start already cleared */
  public forceCleared(): void {
    for (const id of this.enemyIds) {
      this.defeatedIds.add(id);
    }
    this.clearedFlag = true;
  }

  /** Resets an encounter to uncleared (used for Vault & Escape on checkpoint retry) */
  public reset(): void {
    this.defeatedIds.clear();
    this.clearedFlag = false;
  }

  public getEnemyIds(): string[] {
    return Array.from(this.enemyIds);
  }
}
