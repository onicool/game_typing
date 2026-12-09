import { describe, expect, it } from 'vitest';
import {
  computeParticleCount,
  EFFECT_INTENSITIES,
  EFFECT_INTENSITY_TABLE,
  FrameDropGuard,
  getEffectIntensityProfile,
  isEffectIntensity,
  isMajorComboMilestone,
  isSelectableEffectIntensity,
  SELECTABLE_EFFECT_INTENSITIES,
} from './intensity';

describe('T15 effect intensity table & performance guard', () => {
  it('defines 3 intensity tiers (standard / vivid / matsuri) with monotonic scaling', () => {
    expect(EFFECT_INTENSITIES).toEqual(['standard', 'vivid', 'matsuri']);
    expect(SELECTABLE_EFFECT_INTENSITIES).toEqual(['standard', 'vivid']);

    const std = EFFECT_INTENSITY_TABLE.standard;
    const viv = EFFECT_INTENSITY_TABLE.vivid;
    const mat = EFFECT_INTENSITY_TABLE.matsuri;

    // Standard preserves legacy baseline (no extra SFX layer, 1x particles/BGM)
    expect(std.particleMultiplier).toBe(1.0);
    expect(std.shakeScale).toBe(1.0);
    expect(std.flashBrightness).toBe(1.0);
    expect(std.sfxLayerGain).toBe(0);
    expect(std.bgmEnergyScale).toBe(1.0);
    expect(std.trailLength).toBe(0);

    // Vivid roughly doubles particles and enables extra layers
    expect(viv.particleMultiplier).toBe(2.0);
    expect(viv.shakeScale).toBeGreaterThan(std.shakeScale);
    expect(viv.flashBrightness).toBeGreaterThan(std.flashBrightness);
    expect(viv.sfxLayerGain).toBeGreaterThan(0);
    expect(viv.bgmEnergyScale).toBeGreaterThan(std.bgmEnergyScale);
    expect(viv.trailLength).toBeGreaterThan(0);

    // Matsuri table is pre-defined above vivid for T12
    expect(mat.particleMultiplier).toBeGreaterThan(viv.particleMultiplier);
    expect(mat.flashBrightness).toBeGreaterThan(viv.flashBrightness);
    expect(mat.sfxLayerGain).toBeGreaterThan(viv.sfxLayerGain);
    expect(mat.bgmEnergyScale).toBeGreaterThan(viv.bgmEnergyScale);
  });

  it('validates intensities and falls back safely to standard on unknown values', () => {
    expect(isEffectIntensity('standard')).toBe(true);
    expect(isEffectIntensity('vivid')).toBe(true);
    expect(isEffectIntensity('matsuri')).toBe(true);
    expect(isEffectIntensity('unknown')).toBe(false);

    expect(isSelectableEffectIntensity('standard')).toBe(true);
    expect(isSelectableEffectIntensity('vivid')).toBe(true);
    expect(isSelectableEffectIntensity('matsuri')).toBe(false);

    expect(getEffectIntensityProfile('vivid')).toBe(EFFECT_INTENSITY_TABLE.vivid);
    expect(getEffectIntensityProfile('matsuri')).toBe(EFFECT_INTENSITY_TABLE.matsuri);
    expect(getEffectIntensityProfile('invalid')).toBe(EFFECT_INTENSITY_TABLE.standard);
    expect(getEffectIntensityProfile(undefined)).toBe(EFFECT_INTENSITY_TABLE.standard);
  });

  it('computes particle spawn counts from intensity and throttle scale', () => {
    expect(computeParticleCount(5, 'standard', 1)).toBe(5);
    expect(computeParticleCount(5, 'vivid', 1)).toBe(10);
    expect(computeParticleCount(5, 'vivid', 0.5)).toBe(5);
    expect(computeParticleCount(5, 'standard', 0.25)).toBe(1);
    expect(computeParticleCount(0, 'vivid', 1)).toBe(0);
    expect(computeParticleCount(5, 'vivid', 0)).toBe(0);
    expect(computeParticleCount(Number.NaN, 'vivid', 1)).toBe(0);
  });

  it('identifies major combo milestones (50, 100, 200, ...)', () => {
    expect(isMajorComboMilestone(50)).toBe(true);
    expect(isMajorComboMilestone(100)).toBe(true);
    expect(isMajorComboMilestone(200)).toBe(true);
    expect(isMajorComboMilestone(300)).toBe(true);
    expect(isMajorComboMilestone(500)).toBe(true);

    expect(isMajorComboMilestone(0)).toBe(false);
    expect(isMajorComboMilestone(15)).toBe(false);
    expect(isMajorComboMilestone(30)).toBe(false);
    expect(isMajorComboMilestone(75)).toBe(false);
    expect(isMajorComboMilestone(150)).toBe(false);
    expect(isMajorComboMilestone(-50)).toBe(false);
    expect(isMajorComboMilestone(Number.NaN)).toBe(false);
  });

  it('throttles particles on sustained frame drops, ignores tab-switch spikes, and recovers when stable', () => {
    const guard = new FrameDropGuard();
    expect(guard.scale).toBe(1.0);
    expect(guard.isThrottled).toBe(false);

    // Steady 60fps frames keep full scale
    for (let i = 0; i < 10; i++) guard.sample(0.016);
    expect(guard.scale).toBe(1.0);

    // Single huge tab-switch spike (>250ms) is ignored
    guard.sample(0.5);
    guard.sample(1.2);
    guard.sample(0.8);
    expect(guard.scale).toBe(1.0);

    // 3 consecutive slow frames (~40ms) step down to 0.5
    guard.sample(0.04);
    guard.sample(0.04);
    expect(guard.scale).toBe(1.0);
    guard.sample(0.04);
    expect(guard.scale).toBe(0.5);
    expect(guard.isThrottled).toBe(true);

    // 3 more slow frames step down to minimum tier 0.25
    guard.sample(0.045);
    guard.sample(0.045);
    guard.sample(0.045);
    expect(guard.scale).toBe(0.25);

    // Sustained stable frames recover step by step (0.25 -> 0.5 -> 1.0)
    for (let i = 0; i < 30; i++) guard.sample(0.016);
    expect(guard.scale).toBe(0.5);
    for (let i = 0; i < 30; i++) guard.sample(0.016);
    expect(guard.scale).toBe(1.0);
    expect(guard.isThrottled).toBe(false);

    // Reset restores immediately
    guard.sample(0.04);
    guard.sample(0.04);
    guard.sample(0.04);
    expect(guard.scale).toBe(0.5);
    guard.reset();
    expect(guard.scale).toBe(1.0);
  });
});
