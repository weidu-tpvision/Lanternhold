import type { MovementInput } from '../entities/Player';
import { type LookDelta, MouseLookFilter } from './MouseLookFilter';
import { WheelMoveController } from './WheelMove';

export interface InputControllerCallbacks {
  isPlaying: () => boolean;
  onPause: () => void;
  onToggleMinimap: () => void;
  onStartOrResume: (prepare?: () => void) => void;
  onPointerLockMessage: (message: string) => void;
  onUnlockAudio: () => void;
}

interface PendingPlayRequest {
  prepare?: () => void;
  waitForErrorEvent?: boolean;
}

/**
 * Owns browser keyboard, mouse, wheel, and Pointer Lock input state for gameplay.
 */
export class InputController {
  private readonly keysDown = new Set<string>();
  private readonly eventsAbort = new AbortController();
  private readonly mouseLookFilter = new MouseLookFilter();
  private readonly wheelMove = new WheelMoveController();
  private fireHeld = false;
  private interactRequested = false;
  private pendingPlay?: PendingPlayRequest;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: InputControllerCallbacks,
  ) {
    this.bindEvents();
  }

  private bindEvents(): void {
    const { signal } = this.eventsAbort;

    window.addEventListener(
      'keydown',
      (event) => {
        if (event.code === 'Escape' && this.callbacks.isPlaying()) {
          this.callbacks.onPause();
          return;
        }
        if (event.code === 'Space' && this.callbacks.isPlaying()) {
          event.preventDefault();
        }
        if (event.code === 'KeyE' && !event.repeat && this.callbacks.isPlaying()) {
          this.interactRequested = true;
        }
        if (event.code === 'KeyM' && !event.repeat && this.callbacks.isPlaying()) {
          this.callbacks.onToggleMinimap();
        }
        this.keysDown.add(event.code);
      },
      { signal },
    );

    window.addEventListener(
      'keyup',
      (event) => {
        this.keysDown.delete(event.code);
      },
      { signal },
    );

    window.addEventListener(
      'mousedown',
      (event) => {
        if (event.button !== 0) return;
        if (!this.callbacks.isPlaying() || document.pointerLockElement !== this.canvas) {
          return;
        }
        this.fireHeld = true;
      },
      { signal },
    );

    window.addEventListener(
      'mouseup',
      (event) => {
        if (event.button === 0) {
          this.fireHeld = false;
        }
      },
      { signal },
    );

    window.addEventListener(
      'wheel',
      (event) => {
        if (!this.callbacks.isPlaying() || document.pointerLockElement !== this.canvas) {
          return;
        }
        if (this.wheelMove.pushWheelDelta(event.deltaY)) {
          event.preventDefault();
        }
      },
      { passive: false, signal },
    );

    window.addEventListener(
      'blur',
      () => {
        this.clearInputs();
        if (this.callbacks.isPlaying()) {
          this.callbacks.onPause();
        } else {
          this.handlePointerLockFailure();
        }
      },
      { signal },
    );

    document.addEventListener(
      'pointerlockchange',
      () => {
        const locked = document.pointerLockElement === this.canvas;
        if (locked) {
          this.mouseLookFilter.onPointerLocked();
          if (this.pendingPlay) this.finishStartOrResume();
          else if (!this.callbacks.isPlaying()) document.exitPointerLock();
        } else {
          this.mouseLookFilter.reset();
          if (this.callbacks.isPlaying()) this.callbacks.onPause();
        }
      },
      { signal },
    );

    document.addEventListener(
      'pointerlockerror',
      () => {
        const request = this.pendingPlay;
        if (request?.waitForErrorEvent) this.handlePointerLockFailure(request);
      },
      { signal },
    );

    document.addEventListener(
      'mousemove',
      (event) => {
        if (!this.callbacks.isPlaying()) return;
        if (document.pointerLockElement !== this.canvas) return;
        this.mouseLookFilter.push(event.movementX, event.movementY, event.isTrusted);
      },
      { signal },
    );
  }

  private requestCanvasPointerLock(request: PendingPlayRequest, allowUnadjusted: boolean): void {
    request.waitForErrorEvent = false;
    const onResolved = () => {
      if (this.pendingPlay !== request) return;
      if (document.pointerLockElement === this.canvas) {
        this.finishStartOrResume();
      } else {
        this.handlePointerLockFailure(request);
      }
    };

    try {
      const result = allowUnadjusted
        ? (
            this.canvas.requestPointerLock as (options?: {
              unadjustedMovement?: boolean;
            }) => Promise<void> | void
          )({
            unadjustedMovement: true,
          })
        : this.canvas.requestPointerLock();
      if (!result) {
        // Legacy implementations report failures only through the document event.
        request.waitForErrorEvent = true;
        return;
      }
      result.then(onResolved, (error: unknown) => {
        if (
          allowUnadjusted &&
          this.pendingPlay === request &&
          error instanceof DOMException &&
          error.name === 'NotSupportedError'
        ) {
          this.requestCanvasPointerLock(request, false);
          return;
        }
        this.handlePointerLockFailure(request);
      });
    } catch {
      if (allowUnadjusted && this.pendingPlay === request) {
        this.requestCanvasPointerLock(request, false);
        return;
      }
      this.handlePointerLockFailure(request);
    }
  }

  public requestStartOrResume(prepare?: () => void): void {
    if (this.pendingPlay) return;
    this.callbacks.onUnlockAudio();
    this.callbacks.onPointerLockMessage('');
    const request: PendingPlayRequest = { prepare };
    this.pendingPlay = request;
    if (document.pointerLockElement === this.canvas) {
      this.finishStartOrResume();
      return;
    }

    this.requestCanvasPointerLock(request, true);
  }

  private handlePointerLockFailure(request = this.pendingPlay): void {
    if (!request || this.pendingPlay !== request) return;
    this.pendingPlay = undefined;
    this.callbacks.onPointerLockMessage(
      'Mouse capture was blocked. Click the button again to retry.',
    );
  }

  private finishStartOrResume(): void {
    const request = this.pendingPlay;
    if (!request) return;
    this.pendingPlay = undefined;
    this.clearInputs();
    this.callbacks.onStartOrResume(request.prepare);
  }

  public clearInputs(): void {
    this.keysDown.clear();
    this.fireHeld = false;
    this.interactRequested = false;
    this.wheelMove.reset();
  }

  public resetLookFilter(): void {
    this.mouseLookFilter.reset();
  }

  public consumeLookDelta(dtSeconds: number): LookDelta {
    return this.mouseLookFilter.consume(dtSeconds);
  }

  public stepWheel(dtSeconds: number): void {
    this.wheelMove.step(dtSeconds);
  }

  public consumeInteractRequested(): boolean {
    if (!this.interactRequested) return false;
    this.interactRequested = false;
    return true;
  }

  public readMovementInput(): MovementInput {
    return {
      forward: this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp') || this.wheelMove.forward,
      backward:
        this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown') || this.wheelMove.backward,
      left: this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft'),
      right: this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight'),
      sprint: this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight'),
      firing: this.fireHeld || this.keysDown.has('Space'),
    };
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
  }

  public dispose(): void {
    this.eventsAbort.abort();
    this.pendingPlay = undefined;
    this.clearInputs();
    this.exitPointerLock();
  }
}
