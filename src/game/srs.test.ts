import { describe, expect, it } from 'vitest';
import {
  applyReviewResult,
  createEmptySrsState,
  getDueCards,
  getLearnedToday,
  loadSrsState,
  recordLearnedToday,
  saveSrsState,
  scheduleReview,
  srsCardKey,
  summarizeWordWeaknesses,
} from './srs';

const DAY_MS = 86_400_000;

describe('SRS scheduler (simplified SM-2)', () => {
  it('progresses intervals 1d -> 3d -> 7d -> scaled on consecutive good reviews', () => {
    const t0 = 1_700_000_000_000;
    const meta = { wordId: 'law-001', domain: 'law' as const, mode: 'domain-jp' as const };

    const c1 = scheduleReview(undefined, meta, 'good', t0);
    expect(c1.reps).toBe(1);
    expect(c1.intervalDays).toBe(1);
    expect(c1.dueAt).toBe(t0 + 1 * DAY_MS);

    const c2 = scheduleReview(c1, meta, 'good', t0 + DAY_MS);
    expect(c2.reps).toBe(2);
    expect(c2.intervalDays).toBe(3);

    const c3 = scheduleReview(c2, meta, 'good', t0 + 4 * DAY_MS);
    expect(c3.reps).toBe(3);
    expect(c3.intervalDays).toBe(7);

    const c4 = scheduleReview(c3, meta, 'good', t0 + 11 * DAY_MS);
    expect(c4.reps).toBe(4);
    expect(c4.intervalDays).toBeGreaterThan(7);
  });

  it('resets reps to 0, sets 1-day interval, and increments lapses on miss (again)', () => {
    const t0 = 1_700_000_000_000;
    const meta = { wordId: 'ai-001', domain: 'ai' as const, mode: 'domain-jp' as const };
    const good1 = scheduleReview(undefined, meta, 'good', t0);
    const good2 = scheduleReview(good1, meta, 'good', t0 + DAY_MS);
    const missed = scheduleReview(good2, meta, 'again', t0 + 4 * DAY_MS);

    expect(missed.reps).toBe(0);
    expect(missed.intervalDays).toBe(1);
    expect(missed.lapses).toBe(1);
    expect(missed.easeFactor).toBeLessThan(good2.easeFactor);
  });

  it('ranks lapsed and overdue words in summarizeWordWeaknesses and returns due cards', () => {
    const t0 = 1_700_000_000_000;
    let store = createEmptySrsState();
    store = applyReviewResult(store, { wordId: 'law-001', domain: 'law', mode: 'domain-jp' }, 2, t0);
    store = applyReviewResult(store, { wordId: 'law-002', domain: 'law', mode: 'domain-jp' }, 0, t0);

    const dueNow = getDueCards(store, t0 + 2 * DAY_MS, { domain: 'law' });
    expect(dueNow.map(c => c.wordId)).toEqual(['law-001', 'law-002']);

    const weaknesses = summarizeWordWeaknesses(store, t0 + 2 * DAY_MS);
    expect(weaknesses[0].wordId).toBe('law-001');
    expect(weaknesses[0].lapses).toBe(1);
    expect(store.cards[srsCardKey('law-001', 'domain-jp')].totalReviews).toBe(1);
  });

  it('persists learned words per day and round-trips through storage', () => {
    const mem = new Map<string, string>();
    const storage = () => ({
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
    });

    let store = createEmptySrsState();
    store = recordLearnedToday(store, ['english-001', 'english-002', 'english-001'], '2026-12-08');
    expect(getLearnedToday(store, '2026-12-08')).toEqual(['english-001', 'english-002']);

    expect(saveSrsState(store, storage)).toBe('persistent');
    const loaded = loadSrsState(storage);
    expect(getLearnedToday(loaded, '2026-12-08')).toEqual(['english-001', 'english-002']);
  });
});
