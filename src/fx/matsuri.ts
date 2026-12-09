/** T12 祭モード（Matsuri Mode）専用ロジック：スコア計算・ミスペナルティ軽減・称号帯・短めワード優先抽選 */

import { normalizeReading } from '../engine/romaji';
import { seededRandom, uniqueWords, type Dictionary, type Word } from '../content/words';
import type { Pick } from '../stats/select';
import type { WordSource } from '../game/round';

export const MATSURI_DURATION_MS = 60_000;
export const MATSURI_FINAL_COUNTDOWN_SEC = 10;
export const MATSURI_SMALL_EXPLOSION_STEP = 10;

export type MatsuriTierId = 'yatai' | 'mikoshi' | 'ohanabi';
export type MatsuriTierLabel = '屋台級' | '神輿級' | '大花火級';

export interface MatsuriEvaluation {
  tier: MatsuriTierId;
  label: MatsuriTierLabel;
  accent: 'jade' | 'vermilion' | 'gold';
  comment: string;
  nextLabel: MatsuriTierLabel | null;
  pointsToNext: number;
}

export const MATSURI_TIER_THRESHOLDS = {
  mikoshi: 10_000,
  ohanabi: 25_000,
} as const;

/** 祭モード専用のコンボ倍率（通常モードより高く、連打の伸びを強調）。 */
export function matsuriComboMultiplier(chain: number): number {
  const c = Number.isFinite(chain) ? Math.max(0, Math.floor(chain)) : 0;
  if (c >= 150) return 5.5;
  if (c >= 100) return 4.5;
  if (c >= 60) return 3.5;
  if (c >= 30) return 2.75;
  if (c >= 10) return 2.0;
  return 1.5;
}

/** 祭モード専用の1打鍵スコア（打鍵数×コンボ倍率の比重を通常より大）。 */
export function matsuriKeyScorePoints(chain: number, critical: boolean): number {
  const mult = matsuriComboMultiplier(chain);
  const base = critical ? 36 : 24;
  return Math.round(base * mult);
}

/** 祭モード専用のワード完了ボーナス。 */
export function matsuriWordClearBonus(kanaLen: number, clean: boolean, chain: number): number {
  const len = Number.isFinite(kanaLen) ? Math.max(1, Math.floor(kanaLen)) : 1;
  const mult = matsuriComboMultiplier(chain);
  const base = 30 + len * 10 + (clean ? 50 : 0);
  return Math.round(base * mult);
}

/**
 * 祭モードのミスペナルティ軽減：
 * 通常モードのように 0 リセットせず、約70%を維持する（2打以下は0）。
 */
export function matsuriComboAfterMiss(chain: number): number {
  const c = Number.isFinite(chain) ? Math.max(0, Math.floor(chain)) : 0;
  if (c <= 2) return 0;
  return Math.max(0, Math.floor(c * 0.7));
}

/** コンボ数に応じた背景色相の回転角度（度, 0..359）。 */
export function matsuriHueRotationDeg(chain: number): number {
  const c = Number.isFinite(chain) ? Math.max(0, Math.floor(chain)) : 0;
  return (c * 6) % 360;
}

/** 10コンボごとの小爆発トリガー判定。 */
export function isMatsuriSmallExplosion(chain: number): boolean {
  return Number.isFinite(chain) && chain > 0 && chain % MATSURI_SMALL_EXPLOSION_STEP === 0;
}

