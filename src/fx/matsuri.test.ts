import { describe, expect, it, vi } from 'vitest';
import { DICTIONARIES } from '../content/words';
import { normalizeReading } from '../engine/romaji';
import { keyScorePoints } from '../game/score';
import {
  COMBO_LADDER_SEMITONES,
  getComboPitchLadderStep,
  getComboPitchRatio,
  MATSURI_COMBO_LADDER_SEMITONES,
} from './audio';
import { ProceduralBgm } from './bgm';
import { CanvasFx } from './canvas-fx';
import {
  evaluateMatsuriScore,
  isMatsuriSmallExplosion,
  MATSURI_TIER_THRESHOLDS,
  matsuriComboAfterMiss,
  matsuriComboMultiplier,
  matsuriHueRotationDeg,
  matsuriKeyScorePoints,
  matsuriWordClearBonus,
  MatsuriScoreTracker,
  MatsuriWordSource,
} from './matsuri';

describe('T12 Matsuri mode scoring, penalty, tiers & word selection', () => {
  it('applies higher combo-weighted keystroke scoring than standard mode', () => {
    expect(matsuriComboMultiplier(0)).toBe(1.5);
    expect(matsuriComboMultiplier(10)).toBe(2.0);
    expect(matsuriComboMultiplier(30)).toBe(2.75);
    expect(matsuriComboMultiplier(60)).toBe(3.5);
    expect(matsuriComboMultiplier(100)).toBe(4.5);
    expect(matsuriComboMultiplier(150)).toBe(5.5);

    // Keystroke * combo weight is strictly larger than standard keyScorePoints
    for (const chain of [5, 20, 50, 100, 160]) {
      expect(matsuriKeyScorePoints(chain, false)).toBeGreaterThan(keyScorePoints(chain, false, true));
      expect(matsuriKeyScorePoints(chain, true)).toBeGreaterThan(matsuriKeyScorePoints(chain, false));
    }

    expect(matsuriWordClearBonus(4, true, 60)).toBeGreaterThan(matsuriWordClearBonus(4, false, 60));
  });

  it('reduces miss penalty by keeping partial combo instead of full reset', () => {
    expect(matsuriComboAfterMiss(0)).toBe(0);
    expect(matsuriComboAfterMiss(2)).toBe(0);
    expect(matsuriComboAfterMiss(10)).toBe(7);
    expect(matsuriComboAfterMiss(30)).toBe(21);
    expect(matsuriComboAfterMiss(100)).toBe(70);

    const tracker = new MatsuriScoreTracker();
    for (let i = 0; i < 20; i++) tracker.onHit(false);
    expect(tracker.chain).toBe(20);
    expect(tracker.maxChain).toBe(20);
    const scoreBeforeMiss = tracker.score;

    const miss = tracker.onMiss();
    expect(miss.chainBefore).toBe(20);
    expect(miss.chainAfter).toBe(14);
    expect(tracker.chain).toBe(14);
    expect(tracker.score).toBe(scoreBeforeMiss);
    expect(tracker.misses).toBe(1);
  });

  it('triggers small explosions every 10 combos and rotates hue smoothly', () => {
    expect(isMatsuriSmallExplosion(0)).toBe(false);
    expect(isMatsuriSmallExplosion(9)).toBe(false);
    expect(isMatsuriSmallExplosion(10)).toBe(true);
    expect(isMatsuriSmallExplosion(20)).toBe(true);
    expect(isMatsuriSmallExplosion(50)).toBe(true);

    expect(matsuriHueRotationDeg(0)).toBe(0);
    expect(matsuriHueRotationDeg(10)).toBe(60);
    expect(matsuriHueRotationDeg(60)).toBe(0);
    expect(matsuriHueRotationDeg(75)).toBe(90);

    const tracker = new MatsuriScoreTracker();
    const explodedAt: number[] = [];
    for (let i = 0; i < 25; i++) {
      const hit = tracker.onHit(i % 7 === 0);
      if (hit.smallExplosion) explodedAt.push(hit.chain);
    }
    expect(explodedAt).toEqual([10, 20]);
  });

  it('evaluates score tiers accurately (屋台級 / 神輿級 / 大花火級)', () => {
    const yatai = evaluateMatsuriScore(0);
    expect(yatai.tier).toBe('yatai');
    expect(yatai.label).toBe('屋台級');
    expect(yatai.nextLabel).toBe('神輿級');
    expect(yatai.pointsToNext).toBe(MATSURI_TIER_THRESHOLDS.mikoshi);

    const yataiEdge = evaluateMatsuriScore(MATSURI_TIER_THRESHOLDS.mikoshi - 1);
    expect(yataiEdge.tier).toBe('yatai');
    expect(yataiEdge.pointsToNext).toBe(1);

    const mikoshi = evaluateMatsuriScore(MATSURI_TIER_THRESHOLDS.mikoshi);
    expect(mikoshi.tier).toBe('mikoshi');
    expect(mikoshi.label).toBe('神輿級');
    expect(mikoshi.nextLabel).toBe('大花火級');
    expect(mikoshi.pointsToNext).toBe(MATSURI_TIER_THRESHOLDS.ohanabi - MATSURI_TIER_THRESHOLDS.mikoshi);

    const ohanabi = evaluateMatsuriScore(MATSURI_TIER_THRESHOLDS.ohanabi);
    expect(ohanabi.tier).toBe('ohanabi');
    expect(ohanabi.label).toBe('大花火級');
    expect(ohanabi.nextLabel).toBeNull();
    expect(ohanabi.pointsToNext).toBe(0);
  });

  it('prioritizes shorter words from the existing dictionary pool', () => {
    const dict = DICTIONARIES.find(d => d.id === 'jp-core') ?? DICTIONARIES[0];
    const source = new MatsuriWordSource(dict, 20261209);
    let shortCount = 0;
    const sampleSize = 120;
    for (let i = 0; i < sampleSize; i++) {
      const pick = source.next();
      if (normalizeReading(pick.word.reading).length <= 5) {
        shortCount++;
      }
    }
    const poolShortRatio = dict.words.filter(w => normalizeReading(w.reading).length <= 5).length / dict.words.length;
    expect(shortCount / sampleSize).toBeGreaterThan(poolShortRatio);
  });

  it('extends pitch ladder ceiling only in Matsuri mode without affecting standard mode', () => {
    // Standard ceiling remains +1 octave (step 5, ratio 2.0)
    expect(getComboPitchLadderStep(100, false)).toBe(COMBO_LADDER_SEMITONES.length - 1);
    expect(getComboPitchRatio(100, false)).toBeCloseTo(2, 5);

    // Matsuri ceiling extends to +2 octaves (step 10, ratio 4.0)
    expect(getComboPitchLadderStep(100, true)).toBe(MATSURI_COMBO_LADDER_SEMITONES.length - 1);
    expect(getComboPitchRatio(100, true)).toBeCloseTo(4, 5);
    expect(getComboPitchRatio(80, true)).toBeGreaterThan(getComboPitchRatio(80, false));
  });

  it('supports Matsuri CanvasFx hue shift, small explosion, countdown, and firework bursts', () => {
    const gradient = () => ({ addColorStop: vi.fn() });
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      fillText: vi.fn(),
      createLinearGradient: vi.fn(gradient),
      createRadialGradient: vi.fn(gradient),
      globalAlpha: 1,
      fillStyle: '' as unknown,
      strokeStyle: '' as unknown,
      lineWidth: 1,
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
    };
    const rect = { left: 0, top: 0, width: 800, height: 360, right: 800, bottom: 360 };
    const canvas = {
      width: 0,
      height: 0,
      parentElement: { getBoundingClientRect: () => rect },
      getBoundingClientRect: () => rect,
      getContext: vi.fn(() => ctx),
    } as unknown as HTMLCanvasElement;

    const fx = new CanvasFx();
    fx.mount(canvas);
    fx.setIntensity('matsuri');
    fx.setFever(true);
    fx.setHueShift(120);
    expect(fx.getHueShift()).toBe(120);

    fx.burstSmallExplosion(400, 180, '20 CHAIN!', 120);
    fx.burstCountdown(400, 120, 10);
    fx.burstFirework(0.5, 0.3, 45);
    const stats = fx.getStats();
    expect(stats.particles).toBeGreaterThan(20);
    expect(stats.rings).toBeGreaterThanOrEqual(4);
    expect(stats.callouts).toBe(2);

    fx.step(0.016);
    expect(ctx.fillRect).toHaveBeenCalled();
    fx.unmount();
  });

  it('toggles BGM final-sprint flag cleanly and resets on stop()', () => {
    const bgm = new ProceduralBgm();
    expect(bgm.finalSprint).toBe(false);
    bgm.setEffectIntensity('matsuri');
    bgm.setFinalSprint(true);
    expect(bgm.finalSprint).toBe(true);
    bgm.stop();
    expect(bgm.finalSprint).toBe(false);
  });
});
