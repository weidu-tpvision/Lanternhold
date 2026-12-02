import './style.css';
import { Game } from './Game';
import { loadCisternArch } from './level/CisternArch';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const uiRoot = document.getElementById('ui-root') as HTMLElement | null;

if (!canvas || !uiRoot) {
  throw new Error('Missing #game-canvas or #ui-root mount elements.');
}

const game = new Game(canvas, uiRoot);
game.start();
void loadCisternArch().then((arch) => {
  if (arch) game.setCisternArch(arch);
});
