/** Centralized effect intensity configuration & adaptive frame-drop guard (T15). */

export type EffectIntensity = 'standard' | 'vivid' | 'matsuri';

export const EFFECT_INTENSITIES: readonly EffectIntensity[] = ['standard', 'vivid', 'matsuri'];

/** Intensities selectable in the standard Settings modal (matsuri is reserved for T12). */
export const SELECTABLE_EFFECT_INTENSITIES: readonly Exclude<EffectIntensity, 'matsuri'>[] = [
  'standard',
  'vivid',
];

export const EFFECT_INTENSITY_LABELS: Readonly<Record<EffectIntensity, string>> = {
  standard: '標準',
  vivid: '派手',
  matsuri: '祭',
};

export interface EffectIntensityProfile {
  /** Multiplier for particle spawn counts on hits/clears. */
  readonly particleMultiplier: number;
  /** Scale for miss-only micro screen shake (never applied to correct hits). */
  readonly shakeScale: number;
  /** Brightness multiplier for impact flashes, edge pulses, and FEVER aura/glow. */
  readonly flashBrightness: number;
  /** Gain multiplier for extra SFX layers (0 = standard T4 v2 behavior unchanged). */
  readonly sfxLayerGain: number;
  /** Energy/percussion multiplier for BGM FEVER layers (1.0 = standard T5 behavior unchanged). */
  readonly bgmEnergyScale: number;
  /** Trail history length for hit particles (0 = disabled). */
  readonly trailLength: number;
  /** Multiplier for word-clear washi confetti count. */
  readonly confettiMultiplier: number;
}

export const EFFECT_INTENSITY_TABLE: Readonly<Record<EffectIntensity, EffectIntensityProfile>> = {
  standard: {
    particleMultiplier: 1.0,
    shakeScale: 1.0,
    flashBrightness: 1.0,
    sfxLayerGain: 0,
    bgmEnergyScale: 1.0,
    trailLength: 0,
    confettiMultiplier: 1.0,
  },
  vivid: {
    particleMultiplier: 2.0,
    shakeScale: 1.35,
    flashBrightness: 1.45,
    sfxLayerGain: 1.0,
    bgmEnergyScale: 1.3,
    trailLength: 4,
    confettiMultiplier: 2.0,
  },
  matsuri: {
    particleMultiplier: 3.0,
    shakeScale: 1.5,
    flashBrightness: 1.85,
    sfxLayerGain: 1.35,
    bgmEnergyScale: 1.6,
    trailLength: 6,
    confettiMultiplier: 3.0,
  },
};

export function isEffectIntensity(value: unknown): value is EffectIntensity {
  return value === 'standard' || value === 'vivid' || value === 'matsuri';
}

export function isSelectableEffectIntensity(value: unknown): value is Exclude<EffectIntensity, 'matsuri'> {
  return value === 'standard' || value === 'vivid';
}

export function getEffectIntensityProfile(intensity: EffectIntensity | string | undefined): EffectIntensityProfile {
  if (isEffectIntensity(intensity)) {
    return EFFECT_INTENSITY_TABLE[intensity];
  }
  return EFFECT_INTENSITY_TABLE.standard;
}

/** True for major combo milestones (50, 100, 200, 300, ...). */
export function isMajorComboMilestone(combo: number): boolean {
  if (!Number.isFinite(combo) || combo < 50) return false;
  return combo === 50 || combo % 100 === 0;
}

/** Computes effective particle spawn count applying intensity multiplier and performance throttle. */
export function computeParticleCount(
  baseCount: number,
  intensity: EffectIntensity,
  throttleScale = 1,
  minWhenActive = 1,
): number {
  if (!Number.isFinite(baseCount) || baseCount <= 0) return 0;
  const profile = getEffectIntensityProfile(intensity);
  const safeThrottle = Number.isFinite(throttleScale) ? Math.max(0, Math.min(1, throttleScale)) : 1;
  if (safeThrottle === 0) return 0;
  const scaled = Math.round(baseCount * profile.particleMultiplier * safeThrottle);
  return Math.max(minWhenActive, scaled);
}

const THROTTLE_TIERS = [1.0, 0.5, 0.25] as const;
const SLOW_FRAME_MS = 28; // ~35fps threshold
const RECOVER_FRAME_MS = 20; // ~50fps+ stable threshold
const SPIKE_IGNORE_MS = 250; // ignore tab-switch / pause resume spikes
const SLOW_STREAK_TRIGGER = 3;
const RECOVER_STREAK_TRIGGER = 30;

/**
 * Lightweight rAF frame-drop guard that steps down particle spawn density
 * when sustained frame drops are detected and recovers smoothly once stable.
 */
export class FrameDropGuard {
  private tierIndex = 0;
  private slowStreak = 0;
  private recoverStreak = 0;

  get scale(): number {
    return THROTTLE_TIERS[this.tierIndex];
  }

  get isThrottled(): boolean {
    return this.tierIndex > 0;
  }

  reset() {
    this.tierIndex = 0;
    this.slowStreak = 0;
    this.recoverStreak = 0;
  }

  /** Record a frame delta in seconds and return the updated particle scale (1.0 / 0.5 / 0.25). */
  sample(dtSec: number): number {
    if (!Number.isFinite(dtSec) || dtSec <= 0) return this.scale;
    const dtMs = dtSec * 1000;
    if (dtMs > SPIKE_IGNORE_MS) return this.scale;

    if (dtMs > SLOW_FRAME_MS) {
      this.slowStreak++;
      this.recoverStreak = 0;
      if (this.slowStreak >= SLOW_STREAK_TRIGGER && this.tierIndex < THROTTLE_TIERS.length - 1) {
        this.tierIndex++;
        this.slowStreak = 0;
      }
    } else if (dtMs <= RECOVER_FRAME_MS) {
      this.slowStreak = 0;
      if (this.tierIndex > 0) {
        this.recoverStreak++;
        if (this.recoverStreak >= RECOVER_STREAK_TRIGGER) {
          this.tierIndex--;
          this.recoverStreak = 0;
        }
      }
    } else {
      // Middle zone (20-28ms): hold current tier without resetting recovery progress too harshly
      this.slowStreak = 0;
      this.recoverStreak = 0;
    }

    return this.scale;
  }
}
