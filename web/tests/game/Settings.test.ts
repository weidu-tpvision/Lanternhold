import { describe, expect, it } from 'vitest';
import { SETTINGS_LIMITS } from '../../src/config/balance';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/game/Settings';

describe('Settings sanitization', () => {
  it('returns default settings for null, undefined, or empty objects', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps out-of-range numeric values to configured limits', () => {
    const clamped = sanitizeSettings({
      fov: 999,
      sensitivity: -5,
      volume: 42,
      cameraShake: true,
      motionEffects: true,
    });

    expect(clamped.fov).toBe(SETTINGS_LIMITS.fov.max);
    expect(clamped.sensitivity).toBe(SETTINGS_LIMITS.sensitivity.min);
    expect(clamped.volume).toBe(SETTINGS_LIMITS.volume.max);
    expect(clamped.cameraShake).toBe(true);
    expect(clamped.motionEffects).toBe(true);
  });

  it('falls back to defaults for NaN or non-finite values', () => {
    const res = sanitizeSettings({
      fov: Number.NaN,
      sensitivity: Number.POSITIVE_INFINITY,
      volume: Number.NEGATIVE_INFINITY,
    });

    expect(res).toEqual(DEFAULT_SETTINGS);
  });
});
