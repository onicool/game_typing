import { evaluateRank, RANK_TIERS } from '../game/rank';
import type { SessionMeta } from './store';

/**
 * モデル母集団（一般タイピング人口の WPM 分布）の定義。
 *
 * 注意: 本アプリには他ユーザーの実測統計サーバーが存在しないため、
 * 実在ユーザー統計ではなく「参考値としてのモデル推定」である。
 *
 * 初期値の根拠（平均 45 WPM / 標準偏差 15 WPM）:
 * - 一般的なPC作業者のタイピング速度はおおむね 35〜45 WPM 前後とされ、
 *   平均的な一般タイピング人口を 45 WPM（正規分布では中央値とも一致）と置く。
 * - 初心者帯（15〜30 WPM）から上級者帯（75〜90+ WPM）までを ±2σ〜±3σ で自然に表現でき、
 *   本アプリの WPM 換算（1語 = 5キー、WPM = KPS * 60 / 5 = KPM / 5）と整合する
 *   標準偏差 15 WPM を採用している。
 * - 分析画面の成長グラフ（字/秒表示）へ参考中央値ラインを重ねるため、
 *   日本語ローマ字入力の平均打鍵数（1かな ≈ 1.85 キー）を参考係数としてここに集約している。
 *   将来的に実測分布やコース別モデルへ差し替える場合は、この定数定義のみを更新すればよい。
 */
export const POPULATION_MODEL = {
  /** モデル母集団の平均 WPM（正規分布のため中央値と一致） */
  meanWpm: 45,
  /** モデル母集団の標準偏差 WPM */
  stdDevWpm: 15,
  /** 1語あたりの標準キー数（WPM = KPM / 5） */
  keysPerWord: 5,
  /** 日本語ローマ字入力における1かなあたりの標準打鍵数（参考換算用） */
  keysPerKanaEstimate: 1.85,
} as const;

export type PopulationModelConfig = {
  meanWpm: number;
  stdDevWpm: number;
  keysPerWord: number;
  keysPerKanaEstimate: number;
};

export interface PercentileEstimate {
  wpm: number;
  cdf: number;
  /** 上位パーセント（0.1〜99.9） */
  topPercent: number;
  /** 表示用テキスト（例: "約16%", "約0.1%"） */
  topPercentLabel: string;
}

export interface NextRankWpmInfo {
  currentWpm: number;
  nextGrade: string | null;
  nextTitle: string | null;
  pointsToNext: number;
  /** 現在の正確率を維持した場合に次の段位へ必要な追加 WPM（最高段位や正確率0時は null） */
  deltaWpm: number | null;
  /** 次の段位に到達するための目標 WPM（最高段位や正確率0時は null） */
  targetWpm: number | null;
}

export interface CourseHistorySummary {
  count: number;
  avgWpm: number;
  avgAccuracy: number;
}

export function keysPerSecToWpm(
  keysPerSec: number,
  keysPerWord: number = POPULATION_MODEL.keysPerWord,
): number {
  if (!Number.isFinite(keysPerSec) || keysPerSec <= 0) return 0;
  if (!Number.isFinite(keysPerWord) || keysPerWord <= 0) return 0;
  return (keysPerSec * 60) / keysPerWord;
}

export function wpmToKeysPerSec(
  wpm: number,
  keysPerWord: number = POPULATION_MODEL.keysPerWord,
): number {
  if (!Number.isFinite(wpm) || wpm <= 0) return 0;
  if (!Number.isFinite(keysPerWord) || keysPerWord <= 0) return 0;
  return (wpm * keysPerWord) / 60;
}

export function modelMedianKanaPerSec(
  model: PopulationModelConfig = POPULATION_MODEL,
): number {
  const kps = wpmToKeysPerSec(model.meanWpm, model.keysPerWord);
  const kpk = model.keysPerKanaEstimate > 0 ? model.keysPerKanaEstimate : 1.85;
  return kps / kpk;
}

