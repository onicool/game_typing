import { describe, expect, it } from 'vitest';
import { effectiveRating, evaluateRank, RANK_TIERS } from './rank';

describe('rank ladder and effective rating', () => {
  it('computes rating from KPM weighted by accuracy squared', () => {
    expect(effectiveRating(5, 1)).toBe(300);
    expect(effectiveRating(5, 0.9)).toBe(243);
    expect(effectiveRating(0, 1)).toBe(0);
    expect(effectiveRating(NaN, 1)).toBe(0);
  });

  it('penalizes low accuracy relative to clean typing at the same speed', () => {
    const clean = evaluateRank(6, 0.98);
    const sloppy = evaluateRank(6, 0.78);
    expect(clean.rating).toBeGreaterThan(sloppy.rating);
    expect(clean.tierIndex).toBeGreaterThan(sloppy.tierIndex);
  });

  it('covers all 16 tiers from E to 極 with smooth next-rank progress', () => {
    expect(RANK_TIERS).toHaveLength(16);
    const lowest = evaluateRank(0.5, 1);
    expect(lowest.grade).toBe('E');
    expect(lowest.nextGrade).toBe('D');
    expect(lowest.pointsToNext).toBe(40);
    expect(lowest.progressInTier).toBeCloseTo(30 / 70);

    const mid = evaluateRank(5, 1); // 300 -> A- (280..310)
    expect(mid.grade).toBe('A-');
    expect(mid.nextGrade).toBe('A');
    expect(mid.pointsToNext).toBe(10);

    const top = evaluateRank(12, 1);
    expect(top.grade).toBe('極');
    expect(top.nextGrade).toBeNull();
    expect(top.pointsToNext).toBe(0);
    expect(top.progressInTier).toBe(1);
  });
});
