import { SETTINGS_LIMITS } from '../config/balance';

export interface UserSettings {
  fov: number;
  sensitivity: number;
  volume: number;
  cameraShake: boolean;
  motionEffects: boolean;
}

const STORAGE_KEY = 'lanternhold_settings_v1';

export const DEFAULT_SETTINGS: UserSettings = {
  fov: SETTINGS_LIMITS.fov.default,
  sensitivity: SETTINGS_LIMITS.sensitivity.default,
  volume: SETTINGS_LIMITS.volume.default,
  // Default to a steady camera per design doc
  cameraShake: false,
  motionEffects: false,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function sanitizeSettings(raw: Partial<UserSettings> | null | undefined): UserSettings {
  const fov =
    typeof raw?.fov === 'number' && Number.isFinite(raw.fov)
      ? clamp(raw.fov, SETTINGS_LIMITS.fov.min, SETTINGS_LIMITS.fov.max)
      : DEFAULT_SETTINGS.fov;

  const sensitivity =
    typeof raw?.sensitivity === 'number' && Number.isFinite(raw.sensitivity)
      ? clamp(raw.sensitivity, SETTINGS_LIMITS.sensitivity.min, SETTINGS_LIMITS.sensitivity.max)
      : DEFAULT_SETTINGS.sensitivity;

  const volume =
    typeof raw?.volume === 'number' && Number.isFinite(raw.volume)
      ? clamp(raw.volume, SETTINGS_LIMITS.volume.min, SETTINGS_LIMITS.volume.max)
      : DEFAULT_SETTINGS.volume;

  const cameraShake =
    typeof raw?.cameraShake === 'boolean' ? raw.cameraShake : DEFAULT_SETTINGS.cameraShake;

  const motionEffects =
    typeof raw?.motionEffects === 'boolean' ? raw.motionEffects : DEFAULT_SETTINGS.motionEffects;

  return { fov, sensitivity, volume, cameraShake, motionEffects };
}

export function loadSettings(): UserSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return sanitizeSettings(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: UserSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeSettings(settings)));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
