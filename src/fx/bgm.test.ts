import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProceduralBgm } from './bgm';

const originalAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;

function mockDevice() {
  const param = () => ({
    value: 0,
    cancelAndHoldAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  });
  const node = () => {
    const n = {
      gain: param(),
      frequency: param(),
      threshold: param(),
      ratio: param(),
      type: 'lowpass',
      buffer: null as unknown,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    n.connect.mockReturnValue(n);
    return n;
  };
  return {
    state: 'running',
    currentTime: 0,
    sampleRate: 48000,
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    createDynamicsCompressor: vi.fn(node),
    createGain: vi.fn(node),
    createBiquadFilter: vi.fn(node),
    createOscillator: vi.fn(node),
    createBufferSource: vi.fn(node),
    createBuffer: vi.fn((_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) })),
  };
}

afterEach(() => {
  if (originalAudioContext === undefined) delete (globalThis as { AudioContext?: unknown }).AudioContext;
  else (globalThis as { AudioContext?: unknown }).AudioContext = originalAudioContext;
});

describe('ProceduralBgm', () => {
  it('stays idle when style is off and cleans up on pause/stop', () => {
    const ctx = mockDevice();
    const ctor = vi.fn(function () { return ctx; });
    (globalThis as { AudioContext?: unknown }).AudioContext = ctor;

    const bgm = new ProceduralBgm();
    bgm.start();
    expect(ctor).not.toHaveBeenCalled();

    bgm.setStyle('lofi');
    bgm.start();
    expect(ctor).toHaveBeenCalledTimes(1);
    bgm.setIntensity(0.8);
    bgm.pause();
    bgm.resume();
    bgm.stop();
  });

  it('contains AudioContext creation errors without throwing', () => {
    (globalThis as { AudioContext?: unknown }).AudioContext = vi.fn(function () {
      throw new Error('blocked');
    });
    const bgm = new ProceduralBgm();
    bgm.setStyle('drive');
    expect(() => bgm.start()).not.toThrow();
    expect(bgm.unavailable).toBe(true);
  });
});
