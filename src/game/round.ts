import { TypingSession, normalizeReading } from '../engine/romaji';
import type { Dictionary, Word } from '../content/words';
import { BenchmarkSource, targetsInWord, type Pick } from '../stats/select';
import { loadBaselines, type Baselines } from '../stats/baselines';
import { evaluateRank } from './rank';
import { COMBO_MILESTONES, keyScorePoints, rushTimeExtendMs, wordClearBonus } from './score';

export interface WordSource { next(): Pick }
export type RoundMode = 'benchmark' | 'patch' | 'passage' | 'journey' | 'rush' | 'precision' | 'drill';

export interface RoundOptions {
  mode?: RoundMode;
  /** Finite word target for journey / precision / drill. */
  wordLimit?: number;
  /** Time budget in ms for timed modes (benchmark / patch / rush). */
  durationMs?: number;
  /** Maximum remaining clock cap in rush mode (default 45s). */
  maxRushMs?: number;
  /** Lives for precision mode (default 3; 1 for sudden death). */
  maxLives?: number;
  source?: WordSource;
  baselines?: Baselines;
  seed?: number;
}

export const ROUND_MS = 60_000;
export const RUSH_INITIAL_MS = 30_000;
export const RUSH_MAX_MS = 45_000;
export const LAYERS_PER_FIREWALL = 5;

export interface WordRecord {
  word: Word;
  kana: number;
  keys: number;
  misses: number;
  elapsedMs: number;
  clean: boolean;
  target: string | null;
}

export interface KeyLog {
  t: number;
  /** Key as pressed; letters are lowercased for kana dictionaries (case does not matter there). */
  key: string;
  code: string;
  correct: boolean;
  expected: string[];
  prevKey: string | null;
  dt: number; // ms since previous accepted key (NaN for the very first)
  wordStart: boolean;
  afterMiss: boolean;
  /** For misses: the key eventually accepted at that position. */
  intended: string | null;
  wordId?: string;
  role?: 'ordinary' | 'weak' | 'probe';
  target?: string | null;
  afterPause?: boolean;
  prob?: number;
}

export interface KeyOutcome {
  /** The key arrived after the round ended and was ignored. */
  late: boolean;
  accepted: boolean;
  critical: boolean;
  criticalGainMs: number;
  wordDone: boolean;
  firewallDone: boolean;
  stageChanged: boolean;
  wordClean: boolean;
  pointsDelta: number;
  timeExtendMs: number;
  comboMilestone: number | null;
  feverActivated: boolean;
  lifeLost: boolean;
  completedWord: WordRecord | null;
}

export interface RoundResult {
  kanaPerSec: number;
  keysPerSec: number;
  keysPerMin: number;
  accuracy: number;
  misses: number;
  maxChain: number;
  layers: number;
  firewalls: number;
  score: number;
  cleanWords: number;
  wordsDone: number;
  criticals: number;
  wave: number;
  timeExtendedMs: number;
  rating: number;
  grade: string;
  title: string;
  outcome: 'playing' | 'finished' | 'cleared' | 'failed';
  wordHistory: WordRecord[];
  missedWords: Word[];
  slowBigram: { pair: string; excessMs: number; count: number } | null;
  missedKey: { key: string; count: number } | null;
}

const isTiming = (dt: number) => Number.isFinite(dt) && dt > 0;
const isUntimedMode = (mode: RoundMode) =>
  mode === 'passage' || mode === 'journey' || mode === 'precision' || mode === 'drill';

