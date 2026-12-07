import type { MissionDef } from '../app/contracts';
import { dailySeed, todayKey } from './profile';
import { writePreservingInvalid, type SettingsWriteStatus } from '../storage/settings';

export type { MissionDef } from '../app/contracts';

export interface DailyMissionProgress {
  date: string;
  progress: Record<string, number>;
  completedIds: string[];
  allClearedDates: string[];
}

export interface MissionRunDelta {
  wordsDone: number;
  correctKeys: number;
  cleanWords: number;
  maxChain: number;
  accuracy: number;
}

const STORAGE_KEY = 'kaida.missions.v1';

export const MISSION_POOL: readonly MissionDef[] = [
  {
    id: 'sessions-2',
    title: '今日の2ラン完走',
    description: '任意のモードで2回ランを完走する',
    metric: 'sessions',
    target: 2,
    badge: '二',
  },
  {
    id: 'words-25',
    title: '25語を打ち切る',
    description: '1日の累計で25語以上をクリアする',
    metric: 'words',
    target: 25,
    badge: '語',
  },
  {
    id: 'keys-300',
    title: '300打鍵ウォーミングアップ',
    description: '1日の累計で300打鍵を達成する',
    metric: 'keys',
    target: 300,
    badge: '打',
  },
  {
    id: 'clean-10',
    title: 'ノーミス10語',
    description: '1日の累計で10語をノーミスで打ち切る',
    metric: 'cleanWords',
    target: 10,
    badge: '清',
  },
  {
    id: 'chain-30',
    title: '30コンボ到達',
    description: '1回のランで最大30コンボ以上を達成する',
    metric: 'maxChain',
    target: 30,
    badge: '連',
  },
  {
    id: 'acc-96',
    title: '正確率96%以上',
    description: '1回のランを正確率96%以上で完走する',
    metric: 'accuracy',
    target: 96,
    badge: '精',
  },
] as const;

export function createEmptyMissionState(date = todayKey()): DailyMissionProgress {
  return {
    date,
    progress: {},
    completedIds: [],
    allClearedDates: [],
  };
}

function isMissionState(v: unknown): v is DailyMissionProgress {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return typeof r.date === 'string'
    && r.progress !== null && typeof r.progress === 'object' && !Array.isArray(r.progress)
    && Array.isArray(r.completedIds)
    && Array.isArray(r.allClearedDates);
}

/**
 * Deterministically picks 3 distinct daily missions for the given YYYY-MM-DD key.
 */
export function getDailyMissions(date = todayKey()): MissionDef[] {
  const seed = dailySeed(date);
  const pool = [...MISSION_POOL];
  const picked: MissionDef[] = [];
  let state = seed >>> 0;
  for (let i = 0; i < 3 && pool.length > 0; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const idx = state % pool.length;
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked;
}

export function recordMissionProgress(
  prev: DailyMissionProgress,
  delta: MissionRunDelta,
  date = todayKey(),
): { nextState: DailyMissionProgress; newlyCompleted: MissionDef[]; allClearedToday: boolean } {
  const base: DailyMissionProgress = prev.date === date
    ? {
        date,
        progress: { ...prev.progress },
        completedIds: [...prev.completedIds],
        allClearedDates: [...prev.allClearedDates],
      }
    : {
        date,
        progress: {},
        completedIds: [],
        allClearedDates: [...prev.allClearedDates],
      };

  const missions = getDailyMissions(date);
  const newlyCompleted: MissionDef[] = [];

  for (const m of missions) {
    const current = base.progress[m.id] ?? 0;
    let updated = current;
    if (m.metric === 'sessions') updated = current + 1;
    else if (m.metric === 'words') updated = current + delta.wordsDone;
    else if (m.metric === 'keys') updated = current + delta.correctKeys;
    else if (m.metric === 'cleanWords') updated = current + delta.cleanWords;
    else if (m.metric === 'maxChain') updated = Math.max(current, delta.maxChain);
    else if (m.metric === 'accuracy') updated = Math.max(current, Math.round(delta.accuracy * 100));

    base.progress[m.id] = updated;
    if (updated >= m.target && !base.completedIds.includes(m.id)) {
      base.completedIds.push(m.id);
      newlyCompleted.push(m);
    }
  }

  const allClearedToday = missions.every(m => base.completedIds.includes(m.id));
  if (allClearedToday && !base.allClearedDates.includes(date)) {
    base.allClearedDates = [...base.allClearedDates.slice(-29), date];
  }

  return { nextState: base, newlyCompleted, allClearedToday };
}

export function loadMissionState(
  date = todayKey(),
  storage: () => Pick<Storage, 'getItem'> = () => globalThis.localStorage,
): DailyMissionProgress {
  try {
    const raw = storage().getItem(STORAGE_KEY);
    if (!raw) return createEmptyMissionState(date);
    const parsed: unknown = JSON.parse(raw);
    if (!isMissionState(parsed)) return createEmptyMissionState(date);
    if (parsed.date !== date) {
      return {
        date,
        progress: {},
        completedIds: [],
        allClearedDates: parsed.allClearedDates,
      };
    }
    return parsed;
  } catch {
    return createEmptyMissionState(date);
  }
}

export function saveMissionState(
  state: DailyMissionProgress,
  storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => globalThis.localStorage,
): SettingsWriteStatus {
  return writePreservingInvalid(STORAGE_KEY, state, isMissionState, storage);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function renderDailyMissionsCard(state: DailyMissionProgress, date = todayKey()): string {
  const missions = getDailyMissions(date);
  const doneCount = missions.filter(m => state.completedIds.includes(m.id)).length;
  return `
    <section class="mission-panel" aria-label="今日のミニ目標">
      <div class="section-head" style="margin-bottom:0.6rem">
        <h2>今日のデイリー目標 (${doneCount} / ${missions.length})</h2>
        <span class="small mono muted">累計全達成 ${state.allClearedDates.length}日</span>
      </div>
      <div class="mission-grid">
        ${missions.map(m => {
          const val = Math.min(m.target, state.progress[m.id] ?? 0);
          const pct = Math.round((val / m.target) * 100);
          const done = state.completedIds.includes(m.id);
          return `
            <article class="mission-card${done ? ' is-done' : ''}">
              <div class="mission-badge">${escapeHtml(m.badge)}</div>
              <div class="mission-body">
                <div class="mission-title">
                  <b>${escapeHtml(m.title)}</b>
                  <span class="mono small">${val}/${m.target}${m.metric === 'accuracy' ? '%' : ''}</span>
                </div>
                <p class="small muted" style="margin:0.15rem 0 0.4rem">${escapeHtml(m.description)}</p>
                <div class="mission-bar"><div class="mission-bar-fill" style="width:${pct}%"></div></div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    </section>
  `;
}