/** 誤差関数 erf(x) の高精度近似（Abramowitz & Stegun 7.1.26） */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const p = 0.3275911;
  const t = 1 / (1 + p * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

export function normalPdf(
  x: number,
  mean: number = POPULATION_MODEL.meanWpm,
  stdDev: number = POPULATION_MODEL.stdDevWpm,
): number {
  if (!Number.isFinite(x) || !Number.isFinite(mean) || !Number.isFinite(stdDev) || stdDev <= 0) {
    return 0;
  }
  const z = (x - mean) / stdDev;
  return Math.exp(-0.5 * z * z) / (stdDev * Math.sqrt(2 * Math.PI));
}

export function normalCdf(
  x: number,
  mean: number = POPULATION_MODEL.meanWpm,
  stdDev: number = POPULATION_MODEL.stdDevWpm,
): number {
  if (Number.isNaN(x) || !Number.isFinite(mean) || !Number.isFinite(stdDev) || stdDev <= 0) {
    return 0.5;
  }
  if (x === Infinity) return 1;
  if (x === -Infinity) return 0;
  const z = (x - mean) / (stdDev * Math.SQRT2);
  return Math.max(0, Math.min(1, 0.5 * (1 + erf(z))));
}

export function estimateWpmPercentile(
  wpm: number,
  model: PopulationModelConfig = POPULATION_MODEL,
): PercentileEstimate {
  if (wpm === Infinity) {
    return {
      wpm: Infinity,
      cdf: 1,
      topPercent: 0.1,
      topPercentLabel: '約0.1%',
    };
  }
  const safeWpm = Number.isFinite(wpm) ? Math.max(0, wpm) : 0;
  const cdf = normalCdf(safeWpm, model.meanWpm, model.stdDevWpm);
  const rawTop = (1 - cdf) * 100;

  let topPercent: number;
  let topPercentLabel: string;
  if (rawTop < 1) {
    topPercent = Math.max(0.1, Math.round(rawTop * 10) / 10);
    topPercentLabel = `約${topPercent.toFixed(1)}%`;
  } else if (rawTop > 99) {
    topPercent = Math.min(99.9, Math.round(rawTop * 10) / 10);
    topPercentLabel = `約${topPercent.toFixed(1)}%`;
  } else {
    topPercent = Math.round(rawTop);
    topPercentLabel = `約${topPercent}%`;
  }

  return {
    wpm: safeWpm,
    cdf,
    topPercent,
    topPercentLabel,
  };
}

/**
 * 現在の正確率を維持したまま次の段位に到達するために必要な追加 WPM を算出する。
 * 既存の段位計算ロジック（evaluateRank: rating = Math.round(kps * 60 * acc^2)）に厳密準拠。
 */
export function wpmToNextRank(
  keysPerSec: number,
  accuracy: number,
  keysPerWord: number = POPULATION_MODEL.keysPerWord,
): NextRankWpmInfo {
  const kps = Number.isFinite(keysPerSec) ? Math.max(0, keysPerSec) : 0;
  const acc = Number.isFinite(accuracy) ? Math.max(0, Math.min(1, accuracy)) : 0;
  const currentWpm = keysPerSecToWpm(kps, keysPerWord);
  const evalResult = evaluateRank(kps, acc);

  if (!evalResult.nextGrade) {
    return {
      currentWpm,
      nextGrade: null,
      nextTitle: null,
      pointsToNext: 0,
      deltaWpm: null,
      targetWpm: null,
    };
  }

  if (acc <= 0 || keysPerWord <= 0) {
    return {
      currentWpm,
      nextGrade: evalResult.nextGrade,
      nextTitle: evalResult.nextTitle,
      pointsToNext: evalResult.pointsToNext,
      deltaWpm: null,
      targetWpm: null,
    };
  }

  const nextTier = RANK_TIERS[evalResult.tierIndex + 1];
  // Math.round(targetWpm * keysPerWord * acc^2) >= nextTier.minRating を確実に満たす下限
  const neededRating = nextTier.minRating - 0.5;
  const rawTargetWpm = neededRating / (keysPerWord * acc * acc);
  const targetWpm = Math.max(currentWpm, Math.ceil(rawTargetWpm * 10) / 10);
  const deltaWpm = Math.max(0.1, Math.ceil((targetWpm - currentWpm) * 10) / 10);

  return {
    currentWpm,
    nextGrade: evalResult.nextGrade,
    nextTitle: evalResult.nextTitle,
    pointsToNext: evalResult.pointsToNext,
    deltaWpm,
    targetWpm,
  };
}

/** SessionMeta から WPM を復元する（rating と accuracy がある場合は逆算、なければ kanaPerSec から参考換算） */
export function sessionMetaToWpm(
  meta: Pick<SessionMeta, 'kanaPerSec' | 'accuracy' | 'rating'>,
  model: PopulationModelConfig = POPULATION_MODEL,
): number {
  const acc = Number.isFinite(meta.accuracy) ? Math.max(0, Math.min(1, meta.accuracy)) : 0;
  if (
    typeof meta.rating === 'number' &&
    Number.isFinite(meta.rating) &&
    meta.rating > 0 &&
    acc > 0
  ) {
    return meta.rating / (model.keysPerWord * acc * acc);
  }
  const kanaPerSec = Number.isFinite(meta.kanaPerSec) ? Math.max(0, meta.kanaPerSec) : 0;
  return keysPerSecToWpm(kanaPerSec * model.keysPerKanaEstimate, model.keysPerWord);
}

/**
 * 同一コースの過去セッション履歴から平均 WPM と平均正確率を集計する。
 * 今回のランが既に保存済みで配列に含まれている場合は、直近の該当セッション1件を除外する。
 */
export function summarizeCourseHistory(
  sessions: readonly SessionMeta[],
  currentRun?: { score: number; accuracy: number; rating: number; nowMs: number },
  model: PopulationModelConfig = POPULATION_MODEL,
): CourseHistorySummary | null {
  if (!sessions.length) return null;

  let excludedCurrent = false;
  const past: SessionMeta[] = [];

  // 新しい順に見て、今回分と一致する直近10秒以内のセッションが1件あれば除外
  const ordered = [...sessions].sort((a, b) => a.endedAt - b.endedAt);
  for (let i = ordered.length - 1; i >= 0; i--) {
    const s = ordered[i];
    if (
      !excludedCurrent &&
      currentRun &&
      Math.abs(currentRun.nowMs - s.endedAt) < 15_000 &&
      s.score === currentRun.score &&
      s.rating === currentRun.rating &&
      Math.abs(s.accuracy - currentRun.accuracy) < 1e-4
    ) {
      excludedCurrent = true;
      continue;
    }
    if (Number.isFinite(s.accuracy) && Number.isFinite(s.kanaPerSec)) {
      past.push(s);
    }
  }

  if (!past.length) return null;

  let sumWpm = 0;
  let sumAcc = 0;
  for (const s of past) {
    sumWpm += sessionMetaToWpm(s, model);
    sumAcc += Math.max(0, Math.min(1, s.accuracy));
  }

  return {
    count: past.length,
    avgWpm: sumWpm / past.length,
    avgAccuracy: sumAcc / past.length,
  };
}