const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export class Round {
  readonly mode: RoundMode;
  readonly wordLimit: number;
  readonly durationMs: number;
  readonly maxRushMs: number;
  readonly maxLives: number;
  readonly seed: number;
  readonly log: KeyLog[] = [];
  startT: number | null = null;
  endT: number | null = null;

  word!: Word;
  session!: TypingSession;
  nextWord!: Word;
  followingWord!: Word;

  chain = 0;
  maxChain = 0;
  stage = 0;
  trace = 0;
  layer = 0;
  layersTotal = 0;
  firewalls = 0;
  wordsDone = 0;
  kanaDone = 0;
  misses = 0;
  correct = 0;

  score = 0;
  cleanWords = 0;
  criticals = 0;
  feverGauge = 0;
  feverActive = false;
  lives: number;
  wave = 1;
  timeExtendedMs = 0;
  rushBonusMs = 0;
  outcome: 'playing' | 'finished' | 'cleared' | 'failed' = 'playing';
  readonly wordHistory: WordRecord[] = [];

  private readonly source: WordSource;
  private readonly baselines: Baselines;
  private pick: Pick;
  get currentPick(): Pick { return this.pick; }
  private nextPick: Pick;
  private followingPick: Pick;
  private pausedAt: number | null = null;
  private pausedMs = 0;
  private wasInterrupted = false;
  private afterPausePending = false;
  private lastAcceptT: number | null = null;
  private lastKey: string | null = null;
  private missedSinceAccept = false;
  private wordStartPending = true;
  private intervals: number[] = [];
  private bigramMean = new Map<string, { n: number; logSum: number }>();
  private keysSinceStageUp = 0;
  private recentCorrect: boolean[] = [];
  private pendingMisses = 0;
  private missByKey = new Map<string, number>();
  private pendingMissLogs: KeyLog[] = [];
  private belowTarget = 0;
  private bestMedian = Infinity;
  private readonly foldCase: boolean;

  private wordKeys = 0;
  private wordMisses = 0;
  private wordStartElapsed = 0;
  private idleSec = 0;

  constructor(dict: Dictionary, private prefs: Record<string, string>, opts: RoundOptions = {}) {
    this.mode = opts.mode ?? 'benchmark';
    const finiteLimit = this.mode === 'journey' || this.mode === 'precision' || this.mode === 'drill';
    const defaultLimit = this.mode === 'journey' ? 5 : 20;
    this.wordLimit = finiteLimit ? (opts.wordLimit ?? defaultLimit) : Infinity;
    if (finiteLimit && (!Number.isInteger(this.wordLimit) || this.wordLimit < 1)) {
      throw new Error(`${this.mode} needs a positive finite word limit`);
    }
    this.durationMs = opts.durationMs ?? (this.mode === 'rush' ? RUSH_INITIAL_MS : ROUND_MS);
    this.maxRushMs = opts.maxRushMs ?? RUSH_MAX_MS;
    this.maxLives = this.mode === 'precision' ? Math.max(1, Math.floor(opts.maxLives ?? 3)) : Infinity;
    this.lives = this.maxLives;

    const sourceSeed = opts.source && 'seed' in opts.source && typeof opts.source.seed === 'number' ? opts.source.seed : undefined;
    this.seed = (opts.seed ?? sourceSeed ?? Math.floor(Math.random() * 2 ** 32)) >>> 0;
    this.source = opts.source ?? new BenchmarkSource(dict, this.seed);
    this.baselines = new Map([...(opts.baselines ?? loadBaselines(dict))].map(([pair, value]) => [pair, { ...value }]));
    this.foldCase = dict.id.startsWith('jp');
    this.pick = this.source.next();
    this.nextPick = this.source.next();
    this.followingPick = this.source.next();
    this.word = this.pick.word;
    this.nextWord = this.nextPick.word;
    this.followingWord = this.followingPick.word;
    this.session = new TypingSession(this.word.reading, { prefs });
  }

  get started() { return this.startT !== null; }
  get finished() { return this.endT !== null; }
  get paused() { return this.pausedAt !== null; }
  get interrupted() { return this.wasInterrupted; }

  pause(t: number): void {
    if (this.paused || this.finished) return;
    this.checkDeadline(t);
    if (this.finished) return;
    this.pausedAt = t;
    if (this.started) this.wasInterrupted = true;
  }

  resume(t: number): void {
    if (this.pausedAt === null) return;
    if (this.started) this.pausedMs += Math.max(0, t - this.pausedAt);
    this.pausedAt = null;
    this.afterPausePending = true;
  }

  elapsedMs(now: number): number {
    if (this.startT === null) return 0;
    return Math.max(0, (this.endT ?? this.pausedAt ?? now) - this.startT - this.pausedMs);
  }

  private totalBudgetMs(): number {
    return this.durationMs + this.rushBonusMs;
  }

  private checkDeadline(now: number): void {
    if (isUntimedMode(this.mode)) return;
    const budget = this.totalBudgetMs();
    if (!this.paused && this.started && !this.finished && this.elapsedMs(now) >= budget) {
      this.endT = this.startT! + this.pausedMs + budget;
      this.outcome = 'finished';
    }
  }

  remainingMs(now: number) {
    if (isUntimedMode(this.mode)) return Infinity;
    return Math.max(0, this.totalBudgetMs() - this.elapsedMs(now));
  }

  /** Explicit finish; pass force=true when ending an active timed mode via pause menu. */
  finish(t: number, force = false): void {
    if (this.finished) return;
    const allowedDefault = this.mode === 'patch' || (isUntimedMode(this.mode) && this.started);
    if (allowedDefault || (force && this.started)) {
      this.endT = this.pausedAt ?? t;
      this.outcome = 'finished';
    }
  }

  accuracy(): number { return this.correct + this.misses ? this.correct / (this.correct + this.misses) : 1; }

  totalKana() {
    return this.kanaDone + (isUntimedMode(this.mode) && this.session.complete ? 0 : this.session.kanaDone);
  }

  /** Integrity of the current firewall, 1 = intact. */
  integrity() {
    const len = normalizeReading(this.word.reading).length || 1;
    const partial = Math.min(1, this.session.kanaDone / len);
    return Math.max(0, 1 - (this.layer + partial) / LAYERS_PER_FIREWALL);
  }

  tick(now: number, dt: number) {
    if (this.paused || this.finished) return;
    this.trace = Math.max(0, this.trace - dt * 1.5);
    this.checkDeadline(now);
    if (!this.started || this.finished) return;

    if (this.feverActive) {
      this.feverGauge = Math.max(0, this.feverGauge - dt * 8.5);
      if (this.feverGauge === 0) this.feverActive = false;
    } else {
      this.idleSec += dt;
      if (this.idleSec > 1.5 && this.feverGauge > 0) {
        this.feverGauge = Math.max(0, this.feverGauge - dt * 4);
      }
    }
  }

  input(rawKey: string, t: number, code = ''): KeyOutcome {
    const out: KeyOutcome = {
      late: false, accepted: false, critical: false, criticalGainMs: 0,
      wordDone: false, firewallDone: false, stageChanged: false,
      wordClean: false, pointsDelta: 0, timeExtendMs: 0, comboMilestone: null,
      feverActivated: false, lifeLost: false, completedWord: null,
    };
    this.checkDeadline(t);
    if (this.finished) {
      out.late = true;
      return out;
    }
    if (this.paused) return out;
    if (this.startT === null) {
      this.startT = t;
      this.wordStartElapsed = 0;
    }
    this.idleSec = 0;

    const key = this.foldCase ? rawKey.toLowerCase() : rawKey;
    const res = this.session.input(rawKey);
    const dt = this.lastAcceptT === null || this.afterPausePending ? NaN : t - this.lastAcceptT;
    const entry: KeyLog = {
      t, key, code, correct: res.accepted, expected: res.expected, prevKey: this.lastKey,
      dt, wordStart: this.wordStartPending, afterMiss: this.missedSinceAccept, intended: null,
      afterPause: this.afterPausePending,
      wordId: this.pick.id, role: this.pick.role, target: this.pick.target, prob: this.pick.prob,
    };
    this.log.push(entry);
    this.recentCorrect.push(res.accepted);
    if (this.recentCorrect.length > 30) this.recentCorrect.shift();

    if (!res.accepted) {
      this.misses++;
      this.wordMisses++;
      this.chain = 0;
      this.missedSinceAccept = true;
      this.pendingMisses++;
      this.pendingMissLogs.push(entry);
      this.trace = Math.min(100, this.trace + 6);
      this.feverGauge = Math.max(0, this.feverGauge - (this.feverActive ? 4 : 8));
      if (this.feverGauge === 0) this.feverActive = false;
      if (this.stage > 0) {
        this.stage--;
        out.stageChanged = true;
      }
      this.keysSinceStageUp = 0;
      if (this.mode === 'precision') {
        this.lives = Math.max(0, this.lives - 1);
        out.lifeLost = true;
        if (this.lives === 0) {
          this.endT = t;
          this.outcome = 'failed';
        }
      }
      return out;
    }

    out.accepted = true;
    if (this.pendingMisses) {
      this.missByKey.set(key, (this.missByKey.get(key) ?? 0) + this.pendingMisses);
      for (const m of this.pendingMissLogs) m.intended = key;
      this.pendingMissLogs = [];
      this.pendingMisses = 0;
    }
    this.correct++;
    this.wordKeys++;
    this.chain++;
    this.maxChain = Math.max(this.maxChain, this.chain);

    for (const m of COMBO_MILESTONES) {
      if (this.chain === m) {
        out.comboMilestone = m;
        break;
      }
    }

    const clean = !this.wordStartPending && !this.missedSinceAccept && !this.afterPausePending && isTiming(dt);
    if (clean) {
      const base = this.baseline(this.lastKey!, key);
      const personal = this.baselines.get(`${this.lastKey}${key}`);
      const ready = personal ? personal.n >= 8 : this.intervals.length >= 10;
      if (ready && Number.isFinite(base) && dt < base * (personal ? 0.7 : 0.68)) {
        out.critical = true;
        out.criticalGainMs = base - dt;
        this.criticals++;
      }
      this.intervals.push(dt);
      if (this.intervals.length > 40) this.intervals.shift();
      if (this.intervals.length >= 20) this.bestMedian = Math.min(this.bestMedian, median(this.intervals));
      const k = `${this.lastKey}${key}`;
      const b = this.bigramMean.get(k) ?? { n: 0, logSum: 0 };
      b.n++;
      b.logSum += Math.log(dt);
      this.bigramMean.set(k, b);
      out.stageChanged = this.updateStage();
    }

    if (!this.feverActive) {
      this.feverGauge = Math.min(100, this.feverGauge + (out.critical ? 4.0 : 2.2));
      if (this.feverGauge >= 100) {
        this.feverActive = true;
        out.feverActivated = true;
      }
    } else if (out.critical) {
      this.feverGauge = Math.min(100, this.feverGauge + 0.8);
    }

    const keyPts = keyScorePoints(this.chain, out.critical, this.feverActive);
    this.score += keyPts;
    out.pointsDelta += keyPts;

    this.lastAcceptT = t;
    this.lastKey = key;
    this.missedSinceAccept = false;
    this.afterPausePending = false;
    this.wordStartPending = false;

    if (res.completed) {
      out.wordDone = true;
      const wordKana = normalizeReading(this.word.reading).length;
      const wordClean = this.wordMisses === 0;
      out.wordClean = wordClean;
      if (wordClean) this.cleanWords++;

      const currentElapsed = this.elapsedMs(t);
      const wordElapsed = Math.max(0, currentElapsed - this.wordStartElapsed);
      const record: WordRecord = {
        word: this.word,
        kana: wordKana,
        keys: this.wordKeys,
        misses: this.wordMisses,
        elapsedMs: wordElapsed,
        clean: wordClean,
        target: this.pick.target,
      };
      this.wordHistory.push(record);
      out.completedWord = record;

      const wordPts = wordClearBonus(wordKana, wordClean, this.chain, this.feverActive);
      this.score += wordPts;
      out.pointsDelta += wordPts;

      if (!this.feverActive && wordClean) {
        this.feverGauge = Math.min(100, this.feverGauge + 5);
        if (this.feverGauge >= 100) {
          this.feverActive = true;
          out.feverActivated = true;
        }
      }

      this.wordsDone++;
      this.kanaDone += wordKana;
      for (const u of this.session.committed) this.prefs[u.kana] = u.romaji;
      this.layer++;
      this.layersTotal++;
      if (this.layer >= LAYERS_PER_FIREWALL) {
        this.layer = 0;
        this.firewalls++;
        out.firewallDone = true;
      }

      if (this.mode === 'rush') {
        const rawExtend = rushTimeExtendMs(wordKana, wordClean, out.comboMilestone);
        const remBefore = Math.max(0, this.totalBudgetMs() - currentElapsed);
        const extend = Math.max(0, Math.min(rawExtend, this.maxRushMs - remBefore));
        this.rushBonusMs += extend;
        this.timeExtendedMs += extend;
        out.timeExtendMs = extend;
        this.wave = 1 + Math.floor(this.wordsDone / 5);
      }

      this.wordKeys = 0;
      this.wordMisses = 0;
      this.wordStartElapsed = currentElapsed;

      if (this.mode === 'passage' || (!isFinite(this.wordLimit) ? false : this.wordsDone >= this.wordLimit)) {
        this.endT = t;
        this.outcome = 'cleared';
        return out;
      }

      this.pick = this.nextPick;
      if (this.pick.target && !targetsInWord(this.pick.word.reading, this.prefs).includes(this.pick.target)) {
        this.pick = { ...this.pick, role: this.pick.role === 'probe' ? 'probe' : 'ordinary', target: null };
      }
      this.nextPick = this.followingPick;
      this.followingPick = this.source.next();
      this.word = this.pick.word;
      this.nextWord = this.nextPick.word;
      this.followingWord = this.followingPick.word;
      this.session = new TypingSession(this.word.reading, { prefs: this.prefs });
      this.wordStartPending = true;
      this.lastKey = null;
    }
    return out;
  }

  private baseline(prev: string, key: string) {
    const personal = this.baselines.get(`${prev}${key}`);
    if (personal) return Math.exp(personal.meanLog);
    const b = this.bigramMean.get(`${prev}${key}`);
    if (b && b.n >= 3) return Math.exp(b.logSum / b.n);
    return median(this.intervals);
  }

  private updateStage(): boolean {
    this.keysSinceStageUp++;
    const n = 16;
    const recent = this.log.filter((e) => e.correct && !e.wordStart && !e.afterMiss && !e.afterPause && isTiming(e.dt)).slice(-n);
    if (recent.length < n) return false;
    const res = recent.map((e) => Math.log(e.dt) - Math.log(this.baseline(e.prevKey ?? '', e.key)));
    const mean = res.reduce((a, b) => a + b, 0) / res.length;
    const sd = Math.sqrt(res.reduce((a, b) => a + (b - mean) ** 2, 0) / res.length);
    const acc = this.recentCorrect.filter(Boolean).length / this.recentCorrect.length;
    const personalResiduals = recent.flatMap(e => {
      const base = this.baselines.get(`${e.prevKey}${e.key}`);
      return base ? [Math.log(e.dt) - base.meanLog] : [];
    });
    const notSlow = this.baselines.size
      ? personalResiduals.length > 0 && personalResiduals.reduce((a, b) => a + b, 0) / personalResiduals.length <= 0.05
      : Number.isFinite(this.bestMedian) && median(recent.map((e) => e.dt)) <= this.bestMedian * 1.2;
    let target = 0;
    if (acc >= 0.93 && notSlow) target = sd < 0.22 ? 3 : sd < 0.3 ? 2 : sd < 0.4 ? 1 : 0;
    target = Math.min(target, this.chain >= 60 ? 3 : this.chain >= 30 ? 2 : this.chain >= 12 ? 1 : 0);
    this.belowTarget = target < this.stage ? this.belowTarget + 1 : 0;
    if (target > this.stage && this.keysSinceStageUp >= 8) {
      this.stage++;
      this.keysSinceStageUp = 0;
      return true;
    }
    if (this.belowTarget >= 6) {
      this.stage--;
      this.belowTarget = 0;
      return true;
    }
    return false;
  }

  result(): RoundResult {
    const duration = this.elapsedMs(performance.now());
    const budget = this.totalBudgetMs();
    const elapsed = (isUntimedMode(this.mode) ? duration : Math.min(budget, duration)) / 1000 || 1;
    const clean = this.log.filter((e) => e.correct && !e.wordStart && !e.afterMiss && !e.afterPause && isTiming(e.dt) && e.dt < 2000);
    const overall = median(clean.map((e) => e.dt));
    const groups = new Map<string, number[]>();
    for (const e of clean) {
      const k = `${e.prevKey}→${e.key}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(e.dt);
    }
    let slow: RoundResult['slowBigram'] = null;
    let worst = 0;
    for (const [pair, xs] of groups) {
      if (xs.length < 4) continue;
      const excess = median(xs) - overall;
      const impact = excess * xs.length;
      if (excess > 15 && impact > worst) {
        worst = impact;
        slow = { pair, excessMs: excess, count: xs.length };
      }
    }
    let missedKey: RoundResult['missedKey'] = null;
    for (const [key, count] of this.missByKey) if (count >= 3 && (!missedKey || count > missedKey.count)) missedKey = { key, count };

    const keysPerSec = this.correct / elapsed;
    const accuracy = this.accuracy();
    const rank = evaluateRank(keysPerSec, accuracy);

    const seenMissed = new Set<string>();
    const missedWords: Word[] = [];
    for (const rec of this.wordHistory) {
      if (rec.misses > 0 && !seenMissed.has(rec.word.display)) {
        seenMissed.add(rec.word.display);
        missedWords.push(rec.word);
      }
    }
    if (this.wordMisses > 0 && !this.session.complete && !seenMissed.has(this.word.display)) {
      missedWords.push(this.word);
    }

    return {
      kanaPerSec: this.totalKana() / elapsed,
      keysPerSec,
      keysPerMin: keysPerSec * 60,
      accuracy,
      misses: this.misses,
      maxChain: this.maxChain,
      layers: this.layersTotal,
      firewalls: this.firewalls,
      score: this.score,
      cleanWords: this.cleanWords,
      wordsDone: this.wordsDone,
      criticals: this.criticals,
      wave: this.wave,
      timeExtendedMs: this.timeExtendedMs,
      rating: rank.rating,
      grade: rank.grade,
      title: rank.title,
      outcome: this.outcome,
      wordHistory: [...this.wordHistory],
      missedWords,
      slowBigram: slow,
      missedKey,
    };
  }
}
