import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { SoundEngine } from './audio/SoundEngine';
import { INTERACT, MEDKIT, RIFLE, SIMULATION, SPITTER, VAULT_GUARDIAN } from './config/balance';
import {
  type Enemy,
  type EnemyStepContext,
  Prowler,
  Spitter,
  VaultGuardian,
} from './entities/Enemy';
import type { InteractTarget } from './entities/Interactables';
import { type MovementInput, Player } from './entities/Player';
import type { EncounterId } from './game/Encounter';
import type { GuardianChargeEvent } from './game/GuardianCharge';
import { InputController } from './game/InputController';
import { parseRenderProfile, type RenderProfile } from './game/RenderBenchmark';
import { ClearTimeRecord, RunMetrics } from './game/RunRecap';
import { RunState, type SealId } from './game/RunState';
import { loadSettings, saveSettings, type UserSettings } from './game/Settings';
import { isInVaultCheckpointArea } from './level/LanternholdData';
import {
  buildLanternholdLevel,
  type LanternholdLevelData,
  type LevelEnemySpec,
} from './level/LanternholdLevel';
import type { BoxCollider2D } from './physics/collision';
import { raycastWorld, rayVsCylinderY } from './physics/raycast';
import { HudAndMenus, type ScreenMode } from './ui/HudAndMenus';
import { EffectsManager, MedkitPickup, type OrbProjectile } from './vfx/Effects';
import {
  createRenderPipeline,
  type LanternholdBenchHandle,
  type LanternholdBenchReport,
  type RenderFrameParams,
  type RenderPipeline,
} from './vfx/RenderPipeline';

export type { LanternholdBenchHandle, LanternholdBenchReport };

const VICTORY_SHOT_SECONDS = 2.2;

export class Game {
  private readonly renderProfile: RenderProfile;
  private readonly renderPipeline: RenderPipeline;
  private readonly input: InputController;
  private readonly resizeAbort = new AbortController();
  private readonly scene: THREE.Scene;
  private readonly player: Player;
  private readonly ui: HudAndMenus;
  private readonly sound: SoundEngine;
  private readonly effects: EffectsManager;

  private level!: LanternholdLevelData;
  private runState!: RunState;
  private runMetrics!: RunMetrics;
  private readonly clearTimeRecord = new ClearTimeRecord();
  private enemies: Enemy[] = [];
  private readonly solidEnemies: Enemy[] = [];
  private interactWallOccluders: BoxCollider2D[] = [];
  private readonly interactCandidates: InteractTarget[] = [];
  private readonly enemyStepCtx: EnemyStepContext;
  private pendingDamage = 0;
  private enemyEncounterMap = new Map<string, EncounterId>();
  private orbs: OrbProjectile[] = [];
  private medkits: MedkitPickup[] = [];
  private escapeSpawned = false;

  private settings: UserSettings;
  private mode: ScreenMode = 'title';
  private accumulator = 0;
  private lastTimestamp = 0;
  private activeClockMark: number | null = null;
  private rafId = 0;
  private victoryShotRemaining = 0;

  public static async create(canvas: HTMLCanvasElement, uiRoot: HTMLElement): Promise<Game> {
    const settings = loadSettings();
    const renderProfile = parseRenderProfile(window.location.search);
    const enableBenchmark = new URLSearchParams(window.location.search).get('bench') === '1';

    const mount = async (target: HTMLCanvasElement, fallbackReason: string | null = null) => {
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x212638);
      scene.fog = new THREE.FogExp2(0x212638, 0.014);
      const player = new Player(window.innerWidth / window.innerHeight, settings.fov);
      scene.add(player.camera);

      const pipeline = await createRenderPipeline(
        target,
        scene,
        player.camera,
        renderProfile,
        enableBenchmark,
        fallbackReason,
      );
      return new Game(uiRoot, settings, scene, player, pipeline);
    };

    const game = await mount(canvas);
    try {
      await game.renderPipeline.validateFrame?.(game.getRenderFrameParams(0, false));
    } catch (error) {
      const reason = `WebGPU startup frame failed: ${error instanceof Error ? error.message : String(error)}`;
      const target = game.renderPipeline.canvas;
      game.dispose();
      if (renderProfile.backend === 'webgpu-force') throw new Error(reason);
      return mount(target, reason);
    }

