import { PLAYER, SETTINGS_LIMITS } from '../config/balance';
import type { ActiveRenderBackend } from '../game/RenderBenchmark';
import { formatClearTime, type VictoryRecap } from '../game/RunRecap';
import type { UserSettings } from '../game/Settings';
import { Minimap, type MinimapData } from './Minimap';

export interface RendererBadgeInfo {
  active: ActiveRenderBackend;
  adapterLabel: string | null;
  fallbackReason: string | null;
}

export type ScreenMode = 'title' | 'playing' | 'paused' | 'lost' | 'epilogue' | 'won';

export interface HudState {
  health: number;
  heatRatio: number;
  overheated: boolean;
  stars: number;
  objectiveText: string;
  interactPrompt: string | null;
  interactLocked: boolean;
}

export interface UiCallbacks {
  onPlay: () => void;
  onRetryCheckpoint: () => void;
  onRestart: () => void;
  onViewRecap: () => void;
  onSettingsChange: (settings: UserSettings) => void;
}

const HEAT_ARC_CIRCUMFERENCE = 2 * Math.PI * 16;

export class HudAndMenus {
  private readonly root: HTMLElement;
  private readonly callbacks: UiCallbacks;
  private settings: UserSettings;

  private readonly hudEl: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly pauseEl: HTMLDivElement;
  private readonly lostEl: HTMLDivElement;
  private readonly wonEl: HTMLDivElement;
  private readonly pointerLockNotice: HTMLDivElement;
  private readonly viewRecapBtn: HTMLButtonElement;
  private readonly recapDialog: HTMLElement;
  private readonly damageFlashEl: HTMLDivElement;

  private readonly objectiveEl: HTMLSpanElement;
  private readonly starsEl: HTMLSpanElement;
  private readonly wonStarsEl: HTMLSpanElement;
  private readonly wonTimeEl: HTMLElement;
  private readonly wonDamageEl: HTMLElement;
  private readonly wonWeakHitsEl: HTMLElement;
  private readonly wonBestEl: HTMLParagraphElement;
  private readonly healthFillEl: HTMLDivElement;
  private readonly healthTextEl: HTMLSpanElement;
  private readonly heatFillEl: HTMLDivElement;
  private readonly heatStatusEl: HTMLSpanElement;
  private readonly heatArcEl: SVGCircleElement;
  private readonly hitConfirmEl: HTMLDivElement;
  private readonly starToastEl: HTMLDivElement;
  private readonly eventToastEl: HTMLDivElement;
  private readonly interactPromptEl: HTMLDivElement;
  private readonly perfOverlayEl: HTMLDivElement;
  private readonly perfTextEl: HTMLDivElement;
  private readonly pauseCheckpointBtn: HTMLButtonElement;
  private readonly lostCheckpointBtn: HTMLButtonElement;
  private readonly lostRestartBtn: HTMLButtonElement;
  private readonly minimap: Minimap;
  private readonly eventsAbort = new AbortController();

  private damageFlashAlpha = 0;
  private hitConfirmTimer = 0;
  private starToastTimer = 0;
  private eventToastTimer = 0;

  private lastHealthPct = -1;
  private lastHealthCeil = -1;
  private lastHeatPct = -1;
  private lastOverheated: boolean | null = null;
  private lastHeatStatus = '';
  private lastHeatHot: boolean | null = null;
  private lastDashOffset = '';
  private lastStars = -1;
  private lastObjective = '';
  private lastInteractPrompt: string | null | undefined = undefined;
  private lastInteractLocked: boolean | null = null;
  private readonly rendererLabel: string;
  private readonly frameSamplesMs: number[] = [];
  private frameSampleCount = 0;