/** スコア帯に応じた祭専用の一言評価（屋台級／神輿級／大花火級）。 */
export function evaluateMatsuriScore(score: number): MatsuriEvaluation {
  const s = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
  if (s >= MATSURI_TIER_THRESHOLDS.ohanabi) {
    return {
      tier: 'ohanabi',
      label: '大花火級',
      accent: 'gold',
      comment: '圧巻の大花火級！止まらない連打とコンボで夜空を鮮やかに染め上げました。',
      nextLabel: null,
      pointsToNext: 0,
    };
  }
  if (s >= MATSURI_TIER_THRESHOLDS.mikoshi) {
    return {
      tier: 'mikoshi',
      label: '神輿級',
      accent: 'vermilion',
      comment: '威勢のいい連打！神輿を担ぐような勢いで会場を一気に沸かせました。',
      nextLabel: '大花火級',
      pointsToNext: MATSURI_TIER_THRESHOLDS.ohanabi - s,
    };
  }
  return {
    tier: 'yatai',
    label: '屋台級',
    accent: 'jade',
    comment: 'お祭りの幕開け！短い語をリズミカルに繋いでコンボ倍率を伸ばしてみましょう。',
    nextLabel: '神輿級',
    pointsToNext: MATSURI_TIER_THRESHOLDS.mikoshi - s,
  };
}

/** 祭モード1ラン中のスコア・コンボ状態（通常モードの Round 採点から完全隔離）。 */
export class MatsuriScoreTracker {
  score = 0;
  chain = 0;
  maxChain = 0;
  correctKeys = 0;
  misses = 0;

  onHit(critical: boolean): { pointsDelta: number; chain: number; smallExplosion: boolean } {
    this.correctKeys++;
    this.chain++;
    if (this.chain > this.maxChain) this.maxChain = this.chain;
    const pointsDelta = matsuriKeyScorePoints(this.chain, critical);
    this.score += pointsDelta;
    return {
      pointsDelta,
      chain: this.chain,
      smallExplosion: isMatsuriSmallExplosion(this.chain),
    };
  }

  onWordClear(kanaLen: number, clean: boolean): { pointsDelta: number } {
    const pointsDelta = matsuriWordClearBonus(kanaLen, clean, this.chain);
    this.score += pointsDelta;
    return { pointsDelta };
  }

  onMiss(): { chainBefore: number; chainAfter: number } {
    const chainBefore = this.chain;
    this.misses++;
    this.chain = matsuriComboAfterMiss(this.chain);
    return { chainBefore, chainAfter: this.chain };
  }
}

/** 既存プールから短めワードを優先抽選する祭モード専用 WordSource。 */
export class MatsuriWordSource implements WordSource {
  readonly seed: number;
  readonly poolSize: number;
  private readonly random: () => number;
  private readonly items: { word: Word; id: string; weight: number }[];
  private readonly recent: string[] = [];

  constructor(dict: Dictionary, seed?: number) {
    this.seed = (seed ?? Math.floor(Math.random() * 2 ** 32)) >>> 0;
    this.random = seededRandom(this.seed);
    const words = uniqueWords(dict.words, dict.id);
    this.poolSize = words.length;
    this.items = words.map(word => {
      const len = normalizeReading(word.reading).length;
      // 短めワード（〜4文字）を最優先、5〜6文字を次点、長めワードも低確率で混ぜる
      const weight = len <= 4 ? 6 : len <= 6 ? 3 : len <= 8 ? 1.2 : 0.4;
      return { word, id: word.id!, weight };
    });
  }

  next(): Pick {
    const cooldown = Math.min(8, Math.max(0, this.items.length - 1));
    const recentSet = new Set(this.recent.slice(-cooldown));
    const eligible = this.items.filter(item => !recentSet.has(item.id));
    const pool = eligible.length > 0 ? eligible : this.items;

    let totalWeight = 0;
    for (const item of pool) totalWeight += item.weight;

    let r = this.random() * totalWeight;
    let chosen = pool[pool.length - 1];
    for (const item of pool) {
      r -= item.weight;
      if (r <= 0) {
        chosen = item;
        break;
      }
    }

    this.recent.push(chosen.id);
    if (this.recent.length > 12) this.recent.shift();

    return {
      word: chosen.word,
      id: chosen.id,
      role: 'ordinary',
      target: null,
      prob: totalWeight > 0 ? chosen.weight / totalWeight : 1 / Math.max(1, this.poolSize),
    };
  }
}
