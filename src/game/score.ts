export type Rank = 'S' | 'A' | 'B' | 'C';
export type FeverTier = 0 | 1 | 2 | 3 | 4;

export interface ScoreState {
  score: number;
  kanaCombo: number;
  cleanWords: number;
  wordMissed: boolean;
}

export const emptyScore = (): ScoreState => ({ score: 0, kanaCombo: 0, cleanWords: 0, wordMissed: false });
export const comboTier = (chain: number): number => chain >= 50 ? 3 : chain >= 30 ? 2 : chain >= 10 ? 1 : 0;
const kanaPoints = (combo: number) => [10, 12, 15, 20][comboTier(combo)];

/** Apply each committed kana separately, including multi-kana units. No key-count bonus. */
export function scoreInput(state: ScoreState, kana: number, accepted: boolean, wordDone: boolean): ScoreState {
  if (!accepted) return { ...state, kanaCombo: 0, wordMissed: true };
  let { score, kanaCombo, cleanWords } = state;
  for (let i = 0; i < kana; i++) score += kanaPoints(++kanaCombo);
  if (wordDone) {
    score += 100;
    if (!state.wordMissed) { score += 50; cleanWords++; }
  }
  return { score, kanaCombo, cleanWords, wordMissed: wordDone ? false : state.wordMissed };
}

export function routeRank(completed: boolean, accuracy: number, cleanWords: number, words: number): Rank | null {
  if (!completed) return null;
  if (accuracy >= .98 && words > 0 && cleanWords / words >= .8) return 'S';
  return accuracy >= .95 ? 'A' : 'B';
}

export function chapterRank(victory: boolean, accuracy: number, parries: number, resolved: number, resets: number): Rank | null {
  if (!victory) return null;
  if (resets >= 2) return 'C';
  if (resets === 1) return 'B';
  if (accuracy >= .97 && resolved >= 3 && parries / resolved >= .8) return 'S';
  return accuracy >= .94 && (resolved === 0 || parries / resolved >= .6) ? 'A' : 'B';
}

export function routeStars(completed: boolean, accuracy: number, cleanWords: number, words: number): [boolean, boolean, boolean] {
  return [completed, completed && accuracy >= .95, completed && words > 0 && cleanWords / words >= .8];
}

// ---- KAIDA Arcade Scoring & Combo Helpers --------------------------------

export const COMBO_MILESTONES = [15, 30, 50, 75, 100, 150, 200, 300, 500] as const;

export function feverTier(chain: number, feverActive: boolean): FeverTier {
  if (feverActive) return 4;
  if (chain >= 100) return 3;
  if (chain >= 60) return 2;
  if (chain >= 30) return 1;
  return 0;
}

export function comboMultiplier(chain: number, feverActive: boolean): number {
  const base = chain >= 100 ? 2.5 : chain >= 60 ? 2.0 : chain >= 30 ? 1.5 : chain >= 15 ? 1.25 : 1.0;
  return feverActive ? base + 0.5 : base;
}

export function comboLabel(chain: number, feverActive: boolean): string {
  if (feverActive) return 'FEVER';
  if (chain >= 100) return 'ZONE';
  if (chain >= 60) return 'BLAZE';
  if (chain >= 30) return 'RUSH';
  if (chain >= 15) return 'FLOW';
  return '';
}

export function keyScorePoints(chain: number, critical: boolean, feverActive: boolean): number {
  const mult = comboMultiplier(chain, feverActive);
  const base = critical ? 22 : 12;
  return Math.round(base * mult);
}

export function wordClearBonus(kanaLen: number, clean: boolean, chain: number, feverActive: boolean): number {
  const mult = comboMultiplier(chain, feverActive);
  const base = 40 + kanaLen * 14 + (clean ? 60 + kanaLen * 8 : 0);
  return Math.round(base * mult);
}

export function rushTimeExtendMs(kanaLen: number, clean: boolean, milestone: number | null): number {
  const wordGain = clean ? Math.min(2800, 1100 + kanaLen * 140) : 400;
  const milestoneGain = milestone !== null ? 2000 : 0;
  return wordGain + milestoneGain;
}
