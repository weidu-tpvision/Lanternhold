import { describe, expect, it } from 'vitest';
import { SIMULATION, VAULT_GUARDIAN } from '../../src/config/balance';
import { GuardianCharge } from '../../src/game/GuardianCharge';
import { makeBoxFromCenter, type Vec2XZ } from '../../src/physics/collision';

const arena = { minX: -7.5, maxX: 7.5, minZ: -8, maxZ: 8 };
const radius = 0.675;
const start = { x: 0, z: 0 };
const pillar = makeBoxFromCenter(0, 5, 1.2, 1.2);

function finishCharge(charge: GuardianCharge, player: Vec2XZ) {
  const events = [];
  for (let frame = 0; frame < 120 && charge.phase === 'charging'; frame++) {
    const event = charge.step(SIMULATION.fixedStepSeconds, player, radius);
    if (event) events.push(event);
  }
  return events;
}

describe('Vault Guardian charge', () => {
  it('locks the announced heading, stops at a pillar and gives the dodging player a stun window', () => {
    const charge = new GuardianCharge();
    expect(charge.begin(start, { x: 0, z: 3 }, radius, arena, [pillar])).toBe(true);
    expect(charge.distance).toBeCloseTo(pillar.minZ - radius);
    expect(charge.begin(start, { x: 3, z: 0 }, radius, arena, [pillar])).toBe(false);
    expect(charge.step(0.7, { x: 2, z: 3 }, radius)).toBeUndefined();
    expect(charge.phase).toBe('windup');
    expect(charge.step(0.35, { x: 2, z: 3 }, radius)).toBe('launch');

    expect(finishCharge(charge, { x: 2, z: 3 })).toEqual(['crash']);
    expect(charge.position.x).toBeCloseTo(0);
    expect(charge.position.z).toBeCloseTo(pillar.minZ - radius);
    expect(charge.phase).toBe('stunned');
    charge.step(VAULT_GUARDIAN.stunSeconds, null, radius);
    expect(charge.phase).toBe('ready');
  });

  it('deals one hit when the player stays in the lane, and recovers without exposing the crystal', () => {
    const charge = new GuardianCharge();
    const player = { x: 0, z: 3 };
    expect(charge.begin(start, player, radius, arena, [pillar])).toBe(true);
    charge.step(VAULT_GUARDIAN.windupSeconds, player, radius);
    expect(finishCharge(charge, player)).toEqual(['hit']);
    expect(charge.position.z).toBeLessThan(player.z);
    expect(charge.phase).toBe('recovering');
    expect(charge.step(VAULT_GUARDIAN.recoverySeconds, player, radius)).toBeUndefined();
    expect(charge.phase).toBe('ready');
  });

  it('stops at the arena limit without stunning when the lane contains no stone', () => {
    const charge = new GuardianCharge();
    expect(charge.begin(start, { x: 0, z: -5 }, radius, arena, [pillar])).toBe(true);
    charge.step(VAULT_GUARDIAN.windupSeconds, null, radius);
    expect(finishCharge(charge, { x: 3, z: -5 })).toEqual([]);
    expect(charge.position.z).toBeCloseTo(arena.minZ);
    expect(charge.phase).toBe('recovering');
  });

  it('lets solid cover stop the charge before it can hit the player behind it', () => {
    const charge = new GuardianCharge();
    expect(charge.begin(start, { x: 0, z: 3 }, radius, arena, [pillar])).toBe(true);
    const behindPillar = { x: 0, z: 6.2 };
    charge.step(VAULT_GUARDIAN.windupSeconds, behindPillar, radius);
    expect(finishCharge(charge, behindPillar)).toEqual(['crash']);
    expect(charge.phase).toBe('stunned');
  });
});
