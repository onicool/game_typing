/** Procedural Web Audio lookahead groove synthesizer for KAIDA. */

import { getEffectIntensityProfile, type EffectIntensity } from './intensity';

export type BgmStyle = 'off' | 'lofi' | 'drive' | 'zen';
export type BgmStage = 0 | 1 | 2 | 3;

export const BGM_STYLES: readonly BgmStyle[] = ['off', 'lofi', 'drive', 'zen'];

export interface BgmBeatEvent {
  /** 0-based quarter-note beat index within the 4-bar (16-beat) loop (0..15). */
  beat: number;
  /** 0-based bar index within the 4-bar loop (0..3). */
  bar: number;
  /** 0-based beat index within the current bar (0..3); 0 is downbeat. */
  beatInBar: number;
  /** True on the first beat of each bar. */
  isDownbeat: boolean;
  /** Current active BGM style. */
  style: Exclude<BgmStyle, 'off'>;
  /** Current tempo in beats per minute. */
  bpm: number;
  /** Current normalized intensity (0..1). */
  intensity: number;
  /** Current adaptive layer stage (0: base, 1: drums, 2: arpeggio, 3: fever). */
  stage: BgmStage;
  /** Scheduled AudioContext timestamp in seconds. */
  audioTime: number;
}

export type BgmBeatListener = (event: BgmBeatEvent) => void;

const DEFAULT_BGM_VOL = 0.25;
const MASTER_SCALE = 0.55;

// Adaptive layer unlock thresholds aligned with existing intensity mapping
// (e.g. chain / 55 -> stage 1 at ~10 combo, stage 2 at ~25 combo, stage 3 on FEVER).
const STAGE_DRUMS_THRESHOLD = 0.18;
const STAGE_ARP_THRESHOLD = 0.45;
const STAGE_FEVER_THRESHOLD = 0.85;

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

// Wa-modern Zen progression (D Hirajoshi: D, E, F, A, Bb)
const ZEN_CHORDS: readonly number[][] = [
  [293.66, 329.63, 440.00, 587.33],
  [233.08, 293.66, 349.23, 440.00],
  [261.63, 293.66, 392.00, 440.00],
  [220.00, 293.66, 329.63, 440.00],
];
const ZEN_BASS = [146.83, 116.54, 130.81, 110.00];
const ZEN_SHAKUHACHI = [587.33, 659.25, 698.46, 587.33];
const ZEN_SHAKUHACHI_FEVER = [880.00, 932.33, 880.00, 698.46];
const ZEN_KOTO_ARP = [587.33, 440.00, 466.16, 587.33, 659.25, 698.46, 659.25, 440.00];

const STYLE_BPM: Record<Exclude<BgmStyle, 'off'>, number> = {
  lofi: 102,
  drive: 124,
  zen: 92,
};

function computeStage(intensity: number): BgmStage {
  if (intensity >= STAGE_FEVER_THRESHOLD) return 3;
  if (intensity >= STAGE_ARP_THRESHOLD) return 2;
  if (intensity >= STAGE_DRUMS_THRESHOLD) return 1;
  return 0;
}

export class ProceduralBgm {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private filter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private _style: BgmStyle = 'off';
  private _volume = DEFAULT_BGM_VOL;
  private _intensity = 0;
  private _effectIntensity: EffectIntensity = 'standard';
  private _finalSprint = false;
  private playing = false;
  private paused = false;
  private failed = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private beatTimers = new Set<ReturnType<typeof setTimeout>>();
  private beatListeners = new Set<BgmBeatListener>();
  private nextNoteTime = 0;
  private step = 0;

