/**
 * Pure gameplay and movement balance constants for Lanternhold.
 * Kept engine-agnostic so tuning stays centralized and portable.
 */

export const SIMULATION = {
  /** Fixed simulation step (60 Hz) */
  fixedStepSeconds: 1 / 60,
  /** Clamp frame delta to prevent huge jumps on tab switch or lag spikes */
  maxFrameDeltaSeconds: 0.1,
} as const;

export const PLAYER = {
  maxHealth: 100,
  walkSpeed: 6.0, // m/s
  sprintSpeed: 9.0, // m/s
  /** High ground acceleration and deceleration for snappy, responsive turns */
  acceleration: 55.0, // m/s^2
  deceleration: 65.0, // m/s^2
  radius: 0.42, // m (fits comfortably in 3.5 m corridors)
  eyeHeight: 1.6, // m
  /** Radians per pixel at sensitivity 1.0 */
  baseMouseSensitivity: 0.0022,
  maxPitchRadians: (82 * Math.PI) / 180,
} as const;

export const RIFLE = {
  damage: 25,
  fireIntervalSeconds: 0.22,
  heatPerShot: 15,
  maxHeat: 100,
  coolDelaySeconds: 0.35,
  coolRatePerSecond: 45,
  overheatLockSeconds: 1.4,
  maxRange: 65, // m
} as const;

export const MEDKIT = {
  healAmount: 30,
  pickupRadius: 1.05, // m
} as const;

export const PROWLER = {
  maxHealth: 75,
  chaseSpeed: 4.5, // m/s
  patrolSpeed: 2.2, // m/s
  collisionRadius: 0.5, // m
  /** Slightly generous hurtbox for approachable aiming */
  hurtboxRadius: 0.68, // m
  hurtboxHeight: 1.75, // m
  detectRange: 13.0, // m
  attackRange: 2.15, // m
  attackReachMargin: 0.45, // extra reach tolerance on swing resolution
  windupSeconds: 0.8,
  recoverySeconds: 0.7,
  damage: 15,
  stars: 1,
} as const;

export const SPITTER = {
  maxHealth: 50,
  moveSpeed: 3.3, // m/s
  patrolSpeed: 1.9, // m/s
  collisionRadius: 0.48, // m
  hurtboxRadius: 0.66, // m
  hurtboxHeight: 1.85, // m
  detectRange: 16.0, // m
  preferredFireRange: 13.5, // m
  windupSeconds: 1.0,
  releaseCueSeconds: 0.26,
  recoverySeconds: 0.85,
  orbSpeed: 6.0, // m/s
  orbRadius: 0.24, // m
  orbDamage: 10,
  orbLifetimeSeconds: 6.0,
  stars: 1,
} as const;

export const ENEMY_COMMON = {
  defeatFlipSeconds: 0.45,
  investigateTimeoutSeconds: 4.5,
  pathRefreshSeconds: 0.25,
} as const;

export const VAULT_GUARDIAN = {
  maxHealth: 125,
  scale: 1.35,
  stars: 3,
  minChargeRange: 2.8,
  maxChargeRange: 11,
  chargeSpeed: 12,
  chargeDamage: 22,
  windupSeconds: 1.05,
  stunSeconds: 1.9,
  recoverySeconds: 1.0,
  armorDamageScale: 0.44,
  weakPointDamageScale: 2.2,
} as const;

export const INTERACT = {
  maxRange: 3.3, // m
} as const;

export const SETTINGS_LIMITS = {
  fov: { min: 65, max: 100, default: 78, step: 1 },
  sensitivity: { min: 0.25, max: 2.5, default: 1.0, step: 0.05 },
  volume: { min: 0, max: 1, default: 0.7, step: 0.05 },
} as const;