  constructor(
    root: HTMLElement,
    initialSettings: UserSettings,
    callbacks: UiCallbacks,
    rendererInfo?: RendererBadgeInfo,
  ) {
    this.root = root;
    this.settings = { ...initialSettings };
    this.callbacks = callbacks;

    this.root.innerHTML = '';

    this.rendererLabel = rendererInfo
      ? rendererInfo.active === 'webgpu'
        ? rendererInfo.adapterLabel
          ? `WebGPU · ${rendererInfo.adapterLabel}`
          : 'WebGPU'
        : rendererInfo.fallbackReason
          ? 'WebGL 2 (fallback)'
          : 'WebGL 2'
      : 'WebGL 2';

    if (rendererInfo) {
      const badge = document.createElement('div');
      const isWebGPU = rendererInfo.active === 'webgpu';
      badge.className = `renderer-badge ${isWebGPU ? 'renderer-badge-webgpu' : 'renderer-badge-webgl'}`;
      const label = isWebGPU
        ? rendererInfo.adapterLabel
          ? `WebGPU (${rendererInfo.adapterLabel})`
          : 'WebGPU'
        : rendererInfo.fallbackReason
          ? 'WebGL 2 (fallback)'
          : 'WebGL 2';
      const dot = document.createElement('span');
      dot.className = 'renderer-badge-dot';
      const text = document.createElement('span');
      text.textContent = label;
      badge.append(dot, text);
      if (rendererInfo.fallbackReason) {
        badge.title = rendererInfo.fallbackReason;
      }
      this.root.appendChild(badge);
    }

    this.pointerLockNotice = document.createElement('div');
    this.pointerLockNotice.className = 'pointer-lock-notice hidden';
    this.pointerLockNotice.setAttribute('role', 'status');
    this.root.appendChild(this.pointerLockNotice);

    // Live performance & info overlay (toggled with F3)
    this.perfOverlayEl = document.createElement('div');
    this.perfOverlayEl.className = 'perf-overlay';
    this.perfTextEl = document.createElement('div');
    this.perfTextEl.className = 'perf-overlay-text';
    this.perfTextEl.textContent = `Lanternhold — Three.js (${this.rendererLabel})\nFPS: --  |  Frame avg: -- ms\n[F3] Toggle Info Overlay`;
    this.perfOverlayEl.appendChild(this.perfTextEl);
    this.root.appendChild(this.perfOverlayEl);

    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'F3' && !e.repeat) {
          e.preventDefault();
          this.perfOverlayEl.classList.toggle('hidden');
        }
      },
      { signal: this.eventsAbort.signal },
    );

    // 0. Translucent red damage flash layer (capped opacity)
    this.damageFlashEl = document.createElement('div');
    this.damageFlashEl.className = 'damage-flash';
    this.root.appendChild(this.damageFlashEl);

    // 1. In-game HUD
    this.hudEl = document.createElement('div');
    this.hudEl.className = 'hud hidden';
    this.hudEl.innerHTML = `
      <div class="hud-top">
        <div class="objective-banner">
          <span class="objective-dot"></span>
          <span id="hud-objective">Defeat the monster in the central hub</span>
        </div>
        <div class="stars-badge">
          <span class="star-icon">★</span>
          <span id="hud-stars">0</span>
        </div>
      </div>

      <div id="event-toast" class="event-toast hidden"></div>
      <div id="star-toast" class="star-toast hidden">+1 ★</div>

      <div class="crosshair" aria-hidden="true">
        <svg class="heat-ring" viewBox="0 0 40 40" width="40" height="40">
          <circle class="heat-ring-bg" cx="20" cy="20" r="16" />
          <circle
            id="crosshair-heat-arc"
            class="heat-ring-fill"
            cx="20"
            cy="20"
            r="16"
            stroke-dasharray="${HEAT_ARC_CIRCUMFERENCE.toFixed(2)}"
            stroke-dashoffset="${HEAT_ARC_CIRCUMFERENCE.toFixed(2)}"
          />
        </svg>
        <div id="crosshair-hit" class="crosshair-hit"></div>
        <span class="crosshair-dot"></span>
      </div>

      <div id="interact-prompt" class="interact-prompt hidden"></div>

      <div class="hud-bottom">
        <div class="hud-panel">
          <div class="hud-label">
            <span>HEALTH</span>
            <span id="hud-health-text">${PLAYER.maxHealth} / ${PLAYER.maxHealth}</span>
          </div>
          <div class="bar-track">
            <div id="hud-health-fill" class="bar-fill bar-health" style="width: 100%"></div>
          </div>
        </div>
        <div class="hud-panel hud-panel-right">
          <div class="hud-label">
            <span>LANTERN RIFLE</span>
            <span id="hud-heat-status">READY</span>
          </div>
          <div class="bar-track">
            <div id="hud-heat-fill" class="bar-fill bar-heat" style="width: 0%"></div>
          </div>
        </div>
      </div>
    `;
    this.root.appendChild(this.hudEl);

    this.objectiveEl = this.hudEl.querySelector('#hud-objective') as HTMLSpanElement;
    this.starsEl = this.hudEl.querySelector('#hud-stars') as HTMLSpanElement;
    this.healthFillEl = this.hudEl.querySelector('#hud-health-fill') as HTMLDivElement;
    this.healthTextEl = this.hudEl.querySelector('#hud-health-text') as HTMLSpanElement;
    this.heatFillEl = this.hudEl.querySelector('#hud-heat-fill') as HTMLDivElement;
    this.heatStatusEl = this.hudEl.querySelector('#hud-heat-status') as HTMLSpanElement;
    this.heatArcEl = this.hudEl.querySelector('#crosshair-heat-arc') as SVGCircleElement;
    this.hitConfirmEl = this.hudEl.querySelector('#crosshair-hit') as HTMLDivElement;
    this.starToastEl = this.hudEl.querySelector('#star-toast') as HTMLDivElement;
    this.eventToastEl = this.hudEl.querySelector('#event-toast') as HTMLDivElement;
    this.interactPromptEl = this.hudEl.querySelector('#interact-prompt') as HTMLDivElement;

    this.minimap = new Minimap();
    this.hudEl.appendChild(this.minimap.container);

    // 2. Title screen
    this.titleEl = document.createElement('div');
    this.titleEl.className = 'overlay-screen';
    this.titleEl.innerHTML = `
      <div class="menu-card">
        <p class="eyebrow">A 3D FORTRESS ADVENTURE</p>
        <h1 class="game-title">LANTERNHOLD</h1>
        <p class="subtitle">
          Defeat the monsters guarding the Blue Cistern and Amber Forge seals, unlock the Vault,
          free Princess Mara, and escape through the fortress gate!
        </p>
        <div class="controls-grid">
          <div><kbd>W A S D / Wheel</kbd> Move</div>
          <div><kbd>Shift</kbd> Sprint</div>
          <div><kbd>Click / Space</kbd> Fire</div>
          <div><kbd>E</kbd> Activate / Rescue</div>
          <div><kbd>M</kbd> Toggle Map</div>
          <div><kbd>Esc</kbd> Pause &amp; Settings</div>
        </div>
        <div class="button-row">
          <button id="btn-start" class="btn btn-primary" type="button">Enter Lanternhold</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.titleEl);

    // 3. Pause + Settings screen
    this.pauseEl = document.createElement('div');
    this.pauseEl.className = 'overlay-screen hidden';
    this.pauseEl.innerHTML = `
      <div class="menu-card">
        <p class="eyebrow">PAUSED</p>
        <h2 class="menu-heading">Take a Breather</h2>
        <div class="settings-list">
          <label class="setting-row">
            <span>Field of View (<strong id="val-fov">${this.settings.fov}°</strong>)</span>
            <input id="inp-fov" type="range"
              min="${SETTINGS_LIMITS.fov.min}"
              max="${SETTINGS_LIMITS.fov.max}"
              step="${SETTINGS_LIMITS.fov.step}"
              value="${this.settings.fov}" />
          </label>
          <label class="setting-row">
            <span>Mouse Sensitivity (<strong id="val-sens">${this.settings.sensitivity.toFixed(2)}×</strong>)</span>
            <input id="inp-sens" type="range"
              min="${SETTINGS_LIMITS.sensitivity.min}"
              max="${SETTINGS_LIMITS.sensitivity.max}"
              step="${SETTINGS_LIMITS.sensitivity.step}"
              value="${this.settings.sensitivity}" />
          </label>
          <label class="setting-row">
            <span>Master Volume (<strong id="val-vol">${Math.round(this.settings.volume * 100)}%</strong>)</span>
            <input id="inp-vol" type="range"
              min="${SETTINGS_LIMITS.volume.min}"
              max="${SETTINGS_LIMITS.volume.max}"
              step="${SETTINGS_LIMITS.volume.step}"
              value="${this.settings.volume}" />
          </label>
          <label class="setting-toggle">
            <input id="inp-shake" type="checkbox" ${this.settings.cameraShake ? 'checked' : ''} />
            <span>Enable camera shake effects</span>
          </label>
          <label class="setting-toggle">
            <input id="inp-motion" type="checkbox" ${this.settings.motionEffects ? 'checked' : ''} />
            <span>Enable walking camera bob &amp; rifle sway</span>
          </label>
        </div>
        <div class="button-row">
          <button id="btn-resume" class="btn btn-primary" type="button">Resume</button>
          <button id="btn-pause-checkpoint" class="btn btn-secondary hidden" type="button">Retry Checkpoint</button>
          <button id="btn-restart" class="btn btn-secondary" type="button">Restart Full Run</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.pauseEl);

    // 4. Try Again (defeat) screen
    this.lostEl = document.createElement('div');
    this.lostEl.className = 'overlay-screen overlay-lost hidden';
    this.lostEl.innerHTML = `
      <div class="menu-card">
        <p class="eyebrow">DEFEATED</p>
        <h2 class="menu-heading">Try Again!</h2>
        <p class="subtitle">
          Watch for each monster's windup telegraph, use pillars for cover against Spitter orbs,
          and grab a green medkit whenever your health runs low.
        </p>
        <div class="button-row">
          <button id="btn-lost-checkpoint" class="btn btn-primary hidden" type="button">Retry Vault Checkpoint</button>
          <button id="btn-retry" class="btn btn-primary" type="button">Restart Full Run</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.lostEl);
    this.pauseCheckpointBtn = this.pauseEl.querySelector(
      '#btn-pause-checkpoint',
    ) as HTMLButtonElement;
    this.lostCheckpointBtn = this.lostEl.querySelector('#btn-lost-checkpoint') as HTMLButtonElement;
    this.lostRestartBtn = this.lostEl.querySelector('#btn-retry') as HTMLButtonElement;

    // 5. Victory screen
    this.viewRecapBtn = document.createElement('button');
    this.viewRecapBtn.type = 'button';
    this.viewRecapBtn.id = 'btn-view-recap';
    this.viewRecapBtn.className = 'btn btn-secondary victory-skip hidden';
    this.viewRecapBtn.textContent = 'View recap';
    this.root.appendChild(this.viewRecapBtn);
    this.wonEl = document.createElement('div');
    this.wonEl.className = 'overlay-screen overlay-won hidden';
    this.wonEl.innerHTML = `
      <div class="menu-card menu-card-victory" role="dialog" aria-modal="true" aria-labelledby="victory-title" tabindex="-1">
        <header class="victory-heading">
          <h2 class="menu-heading" id="victory-title">Princess Mara is free!</h2>
          <p id="won-best" class="victory-best"></p>
        </header>
        <dl class="victory-stats">
          <div><dt>Clear time</dt><dd id="won-time"></dd></div>
          <div><dt>Damage taken</dt><dd id="won-damage"></dd></div>
          <div><dt>Weak-point hits</dt><dd id="won-weak-hits"></dd></div>
          <div><dt>Stars earned</dt><dd><span aria-hidden="true">★</span> <span id="won-stars-count"></span></dd></div>
        </dl>
        <button id="btn-play-again" class="btn btn-primary" type="button">Play Again</button>
      </div>
    `;
    this.root.appendChild(this.wonEl);
    this.wonStarsEl = this.wonEl.querySelector('#won-stars-count') as HTMLSpanElement;
    this.wonTimeEl = this.wonEl.querySelector('#won-time') as HTMLElement;
    this.wonDamageEl = this.wonEl.querySelector('#won-damage') as HTMLElement;
    this.wonWeakHitsEl = this.wonEl.querySelector('#won-weak-hits') as HTMLElement;
    this.wonBestEl = this.wonEl.querySelector('#won-best') as HTMLParagraphElement;
    this.recapDialog = this.wonEl.querySelector('[role="dialog"]') as HTMLElement;

    this.bindControls();
  }

  private bindControls(): void {
    const { signal } = this.eventsAbort;
    const startBtn = this.titleEl.querySelector('#btn-start') as HTMLButtonElement;
    startBtn.addEventListener('click', () => this.callbacks.onPlay(), { signal });

    const resumeBtn = this.pauseEl.querySelector('#btn-resume') as HTMLButtonElement;
    resumeBtn.addEventListener('click', () => this.callbacks.onPlay(), { signal });

    const restartBtn = this.pauseEl.querySelector('#btn-restart') as HTMLButtonElement;
    restartBtn.addEventListener('click', () => this.callbacks.onRestart(), { signal });

    this.pauseCheckpointBtn.addEventListener('click', () => this.callbacks.onRetryCheckpoint(), {
      signal,
    });
    this.lostCheckpointBtn.addEventListener('click', () => this.callbacks.onRetryCheckpoint(), {
      signal,
    });

    const retryBtn = this.lostEl.querySelector('#btn-retry') as HTMLButtonElement;
    retryBtn.addEventListener('click', () => this.callbacks.onRestart(), { signal });

    const playAgainBtn = this.wonEl.querySelector('#btn-play-again') as HTMLButtonElement;
    playAgainBtn.addEventListener('click', () => this.callbacks.onRestart(), { signal });
    this.viewRecapBtn.addEventListener('click', () => this.callbacks.onViewRecap(), { signal });

    const fovInput = this.pauseEl.querySelector('#inp-fov') as HTMLInputElement;
    const fovVal = this.pauseEl.querySelector('#val-fov') as HTMLElement;
    fovInput.addEventListener(
      'input',
      () => {
        this.settings = { ...this.settings, fov: Number(fovInput.value) };
        fovVal.textContent = `${this.settings.fov}°`;
        this.callbacks.onSettingsChange(this.settings);
      },
      { signal },
    );

    const sensInput = this.pauseEl.querySelector('#inp-sens') as HTMLInputElement;
    const sensVal = this.pauseEl.querySelector('#val-sens') as HTMLElement;
    sensInput.addEventListener(
      'input',
      () => {
        this.settings = { ...this.settings, sensitivity: Number(sensInput.value) };
        sensVal.textContent = `${this.settings.sensitivity.toFixed(2)}×`;
        this.callbacks.onSettingsChange(this.settings);
      },
      { signal },
    );

    const volInput = this.pauseEl.querySelector('#inp-vol') as HTMLInputElement;
    const volVal = this.pauseEl.querySelector('#val-vol') as HTMLElement;
    volInput.addEventListener(
      'input',
      () => {
        this.settings = { ...this.settings, volume: Number(volInput.value) };
        volVal.textContent = `${Math.round(this.settings.volume * 100)}%`;
        this.callbacks.onSettingsChange(this.settings);
      },
      { signal },
    );

    const shakeInput = this.pauseEl.querySelector('#inp-shake') as HTMLInputElement;
    shakeInput.addEventListener(
      'change',
      () => {
        this.settings = { ...this.settings, cameraShake: shakeInput.checked };
        this.callbacks.onSettingsChange(this.settings);
      },
      { signal },
    );

    const motionInput = this.pauseEl.querySelector('#inp-motion') as HTMLInputElement;
    motionInput.addEventListener(
      'change',
      () => {
        this.settings = { ...this.settings, motionEffects: motionInput.checked };
        this.callbacks.onSettingsChange(this.settings);
      },
      { signal },
    );
  }

  public dispose(): void {
    this.eventsAbort.abort();
    this.root.innerHTML = '';
  }

  public setCheckpointAvailable(available: boolean): void {
    this.pauseCheckpointBtn.classList.toggle('hidden', !available);
    this.lostCheckpointBtn.classList.toggle('hidden', !available);
    this.lostRestartBtn.classList.toggle('btn-primary', !available);
    this.lostRestartBtn.classList.toggle('btn-secondary', available);
  }

  public setMode(mode: ScreenMode): void {
    this.titleEl.classList.toggle('hidden', mode !== 'title');
    this.pauseEl.classList.toggle('hidden', mode !== 'paused');
    this.lostEl.classList.toggle('hidden', mode !== 'lost');
    this.viewRecapBtn.classList.toggle('hidden', mode !== 'epilogue');
    this.wonEl.classList.toggle('hidden', mode !== 'won');
    this.hudEl.classList.toggle('hidden', mode !== 'playing');
    if (mode === 'won') this.recapDialog.focus({ preventScroll: true });
  }

  public setVictoryRecap(recap: VictoryRecap): void {
    this.wonTimeEl.textContent = formatClearTime(recap.clearTimeTenths);
    this.wonDamageEl.textContent = String(recap.damageTaken);
    this.wonWeakHitsEl.textContent = String(recap.weakPointHits);
    this.wonStarsEl.textContent = String(recap.stars);
    this.wonBestEl.textContent = recap.newPersonalBest
      ? 'New personal best'
      : `Personal best ${formatClearTime(recap.bestTimeTenths)}`;
    this.wonBestEl.classList.toggle('new-best', recap.newPersonalBest);
  }

  public setPointerLockMessage(message: string): void {
    this.pointerLockNotice.textContent = message;
    this.pointerLockNotice.classList.toggle('hidden', !message);
  }

  public triggerDamageFlash(): void {
    this.damageFlashAlpha = 0.36;
    this.damageFlashEl.style.opacity = String(this.damageFlashAlpha);
  }

  public triggerHitConfirm(): void {
    this.hitConfirmTimer = 0.11;
    this.hitConfirmEl.classList.add('active');
  }

  public showStarToast(starsEarned: number): void {
    this.starToastEl.textContent = `+${starsEarned} ★`;
    this.starToastEl.classList.remove('hidden');
    this.starToastTimer = 1.15;
  }

  public showEventToast(message: string, duration = 2.8): void {
    this.eventToastEl.textContent = message;
    this.eventToastEl.classList.remove('hidden');
    this.eventToastTimer = duration;
  }

  public clearTransientFeedback(): void {
    this.damageFlashAlpha = 0;
    this.damageFlashEl.style.opacity = '0';
    this.hitConfirmTimer = 0;
    this.hitConfirmEl.classList.remove('active');
    this.starToastTimer = 0;
    this.starToastEl.classList.add('hidden');
    this.eventToastTimer = 0;
    this.eventToastEl.classList.add('hidden');
    this.interactPromptEl.classList.add('hidden');
  }

  public stepEffects(dt: number): void {
    if (this.damageFlashAlpha > 0) {
      this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - dt * 1.15);
      this.damageFlashEl.style.opacity = this.damageFlashAlpha.toFixed(3);
    }

    if (this.hitConfirmTimer > 0) {
      this.hitConfirmTimer = Math.max(0, this.hitConfirmTimer - dt);
      if (this.hitConfirmTimer === 0) {
        this.hitConfirmEl.classList.remove('active');
      }
    }

    if (this.starToastTimer > 0) {
      this.starToastTimer = Math.max(0, this.starToastTimer - dt);
      if (this.starToastTimer === 0) {
        this.starToastEl.classList.add('hidden');
      }
    }

    if (this.eventToastTimer > 0) {
      this.eventToastTimer = Math.max(0, this.eventToastTimer - dt);
      if (this.eventToastTimer === 0) {
        this.eventToastEl.classList.add('hidden');
      }
    }
  }

  public isMinimapVisible(): boolean {
    return this.minimap.isVisible;
  }

  public toggleMinimap(): void {
    this.minimap.toggle();
  }

  public recordFrameSample(rawDeltaMs: number, renderWidth?: number, renderHeight?: number): void {
    if (rawDeltaMs <= 0 || rawDeltaMs > 500) return;
    this.frameSampleCount += 1;
    this.frameSamplesMs.push(rawDeltaMs);
    if (this.frameSamplesMs.length > 60) {
      this.frameSamplesMs.shift();
    }
    if (this.frameSampleCount % 10 !== 0 || this.perfOverlayEl.classList.contains('hidden')) {
      return;
    }
    let sum = 0;
    for (let i = 0; i < this.frameSamplesMs.length; i += 1) {
      sum += this.frameSamplesMs[i];
    }
    const avgMs = sum / this.frameSamplesMs.length;
    const fps = avgMs > 0 ? Math.round(1000 / avgMs) : 0;
    const dpr = window.devicePixelRatio || 1;
    const w = renderWidth ?? Math.round(window.innerWidth * dpr);
    const h = renderHeight ?? Math.round(window.innerHeight * dpr);
    this.perfTextEl.textContent =
      `Lanternhold — Three.js (${this.rendererLabel})\n` +
      `3D ${w}×${h}  |  FPS: ${fps}  |  Avg: ${avgMs.toFixed(2)} ms\n` +
      '[F3] Toggle Info Overlay · [M] Minimap';
  }

  public updateMinimap(data: MinimapData): void {
    this.minimap.render(data);
  }

  public updateHud(state: HudState): void {
    const hpPct = Math.max(0, Math.min(100, (state.health / PLAYER.maxHealth) * 100));
    if (hpPct !== this.lastHealthPct) {
      this.lastHealthPct = hpPct;
      this.healthFillEl.style.width = `${hpPct}%`;
    }
    const hpCeil = Math.ceil(state.health);
    if (hpCeil !== this.lastHealthCeil) {
      this.lastHealthCeil = hpCeil;
      this.healthTextEl.textContent = `${hpCeil} / ${PLAYER.maxHealth}`;
    }

    const heatPct = Math.max(0, Math.min(100, state.heatRatio * 100));
    if (heatPct !== this.lastHeatPct) {
      this.lastHeatPct = heatPct;
      this.heatFillEl.style.width = `${heatPct}%`;
    }
    if (state.overheated !== this.lastOverheated) {
      this.lastOverheated = state.overheated;
      this.heatFillEl.classList.toggle('overheated', state.overheated);
      this.heatArcEl.classList.toggle('overheated', state.overheated);
    }
    const heatStatus = state.overheated ? 'COOLING...' : heatPct > 65 ? 'HOT!' : 'READY';
    if (heatStatus !== this.lastHeatStatus) {
      this.lastHeatStatus = heatStatus;
      this.heatStatusEl.textContent = heatStatus;
    }
    const heatHot = state.overheated || heatPct > 65;
    if (heatHot !== this.lastHeatHot) {
      this.lastHeatHot = heatHot;
      this.heatStatusEl.classList.toggle('status-hot', heatHot);
    }

    const dashOffset = (HEAT_ARC_CIRCUMFERENCE * (1 - state.heatRatio)).toFixed(2);
    if (dashOffset !== this.lastDashOffset) {
      this.lastDashOffset = dashOffset;
      this.heatArcEl.style.strokeDashoffset = dashOffset;
    }

    if (state.stars !== this.lastStars) {
      this.lastStars = state.stars;
      this.starsEl.textContent = String(state.stars);
    }
    if (state.objectiveText !== this.lastObjective) {
      this.lastObjective = state.objectiveText;
      this.objectiveEl.textContent = state.objectiveText;
    }

    if (
      state.interactPrompt !== this.lastInteractPrompt ||
      state.interactLocked !== this.lastInteractLocked
    ) {
      this.lastInteractPrompt = state.interactPrompt;
      this.lastInteractLocked = state.interactLocked;
      if (state.interactPrompt) {
        this.interactPromptEl.textContent = state.interactPrompt;
        this.interactPromptEl.classList.toggle('locked', state.interactLocked);
        this.interactPromptEl.classList.remove('hidden');
      } else {
        this.interactPromptEl.classList.add('hidden');
      }
    }
  }
}