  get style(): BgmStyle { return this._style; }
  get volume(): number { return this._volume; }
  get intensity(): number { return this._intensity; }
  get effectIntensity(): EffectIntensity { return this._effectIntensity; }
  get finalSprint(): boolean { return this._finalSprint; }
  get stage(): BgmStage { return computeStage(this._intensity); }
  get bpm(): number { return this._style === 'off' ? 0 : STYLE_BPM[this._style]; }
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
      this.clearBeatTimers();
      this.step = 0;
      if (this.ctx) this.nextNoteTime = this.ctx.currentTime + 0.04;
      this.updateFilter();
      this.rampMaster();
    }
  }

  setVolume(v: number) {
    this._volume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
    this.rampMaster();
  }

  setIntensity(level: number) {
    this._intensity = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
    this.updateFilter();
  }

  setEffectIntensity(intensity: EffectIntensity) {
    this._effectIntensity = intensity;
    this.updateFilter();
  }

  /** T12: Enables extra festival finale layer during the last 10 seconds of Matsuri mode. */
  setFinalSprint(active: boolean) {
    this._finalSprint = active;
    this.updateFilter();
  }

  /** Convenience helper for callers that track combo count and FEVER state directly. */
  setComboState(combo: number, fever = false) {
    if (fever) {
      this.setIntensity(1);
      return;
    }
    const safeCombo = Number.isFinite(combo) ? Math.max(0, combo) : 0;
    this.setIntensity(Math.min(0.84, safeCombo / 55));
  }

  /** Subscribe to quarter-note beat notifications for HUD pulse synchronization. */
  onBeat(listener: BgmBeatListener): () => void {
    this.beatListeners.add(listener);
    return () => {
      this.beatListeners.delete(listener);
    };
  }

  /** Unsubscribe a previously registered beat listener. */
  offBeat(listener: BgmBeatListener) {
    this.beatListeners.delete(listener);
  }

  start() {
    if (this._style === 'off' || this.failed) return;
    this.paused = false;
    this.playing = true;
    this.ensure();
    if (!this.ctx || this.failed) return;
    this.clearBeatTimers();
    this.step = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this.updateFilter();
    this.rampMaster();
    if (!this.timer) {
      this.timer = setInterval(() => this.scheduler(), 25);
    }
  }

  pause() {
    this.paused = true;
    this.stopTimer();
    this.clearBeatTimers();
    this.rampMaster();
  }

  resume() {
    if (!this.playing || this._style === 'off' || this.failed) return;
    this.paused = false;
    this.ensure();
    if (!this.ctx || this.failed) return;
    this.clearBeatTimers();
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this.updateFilter();
    this.rampMaster();
    if (!this.timer) {
      this.timer = setInterval(() => this.scheduler(), 25);
    }
  }

  stop() {
    this.playing = false;
    this.paused = false;
    this._finalSprint = false;
    this.stopTimer();
    this.clearBeatTimers();
    this.rampMaster();
  }

  private stopTimer() {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private clearBeatTimers() {
    for (const id of this.beatTimers) {
      clearTimeout(id);
    }
    this.beatTimers.clear();
  }

  private updateFilter() {
    if (!this.ctx || !this.filter) return;
    try {
      const base = this._style === 'drive' ? 2400 : this._style === 'zen' ? 1600 : 1200;
      const boost = this._style === 'drive' ? 2600 : this._style === 'zen' ? 2200 : 1400;
      const energyScale = getEffectIntensityProfile(this._effectIntensity).bgmEnergyScale;
      this.filter.frequency.setTargetAtTime(base + this._intensity * boost * energyScale, this.ctx.currentTime, 0.08);
    } catch { /* ignore scheduling fault */ }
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
    this.clearBeatTimers();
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
      const bpm = STYLE_BPM[this._style];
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

  private scheduleBeatCallback(step: number, t: number) {
    if (this.beatListeners.size === 0 || !this.ctx || this._style === 'off') return;
    const style = this._style;
    const event: BgmBeatEvent = {
      beat: Math.floor(step / 4),
      bar: Math.floor(step / 16) % 4,
      beatInBar: Math.floor((step % 16) / 4),
      isDownbeat: step % 16 === 0,
      style,
      bpm: STYLE_BPM[style],
      intensity: this._intensity,
      stage: computeStage(this._intensity),
      audioTime: t,
    };

    const delayMs = Math.max(0, Math.round((t - this.ctx.currentTime) * 1000));
    const emit = () => {
      if (!this.playing || this.paused || this._style !== style) return;
      for (const listener of [...this.beatListeners]) {
        try {
          listener(event);
        } catch { /* isolate listener errors from audio engine */ }
      }
    };

    if (delayMs === 0) {
      emit();
      return;
    }

    const timerId = setTimeout(() => {
      this.beatTimers.delete(timerId);
      emit();
    }, delayMs);
    this.beatTimers.add(timerId);
  }

  private scheduleStep(step: number, t: number, stepDur: number) {
    const bar = Math.floor(step / 16) % 4;
    const s = step % 16;
    const stage = computeStage(this._intensity);

    if (s % 4 === 0) {
      this.scheduleBeatCallback(step, t);
    }

    if (this._style === 'lofi') {
      // Stage 0+: warm chords and bass
      if (s === 0) {
        for (const f of LOFI_CHORDS[bar]) this.padTone(t, f, stepDur * 13, 0.042);
        this.bassTone(t, LOFI_BASS[bar], stepDur * 10, 0.12);
      }
      // Stage 1+: drums layer unlocked
      if (stage >= 1) {
        if (s === 0 || s === 10) this.kick(t, 0.22);
        if (s === 4 || s === 12) this.hat(t, 0.035, 0.045);
        if (s === 2 || s === 6 || s === 14) this.hat(t, 0.015, 0.02);
      }
      // Stage 2+: upper sparkle arpeggio layer unlocked
      if (stage >= 2 && (s === 7 || s === 11 || s === 15)) {
        const chord = LOFI_CHORDS[bar];
        this.padTone(t, chord[s % chord.length] * 2, stepDur * 2.5, 0.026);
      }
      // Stage 3 (FEVER): extra momentum accent & high shimmer
      if (stage >= 3) {
        if (s === 6) this.kick(t, 0.16);
        if (s === 3 || s === 13) {
          const chord = LOFI_CHORDS[bar];
          this.padTone(t, chord[(s + bar) % chord.length] * 2, stepDur * 1.8, 0.022);
        }
      }
    } else if (this._style === 'drive') {
      // Stage 0+: chord stabs and steady quarter-note bass
      if (s === 0 || s === 8) {
        for (const f of DRIVE_CHORDS[bar]) this.pluckTone(t, f, stepDur * 4.5, 0.038);
      }
      if (stage === 0 && s % 4 === 0) {
        this.bassTone(t, DRIVE_BASS[bar], stepDur * 2.4, 0.12);
      }
      // Stage 1+: driving 8th-note bass & four-on-the-floor drums
      if (stage >= 1) {
        if (s % 2 === 0) this.bassTone(t, DRIVE_BASS[bar], stepDur * 1.4, 0.13);
        if (s % 4 === 0) this.kick(t, 0.26);
        if (s % 4 === 2) this.hat(t, stage >= 3 ? 0.05 : 0.035, stage >= 3 ? 0.052 : 0.04);
      }
      // Stage 2+: syncopated arpeggio layer unlocked
      if (stage >= 2 && s % 2 === 1) {
        this.pluckTone(t, DRIVE_ARP[s % DRIVE_ARP.length], stepDur * 1.2, 0.028);
      }
      // Stage 3 (FEVER): full 16th-note high arpeggio & percussion fill
      if (stage >= 3) {
        if (s % 4 === 2) {
          this.pluckTone(t, DRIVE_ARP[(s + bar) % DRIVE_ARP.length] * 2, stepDur * 1.0, 0.02);
        }
        if (s === 14) this.hat(t, 0.03, 0.04);
      }
    } else if (this._style === 'zen') {
      // Stage 0+: ambient wa-modern bed, bass drone, breathy shakuhachi & sparse koto
      if (s === 0) {
        for (const f of ZEN_CHORDS[bar]) this.padTone(t, f, stepDur * 14, 0.03);
        this.bassTone(t, ZEN_BASS[bar], stepDur * 12, 0.11);
        this.shakuhachiTone(t, ZEN_SHAKUHACHI[bar], stepDur * 10, 0.042);
        this.kotoTone(t, ZEN_KOTO_ARP[bar % ZEN_KOTO_ARP.length], stepDur * 4.5, 0.04);
      }
      // Stage 1+: taiko & bamboo woodblock percussion + subtle koto response
      if (stage >= 1) {
        if (s === 0 || s === 10) this.taikoTone(t, 0.22);
        if (s === 4 || s === 12) this.woodPerc(t, 0.032, 0.038);
        if (s === 6 || s === 14) {
          this.kotoTone(t, ZEN_KOTO_ARP[(s + bar) % ZEN_KOTO_ARP.length], stepDur * 3.0, 0.032);
        }
      }
      // Stage 2+: flowing 8th-note koto arpeggio & crisp bamboo ghost ticks
      if (stage >= 2) {
        if (s % 2 === 0 && s !== 0) {
          this.kotoTone(t, ZEN_KOTO_ARP[(s / 2 + bar) % ZEN_KOTO_ARP.length], stepDur * 2.4, 0.034);
        }
        if (s === 2 || s === 6 || s === 14) this.woodPerc(t, 0.018, 0.018);
      }
      // Stage 3 (FEVER): 16th-note high koto flourishes, soaring shakuhachi obligato & taiko fill
      if (stage >= 3) {
        if (s % 2 === 1) {
          this.kotoTone(t, ZEN_KOTO_ARP[(s + bar) % ZEN_KOTO_ARP.length] * 2, stepDur * 1.6, 0.022);
        }
        if (s === 8) {
          this.shakuhachiTone(t, ZEN_SHAKUHACHI_FEVER[bar], stepDur * 7, 0.036);
        }
        if (bar === 3 && (s === 12 || s === 14)) {
          this.taikoTone(t, 0.2);
        }
      }
    }

    // T15: FEVER shime-daiko percussion layer when effect intensity is vivid/matsuri
    const energyScale = getEffectIntensityProfile(this._effectIntensity).bgmEnergyScale;
    if (stage >= 3 && energyScale > 1) {
      const percGain = Math.min(0.22, 0.12 * energyScale);
      if (s === 2 || s === 6 || s === 10 || s === 14) {
        this.shimeDaiko(t, percGain);
      } else if (bar === 3 && s === 15) {
        this.shimeDaiko(t, percGain * 1.15);
      }
    }

    // T12: Matsuri final-10s festival climax layer (taiko drive + high festival flute arp + hyoshigi)
    if (this._finalSprint && this._effectIntensity === 'matsuri') {
      const matsuriNotes = [587.33, 659.25, 783.99, 880.0, 1174.66, 1318.51, 1174.66, 880.0];
      if (s % 2 === 0) {
        this.shimeDaiko(t, 0.14);
      }
      if (s % 4 === 0 || s === 14) {
        this.woodPerc(t, 0.024, 0.048);
      }
      if (s % 2 === 1) {
        const note = matsuriNotes[(Math.floor(s / 2) + bar * 2) % matsuriNotes.length];
        this.padTone(t, note, stepDur * 1.5, 0.032);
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

  /** Plucked koto synthesis: crisp triangle fundamental, gentle harmonic shimmer & plectrum attack. */
  private kotoTone(t: number, freq: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(freq * 1.006, t);
    body.frequency.exponentialRampToValueAtTime(freq, t + 0.025);

    const harmonic = ctx.createOscillator();
    harmonic.type = 'sine';
    harmonic.frequency.value = freq * 2;

    const gBody = ctx.createGain();
    gBody.gain.setValueAtTime(0.001, t);
    gBody.gain.linearRampToValueAtTime(vol, t + 0.005);
    gBody.gain.exponentialRampToValueAtTime(0.001, t + dur);

    const gHarm = ctx.createGain();
    gHarm.gain.setValueAtTime(0.001, t);
    gHarm.gain.linearRampToValueAtTime(vol * 0.35, t + 0.004);
    gHarm.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.55);

    body.connect(gBody).connect(this.filter);
    harmonic.connect(gHarm).connect(this.filter);
    body.start(t);
    harmonic.start(t);
    body.stop(t + dur + 0.02);
    harmonic.stop(t + dur * 0.55 + 0.02);

    // Subtle plectrum transient
    const pluck = ctx.createBufferSource();
    pluck.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(4800, freq * 3.5);
    if (bp.Q) bp.Q.value = 2.5;
    const gPluck = ctx.createGain();
    gPluck.gain.setValueAtTime(vol * 0.4, t);
    gPluck.gain.exponentialRampToValueAtTime(0.001, t + 0.016);
    pluck.connect(bp).connect(gPluck).connect(this.filter);
    pluck.start(t, Math.random() * 0.08);
    pluck.stop(t + 0.02);
  }

  /** Breathy shakuhachi synthesis: soft pitch scoop with airy bandpass noise layer. */
  private shakuhachiTone(t: number, freq: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 0.985, t);
    o.frequency.linearRampToValueAtTime(freq, t + Math.min(0.14, dur * 0.22));

    const g = ctx.createGain();
    const attack = Math.min(0.16, dur * 0.25);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    o.connect(g).connect(this.filter);
    o.start(t);
    o.stop(t + dur + 0.03);

    // Airy breath layer
    const breath = ctx.createBufferSource();
    breath.buffer = this.noise;
    breath.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(3600, freq * 2.2);
    if (bp.Q) bp.Q.value = 3.2;
    const gBreath = ctx.createGain();
    gBreath.gain.setValueAtTime(0.001, t);
    gBreath.gain.linearRampToValueAtTime(vol * 0.28, t + attack);
    gBreath.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.85);
    breath.connect(bp).connect(gBreath).connect(this.filter);
    breath.start(t, Math.random() * 0.05);
    breath.stop(t + dur * 0.85 + 0.02);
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

  /** Warm resonant taiko drum for Zen style. */
  private taikoTone(t: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(98, t);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.26);
  }

  /** Crisp bamboo / hyoshigi-inspired percussion accent for Zen style. */
  private woodPerc(t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850;
    if (bp.Q) bp.Q.value = 5.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.1);
    src.stop(t + dur + 0.01);
  }

  /** T15: Crisp taut shime-daiko percussion synthesis for FEVER vivid+ layer. */
  private shimeDaiko(t: number, vol: number) {
    const ctx = this.ctx!;
    // High-tension drumhead body
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(340, t);
    o.frequency.exponentialRampToValueAtTime(192, t + 0.055);
    const gBody = ctx.createGain();
    gBody.gain.setValueAtTime(vol, t);
    gBody.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    o.connect(gBody).connect(this.master);
    o.start(t);
    o.stop(t + 0.09);

    // Crisp bachi stick snap
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    if (bp.Q) bp.Q.value = 3.5;
    const gSnap = ctx.createGain();
    gSnap.gain.setValueAtTime(vol * 0.55, t);
    gSnap.gain.exponentialRampToValueAtTime(0.001, t + 0.018);
    src.connect(bp).connect(gSnap).connect(this.master);
    src.start(t, Math.random() * 0.08);
    src.stop(t + 0.025);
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
