/** HiDPI 60fps Canvas kinetic FX — Japanese modern dojo aesthetics (墨しぶき・筆致スラッシュ・金箔舞い・和紙花吹雪・衝撃波・画面端パルス・FEVERオーラ・鼓動ビネット). */

import {
  computeParticleCount,
  FrameDropGuard,
  getEffectIntensityProfile,
  type EffectIntensity,
} from './intensity';

export type FxLevel = 'full' | 'subtle' | 'off';
export type ThemeName = 'washi' | 'sumi';
export type FxTheme = ThemeName | 'ai' | 'sakura' | 'yoru';
export type FxAccent = 'vermilion' | 'gold' | 'jade';

export type FxEvent =
  | { type: 'key'; x: number; y: number; critical: boolean; fever: boolean; combo: number }
  | { type: 'miss'; x: number; y: number }
  | { type: 'word'; x: number; y: number; width: number; clean: boolean; fever: boolean; label: string }
  | { type: 'milestone'; x: number; y: number; text: string; accent?: FxAccent; edgePulse?: boolean }
  | { type: 'fever'; active: boolean }
  | { type: 'urgency'; remainingSec: number | null };

export interface FxStats {
  particles: number;
  rings: number;
  slashes: number;
  callouts: number;
  edgePulses: number;
  feverIntensity: number;
  vignetteIntensity: number;
  hitStopActive: boolean;
  throttleScale: number;
  running: boolean;
}

type ParticleKind = 'ink-drop' | 'gold-leaf' | 'spark' | 'washi-confetti';

interface TrailPoint {
  x: number;
  y: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  secondaryColor?: string;
  kind: ParticleKind;
  rot: number;
  rotSpeed: number;
  tilt: number;
  tiltSpeed: number;
  swayPhase: number;
  swayAmp: number;
  gravity: number;
  drag: number;
  trail?: TrailPoint[];
  trailMax?: number;
}

interface Ring {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  delay: number;
  lineWidth: number;
  color: string;
}

interface BrushSlash {
  x: number;
  y: number;
  length: number;
  thickness: number;
  angle: number;
  curve: number;
  life: number;
  maxLife: number;
  color: string;
  dryBrush: boolean;
}

interface Callout {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

interface ImpactFlash {
  x: number;
  y: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
  brightness: number;
}

interface EdgePulse {
  rgb: string;
  life: number;
  maxLife: number;
  brightness: number;
}

interface Palette {
  ink: string;
  jade: string;
  vermilion: string;
  gold: string;
  goldLight: string;
  paperLight: string;
  miss: string;
  auraGoldRgb: string;
  auraVermilionRgb: string;
  jadeRgb: string;
  vignetteRgb: string;
  isDark: boolean;
}

const PALETTES: Record<FxTheme, Palette> = {
  washi: {
    ink: '#2d2824',
    jade: '#0f8b6d',
    vermilion: '#d94826',
    gold: '#d98218',
    goldLight: '#f3c46b',
    paperLight: '#fff8ec',
    miss: '#c92a2a',
    auraGoldRgb: '217, 130, 24',
    auraVermilionRgb: '217, 72, 38',
    jadeRgb: '15, 139, 109',
    vignetteRgb: '201, 42, 42',
    isDark: false,
  },
  sumi: {
    ink: '#eae2d6',
    jade: '#2dd4a8',
    vermilion: '#ff6b4a',
    gold: '#f5b041',
    goldLight: '#ffe08a',
    paperLight: '#f5efe6',
    miss: '#ff5252',
    auraGoldRgb: '245, 176, 65',
    auraVermilionRgb: '239, 99, 64',
    jadeRgb: '45, 212, 168',
    vignetteRgb: '255, 82, 82',
    isDark: true,
  },
  ai: {
    ink: '#e8eef5',
    jade: '#38d3b5',
    vermilion: '#f06a4d',
    gold: '#eab34b',
    goldLight: '#fce09b',
    paperLight: '#eef4fb',
    miss: '#ff5c5c',
    auraGoldRgb: '234, 179, 75',
    auraVermilionRgb: '56, 211, 181',
    jadeRgb: '56, 211, 181',
    vignetteRgb: '240, 106, 77',
    isDark: true,
  },
  sakura: {
    ink: '#3a2a2d',
    jade: '#158a6e',
    vermilion: '#d44d68',
    gold: '#d48a29',
    goldLight: '#f6d083',
    paperLight: '#fff3f6',
    miss: '#c92a42',
    auraGoldRgb: '212, 138, 41',
    auraVermilionRgb: '212, 77, 104',
    jadeRgb: '21, 138, 110',
    vignetteRgb: '201, 42, 66',
    isDark: false,
  },
  yoru: {
    ink: '#f1e7ef',
    jade: '#3fe0c5',
    vermilion: '#ff5d8f',
    gold: '#f7b955',
    goldLight: '#ffe5a3',
    paperLight: '#f8eef6',
    miss: '#ff4d6d',
    auraGoldRgb: '247, 185, 85',
    auraVermilionRgb: '255, 93, 143',
    jadeRgb: '63, 224, 197',
    vignetteRgb: '255, 77, 109',
    isDark: true,
  },
};

export const MAX_PARTICLES = 180;
const MAX_RINGS = 16;
const MAX_SLASHES = 18;
const MAX_CALLOUTS = 12;
const MAX_EDGE_PULSES = 4;
const URGENCY_THRESHOLD_SEC = 5;
const HIT_STOP_DURATION = 0.032;
const HIT_STOP_COOLDOWN = 0.14;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Double-beat heartbeat pulse envelope in [0, 1] for a normalized cycle phase in [0, 1). */
function heartbeatPulse(cycle: number): number {
  const c = ((cycle % 1) + 1) % 1;
  const beat1 = Math.exp(-Math.pow((c - 0.16) / 0.08, 2));
  const beat2 = 0.58 * Math.exp(-Math.pow((c - 0.36) / 0.095, 2));
  return clamp(beat1 + beat2, 0, 1);
}

export class CanvasFx {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private ro: ResizeObserver | null = null;
  private raf = 0;
  private lastT = 0;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private level: FxLevel = 'full';
  private intensity: EffectIntensity = 'standard';
  private theme: FxTheme = 'washi';
  private readonly guard = new FrameDropGuard();

  private feverActive = false;
  private feverIntensity = 0;
  private feverPhase = 0;
  private leafAcc = 0;
  private hueShiftDeg = 0;

