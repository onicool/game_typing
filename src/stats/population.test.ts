import { describe, expect, it } from 'vitest';
import { evaluateRank } from '../game/rank';
import {
  estimateWpmPercentile,
  keysPerSecToWpm,
  modelMedianKanaPerSec,
  normalCdf,
  normalPdf,
  POPULATION_MODEL,
  sessionMetaToWpm,
  summarizeCourseHistory,
  wpmToKeysPerSec,
  wpmToNextRank,
} from './population';
import type { SessionMeta } from './store';

describe('population model conversions and normal distribution', () => {
  it('converts between KPS and WPM cleanly and guards abnormal values', () => {
    expect(keysPerSecToWpm(3.75)).toBeCloseTo(45);
    expect(keysPerSecToWpm(5)).toBeCloseTo(60);
    expect(wpmToKeysPerSec(45)).toBeCloseTo(3.75);
    expect(keysPerSecToWpm(0)).toBe(0);
    expect(keysPerSecToWpm(-3)).toBe(0);
    expect(keysPerSecToWpm(NaN)).toBe(0);
    expect(keysPerSecToWpm(Infinity)).toBe(0);
    expect(wpmToKeysPerSec(-10)).toBe(0);
    expect(wpmToKeysPerSec(NaN)).toBe(0);
    expect(modelMedianKanaPerSec()).toBeCloseTo(3.75 / POPULATION_MODEL.keysPerKanaEstimate);
  });

  it('computes accurate normal CDF and PDF at standard points', () => {
    expect(normalCdf(45)).toBeCloseTo(0.5, 5);
    expect(normalCdf(60)).toBeCloseTo(0.84134, 4);
    expect(normalCdf(30)).toBeCloseTo(0.15866, 4);
    expect(normalCdf(75)).toBeCloseTo(0.97725, 4);
    expect(normalCdf(Infinity)).toBe(1);
    expect(normalCdf(-Infinity)).toBe(0);
    expect(normalCdf(NaN)).toBe(0.5);
    expect(normalPdf(45)).toBeGreaterThan(normalPdf(60));
    expect(normalPdf(60)).toBeCloseTo(normalPdf(30), 8);
    expect(normalPdf(NaN)).toBe(0);
    expect(normalPdf(45, 45, 0)).toBe(0);
  });

  it('estimates percentiles across boundary and abnormal WPM values', () => {
    const atMean = estimateWpmPercentile(45);
    expect(atMean.cdf).toBeCloseTo(0.5, 5);
    expect(atMean.topPercent).toBe(50);
    expect(atMean.topPercentLabel).toBe('約50%');

    const plus1Sd = estimateWpmPercentile(60);
    expect(plus1Sd.topPercent).toBe(16);
    expect(plus1Sd.topPercentLabel).toBe('約16%');

    const plus2Sd = estimateWpmPercentile(75);
    expect(plus2Sd.topPercent).toBe(2);
    expect(plus2Sd.topPercentLabel).toBe('約2%');

    const zero = estimateWpmPercentile(0);
    expect(zero.wpm).toBe(0);
    expect(zero.topPercent).toBeCloseTo(99.9, 1);
    expect(zero.topPercentLabel).toBe('約99.9%');

    const negative = estimateWpmPercentile(-25);
    expect(negative.wpm).toBe(0);
    expect(negative.topPercent).toBeCloseTo(99.9, 1);

    const nanVal = estimateWpmPercentile(NaN);
    expect(nanVal.wpm).toBe(0);
    expect(nanVal.topPercent).toBeCloseTo(99.9, 1);
    expect(Number.isNaN(nanVal.cdf)).toBe(false);

    const extremeHigh = estimateWpmPercentile(150);
    expect(extremeHigh.topPercent).toBe(0.1);
    expect(extremeHigh.topPercentLabel).toBe('約0.1%');

    const infVal = estimateWpmPercentile(Infinity);
    expect(infVal.cdf).toBe(1);
    expect(infVal.topPercent).toBe(0.1);
    expect(infVal.topPercentLabel).toBe('約0.1%');
  });
});

