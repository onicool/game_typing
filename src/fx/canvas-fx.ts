/** HiDPI 60fps Canvas kinetic particles, shockwaves and floating callouts. */

export type FxLevel = 'full' | 'subtle' | 'off';
export type ThemeName = 'washi' | 'sumi';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  shape: 'circle' | 'spark';
}

interface Ring {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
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

interface Sweep {
  x: number;
  y: number;
  width: number;
  life: number;
  maxLife: number;
  color: string;
}

interface Palette {
  ink: string;
  jade: string;
  vermilion: string;
  gold: string;
  miss: string;
}

const WASHI_PALETTE: Palette = {
  ink: '#2d2824',
  jade: '#0f8b6d',
  vermilion: '#d94826',
  gold: '#d98218',
  miss: '#c92a2a',
};

const SUMI_PALETTE: Palette = {
  ink: '#eae2d6',
  jade: '#2dd4a8',
  vermilion: '#ff6b4a',
  gold: '#f5b041',
  miss: '#ff5252',
};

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
  private theme: ThemeName = 'washi';
  private feverActive = false;
  private emberAcc = 0;

  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private callouts: Callout[] = [];
  private sweeps: Sweep[] = [];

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
    if (level === 'off') this.clear();
  }

  setTheme(theme: ThemeName) {
    this.theme = theme;
  }

  setFever(active: boolean) {
    this.feverActive = active;
    if (active && this.level !== 'off') this.wake();
  }

  clear() {
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    this.particles.length = 0;
    this.rings.length = 0;
    this.callouts.length = 0;
    this.sweeps.length = 0;
    if (this.ctx && this.canvas) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  private palette(): Palette {
    return this.theme === 'sumi' ? SUMI_PALETTE : WASHI_PALETTE;
  }

  private resize() {
    if (!this.canvas) return;
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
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

  burstKey(clientX: number, clientY: number, opts: { critical: boolean; fever: boolean; combo: number }) {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const pal = this.palette();
    const count = this.level === 'subtle' ? (opts.critical ? 4 : 2) : (opts.critical ? 12 : opts.fever ? 8 : 5);
    const color = opts.fever ? pal.gold : opts.critical ? pal.vermilion : opts.combo >= 30 ? pal.jade : pal.ink;

    for (let i = 0; i < count; i++) {
      const angle = -Math.PI + Math.random() * Math.PI * 2;
      const speed = (opts.critical ? 90 : 55) + Math.random() * 110;
      this.particles.push({
        x: pt.x,
        y: pt.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 24,
        size: opts.critical ? 3.2 : 2.2,
        life: 0,
        maxLife: 0.28 + Math.random() * 0.16,
        color,
        shape: opts.critical ? 'spark' : 'circle',
      });
    }

    if (opts.critical && this.level === 'full') {
      this.rings.push({
        x: pt.x,
        y: pt.y,
        radius: 6,
        maxRadius: 34,
        life: 0,
        maxLife: 0.32,
        color: pal.gold,
      });
    }
    this.wake();
  }

  burstMiss(clientX: number, clientY: number) {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const pal = this.palette();
    const count = this.level === 'subtle' ? 2 : 5;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 45 + Math.random() * 65;
      this.particles.push({
        x: pt.x,
        y: pt.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 2.5,
        life: 0,
        maxLife: 0.25,
        color: pal.miss,
        shape: 'spark',
      });
    }
    this.wake();
  }

  burstWord(clientX: number, clientY: number, width: number, opts: { clean: boolean; fever: boolean; label: string }) {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const pal = this.palette();
    const color = opts.fever ? pal.gold : opts.clean ? pal.jade : pal.ink;

    if (this.level === 'full') {
      this.sweeps.push({
        x: pt.x - width * 0.5,
        y: pt.y,
        width: Math.max(80, width),
        life: 0,
        maxLife: 0.34,
        color,
      });
    }

    const sparks = this.level === 'subtle' ? 4 : (opts.clean ? 14 : 7);
    for (let i = 0; i < sparks; i++) {
      const px = pt.x + (Math.random() - 0.5) * Math.max(40, width * 0.8);
      this.particles.push({
        x: px,
        y: pt.y,
        vx: (Math.random() - 0.5) * 90,
        vy: -40 - Math.random() * 90,
        size: opts.clean ? 3.2 : 2.3,
        life: 0,
        maxLife: 0.36 + Math.random() * 0.2,
        color,
        shape: opts.clean ? 'spark' : 'circle',
      });
    }

    if (opts.label) {
      this.callouts.push({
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

  burstMilestone(clientX: number, clientY: number, text: string, accent: 'vermilion' | 'gold' | 'jade' = 'gold') {
    if (this.level === 'off' || !this.canvas) return;
    const pt = this.toLocal(clientX, clientY);
    if (!pt) return;
    const pal = this.palette();
    const color = pal[accent];

    if (this.level === 'full') {
      this.rings.push({
        x: pt.x,
        y: pt.y,
        radius: 10,
        maxRadius: 78,
        life: 0,
        maxLife: 0.45,
        color,
      });
      for (let i = 0; i < 18; i++) {
        const angle = (Math.PI * 2 * i) / 18;
        const speed = 90 + Math.random() * 120;
        this.particles.push({
          x: pt.x,
          y: pt.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 20,
          size: 3.4,
          life: 0,
          maxLife: 0.48,
          color: i % 2 === 0 ? color : pal.vermilion,
          shape: 'spark',
        });
      }
    }

    this.callouts.push({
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
    if (this.raf || !this.canvas || !this.ctx) return;
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastT) / 1000));
    this.lastT = now;

    if (this.feverActive && this.level === 'full') {
      this.emberAcc += dt;
      while (this.emberAcc >= 0.08) {
        this.emberAcc -= 0.08;
        const pal = this.palette();
        this.particles.push({
          x: Math.random() * this.width,
          y: this.height - 6,
          vx: (Math.random() - 0.5) * 28,
          vy: -45 - Math.random() * 55,
          size: 2.2,
          life: 0,
          maxLife: 0.8 + Math.random() * 0.4,
          color: Math.random() < 0.6 ? pal.gold : pal.vermilion,
          shape: 'circle',
        });
      }
    }

    this.stepAndDraw(dt);

    const alive = this.particles.length || this.rings.length || this.callouts.length || this.sweeps.length || (this.feverActive && this.level === 'full');
    if (alive && this.level !== 'off') {
      this.raf = requestAnimationFrame(this.frame);
    } else {
      this.raf = 0;
    }
  };

  private stepAndDraw(dt: number) {
    const ctx = this.ctx;
    if (!ctx || !this.canvas) return;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // Sweeps
    for (let i = this.sweeps.length - 1; i >= 0; i--) {
      const s = this.sweeps[i];
      s.life += dt;
      if (s.life >= s.maxLife) { this.sweeps.splice(i, 1); continue; }
      const p = s.life / s.maxLife;
      ctx.globalAlpha = (1 - p) * 0.42;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.5 * (1 - p * 0.5);
      ctx.beginPath();
      ctx.moveTo(s.x + s.width * p * 0.35, s.y);
      ctx.lineTo(s.x + s.width * (0.4 + p * 0.65), s.y);
      ctx.stroke();
    }

    // Rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) { this.rings.splice(i, 1); continue; }
      const p = r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - p, 3);
      ctx.globalAlpha = (1 - p) * 0.72;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2.2 * (1 - p * 0.4);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius + (r.maxRadius - r.radius) * eased, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) { this.particles.splice(i, 1); continue; }
      const p = pt.life / pt.maxLife;
      pt.vy += 170 * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = pt.color;
      if (pt.shape === 'spark') {
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(Math.atan2(pt.vy, pt.vx));
        ctx.fillRect(-pt.size * 1.4, -pt.size * 0.45, pt.size * 2.8, pt.size * 0.9);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * (1 - p * 0.35), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Callouts
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.life += dt;
      if (c.life >= c.maxLife) { this.callouts.splice(i, 1); continue; }
      const p = c.life / c.maxLife;
      c.y += c.vy * dt * (1 - p * 0.6);
      const alpha = p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85;
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = `700 ${Math.round(14 * c.scale)}px "JetBrains Mono", "Zen Kaku Gothic New", monospace`;
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, c.x, c.y);
    }

    ctx.restore();
  }
}
