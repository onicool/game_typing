/** Tactile Web Audio synthesizer for KAIDA typing SFX. */

import { getEffectIntensityProfile, type EffectIntensity } from './intensity';

export type SoundProfile =
  | 'tactile'
  | 'crystal'
  | 'typewriter'
  | 'minimal'
  | 'hyoshigi'
  | 'koto'
  | 'mech-linear'
  | 'mech-tactile';

export const SOUND_PROFILES: readonly SoundProfile[] = [
  'tactile',
  'crystal',
  'typewriter',
  'minimal',
  'hyoshigi',
  'koto',
  'mech-linear',
  'mech-tactile',
];

const DEFAULT_VOLUME = 0.75;
const MASTER_GAIN = 0.62 / DEFAULT_VOLUME;
const PENTA = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
const YO_SCALE = [293.66, 329.63, 392.0, 440.0, 493.88, 587.33, 659.25, 783.99];

/** Crisp keystroke attack (<= 5ms) and tight decay envelope bounds. */
export const KEY_ATTACK_SEC = 0.002;
export const NOISE_ATTACK_SEC = 0.0015;
export const KEY_DECAY_RANGE_MS = { min: 100, max: 180 } as const;

/** Pentatonic combo pitch-ladder steps (1 step per 10 combo, capped at +1 octave). */
export const COMBO_LADDER_STEP_SIZE = 10;
export const COMBO_LADDER_SEMITONES = [0, 2, 4, 7, 9, 12] as const;
/** T12 Matsuri extended pitch-ladder steps (1 step per 10 combo, extended to +2 octaves). */
export const MATSURI_COMBO_LADDER_SEMITONES = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24] as const;

const VARIATION_PITCH_MIN = 0.98;
const VARIATION_PITCH_SPAN = 0.04; // ±2%
const VARIATION_GAIN_MIN = 0.90;
const VARIATION_GAIN_SPAN = 0.20; // ±10%

const SPEED_KPS_FLOOR = 2;
const SPEED_KPS_CEIL = 12;
const SPEED_MAX_GAIN_BOOST = 0.12;   // up to +12% (~+1.0dB, well within +3dB budget)
const SPEED_MAX_CUTOFF_BOOST = 0.35; // up to +35% filter brightness

const MISS_DUCK_GAIN = 0.45;
const MISS_DUCK_ATTACK = 0.008;
const MISS_DUCK_HOLD = 0.03;
const MISS_DUCK_RELEASE = 0.14;

export interface HitVariation {
  pitch: number;
  gain: number;
}

