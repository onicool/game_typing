import { afterEach, describe, expect, it, vi } from 'vitest';
import { Audio } from './audio';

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

  it('never allocates audio nodes while muted, zero volume or suspended', () => {
    const { ctx } = install(device('suspended'));
    const audio = new Audio();
    audio.ensure();
    audio.keyHit(5, true, true);
    expect(ctx.createOscillator).not.toHaveBeenCalled();

    ctx.state = 'running';
    audio.enabled = false;
    audio.keyHit(5, false, false);
    audio.enabled = true;
    audio.setVolume(0);
    audio.wordClear(true, false);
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
      audio.comboMilestone(2);
      audio.feverStart();
      audio.timeExtend();
      audio.countdown(3);
      audio.finish(true);
    }).not.toThrow();
    expect(audio.unavailable).toBe(true);
  });
});