    if (game.renderPipeline.activeBackend === 'webgpu') {
      const adapter = game.renderPipeline.adapterLabel;
      console.info(`[Lanternhold] Active renderer: WebGPU${adapter ? ` (${adapter})` : ''}`);
    }
    return game;
  }

  private constructor(
    uiRoot: HTMLElement,
    settings: UserSettings,
    scene: THREE.Scene,
    player: Player,
    renderPipeline: RenderPipeline,
  ) {
    this.settings = settings;
    this.renderProfile = renderPipeline.profile;
    this.scene = scene;
    this.player = player;
    this.renderPipeline = renderPipeline;

    this.sound = new SoundEngine();
    this.sound.setVolume(this.settings.volume);

    this.effects = new EffectsManager(this.scene);

    this.enemyStepCtx = {
      dt: SIMULATION.fixedStepSeconds,
      playerX: 0,
      playerZ: 0,
      playerAlive: true,
      colliders: [],
      navGrid: undefined as unknown as LanternholdLevelData['navGrid'],
      otherEnemies: this.solidEnemies,
      onMeleeHitPlayer: (dmg) => {
        this.pendingDamage += dmg;
      },
      onSpawnOrb: (x, y, z, dx, dz) => {
        this.orbs.push(this.effects.spawnOrb(x, y, z, dx, dz));
      },
      onProwlerWindup: () => this.sound.playProwlerWindup(),
      onProwlerSwing: () => this.sound.playProwlerSwing(),
      onSpitterWindup: () => this.sound.playSpitterWindup(),
      onSpitterFire: () => this.sound.playSpitterFire(),
      onGuardianCharge: (event, x, z) => this.handleGuardianCharge(event, x, z),
    };

    this.player.viewmodelScene.environment = this.renderPipeline.envTexture;
    this.player.viewmodelScene.environmentIntensity = 0.2;

    this.ui = new HudAndMenus(
      uiRoot,
      this.settings,
      {
        onPlay: () => this.input.requestStartOrResume(),
        onRetryCheckpoint: () => this.retryFromCheckpoint(),
        onRestart: () => this.restartRun(),
        onViewRecap: () => this.showVictoryRecap(),
        onSettingsChange: (next) => this.updateSettings(next),
      },
      {
        active: this.renderPipeline.activeBackend,
        adapterLabel: this.renderPipeline.adapterLabel,
        fallbackReason: this.renderPipeline.fallbackReason,
      },
    );
    this.ui.setMode('title');

    this.input = new InputController(this.renderPipeline.canvas, {
      isPlaying: () => this.mode === 'playing',
      onPause: () => this.pauseGame(),
      onToggleMinimap: () => this.ui.toggleMinimap(),
      onStartOrResume: (prepare) => this.finishStartOrResume(prepare),
      onPointerLockMessage: (msg) => this.ui.setPointerLockMessage(msg),
      onUnlockAudio: () => this.sound.unlock(),
    });

    window.addEventListener(
      'resize',
      () => {
        this.player.setAspect(window.innerWidth / window.innerHeight);
        this.renderPipeline.setSize(window.innerWidth, window.innerHeight);
      },
      { signal: this.resizeAbort.signal },
    );

    this.rebuildRun();
  }

  public start(): void {
    this.renderPipeline.installBenchmarkHandle(() => this.mode, {
      enterVaultBenchmark: () => {
        this.runState.phase = 'vault_open';
        this.runState.armVaultCheckpoint();
        this.rebuildFromVaultCheckpoint();
        this.mode = 'playing';
        this.ui.setMode('playing');
      },
      pauseFrames: () => window.cancelAnimationFrame(this.rafId),
      stepFrame: (timestamp, render) => {
        const dt = this.updateFrame(timestamp);
        if (render) this.renderPipeline.renderFrame(this.getRenderFrameParams(dt, false));
      },
      resumeFrames: () => this.scheduleFrames(),
    });
    this.scheduleFrames();
  }

  private scheduleFrames(): void {
    this.lastTimestamp = performance.now();
    this.rafId = window.requestAnimationFrame((t) => this.loop(t));
  }

  public dispose(): void {
    window.cancelAnimationFrame(this.rafId);
    this.resizeAbort.abort();
    this.input.dispose();
    this.clearRunScene();
    this.effects.dispose();
    this.sound.dispose();
    this.ui.dispose();
    this.disposeObject3D(this.player.viewmodelScene);
    this.renderPipeline.dispose();
  }

  private disposeObject3D(root: THREE.Object3D): void {
    // Textures are intentionally preserved because procedural textures are module-cached across runs.
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    root.traverse((obj) => {
      if (
        obj instanceof THREE.InstancedMesh ||
        obj instanceof THREE.Light ||
        obj instanceof Reflector
      ) {
        obj.dispose();
      }
      if (!(obj instanceof THREE.Mesh)) return;
      geometries.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const mat of obj.material) materials.add(mat);
      } else {
        materials.add(obj.material);
      }
    });
    for (const geo of geometries) geo.dispose();
    for (const mat of materials) mat.dispose();
  }

  private clearRunScene(): void {
    this.renderPipeline.clearDirtyShadows();
    if (this.level) {
      this.scene.remove(this.level.group);
      this.disposeObject3D(this.level.group);
    }
    for (const enemy of this.enemies) {
      this.scene.remove(enemy.group);
      this.disposeObject3D(enemy.group);
    }
    this.enemies = [];
    this.enemyEncounterMap.clear();

    for (const orb of this.orbs) {
      orb.remove();
    }
    this.orbs = [];

    for (const kit of this.medkits) {
      this.scene.remove(kit.group);
      this.disposeObject3D(kit.group);
    }
    this.medkits = [];

    this.effects.clear();
  }

  private spawnEnemyFromSpec(spec: LevelEnemySpec): void {
    const options = { zone: spec.zone, patrolPoints: spec.patrolPoints };
    let enemy: Enemy;
    switch (spec.kind) {
      case 'guardian':
        enemy = new VaultGuardian(spec.id, spec.x, spec.z, spec.zone, spec.patrolPoints);
        break;
      case 'prowler':
        enemy = new Prowler(spec.id, spec.x, spec.z, {
          ...options,
          sightObstacleHeight: spec.sightObstacleHeight,
        });
        break;
      case 'spitter':
        enemy = new Spitter(spec.id, spec.x, spec.z, options);
        break;
    }
    this.enemies.push(enemy);
    if (this.renderProfile.floorContactShadows) enemy.enableFloorContactShadow();
    this.enemyEncounterMap.set(spec.id, spec.encounterId);
    this.scene.add(enemy.group);
    this.renderPipeline.invalidateShadowsAt(
      this.level.shadowLights,
      enemy.x,
      enemy.z,
      enemy.radius * 3,
    );
  }

  private mountFreshLevel(): void {
    this.clearRunScene();
    this.escapeSpawned = false;
    this.input.clearInputs();

    this.level = buildLanternholdLevel({
      fakeAO: this.renderProfile.fakeAO,
      volumetricLights: this.renderProfile.volumetricLights,
      waterReflections: this.renderProfile.waterReflections,
      levelEffects: this.renderPipeline.levelEffects,
    });
    this.interactWallOccluders = this.level.colliders.filter(
      (c) => c.id !== 'mara-cell' && !c.id?.startsWith('seal-'),
    );
    this.scene.add(this.level.group);
  }

  private finalizeLevelReset(spawnX: number, spawnZ: number, spawnYaw: number): void {
    this.player.reset(spawnX, spawnZ, spawnYaw);
    this.renderPipeline.updateAtmosphere(this.player.x, this.player.z, 0, true);
    this.level.shadowLights.hub.shadow.needsUpdate = true;
    this.level.shadowLights.vault.shadow.needsUpdate = true;
  }

  private rebuildRun(): void {
    this.mountFreshLevel();

    // Pre-register every encounter's enemy IDs (including escape enemies before spawning!)
    const encounterIds: Record<EncounterId, string[]> = {
      hub: [],
      cistern: [],
      forge: [],
      vault: [],
      escape: [],
    };
    for (const spec of this.level.enemySpecs) {
      encounterIds[spec.encounterId].push(spec.id);
    }
    this.runState = new RunState(encounterIds);
    this.runMetrics = new RunMetrics();

    for (const spec of this.level.enemySpecs) {
      if (!spec.spawnOnEscape) {
        this.spawnEnemyFromSpec(spec);
      }
    }

    for (const kitSpec of this.level.medkitSpawns) {
      const kit = new MedkitPickup(kitSpec.x, kitSpec.z);
      this.medkits.push(kit);
      this.scene.add(kit.group);
    }

    this.ui.setCheckpointAvailable(false);
    this.finalizeLevelReset(this.level.spawn.x, this.level.spawn.z, this.level.spawn.yaw);
  }

  private rebuildFromVaultCheckpoint(): void {
    if (!this.runState.restoreVaultCheckpoint()) {
      this.rebuildRun();
      return;
    }
    this.runMetrics.restoreCheckpoint();

    this.mountFreshLevel();

    // Pre-vault doors open instantly and both seal sockets & pedestals lit
    this.level.doors.cisternEntry.setOpen(true, true);
    this.level.doors.forgeEntry.setOpen(true, true);
    this.level.doors.vault.setOpen(true, true);
    this.level.vaultSockets.blueMat.emissiveIntensity = 1.4;
    this.level.vaultSockets.amberMat.emissiveIntensity = 1.4;
    this.level.seals.blue.step(0, true, true);
    this.level.seals.amber.step(0, true, true);

    // Spawn only the Vault encounter (pre-vault cleared, escape inactive until Mara freed)
    for (const spec of this.level.enemySpecs) {
      if (spec.encounterId === 'vault') {
        this.spawnEnemyFromSpec(spec);
      }
    }

    // Disable pre-vault pickups; keep Vault entry medkit available
    for (const kitSpec of this.level.medkitSpawns) {
      if (!kitSpec.preVault) {
        const kit = new MedkitPickup(kitSpec.x, kitSpec.z);
        this.medkits.push(kit);
        this.scene.add(kit.group);
      }
    }

    this.ui.setCheckpointAvailable(true);
    this.finalizeLevelReset(
      this.level.checkpointSpawn.x,
      this.level.checkpointSpawn.z,
      this.level.checkpointSpawn.yaw,
    );
  }

  private finishStartOrResume(prepare?: () => void): void {
    prepare?.();
    this.mode = 'playing';
    this.activeClockMark = performance.now();
    this.ui.setMode('playing');
  }

  private advanceRunClock(now: number): void {
    const previous = this.activeClockMark;
    if (previous === null || now <= previous) return;
    this.runMetrics.step((now - previous) / 1000);
    this.activeClockMark = now;
  }

  private stopRunClock(): void {
    this.advanceRunClock(performance.now());
    this.activeClockMark = null;
  }

  private pauseGame(): void {
    this.stopRunClock();
    this.input.resetLookFilter();
    this.input.clearInputs();
    this.mode = 'paused';
    this.ui.setMode('paused');
    this.input.exitPointerLock();
  }

  private triggerDefeat(): void {
    this.stopRunClock();
    this.runState.markLost();
    this.input.clearInputs();
    this.mode = 'lost';
    this.ui.setMode('lost');
    this.input.exitPointerLock();
  }

  private triggerVictory(): void {
    this.stopRunClock();
    this.input.clearInputs();
    this.sound.playVictoryFanfare();
    this.level.doors.exit.setOpen(true, true);
    this.renderPipeline.invalidateDoorShadow(this.level.shadowLights, this.level.doors.exit);
    this.level.mara.placeOutsideForVictory(-18.15, -0.58);
    // Look back from the courtyard so Mara and the open gate share the frame.
    this.player.camera.position.set(-21.1, 1.74, 0.05);
    this.player.camera.lookAt(-16.8, 1.39, 0);
    this.ui.clearTransientFeedback();
    const stats = this.runMetrics.summarize();
    this.ui.setVictoryRecap({
      ...stats,
      ...this.clearTimeRecord.record(stats.clearTimeTenths),
      stars: this.runState.stars,
    });
    this.victoryShotRemaining = VICTORY_SHOT_SECONDS;
    this.mode = 'epilogue';
    this.ui.setMode('epilogue');
    this.input.exitPointerLock();
  }

  private showVictoryRecap(): void {
    if (this.mode !== 'epilogue') return;
    this.mode = 'won';
    this.ui.setMode('won');
  }

  private restartRun(): void {
    this.input.requestStartOrResume(() => {
      this.ui.clearTransientFeedback();
      this.rebuildRun();
    });
  }

  private retryFromCheckpoint(): void {
    this.input.requestStartOrResume(() => {
      this.ui.clearTransientFeedback();
      this.rebuildFromVaultCheckpoint();
      this.ui.showEventToast('Retrying from Vault Checkpoint');
    });
  }

  private updateSettings(next: UserSettings): void {
    this.settings = next;
    saveSettings(next);
    this.player.applySettings(next);
    this.sound.setVolume(next.volume);
  }

  private findLookedAtInteractable(): {
    target: InteractTarget;
    prompt: string;
    locked: boolean;
  } | null {
    const { origin, dir } = this.player.getLookRay();
    const worldHit = raycastWorld(origin, dir, this.interactWallOccluders, INTERACT.maxRange);
    let nearestDist = worldHit.distance;
    let bestTarget: InteractTarget | null = null;

    const candidates = this.interactCandidates;
    candidates.length = 0;
    candidates.push(
      this.level.seals.blue.getInteractTarget(),
      this.level.seals.amber.getInteractTarget(),
    );
    if (!this.runState.maraFreed) {
      candidates.push(this.level.mara.getInteractTarget());
    }

    for (const cand of candidates) {
      const t = rayVsCylinderY(origin, dir, cand.hurtbox, nearestDist);
      if (t !== null && t < nearestDist) {
        nearestDist = t;
        bestTarget = cand;
      }
    }

    if (!bestTarget) return null;

    if (bestTarget.kind === 'seal' && bestTarget.sealId) {
      const sealId: SealId = bestTarget.sealId;
      const label = sealId === 'blue' ? 'Blue Seal' : 'Amber Seal';
      if (this.runState.activatedSeals.has(sealId)) {
        return { target: bestTarget, prompt: `${label} is already active`, locked: true };
      }
      if (!this.runState.isSealUnlocked(sealId)) {
        return {
          target: bestTarget,
          prompt: `Defeat the monsters to activate the ${sealId} seal.`,
          locked: true,
        };
      }
      return { target: bestTarget, prompt: `Press E to activate the ${label}`, locked: false };
    }

    // Mara's cell
    if (!this.runState.isMaraCellUnlocked()) {
      return {
        target: bestTarget,
        prompt: 'Defeat the Vault Guardian to free Princess Mara.',
        locked: true,
      };
    }
    return { target: bestTarget, prompt: 'Press E to free Princess Mara', locked: false };
  }

  private handleInteract(): void {
    const looked = this.findLookedAtInteractable();
    if (!looked) return;

    if (looked.locked) {
      this.sound.playLockedBuzz();
      return;
    }

    if (looked.target.kind === 'seal' && looked.target.sealId) {
      const sealId = looked.target.sealId;
      const res = this.runState.tryActivateSeal(sealId);
      if (res.activated) {
        this.sound.playSealActivate();
        if (sealId === 'blue') {
          this.level.vaultSockets.blueMat.emissiveIntensity = 1.4;
        } else {
          this.level.vaultSockets.amberMat.emissiveIntensity = 1.4;
        }
        if (res.events.vaultOpened) {
          this.level.doors.vault.setOpen(true);
          this.sound.playDoorOpen();
          this.ui.showEventToast('Both seals active — the Vault Gate is open!');
        } else {
          const name = sealId === 'blue' ? 'Blue' : 'Amber';
          this.ui.showEventToast(`${name} Seal activated!`);
        }
      }
      return;
    }

    if (looked.target.kind === 'mara_cell') {
      const res = this.runState.tryFreeMara();
      if (res.freed) {
        this.level.mara.setFreed();
        this.level.doors.service.setOpen(true);
        this.sound.playMaraFreed();
        this.sound.playDoorOpen();
        this.ui.showEventToast('Princess Mara is free! Follow her lanterns!');

        if (!this.escapeSpawned) {
          this.escapeSpawned = true;
          for (const spec of this.level.enemySpecs) {
            if (spec.spawnOnEscape) {
              this.spawnEnemyFromSpec(spec);
            }
          }
        }
      }
    }
  }

  private resolvePlayerShot(): void {
    const { origin, dir } = this.player.getLookRay();
    const worldHit = raycastWorld(origin, dir, this.level.colliders, RIFLE.maxRange);
    let nearestDist = worldHit.distance;
    let hitEnemy: Enemy | null = null;
    let weakPointHit = false;

    for (const enemy of this.enemies) {
      if (!enemy.isAlive) continue;
      const weak =
        enemy instanceof VaultGuardian ? enemy.getWeakPointHit(origin, dir, nearestDist) : null;
      const t = weak ?? rayVsCylinderY(origin, dir, enemy.getHurtbox(), nearestDist);
      if (t !== null && t < nearestDist) {
        nearestDist = t;
        hitEnemy = enemy;
        weakPointHit = weak !== null;
      }
    }

    const impactPoint = new THREE.Vector3(
      origin.x + dir.x * nearestDist,
      origin.y + dir.y * nearestDist,
      origin.z + dir.z * nearestDist,
    );

    const muzzlePos = this.player.getMuzzleWorldPosition();
    if (nearestDist > 0.85) {
      this.effects.spawnBoltTracer(muzzlePos, impactPoint);
    }
    this.sound.playRifleShot();

    if (hitEnemy) {
      if (
        hitEnemy instanceof VaultGuardian &&
        !hitEnemy.canTakeDamageFrom(this.player.x, this.player.z)
      ) {
        this.effects.spawnImpactSparks(impactPoint, 0xbfa4ff, 6);
        this.sound.playLockedBuzz();
        this.ui.showEventToast('Step inside the Vault to damage the Guardian.');
        return;
      }
      const armored = hitEnemy instanceof VaultGuardian && !weakPointHit;
      const color = weakPointHit ? 0x79f5ff : armored ? 0xc3b7dc : 0xffcc33;
      this.effects.spawnImpactSparks(impactPoint, color, weakPointHit ? 12 : 8);
      this.ui.triggerHitConfirm();
      if (weakPointHit) {
        this.runMetrics.recordWeakPointHit();
        this.sound.playGuardianWeakPointHit();
      } else {
        this.sound.playHitConfirm();
      }

      let damage: number = RIFLE.damage;
      if (armored) damage *= VAULT_GUARDIAN.armorDamageScale;
      if (weakPointHit) damage *= VAULT_GUARDIAN.weakPointDamageScale;
      const dmgRes = hitEnemy.applyDamage(damage, this.player.x, this.player.z);
      if (dmgRes.defeatedNow) {
        const encId = this.enemyEncounterMap.get(hitEnemy.id);
        if (encId) {
          const runRes = this.runState.recordEnemyDefeated(encId, hitEnemy.id, dmgRes.stars);
          if (runRes.starsAdded > 0) {
            this.sound.playEnemyDefeat();
            this.ui.showStarToast(runRes.starsAdded);
          }
          if (runRes.events.encounterCleared === 'hub') {
            this.level.doors.cisternEntry.setOpen(true);
            this.level.doors.forgeEntry.setOpen(true);
            this.sound.playDoorOpen();
            this.ui.showEventToast('Wing doors opened — explore Cistern or Forge!');
          } else if (runRes.events.encounterCleared === 'cistern') {
            this.ui.showEventToast('Cistern cleared — activate the Blue Seal!');
          } else if (runRes.events.encounterCleared === 'forge') {
            this.ui.showEventToast('Forge cleared — activate the Amber Seal!');
          } else if (runRes.events.encounterCleared === 'vault') {
            this.ui.showEventToast('Guardian defeated — free Princess Mara!');
          }
          if (runRes.events.exitOpened) {
            this.level.doors.exit.setOpen(true);
            this.sound.playDoorOpen();
            this.ui.showEventToast('Exit gate opened — run outside with Mara!');
          }
        }
      }
    } else if (worldHit.hitWorld) {
      this.effects.spawnImpactSparks(impactPoint, 0xffb84d, 5);
    }
  }

  private handleGuardianCharge(event: GuardianChargeEvent, x: number, z: number): void {
    switch (event) {
      case 'windup':
        this.sound.playGuardianWindup();
        this.ui.showEventToast(
          'Guardian charging! Dodge out of the lit path.',
          VAULT_GUARDIAN.windupSeconds + 0.3,
        );
        break;
      case 'launch':
        this.sound.playProwlerSwing();
        break;
      case 'crash':
        this.sound.playGuardianCrash();
        this.effects.spawnImpactSparks(new THREE.Vector3(x, 0.95, z), 0xcfb8b0, 10);
        this.ui.showEventToast(
          'Shoot the glowing crystal on its back!',
          VAULT_GUARDIAN.stunSeconds,
        );
        break;
    }
  }

  private stepSimulation(dt: number, input: MovementInput): void {
    this.solidEnemies.length = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (enemy.isAlive) this.solidEnemies.push(enemy);
    }
    const weaponRes = this.player.step(
      dt,
      input,
      this.level.colliders,
      this.settings,
      this.solidEnemies,
    );
    this.input.stepWheel(dt);
    if (weaponRes.fired) {
      this.resolvePlayerShot();
    }
    if (weaponRes.triggeredOverheat) {
      this.sound.playOverheat();
    }
    if (weaponRes.overheatCleared) {
      this.sound.playCooled();
    }

    if (this.input.consumeInteractRequested()) {
      this.handleInteract();
    }

    // Arm Vault entrance checkpoint once when crossing into the Vault
    if (
      isInVaultCheckpointArea(this.player.x, this.player.z) &&
      this.runState.armVaultCheckpoint()
    ) {
      this.runMetrics.saveCheckpoint();
      this.sound.playCheckpoint();
      this.ui.setCheckpointAvailable(true);
      this.ui.showEventToast('Checkpoint reached: Vault Entrance');
    }

    // Collect damage events for this physics step so a valid escape resolves BEFORE damage
    this.pendingDamage = 0;

    // Step medkits
    for (const kit of this.medkits) {
      if (kit.step(dt, this.player.x, this.player.z, this.player.health)) {
        const healed = this.player.heal(MEDKIT.healAmount);
        if (healed > 0) {
          this.sound.playMedkit();
        }
      }
    }

    // Step doors, seals, and Mara
    for (const door of Object.values(this.level.doors)) {
      if (door.step(dt)) {
        this.renderPipeline.invalidateDoorShadow(this.level.shadowLights, door);
      }
    }
    this.level.seals.blue.step(
      dt,
      this.runState.isSealUnlocked('blue'),
      this.runState.activatedSeals.has('blue'),
    );
    this.level.seals.amber.step(
      dt,
      this.runState.isSealUnlocked('amber'),
      this.runState.activatedSeals.has('amber'),
    );
    this.level.mara.step(dt);

    // Step enemies
    this.enemyStepCtx.dt = dt;
    this.enemyStepCtx.playerX = this.player.x;
    this.enemyStepCtx.playerZ = this.player.z;
    this.enemyStepCtx.playerAlive = this.player.isAlive;
    this.enemyStepCtx.colliders = this.level.colliders;
    this.enemyStepCtx.navGrid = this.level.navGrid;
    for (const enemy of this.enemies) {
      if (enemy.removed) continue;
      const { x, z } = enemy;
      enemy.step(this.enemyStepCtx);
      // Active enemies animate even while stationary. Include both ends of a move
      // so crossing out of a light's range or disappearing clears the old shadow.
      const shadowRadius = enemy.radius * 3;
      this.renderPipeline.invalidateShadowsAt(this.level.shadowLights, x, z, shadowRadius);
      if (enemy.x !== x || enemy.z !== z) {
        this.renderPipeline.invalidateShadowsAt(
          this.level.shadowLights,
          enemy.x,
          enemy.z,
          shadowRadius,
        );
      }
    }

    // Step Spitter orbs
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const orb = this.orbs[i];
      const hit = orb.step(dt, this.level.colliders, this.player.x, this.player.z);
      if (hit === 'player') {
        this.effects.spawnImpactSparks(new THREE.Vector3(orb.x, orb.y, orb.z), 0xff70d9, 7);
        this.pendingDamage += SPITTER.orbDamage;
      } else if (hit === 'wall') {
        this.effects.spawnImpactSparks(new THREE.Vector3(orb.x, orb.y, orb.z), 0xff70d9, 5);
      }
      if (!orb.alive) {
        orb.remove();
        this.orbs.splice(i, 1);
      }
    }

    // Resolve valid exit crossing BEFORE applying damage from this step
    if (this.player.x <= this.level.exitThresholdX && this.runState.tryWin(this.player.isAlive)) {
      this.triggerVictory();
      return;
    }

    if (this.pendingDamage > 0) {
      const applied = this.player.takeDamage(this.pendingDamage);
      if (applied > 0) {
        this.runMetrics.recordDamage(applied);
        this.sound.playPlayerHurt();
        this.ui.triggerDamageFlash();
        if (!this.player.isAlive) {
          this.triggerDefeat();
          return;
        }
      }
    }

    this.effects.step(dt);
    this.level.stepAtmosphere(dt);
    this.ui.stepEffects(dt);
  }

  private loop(timestamp: number): void {
    const measuring = this.renderPipeline.recordFrameDelta(timestamp - this.lastTimestamp);
    const dt = this.updateFrame(timestamp);
    this.renderPipeline.renderFrame(this.getRenderFrameParams(dt, measuring));
    this.rafId = window.requestAnimationFrame((t) => this.loop(t));
  }

  private updateFrame(timestamp: number): number {
    const rawDeltaMs = timestamp - this.lastTimestamp;
    this.ui.recordFrameSample?.(
      rawDeltaMs,
      this.renderPipeline.canvas.width,
      this.renderPipeline.canvas.height,
    );
    const rawDt = rawDeltaMs / 1000;
    this.lastTimestamp = timestamp;
    const clampedDt = Math.min(Math.max(rawDt, 0), SIMULATION.maxFrameDeltaSeconds);

    if (this.mode === 'playing') {
      this.advanceRunClock(timestamp);
      const look = this.input.consumeLookDelta(clampedDt);
      if (look.dx !== 0 || look.dy !== 0) {
        this.player.applyLookDelta(look.dx, look.dy, this.settings.sensitivity);
      }
      this.accumulator += clampedDt;
      while (this.accumulator >= SIMULATION.fixedStepSeconds && this.mode === 'playing') {
        const input = this.input.readMovementInput();
        this.stepSimulation(SIMULATION.fixedStepSeconds, input);
        this.accumulator -= SIMULATION.fixedStepSeconds;
      }

      const looked = this.findLookedAtInteractable();
      this.ui.updateHud({
        health: this.player.health,
        heatRatio: this.player.weapon.heatRatio,
        overheated: this.player.weapon.overheated,
        stars: this.runState.stars,
        objectiveText: this.runState.getObjectiveText(),
        interactPrompt: looked ? looked.prompt : null,
        interactLocked: looked ? looked.locked : false,
      });

      if (this.ui.isMinimapVisible()) {
        const maraPos = this.level.mara.getPosition();
        this.ui.updateMinimap({
          walls: this.level.colliders,
          doors: [
            {
              collider: this.level.doors.cisternEntry.collider,
              opened: this.level.doors.cisternEntry.opened,
              color: '#4fc3f7',
            },
            {
              collider: this.level.doors.forgeEntry.collider,
              opened: this.level.doors.forgeEntry.opened,
              color: '#ffb703',
            },
            {
              collider: this.level.doors.vault.collider,
              opened: this.level.doors.vault.opened,
              color: '#d4a5ff',
            },
            {
              collider: this.level.doors.service.collider,
              opened: this.level.doors.service.opened,
              color: '#ffd166',
            },
            {
              collider: this.level.doors.exit.collider,
              opened: this.level.doors.exit.opened,
              color: '#74e39a',
            },
          ],
          playerX: this.player.x,
          playerZ: this.player.z,
          playerYaw: this.player.yaw,
          enemies: this.enemies
            .filter((e) => e.isAlive)
            .map((e) => ({ x: e.x, z: e.z, kind: e.kind })),
          medkits: this.medkits.filter((k) => !k.collected).map((k) => ({ x: k.x, z: k.z })),
          seals: [
            {
              x: this.level.seals.blue.x,
              z: this.level.seals.blue.z,
              id: 'blue',
              active: this.runState.activatedSeals.has('blue'),
            },
            {
              x: this.level.seals.amber.x,
              z: this.level.seals.amber.z,
              id: 'amber',
              active: this.runState.activatedSeals.has('amber'),
            },
          ],
          maraX: maraPos.x,
          maraZ: maraPos.z,
          exitOpen: this.runState.exitOpen,
        });
      }

      if (this.mode === 'playing') {
        const renderAlpha = Math.max(
          0,
          Math.min(1, this.accumulator / SIMULATION.fixedStepSeconds),
        );
        this.player.applyRenderInterpolation(
          renderAlpha,
          this.settings.motionEffects,
          this.settings.cameraShake,
        );
        for (const enemy of this.enemies) {
          enemy.applyRenderInterpolation(renderAlpha);
        }
        for (const orb of this.orbs) {
          orb.applyRenderInterpolation(renderAlpha);
        }
      }
    } else {
      this.accumulator = 0;
      this.ui.stepEffects(clampedDt);
      if (this.mode === 'epilogue' || this.mode === 'won') {
        this.level.mara.step(clampedDt);
        if (this.mode === 'epilogue') {
          this.victoryShotRemaining -= clampedDt;
          if (this.victoryShotRemaining <= 0) this.showVictoryRecap();
        }
      }
    }

    return clampedDt;
  }

  private getRenderFrameParams(dt: number, measuring: boolean): RenderFrameParams {
    return {
      camera: this.player.camera,
      viewmodelScene: this.player.viewmodelScene,
      viewmodelCamera: this.player.viewmodelCamera,
      level: this.level,
      playerX: this.player.x,
      playerZ: this.player.z,
      dt,
      renderViewmodel: this.mode !== 'epilogue' && this.mode !== 'won',
      measuring,
    };
  }
}