describe('wpmToNextRank', () => {
  it('calculates exact additional WPM needed to reach the next rank at current accuracy', () => {
    // 5 KPS = 60 WPM, acc = 1.0 -> rating = 300 (A-, next: A at 310 -> 62.0 WPM)
    const info = wpmToNextRank(5, 1);
    expect(info.currentWpm).toBeCloseTo(60);
    expect(info.nextGrade).toBe('A');
    expect(info.pointsToNext).toBe(10);
    expect(info.deltaWpm).toBeCloseTo(1.9, 1);
    expect(info.targetWpm).not.toBeNull();
    const promoted = evaluateRank(wpmToKeysPerSec(info.targetWpm!), 1);
    expect(promoted.grade).toBe('A');
  });

  it('accounts for accuracy squared when computing target WPM', () => {
    // 5 KPS = 60 WPM, acc = 0.9 -> rating = 243 (B, next: B+ at 250)
    const info = wpmToNextRank(5, 0.9);
    expect(info.nextGrade).toBe('B+');
    expect(info.pointsToNext).toBe(7);
    expect(info.deltaWpm).not.toBeNull();
    expect(info.deltaWpm!).toBeGreaterThan(0);
    const promoted = evaluateRank(wpmToKeysPerSec(info.targetWpm!), 0.9);
    expect(promoted.grade).toBe('B+');
  });

  it('returns null deltaWpm at max rank or zero accuracy or invalid inputs', () => {
    const maxTier = wpmToNextRank(12, 1);
    expect(maxTier.nextGrade).toBeNull();
    expect(maxTier.deltaWpm).toBeNull();
    expect(maxTier.targetWpm).toBeNull();

    const zeroAcc = wpmToNextRank(5, 0);
    expect(zeroAcc.nextGrade).toBe('D');
    expect(zeroAcc.deltaWpm).toBeNull();
    expect(zeroAcc.targetWpm).toBeNull();

    const invalid = wpmToNextRank(NaN, NaN);
    expect(invalid.currentWpm).toBe(0);
    expect(invalid.deltaWpm).toBeNull();
  });
});

describe('course history summary', () => {
  const makeSession = (over: Partial<SessionMeta>): SessionMeta => ({
    session: 's1',
    dict: 'jp-core',
    mode: 'score',
    kanaPerSec: 2.5,
    accuracy: 0.95,
    endedAt: 1000,
    rating: 250,
    score: 1000,
    ...over,
  });

  it('returns null when there are no prior sessions', () => {
    expect(summarizeCourseHistory([])).toBeNull();
  });

  it('computes past average WPM and accuracy and excludes current run when matched', () => {
    const now = 50_000;
    const sessions: SessionMeta[] = [
      makeSession({ session: 's1', endedAt: 10_000, rating: 200, accuracy: 1.0, score: 800 }), // 40 WPM
      makeSession({ session: 's2', endedAt: 20_000, rating: 300, accuracy: 1.0, score: 1200 }), // 60 WPM
      makeSession({ session: 's3', endedAt: now - 500, rating: 400, accuracy: 1.0, score: 2000 }), // current run
    ];

    const summary = summarizeCourseHistory(sessions, {
      score: 2000,
      accuracy: 1.0,
      rating: 400,
      nowMs: now,
    });
    expect(summary).not.toBeNull();
    expect(summary!.count).toBe(2);
    expect(summary!.avgWpm).toBeCloseTo(50, 4);
    expect(summary!.avgAccuracy).toBeCloseTo(1.0, 5);
  });

  it('falls back to kanaPerSec estimate when rating is missing', () => {
    const wpm = sessionMetaToWpm({ kanaPerSec: 2, accuracy: 0.9, rating: undefined });
    expect(wpm).toBeCloseTo(keysPerSecToWpm(2 * POPULATION_MODEL.keysPerKanaEstimate));
  });
});
