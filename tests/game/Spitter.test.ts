import { describe, expect, it, vi } from 'vitest';
import { SIMULATION } from '../../src/config/balance';
import { Spitter, type EnemyStepContext } from '../../src/entities/Enemy';
import { makeBoxFromCenter } from '../../src/physics/collision';
import { NavGrid } from '../../src/physics/navgrid';

vi.mock('../../src/level/ProceduralTextures', async () => {
  const { Texture } = await import('three');
  return { createContactShadowTexture: () => new Texture() };
});

function setUpWindup() {
  const bounds = { minX: -8, maxX: 8, minZ: -8, maxZ: 8 };
  const colliders = [makeBoxFromCenter(1.5, 2.5, 1, 1)];
  const spitter = new Spitter('spitter', 0, 0, { zone: bounds });
  const ctx: EnemyStepContext = {
    dt: SIMULATION.fixedStepSeconds,
    playerX: 0,
    playerZ: 5,
    playerAlive: true,
    colliders,
    navGrid: new NavGrid(bounds, colliders),
    onMeleeHitPlayer: vi.fn(),
    onSpawnOrb: vi.fn(),
    onProwlerWindup: vi.fn(),
    onProwlerSwing: vi.fn(),
    onSpitterWindup: vi.fn(),
    onSpitterFire: vi.fn(),
    onGuardianCharge: vi.fn(),
  };
  spitter.step(ctx);
  spitter.step(ctx);
  expect(spitter.state).toBe('windup');
  expect(ctx.onSpitterWindup).toHaveBeenCalledOnce();
  return { spitter, ctx };
}

describe('Spitter release', () => {
  it('fires down an open lane at the end of the windup', () => {
    const { spitter, ctx } = setUpWindup();
    for (let frame = 0; frame < 65; frame++) spitter.step(ctx);
    expect(ctx.onSpawnOrb).toHaveBeenCalledOnce();
    expect(ctx.onSpitterFire).toHaveBeenCalledOnce();
    expect(spitter.state).toBe('recovery');
  });

  it('enters recovery without firing if the player takes cover during the windup', () => {
    const { spitter, ctx } = setUpWindup();
    for (let frame = 0; frame < 30; frame++) spitter.step(ctx);
    ctx.playerX = 3;
    for (let frame = 0; frame < 35; frame++) spitter.step(ctx);
    expect(ctx.onSpawnOrb).not.toHaveBeenCalled();
    expect(ctx.onSpitterFire).not.toHaveBeenCalled();
    expect(spitter.state).toBe('recovery');
  });
});
