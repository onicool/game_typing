export interface RankTier {
  grade: string;
  title: string;
  minRating: number;
  accent: 'muted' | 'ink' | 'jade' | 'vermilion' | 'gold';
}

export const RANK_TIERS: readonly RankTier[] = [
  { grade: 'E',   title: '入門',         minRating: 0,   accent: 'muted' },
  { grade: 'D',   title: '見習い',       minRating: 70,  accent: 'muted' },
  { grade: 'C-',  title: '五級',         minRating: 100, accent: 'ink' },
  { grade: 'C',   title: '四級',         minRating: 130, accent: 'ink' },
  { grade: 'C+',  title: '三級',         minRating: 160, accent: 'ink' },
  { grade: 'B-',  title: '二級',         minRating: 190, accent: 'jade' },
  { grade: 'B',   title: '一級',         minRating: 220, accent: 'jade' },
  { grade: 'B+',  title: '初段',         minRating: 250, accent: 'jade' },
  { grade: 'A-',  title: '二段',         minRating: 280, accent: 'vermilion' },
  { grade: 'A',   title: '三段',         minRating: 310, accent: 'vermilion' },
  { grade: 'A+',  title: '四段',         minRating: 345, accent: 'vermilion' },
  { grade: 'S',   title: '五段',         minRating: 380, accent: 'gold' },
  { grade: 'S+',  title: '六段',         minRating: 420, accent: 'gold' },
  { grade: 'SS',  title: '七段・免許皆伝', minRating: 460, accent: 'gold' },
  { grade: 'SSS', title: '達人',         minRating: 510, accent: 'gold' },
  { grade: '極',  title: '快打・極',     minRating: 570, accent: 'gold' },
];

export interface RankEvaluation {
  rating: number;
  grade: string;
  title: string;
  tierIndex: number;
  nextGrade: string | null;
  nextTitle: string | null;
  pointsToNext: number;
  progressInTier: number; // 0..1
  accent: RankTier['accent'];
}

/**
 * Effective rating rewards both speed (KPM = keysPerSec * 60) and accuracy^2,
 * ensuring sloppy mashing cannot inflate rank over clean, controlled speed.
 */
export function effectiveRating(keysPerSec: number, accuracy: number): number {
  const kps = Number.isFinite(keysPerSec) ? Math.max(0, keysPerSec) : 0;
  const acc = Number.isFinite(accuracy) ? Math.max(0, Math.min(1, accuracy)) : 0;
  return Math.round(kps * 60 * acc * acc);
}

export function evaluateRank(keysPerSec: number, accuracy: number): RankEvaluation {
  const rating = effectiveRating(keysPerSec, accuracy);
  let tierIndex = 0;
  for (let i = RANK_TIERS.length - 1; i >= 0; i--) {
    if (rating >= RANK_TIERS[i].minRating) {
      tierIndex = i;
      break;
    }
  }
  const current = RANK_TIERS[tierIndex];
  const next = RANK_TIERS[tierIndex + 1] ?? null;
  const pointsToNext = next ? Math.max(0, next.minRating - rating) : 0;
  const span = next ? Math.max(1, next.minRating - current.minRating) : 1;
  const progressInTier = next ? Math.max(0, Math.min(1, (rating - current.minRating) / span)) : 1;

  return {
    rating,
    grade: current.grade,
    title: current.title,
    tierIndex,
    nextGrade: next?.grade ?? null,
    nextTitle: next?.title ?? null,
    pointsToNext,
    progressInTier,
    accent: current.accent,
  };
}
