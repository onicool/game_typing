/** Tactile Web Audio synthesizer for KAIDA typing SFX. */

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

const MISS_DUCK_GAIN = 0.32;
const MISS_DUCK_ATTACK = 0.01;
const MISS_DUCK_HOLD = 0.05;
const MISS_DUCK_RELEASE = 0.22;

export function getComboHarmonyTier(combo: number, fever = false): 0 | 1 | 2 | 3 {
  if (fever || combo >= 50) return 3;
  if (combo >= 30) return 2;
  if (combo >= 15) return 1;
  return 0;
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
  private failed = false;
  private resuming: AudioContext | null = null;
  private lastHitAt = -Infinity;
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
      delay.delayTime.value = 0.16;
      const fb = ctx.createGain();
      fb.gain.value = 0.24;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 2600;
      this.delaySend = ctx.createGain();
      this.delaySend.gain.value = 0.2;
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

  keyHit(combo = 0, critical = false, fever = false) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      if (t - this.lastHitAt < 0.014 && !critical) return;
      this.lastHitAt = t;
      const jitter = 0.97 + Math.random() * 0.06;
      const tier = getComboHarmonyTier(combo, fever);

      if (this._profile === 'tactile') {
        this.noiseBurst(t, 0.016, 2350 * jitter, 0.13, 'bandpass', 1400);
        this.sweepVoice(t, 'sine', 190 * jitter, 108, 0.038, 0.10, 1800);
        this.comboHarmony(t, combo, tier, fever, PENTA, 0.02, false);
        if (critical) {
          this.voice(t, 'triangle', 1318.51, 0.06, 0.045, 6500, true);
        }
      } else if (this._profile === 'crystal') {
        const idx = combo % PENTA.length;
        const freq = PENTA[idx] * (critical || fever ? 1.5 : 1);
        this.voice(t, 'sine', freq, 0.085, 0.075, 5500, true);
        this.voice(t, 'triangle', freq * 2, 0.045, 0.018, 7000, false);
        if (tier >= 2) {
          this.voice(t + 0.008, 'sine', freq * 1.5, 0.08, 0.028, 6200, true);
        }
        if (tier >= 3) {
          this.voice(t + 0.016, 'triangle', freq * 1.25, 0.09, 0.024, 6800, true);
        }
      } else if (this._profile === 'typewriter') {
        this.noiseBurst(t, 0.02, 4100 * jitter, 0.16, 'bandpass', 2100);
        this.sweepVoice(t, 'triangle', 980 * jitter, 520, 0.028, 0.075, 6000);
        this.comboHarmony(t, combo, tier, fever, PENTA, 0.016, false);
        if (critical) this.voice(t, 'sine', 1567.98, 0.05, 0.04, 7000, false);
      } else if (this._profile === 'hyoshigi') {
        this.hyoshigiClack(t, jitter, 1);
        this.comboHarmony(t, combo, tier, fever, YO_SCALE, 0.022, true);
        if (critical) {
          this.voice(t, 'triangle', 1567.98, 0.065, 0.042, 6800, true);
        }
      } else if (this._profile === 'koto') {
        const idx = combo % YO_SCALE.length;
        const freq = YO_SCALE[idx] * (fever ? 1.5 : 1);
        this.noiseBurst(t, 0.01, 4200 * jitter, 0.065, 'bandpass', 2400);
        this.pluckVoice(t, freq, 0.14, 0.085, true);
        if (tier >= 1) {
          this.voice(t + 0.006, 'sine', freq * 2, 0.08, 0.022, 6500, true);
        }
        if (tier >= 2) {
          this.pluckVoice(t + 0.012, freq * 1.5, 0.12, 0.036, true);
        }
        if (tier >= 3) {
          this.voice(t + 0.02, 'triangle', freq * 3, 0.11, 0.022, 7400, true);
        }
        if (critical) {
          this.pluckVoice(t + 0.014, freq * 2, 0.15, 0.048, true);
        }
      } else if (this._profile === 'mech-linear') {
        this.noiseBurst(t, 0.018, 1550 * jitter, 0.11, 'bandpass', 720);
        this.sweepVoice(t, 'sine', 155 * jitter, 82, 0.044, 0.125, 1100);
        this.sweepVoice(t, 'triangle', 460 * jitter, 240, 0.02, 0.038, 1800);
        this.comboHarmony(t, combo, tier, fever, PENTA, 0.018, false);
        if (critical) {
          this.voice(t, 'triangle', 1174.66, 0.055, 0.04, 5800, true);
        }
      } else if (this._profile === 'mech-tactile') {
        // Stage 1: crisp tactile bump
        this.noiseBurst(t, 0.01, 3400 * jitter, 0.13, 'bandpass', 1900);
        this.sweepVoice(t, 'triangle', 1450 * jitter, 760, 0.014, 0.055, 4500);
        // Stage 2: resonant bottom-out thock
        this.noiseBurst(t + 0.008, 0.016, 1750 * jitter, 0.10, 'bandpass', 900);
        this.sweepVoice(t + 0.008, 'sine', 215 * jitter, 108, 0.036, 0.105, 1400);
        this.comboHarmony(t, combo, tier, fever, PENTA, 0.02, false);
        if (critical) {
          this.voice(t, 'triangle', 1318.51, 0.06, 0.042, 6400, true);
        }
      } else {
        this.sweepVoice(t, 'sine', 640 * jitter, 420, 0.022, 0.055, 2200);
        if (tier >= 2) {
          const note = PENTA[combo % PENTA.length];
          this.voice(t, 'sine', note, 0.04, 0.014, 3600, false);
        }
        if (tier >= 3) {
          const note = PENTA[combo % PENTA.length];
          this.voice(t + 0.01, 'sine', note * 1.5, 0.05, 0.012, 4200, true);
        }
      }
    });
  }

  wordClear(clean: boolean, fever = false) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      if (this._profile === 'typewriter') {
        this.voice(t, 'sine', 1760, 0.14, 0.06, 7000, true);
        if (clean) this.voice(t + 0.035, 'sine', 2637.02, 0.16, 0.04, 8000, true);
        return;
      }
      if (this._profile === 'hyoshigi') {
        this.hyoshigiClack(t, 1, 0.85);
        if (clean) {
          this.hyoshigiClack(t + 0.06, 1.03, 0.95);
          this.voice(t + 0.06, 'sine', 880, 0.16, 0.045, 6200, true);
          if (fever) this.voice(t + 0.1, 'triangle', 1174.66, 0.18, 0.038, 7200, true);
        } else {
          this.voice(t + 0.03, 'sine', 440, 0.10, 0.035, 3800, false);
        }
        return;
      }
      if (this._profile === 'koto') {
        if (clean) {
          const notes = fever ? [440, 587.33, 659.25, 880] : [440, 587.33, 659.25];
          notes.forEach((f, i) => this.pluckVoice(t + i * 0.032, f, 0.18, 0.06, true));
        } else {
          this.pluckVoice(t, 392.0, 0.13, 0.048, false);
          this.pluckVoice(t + 0.038, 440.0, 0.14, 0.045, false);
        }
        return;
      }
      if (this._profile === 'mech-linear' || this._profile === 'mech-tactile') {
        this.noiseBurst(t, 0.02, this._profile === 'mech-tactile' ? 2800 : 1400, 0.10, 'bandpass', 800);
        this.sweepVoice(t, 'sine', 165, 88, 0.045, 0.09, 1200);
      }
      if (clean) {
        this.voice(t, 'sine', 587.33, 0.11, 0.055, 5500, true);
        this.voice(t + 0.04, 'sine', 880, 0.14, 0.055, 6500, true);
        if (fever) this.voice(t + 0.08, 'triangle', 1174.66, 0.16, 0.04, 7500, true);
      } else {
        this.voice(t, 'sine', 440, 0.09, 0.042, 4200, false);
        this.voice(t + 0.035, 'sine', 554.37, 0.10, 0.038, 4800, false);
      }
    });
  }

  miss() {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      this.duckOnMiss(t);
      this.noiseBurst(t, 0.045, 520, 0.11, 'lowpass', 240, true);
      this.sweepVoice(t, 'triangle', 105, 62, 0.08, 0.10, 800, true);
    });
  }

  /** Hanko / rank-seal stamp SFX for result reveal and achievements. */
  stamp(heavy = false) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      this.sweepVoice(t, 'sine', heavy ? 135 : 155, 48, 0.095, heavy ? 0.18 : 0.14, 600);
      this.noiseBurst(t, 0.028, 880, heavy ? 0.16 : 0.13, 'bandpass', 320);
      this.noiseBurst(t + 0.012, 0.018, 2200, 0.06, 'bandpass', 1200);
      if (heavy) {
        this.voice(t + 0.015, 'triangle', 196, 0.24, 0.06, 1400, true);
      }
    });
  }

  /** Ceramic/glass shatter SFX when losing a life in Precision Survival. */
  lifeBreak(fatal = false) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      this.noiseBurst(t, 0.024, 5200, fatal ? 0.18 : 0.15, 'highpass', 1800, true);
      this.sweepVoice(t, 'triangle', 180, 52, fatal ? 0.18 : 0.11, fatal ? 0.14 : 0.10, 900, true);
      const shards = fatal ? [2349.32, 1864.66, 1396.91, 987.77] : [2349.32, 1864.66, 1396.91];
      shards.forEach((f, i) => {
        this.voice(t + 0.008 + i * 0.02, i % 2 === 0 ? 'triangle' : 'sine', f, 0.09 + i * 0.02, 0.048, 7600, true);
      });
    });
  }

  comboMilestone(tier: number) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      const root = tier >= 3 ? 659.25 : tier >= 2 ? 587.33 : 523.25;
      const ratios = tier >= 3 ? [1, 1.25, 1.5, 2] : tier >= 2 ? [1, 1.25, 1.5, 1.875] : [1, 1.25, 1.5];
      ratios.forEach((r, i) => {
        this.voice(t + i * 0.042, 'sine', root * r, 0.16, 0.05, 7000, true);
      });
    });
  }

  feverStart() {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      [523.25, 783.99, 1046.5, 1318.51].forEach((f, i) => {
        this.voice(t + i * 0.03, 'triangle', f, 0.28, 0.052, 7500, true);
      });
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
        [523.25, 659.25, 783.99].forEach((f, i) => this.voice(t + i * 0.025, 'sine', f, 0.2, 0.06, 6500, true));
      } else {
        this.sweepVoice(t, 'sine', 680, 520, 0.055, 0.07, 3000);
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
        this.voice(t + i * 0.055, 'sine', f, 0.28, 0.055, 7000, true);
      });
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
      this.keyHit(12, false, false);
      setTimeout(() => this.keyHit(16, true, false), 90);
      setTimeout(() => this.wordClear(true, false), 190);
      if (t < prev) this.lastHitAt = prev;
    });
  }

  private hyoshigiClack(t: number, jitter: number, scale: number) {
    this.noiseBurst(t, 0.014, 3100 * jitter, 0.14 * scale, 'bandpass', 1700);
    this.sweepVoice(t, 'triangle', 1380 * jitter, 1290 * jitter, 0.045, 0.095 * scale, 4200);
    this.voice(t, 'sine', 2680 * jitter, 0.032, 0.052 * scale, 6200, true);
  }

  private comboHarmony(
    t: number,
    combo: number,
    tier: 0 | 1 | 2 | 3,
    fever: boolean,
    scale: readonly number[],
    baseVol: number,
    waVoicing: boolean,
  ) {
    if (tier === 0) return;
    const note = scale[combo % scale.length] * (fever ? 1.5 : 1);
    if (tier === 1) {
      this.voice(t, 'sine', note, 0.045, baseVol, 4800, false);
      return;
    }
    if (tier === 2) {
      this.voice(t, 'sine', note, 0.055, baseVol * 1.1, 5200, true);
      this.voice(t + 0.008, 'triangle', note * 1.5, 0.05, baseVol * 0.72, 5800, true);
      return;
    }
    const ratios = waVoicing ? [1, 1.5, 2] : [1, 1.25, 1.5];
    const peak = fever ? baseVol * 1.5 : baseVol * 1.2;
    ratios.forEach((r, i) => {
      this.voice(t + i * 0.007, i === 1 ? 'triangle' : 'sine', note * r, 0.065, peak * (i === 0 ? 1 : 0.72), 6200, true);
    });
  }

  private pluckVoice(t: number, freq: number, dur: number, vol: number, send = true) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 2.2;
    f.frequency.setValueAtTime(Math.min(7200, freq * 6.5), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(240, freq * 1.6), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f).connect(g).connect(this.duck);
    if (send) g.connect(this.delaySend);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private voice(t: number, type: OscillatorType, freq: number, dur: number, vol: number, cutoff: number, send = false) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f).connect(g).connect(this.duck);
    if (send) g.connect(this.delaySend);
    o.start(t);
    o.stop(t + dur + 0.03);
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
    f.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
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
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(bypassDuck ? this.master : this.duck);
    src.start(t, Math.random() * 0.25);
    src.stop(t + dur + 0.02);
  }
}
