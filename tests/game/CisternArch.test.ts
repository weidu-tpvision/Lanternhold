import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { PLAYER } from '../../src/config/balance';
import {
  CISTERN_ARCH_POSITION,
  createCisternArch,
  createCisternArchColliders,
  loadCisternArch,
} from '../../src/level/CisternArch';
import { LEVEL_WALLS } from '../../src/level/LanternholdData';
import { makeBoxFromCenter, moveWithSlide } from '../../src/physics/collision';

describe('Cistern arch', () => {
  it('falls back when the model download times out', async () => {
    const timeout = new AbortController();
    const timeoutSignal = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', (_url: URL, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
      }),
    );

    try {
      const loading = loadCisternArch();
      expect(timeoutSignal).toHaveBeenCalledWith(3000);
      timeout.abort(new DOMException('Timed out', 'TimeoutError'));
      await expect(loading).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it('keeps the east shore route open and stops the player at the piers', () => {
    const piers = createCisternArchColliders();
    const walls = LEVEL_WALLS.map(({ x, z, width, depth }) => makeBoxFromCenter(x, z, width, depth));
    const colliders = [...walls, ...piers];
    const { x, z } = CISTERN_ARCH_POSITION;
    const through = moveWithSlide(x, 14.6, 0, 7, PLAYER.radius, colliders);
    expect(through.x).toBeCloseTo(x);
    expect(through.z).toBeCloseTo(21.6);

    for (const pier of piers) {
      const px = (pier.minX + pier.maxX) / 2;
      const blocked = moveWithSlide(px, z - 1.1, 0, 1.5, PLAYER.radius, colliders);
      expect(blocked.z).toBeCloseTo(pier.minZ - PLAYER.radius);
    }
  });

  it('gives each run independent geometry and materials', () => {
    const template = new Group();
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    template.add(mesh);
    const first = createCisternArch(template).children[0] as typeof mesh;
    const second = createCisternArch(template).children[0] as typeof mesh;
    expect(first.geometry).not.toBe(second.geometry);
    expect(first.geometry).not.toBe(mesh.geometry);
    expect(first.material).not.toBe(second.material);
    expect(first.material).not.toBe(mesh.material);
  });
});
