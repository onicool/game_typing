/** HiDPI 60fps Canvas kinetic FX — Japanese modern dojo aesthetics (墨しぶき・筆致スラッシュ・金箔舞い・衝撃波・FEVERオーラ・鼓動ビネット). */

export type FxLevel = 'full' | 'subtle' | 'off';
export type ThemeName = 'washi' | 'sumi';
export type FxTheme = ThemeName | 'ai' | 'sakura' | 'yoru';
export type FxAccent = 'vermilion' | 'gold' | 'jade';

export type FxEvent =
  | { type: 'key'; x: number; y: number; critical: boolean; fever: boolean; combo: number }
  | { type: 'miss'; x: number; y: number }
  | { type: 'word'; x: number; y: number; width: number; clean: boolean; fever: boolean; label: string }
  | { type: 'milestone'; x: number; y: number; text: string; accent?: FxAccent }
  | { type: 'fever'; active: boolean }
  | { type: 'urgency'; remainingSec: number | null };

export interface FxStats {
  particles: number;
  rings: number;
  slashes: number;
  callouts: number;
  feverIntensity: number;
  vignetteIntensity: number;
  hitStopActive: boolean;
  running: boolean;
}

type ParticleKind = 'ink-drop' | 'gold-leaf' | 'spark';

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
}

interface Palette {
  ink: string;
  jade: string;
  vermilion: string;
  gold: string;
  goldLight: string;
  miss: string;
  auraGoldRgb: string;
  auraVermilionRgb: string;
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
    miss: '#c92a2a',
    auraGoldRgb: '217, 130, 24',
    auraVermilionRgb: '217, 72, 38',
    vignetteRgb: '201, 42, 42',
    isDark: false,
  },
  sumi: {
    ink: '#eae2d6',
    jade: '#2dd4a8',
    vermilion: '#ff6b4a',
    gold: '#f5b041',
    goldLight: '#ffe08a',
    miss: '#ff5252',
    auraGoldRgb: '245, 176, 65',
    auraVermilionRgb: '239, 99, 64',
    vignetteRgb: '255, 82, 82',
    isDark: true,
  },
  ai: {
    ink: '#e8eef5',
    jade: '#38d3b5',
    vermilion: '#f06a4d',
    gold: '#eab34b',
    goldLight: '#fce09b',
    miss: '#ff5c5c',
    auraGoldRgb: '234, 179, 75',
    auraVermilionRgb: '56, 211, 181',
    vignetteRgb: '240, 106, 77',
    isDark: true,
  },
  sakura: {
    ink: '#3a2a2d',
    jade: '#158a6e',
    vermilion: '#d44d68',
    gold: '#d48a29',
    goldLight: '#f6d083',
    miss: '#c92a42',
    auraGoldRgb: '212, 138, 41',
    auraVermilionRgb: '212, 77, 104',
    vignetteRgb: '201, 42, 66',
    isDark: false,
  },
  yoru: {
    ink: '#f1e7ef',
    jade: '#3fe0c5',
    vermilion: '#ff5d8f',
    gold: '#f7b955',
    goldLight: '#ffe5a3',
    miss: '#ff4d6d',
    auraGoldRgb: '247, 185, 85',
    auraVermilionRgb: '255, 93, 143',
    vignetteRgb: '255, 77, 109',
    isDark: true,
  },
};

