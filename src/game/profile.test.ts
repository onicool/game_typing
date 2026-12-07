import { describe, expect, it } from 'vitest';
import {
  dailySeed, emptyProfile, loadProfile, recordRunToProfile, saveProfile, todayKey,
} from './profile';

describe('player profile, daily streak and milestones', () => {
  it('generates deterministic daily seeds per calendar date', () => {
    expect(dailySeed('2026-12-06')).toBe(dailySeed('2026-12-06'));
    expect(dailySeed('2026-12-06')).not.toBe(dailySeed('2026-12-07'));
    expect(todayKey(new Date(2026, 11, 6))).toBe('2026-12-06');
  });

  it('tracks personal bests, daily streaks and unlocks milestones cleanly', () => {
    let profile = emptyProfile();

    const first = recordRunToProfile(profile, {
      mode: 'benchmark',
      courseId: 'jp-core',
      ruleKey: '60s',
      score: 4200,
      rating: 260,
      grade: 'B+',
      keysPerSec: 4.5,
      accuracy: 1,
      correctKeys: 270,
      wordsDone: 25,
      maxChain: 65,
      wave: 1,
      outcome: 'finished',
      isDaily: true,
      dateKey: '2026-12-05',
      now: 1000,
    });
    expect(first.isNewRecord).toBe(true);
    expect(first.previousBest).toBeNull();
    expect(first.nextProfile.daily.streak).toBe(1);
    expect(first.newlyUnlockedMilestones.map(m => m.id)).toEqual(
      expect.arrayContaining(['first-run', 'combo-30', 'combo-60', 'perfect-run', 'speed-4kps', 'rank-bplus']),
    );

    profile = first.nextProfile;
    const second = recordRunToProfile(profile, {
      mode: 'benchmark',
      courseId: 'jp-core',
      ruleKey: '60s',
      score: 3000,
      rating: 200,
      grade: 'B-',
      keysPerSec: 4.0,
      accuracy: 0.94,
      correctKeys: 240,
      wordsDone: 20,
      maxChain: 40,
      wave: 1,
      outcome: 'finished',
      isDaily: true,
      dateKey: '2026-12-06',
      now: 2000,
    });
    expect(second.isNewRecord).toBe(false);
    expect(second.previousBest?.score).toBe(4200);
    expect(second.nextProfile.daily.streak).toBe(2);
    expect(second.nextProfile.daily.todayBestScore).toBe(3000);

    // Day 3 unlocks streak-3; skipping a day later resets streak
    const third = recordRunToProfile(second.nextProfile, {
      mode: 'precision',
      courseId: 'jp-core',
      ruleKey: '15w',
      score: 5000,
      rating: 390,
      grade: 'S',
      keysPerSec: 6.5,
      accuracy: 1,
      correctKeys: 120,
      wordsDone: 15,
      maxChain: 120,
      wave: 1,
      outcome: 'cleared',
      isDaily: true,
      dateKey: '2026-12-07',
      now: 3000,
    });
    expect(third.nextProfile.daily.streak).toBe(3);
    expect(third.nextProfile.daily.bestStreak).toBe(3);
    expect(third.newlyUnlockedMilestones.map(m => m.id)).toEqual(
      expect.arrayContaining(['combo-100', 'speed-6kps', 'rank-s', 'precision-clear', 'streak-3']),
    );
  });

  it('persists and recovers safely from malformed storage', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
    };
    const p = emptyProfile();
    p.totalKeys = 123;
    expect(saveProfile(p, storage)).toBe(true);
    expect(loadProfile(storage).totalKeys).toBe(123);

    map.set('kaida.profile.v1', '{invalid-json');
    expect(loadProfile(storage)).toEqual(emptyProfile());
  });
});
