import { afterEach, describe, expect, it, vi } from 'vitest';
import { CanvasFx, type FxEvent, type ThemeName } from './canvas-fx';

function createMockContext() {
  const gradient = () => ({ addColorStop: vi.fn() });
  return {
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
}

function createMockCanvas(width = 800, height = 360) {
  const ctx = createMockContext();
  const rect = { left: 0, top: 0, width, height, right: width, bottom: height };
  const canvas = {
    width: 0,
    height: 0,
    parentElement: {
      getBoundingClientRect: () => rect,
    },
    getBoundingClientRect: () => rect,
    getContext: vi.fn(() => ctx),
  };
  return {
    canvas: canvas as unknown as HTMLCanvasElement,
    ctx,
  };
}

const originalRaf = globalThis.requestAnimationFrame;
const originalCancelRaf = globalThis.cancelAnimationFrame;

function installRafStub() {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  const raf = vi.fn((cb: FrameRequestCallback) => {
    const id = nextId++;
    callbacks.set(id, cb);
    return id;
  });
  const cancelRaf = vi.fn((id: number) => {
    callbacks.delete(id);
  });
  globalThis.requestAnimationFrame = raf;
  globalThis.cancelAnimationFrame = cancelRaf;
  return { raf, cancelRaf, callbacks };
}

afterEach(() => {
  globalThis.requestAnimationFrame = originalRaf;
  globalThis.cancelAnimationFrame = originalCancelRaf;
  vi.restoreAllMocks();
});

describe('CanvasFx (T1 kinetic Japanese modern dojo FX)', () => {
  it('mounts, resizes HiDPI canvas, and supports all legacy burst methods', () => {
    installRafStub();
    const { canvas, ctx } = createMockCanvas(640, 320);
    const fx = new CanvasFx();
    fx.mount(canvas);

    expect(canvas.width).toBe(640);
    expect(canvas.height).toBe(320);

    const themes: ThemeName[] = ['washi', 'sumi'];
    for (const t of themes) fx.setTheme(t);

    fx.burstKey(200, 120, { critical: false, fever: false, combo: 5 });
    fx.burstMiss(220, 120);
    fx.burstWord(320, 160, 180, { clean: true, fever: false, label: 'CLEAN +120' });
    fx.burstMilestone(320, 140, '50 CHAIN!', 'vermilion');

    const stats = fx.getStats();
    expect(stats.particles).toBeGreaterThan(0);
    expect(stats.slashes).toBeGreaterThan(0);
    expect(stats.rings).toBeGreaterThan(0);
    expect(stats.callouts).toBe(2);

    fx.step(0.016);
    expect(ctx.arc).toHaveBeenCalled();
    expect(ctx.quadraticCurveTo).toHaveBeenCalled();
    expect(ctx.fillRect).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalled();

    fx.unmount();
    expect(fx.getStats().particles).toBe(0);
    expect(fx.getStats().running).toBe(false);
  });

  it('dispatches unified FxEvent objects cleanly via emit()', () => {
    installRafStub();
    const { canvas } = createMockCanvas();
    const fx = new CanvasFx();
    fx.mount(canvas);

    const events: FxEvent[] = [
      { type: 'key', x: 100, y: 100, critical: false, fever: true, combo: 25 },
      { type: 'miss', x: 120, y: 100 },
      { type: 'word', x: 300, y: 150, width: 160, clean: true, fever: true, label: '+200' },
      { type: 'milestone', x: 300, y: 120, text: 'FEVER TIME!', accent: 'gold' },
      { type: 'fever', active: true },
      { type: 'urgency', remainingSec: 3.5 },
    ];

    for (const ev of events) fx.emit(ev);

    const stats = fx.getStats();
    expect(stats.particles).toBeGreaterThan(10);
    expect(stats.slashes).toBeGreaterThan(0);
    expect(stats.rings).toBeGreaterThan(0);
    expect(stats.callouts).toBe(2);

    fx.step(0.05);
    expect(fx.getStats().feverIntensity).toBeGreaterThan(0);
    expect(fx.getStats().vignetteIntensity).toBeGreaterThan(0);
  });

  it('triggers dual shockwaves and micro hit-stop on critical hits in full mode, with cooldown', () => {
    installRafStub();
    const { canvas, ctx } = createMockCanvas();
    const fx = new CanvasFx();
    fx.mount(canvas);

    fx.burstKey(250, 150, { critical: true, fever: false, combo: 10 });
    const afterCrit = fx.getStats();
    expect(afterCrit.rings).toBe(2);
    expect(afterCrit.slashes).toBe(1);
    expect(afterCrit.hitStopActive).toBe(true);

    // During hit-stop (first 16ms), impact flash draws while simulation pauses
    fx.step(0.016);
    expect(fx.getStats().hitStopActive).toBe(true);
    expect(ctx.createRadialGradient).toHaveBeenCalled();

    // After hit-stop expires (~32ms total), hit-stop releases
    fx.step(0.02);
    expect(fx.getStats().hitStopActive).toBe(false);

    // Immediate consecutive critical within cooldown does not re-freeze
    fx.burstKey(260, 150, { critical: true, fever: false, combo: 11 });
    expect(fx.getStats().hitStopActive).toBe(false);

    // Once cooldown (~140ms) elapses, hit-stop can trigger again
    for (let i = 0; i < 4; i++) fx.step(0.04);
    fx.burstKey(270, 150, { critical: true, fever: false, combo: 12 });
    expect(fx.getStats().hitStopActive).toBe(true);
  });

  it('disables hit-stop and reduces FX in subtle mode, and disables everything in off mode', () => {
    installRafStub();
    const { canvas, ctx } = createMockCanvas();
    const fx = new CanvasFx();
    fx.mount(canvas);

    fx.setLevel('subtle');
    fx.burstKey(200, 120, { critical: true, fever: true, combo: 40 });
    const subtleStats = fx.getStats();
    expect(subtleStats.hitStopActive).toBe(false);
    expect(subtleStats.rings).toBe(1);
    expect(subtleStats.slashes).toBe(0);

    fx.setLevel('off');
    ctx.clearRect.mockClear();
    fx.burstKey(200, 120, { critical: true, fever: true, combo: 40 });
    fx.setFever(true);
    fx.setRemainingTime(2);
    fx.step(0.016);

    const offStats = fx.getStats();
    expect(offStats.particles).toBe(0);
    expect(offStats.rings).toBe(0);
    expect(offStats.feverIntensity).toBe(0);
    expect(offStats.vignetteIntensity).toBe(0);
    expect(offStats.running).toBe(false);
  });

  it('renders FEVER background aura with smooth fade-in/out and ambient gold-leaf flutter', () => {
    installRafStub();
    const { canvas, ctx } = createMockCanvas(800, 400);
    const fx = new CanvasFx();
    fx.mount(canvas);

    fx.setFever(true);
    for (let i = 0; i < 10; i++) fx.step(0.05);

    expect(fx.getStats().feverIntensity).toBeGreaterThan(0.5);
    expect(fx.getStats().particles).toBeGreaterThan(0);
    expect(ctx.createLinearGradient).toHaveBeenCalled();

    // Turning off FEVER smoothly fades aura back to 0
    fx.setFever(false);
    for (let i = 0; i < 60; i++) fx.step(0.05);

    expect(fx.getStats().feverIntensity).toBe(0);
    expect(fx.getStats().particles).toBe(0);
  });

  it('renders pulsing vignette only when remaining time is within (0, 5] seconds', () => {
    installRafStub();
    const { canvas, ctx } = createMockCanvas(800, 400);
    const fx = new CanvasFx();
    fx.mount(canvas);

    // Above 5s -> no vignette
    fx.setRemainingTime(12);
    fx.step(0.05);
    expect(fx.getStats().vignetteIntensity).toBe(0);
    expect(ctx.createRadialGradient).not.toHaveBeenCalled();

    // At 4.0s -> vignette activates and draws radial gradient
    fx.setRemainingTime(4.0);
    for (let i = 0; i < 8; i++) fx.step(0.05);
    const midIntensity = fx.getStats().vignetteIntensity;
    expect(midIntensity).toBeGreaterThan(0.2);
    expect(ctx.createRadialGradient).toHaveBeenCalled();

    // Closer to 0s (1.0s) -> higher urgency intensity
    fx.setRemainingTime(1.0);
    for (let i = 0; i < 15; i++) fx.step(0.05);
    expect(fx.getStats().vignetteIntensity).toBeGreaterThan(midIntensity);

    // Cleared / time up (0 or null) -> fades back to 0
    fx.setRemainingTime(null);
    for (let i = 0; i < 40; i++) fx.step(0.05);
    expect(fx.getStats().vignetteIntensity).toBe(0);
  });

  it('caps total particle count under extreme rapid keystrokes', () => {
    installRafStub();
    const { canvas } = createMockCanvas();
    const fx = new CanvasFx();
    fx.mount(canvas);

    for (let i = 0; i < 60; i++) {
      fx.burstKey(100 + i, 120, { critical: true, fever: true, combo: i });
    }

    expect(fx.getStats().particles).toBeLessThanOrEqual(180);
    expect(fx.getStats().rings).toBeLessThanOrEqual(16);
    expect(fx.getStats().slashes).toBeLessThanOrEqual(18);
  });

  describe('T15 intensity scaling, trails, edge pulse, confetti & frame-drop throttling', () => {
    it('roughly doubles hit particles and draws velocity trails in vivid mode', () => {
      installRafStub();
      const { canvas: c1 } = createMockCanvas();
      const stdFx = new CanvasFx();
      stdFx.mount(c1);
      stdFx.setIntensity('standard');
      stdFx.burstKey(200, 120, { critical: false, fever: false, combo: 5 });
      const stdCount = stdFx.getStats().particles;

      const { canvas: c2, ctx: vividCtx } = createMockCanvas();
      const vividFx = new CanvasFx();
      vividFx.mount(c2);
      vividFx.setIntensity('vivid');
      vividFx.burstKey(200, 120, { critical: false, fever: false, combo: 5 });
      const vividCount = vividFx.getStats().particles;

      expect(vividCount).toBe(stdCount * 2);

      // Stepping records trail points and renders stroke lines
      vividFx.step(0.016);
      vividFx.step(0.016);
      expect(vividCtx.lineTo).toHaveBeenCalled();
      expect(vividCtx.stroke).toHaveBeenCalled();
    });

    it('triggers 3-ring ripple and screen-edge light pulse on major milestones', () => {
      installRafStub();
      const { canvas, ctx } = createMockCanvas(800, 360);
      const fx = new CanvasFx();
      fx.mount(canvas);
      fx.setIntensity('vivid');

      fx.burstMilestone(400, 180, '100 CHAIN!', 'vermilion', { edgePulse: true });
      expect(fx.getStats().rings).toBe(3);
      expect(fx.getStats().edgePulses).toBe(1);

      fx.step(0.016);
      expect(ctx.createLinearGradient).toHaveBeenCalled();

      // Pulse expires cleanly after maxLife
      for (let i = 0; i < 40; i++) fx.step(0.016);
      expect(fx.getStats().edgePulses).toBe(0);
    });

    it('spawns washi confetti on word completion and scales with vivid intensity', () => {
      installRafStub();
      const { canvas: c1 } = createMockCanvas();
      const stdFx = new CanvasFx();
      stdFx.mount(c1);
      stdFx.setIntensity('standard');
      stdFx.burstWord(320, 160, 160, { clean: false, fever: false, label: '+50' });
      const stdParticles = stdFx.getStats().particles;

      const { canvas: c2 } = createMockCanvas();
      const vividFx = new CanvasFx();
      vividFx.mount(c2);
      vividFx.setIntensity('vivid');
      vividFx.burstWord(320, 160, 160, { clean: false, fever: false, label: '+50' });
      const vividParticles = vividFx.getStats().particles;

      // Standard has ink(5) + confetti(4) = 9; vivid doubles both to 18
      expect(stdParticles).toBe(9);
      expect(vividParticles).toBe(18);
    });

    it('automatically throttles particle spawn counts when sustained frame drops occur', () => {
      installRafStub();
      const { canvas } = createMockCanvas();
      const fx = new CanvasFx();
      fx.mount(canvas);
      fx.setIntensity('vivid');

      // Trigger sustained frame drops (>28ms x 3)
      fx.step(0.04);
      fx.step(0.04);
      fx.step(0.04);
      expect(fx.getStats().throttleScale).toBe(0.5);

      fx.burstKey(200, 120, { critical: false, fever: false, combo: 5 });
      expect(fx.getStats().particles).toBe(5); // 5 * 2.0 * 0.5 = 5
    });
  });
});
