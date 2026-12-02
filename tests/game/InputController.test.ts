import { afterEach, describe, expect, it, vi } from 'vitest';
import { InputController } from '../../src/game/InputController';

function createInput(requestPointerLock: (options?: PointerLockOptions) => Promise<void> | void) {
  const document = Object.assign(new EventTarget(), {
    pointerLockElement: null as HTMLCanvasElement | null,
  });
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', new EventTarget());

  const canvas = { requestPointerLock } as HTMLCanvasElement;
  const onStartOrResume = vi.fn();
  const onPointerLockMessage = vi.fn();
  const input = new InputController(canvas, {
    isPlaying: () => false,
    onPause: vi.fn(),
    onToggleMinimap: vi.fn(),
    onUnlockAudio: vi.fn(),
    onStartOrResume,
    onPointerLockMessage,
  });
  return { canvas, document, input, onStartOrResume, onPointerLockMessage };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Pointer Lock', () => {
  it('falls back to standard capture when the raw request fires an error event and rejects', async () => {
    const requestPointerLock = vi.fn<HTMLElement['requestPointerLock']>();
    const { canvas, document, input, onStartOrResume, onPointerLockMessage } =
      createInput(requestPointerLock);
    requestPointerLock
      .mockImplementationOnce(async () => {
        await Promise.resolve();
        document.dispatchEvent(new Event('pointerlockerror'));
        throw new DOMException('Raw mouse input unsupported', 'NotSupportedError');
      })
      .mockImplementationOnce(async () => {
        document.pointerLockElement = canvas;
        document.dispatchEvent(new Event('pointerlockchange'));
      });

    const prepare = vi.fn();
    input.requestStartOrResume(prepare);
    await vi.waitFor(() => expect(onStartOrResume).toHaveBeenCalledExactlyOnceWith(prepare));
    expect(requestPointerLock.mock.calls).toEqual([[{ unadjustedMovement: true }], []]);
    expect(onPointerLockMessage).toHaveBeenCalledExactlyOnceWith('');
  });

  it('reports an event-only failure and lets the user retry', () => {
    const requestPointerLock = vi.fn();
    const { canvas, document, input, onStartOrResume, onPointerLockMessage } =
      createInput(requestPointerLock);
    input.requestStartOrResume();
    document.dispatchEvent(new Event('pointerlockerror'));
    expect(onPointerLockMessage).toHaveBeenLastCalledWith(expect.stringContaining('blocked'));

    input.requestStartOrResume();
    document.pointerLockElement = canvas;
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(requestPointerLock).toHaveBeenCalledTimes(2);
    expect(onStartOrResume).toHaveBeenCalledOnce();
  });
});
