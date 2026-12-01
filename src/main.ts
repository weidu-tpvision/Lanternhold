import './style.css';
import { Game } from './Game';
import { loadCisternArch } from './level/CisternArch';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const uiRoot = document.getElementById('ui-root') as HTMLElement | null;

if (!canvas || !uiRoot) {
  throw new Error('Missing #game-canvas or #ui-root mount elements.');
}

void loadCisternArch().then((cisternArch) => {
  const game = new Game(canvas, uiRoot, cisternArch);
  game.start();
});
