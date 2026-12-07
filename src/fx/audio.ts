/** Tactile Web Audio synthesizer for KAIDA typing SFX. */

export type SoundProfile = 'tactile' | 'crystal' | 'typewriter' | 'minimal';

const DEFAULT_VOLUME = 0.75;
const MASTER_GAIN = 0.62 / DEFAULT_VOLUME;
const PENTA = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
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
    if (typeof gain.cancelAndHoldAtTime === 'function') gain.cancelAndHoldAtTime(t);
    else {
      const current = gain.value;
      gain.cancelScheduledValues(t);
      gain.setValueAtTime(current, t);
    }
    gain.linearRampToValueAtTime(this._enabled ? this._volume * MASTER_GAIN : 0, t + 0.03);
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
      tone.connect(this.master);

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

      if (this._profile === 'tactile') {
        this.noiseBurst(t, 0.016, 2350 * jitter, 0.13, 'bandpass', 1400);
        this.sweepVoice(t, 'sine', 190 * jitter, 108, 0.038, 0.10, 1800);
        if (combo >= 15 || fever) {
          const note = PENTA[combo % PENTA.length] * (fever ? 1.5 : 1);
          this.voice(t, 'sine', note, 0.045, fever ? 0.032 : 0.02, 4800, fever);
        }
        if (critical) {
          this.voice(t, 'triangle', 1318.51, 0.06, 0.045, 6500, true);
        }
      } else if (this._profile === 'crystal') {
        const idx = combo % PENTA.length;
        const freq = PENTA[idx] * (critical || fever ? 1.5 : 1);
        this.voice(t, 'sine', freq, 0.085, 0.075, 5500, true);
        this.voice(t, 'triangle', freq * 2, 0.045, 0.018, 7000, false);
      } else if (this._profile === 'typewriter') {
        this.noiseBurst(t, 0.02, 4100 * jitter, 0.16, 'bandpass', 2100);
        this.sweepVoice(t, 'triangle', 980 * jitter, 520, 0.028, 0.075, 6000);
        if (critical) this.voice(t, 'sine', 1567.98, 0.05, 0.04, 7000, false);
      } else {
        this.sweepVoice(t, 'sine', 640 * jitter, 420, 0.022, 0.055, 2200);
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
      this.noiseBurst(t, 0.045, 520, 0.11, 'lowpass', 240);
      this.sweepVoice(t, 'triangle', 105, 62, 0.08, 0.10, 800);
    });
  }

  comboMilestone(tier: number) {
    this.play(() => {
      const ctx = this.live();
      if (!ctx) return;
      const t = ctx.currentTime;
      const root = tier >= 3 ? 659.25 : tier >= 2 ? 587.33 : 523.25;
      [root, root * 1.25, root * 1.5].forEach((f, i) => {
        this.voice(t + i * 0.042, 'sine', f, 0.16, 0.05, 7000, true);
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
    o.connect(f).connect(g).connect(this.master);
    if (send) g.connect(this.delaySend);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private sweepVoice(t: number, type: OscillatorType, startFreq: number, endFreq: number, dur: number, vol: number, cutoff: number) {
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
    o.connect(f).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noiseBurst(t: number, dur: number, freq: number, vol: number, type: BiquadFilterType, sweepTo?: number) {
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
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.25);
    src.stop(t + dur + 0.02);
  }
}
