/** Shared cross-module interface contracts for KAIDA (Phase 0). */

export type {
  FxAccent,
  FxEvent,
  FxLevel,
  FxTheme,
  ThemeName,
} from '../fx/canvas-fx';

import type { FxTheme } from '../fx/canvas-fx';

/** Canonical theme identifier across appearance, canvas FX, and theme catalog. */
export type ThemeId = FxTheme;

/** Per-sample telemetry point recorded during a typing run for sparklines & timeline analysis. */
export interface RunTimelineSample {
  /** Elapsed time from run start in milliseconds. */
  elapsedMs: number;
  /** Typing speed at this sample in keys per second. */
  keysPerSec: number;
  /** Accuracy ratio in [0, 1]. */
  accuracy: number;
  /** Active combo chain count at this sample. */
  chain: number;
  /** Whether FEVER mode is active at this sample. */
  fever: boolean;
}

/** Metric tracked by daily mission definitions. */
export type MissionMetric =
  | 'sessions'
  | 'words'
  | 'keys'
  | 'cleanWords'
  | 'maxChain'
  | 'accuracy';

/** Daily mission definition contract. */
export interface MissionDef {
  id: string;
  title: string;
  description: string;
  metric: MissionMetric;
  target: number;
  badge: string;
}

/** Supported vocabulary pack domains (aligned with src/content/wordpacks/*.json). */
export type WordDomain = 'law' | 'ai' | 'security' | 'culture' | 'english';

/** Vocabulary entry contract (aligned with docs/improvement-plan-v2.md and wordpacks JSON). */
export interface WordEntry {
  id: string;
  word: string;
  reading?: string;
  romaji?: string;
  meaning: string;
  example?: string;
  exampleEn?: string;
  domain: WordDomain;
  level: 1 | 2 | 3;
}

/** Vocabulary pack container loaded from src/content/wordpacks/<domain>.json. */
export interface WordPack {
  domain: WordDomain;
  title: string;
  entries: WordEntry[];
}
