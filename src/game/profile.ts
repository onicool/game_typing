export interface PersonalRecord {
  score: number;
  rating: number;
  grade: string;
  keysPerSec: number;
  accuracy: number;
  wordsDone: number;
  maxChain: number;
  updatedAt: number;
}

export interface DailyState {
  lastPlayedDate: string | null;
  streak: number;
  bestStreak: number;
  todayDate: string | null;
  todayBestScore: number;
  todayBestRating: number;
  todayAttempts: number;
}

export interface DrillStats {
  count: number;
  bestAccuracy: number;
}

export interface ProfileState {
  version: 1;
  totalKeys: number;
  totalWords: number;
  totalSessions: number;
  bestCombo: number;
  bestRating: number;
  bestRushWave: number;
  drillCompletions: Record<string, DrillStats>;
  records: Record<string, PersonalRecord>;
  daily: DailyState;
  milestones: string[];
}

export interface MilestoneDef {
  id: string;
  title: string;
  description: string;
  badge: string;
}

export const PROFILE_STORAGE_KEY = 'kaida.profile.v1';

export const MILESTONES: readonly MilestoneDef[] = [
  { id: 'first-run',       title: '初陣',         badge: '初',   description: '最初のセッションを完走' },
  { id: 'combo-30',        title: '流麗の三十',   badge: '30',   description: '30コンボを達成' },
  { id: 'combo-60',        title: '疾風の六十',   badge: '60',   description: '60コンボを達成' },
  { id: 'combo-100',       title: '百連打',       badge: '100',  description: '100コンボを達成' },
  { id: 'perfect-run',     title: '一打入魂',     badge: '無垢', description: '5語以上をノーミスで完走' },
  { id: 'speed-4kps',      title: '軽快な指先',   badge: '4打',  description: '4.0打/秒 (240 KPM) 以上で完走' },
  { id: 'speed-6kps',      title: '高速タイパー', badge: '6打',  description: '6.0打/秒 (360 KPM) 以上で完走' },
  { id: 'speed-8kps',      title: '音速の指',     badge: '8打',  description: '8.0打/秒 (480 KPM) 以上で完走' },
  { id: 'rank-bplus',      title: '初段昇格',     badge: '初段', description: '段位 B+（初段）以上に到達' },
  { id: 'rank-s',          title: '五段の境地',   badge: '五段', description: '段位 S（五段）以上に到達' },
  { id: 'rank-ss',         title: '免許皆伝',     badge: '皆伝', description: '段位 SS（免許皆伝）以上に到達' },
  { id: 'rush-wave-5',     title: '無限突破',     badge: '波5',  description: 'エンドレスラッシュでWave 5到達' },
  { id: 'precision-clear', title: '精密の極み',   badge: '精密', description: '精度サバイバルを完走クリア' },
  { id: 'drill-master',    title: '基礎修練者',   badge: '修練', description: '基礎ドリルを合計5回クリア' },
  { id: 'streak-3',        title: '三日坊主卒業', badge: '3日',  description: 'デイリーを3日連続で達成' },
  { id: 'keys-5000',       title: '五千打の軌跡', badge: '5千',  description: '累計 5,000 打鍵を達成' },
];

export function emptyProfile(): ProfileState {
  return {
    version: 1,
    totalKeys: 0,
    totalWords: 0,
    totalSessions: 0,
    bestCombo: 0,
    bestRating: 0,
    bestRushWave: 0,
    drillCompletions: {},
    records: {},
    daily: {
      lastPlayedDate: null,
      streak: 0,
      bestStreak: 0,
      todayDate: null,
      todayBestScore: 0,
      todayBestRating: 0,
      todayAttempts: 0,
    },
    milestones: [],
  };
}

export function todayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function previousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return todayKey(dt);
}