export interface SpeedModulation {
  gainMultiplier: number;
  cutoffMultiplier: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

export function getComboHarmonyTier(combo: number, fever = false): 0 | 1 | 2 | 3 {
  if (fever || combo >= 50) return 3;
  if (combo >= 30) return 2;
  if (combo >= 15) return 1;
  return 0;
}

export function getComboPitchLadderStep(combo: number, matsuri = false): number {
  if (!Number.isFinite(combo) || combo <= 0) return 0;
  const table = matsuri ? MATSURI_COMBO_LADDER_SEMITONES : COMBO_LADDER_SEMITONES;
  return Math.min(table.length - 1, Math.floor(combo / COMBO_LADDER_STEP_SIZE));
}

export function getComboPitchRatio(combo: number, matsuri = false): number {
  const table = matsuri ? MATSURI_COMBO_LADDER_SEMITONES : COMBO_LADDER_SEMITONES;
  const step = getComboPitchLadderStep(combo, matsuri);
  const semitones = table[step];
  return 2 ** (semitones / 12);
}

/** Smoothly resets or glides the combo pitch ladder without jarring drops. */
export function smoothPitchLadder(current: number, target: number, reset = false): number {
  const safeCurrent = Number.isFinite(current) && current > 0 ? current : 1;
  const safeTarget = Number.isFinite(target) && target > 0 ? target : 1;
  if (!reset && safeTarget >= safeCurrent) return safeTarget;
  const next = safeCurrent + (safeTarget - safeCurrent) * 0.45;
  return Math.abs(next - safeTarget) < 0.005 ? safeTarget : next;
}

/** Per-hit micro-variation: pitch ±2%, volume ±10%. */
export function computeHitVariation(
  pitchRand = Math.random(),
  gainRand = Math.random(),
): HitVariation {
  return {
    pitch: VARIATION_PITCH_MIN + clamp01(pitchRand) * VARIATION_PITCH_SPAN,
    gain: VARIATION_GAIN_MIN + clamp01(gainRand) * VARIATION_GAIN_SPAN,
  };
}

/** Speed-linked gain and filter brightness modulation derived from KPS. */
export function computeSpeedModulation(kps: number): SpeedModulation {
  if (!Number.isFinite(kps) || kps <= SPEED_KPS_FLOOR) {
    return { gainMultiplier: 1, cutoffMultiplier: 1 };
  }
  const t = Math.min(1, (kps - SPEED_KPS_FLOOR) / (SPEED_KPS_CEIL - SPEED_KPS_FLOOR));
  return {
    gainMultiplier: 1 + t * SPEED_MAX_GAIN_BOOST,
    cutoffMultiplier: 1 + t * SPEED_MAX_CUTOFF_BOOST,
  };
}

/** Smoothly estimates effective typing speed (KPS) from inter-keystroke intervals. */
export function estimateKps(prevKps: number, dtSec: number): number {
  const safePrev = Number.isFinite(prevKps) && prevKps > 0 ? prevKps : 0;
  if (!Number.isFinite(dtSec) || dtSec <= 0) return safePrev;
  if (dtSec > 1.2) return 0;
  const instant = Math.min(20, 1 / Math.max(0.03, dtSec));
  return safePrev === 0 ? instant : safePrev * 0.7 + instant * 0.3;
}

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private duck!: GainNode;
  private delaySend!: GainNode;
  private noise!: AudioBuffer;
  private _enabled = true;
  private _volume = DEFAULT_VOLUME;
  private _profile: SoundProfile = 'tactile';
  private _intensity: EffectIntensity = 'standard';
  private failed = false;
  private resuming: AudioContext | null = null;
  private lastHitAt = -Infinity;
  private ladderRatio = 1;
  private lastCombo = 0;
  private estimatedKps = 0;
  onAvailabilityChange?: () => void;

  get unavailable(): boolean { return this.failed; }

  get enabled(): boolean { return this._enabled; }
  set enabled(enabled: boolean) {
    if (enabled && !this._enabled && this.failed) {
      this.failed = false;
      this._enabled = enabled;
      this.onAvailabilityChange?.();
    }
    this._enabled = enabled;
    this.play(() => this.rampMaster());
  }

  get volume(): number { return this._volume; }
  setVolume(v: number) {
    this._volume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
    this.play(() => this.rampMaster());
  }

  get profile(): SoundProfile { return this._profile; }
  set profile(p: SoundProfile) { this._profile = p; }

  get intensity(): EffectIntensity { return this._intensity; }
  setIntensity(intensity: EffectIntensity) { this._intensity = intensity; }

  /** Must be called from a user gesture (click or keydown). */
  ensure() {
    if (!this.enabled || this.volume === 0 || this.failed) return;
    try {
      if (this.ctx?.state === 'closed') this.ctx = null;
      if (!this.ctx) this.initialize();
      const ctx = this.ctx!;
      if (ctx.state !== 'running' && this.resuming !== ctx) {
        this.resuming = ctx;
        void ctx.resume().catch(() => this.fail(ctx)).finally(() => {
          if (this.resuming === ctx) this.resuming = null;
        });
      }
    } catch {
      this.fail(this.ctx);
    }
  }

