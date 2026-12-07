import { describe, expect, it } from 'vitest';
import { RunTimelineRecorder, buildRunTimeline } from './timeline';

describe('run timeline builder & recorder', () => {
  it('builds bucketed RunTimelineSample array from keystroke events', () => {
    const events = Array.from({ length: 30 }, (_, i) => ({
      t: 1000 + i * 200,
      ok: i !== 10,
    }));
    const samples = buildRunTimeline(events, 6000, 6);
    expect(samples).toHaveLength(6);
    expect(samples[0].elapsedMs).toBe(1000);
    expect(samples[0].keysPerSec).toBeGreaterThan(0);
    expect(samples[samples.length - 1].accuracy).toBeCloseTo(29 / 30, 3);
  });

  it('throttles live samples in RunTimelineRecorder by intervalMs', () => {
    const rec = new RunTimelineRecorder(1000);
    rec.record({ elapsedMs: 0, keysPerSec: 2, accuracy: 1, chain: 2, fever: false });
    rec.record({ elapsedMs: 400, keysPerSec: 3, accuracy: 1, chain: 4, fever: false });
    rec.record({ elapsedMs: 1100, keysPerSec: 5, accuracy: 0.98, chain: 10, fever: false });

    const out = rec.getSamples();
    expect(out).toHaveLength(2);
    expect(out[1].keysPerSec).toBe(5);
  });
});
