import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Audio,
  COMBO_LADDER_SEMITONES,
  computeHitVariation,
  computeSpeedModulation,
  estimateKps,
  getComboHarmonyTier,
  getComboPitchLadderStep,
  getComboPitchRatio,
  KEY_ATTACK_SEC,
  KEY_DECAY_RANGE_MS,
  NOISE_ATTACK_SEC,
  smoothPitchLadder,
  SOUND_PROFILES,
} from './audio';

const originalAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;

function device(state = 'running') {
  const param = () => ({
    value: 0,
    cancelAndHoldAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const node = () => {
    const n = {
      gain: param(),
      frequency: param(),
      Q: param(),
      threshold: param(),
      ratio: param(),
      delayTime: param(),
      type: 'sine',
      buffer: null as unknown,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    n.connect.mockReturnValue(n);
    return n;
  };
  return {
    state,
    currentTime: 1,
    sampleRate: 48000,
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    createDynamicsCompressor: vi.fn(node),
    createGain: vi.fn(node),
    createDelay: vi.fn(node),
    createBiquadFilter: vi.fn(node),
    createOscillator: vi.fn(node),
    createBufferSource: vi.fn(node),
    createBuffer: vi.fn((_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) })),
  };
}

function install(ctx = device()) {
  const ctor = vi.fn(function () { return ctx; });
  (globalThis as { AudioContext?: unknown }).AudioContext = ctor;
  return { ctx, constructor: ctor };
}

afterEach(() => {
  if (originalAudioContext === undefined) delete (globalThis as { AudioContext?: unknown }).AudioContext;
  else (globalThis as { AudioContext?: unknown }).AudioContext = originalAudioContext;
});

describe('KAIDA audio synthesizer', () => {
  it('rate-limits overlapping same-frame keystrokes without blocking later cues', () => {
    const { ctx } = install();
    const audio = new Audio();
    audio.ensure();
    for (let i = 0; i < 50; i++) audio.keyHit(i, false, false);
    expect(ctx.createOscillator).toHaveBeenCalledTimes(1);
    ctx.currentTime += 0.05;
    audio.keyHit(20, true, false);
    expect(ctx.createOscillator).toHaveBeenCalledTimes(4); // shimmer + critical overtone + body
  });

  it('supports tactile, crystal, typewriter and minimal sound profiles', () => {
    const { ctx } = install();
    const audio = new Audio();
    audio.ensure();

    for (const profile of ['tactile', 'crystal', 'typewriter', 'minimal'] as const) {
      audio.profile = profile;
      ctx.currentTime += 0.05;
      audio.keyHit(3, false, false);
      audio.wordClear(true, false);
    }
    expect(ctx.createOscillator.mock.calls.length).toBeGreaterThanOrEqual(8);
  });

  it('supports new wa-modern (hyoshigi, koto) and mechanical (mech-linear, mech-tactile) profiles', () => {
    const { ctx } = install();
    const audio = new Audio();
    audio.ensure();

    expect(SOUND_PROFILES).toEqual(
      expect.arrayContaining(['tactile', 'crystal', 'typewriter', 'minimal', 'hyoshigi', 'koto', 'mech-linear', 'mech-tactile']),
    );

    for (const profile of ['hyoshigi', 'koto', 'mech-linear', 'mech-tactile'] as const) {
      audio.profile = profile;
      const before = ctx.createOscillator.mock.calls.length;
      ctx.currentTime += 0.05;
      audio.keyHit(5, false, false);
      ctx.currentTime += 0.05;
      audio.keyHit(35, true, false);
      audio.wordClear(true, true);
      audio.wordClear(false, false);
      expect(ctx.createOscillator.mock.calls.length).toBeGreaterThan(before);
    }
  });

  it('expands harmony voices progressively across combo tiers and fever', () => {
    expect(getComboHarmonyTier(0, false)).toBe(0);
    expect(getComboHarmonyTier(15, false)).toBe(1);
    expect(getComboHarmonyTier(30, false)).toBe(2);
    expect(getComboHarmonyTier(50, false)).toBe(3);
    expect(getComboHarmonyTier(0, true)).toBe(3);

    const { ctx } = install();
    const audio = new Audio();
    audio.ensure();

    const measure = (profile: typeof SOUND_PROFILES[number], combo: number, fever = false) => {
      audio.profile = profile;
      ctx.currentTime += 0.05;
      const before = ctx.createOscillator.mock.calls.length;
      audio.keyHit(combo, false, fever);
      return ctx.createOscillator.mock.calls.length - before;
    };

    // tactile: body(1) + 0 / 1 / 2 / 3 harmony voices
    expect(measure('tactile', 0)).toBe(1);
    expect(measure('tactile', 15)).toBe(2);
    expect(measure('tactile', 30)).toBe(3);
    expect(measure('tactile', 50)).toBe(4);
    expect(measure('tactile', 5, true)).toBe(4);

    // hyoshigi: 2 clack oscillators + 0 / 1 / 2 / 3 wa-scale harmony voices
    expect(measure('hyoshigi', 0)).toBe(2);
    expect(measure('hyoshigi', 15)).toBe(3);
    expect(measure('hyoshigi', 30)).toBe(4);
    expect(measure('hyoshigi', 50)).toBe(5);

    // koto: pluck(1) + 0 / 1 / 2 / 3 harmonic layers
    expect(measure('koto', 0)).toBe(1);
    expect(measure('koto', 15)).toBe(2);
    expect(measure('koto', 30)).toBe(3);
    expect(measure('koto', 50)).toBe(4);
  });

  it('synthesizes stamp and lifeBreak SFX with optional heavy/fatal intensity', () => {
    const { ctx } = install();
    const audio = new Audio();
    audio.ensure();

    const beforeStamp = ctx.createOscillator.mock.calls.length;
    audio.stamp();
    const normalStampOsc = ctx.createOscillator.mock.calls.length - beforeStamp;
    const beforeHeavy = ctx.createOscillator.mock.calls.length;
    audio.stamp(true);
    const heavyStampOsc = ctx.createOscillator.mock.calls.length - beforeHeavy;
    expect(normalStampOsc).toBeGreaterThanOrEqual(1);
    expect(heavyStampOsc).toBeGreaterThan(normalStampOsc);

    const beforeBreak = ctx.createOscillator.mock.calls.length;
    audio.lifeBreak();
    const normalBreakOsc = ctx.createOscillator.mock.calls.length - beforeBreak;
    const beforeFatal = ctx.createOscillator.mock.calls.length;
    audio.lifeBreak(true);
    const fatalBreakOsc = ctx.createOscillator.mock.calls.length - beforeFatal;
    expect(normalBreakOsc).toBeGreaterThanOrEqual(4);
    expect(fatalBreakOsc).toBeGreaterThan(normalBreakOsc);
  });

  it('ducks the SFX bus on miss and schedules smooth recovery', () => {
    const { ctx } = install();
    const audio = new Audio();
    audio.ensure();

    // GainNode order during initialize(): [0]=master, [1]=duck, [2]=fb, [3]=delaySend
    const duckNode = ctx.createGain.mock.results[1].value;
    expect(duckNode.gain.value).toBe(1);

    audio.miss();
    expect(duckNode.gain.cancelAndHoldAtTime).toHaveBeenCalledWith(1);
    const ramps = duckNode.gain.linearRampToValueAtTime.mock.calls as [number, number][];
    expect(ramps.length).toBe(2);
    expect(ramps[0][0]).toBeLessThan(0.5); // ducked down
    expect(ramps[1][0]).toBe(1); // recovered back to unity
    expect(ramps[1][1]).toBeGreaterThan(ramps[0][1]);
  });

  it('never allocates audio nodes while muted, zero volume or suspended', () => {
    const { ctx } = install(device('suspended'));
    const audio = new Audio();
    audio.ensure();
    audio.keyHit(5, true, true);
    audio.stamp(true);
    audio.lifeBreak(true);
    audio.feverEnd();
    expect(ctx.createOscillator).not.toHaveBeenCalled();

    ctx.state = 'running';
    audio.enabled = false;
    audio.keyHit(5, false, false);
    audio.stamp();
    audio.lifeBreak();
    audio.feverEnd();
    audio.enabled = true;
    audio.setVolume(0);
    audio.wordClear(true, false);
    audio.miss();
    audio.feverEnd();
    expect(ctx.createOscillator).not.toHaveBeenCalled();
  });

  it('contains missing/throwing AudioContext and retries only on off → on toggle', () => {
    const failing = vi.fn(function () { throw new Error('no audio device'); });
    (globalThis as { AudioContext?: unknown }).AudioContext = failing;
    const audio = new Audio();
    audio.onAvailabilityChange = vi.fn();

    for (let i = 0; i < 20; i++) audio.ensure();
    expect(audio.unavailable).toBe(true);
    expect(audio.onAvailabilityChange).toHaveBeenCalledTimes(1);
    expect(failing).toHaveBeenCalledTimes(1);

    const repaired = install();
    audio.ensure();
    expect(repaired.constructor).not.toHaveBeenCalled();

    audio.enabled = false;
    audio.enabled = true;
    audio.ensure();
    audio.keyHit(0, false, false);
    expect(audio.unavailable).toBe(false);
    expect(repaired.ctx.createOscillator).toHaveBeenCalledTimes(1);
  });

  it('handles synthesis faults and resume rejection safely', async () => {
    const { ctx } = install(device('suspended'));
    let reject!: (err: Error) => void;
    ctx.resume.mockReturnValue(new Promise<void>((_, fail) => { reject = fail; }));
    const audio = new Audio();
    audio.ensure();
    reject(new Error('denied'));
    await Promise.resolve();
    await Promise.resolve();
    expect(audio.unavailable).toBe(true);
    expect(ctx.close).toHaveBeenCalledTimes(1);

    const healthy = install();
    audio.enabled = false;
    audio.enabled = true;
    audio.ensure();
    healthy.ctx.createOscillator.mockImplementation(() => { throw new Error('osc failure'); });
    expect(() => {
      audio.miss();
      audio.stamp(true);
      audio.lifeBreak(true);
      audio.comboMilestone(2);
      audio.feverStart();
      audio.feverEnd();
      audio.timeExtend();
      audio.countdown(3);
      audio.finish(true);
    }).not.toThrow();
    expect(audio.unavailable).toBe(true);
  });

  describe('T4 v2 exhilaration logic', () => {
    it('enforces crisp attack <= 5ms and tight decay bounds (100-180ms)', () => {
      expect(KEY_ATTACK_SEC).toBeGreaterThan(0);
      expect(KEY_ATTACK_SEC).toBeLessThanOrEqual(0.005);
      expect(NOISE_ATTACK_SEC).toBeGreaterThan(0);
      expect(NOISE_ATTACK_SEC).toBeLessThanOrEqual(0.005);
      expect(KEY_DECAY_RANGE_MS.min).toBe(100);
      expect(KEY_DECAY_RANGE_MS.max).toBe(180);
    });

    it('steps combo pitch ladder every 10 hits on a pentatonic scale and resets smoothly', () => {
      expect(getComboPitchLadderStep(-5)).toBe(0);
      expect(getComboPitchLadderStep(Number.NaN)).toBe(0);
      expect(getComboPitchLadderStep(0)).toBe(0);
      expect(getComboPitchLadderStep(9)).toBe(0);
      expect(getComboPitchLadderStep(10)).toBe(1);
      expect(getComboPitchLadderStep(29)).toBe(2);
      expect(getComboPitchLadderStep(30)).toBe(3);
      expect(getComboPitchLadderStep(40)).toBe(4);
      expect(getComboPitchLadderStep(50)).toBe(5);
      expect(getComboPitchLadderStep(120)).toBe(COMBO_LADDER_SEMITONES.length - 1);

      // Ratios increase strictly per step and cap at +1 octave (2.0)
      let prev = 0;
      for (let step = 0; step < COMBO_LADDER_SEMITONES.length; step++) {
        const ratio = getComboPitchRatio(step * 10);
        expect(ratio).toBeCloseTo(2 ** (COMBO_LADDER_SEMITONES[step] / 12), 6);
        expect(ratio).toBeGreaterThan(prev);
        prev = ratio;
      }
      expect(getComboPitchRatio(50)).toBeCloseTo(2, 6);

      // Ascending tracks target directly; reset/drop glides smoothly down toward 1.0
      expect(smoothPitchLadder(1, 1.5, false)).toBe(1.5);
      let current = 2.0;
      const firstReset = smoothPitchLadder(current, 1.0, true);
      expect(firstReset).toBeLessThan(current);
      expect(firstReset).toBeGreaterThan(1.0);
      for (let i = 0; i < 12; i++) current = smoothPitchLadder(current, 1.0, true);
      expect(current).toBe(1.0);
    });

    it('bounds per-hit micro-variation to pitch ±2% and gain ±10%', () => {
      const low = computeHitVariation(0, 0);
      expect(low.pitch).toBeCloseTo(0.98, 6);
      expect(low.gain).toBeCloseTo(0.90, 6);

      const mid = computeHitVariation(0.5, 0.5);
      expect(mid.pitch).toBeCloseTo(1.0, 6);
      expect(mid.gain).toBeCloseTo(1.0, 6);

      const high = computeHitVariation(1, 1);
      expect(high.pitch).toBeCloseTo(1.02, 6);
      expect(high.gain).toBeCloseTo(1.10, 6);

      // Out-of-range inputs are clamped safely
      const clampedLow = computeHitVariation(-3, -1);
      expect(clampedLow.pitch).toBeCloseTo(0.98, 6);
      expect(clampedLow.gain).toBeCloseTo(0.90, 6);

      const clampedHigh = computeHitVariation(4, 2);
      expect(clampedHigh.pitch).toBeCloseTo(1.02, 6);
      expect(clampedHigh.gain).toBeCloseTo(1.10, 6);
    });

    it('scales gain and filter cutoff monotonically with typing speed (KPS) within +3dB', () => {
      expect(computeSpeedModulation(0)).toEqual({ gainMultiplier: 1, cutoffMultiplier: 1 });
      expect(computeSpeedModulation(2)).toEqual({ gainMultiplier: 1, cutoffMultiplier: 1 });
      expect(computeSpeedModulation(Number.NaN)).toEqual({ gainMultiplier: 1, cutoffMultiplier: 1 });

      const mid = computeSpeedModulation(7);
      const fast = computeSpeedModulation(12);
      const ultra = computeSpeedModulation(20);

      expect(mid.gainMultiplier).toBeGreaterThan(1);
      expect(fast.gainMultiplier).toBeGreaterThan(mid.gainMultiplier);
      expect(ultra.gainMultiplier).toBeCloseTo(fast.gainMultiplier, 6);
      // Peak speed gain boost stays comfortably under +3dB (1.4125x)
      expect(fast.gainMultiplier).toBeLessThanOrEqual(1.15);

      expect(mid.cutoffMultiplier).toBeGreaterThan(1);
      expect(fast.cutoffMultiplier).toBeGreaterThan(mid.cutoffMultiplier);
      expect(ultra.cutoffMultiplier).toBeCloseTo(fast.cutoffMultiplier, 6);

      // Interval-based KPS estimator rises on rapid hits and resets on long pauses
      const k1 = estimateKps(0, 0.1); // 10 KPS
      expect(k1).toBeCloseTo(10, 4);
      const k2 = estimateKps(k1, 0.1);
      expect(k2).toBeCloseTo(10, 4);
      expect(estimateKps(k2, 1.5)).toBe(0);
    });

    it('keeps click layer softer than body layer and miss softer than hit', () => {
      const { ctx } = install();
      const audio = new Audio();
      audio.ensure();
      audio.profile = 'tactile';

      const gainsBeforeHit = ctx.createGain.mock.results.length;
      audio.keyHit(0, false, false, 4);
      const hitGainNodes = ctx.createGain.mock.results.slice(gainsBeforeHit).map(r => r.value);
      expect(hitGainNodes.length).toBe(2); // [0]=click noise, [1]=body sweep
      const clickPeak = (hitGainNodes[0].gain.linearRampToValueAtTime.mock.calls[0] as [number, number])[0];
      const bodyPeak = (hitGainNodes[1].gain.linearRampToValueAtTime.mock.calls[0] as [number, number])[0];
      expect(clickPeak).toBeLessThan(bodyPeak);

      const gainsBeforeMiss = ctx.createGain.mock.results.length;
      audio.miss();
      const missGainNodes = ctx.createGain.mock.results.slice(gainsBeforeMiss).map(r => r.value);
      const missPeaks = missGainNodes.map(
        n => (n.gain.linearRampToValueAtTime.mock.calls[0] as [number, number])[0],
      );
      const missMax = Math.max(...missPeaks);
      expect(missMax).toBeLessThan(bodyPeak * 0.6);
    });

    it('synthesizes FEVER riser on feverStart and descending punctuation on feverEnd', () => {
      const { ctx } = install();
      const audio = new Audio();
      audio.ensure();

      const oscBeforeStart = ctx.createOscillator.mock.calls.length;
      const bufBeforeStart = ctx.createBufferSource.mock.calls.length;
      audio.feverStart();
      // 1 upward sweep oscillator + 5 chord voices, plus 1 airy riser noise burst
      expect(ctx.createOscillator.mock.calls.length - oscBeforeStart).toBe(6);
      expect(ctx.createBufferSource.mock.calls.length - bufBeforeStart).toBe(1);
      const riserOsc = ctx.createOscillator.mock.results[oscBeforeStart].value;
      const startFreq = (riserOsc.frequency.setValueAtTime.mock.calls[0] as [number, number])[0];
      const [endFreq, endTime] = riserOsc.frequency.exponentialRampToValueAtTime.mock.calls[0] as [number, number];
      expect(endFreq).toBeGreaterThan(startFreq);
      expect(endTime - ctx.currentTime).toBeCloseTo(0.3, 4);

      const oscBeforeEnd = ctx.createOscillator.mock.calls.length;
      audio.feverEnd();
      expect(ctx.createOscillator.mock.calls.length - oscBeforeEnd).toBe(3);
      const fallOsc = ctx.createOscillator.mock.results[oscBeforeEnd].value;
      const fallStart = (fallOsc.frequency.setValueAtTime.mock.calls[0] as [number, number])[0];
      const [fallEnd] = fallOsc.frequency.exponentialRampToValueAtTime.mock.calls[0] as [number, number];
      expect(fallEnd).toBeLessThan(fallStart);
    });
  });

  describe('T15 vivid SFX layers (shimmer 3rd layer & milestone wadaiko)', () => {
    it('adds a subtle high-register shimmer layer in vivid mode while keeping standard unchanged', () => {
      const { ctx } = install();
      const audio = new Audio();
      audio.ensure();
      audio.profile = 'tactile';

      // Standard: 1 body oscillator (T4 v2 unchanged)
      audio.setIntensity('standard');
      const stdBefore = ctx.createOscillator.mock.calls.length;
      audio.keyHit(0, false, false, 4);
      const stdOsc = ctx.createOscillator.mock.calls.length - stdBefore;
      expect(stdOsc).toBe(1);

      // Vivid: adds 1 high-register shimmer oscillator (3rd layer)
      audio.setIntensity('vivid');
      ctx.currentTime += 0.05;
      const vivBefore = ctx.createOscillator.mock.calls.length;
      audio.keyHit(0, false, false, 4);
      const vivOsc = ctx.createOscillator.mock.calls.length - vivBefore;
      expect(vivOsc).toBe(2);

      // Minimal profile stays understated even in vivid
      audio.profile = 'minimal';
      ctx.currentTime += 0.05;
      const minBefore = ctx.createOscillator.mock.calls.length;
      audio.keyHit(0, false, false, 4);
      expect(ctx.createOscillator.mock.calls.length - minBefore).toBe(1);
    });

    it('adds a short single wadaiko accent on major combo milestones in vivid mode only', () => {
      const { ctx } = install();
      const audio = new Audio();
      audio.ensure();

      audio.setIntensity('standard');
      const stdOscBefore = ctx.createOscillator.mock.calls.length;
      const stdBufBefore = ctx.createBufferSource.mock.calls.length;
      audio.comboMilestone(2, { taiko: true });
      const stdOsc = ctx.createOscillator.mock.calls.length - stdOscBefore;
      const stdBuf = ctx.createBufferSource.mock.calls.length - stdBufBefore;
      expect(stdBuf).toBe(0);

      audio.setIntensity('vivid');
      const vivOscBefore = ctx.createOscillator.mock.calls.length;
      const vivBufBefore = ctx.createBufferSource.mock.calls.length;
      audio.comboMilestone(2, { taiko: true });
      const vivOsc = ctx.createOscillator.mock.calls.length - vivOscBefore;
      const vivBuf = ctx.createBufferSource.mock.calls.length - vivBufBefore;
      expect(vivOsc).toBe(stdOsc + 1);
      expect(vivBuf).toBe(1);
    });
  });
});
