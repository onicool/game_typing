import type { RunTimelineSample } from '../app/contracts';

export type { RunTimelineSample } from '../app/contracts';

export interface TimelineKeyEvent {
  t: number;
  ok: boolean;
}

/**
 * Aggregates raw keystroke events into fixed-bucket RunTimelineSample points for sparklines.
 */
export function buildRunTimeline(
  events: readonly TimelineKeyEvent[],
  totalElapsedMs: number,
  bucketCount = 12,
): RunTimelineSample[] {
  if (!events.length || totalElapsedMs <= 0) return [];
  const buckets = Math.max(2, Math.min(30, bucketCount));
  const startT = events[0].t;
  const spanMs = Math.max(totalElapsedMs, events[events.length - 1].t - startT, 1000);
  const bucketMs = spanMs / buckets;

  const samples: RunTimelineSample[] = [];
  let runningChain = 0;
  let totalOk = 0;
  let totalAll = 0;
  let idx = 0;

  for (let b = 0; b < buckets; b++) {
    const endRel = (b + 1) * bucketMs;
    let bucketOk = 0;
    let bucketPeakChain = runningChain;

    while (idx < events.length && (events[idx].t - startT) <= endRel + 0.001) {
      totalAll += 1;
      if (events[idx].ok) {
        totalOk += 1;
        bucketOk += 1;
        runningChain += 1;
        if (runningChain > bucketPeakChain) bucketPeakChain = runningChain;
      } else {
        runningChain = 0;
      }
      idx += 1;
    }

    const keysPerSec = bucketOk / (bucketMs / 1000);
    const accuracy = totalAll > 0 ? totalOk / totalAll : 1;
    samples.push({
      elapsedMs: Math.round(endRel),
      keysPerSec: Number(keysPerSec.toFixed(2)),
      accuracy: Number(accuracy.toFixed(4)),
      chain: bucketPeakChain,
      fever: bucketPeakChain >= 25,
    });
  }

  return samples;
}

/**
 * Live recorder that captures RunTimelineSample points at a fixed interval during play.
 */
export class RunTimelineRecorder {
  private readonly samples: RunTimelineSample[] = [];
  private lastSampleMs = -Infinity;
  private readonly intervalMs: number;

  constructor(intervalMs = 2000) {
    this.intervalMs = Math.max(250, intervalMs);
  }

  record(sample: RunTimelineSample): void {
    if (sample.elapsedMs - this.lastSampleMs < this.intervalMs && this.samples.length > 0) {
      return;
    }
    this.lastSampleMs = sample.elapsedMs;
    this.samples.push({ ...sample });
  }

  getSamples(): RunTimelineSample[] {
    return this.samples.map(s => ({ ...s }));
  }

  reset(): void {
    this.samples.length = 0;
    this.lastSampleMs = -Infinity;
  }
}
