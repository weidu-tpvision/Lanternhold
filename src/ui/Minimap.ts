import type { BoxCollider2D } from '../physics/collision';

export interface MinimapDoorInfo {
  collider: BoxCollider2D;
  opened: boolean;
  color: string;
}

export interface MinimapData {
  walls: readonly BoxCollider2D[];
  doors: readonly MinimapDoorInfo[];
  playerX: number;
  playerZ: number;
  playerYaw: number;
  enemies: readonly { x: number; z: number; kind: 'prowler' | 'spitter' }[];
  medkits: readonly { x: number; z: number }[];
  seals: readonly { x: number; z: number; id: 'blue' | 'amber'; active: boolean }[];
  maraX: number;
  maraZ: number;
  exitOpen: boolean;
}

const WORLD_MIN_X = -23.5;
const WORLD_MAX_X = 17.5;
const WORLD_MIN_Z = -27.5;
const WORLD_MAX_Z = 27.5;

const CSS_W = 168;
const CSS_H = 216;

export class Minimap {
  public readonly container: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly staticCtx: CanvasRenderingContext2D | null;
  private cachedWalls: readonly BoxCollider2D[] | null = null;
  private visible = true;

  constructor() {
    this.container = document.createElement('div');
    this.container.className = 'minimap-wrap';
    this.container.innerHTML = `
      <div class="minimap-header">
        <span>MAP</span>
        <span class="minimap-hint">M</span>
      </div>
    `;

    this.canvas = document.createElement('canvas');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = CSS_W * dpr;
    this.canvas.height = CSS_H * dpr;
    this.canvas.style.width = `${CSS_W}px`;
    this.canvas.style.height = `${CSS_H}px`;
    this.container.appendChild(this.canvas);

    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D context for minimap.');
    }
    ctx.scale(dpr, dpr);
    this.ctx = ctx;