const MAX_PARTICLES = 180;
const MAX_RINGS = 16;
const MAX_SLASHES = 18;
const MAX_CALLOUTS = 12;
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
  private theme: FxTheme = 'washi';

  private feverActive = false;
  private feverIntensity = 0;
  private feverPhase = 0;
  private leafAcc = 0;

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
        this.burstMilestone(event.x, event.y, event.text, event.accent);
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
    this.feverIntensity = 0;
    this.vignetteIntensity = 0;
    this.remainingSec = null;
    this.leafAcc = 0;
    this.hitStopTimer = 0;
    this.hitStopCooldown = 0;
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
      feverIntensity: this.feverIntensity,
      vignetteIntensity: this.vignetteIntensity,
      hitStopActive: this.hitStopTimer > 0,
      running: this.raf !== 0,
    };
  }

  private palette(): Palette {
    return PALETTES[this.theme] ?? PALETTES.washi;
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

  private spawnInkSplatter(x: number, y: number, count: number, color: string, speedBase: number, sizeBase: number) {
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI + Math.random() * Math.PI * 2;
      const speed = speedBase + Math.random() * (speedBase * 1.45);
      const isSatellite = i % 3 === 0;
      this.pushParticle({
        x: x + (Math.random() - 0.5) * 4,
        y: y + (Math.random() - 0.5) * 4,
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

  burstKey(clientX: number, clientY: number, opts: { critical: boolean; fever: boolean; combo: number }) {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const pal = this.palette();
    const isFull = this.level === 'full';
    const primaryColor = opts.fever
      ? pal.gold
      : opts.critical
        ? pal.vermilion
        : opts.combo >= 30
          ? pal.jade
          : pal.ink;

    // 墨しぶき (ink splatter)
    const inkCount = isFull ? (opts.critical ? 9 : opts.fever ? 6 : 5) : (opts.critical ? 3 : 2);
    this.spawnInkSplatter(
      pt.x,
      pt.y,
      inkCount,
      opts.critical ? pal.vermilion : primaryColor,
      opts.critical ? 88 : 54,
      opts.critical ? 3.1 : 2.3,
    );

    // 金箔舞い (gold leaf flutter on FEVER or critical hits)
    if (opts.fever || opts.critical) {
      const leafCount = isFull ? (opts.critical ? 5 : 3) : 1;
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
          radius: 18,
          color: pal.goldLight,
          life: 0,
          maxLife: 0.11,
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
    const isFull = this.level === 'full';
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
    const inkCount = isFull ? (opts.clean ? 8 : 5) : 3;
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

    // 金箔舞い on clean or fever word clears
    if (opts.clean || opts.fever) {
      const leafCount = isFull ? (opts.fever ? 10 : 6) : 2;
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

  burstMilestone(clientX: number, clientY: number, text: string, accent: FxAccent = 'gold') {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const pal = this.palette();
    const color = pal[accent];

    if (this.level === 'full') {
      this.pushRing({
        x: pt.x,
        y: pt.y,
        radius: 10,
        maxRadius: 84,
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
        maxRadius: 58,
        life: 0,
        maxLife: 0.42,
        delay: 0.06,
        lineWidth: 1.6,
        color: pal.vermilion,
      });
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

      // Radial sparks + drifting gold leaves
      for (let i = 0; i < 12; i++) {
        const angle = (Math.PI * 2 * i) / 12;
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
        });
      }
      this.spawnGoldLeaf(pt.x, pt.y, 10, 48, 150, -110, -20, 0.65, 1.05);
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

  private wake() {
    if (this.raf || !this.canvas || !this.ctx || typeof requestAnimationFrame === 'undefined') return;
    this.lastT = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastT) / 1000));
    this.lastT = now;

    this.step(dt);

    if (this.shouldKeepRunning()) {
      this.raf = requestAnimationFrame(this.frame);
    } else {
      this.raf = 0;
    }
  };

  /** Advances simulation by dt seconds and renders one frame. */
  step(dt: number) {
    if (this.level === 'off') return;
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
      this.leafAcc += simDt;
      while (this.leafAcc >= 0.095) {
        this.leafAcc -= 0.095;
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

    // 1. FEVER background perimeter aura (kept subtle & border-anchored for prompt legibility)
    if (this.feverIntensity > 0.001) {
      this.drawFeverAura(ctx);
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
      ctx.globalAlpha = (1 - p) * 0.42;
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

    // 6. Particles (ink-drop, gold-leaf, spark)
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

  private drawFeverAura(ctx: CanvasRenderingContext2D) {
    const pal = this.palette();
    const isFull = this.level === 'full';
    const breathe = isFull ? 0.82 + 0.18 * Math.sin(this.feverPhase) : 0.72;
    const baseAlpha = (pal.isDark ? 0.2 : 0.14) * this.feverIntensity * breathe * (isFull ? 1 : 0.65);

    // Bottom warm golden rising glow
    const bottomH = Math.max(36, this.height * 0.42);
    const bottomGrad = ctx.createLinearGradient(0, this.height, 0, this.height - bottomH);
    bottomGrad.addColorStop(0, `rgba(${pal.auraGoldRgb}, ${baseAlpha.toFixed(3)})`);
    bottomGrad.addColorStop(0.45, `rgba(${pal.auraVermilionRgb}, ${(baseAlpha * 0.45).toFixed(3)})`);
    bottomGrad.addColorStop(1, `rgba(${pal.auraGoldRgb}, 0)`);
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
    const alpha = pt.kind === 'gold-leaf'
      ? (p < 0.12 ? p / 0.12 : 1 - (p - 0.12) / 0.88)
      : 1 - p;
    ctx.globalAlpha = Math.max(0, alpha);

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
