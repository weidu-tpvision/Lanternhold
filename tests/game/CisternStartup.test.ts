import { Group } from 'three';
import { expect, it, vi } from 'vitest';

const { start, setCisternArch, loadCisternArch } = vi.hoisted(() => ({
  start: vi.fn(),
  setCisternArch: vi.fn(),
  loadCisternArch: vi.fn(),
}));

vi.mock('../../src/Game', () => ({
  Game: class {
    start = start;
    setCisternArch = setCisternArch;
  },
}));
vi.mock('../../src/level/CisternArch', () => ({ loadCisternArch }));

it('starts the game while the optional Cistern model is still loading', async () => {
  let resolveArch!: (arch: Group) => void;
  loadCisternArch.mockReturnValue(
    new Promise<Group>((resolve) => {
      resolveArch = resolve;
    }),
  );
  vi.stubGlobal('document', { getElementById: () => ({}) });

  try {
    await import('../../src/main');
    expect(start).toHaveBeenCalledOnce();
    expect(setCisternArch).not.toHaveBeenCalled();

    const arch = new Group();
    resolveArch(arch);
    await vi.waitFor(() => expect(setCisternArch).toHaveBeenCalledWith(arch));
  } finally {
    vi.unstubAllGlobals();
  }
});
