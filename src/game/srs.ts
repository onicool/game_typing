import type { WordDomain } from '../app/contracts';
import { writePreservingInvalid, type SettingsWriteStatus } from '../storage/settings';

export type ReviewQuality = 'again' | 'good' | 'easy';
export type VocabStudyMode = 'domain-jp' | 'en-forward' | 'en-reverse';

export interface SrsCard {
  wordId: string;
  domain: WordDomain;
  mode: VocabStudyMode;
  reps: number;
  intervalDays: number;
  easeFactor: number;
  dueAt: number;
  lapses: number;
  totalReviews: number;
  lastReviewedAt: number;
}

export interface SrsStoreState {
  version: 1;
  cards: Record<string, SrsCard>;
  learnedByDate: Record<string, string[]>;
}

export interface WordWeakness {
  wordId: string;
  domain: WordDomain;
  mode: VocabStudyMode;
  lapses: number;
  lapseRate: number;
  overdueDays: number;
  priority: number;
}

const SRS_STORAGE_KEY = 'kaida.srs.v1';
const DAY_MS = 86_400_000;

export function srsCardKey(wordId: string, mode: VocabStudyMode): string {
  return `${mode}:${wordId}`;
}

export function createEmptySrsState(): SrsStoreState {
  return { version: 1, cards: {}, learnedByDate: {} };
}

function isSrsState(value: unknown): value is SrsStoreState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return v.version === 1
    && v.cards !== null && typeof v.cards === 'object' && !Array.isArray(v.cards)
    && v.learnedByDate !== null && typeof v.learnedByDate === 'object' && !Array.isArray(v.learnedByDate);
}

/**
 * Simplified SM-2 scheduler with 1d -> 3d -> 7d -> interval * ease progression.
 */
export function scheduleReview(
  prev: SrsCard | undefined,
  meta: { wordId: string; domain: WordDomain; mode: VocabStudyMode },
  quality: ReviewQuality,
  now = Date.now(),
): SrsCard {
  const baseEase = prev?.easeFactor ?? 2.3;
  const prevReps = prev?.reps ?? 0;
  const prevInterval = prev?.intervalDays ?? 0;
  const prevLapses = prev?.lapses ?? 0;
  const prevReviews = prev?.totalReviews ?? 0;

  let reps = prevReps;
  let intervalDays = prevInterval;
  let easeFactor = baseEase;
  let lapses = prevLapses;

  if (quality === 'again') {
    reps = 0;
    intervalDays = 1;
    easeFactor = Math.max(1.3, Number((baseEase - 0.2).toFixed(2)));
    lapses += 1;
  } else {
    if (prevReps === 0) intervalDays = 1;
    else if (prevReps === 1) intervalDays = 3;
    else if (prevReps === 2) intervalDays = 7;
    else intervalDays = Math.max(7, Math.round(prevInterval * baseEase));

    if (quality === 'easy') {
      intervalDays = Math.max(intervalDays + 1, Math.round(intervalDays * 1.3));
      easeFactor = Math.min(2.8, Number((baseEase + 0.15).toFixed(2)));
    }
    reps = prevReps + 1;
  }

  return {
    wordId: meta.wordId,
    domain: meta.domain,
    mode: meta.mode,
    reps,
    intervalDays,
    easeFactor,
    dueAt: now + intervalDays * DAY_MS,
    lapses,
    totalReviews: prevReviews + 1,
    lastReviewedAt: now,
  };
}

export function applyReviewResult(
  store: SrsStoreState,
  meta: { wordId: string; domain: WordDomain; mode: VocabStudyMode },
  misses: number,
  now = Date.now(),
): SrsStoreState {
  const key = srsCardKey(meta.wordId, meta.mode);
  const quality: ReviewQuality = misses > 0 ? 'again' : 'good';
  const nextCard = scheduleReview(store.cards[key], meta, quality, now);
  return {
    ...store,
    cards: {
      ...store.cards,
      [key]: nextCard,
    },
  };
}

export function isCardDue(card: SrsCard, now = Date.now()): boolean {
  return card.dueAt <= now;
}

export function getDueCards(
  store: SrsStoreState,
  now = Date.now(),
  filter?: { domain?: WordDomain; mode?: VocabStudyMode },
): SrsCard[] {
  return Object.values(store.cards)
    .filter(c => isCardDue(c, now))
    .filter(c => !filter?.domain || c.domain === filter.domain)
    .filter(c => !filter?.mode || c.mode === filter.mode)
    .sort((a, b) => (b.lapses - a.lapses) || (a.dueAt - b.dueAt));
}

/**
 * Integrates word-level SRS lapses/overdue metrics into a unified weakness ranking.
 */
export function summarizeWordWeaknesses(
  store: SrsStoreState,
  now = Date.now(),
  limit = 10,
): WordWeakness[] {
  const list: WordWeakness[] = [];
  for (const card of Object.values(store.cards)) {
    if (card.lapses <= 0 && card.dueAt > now) continue;
    const lapseRate = card.totalReviews > 0 ? card.lapses / card.totalReviews : 0;
    const overdueDays = Math.max(0, (now - card.dueAt) / DAY_MS);
    const priority = card.lapses * 2.5 + lapseRate * 4 + Math.min(overdueDays, 14) * 0.6;
    list.push({
      wordId: card.wordId,
      domain: card.domain,
      mode: card.mode,
      lapses: card.lapses,
      lapseRate,
      overdueDays,
      priority,
    });
  }
  return list.sort((a, b) => b.priority - a.priority).slice(0, limit);
}

export function recordLearnedToday(
  store: SrsStoreState,
  wordIds: string[],
  dateKey: string,
): SrsStoreState {
  if (!wordIds.length) return store;
  const existing = store.learnedByDate[dateKey] ?? [];
  const merged = Array.from(new Set([...existing, ...wordIds]));
  // Keep at most last 14 days to avoid unbounded storage growth
  const keys = Object.keys(store.learnedByDate).filter(k => k !== dateKey).sort().slice(-13);
  const nextLearned: Record<string, string[]> = {};
  for (const k of keys) nextLearned[k] = store.learnedByDate[k];
  nextLearned[dateKey] = merged;
  return { ...store, learnedByDate: nextLearned };
}

export function getLearnedToday(store: SrsStoreState, dateKey: string): string[] {
  return store.learnedByDate[dateKey] ?? [];
}

export function loadSrsState(
  storage: () => Pick<Storage, 'getItem'> = () => globalThis.localStorage,
): SrsStoreState {
  try {
    const raw = storage().getItem(SRS_STORAGE_KEY);
    if (!raw) return createEmptySrsState();
    const parsed: unknown = JSON.parse(raw);
    return isSrsState(parsed) ? parsed : createEmptySrsState();
  } catch {
    return createEmptySrsState();
  }
}

export function saveSrsState(
  state: SrsStoreState,
  storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => globalThis.localStorage,
): SettingsWriteStatus {
  return writePreservingInvalid(SRS_STORAGE_KEY, state, isSrsState, storage);
}
