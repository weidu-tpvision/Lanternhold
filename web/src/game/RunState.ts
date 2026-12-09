import { Encounter, type EncounterId } from './Encounter';

export type RunPhase = 'exploring' | 'vault_open' | 'escaping' | 'won' | 'lost';
export type SealId = 'blue' | 'amber';

export interface RunStateEvents {
  encounterCleared?: EncounterId;
  vaultOpened?: boolean;
  maraFreed?: boolean;
  exitOpened?: boolean;
  won?: boolean;
}

/**
 * Pure run-scoped progression state machine for Lanternhold.
 * Validates legal phase transitions, prevents duplicate seal or enemy credit,
 * and derives plain-language player objectives.
 */
export class RunState {
  public phase: RunPhase = 'exploring';
  public stars = 0;
  public maraFreed = false;
  public checkpointArmed = false;
  public checkpointStars = 0;

  public readonly activatedSeals = new Set<SealId>();
  private readonly creditedEnemyIds = new Set<string>();
  private preVaultStars = 0;
  public readonly encounters: Record<EncounterId, Encounter>;

  constructor(encounterEnemyIds: Record<EncounterId, readonly string[]>) {
    this.encounters = {
      hub: new Encounter('hub', encounterEnemyIds.hub),
      cistern: new Encounter('cistern', encounterEnemyIds.cistern),
      forge: new Encounter('forge', encounterEnemyIds.forge),
      vault: new Encounter('vault', encounterEnemyIds.vault),
      escape: new Encounter('escape', encounterEnemyIds.escape),
    };
  }

  public get wingsOpen(): boolean {
    return this.encounters.hub.isCleared;
  }

  public get vaultOpen(): boolean {
    return this.activatedSeals.has('blue') && this.activatedSeals.has('amber');
  }

  public get exitOpen(): boolean {
    return this.maraFreed && this.encounters.escape.isCleared;
  }

  public isSealUnlocked(sealId: SealId): boolean {
    const encId: EncounterId = sealId === 'blue' ? 'cistern' : 'forge';
    return this.encounters[encId].isCleared;
  }

  public isMaraCellUnlocked(): boolean {
    return this.encounters.vault.isCleared;
  }

  /**
   * Consumes a single enemy defeat event. Stars and encounter progress
   * are updated independently and guarded against duplicate delivery.
   */
  public recordEnemyDefeated(
    encounterId: EncounterId,
    enemyId: string,
    starValue: number,
  ): { starsAdded: number; events: RunStateEvents } {
    const events: RunStateEvents = {};
    let starsAdded = 0;

    if (!this.creditedEnemyIds.has(enemyId)) {
      this.creditedEnemyIds.add(enemyId);
      this.stars += starValue;
      if (encounterId === 'hub' || encounterId === 'cistern' || encounterId === 'forge') {
        this.preVaultStars += starValue;
      }
      starsAdded = starValue;
    }

    const clearedNow = this.encounters[encounterId].markEnemyDefeated(enemyId);
    if (clearedNow) {
      events.encounterCleared = encounterId;
      if (encounterId === 'escape' && this.maraFreed) {
        events.exitOpened = true;
      }
    }

    return { starsAdded, events };
  }

  public tryActivateSeal(sealId: SealId): { activated: boolean; events: RunStateEvents } {
    const events: RunStateEvents = {};
    if (this.phase === 'won' || this.phase === 'lost') {
      return { activated: false, events };
    }
    if (!this.isSealUnlocked(sealId) || this.activatedSeals.has(sealId)) {
      return { activated: false, events };
    }

    this.activatedSeals.add(sealId);
    if (this.vaultOpen && this.phase === 'exploring') {
      this.phase = 'vault_open';
      events.vaultOpened = true;
    }

    return { activated: true, events };
  }

  public tryFreeMara(): { freed: boolean; events: RunStateEvents } {
    const events: RunStateEvents = {};
    if (this.phase !== 'vault_open' || this.maraFreed || !this.isMaraCellUnlocked()) {
      return { freed: false, events };
    }

    this.maraFreed = true;
    this.phase = 'escaping';
    events.maraFreed = true;
    if (this.encounters.escape.isCleared) {
      events.exitOpened = true;
    }
    return { freed: true, events };
  }

  public tryWin(playerAlive: boolean): boolean {
    if (!playerAlive) return false;
    if (this.phase !== 'escaping' || !this.exitOpen) return false;
    this.phase = 'won';
    return true;
  }

  public markLost(): void {
    if (this.phase !== 'won') {
      this.phase = 'lost';
    }
  }

  /**
   * Arms the Vault entrance checkpoint once when the player enters the Vault.
   * Records pre-vault stars so failed attempts cannot double-score monsters.
   */
  public armVaultCheckpoint(): boolean {
    if (this.checkpointArmed || this.phase !== 'vault_open') {
      return false;
    }
    this.checkpointArmed = true;
    this.checkpointStars = this.preVaultStars;
    return true;
  }

  /**
   * Restores the exact Vault-entry checkpoint configuration:
   * - Hub, Cistern, and Forge cleared with both seals active
   * - Vault and Escape encounters reset, Mara still in cell
   * - Stars restored to checkpoint snapshot and post-checkpoint enemy credits cleared
   */
  public restoreVaultCheckpoint(): boolean {
    if (!this.checkpointArmed) return false;

    this.phase = 'vault_open';
    this.maraFreed = false;
    this.activatedSeals.add('blue');
    this.activatedSeals.add('amber');

    this.encounters.hub.forceCleared();
    this.encounters.cistern.forceCleared();
    this.encounters.forge.forceCleared();
    this.encounters.vault.reset();
    this.encounters.escape.reset();

    // Clear credits for vault & escape enemies so they can be scored cleanly on retry
    for (const id of this.encounters.vault.getEnemyIds()) {
      this.creditedEnemyIds.delete(id);
    }
    for (const id of this.encounters.escape.getEnemyIds()) {
      this.creditedEnemyIds.delete(id);
    }

    this.stars = this.checkpointStars;
    return true;
  }

  public getObjectiveText(): string {
    if (this.phase === 'won') {
      return 'You rescued Princess Mara and escaped Lanternhold!';
    }
    if (this.phase === 'lost') {
      return 'Defeated — try again!';
    }
    if (!this.encounters.hub.isCleared) {
      return 'Defeat the monster in the central hub to open the wings';
    }
    if (this.phase === 'exploring') {
      const hasBlue = this.activatedSeals.has('blue');
      const hasAmber = this.activatedSeals.has('amber');
      if (!hasBlue && !hasAmber) {
        return 'Activate the Blue Cistern and Amber Forge seals (in either order)';
      }
      if (!hasBlue) {
        return 'Find and activate the Blue Cistern seal';
      }
      if (!hasAmber) {
        return 'Find and activate the Amber Forge seal';
      }
    }
    if (this.phase === 'vault_open') {
      if (!this.encounters.vault.isCleared) {
        return 'Enter the Vault and defeat the Guardian';
      }
      return 'Press E at the cell to free Princess Mara';
    }
    // escaping
    if (!this.exitOpen) {
      return this.encounters.escape.remainingCount === 1
        ? 'One guard remains. Defeat it to open the exit.'
        : 'Follow Mara’s lanterns and defeat both exit guards';
    }
    return 'The exit gate is open — escape Lanternhold with Mara!';
  }
}
