import { describe, expect, it, vi } from 'vitest';
import { PROWLER, SIMULATION, VAULT_GUARDIAN } from '../../src/config/balance';
import { Prowler, VaultGuardian, type EnemyStepContext } from '../../src/entities/Enemy';
import { DoorGate } from '../../src/entities/Interactables';
import { makeBoxFromCenter } from '../../src/physics/collision';
import { NavGrid } from '../../src/physics/navgrid';

vi.mock('../../src/level/ProceduralTextures', async () => {
  const { Texture } = await import('three');
  return {
    createContactShadowTexture: () => new Texture(),
    createDoorTextures: () => ({ map: new Texture(), normalMap: new Texture(), roughnessMap: new Texture() }),
  };
});

function createContext(overrides: Partial<EnemyStepContext> = {}): EnemyStepContext {
  const bounds = { minX: -8, maxX: 8, minZ: -25, maxZ: -13 };
  const colliders = overrides.colliders ?? [];
  return {
    dt: SIMULATION.fixedStepSeconds,
    playerX: 0,
    playerZ: -17.5,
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
    ...overrides,
  };
}

describe('Door shadow invalidation', () => {
  it('reports the final movement step and then reports that the panel is stationary', () => {
    const door = new DoorGate({ id: 'test', x: 0, z: 0, width: 4, depth: 0.6 });
    expect(door.isClosed).toBe(true);
    expect(door.step(1)).toBe(false);
    door.setOpen(true);
    expect(door.isClosed).toBe(false);
    expect(door.step(0.5)).toBe(true);
    expect(door.step(0.5)).toBe(true);
    expect(door.step(0.5)).toBe(false);
    door.setOpen(false);
    expect(door.isClosed).toBe(false);
    expect(door.step(0.5)).toBe(true);
    expect(door.isClosed).toBe(false);
    expect(door.step(0.5)).toBe(true);
    expect(door.isClosed).toBe(true);
  });
});

describe('Prowler melee', () => {
  it('keeps the experimental contact shadow on the floor during a defeat flip', () => {
    const guardian = new VaultGuardian('vg', 0, -19.2, { minX: -8, maxX: 8, minZ: -25, maxZ: -13 });
    guardian.enableFloorContactShadow();
    const decal = guardian.group.children.at(-1)!;
    guardian.applyDamage(VAULT_GUARDIAN.maxHealth, 0, -15);
    guardian.step(createContext());
    expect(decal.parent).toBe(guardian.group);
    expect(decal.position.y).toBe(0.025);
    expect(decal.rotation.x).toBeCloseTo(-Math.PI / 2);
  });
  it('winds up and hits when the player stays within reach', () => {
    const prowler = new Prowler('p1', 0, -19, { zone: { minX: -8, maxX: 8, minZ: -25, maxZ: -13 } });
    const ctx = createContext({ playerX: 0, playerZ: -17.5 });

    // Patrol -> chase -> windup
    prowler.step(ctx);
    prowler.step(ctx);
    expect(prowler.state).toBe('windup');
    expect(ctx.onProwlerWindup).toHaveBeenCalledOnce();

    for (let i = 0; i < 55; i++) prowler.step(ctx);
    expect(ctx.onProwlerSwing).toHaveBeenCalledOnce();
    expect(ctx.onMeleeHitPlayer).toHaveBeenCalledWith(PROWLER.damage);
    expect(prowler.state).toBe('recovery');
  });

  it('misses when the player steps out of melee reach during windup', () => {
    const prowler = new Prowler('p1', 0, -19, { zone: { minX: -8, maxX: 8, minZ: -25, maxZ: -13 } });
    const ctx = createContext({ playerX: 0, playerZ: -17.5 });

    prowler.step(ctx);
    prowler.step(ctx);
    expect(prowler.state).toBe('windup');

    // Player backs out of melee reach before the swing resolves
    ctx.playerZ = -14.0;
    for (let i = 0; i < 55; i++) prowler.step(ctx);
    expect(ctx.onProwlerSwing).toHaveBeenCalledOnce();
    expect(ctx.onMeleeHitPlayer).not.toHaveBeenCalled();
    expect(prowler.state).toBe('recovery');
  });
});

describe('VaultGuardian', () => {
  const arena = { minX: -7.5, maxX: 7.5, minZ: -25.4, maxZ: -13.4 };

  it('only accepts damage from inside the Vault arena', () => {
    const guardian = new VaultGuardian('vg', 0, -19.2, arena);
    expect(guardian.canTakeDamageFrom(0, -11.0)).toBe(false);
    expect(guardian.canTakeDamageFrom(0, -14.0)).toBe(true);
  });

  it('exposes its rear weak point when stunned and only registers hits from behind', () => {
    const wall = makeBoxFromCenter(0, -13.0, 4, 1);
    const guardian = new VaultGuardian('vg', 0, -19.2, arena);
    const ctx = createContext({ playerX: 0, playerZ: -14.5, colliders: [wall] });

    // Start charge windup toward +Z
    guardian.step(ctx);
    expect(ctx.onGuardianCharge).toHaveBeenCalledWith('windup', 0, -19.2);

    // Move player aside so Guardian crashes into the south wall and becomes stunned
    ctx.playerX = 4.5;
    for (let i = 0; i < 120; i++) guardian.step(ctx);
    expect(ctx.onGuardianCharge).toHaveBeenCalledWith('crash', expect.any(Number), expect.any(Number));

    // Shot from in front (+Z) should not hit the back weak point
    const frontHit = guardian.getWeakPointHit(
      { x: guardian.x, y: 1.8, z: guardian.z + 3 },
      { x: 0, y: 0, z: -1 },
      20,
    );
    expect(frontHit).toBeNull();

    // Shot from behind (-Z) aimed at the exposed crystal should hit
    const backHit = guardian.getWeakPointHit(
      { x: guardian.x, y: 1.9, z: guardian.z - 3 },
      { x: 0, y: 0, z: 1 },
      20,
    );
    expect(backHit).not.toBeNull();
  });

  it('preserves its boss scale during the defeat flip animation', () => {
    const guardian = new VaultGuardian('vg', 0, -19.2, arena);
    const ctx = createContext();

    const res = guardian.applyDamage(VAULT_GUARDIAN.maxHealth, 0, -15);
    expect(res.defeatedNow).toBe(true);

    guardian.step(ctx);
    const visualRoot = guardian.group.children[0];
    expect(visualRoot.scale.x).toBeCloseTo(VAULT_GUARDIAN.scale, 3);
    expect(visualRoot.scale.y).toBeCloseTo(VAULT_GUARDIAN.scale, 3);
  });
});
