/** Procedural Web Audio lookahead groove synthesizer for KAIDA. */

export type BgmStyle = 'off' | 'lofi' | 'drive';

const DEFAULT_BGM_VOL = 0.25;
const MASTER_SCALE = 0.55;

// Warm Lo-fi progression (Dm9 -> G13 -> Cmaj9 -> A7)
const LOFI_CHORDS: readonly number[][] = [
  [293.66, 349.23, 440.00, 523.25],
  [246.94, 349.23, 440.00, 523.25],
  [261.63, 329.63, 392.00, 493.88],
  [220.00, 277.18, 392.00, 493.88],
];
const LOFI_BASS = [146.83, 196.00, 130.81, 110.00];

// Energetic Drive progression (Am -> F -> C -> G)
const DRIVE_CHORDS: readonly number[][] = [
  [220.00, 261.63, 329.63],
  [174.61, 220.00, 261.63],
  [261.63, 329.63, 392.00],
  [196.00, 246.94, 293.66],
];
const DRIVE_BASS = [110.00, 87.31, 130.81, 98.00];
const DRIVE_ARP = [440.00, 523.25, 659.25, 783.99, 659.25, 523.25, 440.00, 523.25];

export class ProceduralBgm {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private filter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private _style: BgmStyle = 'off';
  private _volume = DEFAULT_BGM_VOL;
  private _intensity = 0;
  private playing = false;
  private paused = false;
  private failed = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextNoteTime = 0;
  private step = 0;

  get style(): BgmStyle { return this._style; }
  get volume(): number { return this._volume; }
  get unavailable(): boolean { return this.failed; }

  setStyle(style: BgmStyle) {
    const prev = this._style;
    this._style = style;
    if (style === 'off') {
      this.stop();
      return;
    }
    if (prev === 'off' && this.failed) this.failed = false;
    if (this.playing && !this.paused) {
      this.step = 0;
      if (this.ctx) this.nextNoteTime = this.ctx.currentTime + 0.04;
      this.rampMaster();
    }
  }

  setVolume(v: number) {
    this._volume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
    this.rampMaster();
  }

  setIntensity(level: number) {
    this._intensity = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
    if (this.ctx && this.filter) {
      try {
        const base = this._style === 'drive' ? 2400 : 1200;
        const boost = this._style === 'drive' ? 2600 : 1400;
        this.filter.frequency.setTargetAtTime(base + this._intensity * boost, this.ctx.currentTime, 0.08);
      } catch { /* ignore scheduling fault */ }
    }
  }

  start() {
    if (this._style === 'off' || this.failed) return;
    this.paused = false;
    this.playing = true;
    this.ensure();
    if (!this.ctx || this.failed) return;
    this.step = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this.rampMaster();
    if (!this.timer) {
      this.timer = setInterval(() => this.scheduler(), 25);
    }
  }

  pause() {
    this.paused = true;
    this.stopTimer();
    this.rampMaster();
  }

  resume() {
    if (!this.playing || this._style === 'off' || this.failed) return;
    this.paused = false;
    this.ensure();
    if (!this.ctx || this.failed) return;
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this.rampMaster();
    if (!this.timer) {
      this.timer = setInterval(() => this.scheduler(), 25);
    }
  }

  stop() {
    this.playing = false;
    this.paused = false;
    this.stopTimer();
    this.rampMaster();
  }

  private stopTimer() {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private ensure() {
    if (this.failed) return;
    try {
      if (this.ctx?.state === 'closed') this.ctx = null;
      if (!this.ctx) {
        const ctx = new AudioContext({ latencyHint: 'playback' });
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.ratio.value = 3;
        comp.connect(ctx.destination);

        this.master = ctx.createGain();
        this.master.gain.value = 0;
        this.master.connect(comp);

        this.filter = ctx.createBiquadFilter();
        this.filter.type = 'lowpass';
        this.filter.frequency.value = 1400;
        this.filter.connect(this.master);

        const len = Math.max(8, Math.floor(ctx.sampleRate * 0.2));
        this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

        this.ctx = ctx;
      }
      if (this.ctx.state !== 'running') {
        void this.ctx.resume().catch(() => this.fail());
      }
    } catch {
      this.fail();
    }
  }

  private fail() {
    this.stopTimer();
    this.playing = false;
    this.failed = true;
    if (this.ctx) {
      try { void this.ctx.close().catch(() => {}); } catch { /* ignore */ }
      this.ctx = null;
    }
  }

  private rampMaster() {
    if (!this.ctx || !this.master) return;
    try {
      const t = this.ctx.currentTime;
      const target = (this.playing && !this.paused && this._style !== 'off') ? this._volume * MASTER_SCALE : 0;
      const g = this.master.gain;
      if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(t);
      else { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); }
      g.linearRampToValueAtTime(target, t + 0.08);
    } catch { /* ignore */ }
  }

  private scheduler() {
    if (!this.ctx || !this.playing || this.paused || this._style === 'off' || this.ctx.state !== 'running') return;
    try {
      const bpm = this._style === 'drive' ? 124 : 102;
      const stepDur = 60 / bpm / 4; // 16th note
      while (this.nextNoteTime < this.ctx.currentTime + 0.11) {
        this.scheduleStep(this.step, this.nextNoteTime, stepDur);
        this.nextNoteTime += stepDur;
        this.step = (this.step + 1) % 64;
      }
    } catch {
      this.fail();
    }
  }

  private scheduleStep(step: number, t: number, stepDur: number) {
    const bar = Math.floor(step / 16) % 4;
    const s = step % 16;

    if (this._style === 'lofi') {
      if (s === 0) {
        for (const f of LOFI_CHORDS[bar]) this.padTone(t, f, stepDur * 13, 0.042);
        this.bassTone(t, LOFI_BASS[bar], stepDur * 10, 0.12);
      }
      if (s === 0 || s === 10) this.kick(t, 0.22);
      if (s === 4 || s === 12) this.hat(t, 0.035, 0.045);
      if (s === 2 || s === 6 || s === 14) this.hat(t, 0.015, 0.02);
      if (this._intensity > 0.5 && (s === 7 || s === 15)) {
        const chord = LOFI_CHORDS[bar];
        this.padTone(t, chord[s % chord.length] * 2, stepDur * 2.5, 0.025);
      }
    } else if (this._style === 'drive') {
      if (s === 0 || s === 8) {
        for (const f of DRIVE_CHORDS[bar]) this.pluckTone(t, f, stepDur * 4.5, 0.038);
      }
      if (s % 2 === 0) this.bassTone(t, DRIVE_BASS[bar], stepDur * 1.4, 0.13);
      if (s % 4 === 0) this.kick(t, 0.26);
      if (s % 4 === 2) this.hat(t, 0.035, 0.04);
      if (this._intensity > 0.4 && s % 2 === 1) {
        this.pluckTone(t, DRIVE_ARP[s % DRIVE_ARP.length], stepDur * 1.2, 0.028);
      }
    }
  }

  private padTone(t: number, freq: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.filter);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private pluckTone(t: number, freq: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.filter);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private bassTone(t: number, freq: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private kick(t: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.16);
  }

  private hat(t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 5200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.1);
    src.stop(t + dur + 0.01);
  }
}
