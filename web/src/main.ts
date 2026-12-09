import './style.css';
import { Game } from './Game';

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root') as HTMLElement | null;

  if (!canvas || !uiRoot) {
    throw new Error('Missing #game-canvas or #ui-root mount elements.');
  }

  try {
    const game = await Game.create(canvas, uiRoot);
    game.start();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Lanternhold] Failed to start game:', err);
    uiRoot.innerHTML = `
      <div class="overlay">
        <div class="menu-card">
          <div class="eyebrow">RENDERER INITIALIZATION ERROR</div>
          <h1>Game could not start</h1>
          <p class="lead" data-startup-error></p>
          <p class="lead">Try <code>?backend=webgl</code> or <code>?backend=webgpu</code> (with WebGL 2 fallback).</p>
        </div>
      </div>
    `;
    const detail = uiRoot.querySelector('[data-startup-error]');
    if (detail) detail.textContent = message;
  }
}

void boot();
