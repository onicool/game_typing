import { afterEach, describe, expect, it, vi } from 'vitest';
import { Audio, getComboHarmonyTier, SOUND_PROFILES } from './audio';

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
    expect(ctx.createOscillator).not.toHaveBeenCalled();

    ctx.state = 'running';
    audio.enabled = false;
    audio.keyHit(5, false, false);
    audio.stamp();
    audio.lifeBreak();
    audio.enabled = true;
    audio.setVolume(0);
    audio.wordClear(true, false);
    audio.miss();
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
      audio.timeExtend();
      audio.countdown(3);
      audio.finish(true);
    }).not.toThrow();
    expect(audio.unavailable).toBe(true);
  });
});
