import { comboLabel, comboMultiplier } from '../game/score';
import { computeSpeedMetrics, evaluateGhostPace } from '../game/ghost';

export interface PlayHudUpdate {
  started: boolean;
  score: number;
  previousBestScore: number | null;
  elapsedMs: number;
  totalDurationMs: number;
  correctKeys: number;
  chain: number;
  feverGauge: number;
  feverActive: boolean;
}

/**
 * Enhanced live HUD widget providing:
 * - Personal-best ghost racing bar
 * - Dual WPM / KPS meter
 * - Glowing FEVER gauge feedback
 * - Combo title banner announcements
 */
export class PlayHudController {
  private container: HTMLElement | null = null;
  private ghostWrap: HTMLElement | null = null;
  private ghostPlayerBar: HTMLElement | null = null;
  private ghostMarker: HTMLElement | null = null;
  private ghostDeltaEl: HTMLElement | null = null;
  private speedFillEl: HTMLElement | null = null;
  private speedTextEl: HTMLElement | null = null;
  private feverBarEl: HTMLElement | null = null;
  private comboBannerEl: HTMLElement | null = null;
  private lastComboTitle = '';
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;

  mount(container: HTMLElement | null): void {
    this.unmount();
    if (!container) return;
    this.container = container;
    container.innerHTML = `
      <div class="play-hud-ext">
        <div class="ghost-race" id="hud-ghost-race" hidden>
          <div class="ghost-race-head">
            <span class="small muted">自己ベスト並走</span>
            <span class="mono small" id="hud-ghost-delta">PB ±0</span>
          </div>
          <div class="ghost-track" style="position:relative;height:6px;border-radius:999px;background:var(--bg-recess);overflow:hidden">
            <div id="hud-ghost-player" style="height:100%;width:0%;background:var(--jade);transition:width 0.1s linear"></div>
            <div id="hud-ghost-marker" title="自己ベストペース" style="position:absolute;top:0;bottom:0;left:0%;width:3px;background:var(--gold);transform:translateX(-50%)"></div>
          </div>
        </div>

        <div class="speed-meter-wrap" style="display:flex;align-items:center;gap:0.6rem">
          <div style="flex:1;height:5px;border-radius:999px;background:var(--bg-recess);overflow:hidden">
            <div id="hud-speed-fill" style="height:100%;width:0%;background:var(--accent);transition:width 0.12s linear"></div>
          </div>
          <span class="mono small" id="hud-speed-wpm">0.0 KPS / 0 WPM</span>
        </div>

        <div class="fever-glow-bar" style="height:4px;border-radius:999px;background:var(--bg-recess);overflow:hidden">
          <div id="hud-fever-glow" style="height:100%;width:0%;background:var(--accent);transition:width 0.08s linear,box-shadow 0.2s ease"></div>
        </div>

        <div class="combo-title-banner" id="hud-combo-banner" aria-live="polite" hidden
             style="text-align:center;font-family:var(--font-mono);font-size:0.8rem;font-weight:700;padding:0.2rem 0.65rem;border-radius:999px;background:var(--gold-soft);color:var(--gold)"></div>
      </div>
    `;

    this.ghostWrap = container.querySelector('#hud-ghost-race');
    this.ghostPlayerBar = container.querySelector('#hud-ghost-player');
    this.ghostMarker = container.querySelector('#hud-ghost-marker');
    this.ghostDeltaEl = container.querySelector('#hud-ghost-delta');
    this.speedFillEl = container.querySelector('#hud-speed-fill');
    this.speedTextEl = container.querySelector('#hud-speed-wpm');
    this.feverBarEl = container.querySelector('#hud-fever-glow');
    this.comboBannerEl = container.querySelector('#hud-combo-banner');
  }

  unmount(): void {
    if (this.bannerTimer) {
      clearTimeout(this.bannerTimer);
      this.bannerTimer = null;
    }
    this.lastComboTitle = '';
    if (this.container) this.container.innerHTML = '';
    this.container = null;
    this.ghostWrap = null;
    this.ghostPlayerBar = null;
    this.ghostMarker = null;
    this.ghostDeltaEl = null;
    this.speedFillEl = null;
    this.speedTextEl = null;
    this.feverBarEl = null;
    this.comboBannerEl = null;
  }

  update(data: PlayHudUpdate): void {
    if (!this.container) return;

    // 1. Ghost racing bar
    const ghost = evaluateGhostPace({
      previousBestScore: data.previousBestScore,
      currentScore: data.score,
      elapsedMs: data.elapsedMs,
      totalDurationMs: data.totalDurationMs,
      started: data.started,
    });
    if (this.ghostWrap && this.ghostPlayerBar && this.ghostMarker && this.ghostDeltaEl) {
      this.ghostWrap.hidden = !ghost.active;
      if (ghost.active) {
        this.ghostPlayerBar.style.width = `${ghost.playerPct.toFixed(1)}%`;
        this.ghostPlayerBar.style.background = ghost.status === 'behind' ? 'var(--accent)' : 'var(--jade)';
        this.ghostMarker.style.left = `${ghost.ghostPct.toFixed(1)}%`;
        this.ghostDeltaEl.textContent = `PB ${ghost.deltaScore >= 0 ? '+' : ''}${ghost.deltaScore.toLocaleString()}`;
      }
    }

    // 2. WPM / KPS meter
    const speed = computeSpeedMetrics(data.correctKeys, data.elapsedMs, data.started);
    if (this.speedFillEl && this.speedTextEl) {
      this.speedFillEl.style.width = `${(speed.ratio * 100).toFixed(1)}%`;
      this.speedTextEl.textContent = `${speed.kps.toFixed(1)} KPS / ${Math.round(speed.wpm)} WPM`;
    }

    // 3. FEVER gauge glow
    if (this.feverBarEl) {
      this.feverBarEl.style.width = `${Math.max(0, Math.min(100, data.feverGauge)).toFixed(1)}%`;
      this.feverBarEl.style.background = data.feverActive ? 'var(--gold)' : 'var(--accent)';
      this.feverBarEl.style.boxShadow = data.feverActive
        ? '0 0 12px var(--gold), 0 0 4px var(--gold)'
        : 'none';
    }

    // 4. Combo title banner on tier transition
    const title = comboLabel(data.chain, data.feverActive);
    if (title && title !== this.lastComboTitle && this.comboBannerEl) {
      const mult = comboMultiplier(data.chain, data.feverActive);
      this.comboBannerEl.textContent = `${title}  ×${mult.toFixed(mult % 1 === 0 ? 1 : 2)}`;
      this.comboBannerEl.hidden = false;
      if (this.bannerTimer) clearTimeout(this.bannerTimer);
      this.bannerTimer = setTimeout(() => {
        if (this.comboBannerEl) this.comboBannerEl.hidden = true;
      }, 2200);
    }
    this.lastComboTitle = title;
  }

  pulseBeat(): void {
    if (!this.feverBarEl) return;
    this.feverBarEl.style.filter = 'brightness(1.25)';
    setTimeout(() => {
      if (this.feverBarEl) this.feverBarEl.style.filter = '';
    }, 110);
  }
}
