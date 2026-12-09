import { afterEach, describe, expect, it, vi } from 'vitest';
import { BGM_STYLES, ProceduralBgm, type BgmBeatEvent, type BgmStyle } from './bgm';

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
      Q: param(),
      threshold: param(),
      ratio: param(),
      type: 'lowpass',
      buffer: null as unknown,
      loop: false,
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

/** Advance both fake timers and AudioContext.currentTime in small ticks for a given duration in ms. */
function advanceAudio(ctx: { currentTime: number }, totalMs: number, stepMs = 25) {
  let elapsed = 0;
  while (elapsed < totalMs) {
    const delta = Math.min(stepMs, totalMs - elapsed);
    ctx.currentTime += delta / 1000;
    vi.advanceTimersByTime(delta);
    elapsed += delta;
  }
}

afterEach(() => {
  vi.useRealTimers();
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

  it('exposes zen style metadata and synthesizes shakuhachi/koto layers', () => {
    vi.useFakeTimers();
    const ctx = mockDevice();
    (globalThis as { AudioContext?: unknown }).AudioContext = vi.fn(function () { return ctx; });

    expect(BGM_STYLES).toEqual(['off', 'lofi', 'drive', 'zen']);

    const bgm = new ProceduralBgm();
    expect(bgm.bpm).toBe(0);

    bgm.setStyle('zen');
    expect(bgm.style).toBe('zen');
    expect(bgm.bpm).toBe(92);

    bgm.start();
    advanceAudio(ctx, 200);

    // At step 0, Zen plays chord pads (4 osc), bass (1 osc), shakuhachi (1 osc + looping breath noise),
    // and koto (2 osc + plectrum noise).
    expect(ctx.createOscillator.mock.calls.length).toBeGreaterThanOrEqual(8);
    expect(ctx.createBufferSource.mock.calls.length).toBeGreaterThanOrEqual(2);
    const createdSources = ctx.createBufferSource.mock.results.map(r => r.value as { loop: boolean });
    expect(createdSources.some(src => src.loop)).toBe(true);

    bgm.stop();
  });

  it('maps intensity and combo/FEVER states to adaptive stages 0..3', () => {
    const bgm = new ProceduralBgm();

    bgm.setIntensity(0);
    expect(bgm.stage).toBe(0);
    bgm.setIntensity(0.17);
    expect(bgm.stage).toBe(0);
    bgm.setIntensity(0.18);
    expect(bgm.stage).toBe(1);
    bgm.setIntensity(0.45);
    expect(bgm.stage).toBe(2);
    bgm.setIntensity(0.85);
    expect(bgm.stage).toBe(3);

    // Non-finite and out-of-range values are safely clamped
    bgm.setIntensity(Number.NaN);
    expect(bgm.intensity).toBe(0);
    expect(bgm.stage).toBe(0);
    bgm.setIntensity(2.5);
    expect(bgm.intensity).toBe(1);
    expect(bgm.stage).toBe(3);

    // setComboState aligns with combo progression and FEVER override
    bgm.setComboState(0, false);
    expect(bgm.stage).toBe(0);
    bgm.setComboState(10, false);
    expect(bgm.stage).toBe(1);
    bgm.setComboState(25, false);
    expect(bgm.stage).toBe(2);
    bgm.setComboState(0, true);
    expect(bgm.stage).toBe(3);
  });

  it.each<Exclude<BgmStyle, 'off'>>(['lofi', 'drive', 'zen'])(
    'progressively unlocks drum, arpeggio, and FEVER layers for %s',
    (style) => {
      vi.useFakeTimers();

      const measureBar = (intensity: number) => {
        const ctx = mockDevice();
        (globalThis as { AudioContext?: unknown }).AudioContext = vi.fn(function () { return ctx; });
        const bgm = new ProceduralBgm();
        bgm.setStyle(style);
        bgm.setIntensity(intensity);
        bgm.start();
        // Run ~1 full bar (4 beats)
        const barMs = Math.ceil((60 / bgm.bpm) * 4 * 1000);
        advanceAudio(ctx, barMs);
        bgm.stop();
        return {
          osc: ctx.createOscillator.mock.calls.length,
          noise: ctx.createBufferSource.mock.calls.length,
        };
      };

      const stage0 = measureBar(0);
      const stage1 = measureBar(0.25);
      const stage2 = measureBar(0.6);
      const stage3 = measureBar(1.0);

      // Stage 1 unlocks percussion/drum layer (noise/percussion or kick oscillators increase)
      expect(stage1.noise).toBeGreaterThan(stage0.noise);
      expect(stage1.osc).toBeGreaterThan(stage0.osc);
      // Stage 2 unlocks arpeggio / melodic flourish layer
      expect(stage2.osc).toBeGreaterThan(stage1.osc);
      // Stage 3 (FEVER) adds peak momentum layer
      expect(stage3.osc + stage3.noise).toBeGreaterThan(stage2.osc + stage2.noise);
    },
  );

  it('emits synchronized beat callbacks for HUD pulsing and respects unsubscribe/stop/errors', () => {
    vi.useFakeTimers();
    const ctx = mockDevice();
    (globalThis as { AudioContext?: unknown }).AudioContext = vi.fn(function () { return ctx; });

    const bgm = new ProceduralBgm();
    bgm.setStyle('zen');
    bgm.setComboState(30, false);

    const events: BgmBeatEvent[] = [];
    const unsub = bgm.onBeat((e) => events.push(e));
    // Listener that throws must not break other listeners or the scheduler
    bgm.onBeat(() => {
      throw new Error('listener boom');
    });

    bgm.start();
    // Advance slightly more than 1 bar at 92 BPM (~2609ms) to capture 4+ beats
    advanceAudio(ctx, 2750);

    expect(events.length).toBeGreaterThanOrEqual(4);
    expect(events[0]).toMatchObject({
      beat: 0,
      bar: 0,
      beatInBar: 0,
      isDownbeat: true,
      style: 'zen',
      bpm: 92,
      stage: 2,
    });
    expect(events[1]).toMatchObject({
      beat: 1,
      bar: 0,
      beatInBar: 1,
      isDownbeat: false,
    });
    expect(events[2].beatInBar).toBe(2);
    expect(events[3].beatInBar).toBe(3);

    // Pause cancels any pending beat timers
    const countBeforePause = events.length;
    bgm.pause();
    advanceAudio(ctx, 1000);
    expect(events.length).toBe(countBeforePause);

    // Unsubscribe stops further notifications even after resume
    unsub();
    bgm.resume();
    advanceAudio(ctx, 1500);
    expect(events.length).toBe(countBeforePause);

    // offBeat works as well
    const secondEvents: BgmBeatEvent[] = [];
    const secondListener = (e: BgmBeatEvent) => secondEvents.push(e);
    bgm.onBeat(secondListener);
    advanceAudio(ctx, 800);
    const seen = secondEvents.length;
    expect(seen).toBeGreaterThan(0);

    bgm.offBeat(secondListener);
    advanceAudio(ctx, 1000);
    expect(secondEvents.length).toBe(seen);

    bgm.stop();
  });

  it('adds shime-daiko percussion layer during FEVER in vivid mode while leaving standard unchanged', () => {
    vi.useFakeTimers();

    const runBar = (effectIntensity: 'standard' | 'vivid', intensity: number) => {
      const ctx = mockDevice();
      (globalThis as { AudioContext?: unknown }).AudioContext = vi.fn(function () { return ctx; });
      const bgm = new ProceduralBgm();
      bgm.setStyle('drive');
      bgm.setEffectIntensity(effectIntensity);
      bgm.setIntensity(intensity);
      bgm.start();
      const barMs = Math.ceil((60 / bgm.bpm) * 4 * 1000);
      advanceAudio(ctx, barMs);
      bgm.stop();
      return {
        osc: ctx.createOscillator.mock.calls.length,
        noise: ctx.createBufferSource.mock.calls.length,
      };
    };

    // Non-FEVER (stage 2): vivid does not add shime-daiko layer
    const stdStage2 = runBar('standard', 0.6);
    const vivStage2 = runBar('vivid', 0.6);
    expect(vivStage2.osc).toBe(stdStage2.osc);
    expect(vivStage2.noise).toBe(stdStage2.noise);

    // FEVER (stage 3): vivid adds shime-daiko percussion layer (extra osc + snap noise)
    const stdFever = runBar('standard', 1.0);
    const vivFever = runBar('vivid', 1.0);
    expect(vivFever.osc).toBeGreaterThan(stdFever.osc);
    expect(vivFever.noise).toBeGreaterThan(stdFever.noise);
  });
});
