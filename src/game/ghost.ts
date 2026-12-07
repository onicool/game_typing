/** Ghost pacing & speed meter calculations for live play HUD (T7). */

export type GhostPaceStatus = 'ahead' | 'even' | 'behind';

export interface GhostPaceSnapshot {
  /** Whether a valid personal-best target is active. */
  active: boolean;
  /** Expected ghost score at the current elapsed time. */
  ghostScore: number;
  /** Current score minus expected ghost score. */
  deltaScore: number;
  /** Player progress in [0, 100] relative to PB target score. */
  playerPct: number;
  /** Ghost progress in [0, 100] relative to total duration. */
  ghostPct: number;
  /** Lead/lag state for styling. */
  status: GhostPaceStatus;
}

export interface SpeedMeterSnapshot {
  kps: number;
  wpm: number;
  /** Normalized meter fill ratio in [0, 1] (saturates at 10 KPS / 120 WPM). */
  ratio: number;
}

export function evaluateGhostPace(params: {
  previousBestScore: number | null;
  currentScore: number;
  elapsedMs: number;
  totalDurationMs: number;
  started: boolean;
}): GhostPaceSnapshot {
  const { previousBestScore, currentScore, elapsedMs, totalDurationMs, started } = params;
  if (!previousBestScore || previousBestScore <= 0 || !started || !Number.isFinite(totalDurationMs) || totalDurationMs <= 0) {
    return {
      active: false,
      ghostScore: 0,
      deltaScore: 0,
      playerPct: 0,
      ghostPct: 0,
      status: 'even',
    };
  }

  const timeProgress = Math.max(0, Math.min(1, elapsedMs / totalDurationMs));
  const ghostScore = Math.round(previousBestScore * timeProgress);
  const deltaScore = currentScore - ghostScore;
  const playerPct = Math.max(0, Math.min(100, (currentScore / previousBestScore) * 100));
  const ghostPct = timeProgress * 100;
  const status: GhostPaceStatus = deltaScore > 15 ? 'ahead' : deltaScore < -15 ? 'behind' : 'even';

  return {
    active: true,
    ghostScore,
    deltaScore,
    playerPct,
    ghostPct,
    status,
  };
}

export function computeSpeedMetrics(correctKeys: number, elapsedMs: number, started: boolean): SpeedMeterSnapshot {
  const elapsedSec = elapsedMs / 1000;
  if (!started || elapsedSec <= 0.25 || correctKeys <= 0) {
    return { kps: 0, wpm: 0, ratio: 0 };
  }
  const kps = correctKeys / elapsedSec;
  // Standard 5 keystrokes per word
  const wpm = (kps * 60) / 5;
  const ratio = Math.max(0, Math.min(1, kps / 10));
  return { kps, wpm, ratio };
}
