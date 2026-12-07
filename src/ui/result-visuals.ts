import type { RunTimelineSample } from '../app/contracts';

export interface ResultCardSummary {
  courseLabel: string;
  grade: string;
  title: string;
  score: number;
  keysPerSec: number;
  accuracy: number;
  maxChain: number;
  isNewRecord?: boolean;
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Triggers the ceremonial seal-stamp animation on the result rank seal.
 */
export function animateRankStamp(sealEl: HTMLElement | null): void {
  if (!sealEl || prefersReducedMotion()) return;
  sealEl.classList.remove('is-stamping');
  void sealEl.offsetWidth;
  sealEl.classList.add('is-stamping');
}

/**
 * Smoothly counts up a numeric readout from 0 to target.
 */
export function animateCountUp(
  el: HTMLElement | null,
  target: number,
  format: (value: number) => string,
  durationMs = 520,
): void {
  if (!el) return;
  if (prefersReducedMotion() || durationMs <= 0 || typeof requestAnimationFrame !== 'function') {
    el.textContent = format(target);
    return;
  }
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / durationMs);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = format(target * eased);
    if (t < 1) requestAnimationFrame(step);
    else el.textContent = format(target);
  };
  requestAnimationFrame(step);
}

/**
 * Renders an inline SVG sparkline showing typing speed (KPS) & FEVER bands across the run.
 */
export function renderRunSparkline(samples: readonly RunTimelineSample[]): string {
  if (samples.length < 2) {
    return '<p class="small muted">スパークライン表示には十分な打鍵サンプルが必要です。</p>';
  }
  const width = 420;
  const height = 96;
  const padX = 12;
  const padY = 12;
  const maxKps = Math.max(4, ...samples.map(s => s.keysPerSec));
  const peak = samples.reduce((a, b) => (b.keysPerSec > a.keysPerSec ? b : a), samples[0]);

  const coords = samples.map((s, i) => {
    const x = padX + (i / (samples.length - 1)) * (width - padX * 2);
    const y = height - padY - (s.keysPerSec / maxKps) * (height - padY * 2);
    return { x, y, sample: s };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${height - padY} L${coords[0].x.toFixed(1)},${height - padY} Z`;

  const feverBands = coords
    .filter(c => c.sample.fever)
    .map(c => `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.5" class="spark-fever-dot" />`)
    .join('');

  return `
    <div class="result-spark-card">
      <div class="section-head" style="margin-bottom:0.35rem">
        <h2 style="font-size:0.94rem">ラン内スピード推移</h2>
        <span class="small mono muted">ピーク ${peak.keysPerSec.toFixed(1)} 打/秒</span>
      </div>
      <svg class="result-sparkline" viewBox="0 0 ${width} ${height}" role="img" aria-label="ラン内スピード推移スパークライン">
        <path d="${areaPath}" class="spark-area" />
        <path d="${linePath}" class="spark-line" />
        ${feverBands}
      </svg>
    </div>
  `;
}

/**
 * Renders a shareable PNG result card on an offscreen canvas and copies it to clipboard
 * (falling back to PNG download when ClipboardItem is unavailable).
 */
export async function copyResultCardImage(summary: ResultCardSummary): Promise<'copied' | 'downloaded' | 'failed'> {
  if (typeof document === 'undefined') return 'failed';
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 500;
  const ctx = canvas.getContext('2d');
  if (!ctx) return 'failed';

  // Background (Japanese modern dark ink card)
  ctx.fillStyle = '#181615';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle gold/vermilion top accent bar
  ctx.fillStyle = '#ef6340';
  ctx.fillRect(0, 0, canvas.width, 8);

  // Header
  ctx.fillStyle = '#b2a89d';
  ctx.font = '700 20px sans-serif';
  ctx.fillText('快打 — KAIDA  TYPING RESULT', 48, 64);

  ctx.fillStyle = '#f0ebe3';
  ctx.font = '700 28px sans-serif';
  ctx.fillText(summary.courseLabel, 48, 108);

  // Rank seal box
  ctx.strokeStyle = '#f5b041';
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 148, 160, 160);
  ctx.fillStyle = '#f5b041';
  ctx.font = '900 72px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(summary.grade, 128, 240);
  ctx.font = '700 20px sans-serif';
  ctx.fillText(summary.title, 128, 282);
  ctx.textAlign = 'left';

  // Metrics
  const metrics = [
    ['SCORE', summary.score.toLocaleString()],
    ['SPEED', `${summary.keysPerSec.toFixed(2)} KPS`],
    ['ACCURACY', `${(summary.accuracy * 100).toFixed(1)}%`],
    ['MAX CHAIN', `${summary.maxChain}`],
  ];
  metrics.forEach(([label, val], idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 260 + col * 320;
    const y = 185 + row * 120;
    ctx.fillStyle = '#8a8178';
    ctx.font = '700 18px monospace';
    ctx.fillText(label, x, y);
    ctx.fillStyle = '#f0ebe3';
    ctx.font = '700 46px monospace';
    ctx.fillText(val, x, y + 52);
  });

  if (summary.isNewRecord) {
    ctx.fillStyle = '#f5b041';
    ctx.font = '700 22px monospace';
    ctx.fillText('★ NEW RECORD!', 48, 360);
  }

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return 'failed';

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return 'copied';
    }
  } catch {
    // Fall through to download fallback
  }

  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kaida-result-${summary.grade}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}
