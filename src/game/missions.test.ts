import { describe, expect, it } from 'vitest';
import {
  createEmptyMissionState,
  getDailyMissions,
  loadMissionState,
  recordMissionProgress,
  renderDailyMissionsCard,
  saveMissionState,
} from './missions';

describe('daily missions', () => {
  it('deterministically selects 3 distinct missions for a date', () => {
    const a = getDailyMissions('2026-12-08');
    const b = getDailyMissions('2026-12-08');
    expect(a).toHaveLength(3);
    expect(new Set(a.map(m => m.id)).size).toBe(3);
    expect(a.map(m => m.id)).toEqual(b.map(m => m.id));
  });

  it('tracks progress, unlocks completed missions, and marks allClearedDates', () => {
    const date = '2026-12-08';
    let st = createEmptyMissionState(date);
    const r1 = recordMissionProgress(
      st,
      { wordsDone: 30, correctKeys: 350, cleanWords: 15, maxChain: 40, accuracy: 0.99 },
      date,
    );
    st = r1.nextState;
    const r2 = recordMissionProgress(
      st,
      { wordsDone: 10, correctKeys: 100, cleanWords: 5, maxChain: 20, accuracy: 0.98 },
      date,
    );
    expect(r2.allClearedToday).toBe(true);
    expect(r2.nextState.allClearedDates).toContain(date);

    const html = renderDailyMissionsCard(r2.nextState, date);
    expect(html).toContain('3 / 3');
  });

  it('persists and resets daily progress on a new date while preserving allClearedDates', () => {
    const mem = new Map<string, string>();
    const storage = () => ({
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
    });

    const initial = createEmptyMissionState('2026-12-07');
    initial.allClearedDates.push('2026-12-07');
    expect(saveMissionState(initial, storage)).toBe('persistent');

    const nextDay = loadMissionState('2026-12-08', storage);
    expect(nextDay.date).toBe('2026-12-08');
    expect(nextDay.completedIds).toEqual([]);
    expect(nextDay.allClearedDates).toEqual(['2026-12-07']);
  });
});
