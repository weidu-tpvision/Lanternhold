import { describe, expect, it } from 'vitest';
import { RunState } from '../../src/game/RunState';
import { isInVaultCheckpointArea } from '../../src/level/LanternholdData';

describe('Vault checkpoint area', () => {
  it('only includes the section of the Vault entrance beyond the threshold', () => {
    expect(isInVaultCheckpointArea(0, -11.5)).toBe(true);
    expect(isInVaultCheckpointArea(-1.5, -12.06)).toBe(true);
    expect(isInVaultCheckpointArea(0, -11.49)).toBe(false);
    expect(isInVaultCheckpointArea(0, -19)).toBe(false);
    expect(isInVaultCheckpointArea(13.75, -12.06)).toBe(false);
  });
});

function createStandardRun(): RunState {
  return new RunState({
    hub: ['hub-p1'],
    cistern: ['cis-p1', 'cis-p2'],
    forge: ['frg-p1', 'frg-s1'],
    vault: ['vlt-boss'],
    escape: ['esc-p1', 'esc-s1'],
  });
}

describe('RunState progression', () => {
  it('supports completing the full run in blue-then-amber seal order', () => {
    const run = createStandardRun();
    expect(run.wingsOpen).toBe(false);

    // Clear hub
    const hubRes = run.recordEnemyDefeated('hub', 'hub-p1', 1);
    expect(hubRes.starsAdded).toBe(1);
    expect(run.wingsOpen).toBe(true);

    // Blue seal stays locked while a Cistern monster is alive
    run.recordEnemyDefeated('cistern', 'cis-p1', 1);
    expect(run.isSealUnlocked('blue')).toBe(false);
    expect(run.tryActivateSeal('blue').activated).toBe(false);

    // Clear remaining Cistern monster and activate blue seal
    run.recordEnemyDefeated('cistern', 'cis-p2', 1);
    expect(run.tryActivateSeal('blue').activated).toBe(true);
    // Duplicate activation does not open vault
    expect(run.tryActivateSeal('blue').activated).toBe(false);
    expect(run.vaultOpen).toBe(false);

    // Clear Forge and activate amber seal -> opens vault
    run.recordEnemyDefeated('forge', 'frg-p1', 1);
    run.recordEnemyDefeated('forge', 'frg-s1', 1);
    const amber = run.tryActivateSeal('amber');
    expect(amber.activated).toBe(true);
    expect(amber.events.vaultOpened).toBe(true);
    expect(run.phase).toBe('vault_open');

    // Mara stays locked until Vault Guardian is defeated
    expect(run.tryFreeMara().freed).toBe(false);
    run.recordEnemyDefeated('vault', 'vlt-boss', 3);
    const rescue = run.tryFreeMara();
    expect(rescue.freed).toBe(true);
    expect(run.phase).toBe('escaping');
    expect(run.exitOpen).toBe(false);

    // Pre-registered escape encounter requires both enemies defeated
    run.recordEnemyDefeated('escape', 'esc-p1', 1);
    expect(run.exitOpen).toBe(false);
    expect(run.tryWin(true)).toBe(false);

    const escDone = run.recordEnemyDefeated('escape', 'esc-s1', 1);
    expect(escDone.events.exitOpened).toBe(true);
    expect(run.exitOpen).toBe(true);

    // Living player crossing exit wins immediately
    expect(run.tryWin(false)).toBe(false);
    expect(run.tryWin(true)).toBe(true);
    expect(run.phase).toBe('won');
    expect(run.stars).toBe(10);
  });

  it('supports amber-then-blue seal order and ignores duplicate enemy defeat credit', () => {
    const run = createStandardRun();
    run.recordEnemyDefeated('hub', 'hub-p1', 1);
    // Duplicate defeat signal must not add stars twice
    const dup = run.recordEnemyDefeated('hub', 'hub-p1', 1);
    expect(dup.starsAdded).toBe(0);
    expect(run.stars).toBe(1);

    run.recordEnemyDefeated('forge', 'frg-p1', 1);
    run.recordEnemyDefeated('forge', 'frg-s1', 1);
    expect(run.tryActivateSeal('amber').activated).toBe(true);
    expect(run.vaultOpen).toBe(false);

    run.recordEnemyDefeated('cistern', 'cis-p1', 1);
    run.recordEnemyDefeated('cistern', 'cis-p2', 1);
    const blue = run.tryActivateSeal('blue');
    expect(blue.activated).toBe(true);
    expect(blue.events.vaultOpened).toBe(true);
    expect(run.phase).toBe('vault_open');
  });

  it('arms the vault checkpoint once and restores exact pre-vault state without double-scoring', () => {
    const run = createStandardRun();
    // Pre-vault progress (5 stars total: 1 hub + 2 cistern + 2 forge)
    run.recordEnemyDefeated('hub', 'hub-p1', 1);
    run.recordEnemyDefeated('cistern', 'cis-p1', 1);
    run.recordEnemyDefeated('cistern', 'cis-p2', 1);
    run.tryActivateSeal('blue');
    run.recordEnemyDefeated('forge', 'frg-p1', 1);
    run.recordEnemyDefeated('forge', 'frg-s1', 1);
    run.tryActivateSeal('amber');
    expect(run.stars).toBe(5);

    // Arm checkpoint once
    expect(run.armVaultCheckpoint()).toBe(true);
    expect(run.armVaultCheckpoint()).toBe(false);
    expect(run.checkpointStars).toBe(5);

    // Defeat guardian (now 8 stars), free Mara, defeat 1 escape monster (9 stars), then lose
    run.recordEnemyDefeated('vault', 'vlt-boss', 3);
    run.tryFreeMara();
    run.recordEnemyDefeated('escape', 'esc-p1', 1);
    expect(run.stars).toBe(9);
    expect(run.exitOpen).toBe(false);
    expect(run.getObjectiveText()).toContain('One guard remains');
    run.markLost();

    // Retry from Vault checkpoint
    expect(run.restoreVaultCheckpoint()).toBe(true);
    expect(run.phase).toBe('vault_open');
    expect(run.stars).toBe(5);
    expect(run.maraFreed).toBe(false);
    expect(run.vaultOpen).toBe(true);
    expect(run.encounters.vault.isCleared).toBe(false);
    expect(run.encounters.escape.isCleared).toBe(false);

    // Re-defeating the Vault Guardian awards 3 stars cleanly (total 8, not 11)
    const retryBoss = run.recordEnemyDefeated('vault', 'vlt-boss', 3);
    expect(retryBoss.starsAdded).toBe(3);
    expect(run.stars).toBe(8);
  });

  it('excludes Guardian stars earned before crossing the checkpoint threshold', () => {
    const run = createStandardRun();
    run.recordEnemyDefeated('hub', 'hub-p1', 1);
    run.recordEnemyDefeated('cistern', 'cis-p1', 1);
    run.recordEnemyDefeated('cistern', 'cis-p2', 1);
    run.recordEnemyDefeated('forge', 'frg-p1', 1);
    run.recordEnemyDefeated('forge', 'frg-s1', 1);
    run.tryActivateSeal('blue');
    run.tryActivateSeal('amber');
    run.recordEnemyDefeated('vault', 'vlt-boss', 3);
    expect(run.stars).toBe(8);

    expect(run.armVaultCheckpoint()).toBe(true);
    expect(run.restoreVaultCheckpoint()).toBe(true);
    expect(run.stars).toBe(5);
    expect(run.recordEnemyDefeated('vault', 'vlt-boss', 3).starsAdded).toBe(3);
    expect(run.stars).toBe(8);
  });
});