/** Deterministic uint32 seed for Daily Challenge, shared across all local runs on the same day. */
export function dailySeed(dateKey: string): number {
  let hash = 2166136261;
  const input = `kaida-daily-${dateKey}`;
  for (let i = 0; i < input.length; i++) {
    hash = Math.imul(hash ^ input.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

export function recordKey(mode: string, courseId: string, ruleKey: string): string {
  return `${mode}:${courseId}:${ruleKey}`;
}

export function loadProfile(storage: Pick<Storage, 'getItem'> | null = defaultStorage()): ProfileState {
  if (!storage) return emptyProfile();
  try {
    const raw = storage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return emptyProfile();
    const parsed = JSON.parse(raw) as Partial<ProfileState>;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return emptyProfile();
    const base = emptyProfile();
    return {
      version: 1,
      totalKeys: nonNegInt(parsed.totalKeys),
      totalWords: nonNegInt(parsed.totalWords),
      totalSessions: nonNegInt(parsed.totalSessions),
      bestCombo: nonNegInt(parsed.bestCombo),
      bestRating: nonNegInt(parsed.bestRating),
      bestRushWave: nonNegInt(parsed.bestRushWave),
      drillCompletions: sanitizeDrills(parsed.drillCompletions),
      records: sanitizeRecords(parsed.records),
      daily: sanitizeDaily(parsed.daily, base.daily),
      milestones: Array.isArray(parsed.milestones) ? parsed.milestones.filter((m): m is string => typeof m === 'string') : [],
    };
  } catch {
    return emptyProfile();
  }
}

export function saveProfile(profile: ProfileState, storage: Pick<Storage, 'setItem'> | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

export interface RunSummaryInput {
  mode: string;
  courseId: string;
  ruleKey: string;
  score: number;
  rating: number;
  grade: string;
  keysPerSec: number;
  accuracy: number;
  correctKeys: number;
  wordsDone: number;
  maxChain: number;
  wave: number;
  outcome: 'playing' | 'finished' | 'cleared' | 'failed';
  isDaily?: boolean;
  drillId?: string;
  dateKey?: string;
  now?: number;
}

export interface ProfileUpdateResult {
  nextProfile: ProfileState;
  isNewRecord: boolean;
  previousBest: PersonalRecord | null;
  newlyUnlockedMilestones: MilestoneDef[];
}

export function recordRunToProfile(profile: ProfileState, run: RunSummaryInput): ProfileUpdateResult {
  const now = run.now ?? Date.now();
  const dateKey = run.dateKey ?? todayKey(new Date(now));
  const key = recordKey(run.mode, run.courseId, run.ruleKey);
  const previousBest = profile.records[key] ?? null;

  const qualifiesForRecord = run.outcome !== 'failed' && run.correctKeys > 0;
  const isNewRecord = qualifiesForRecord && (
    !previousBest
    || run.score > previousBest.score
    || (run.score === previousBest.score && run.rating > previousBest.rating)
  );

  const nextRecords = { ...profile.records };
  if (isNewRecord) {
    nextRecords[key] = {
      score: run.score,
      rating: run.rating,
      grade: run.grade,
      keysPerSec: run.keysPerSec,
      accuracy: run.accuracy,
      wordsDone: run.wordsDone,
      maxChain: run.maxChain,
      updatedAt: now,
    };
  }

  const nextDrills: Record<string, DrillStats> = { ...profile.drillCompletions };
  if (run.drillId && run.outcome === 'cleared') {
    const prev = nextDrills[run.drillId] ?? { count: 0, bestAccuracy: 0 };
    nextDrills[run.drillId] = {
      count: prev.count + 1,
      bestAccuracy: Math.max(prev.bestAccuracy, run.accuracy),
    };
  }

  const daily = { ...profile.daily };
  if (run.isDaily && run.correctKeys > 0) {
    if (daily.lastPlayedDate !== dateKey) {
      const yesterday = previousDateKey(dateKey);
      daily.streak = daily.lastPlayedDate === yesterday ? daily.streak + 1 : 1;
      daily.bestStreak = Math.max(daily.bestStreak, daily.streak);
      daily.lastPlayedDate = dateKey;
    }
    if (daily.todayDate !== dateKey) {
      daily.todayDate = dateKey;
      daily.todayBestScore = run.score;
      daily.todayBestRating = run.rating;
      daily.todayAttempts = 1;
    } else {
      daily.todayAttempts++;
      daily.todayBestScore = Math.max(daily.todayBestScore, run.score);
      daily.todayBestRating = Math.max(daily.todayBestRating, run.rating);
    }
  }

  const rankedSample = run.ruleKey !== 'review' && run.correctKeys >= 25 && run.outcome !== 'failed';

  const next: ProfileState = {
    version: 1,
    totalKeys: profile.totalKeys + Math.max(0, run.correctKeys),
    totalWords: profile.totalWords + Math.max(0, run.wordsDone),
    totalSessions: profile.totalSessions + 1,
    bestCombo: Math.max(profile.bestCombo, run.maxChain),
    bestRating: rankedSample ? Math.max(profile.bestRating, run.rating) : profile.bestRating,
    bestRushWave: run.mode === 'rush' ? Math.max(profile.bestRushWave, run.wave) : profile.bestRushWave,
    drillCompletions: nextDrills,
    records: nextRecords,
    daily,
    milestones: [...profile.milestones],
  };

  const owned = new Set(next.milestones);
  const totalDrillCount = Object.values(next.drillCompletions).reduce((acc, d) => acc + d.count, 0);
  const checks: [string, boolean][] = [
    ['first-run', next.totalSessions >= 1 && run.correctKeys > 0],
    ['combo-30', next.bestCombo >= 30],
    ['combo-60', next.bestCombo >= 60],
    ['combo-100', next.bestCombo >= 100],
    ['perfect-run', run.wordsDone >= 5 && run.accuracy === 1 && run.outcome !== 'failed'],
    ['speed-4kps', rankedSample && run.keysPerSec >= 4.0],
    ['speed-6kps', rankedSample && run.keysPerSec >= 6.0],
    ['speed-8kps', rankedSample && run.keysPerSec >= 8.0],
    ['rank-bplus', rankedSample && next.bestRating >= 250],
    ['rank-s', rankedSample && next.bestRating >= 380],
    ['rank-ss', rankedSample && next.bestRating >= 460],
    ['rush-wave-5', next.bestRushWave >= 5],
    ['precision-clear', run.mode === 'precision' && run.outcome === 'cleared'],
    ['drill-master', totalDrillCount >= 5],
    ['streak-3', next.daily.bestStreak >= 3],
    ['keys-5000', next.totalKeys >= 5000],
  ];

  const newlyUnlockedMilestones: MilestoneDef[] = [];
  for (const [id, met] of checks) {
    if (met && !owned.has(id)) {
      owned.add(id);
      next.milestones.push(id);
      const def = MILESTONES.find(m => m.id === id);
      if (def) newlyUnlockedMilestones.push(def);
    }
  }

  return { nextProfile: next, isNewRecord, previousBest, newlyUnlockedMilestones };
}

function defaultStorage(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

function nonNegInt(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

function sanitizeDrills(raw: unknown): Record<string, DrillStats> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, DrillStats> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v && typeof v === 'object' && typeof (v as DrillStats).count === 'number') {
      out[k] = {
        count: nonNegInt((v as DrillStats).count),
        bestAccuracy: typeof (v as DrillStats).bestAccuracy === 'number' ? Math.max(0, Math.min(1, (v as DrillStats).bestAccuracy)) : 0,
      };
    }
  }
  return out;
}

function sanitizeRecords(raw: unknown): Record<string, PersonalRecord> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, PersonalRecord> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== 'object') continue;
    const rec = v as PersonalRecord;
    if (typeof rec.score === 'number' && typeof rec.rating === 'number' && typeof rec.grade === 'string') {
      out[k] = {
        score: nonNegInt(rec.score),
        rating: nonNegInt(rec.rating),
        grade: rec.grade,
        keysPerSec: typeof rec.keysPerSec === 'number' && Number.isFinite(rec.keysPerSec) ? rec.keysPerSec : 0,
        accuracy: typeof rec.accuracy === 'number' && Number.isFinite(rec.accuracy) ? rec.accuracy : 0,
        wordsDone: nonNegInt(rec.wordsDone),
        maxChain: nonNegInt(rec.maxChain),
        updatedAt: nonNegInt(rec.updatedAt),
      };
    }
  }
  return out;
}

function sanitizeDaily(raw: unknown, fallback: DailyState): DailyState {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const d = raw as Partial<DailyState>;
  return {
    lastPlayedDate: typeof d.lastPlayedDate === 'string' ? d.lastPlayedDate : null,
    streak: nonNegInt(d.streak),
    bestStreak: nonNegInt(d.bestStreak),
    todayDate: typeof d.todayDate === 'string' ? d.todayDate : null,
    todayBestScore: nonNegInt(d.todayBestScore),
    todayBestRating: nonNegInt(d.todayBestRating),
    todayAttempts: nonNegInt(d.todayAttempts),
  };
}
