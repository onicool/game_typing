import { describe, expect, it } from 'vitest';
import { computeSpeedMetrics, evaluateGhostPace } from './ghost';

describe('ghost pacing & speed meter', () => {
  it('returns inactive snapshot when PB is absent or run has not started', () => {
    const res = evaluateGhostPace({
      previousBestScore: null,
      currentScore: 100,
      elapsedMs: 10_000,
      totalDurationMs: 60_000,
      started: true,
    });
    expect(res.active).toBe(false);
    expect(res.status).toBe('even');
  });

  it('computes ahead/behind status and progress percentages accurately', () => {
    const ahead = evaluateGhostPace({
      previousBestScore: 10_000,
      currentScore: 6_000,
      elapsedMs: 30_000,
      totalDurationMs: 60_000,
      started: true,
    });
    expect(ahead.active).toBe(true);
    expect(ahead.ghostScore).toBe(5_000);
    expect(ahead.deltaScore).toBe(1_000);
    expect(ahead.ghostPct).toBeCloseTo(50);
    expect(ahead.playerPct).toBeCloseTo(60);
    expect(ahead.status).toBe('ahead');

    const behind = evaluateGhostPace({
      previousBestScore: 10_000,
      currentScore: 3_000,
      elapsedMs: 30_000,
      totalDurationMs: 60_000,
      started: true,
    });
    expect(behind.status).toBe('behind');
    expect(behind.deltaScore).toBe(-2_000);
  });

  it('computes KPS, WPM, and normalized meter ratio', () => {
    const speed = computeSpeedMetrics(50, 10_000, true);
    expect(speed.kps).toBeCloseTo(5);
    expect(speed.wpm).toBeCloseTo(60);
    expect(speed.ratio).toBeCloseTo(0.5);
  });
});