    const staticLayer = document.createElement('canvas');
    staticLayer.width = this.canvas.width;
    staticLayer.height = this.canvas.height;
    this.staticCtx = staticLayer.getContext('2d');
    this.staticCtx?.scale(dpr, dpr);
  }

  public get isVisible(): boolean {
    return this.visible;
  }

  public toggle(): void {
    this.visible = !this.visible;
    this.container.classList.toggle('minimap-hidden', !this.visible);
  }

  public setVisible(show: boolean): void {
    this.visible = show;
    this.container.classList.toggle('minimap-hidden', !this.visible);
  }

  private toCanvasX(wx: number): number {
    const pad = 8;
    const t = (wx - WORLD_MIN_X) / (WORLD_MAX_X - WORLD_MIN_X);
    return pad + t * (CSS_W - pad * 2);
  }

  private toCanvasY(wz: number): number {
    const pad = 8;
    const t = (wz - WORLD_MIN_Z) / (WORLD_MAX_Z - WORLD_MIN_Z);
    return pad + t * (CSS_H - pad * 2);
  }

  private drawRoomTint(
    ctx: CanvasRenderingContext2D,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    fill: string,
  ): void {
    const x1 = this.toCanvasX(minX);
    const y1 = this.toCanvasY(minZ);
    const x2 = this.toCanvasX(maxX);
    const y2 = this.toCanvasY(maxZ);
    ctx.fillStyle = fill;
    ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
  }

  private drawStaticLayer(ctx: CanvasRenderingContext2D, walls: readonly BoxCollider2D[]): void {
    this.drawRoomTint(ctx, -8, 8, -8, 8, 'rgba(255, 184, 77, 0.10)'); // Hub
    this.drawRoomTint(ctx, -16, -3.5, 14, 26, 'rgba(79, 195, 247, 0.14)'); // Cistern
    this.drawRoomTint(ctx, 3.5, 16, 14, 26, 'rgba(255, 140, 66, 0.14)'); // Forge
    this.drawRoomTint(ctx, -8, 8, -26, -13, 'rgba(199, 146, 255, 0.14)'); // Vault

    // Static walls
    ctx.fillStyle = 'rgba(170, 182, 206, 0.58)';
    for (const w of walls) {
      if (w.id?.startsWith('door-') || w.id?.startsWith('seal-') || w.id === 'mara-cell') continue;
      const x1 = this.toCanvasX(w.minX);
      const y1 = this.toCanvasY(w.minZ);
      const x2 = this.toCanvasX(w.maxX);
      const y2 = this.toCanvasY(w.maxZ);
      ctx.fillRect(x1, y1, Math.max(1.5, x2 - x1), Math.max(1.5, y2 - y1));
    }

    // Static room labels
    ctx.font = '700 8px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillText('VAULT', this.toCanvasX(0), this.toCanvasY(-19.5));
    ctx.fillText('HUB', this.toCanvasX(0), this.toCanvasY(0));
    ctx.fillText('CISTERN', this.toCanvasX(-10), this.toCanvasY(20));
    ctx.fillText('FORGE', this.toCanvasX(10), this.toCanvasY(20));
  }

  public render(data: MinimapData): void {
    if (!this.visible) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CSS_W, CSS_H);

    if (this.staticCtx) {
      if (this.cachedWalls !== data.walls) {
        this.staticCtx.clearRect(0, 0, CSS_W, CSS_H);
        this.drawStaticLayer(this.staticCtx, data.walls);
        this.cachedWalls = data.walls;
      }
      ctx.drawImage(this.staticCtx.canvas, 0, 0, CSS_W, CSS_H);
    } else {
      this.drawStaticLayer(ctx, data.walls);
    }

    // Dynamic Exit backdrop & label
    this.drawRoomTint(
      ctx,
      -22,
      -14.5,
      -2.5,
      2.5,
      data.exitOpen ? 'rgba(116, 227, 154, 0.25)' : 'rgba(116, 227, 154, 0.08)',
    );

    // Doors
    for (const d of data.doors) {
      const b = d.collider;
      const x1 = this.toCanvasX(b.minX);
      const y1 = this.toCanvasY(b.minZ);
      const x2 = this.toCanvasX(b.maxX);
      const y2 = this.toCanvasY(b.maxZ);
      ctx.fillStyle = d.opened ? 'rgba(255, 255, 255, 0.15)' : d.color;
      ctx.fillRect(x1, y1, Math.max(2, x2 - x1), Math.max(2, y2 - y1));
    }

    ctx.font = '700 8px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = data.exitOpen ? '#74e39a' : 'rgba(255, 255, 255, 0.45)';
    ctx.fillText('EXIT', this.toCanvasX(-18.5), this.toCanvasY(0));

    // Uncollected medkits
    ctx.fillStyle = '#52e089';
    for (const kit of data.medkits) {
      const kx = this.toCanvasX(kit.x);
      const ky = this.toCanvasY(kit.z);
      ctx.fillRect(kx - 2.5, ky - 0.8, 5, 1.6);
      ctx.fillRect(kx - 0.8, ky - 2.5, 1.6, 5);
    }

    // Seals
    for (const seal of data.seals) {
      const sx = this.toCanvasX(seal.x);
      const sy = this.toCanvasY(seal.z);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = seal.id === 'blue' ? '#4fc3f7' : '#ffb703';
      ctx.globalAlpha = seal.active ? 1.0 : 0.6;
      ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
      ctx.restore();
    }

    // Princess Mara
    const mx = this.toCanvasX(data.maraX);
    const my = this.toCanvasY(data.maraZ);
    ctx.beginPath();
    ctx.arc(mx, my, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd166';
    ctx.fill();
    ctx.strokeStyle = '#6c63ff';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Active enemies
    for (const e of data.enemies) {
      const ex = this.toCanvasX(e.x);
      const ey = this.toCanvasY(e.z);
      ctx.beginPath();
      ctx.arc(ex, ey, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = e.kind === 'spitter' ? '#ff70d9' : '#ff6b6b';
      ctx.fill();
    }

    // Player directional arrow (yaw = 0 faces North / -Z / up on canvas)
    const px = this.toCanvasX(data.playerX);
    const py = this.toCanvasY(data.playerZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-data.playerYaw);
    ctx.beginPath();
    ctx.moveTo(0, -5.8);
    ctx.lineTo(4.0, 4.2);
    ctx.lineTo(0, 2.2);
    ctx.lineTo(-4.0, 4.2);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#141824';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }
}