  private remainingSec: number | null = null;
  private vignetteIntensity = 0;
  private vignettePhase = 0;

  private hitStopTimer = 0;
  private hitStopCooldown = 0;

  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private slashes: BrushSlash[] = [];
  private callouts: Callout[] = [];
  private flashes: ImpactFlash[] = [];
  private edgePulses: EdgePulse[] = [];

  mount(canvas: HTMLCanvasElement | null) {
    this.unmount();
    if (!canvas) return;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.resize());
      if (canvas.parentElement) this.ro.observe(canvas.parentElement);
    }
    if (this.shouldKeepRunning()) this.wake();
  }

  unmount() {
    this.clear();
    this.ro?.disconnect();
    this.ro = null;
    this.canvas = null;
    this.ctx = null;
  }

  setLevel(level: FxLevel) {
    this.level = level;
    if (level === 'off') {
      this.clear();
    } else if (this.shouldKeepRunning()) {
      this.wake();
    }
  }

  setIntensity(intensity: EffectIntensity) {
    this.intensity = intensity;
  }

  getIntensity(): EffectIntensity {
    return this.intensity;
  }

  /** T12: Sets Matsuri combo-driven background aura hue rotation in degrees. */
  setHueShift(deg: number) {
    this.hueShiftDeg = Number.isFinite(deg) ? ((deg % 360) + 360) % 360 : 0;
  }

  getHueShift(): number {
    return this.hueShiftDeg;
  }

  setTheme(theme: FxTheme) {
    this.theme = theme in PALETTES ? theme : 'washi';
  }

  setFever(active: boolean) {
    this.feverActive = active;
    if ((active || this.feverIntensity > 0.001) && this.level !== 'off') {
      this.wake();
    }
  }

  setRemainingTime(remainingSec: number | null) {
    this.remainingSec = remainingSec !== null && Number.isFinite(remainingSec) ? remainingSec : null;
    if (this.isUrgencyActive() || this.vignetteIntensity > 0.001) {
      if (this.level !== 'off') this.wake();
    }
  }

  emit(event: FxEvent) {
    switch (event.type) {
      case 'key':
        this.burstKey(event.x, event.y, {
          critical: event.critical,
          fever: event.fever,
          combo: event.combo,
        });
        break;
      case 'miss':
        this.burstMiss(event.x, event.y);
        break;
      case 'word':
        this.burstWord(event.x, event.y, event.width, {
          clean: event.clean,
          fever: event.fever,
          label: event.label,
        });
        break;
      case 'milestone':
        this.burstMilestone(event.x, event.y, event.text, event.accent, {
          edgePulse: event.edgePulse,
        });
        break;
      case 'fever':
        this.setFever(event.active);
        break;
      case 'urgency':
        this.setRemainingTime(event.remainingSec);
        break;
    }
  }

  clear() {
    if (this.raf && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.raf);
    }
    this.raf = 0;
    this.particles.length = 0;
    this.rings.length = 0;
    this.slashes.length = 0;
    this.callouts.length = 0;
    this.flashes.length = 0;
    this.edgePulses.length = 0;
    this.feverIntensity = 0;
    this.vignetteIntensity = 0;
    this.remainingSec = null;
    this.leafAcc = 0;
    this.hueShiftDeg = 0;
    this.hitStopTimer = 0;
    this.hitStopCooldown = 0;
    this.guard.reset();
    if (this.ctx && this.canvas) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  getStats(): FxStats {
    return {
      particles: this.particles.length,
      rings: this.rings.length,
      slashes: this.slashes.length,
      callouts: this.callouts.length,
      edgePulses: this.edgePulses.length,
      feverIntensity: this.feverIntensity,
      vignetteIntensity: this.vignetteIntensity,
      hitStopActive: this.hitStopTimer > 0,
      throttleScale: this.guard.scale,
      running: this.raf !== 0,
    };
  }

  private palette(): Palette {
    return PALETTES[this.theme] ?? PALETTES.washi;
  }

  private profile() {
    return getEffectIntensityProfile(this.intensity);
  }

  private accentRgb(accent: FxAccent): string {
    const pal = this.palette();
    if (accent === 'vermilion') return pal.auraVermilionRgb;
    if (accent === 'jade') return pal.jadeRgb;
    return pal.auraGoldRgb;
  }

  private isUrgencyActive(): boolean {
    return this.remainingSec !== null && this.remainingSec > 0 && this.remainingSec <= URGENCY_THRESHOLD_SEC;
  }

  private shouldKeepRunning(): boolean {
    if (this.level === 'off' || !this.canvas || !this.ctx) return false;
    return (
      this.particles.length > 0 ||
      this.rings.length > 0 ||
      this.slashes.length > 0 ||
      this.callouts.length > 0 ||
      this.flashes.length > 0 ||
      this.edgePulses.length > 0 ||
      this.feverActive ||
      this.feverIntensity > 0.001 ||
      this.isUrgencyActive() ||
      this.vignetteIntensity > 0.001 ||
      this.hitStopTimer > 0
    );
  }

  private resize() {
    if (!this.canvas) return;
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : this.canvas.getBoundingClientRect();
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.dpr = Math.min(rawDpr, 2);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
  }

  private toLocal(clientX: number, clientY: number): { x: number; y: number } | null {
    if (!this.canvas) return null;
    const rect = this.canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  private pushParticle(p: Particle) {
    if (this.particles.length >= MAX_PARTICLES) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  private pushRing(r: Ring) {
    if (this.rings.length >= MAX_RINGS) {
      this.rings.shift();
    }
    this.rings.push(r);
  }

  private pushSlash(s: BrushSlash) {
    if (this.slashes.length >= MAX_SLASHES) {
      this.slashes.shift();
    }
    this.slashes.push(s);
  }

  private pushCallout(c: Callout) {
    if (this.callouts.length >= MAX_CALLOUTS) {
      this.callouts.shift();
    }
    this.callouts.push(c);
  }

  private pushEdgePulse(ep: EdgePulse) {
    if (this.edgePulses.length >= MAX_EDGE_PULSES) {
      this.edgePulses.shift();
    }
    this.edgePulses.push(ep);
  }

  private spawnInkSplatter(
    x: number,
    y: number,
    count: number,
    color: string,
    speedBase: number,
    sizeBase: number,
    trailMax = 0,
  ) {
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI + Math.random() * Math.PI * 2;
      const speed = speedBase + Math.random() * (speedBase * 1.45);
      const isSatellite = i % 3 === 0;
      const px = x + (Math.random() - 0.5) * 4;
      const py = y + (Math.random() - 0.5) * 4;
      const useTrail = trailMax > 0 && !isSatellite;
      this.pushParticle({
        x: px,
        y: py,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 22,
        size: isSatellite ? sizeBase * 0.62 : sizeBase * (0.85 + Math.random() * 0.55),
        life: 0,
        maxLife: 0.24 + Math.random() * 0.18,
        color,
        kind: 'ink-drop',
        rot: angle,
        rotSpeed: 0,
        tilt: 0,
        tiltSpeed: 0,
        swayPhase: 0,
        swayAmp: 0,
        gravity: 210,
        drag: 2.8,
        trail: useTrail ? [{ x: px, y: py }] : undefined,
        trailMax: useTrail ? trailMax : undefined,
      });
    }
  }

  private spawnGoldLeaf(
    x: number,
    y: number,
    count: number,
    spreadX: number,
    vxRange: number,
    vyMin: number,
    vyMax: number,
    maxLifeMin: number,
    maxLifeMax: number,
  ) {
    const pal = this.palette();
    for (let i = 0; i < count; i++) {
      this.pushParticle({
        x: x + (Math.random() - 0.5) * spreadX,
        y: y + (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * vxRange,
        vy: vyMin + Math.random() * (vyMax - vyMin),
        size: 3.1 + Math.random() * 2.4,
        life: 0,
        maxLife: maxLifeMin + Math.random() * (maxLifeMax - maxLifeMin),
        color: i % 2 === 0 ? pal.gold : pal.goldLight,
        secondaryColor: pal.gold,
        kind: 'gold-leaf',
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 5.2,
        tilt: Math.random() * Math.PI * 2,
        tiltSpeed: 4.5 + Math.random() * 5.5,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 18 + Math.random() * 22,
        gravity: 34,
        drag: 0.9,
      });
    }
  }

  /** Small drifting washi-paper confetti petals on word completion. */
  private spawnWashiConfetti(x: number, y: number, span: number, count: number, fever: boolean) {
    if (count <= 0) return;
    const pal = this.palette();
    const colors = fever
      ? [pal.gold, pal.goldLight, pal.vermilion, pal.paperLight]
      : [pal.vermilion, pal.gold, pal.jade, pal.paperLight];
    const spread = Math.max(48, span * 0.85);
    for (let i = 0; i < count; i++) {
      const primary = colors[i % colors.length];
      const secondary = colors[(i + 1) % colors.length];
      this.pushParticle({
        x: x + (Math.random() - 0.5) * spread,
        y: y + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 95,
        vy: -58 - Math.random() * 68,
        size: 3.0 + Math.random() * 2.2,
        life: 0,
        maxLife: 0.58 + Math.random() * 0.42,
        color: primary,
        secondaryColor: secondary,
        kind: 'washi-confetti',
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 6.5,
        tilt: Math.random() * Math.PI * 2,
        tiltSpeed: 5.0 + Math.random() * 5.0,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 24 + Math.random() * 20,
        gravity: 48,
        drag: 1.35,
      });
    }
  }

  burstKey(clientX: number, clientY: number, opts: { critical: boolean; fever: boolean; combo: number }) {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const pal = this.palette();
    const prof = this.profile();
    const isFull = this.level === 'full';
    const throttle = this.guard.scale;
    const primaryColor = opts.fever
      ? pal.gold
      : opts.critical
        ? pal.vermilion
        : opts.combo >= 30
          ? pal.jade
          : pal.ink;

    // 墨しぶき (ink splatter) — ~2x in vivid, with velocity trails
    const baseInk = isFull ? (opts.critical ? 9 : opts.fever ? 6 : 5) : (opts.critical ? 3 : 2);
    const inkCount = computeParticleCount(baseInk, this.intensity, throttle);
    const trailMax = isFull && prof.trailLength > 0 && throttle >= 0.5
      ? (throttle < 1 ? Math.max(2, Math.floor(prof.trailLength / 2)) : prof.trailLength)
      : 0;
    this.spawnInkSplatter(
      pt.x,
      pt.y,
      inkCount,
      opts.critical ? pal.vermilion : primaryColor,
      opts.critical ? 88 : 54,
      opts.critical ? 3.1 : 2.3,
      trailMax,
    );

    // 金箔舞い (gold leaf flutter on FEVER or critical hits)
    if (opts.fever || opts.critical) {
      const baseLeaf = isFull ? (opts.critical ? 5 : 3) : 1;
      const leafCount = computeParticleCount(baseLeaf, this.intensity, throttle);
      this.spawnGoldLeaf(pt.x, pt.y, leafCount, 14, 110, -85, -25, 0.42, 0.72);
    }

    // 筆致スラッシュ (diagonal calligraphic slash on critical or high combo)
    if (isFull && (opts.critical || opts.combo >= 20)) {
      const tiltDir = (opts.combo % 2 === 0 ? 1 : -1) * (0.28 + Math.random() * 0.24);
      this.pushSlash({
        x: pt.x,
        y: pt.y,
        length: opts.critical ? 58 : 34,
        thickness: opts.critical ? 4.4 : 2.6,
        angle: -Math.PI * 0.22 + tiltDir,
        curve: opts.critical ? 7 : 3.5,
        life: 0,
        maxLife: opts.critical ? 0.24 : 0.18,
        color: opts.critical ? pal.vermilion : primaryColor,
        dryBrush: opts.critical,
      });
    }

    // クリティカル時の衝撃波 + 微ヒットストップ
    if (opts.critical) {
      if (isFull) {
        this.pushRing({
          x: pt.x,
          y: pt.y,
          radius: 5,
          maxRadius: 40,
          life: 0,
          maxLife: 0.3,
          delay: 0,
          lineWidth: 2.6,
          color: pal.vermilion,
        });
        this.pushRing({
          x: pt.x,
          y: pt.y,
          radius: 4,
          maxRadius: 28,
          life: 0,
          maxLife: 0.26,
          delay: 0.04,
          lineWidth: 1.6,
          color: pal.gold,
        });
        this.flashes.push({
          x: pt.x,
          y: pt.y,
          radius: 18 * Math.min(1.4, prof.flashBrightness),
          color: pal.goldLight,
          life: 0,
          maxLife: 0.11,
          brightness: prof.flashBrightness,
        });
        if (this.hitStopCooldown <= 0) {
          this.hitStopTimer = HIT_STOP_DURATION;
          this.hitStopCooldown = HIT_STOP_COOLDOWN;
        }
      } else {
        this.pushRing({
          x: pt.x,
          y: pt.y,
          radius: 5,
          maxRadius: 24,
          life: 0,
          maxLife: 0.24,
          delay: 0,
          lineWidth: 1.6,
          color: pal.gold,
        });
      }
    }

    this.wake();
  }

  burstMiss(clientX: number, clientY: number) {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const pal = this.palette();
    const isFull = this.level === 'full';

    this.spawnInkSplatter(pt.x, pt.y, isFull ? 5 : 2, pal.miss, 48, 2.5);

    if (isFull) {
      this.pushSlash({
        x: pt.x,
        y: pt.y,
        length: 26,
        thickness: 2.6,
        angle: -Math.PI / 4,
        curve: 2,
        life: 0,
        maxLife: 0.2,
        color: pal.miss,
        dryBrush: false,
      });
      this.pushSlash({
        x: pt.x,
        y: pt.y,
        length: 26,
        thickness: 2.6,
        angle: Math.PI / 4,
        curve: -2,
        life: 0,
        maxLife: 0.2,
        color: pal.miss,
        dryBrush: false,
      });
    }

    this.wake();
  }

  burstWord(clientX: number, clientY: number, width: number, opts: { clean: boolean; fever: boolean; label: string }) {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const pal = this.palette();
    const prof = this.profile();
    const isFull = this.level === 'full';
    const throttle = this.guard.scale;
    const color = opts.fever ? pal.gold : opts.clean ? pal.jade : pal.ink;
    const span = Math.max(84, width);

    // 筆致スラッシュ (calligraphic word-clear sweep)
    if (isFull) {
      this.pushSlash({
        x: pt.x,
        y: pt.y,
        length: span,
        thickness: opts.clean ? 4.2 : 2.8,
        angle: -0.04,
        curve: opts.clean ? 6 : 3,
        life: 0,
        maxLife: 0.34,
        color,
        dryBrush: opts.clean || opts.fever,
      });
    }

    // 墨しぶき across the word
    const baseInk = isFull ? (opts.clean ? 8 : 5) : 3;
    const inkCount = computeParticleCount(baseInk, this.intensity, throttle);
    for (let i = 0; i < inkCount; i++) {
      const px = pt.x + (Math.random() - 0.5) * Math.max(40, span * 0.78);
      this.pushParticle({
        x: px,
        y: pt.y,
        vx: (Math.random() - 0.5) * 85,
        vy: -42 - Math.random() * 82,
        size: opts.clean ? 3.0 : 2.2,
        life: 0,
        maxLife: 0.32 + Math.random() * 0.18,
        color,
        kind: 'ink-drop',
        rot: -Math.PI * 0.5,
        rotSpeed: 0,
        tilt: 0,
        tiltSpeed: 0,
        swayPhase: 0,
        swayAmp: 0,
        gravity: 195,
        drag: 2.2,
      });
    }

    // 小さな花吹雪（和紙片）on word completion
    const baseConfetti = isFull ? (opts.clean || opts.fever ? 6 : 4) : 2;
    const confettiCount = Math.max(1, Math.round(baseConfetti * prof.confettiMultiplier * throttle));
    this.spawnWashiConfetti(pt.x, pt.y, span, confettiCount, opts.fever);

    // 金箔舞い on clean or fever word clears
    if (opts.clean || opts.fever) {
      const baseLeaf = isFull ? (opts.fever ? 10 : 6) : 2;
      const leafCount = computeParticleCount(baseLeaf, this.intensity, throttle);
      this.spawnGoldLeaf(pt.x, pt.y, leafCount, Math.max(44, span * 0.8), 96, -95, -30, 0.55, 0.9);
    }

    if (opts.label) {
      this.pushCallout({
        x: pt.x,
        y: pt.y + 26,
        vy: 12,
        text: opts.label,
        color,
        life: 0,
        maxLife: 0.72,
        scale: opts.clean ? 1 : 0.88,
      });
    }
    this.wake();
  }

  burstMilestone(
    clientX: number,
    clientY: number,
    text: string,
    accent: FxAccent = 'gold',
    opts: { edgePulse?: boolean } = {},
  ) {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const pal = this.palette();
    const prof = this.profile();
    const color = pal[accent];
    const isVivid = this.intensity !== 'standard';
    const throttle = this.guard.scale;

    if (this.level === 'full') {
      const radiusBoost = isVivid ? 1.25 : 1.0;
      this.pushRing({
        x: pt.x,
        y: pt.y,
        radius: 10,
        maxRadius: 84 * radiusBoost,
        life: 0,
        maxLife: 0.48,
        delay: 0,
        lineWidth: 2.8,
        color,
      });
      this.pushRing({
        x: pt.x,
        y: pt.y,
        radius: 8,
        maxRadius: 58 * radiusBoost,
        life: 0,
        maxLife: 0.42,
        delay: 0.06,
        lineWidth: 1.6,
        color: pal.vermilion,
      });
      if (isVivid || opts.edgePulse) {
        this.pushRing({
          x: pt.x,
          y: pt.y,
          radius: 12,
          maxRadius: 118 * radiusBoost,
          life: 0,
          maxLife: 0.56,
          delay: 0.1,
          lineWidth: 2.0,
          color: pal.goldLight,
        });
      }
      this.pushSlash({
        x: pt.x,
        y: pt.y,
        length: 112,
        thickness: 4.6,
        angle: -0.14,
        curve: 9,
        life: 0,
        maxLife: 0.36,
        color,
        dryBrush: true,
      });

      // Screen-edge light pulse for major milestones (50/100/200...) or vivid intensity
      if (opts.edgePulse || isVivid) {
        this.pushEdgePulse({
          rgb: this.accentRgb(accent),
          life: 0,
          maxLife: 0.52,
          brightness: prof.flashBrightness,
        });
      }

      // Radial sparks + drifting gold leaves
      const sparkCount = computeParticleCount(12, this.intensity, throttle, 4);
      const trailMax = prof.trailLength > 0 && throttle >= 0.5 ? prof.trailLength : 0;
      for (let i = 0; i < sparkCount; i++) {
        const angle = (Math.PI * 2 * i) / sparkCount;
        const speed = 95 + Math.random() * 110;
        this.pushParticle({
          x: pt.x,
          y: pt.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 18,
          size: 3.2,
          life: 0,
          maxLife: 0.44,
          color: i % 2 === 0 ? color : pal.vermilion,
          kind: 'spark',
          rot: angle,
          rotSpeed: 0,
          tilt: 0,
          tiltSpeed: 0,
          swayPhase: 0,
          swayAmp: 0,
          gravity: 165,
          drag: 1.8,
          trail: trailMax > 0 ? [{ x: pt.x, y: pt.y }] : undefined,
          trailMax: trailMax > 0 ? trailMax : undefined,
        });
      }
      const leafCount = computeParticleCount(10, this.intensity, throttle, 2);
      this.spawnGoldLeaf(pt.x, pt.y, leafCount, 48, 150, -110, -20, 0.65, 1.05);
    }

    this.pushCallout({
      x: pt.x,
      y: pt.y - 24,
      vy: -44,
      text,
      color,
      life: 0,
      maxLife: 0.95,
      scale: 1.15,
    });
    this.wake();
  }

  /** T12: Compact festive pop explosion triggered every 10 combos in Matsuri mode. */
  burstSmallExplosion(clientX: number, clientY: number, text?: string, hueDeg = this.hueShiftDeg) {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const prof = this.profile();
    const throttle = this.guard.scale;
    const isFull = this.level === 'full';
    const primary = `hsl(${Math.round(hueDeg % 360)}, 92%, 58%)`;
    const secondary = `hsl(${Math.round((hueDeg + 48) % 360)}, 96%, 66%)`;

    if (isFull) {
      this.pushRing({
        x: pt.x,
        y: pt.y,
        radius: 8,
        maxRadius: 68,
        life: 0,
        maxLife: 0.4,
        delay: 0,
        lineWidth: 2.6,
        color: primary,
      });
      this.pushRing({
        x: pt.x,
        y: pt.y,
        radius: 6,
        maxRadius: 46,
        life: 0,
        maxLife: 0.34,
        delay: 0.05,
        lineWidth: 1.6,
        color: secondary,
      });
      this.flashes.push({
        x: pt.x,
        y: pt.y,
        radius: 26,
        color: secondary,
        life: 0,
        maxLife: 0.14,
        brightness: prof.flashBrightness,
      });

      const sparkCount = computeParticleCount(8, this.intensity, throttle, 4);
      const trailMax = prof.trailLength > 0 && throttle >= 0.5 ? Math.max(2, Math.floor(prof.trailLength * 0.75)) : 0;
      for (let i = 0; i < sparkCount; i++) {
        const angle = (Math.PI * 2 * i) / sparkCount + (Math.random() - 0.5) * 0.18;
        const speed = 85 + Math.random() * 115;
        this.pushParticle({
          x: pt.x,
          y: pt.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 16,
          size: 2.8 + Math.random() * 1.4,
          life: 0,
          maxLife: 0.38 + Math.random() * 0.16,
          color: i % 2 === 0 ? primary : secondary,
          kind: 'spark',
          rot: angle,
          rotSpeed: 0,
          tilt: 0,
          tiltSpeed: 0,
          swayPhase: 0,
          swayAmp: 0,
          gravity: 165,
          drag: 1.9,
          trail: trailMax > 0 ? [{ x: pt.x, y: pt.y }] : undefined,
          trailMax: trailMax > 0 ? trailMax : undefined,
        });
      }
      this.spawnWashiConfetti(pt.x, pt.y, 64, Math.max(2, Math.round(5 * throttle)), true);
    }

    if (text) {
      this.pushCallout({
        x: pt.x,
        y: pt.y - 20,
        vy: -38,
        text,
        color: primary,
        life: 0,
        maxLife: 0.78,
        scale: 1.08,
      });
    }
    this.wake();
  }

  /** T12: Final-10-seconds countdown pulse ring & callout in Matsuri mode. */
  burstCountdown(clientX: number, clientY: number, sec: number) {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const pal = this.palette();
    const prof = this.profile();
    const accentColor = sec <= 3 ? pal.vermilion : pal.gold;

    if (this.level === 'full') {
      this.pushRing({
        x: pt.x,
        y: pt.y,
        radius: 14,
        maxRadius: sec <= 3 ? 96 : 72,
        life: 0,
        maxLife: 0.45,
        delay: 0,
        lineWidth: sec <= 3 ? 3.2 : 2.2,
        color: accentColor,
      });
      this.pushEdgePulse({
        rgb: sec <= 3 ? pal.auraVermilionRgb : pal.auraGoldRgb,
        life: 0,
        maxLife: 0.36,
        brightness: prof.flashBrightness * (sec <= 3 ? 1.0 : 0.75),
      });
    }

    this.pushCallout({
      x: pt.x,
      y: pt.y,
      vy: -26,
      text: String(sec),
      color: accentColor,
      life: 0,
      maxLife: 0.7,
      scale: sec <= 3 ? 1.7 : 1.35,
    });
    this.wake();
  }

  /** T12: Matsuri finale firework burst at local normalized coordinates (0..1, 0..1). */
  burstFirework(normX: number, normY: number, hueDeg = Math.random() * 360) {
    if (this.level === 'off' || !this.canvas) return;
    const x = clamp(normX, 0.1, 0.9) * this.width;
    const y = clamp(normY, 0.12, 0.78) * this.height;
    const prof = this.profile();
    const throttle = this.guard.scale;
    const isFull = this.level === 'full';
    const baseHue = ((hueDeg % 360) + 360) % 360;
    const primary = `hsl(${Math.round(baseHue)}, 95%, 60%)`;
    const accent = `hsl(${Math.round((baseHue + 42) % 360)}, 98%, 68%)`;
    const core = `hsl(${Math.round((baseHue + 180) % 360)}, 92%, 72%)`;

    this.pushRing({
      x,
      y,
      radius: 8,
      maxRadius: isFull ? 105 : 64,
      life: 0,
      maxLife: 0.56,
      delay: 0,
      lineWidth: 2.8,
      color: primary,
    });
    if (isFull) {
      this.pushRing({
        x,
        y,
        radius: 6,
        maxRadius: 72,
        life: 0,
        maxLife: 0.48,
        delay: 0.08,
        lineWidth: 1.8,
        color: accent,
      });
      this.flashes.push({
        x,
        y,
        radius: 42,
        color: accent,
        life: 0,
        maxLife: 0.2,
        brightness: prof.flashBrightness,
      });
      this.pushEdgePulse({
        rgb: this.palette().auraGoldRgb,
        life: 0,
        maxLife: 0.46,
        brightness: prof.flashBrightness * 0.85,
      });
    }

    const shellCount = computeParticleCount(isFull ? 14 : 6, this.intensity, throttle, 6);
    const trailMax = isFull && throttle >= 0.5 ? Math.max(3, prof.trailLength) : 0;
    for (let i = 0; i < shellCount; i++) {
      const angle = (Math.PI * 2 * i) / shellCount + (Math.random() - 0.5) * 0.12;
      const layerSpeed = i % 3 === 0 ? 75 : 135;
      const speed = layerSpeed + Math.random() * 65;
      this.pushParticle({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 18,
        size: i % 3 === 0 ? 2.6 : 3.4,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.35,
        color: i % 3 === 0 ? core : i % 2 === 0 ? primary : accent,
        kind: 'spark',
        rot: angle,
        rotSpeed: 0,
        tilt: 0,
        tiltSpeed: 0,
        swayPhase: 0,
        swayAmp: 0,
        gravity: 135,
        drag: 1.45,
        trail: trailMax > 0 ? [{ x, y }] : undefined,
        trailMax: trailMax > 0 ? trailMax : undefined,
      });
    }
    this.spawnGoldLeaf(x, y, Math.max(3, Math.round(8 * throttle)), 36, 130, -85, 15, 0.65, 1.05);
    this.wake();
  }

  private wake() {
    if (this.raf || !this.canvas || !this.ctx || typeof requestAnimationFrame === 'undefined') return;
    this.lastT = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    const rawDt = Math.max(0.001, (now - this.lastT) / 1000);
    this.lastT = now;

    this.step(rawDt);

    if (this.shouldKeepRunning()) {
      this.raf = requestAnimationFrame(this.frame);
    } else {
      this.raf = 0;
    }
  };

  /** Advances simulation by dt seconds and renders one frame. */
  step(dt: number) {
    if (this.level === 'off') return;
    this.guard.sample(dt);
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));

    // Cooldown and micro hit-stop progression
    if (this.hitStopCooldown > 0) {
      this.hitStopCooldown = Math.max(0, this.hitStopCooldown - clampedDt);
    }
    let simDt = clampedDt;
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - clampedDt);
      simDt = 0;
    }

    // FEVER aura intensity & phase
    const targetFever = this.feverActive ? 1 : 0;
    const feverRate = this.feverActive ? 2.6 : 2.2;
    this.feverIntensity += (targetFever - this.feverIntensity) * Math.min(1, clampedDt * feverRate);
    if (Math.abs(targetFever - this.feverIntensity) < 0.002) {
      this.feverIntensity = targetFever;
    }
    if (this.feverIntensity > 0) {
      this.feverPhase += clampedDt * 2.8;
    }

    // FEVER ambient gold-leaf flutter
    if (this.feverActive && this.level === 'full' && simDt > 0 && this.width > 1) {
      const prof = this.profile();
      const spawnInterval = Math.max(0.04, 0.095 / (prof.particleMultiplier * this.guard.scale));
      this.leafAcc += simDt;
      while (this.leafAcc >= spawnInterval) {
        this.leafAcc -= spawnInterval;
        const pal = this.palette();
        const isGoldLeaf = Math.random() < 0.72;
        if (isGoldLeaf) {
          this.pushParticle({
            x: Math.random() * this.width,
            y: this.height - 4,
            vx: (Math.random() - 0.5) * 26,
            vy: -38 - Math.random() * 44,
            size: 3.2 + Math.random() * 2.2,
            life: 0,
            maxLife: 0.95 + Math.random() * 0.55,
            color: Math.random() < 0.55 ? pal.gold : pal.goldLight,
            secondaryColor: pal.gold,
            kind: 'gold-leaf',
            rot: Math.random() * Math.PI * 2,
            rotSpeed: (Math.random() - 0.5) * 3.8,
            tilt: Math.random() * Math.PI * 2,
            tiltSpeed: 3.6 + Math.random() * 4.2,
            swayPhase: Math.random() * Math.PI * 2,
            swayAmp: 20 + Math.random() * 18,
            gravity: -6,
            drag: 0.35,
          });
        } else {
          this.pushParticle({
            x: Math.random() * this.width,
            y: this.height - 6,
            vx: (Math.random() - 0.5) * 24,
            vy: -52 - Math.random() * 50,
            size: 2.1,
            life: 0,
            maxLife: 0.7 + Math.random() * 0.35,
            color: pal.vermilion,
            kind: 'spark',
            rot: -Math.PI * 0.5,
            rotSpeed: 0,
            tilt: 0,
            tiltSpeed: 0,
            swayPhase: 0,
            swayAmp: 0,
            gravity: -10,
            drag: 0.5,
          });
        }
      }
    }

    // Remaining <= 5s pulsing vignette progression
    const urgencyActive = this.isUrgencyActive();
    const urgencyFactor = urgencyActive && this.remainingSec !== null
      ? clamp((URGENCY_THRESHOLD_SEC - this.remainingSec) / URGENCY_THRESHOLD_SEC, 0, 1)
      : 0;
    const targetVignette = urgencyActive ? 0.35 + urgencyFactor * 0.65 : 0;
    this.vignetteIntensity += (targetVignette - this.vignetteIntensity) * Math.min(1, clampedDt * 6);
    if (Math.abs(targetVignette - this.vignetteIntensity) < 0.002) {
      this.vignetteIntensity = targetVignette;
    }
    if (this.vignetteIntensity > 0) {
      const hz = 1.15 + urgencyFactor * 1.15;
      this.vignettePhase = (this.vignettePhase + clampedDt * hz) % 1;
    }

    this.stepAndDraw(simDt, clampedDt);
  }

  private stepAndDraw(simDt: number, realDt: number) {
    const ctx = this.ctx;
    if (!ctx || !this.canvas) return;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. FEVER background perimeter aura & slow pulsing glow
    if (this.feverIntensity > 0.001) {
      this.drawFeverAura(ctx);
    }

    // 1.5. Combo milestone screen-edge light pulses
    for (let i = this.edgePulses.length - 1; i >= 0; i--) {
      const ep = this.edgePulses[i];
      ep.life += realDt;
      if (ep.life >= ep.maxLife) {
        this.edgePulses.splice(i, 1);
        continue;
      }
      this.drawEdgePulse(ctx, ep);
    }

    // 2. Remaining <= 5s heartbeat vignette
    if (this.vignetteIntensity > 0.001) {
      this.drawUrgencyVignette(ctx);
    }

    // 3. Impact flashes (always advance on realDt so critical freeze frame shines crisply)
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life += realDt;
      if (f.life >= f.maxLife) {
        this.flashes.splice(i, 1);
        continue;
      }
      const p = f.life / f.maxLife;
      const r = f.radius * (0.65 + p * 0.75);
      const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
      grad.addColorStop(0, f.color);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.globalAlpha = Math.min(0.85, (1 - p) * 0.42 * f.brightness);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Calligraphic brush slashes
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.life += simDt;
      if (s.life >= s.maxLife) {
        this.slashes.splice(i, 1);
        continue;
      }
      this.drawBrushSlash(ctx, s);
    }

    // 5. Shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      if (r.delay > 0) {
        r.delay = Math.max(0, r.delay - simDt);
        continue;
      }
      r.life += simDt;
      if (r.life >= r.maxLife) {
        this.rings.splice(i, 1);
        continue;
      }
      const p = r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - p, 3);
      ctx.globalAlpha = (1 - p) * 0.76;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth * (1 - p * 0.45);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius + (r.maxRadius - r.radius) * eased, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 6. Particles (ink-drop, gold-leaf, spark, washi-confetti)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += simDt;
      if (pt.life >= pt.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      const p = pt.life / pt.maxLife;
      const damp = Math.max(0, 1 - pt.drag * simDt);
      pt.vx *= damp;
      pt.vy = pt.vy * damp + pt.gravity * simDt;
      const swayVx = pt.swayAmp > 0 ? Math.sin(pt.life * 6.5 + pt.swayPhase) * pt.swayAmp : 0;
      pt.x += (pt.vx + swayVx) * simDt;
      pt.y += pt.vy * simDt;
      pt.rot += pt.rotSpeed * simDt;
      pt.tilt += pt.tiltSpeed * simDt;

      if (pt.trail && pt.trailMax && simDt > 0) {
        pt.trail.push({ x: pt.x, y: pt.y });
        if (pt.trail.length > pt.trailMax) {
          pt.trail.shift();
        }
      }

      this.drawParticle(ctx, pt, p);
    }

    // 7. Callouts
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.life += simDt;
      if (c.life >= c.maxLife) {
        this.callouts.splice(i, 1);
        continue;
      }
      const p = c.life / c.maxLife;
      c.y += c.vy * simDt * (1 - p * 0.6);
      const alpha = p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85;
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = `700 ${Math.round(14 * c.scale)}px "JetBrains Mono", "Zen Kaku Gothic New", monospace`;
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, c.x, c.y);
    }

    ctx.restore();
  }

  private drawEdgePulse(ctx: CanvasRenderingContext2D, ep: EdgePulse) {
    const p = ep.life / ep.maxLife;
    const envelope = p < 0.18 ? p / 0.18 : Math.pow(1 - (p - 0.18) / 0.82, 1.5);
    const edgeAlpha = clamp(0.24 * envelope * ep.brightness, 0, 0.55);
    if (edgeAlpha <= 0.002) return;

    const bandX = Math.max(24, this.width * 0.12);
    const bandY = Math.max(22, this.height * 0.18);
    ctx.globalAlpha = 1;

    const topGrad = ctx.createLinearGradient(0, 0, 0, bandY);
    topGrad.addColorStop(0, `rgba(${ep.rgb}, ${edgeAlpha.toFixed(3)})`);
    topGrad.addColorStop(1, `rgba(${ep.rgb}, 0)`);
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, this.width, bandY);

    const botGrad = ctx.createLinearGradient(0, this.height, 0, this.height - bandY);
    botGrad.addColorStop(0, `rgba(${ep.rgb}, ${edgeAlpha.toFixed(3)})`);
    botGrad.addColorStop(1, `rgba(${ep.rgb}, 0)`);
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, this.height - bandY, this.width, bandY);

    const leftGrad = ctx.createLinearGradient(0, 0, bandX, 0);
    leftGrad.addColorStop(0, `rgba(${ep.rgb}, ${(edgeAlpha * 0.85).toFixed(3)})`);
    leftGrad.addColorStop(1, `rgba(${ep.rgb}, 0)`);
    ctx.fillStyle = leftGrad;
    ctx.fillRect(0, 0, bandX, this.height);

    const rightGrad = ctx.createLinearGradient(this.width, 0, this.width - bandX, 0);
    rightGrad.addColorStop(0, `rgba(${ep.rgb}, ${(edgeAlpha * 0.85).toFixed(3)})`);
    rightGrad.addColorStop(1, `rgba(${ep.rgb}, 0)`);
    ctx.fillStyle = rightGrad;
    ctx.fillRect(this.width - bandX, 0, bandX, this.height);
  }

  private drawFeverAura(ctx: CanvasRenderingContext2D) {
    const pal = this.palette();
    const prof = this.profile();
    const isFull = this.level === 'full';
    const breathe = isFull ? 0.82 + 0.18 * Math.sin(this.feverPhase) : 0.72;
    const baseAlpha = clamp(
      (pal.isDark ? 0.2 : 0.14) * this.feverIntensity * breathe * (isFull ? 1 : 0.65) * prof.flashBrightness,
      0,
      0.48,
    );

    const useMatsuriHue = this.intensity === 'matsuri';
    const hue1 = Math.round((34 + this.hueShiftDeg) % 360);
    const hue2 = Math.round((hue1 + 52) % 360);
    const l1 = pal.isDark ? 60 : 54;
    const l2 = pal.isDark ? 56 : 50;
    const primaryColor = (a: number) =>
      useMatsuriHue ? `hsla(${hue1}, 92%, ${l1}%, ${a.toFixed(3)})` : `rgba(${pal.auraGoldRgb}, ${a.toFixed(3)})`;
    const secondaryColor = (a: number) =>
      useMatsuriHue ? `hsla(${hue2}, 90%, ${l2}%, ${a.toFixed(3)})` : `rgba(${pal.auraVermilionRgb}, ${a.toFixed(3)})`;

    // Slow pulsing ambient background glow during FEVER
    if (isFull) {
      const slowPulse = 0.62 + 0.38 * Math.sin(this.feverPhase * 0.55);
      const centerAlpha = clamp(baseAlpha * 0.48 * slowPulse, 0, 0.24);
      const cx = this.width * 0.5;
      const cy = this.height * 0.52;
      const radius = Math.max(80, Math.hypot(this.width, this.height) * 0.56);
      const bgGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      bgGrad.addColorStop(0, primaryColor(centerAlpha));
      bgGrad.addColorStop(0.55, secondaryColor(centerAlpha * 0.38));
      bgGrad.addColorStop(1, primaryColor(0));
      ctx.globalAlpha = 1;
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // Bottom warm golden rising glow
    const bottomH = Math.max(36, this.height * 0.42);
    const bottomGrad = ctx.createLinearGradient(0, this.height, 0, this.height - bottomH);
    bottomGrad.addColorStop(0, primaryColor(baseAlpha));
    bottomGrad.addColorStop(0.45, secondaryColor(baseAlpha * 0.45));
    bottomGrad.addColorStop(1, primaryColor(0));
    ctx.globalAlpha = 1;
    ctx.fillStyle = bottomGrad;
    ctx.fillRect(0, this.height - bottomH, this.width, bottomH);

    // Soft side corner aura accents
    const sideW = Math.max(28, this.width * 0.16);
    const leftGrad = ctx.createLinearGradient(0, 0, sideW, 0);
    leftGrad.addColorStop(0, `rgba(${pal.auraGoldRgb}, ${(baseAlpha * 0.55).toFixed(3)})`);
    leftGrad.addColorStop(1, `rgba(${pal.auraGoldRgb}, 0)`);
    ctx.fillStyle = leftGrad;
    ctx.fillRect(0, 0, sideW, this.height);

    const rightGrad = ctx.createLinearGradient(this.width, 0, this.width - sideW, 0);
    rightGrad.addColorStop(0, `rgba(${pal.auraGoldRgb}, ${(baseAlpha * 0.55).toFixed(3)})`);
    rightGrad.addColorStop(1, `rgba(${pal.auraGoldRgb}, 0)`);
    ctx.fillStyle = rightGrad;
    ctx.fillRect(this.width - sideW, 0, sideW, this.height);
  }

  private drawUrgencyVignette(ctx: CanvasRenderingContext2D) {
    const pal = this.palette();
    const isFull = this.level === 'full';
    const pulse = isFull ? 0.42 + 0.58 * heartbeatPulse(this.vignettePhase) : 0.5;
    const edgeAlpha = (pal.isDark ? 0.26 : 0.2) * this.vignetteIntensity * pulse * (isFull ? 1 : 0.6);

    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const outerR = Math.hypot(cx, cy);
    const innerR = outerR * (0.56 - (isFull ? 0.05 * pulse : 0));

    const grad = ctx.createRadialGradient(cx, cy, Math.max(1, innerR), cx, cy, Math.max(2, outerR));
    grad.addColorStop(0, `rgba(${pal.vignetteRgb}, 0)`);
    grad.addColorStop(0.7, `rgba(${pal.vignetteRgb}, ${(edgeAlpha * 0.35).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${pal.vignetteRgb}, ${edgeAlpha.toFixed(3)})`);

    ctx.globalAlpha = 1;
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);
  }

  private drawBrushSlash(ctx: CanvasRenderingContext2D, s: BrushSlash) {
    const p = s.life / s.maxLife;
    const head = Math.min(1, p * 2.4);
    const tail = Math.max(0, (p - 0.22) / 0.78);
    const half = s.length * 0.5;
    const x0 = -half + s.length * tail;
    const x1 = -half + s.length * head;
    if (x1 <= x0 + 1) return;

    const midX = (x0 + x1) * 0.5;
    const w = s.thickness * (1 - p * 0.45);
    const alpha = (1 - p) * 0.62;

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.fillStyle = s.color;

    // Tapered calligraphic brush ribbon
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.quadraticCurveTo(midX, -s.curve - w, x1, 0);
    ctx.quadraticCurveTo(midX, -s.curve + w * 0.72, x0, 0);
    ctx.closePath();
    ctx.fill();

    // Subtle dry-brush (掠れ) companion bristle line
    if (s.dryBrush && p < 0.75) {
      ctx.globalAlpha = Math.max(0, alpha * 0.42);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = Math.max(0.8, w * 0.28);
      ctx.beginPath();
      ctx.moveTo(x0 + (x1 - x0) * 0.14, w * 0.9);
      ctx.quadraticCurveTo(midX, -s.curve + w * 1.35, x1 - (x1 - x0) * 0.08, w * 0.45);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawParticle(ctx: CanvasRenderingContext2D, pt: Particle, p: number) {
    const alpha = pt.kind === 'gold-leaf' || pt.kind === 'washi-confetti'
      ? (p < 0.12 ? p / 0.12 : 1 - (p - 0.12) / 0.88)
      : 1 - p;

    // Velocity trail for vivid+ hit particles
    if (pt.trail && pt.trail.length >= 2) {
      ctx.save();
      ctx.strokeStyle = pt.color;
      ctx.lineWidth = Math.max(0.8, pt.size * 0.55 * (1 - p * 0.5));
      ctx.globalAlpha = Math.max(0, alpha * 0.38);
      ctx.beginPath();
      ctx.moveTo(pt.trail[0].x, pt.trail[0].y);
      for (let i = 1; i < pt.trail.length; i++) {
        ctx.lineTo(pt.trail[i].x, pt.trail[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.globalAlpha = Math.max(0, alpha);

    if (pt.kind === 'washi-confetti') {
      const flip = Math.cos(pt.tilt);
      const scaleY = Math.max(0.22, Math.abs(flip));
      const w = pt.size * 1.65;
      const h = pt.size * 1.1 * scaleY;
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot);
      ctx.fillStyle = flip >= 0 ? pt.color : (pt.secondaryColor ?? pt.color);
      ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
      ctx.restore();
      return;
    }

    if (pt.kind === 'gold-leaf') {
      const flip = Math.cos(pt.tilt);
      const scaleY = Math.max(0.18, Math.abs(flip));
      const w = pt.size * 1.45;
      const h = pt.size * 0.95 * scaleY;
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot);
      ctx.fillStyle = flip >= 0 ? pt.color : (pt.secondaryColor ?? pt.color);
      ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
      ctx.restore();
      return;
    }

    if (pt.kind === 'spark') {
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(Math.atan2(pt.vy, pt.vx));
      ctx.fillStyle = pt.color;
      ctx.fillRect(-pt.size * 1.4, -pt.size * 0.42, pt.size * 2.8, pt.size * 0.84);
      ctx.restore();
      return;
    }

    // ink-drop: elongated organic ink droplet oriented along velocity
    const speed = Math.hypot(pt.vx, pt.vy);
    const stretch = clamp(1 + speed / 220, 1, 1.85);
    const r = pt.size * (1 - p * 0.35);
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(Math.atan2(pt.vy, pt.vx));
    ctx.scale(stretch, 1 / Math.sqrt(stretch));
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(0.4, r), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