  private rampMaster() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const gain = this.master.gain;
    this.holdParam(gain, t);
    gain.linearRampToValueAtTime(this._enabled ? this._volume * MASTER_GAIN : 0, t + 0.03);
  }

  private holdParam(param: AudioParam, t: number) {
    if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(t);
    else {
      const current = param.value;
      param.cancelScheduledValues(t);
      param.setValueAtTime(current, t);
    }
  }

  private duckOnMiss(t: number) {
    const gain = this.duck.gain;
    this.holdParam(gain, t);
    gain.linearRampToValueAtTime(MISS_DUCK_GAIN, t + MISS_DUCK_ATTACK);
    gain.setValueAtTime(MISS_DUCK_GAIN, t + MISS_DUCK_HOLD);
    gain.linearRampToValueAtTime(1, t + MISS_DUCK_RELEASE);
  }

  private initialize() {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    try {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      comp.connect(ctx.destination);

      this.master = ctx.createGain();
      this.master.gain.value = this._enabled ? this._volume * MASTER_GAIN : 0;
      this.master.connect(comp);

      this.duck = ctx.createGain();
      this.duck.gain.value = 1;
      this.duck.connect(this.master);

      const delay = ctx.createDelay(1);
      delay.delayTime.value = 0.12;
      const fb = ctx.createGain();
      fb.gain.value = 0.14;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 2400;
      this.delaySend = ctx.createGain();
      this.delaySend.gain.value = 0.12;
      this.delaySend.connect(delay);
      delay.connect(tone);
      tone.connect(fb);
      fb.connect(delay);
      tone.connect(this.duck);

      const len = Math.max(8, Math.floor(ctx.sampleRate * 0.5));
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      this.ctx = ctx;
    } catch (error) {
      this.close(ctx);
      throw error;
    }
  }

  private close(ctx: AudioContext) {
    try { void ctx.close().catch(() => {}); } catch { /* already closed */ }
  }

  private fail(ctx: AudioContext | null) {
    if (ctx && ctx !== this.ctx) return;
    this.ctx = null;
    this.resuming = null;
    if (ctx) this.close(ctx);
    if (!this.failed) {
      this.failed = true;
      this.onAvailabilityChange?.();
    }
  }

  private play(effect: () => void) {
    const ctx = this.ctx;
    try { effect(); } catch { this.fail(ctx); }
  }

  private live(): AudioContext | null {
    return this.enabled && this.volume > 0 && this.ctx?.state === 'running' ? this.ctx : null;
  }

  keyHit(combo = 0, critical = false, fever = false, kps?: number) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      const dt = t - this.lastHitAt;
      if (dt < 0.014 && !critical) return;
      this.lastHitAt = t;

      // Update effective typing speed (explicit KPS or interval-estimated)
      if (typeof kps === 'number' && Number.isFinite(kps)) {
        this.estimatedKps = Math.max(0, kps);
      } else if (Number.isFinite(dt)) {
        this.estimatedKps = estimateKps(this.estimatedKps, dt);
      }

      // Update pentatonic combo pitch ladder with smooth reset on break
      const targetLadder = getComboPitchRatio(combo, this._intensity === 'matsuri');
      const comboDropped = combo < this.lastCombo;
      this.ladderRatio = smoothPitchLadder(this.ladderRatio, targetLadder, comboDropped);
      this.lastCombo = combo;

      const variation = computeHitVariation();
      const speed = computeSpeedModulation(this.estimatedKps);
      const tier = getComboHarmonyTier(combo, fever);

      // Gentle pitch lift for percussive bodies so they rise without becoming shrill
      const bodyPitch = variation.pitch * (1 + (this.ladderRatio - 1) * 0.22);
      const gainScale = variation.gain * speed.gainMultiplier;
      const bright = speed.cutoffMultiplier;

      if (this._profile === 'tactile') {
        // Click layer (subtle high attack) + Body layer (dominant mid-low resonance)
        this.noiseBurst(t, 0.014, 2450 * variation.pitch * bright, 0.075 * gainScale, 'bandpass', 1400 * bright);
        this.sweepVoice(t, 'sine', 215 * bodyPitch, 112 * bodyPitch, 0.115, 0.13 * gainScale, 1900 * bright);
        this.comboHarmony(t, combo, tier, fever, PENTA, 0.02 * gainScale, false, this.ladderRatio, bright);
        if (critical) {
          this.voice(t, 'triangle', 1318.51 * variation.pitch, 0.105, 0.042 * gainScale, 6500 * bright, false);
        }
      } else if (this._profile === 'crystal') {
        const idx = combo % PENTA.length;
        const freq = PENTA[idx] * variation.pitch * (1 + (this.ladderRatio - 1) * 0.35) * (critical || fever ? 1.25 : 1);
        this.noiseBurst(t, 0.009, 5200 * variation.pitch * bright, 0.032 * gainScale, 'bandpass', 3000 * bright);
        this.voice(t, 'sine', freq, 0.135, 0.082 * gainScale, 5500 * bright, true);
        this.voice(t, 'triangle', freq * 2, 0.065, 0.02 * gainScale, 7000 * bright, false);
        if (tier >= 2) {
          this.voice(t + 0.008, 'sine', freq * 1.5, 0.12, 0.026 * gainScale, 6200 * bright, true);
        }
        if (tier >= 3) {
          this.voice(t + 0.016, 'triangle', freq * 1.25, 0.125, 0.022 * gainScale, 6800 * bright, true);
        }
      } else if (this._profile === 'typewriter') {
        this.noiseBurst(t, 0.016, 4100 * variation.pitch * bright, 0.095 * gainScale, 'bandpass', 2100 * bright);
        this.sweepVoice(t, 'triangle', 980 * bodyPitch, 520 * bodyPitch, 0.11, 0.105 * gainScale, 5600 * bright);
        this.comboHarmony(t, combo, tier, fever, PENTA, 0.016 * gainScale, false, this.ladderRatio, bright);
        if (critical) this.voice(t, 'sine', 1567.98 * variation.pitch, 0.10, 0.038 * gainScale, 7000 * bright, false);
      } else if (this._profile === 'hyoshigi') {
        this.hyoshigiClack(t, bodyPitch, gainScale, bright);
        this.comboHarmony(t, combo, tier, fever, YO_SCALE, 0.022 * gainScale, true, this.ladderRatio, bright);
        if (critical) {
          this.voice(t, 'triangle', 1567.98 * variation.pitch, 0.11, 0.04 * gainScale, 6800 * bright, true);
        }
      } else if (this._profile === 'koto') {
        const idx = combo % YO_SCALE.length;
        const freq = YO_SCALE[idx] * variation.pitch * (1 + (this.ladderRatio - 1) * 0.35) * (fever ? 1.25 : 1);
        this.noiseBurst(t, 0.01, 4200 * variation.pitch * bright, 0.045 * gainScale, 'bandpass', 2400 * bright);
        this.pluckVoice(t, freq, 0.15, 0.095 * gainScale, true, bright);
        if (tier >= 1) {
          this.voice(t + 0.006, 'sine', freq * 2, 0.11, 0.022 * gainScale, 6500 * bright, true);
        }
        if (tier >= 2) {
          this.pluckVoice(t + 0.012, freq * 1.5, 0.13, 0.034 * gainScale, true, bright);
        }
        if (tier >= 3) {
          this.voice(t + 0.02, 'triangle', freq * 3, 0.12, 0.02 * gainScale, 7400 * bright, true);
        }
        if (critical) {
          this.pluckVoice(t + 0.014, freq * 2, 0.155, 0.044 * gainScale, true, bright);
        }
      } else if (this._profile === 'mech-linear') {
        this.noiseBurst(t, 0.014, 1750 * variation.pitch * bright, 0.07 * gainScale, 'bandpass', 780 * bright);
        this.sweepVoice(t, 'sine', 170 * bodyPitch, 88 * bodyPitch, 0.12, 0.135 * gainScale, 1250 * bright);
        this.sweepVoice(t, 'triangle', 460 * bodyPitch, 240 * bodyPitch, 0.055, 0.042 * gainScale, 1900 * bright);
        this.comboHarmony(t, combo, tier, fever, PENTA, 0.018 * gainScale, false, this.ladderRatio, bright);
        if (critical) {
          this.voice(t, 'triangle', 1174.66 * variation.pitch, 0.105, 0.038 * gainScale, 5800 * bright, false);
        }
      } else if (this._profile === 'mech-tactile') {
        // Stage 1: crisp tactile bump (subtle high click)
        this.noiseBurst(t, 0.01, 3400 * variation.pitch * bright, 0.08 * gainScale, 'bandpass', 1900 * bright);
        this.sweepVoice(t, 'triangle', 1450 * bodyPitch, 760 * bodyPitch, 0.018, 0.05 * gainScale, 4500 * bright);
        // Stage 2: resonant bottom-out thock (dominant mid-low body)
        this.noiseBurst(t + 0.008, 0.014, 1750 * variation.pitch * bright, 0.06 * gainScale, 'bandpass', 900 * bright);
        this.sweepVoice(t + 0.008, 'sine', 225 * bodyPitch, 112 * bodyPitch, 0.125, 0.125 * gainScale, 1500 * bright);
        this.comboHarmony(t, combo, tier, fever, PENTA, 0.02 * gainScale, false, this.ladderRatio, bright);
        if (critical) {
          this.voice(t, 'triangle', 1318.51 * variation.pitch, 0.105, 0.04 * gainScale, 6400 * bright, false);
        }
      } else {
        // Legacy minimal profile: preserve understated, clean character
        this.sweepVoice(t, 'sine', 640 * variation.pitch, 420 * variation.pitch, 0.022, 0.055 * variation.gain, 2200);
        if (tier >= 2) {
          const note = PENTA[combo % PENTA.length];
          this.voice(t, 'sine', note, 0.04, 0.014, 3600, false);
        }
        if (tier >= 3) {
          const note = PENTA[combo % PENTA.length];
          this.voice(t + 0.01, 'sine', note * 1.5, 0.05, 0.012, 4200, true);
        }
      }

      // T15: 3rd subtle high-register shimmer layer when effect intensity is vivid/matsuri
      const sfxLayerGain = getEffectIntensityProfile(this._intensity).sfxLayerGain;
      if (sfxLayerGain > 0 && this._profile !== 'minimal') {
        this.shimmerLayer(t, combo, fever, variation.pitch, gainScale * sfxLayerGain, bright);
      }
    });
  }

  wordClear(clean: boolean, fever = false) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      if (this._profile === 'typewriter') {
        if (clean) {
          this.voice(t, 'sine', 1760, 0.12, 0.055, 7000, true);
          this.voice(t + 0.036, 'sine', 2637.02, 0.145, 0.042, 8000, true);
        } else {
          this.voice(t, 'sine', 1318.51, 0.10, 0.042, 6200, false);
          this.voice(t + 0.036, 'sine', 1760, 0.12, 0.038, 6800, false);
        }
        return;
      }
      if (this._profile === 'hyoshigi') {
        this.hyoshigiClack(t, 1, 0.82, 1);
        if (clean) {
          this.hyoshigiClack(t + 0.055, 1.03, 0.9, 1.05);
          this.voice(t + 0.055, 'sine', 659.25, 0.115, 0.042, 6000, true);
          this.voice(t + 0.092, 'sine', 880, 0.145, 0.045, 6500, true);
          if (fever) this.voice(t + 0.128, 'triangle', 1174.66, 0.155, 0.036, 7200, true);
        } else {
          this.voice(t + 0.028, 'sine', 440, 0.10, 0.034, 4200, false);
          this.voice(t + 0.064, 'sine', 587.33, 0.115, 0.034, 4800, false);
        }
        return;
      }
      if (this._profile === 'koto') {
        if (clean) {
          const notes = fever ? [587.33, 880, 1174.66] : [587.33, 880];
          notes.forEach((f, i) => this.pluckVoice(t + i * 0.036, f, 0.155, 0.058, true));
        } else {
          this.pluckVoice(t, 392.0, 0.12, 0.045, false);
          this.pluckVoice(t + 0.036, 493.88, 0.135, 0.044, false);
        }
        return;
      }
      if (this._profile === 'mech-linear' || this._profile === 'mech-tactile') {
        this.noiseBurst(t, 0.016, this._profile === 'mech-tactile' ? 2800 : 1400, 0.065, 'bandpass', 800);
        this.sweepVoice(t, 'sine', 165, 88, 0.095, 0.085, 1200);
      }
      // Small ascending 2-note arpeggio for crisp word completion
      if (clean) {
        this.voice(t, 'sine', 587.33, 0.11, 0.052, 5600, true);
        this.voice(t + 0.036, 'sine', 880, 0.14, 0.055, 6600, true);
        if (fever) this.voice(t + 0.072, 'triangle', 1174.66, 0.155, 0.038, 7500, true);
      } else {
        this.voice(t, 'sine', 440, 0.10, 0.038, 4400, false);
        this.voice(t + 0.036, 'sine', 587.33, 0.115, 0.038, 5000, false);
      }
    });
  }

  /** Soft, short, low-register knock that never punishes or breaks typing flow. */
  miss() {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      this.ladderRatio = smoothPitchLadder(this.ladderRatio, 1, true);
      this.lastCombo = 0;
      this.duckOnMiss(t);
      this.noiseBurst(t, 0.024, 360, 0.042, 'lowpass', 160, true);
      this.sweepVoice(t, 'sine', 128, 72, 0.055, 0.052, 420, true);
    });
  }

  /** Hanko / rank-seal stamp SFX with a non-overlapping crisp sparkle accent. */
  stamp(heavy = false) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      this.sweepVoice(t, 'sine', heavy ? 135 : 155, 48, 0.095, heavy ? 0.17 : 0.135, 600);
      this.noiseBurst(t, 0.024, 880, heavy ? 0.14 : 0.11, 'bandpass', 320);
      this.noiseBurst(t + 0.012, 0.016, 2200, 0.055, 'bandpass', 1200);
      // High-register crisp sparkle offset after stamp impact so it never clashes
      this.voice(t + 0.058, 'sine', 2093.0, 0.09, 0.03, 8200, true);
      if (heavy) {
        this.voice(t + 0.015, 'triangle', 196, 0.22, 0.055, 1400, true);
        this.voice(t + 0.088, 'triangle', 2637.02, 0.11, 0.028, 8800, true);
      }
    });
  }

  /** Ceramic/glass shatter SFX when losing a life in Precision Survival. */
  lifeBreak(fatal = false) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      this.noiseBurst(t, 0.024, 5200, fatal ? 0.17 : 0.14, 'highpass', 1800, true);
      this.sweepVoice(t, 'triangle', 180, 52, fatal ? 0.16 : 0.11, fatal ? 0.13 : 0.095, 900, true);
      const shards = fatal ? [2349.32, 1864.66, 1396.91, 987.77] : [2349.32, 1864.66, 1396.91];
      shards.forEach((f, i) => {
        this.voice(t + 0.008 + i * 0.02, i % 2 === 0 ? 'triangle' : 'sine', f, 0.09 + i * 0.02, 0.045, 7600, true);
      });
    });
  }

  comboMilestone(tier: number, opts?: { taiko?: boolean }) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      const root = tier >= 3 ? 659.25 : tier >= 2 ? 587.33 : 523.25;
      const ratios = tier >= 3 ? [1, 1.25, 1.5, 2] : tier >= 2 ? [1, 1.25, 1.5, 1.875] : [1, 1.25, 1.5];
      ratios.forEach((r, i) => {
        this.voice(t + i * 0.038, 'sine', root * r, 0.145, 0.046, 7000, true);
      });
      // Short bright sparkle accent on milestone/title unlock
      const sparkleAt = t + ratios.length * 0.038;
      this.voice(sparkleAt, 'triangle', root * 3, 0.10, 0.028, 8600, true);

      // T15: Short single wadaiko accent on major combo milestones (50/100/200...) in vivid+
      const sfxLayerGain = getEffectIntensityProfile(this._intensity).sfxLayerGain;
      if (sfxLayerGain > 0 && (opts?.taiko ?? tier >= 2)) {
        this.taikoAccent(t, sfxLayerGain);
      }
    });
  }

  /** FEVER entry riser: ~300ms upward sweep + blooming chord. */
  feverStart() {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      // 300ms upward riser sweep + airy noise swell
      this.sweepVoice(t, 'sine', 261.63, 1046.5, 0.30, 0.048, 6500);
      this.noiseBurst(t, 0.28, 700, 0.032, 'bandpass', 4600);
      // Blooming major chord landing near the peak of the riser
      [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => {
        this.voice(t + 0.15 + i * 0.03, i % 2 === 0 ? 'triangle' : 'sine', f, 0.22, 0.042, 7600, true);
      });
    });
  }

  /** FEVER exit cue: short descending sweep to punctuate the transition cleanly. */
  feverEnd() {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      this.sweepVoice(t, 'sine', 783.99, 392.0, 0.16, 0.042, 4200);
      this.voice(t + 0.02, 'triangle', 659.25, 0.11, 0.034, 4800, false);
      this.voice(t + 0.075, 'sine', 523.25, 0.135, 0.032, 4200, false);
    });
  }

  timeExtend() {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      this.voice(t, 'sine', 659.25, 0.09, 0.05, 6000, true);
      this.voice(t + 0.045, 'sine', 987.77, 0.13, 0.055, 7000, true);
    });
  }

  countdown(step: 3 | 2 | 1 | 0) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      if (step === 0) {
        [523.25, 659.25, 783.99].forEach((f, i) => this.voice(t + i * 0.025, 'sine', f, 0.18, 0.058, 6500, true));
      } else {
        this.sweepVoice(t, 'sine', 680, 520, 0.055, 0.068, 3000);
      }
    });
  }

  finish(isNewRecord: boolean) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      const notes = isNewRecord ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
      notes.forEach((f, i) => {
        this.voice(t + i * 0.055, 'sine', f, 0.24, 0.052, 7000, true);
      });
    });
  }

  /** T12: Matsuri firework launch + bloom + sparkle SFX. */
  firework(pitchScale = 1) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      const scale = Number.isFinite(pitchScale) ? Math.max(0.75, Math.min(1.4, pitchScale)) : 1;
      // Rising whistle tail
      this.sweepVoice(t, 'sine', 420 * scale, 1480 * scale, 0.14, 0.032, 6500);
      // Low resonant bloom thump
      this.sweepVoice(t + 0.12, 'sine', 148 * scale, 46, 0.24, 0.145, 580);
      this.noiseBurst(t + 0.12, 0.16, 980, 0.09, 'bandpass', 240);
      // High glittering crackle tail
      this.noiseBurst(t + 0.18, 0.22, 4600, 0.045, 'highpass', 2200);
      this.voice(t + 0.16, 'triangle', 1567.98 * scale, 0.14, 0.028, 8600, true);
    });
  }

  preview() {
    this.ensure();
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      const prev = this.lastHitAt;
      this.lastHitAt = -Infinity;
      this.keyHit(12, false, false, 6);
      setTimeout(() => this.keyHit(16, true, false, 7), 90);
      setTimeout(() => this.wordClear(true, false), 190);
      if (t < prev) this.lastHitAt = prev;
    });
  }

  /** T15: Subtle high-register shimmer layer (3rd layer over T4 v2 click+body in vivid+). */
  private shimmerLayer(
    t: number,
    combo: number,
    fever: boolean,
    pitchVar: number,
    gainScale: number,
    bright: number,
  ) {
    const baseFreq = PENTA[combo % PENTA.length] * 4 * pitchVar * (fever ? 1.12 : 1);
    const freq = Math.min(6400, baseFreq);
    const vol = Math.min(0.028, (fever ? 0.02 : 0.014) * gainScale);
    this.voice(t, 'sine', freq, 0.06, vol, 9500 * bright, false);
  }

  /** T15: Compact single wadaiko hit for major combo milestones. */
  private taikoAccent(t: number, gainScale: number) {
    const scale = Math.min(1.4, gainScale);
    this.sweepVoice(t, 'sine', 142, 54, 0.145, 0.14 * scale, 520);
    this.noiseBurst(t, 0.018, 860, 0.075 * scale, 'bandpass', 300);
  }

  private hyoshigiClack(t: number, pitchScale: number, gainScale: number, bright: number) {
    // Subtle high click + dominant wooden body resonance
    this.noiseBurst(t, 0.012, 3200 * pitchScale * bright, 0.08 * gainScale, 'bandpass', 1700 * bright);
    this.sweepVoice(t, 'triangle', 1380 * pitchScale, 1260 * pitchScale, 0.11, 0.115 * gainScale, 4200 * bright);
    this.voice(t, 'sine', 2680 * pitchScale, 0.055, 0.048 * gainScale, 6200 * bright, false);
  }

  private comboHarmony(
    t: number,
    combo: number,
    tier: 0 | 1 | 2 | 3,
    fever: boolean,
    scale: readonly number[],
    baseVol: number,
    waVoicing: boolean,
    ladderRatio = 1,
    bright = 1,
  ) {
    if (tier === 0) return;
    const ladderLift = 1 + (ladderRatio - 1) * 0.5;
    const note = scale[combo % scale.length] * ladderLift * (fever ? 1.25 : 1);
    if (tier === 1) {
      this.voice(t, 'sine', note, 0.10, baseVol, 4800 * bright, false);
      return;
    }
    if (tier === 2) {
      this.voice(t, 'sine', note, 0.11, baseVol * 1.1, 5200 * bright, false);
      this.voice(t + 0.008, 'triangle', note * 1.5, 0.105, baseVol * 0.72, 5800 * bright, false);
      return;
    }
    const ratios = waVoicing ? [1, 1.5, 2] : [1, 1.25, 1.5];
    const peak = fever ? baseVol * 1.35 : baseVol * 1.15;
    ratios.forEach((r, i) => {
      this.voice(t + i * 0.007, i === 1 ? 'triangle' : 'sine', note * r, 0.12, peak * (i === 0 ? 1 : 0.72), 6200 * bright, fever);
    });
  }

  private pluckVoice(t: number, freq: number, dur: number, vol: number, send = true, bright = 1) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 2.2;
    f.frequency.setValueAtTime(Math.min(8400, freq * 6.5 * bright), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(240, freq * 1.6), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + KEY_ATTACK_SEC);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f).connect(g).connect(this.duck);
    if (send) g.connect(this.delaySend);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private voice(t: number, type: OscillatorType, freq: number, dur: number, vol: number, cutoff: number, send = false) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = Math.min(12000, cutoff);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + KEY_ATTACK_SEC);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f).connect(g).connect(this.duck);
    if (send) g.connect(this.delaySend);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private sweepVoice(
    t: number,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    dur: number,
    vol: number,
    cutoff: number,
    bypassDuck = false,
  ) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(startFreq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = Math.min(12000, cutoff);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + KEY_ATTACK_SEC);
    g.gain.exponentialRampToValueAtTime(0.001, t + Math.max(KEY_ATTACK_SEC + 0.005, dur));
    o.connect(f).connect(g).connect(bypassDuck ? this.master : this.duck);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noiseBurst(
    t: number,
    dur: number,
    freq: number,
    vol: number,
    type: BiquadFilterType,
    sweepTo?: number,
    bypassDuck = false,
  ) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(Math.min(12000, freq), t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, Math.min(12000, sweepTo)), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + NOISE_ATTACK_SEC);
    g.gain.exponentialRampToValueAtTime(0.001, t + Math.max(NOISE_ATTACK_SEC + 0.004, dur));
    src.connect(f).connect(g).connect(bypassDuck ? this.master : this.duck);
    src.start(t, Math.random() * 0.25);
    src.stop(t + dur + 0.02);
  }
}
