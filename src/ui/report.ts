import { FINGER } from '../stats/layout';
import type { KeyStat, Report, Severity } from '../stats/types';

export const PRACTICE_KEYS_HINT = '[1]–[8] 弱点練習';

const ROWS = ['1234567890-^', 'qwertyuiop@[', 'asdfghjkl;:]', 'zxcvbnm,./'];
const ROW_INDENT = [0, 26, 40, 62];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const SEVERITY_CLASS: Record<Severity, string> = {
  CRITICAL: 'sev-crit', HIGH: 'sev-high', MED: 'sev-med', LOW: 'sev-low', INVESTIGATING: 'sev-inv',
};
const SEVERITY_LABEL: Record<Severity, string> = {
  CRITICAL: '最優先', HIGH: '高', MED: '中', LOW: '低', INVESTIGATING: '確認中',
};
const HAND_FINGER_LABEL: Record<string, string> = {
  L4: '左手・小指', L3: '左手・薬指', L2: '左手・中指', L1: '左手・人差し指',
  R1: '右手・人差し指', R2: '右手・中指', R3: '右手・薬指', R4: '右手・小指',
};

/** ratio = key latency / overall latency: fast → jade, typical → stone slate, slow → amber → vermilion. */
function heatColor(ratio: number): string {
  const stops: [number, number[]][] = [
    [0.8, [15, 139, 109]],
    [1.0, [92, 88, 84]],
    [1.14, [217, 130, 24]],
    [1.36, [217, 72, 38]],
  ];
  const r = Math.max(stops[0][0], Math.min(stops[stops.length - 1][0], ratio));
  let i = 0;
  while (i < stops.length - 2 && r > stops[i + 1][0]) i++;
  const [r0, c0] = stops[i];
  const [r1, c1] = stops[i + 1];
  const k = (r - r0) / (r1 - r0);
  return `rgb(${c0.map((c, j) => Math.round(c + (c1[j] - c) * k)).join(',')})`;
}

function keyFingerLabel(ch: string): string {
  const pos = FINGER[ch.toLowerCase()];
  if (!pos) return '';
  return HAND_FINGER_LABEL[`${pos.hand}${pos.finger}`] ?? '';
}

function keyboard(report: Report, metric: 'latency' | 'miss'): string {
  const byKey = new Map(report.keys.map((k) => [k.key.toLowerCase(), k]));
  const overallMiss = 1 - report.accuracy;
  return ROWS.map((row, r) => {
    const keys = [...row].map((ch) => {
      const st = byKey.get(ch);
      if (!st || st.n < 5) return `<div class="kb-key dim"><b>${esc(ch.toUpperCase())}</b></div>`;
      const ratio = metric === 'latency'
        ? st.latencyMs / (report.overallLatencyMs || 1)
        : 0.8 + (st.missRate - overallMiss) * 10;
      const diffMs = Math.round(st.latencyMs - report.overallLatencyMs);
      const diffText = `${diffMs >= 0 ? '+' : ''}${diffMs}ms`;
      const finger = keyFingerLabel(ch);
      const detail = `${ch.toUpperCase()}${finger ? `（${finger}）` : ''}｜平均 ${Math.round(st.latencyMs)}ms（全体比 ${diffText}）｜ミス率 ${(st.missRate * 100).toFixed(1)}%｜${st.n}打`;
      const tip = `${ch.toUpperCase()}  ${Math.round(st.latencyMs)}ms / ミス ${(st.missRate * 100).toFixed(1)}% / ${st.n}回（クリックで特訓）`;
      return `<button type="button" class="kb-key kb-key-btn" data-drill-key="${esc(ch)}" data-key-detail="${esc(detail)}" style="background:${heatColor(ratio)}" title="${esc(tip)}"><b>${esc(ch.toUpperCase())}</b><span>${Math.round(st.latencyMs)}</span></button>`;
    });
    return `<div class="kb-row" style="padding-left:${ROW_INDENT[r]}px">${keys.join('')}</div>`;
  }).join('');
}

function trendChart(report: Report): string {
  const pts = report.trend.filter((p) => Number.isFinite(p.kanaPerSec) && Number.isFinite(p.accuracy)).slice(-30);
  if (pts.length < 2) return '<div class="muted small">2ラン以上で推移を表示します</div>';
  const W = 560, H = 170, P = 44, top = 24, bottom = H - 24;
  const speed = pts.map(p => p.kanaPerSec!);
  const accuracy = pts.map(p => Math.max(0, Math.min(1, p.accuracy)));
  const speedLo = Math.max(0, Math.min(...speed) * 0.85), speedHi = Math.max(1, Math.max(...speed) * 1.15);
  const accuracyLo = Math.max(0, Math.min(0.9, Math.floor(Math.min(...accuracy) * 10) / 10));
  const ema = (values: number[]): number[] => {
    let value = values[0];
    return values.map(v => (value += (v - value) / 3));
  };
  const xAt = (i: number) => P + i / (pts.length - 1) * (W - 2 * P);
  const yAt = (v: number, lo: number, hi: number) => bottom - (v - lo) / (hi - lo || 1) * (bottom - top);
  const line = (values: number[], lo: number, hi: number): string => values.map((v, i) =>
    `${xAt(i).toFixed(1)},${yAt(v, lo, hi).toFixed(1)}`).join(' ');
  const series = (name: string, values: number[], lo: number, hi: number, color: string): string => `
    <polyline data-series="${name}" points="${line(values, lo, hi)}" fill="none" stroke="${color}" stroke-width="1.6" opacity="0.45" />
    <polyline data-series="${name}-ema" points="${line(ema(values), lo, hi)}" fill="none" stroke="${color}" stroke-width="2.6" stroke-dasharray="5 3" />`;

  const interactiveDots = pts.map((pt, i) => {
    const cx = xAt(i).toFixed(1);
    const cySpeed = yAt(speed[i], speedLo, speedHi).toFixed(1);
    const cyAcc = yAt(accuracy[i], accuracyLo, 1).toFixed(1);
    const summary = `ラン #${i + 1}｜速度 ${speed[i].toFixed(2)} 字/秒｜正確率 ${(accuracy[i] * 100).toFixed(1)}%｜平均遅延 ${Math.round(pt.latencyMs)}ms`;
    return `
      <g class="trend-hit-group" data-trend-detail="${esc(summary)}" tabindex="0" role="button" aria-label="${esc(summary)}">
        <line x1="${cx}" y1="${top}" x2="${cx}" y2="${bottom}" class="trend-guide-line" />
        <circle cx="${cx}" cy="${cySpeed}" r="4.5" class="trend-dot trend-dot-speed" />
        <circle cx="${cx}" cy="${cyAcc}" r="3.5" class="trend-dot trend-dot-acc" />
        <rect x="${(Number(cx) - 8).toFixed(1)}" y="${top}" width="16" height="${bottom - top}" fill="transparent" />
      </g>
    `;
  }).join('');

  return `<div class="small trend-legend"><span class="trend-speed">速度 ${speed.at(-1)!.toFixed(2)} 字/秒</span>　<span class="trend-acc">正確率 ${(accuracy.at(-1)! * 100).toFixed(1)}%</span>　<span class="muted">破線: EMA（5ラン）</span></div>
    <svg viewBox="0 0 ${W} ${H}" class="trend" role="img" aria-label="速度（左軸・字/秒）と正確率（右軸・%）、5ランの指数移動平均">
      <title>速度と正確率の推移</title>
      <path d="M${P} ${top}V${bottom}H${W - P}V${top}" fill="none" stroke="currentColor" stroke-opacity="0.24" />
      <g font-size="11" fill="#0f8b6d"><text x="2" y="${top + 4}">${speedHi.toFixed(1)}</text><text x="2" y="${bottom}">${speedLo.toFixed(1)}</text></g>
      <g font-size="11" fill="#d94826"><text x="${W - P + 5}" y="${top + 4}">100%</text><text x="${W - P + 5}" y="${bottom}">${Math.round(accuracyLo * 100)}%</text></g>
      ${series('speed', speed, speedLo, speedHi, '#0f8b6d')}
      ${series('accuracy', accuracy, accuracyLo, 1, '#d94826')}
      ${interactiveDots}
    </svg>
    <div class="trend-inspector small mono muted" data-role="trend-inspector">点にカーソルを合わせると各ランの詳細を表示します</div>`;
}

function profileNote(report: Report): string {
  if (report.sample < 200) return 'データ収集中。数ラン打つと、打鍵の傾向が見えてきます。';
  const top = report.vulns.find((v) => v.severity !== 'INVESTIGATING');
  const acc = (report.accuracy * 100).toFixed(1);
  const parts = [`正確率 ${acc}%、標準的な遷移は ${Math.round(report.overallLatencyMs)}ms。`];
  if (top) parts.push(`最も効く改善点は <code>${esc(top.label)}</code>（1000打あたり ${Math.round(top.impact)}ms の損失）。`);
  else parts.push('目立った苦手はまだ確定していません。');
  return parts.join('');
}

function reason(v: Report['vulns'][number]): string {
  const parts: string[] = [];
  if (v.excessMs >= 1) parts.push(`遅延 +${Math.round(v.excessMs)}ms`);
  if (v.missExcess >= 0.001) parts.push(`ミス +${(v.missExcess * 100).toFixed(1)}pt`);
  return parts.join('　') || '—';
}

function wireReportInteractions(el: HTMLElement): void {
  if (typeof el.querySelector !== 'function') return;

  const kbTooltip = el.querySelector<HTMLElement>('[data-role="kb-tooltip"]');
  const kbHost = el.querySelector<HTMLElement>('.kb');
  if (kbTooltip && kbHost) {
    const defaultText = kbTooltip.textContent ?? '';
    const showKey = (e: Event) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-key-detail]');
      if (!btn?.dataset.keyDetail) return;
      kbTooltip.textContent = btn.dataset.keyDetail;
      kbTooltip.classList.add('is-active');
    };
    const resetKey = () => {
      kbTooltip.textContent = defaultText;
      kbTooltip.classList.remove('is-active');
    };
    kbHost.addEventListener('mouseover', showKey);
    kbHost.addEventListener('focusin', showKey);
    kbHost.addEventListener('mouseleave', resetKey);
  }

  const trendInspector = el.querySelector<HTMLElement>('[data-role="trend-inspector"]');
  const trendSvg = el.querySelector<SVGElement>('.trend');
  if (trendInspector && trendSvg) {
    const defaultTrend = trendInspector.textContent ?? '';
    const showPoint = (e: Event) => {
      const grp = (e.target as Element | null)?.closest<SVGElement>('[data-trend-detail]');
      if (!grp?.dataset.trendDetail) return;
      trendInspector.textContent = grp.dataset.trendDetail;
      trendInspector.classList.add('is-active');
    };
    const resetPoint = () => {
      trendInspector.textContent = defaultTrend;
      trendInspector.classList.remove('is-active');
    };
    trendSvg.addEventListener('mouseover', showPoint);
    trendSvg.addEventListener('focusin', showPoint);
    trendSvg.addEventListener('mouseleave', resetPoint);
  }
}

export function renderReport(el: HTMLElement, report: Report, dictName: string, metric: 'latency' | 'miss') {
  const active = report.vulns.filter((v) => v.severity !== 'INVESTIGATING').length;
  const rows = report.vulns.length
    ? report.vulns.slice(0, 8).map((v, i) => `
      <tr>
        <td class="mono muted">${esc(v.id.replace(/^VULN-/, '課題-'))}</td>
        <td><code>${esc(v.label)}</code> ${v.kind === 'bigram' ? '遷移' : 'キー'}　${reason(v)}</td>
        <td class="${SEVERITY_CLASS[v.severity]}">${SEVERITY_LABEL[v.severity]}</td>
        <td class="mono">+${Math.round(v.impact)}<small> ms / 1000打</small></td>
        <td class="mono muted">${v.n}</td>
        <td class="mono"><button type="button" class="rp-drill-btn" data-drill-index="${i}"><kbd>[${i + 1}]</kbd> 弱点練習</button></td>
      </tr>`).join('')
    : '<tr><td colspan="6" class="muted">まだ苦手は見つかっていません。60秒スコアアタックを数回試してください。</td></tr>';

  el.innerHTML = `
    <div class="rp-head">
      <div>
        <div class="eyebrow">練習記録 / ${esc(dictName)}</div>
        <h2 class="jp rp-heading">指づかいの統計分析</h2>
      </div>
      <div class="rp-counters">
        <div><div class="eyebrow">改善点</div><div class="accent-vermilion">${String(active).padStart(2, '0')}</div></div>
        <div><div class="eyebrow">練習回数</div><div class="accent-jade">${String(report.sessions).padStart(2, '0')}</div></div>
        <div><div class="eyebrow">入力数</div><div>${report.sample.toLocaleString()}<small> 打鍵</small></div></div>
      </div>
    </div>
    <div class="rp-grid">
      <section class="rp-card rp-kb">
        <div class="rp-title"><span>01　キーボードヒートマップ</span><span class="muted small"><button type="button" class="rp-metric-toggle" data-action="toggle-metric"><kbd>H</kbd> ${metric === 'latency' ? '遅さ' : 'ミス率'}</button></span></div>
        <div class="kb">${keyboard(report, metric)}</div>
        <div class="kb-tooltip-bar small mono muted" data-role="kb-tooltip">キーにカーソルを合わせると遅延・ミス率・担当指の詳細を表示します</div>
        <div class="muted small rp-foot">標準比較　FAST <i class="sw" style="background:${heatColor(0.8)}"></i><i class="sw" style="background:${heatColor(1.0)}"></i><i class="sw" style="background:${heatColor(1.14)}"></i><i class="sw" style="background:${heatColor(1.36)}"></i> SLOW（キーをクリックで特訓・5回未満は灰色）</div>
      </section>
      <section class="rp-card rp-trend">
        <div class="rp-title"><span>02　成長の記録</span><span class="muted small">字/秒・正確率</span></div>
        ${trendChart(report)}
        <div class="rp-note jp">${profileNote(report)}</div>
      </section>
      <section class="rp-card rp-list">
        <div class="rp-title"><span>03　改善効果の大きい順</span><span class="muted small">優先度は「1000打あたりの損失時間」で判定</span></div>
        <div class="rp-table-wrap">
          <table class="practice-table">
            <thead><tr><th>課題</th><th>苦手な入力</th><th>優先度</th><th>改善効果</th><th>回数</th><th>練習</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </section>
    </div>
    <div class="rp-footer muted small"><span><kbd>ESC</kbd> 戻る　${PRACTICE_KEYS_HINT}</span><span>記録はこの端末のブラウザだけに保存されます。</span></div>
  `;

  wireReportInteractions(el);
}

const FINGER_ORDER = [
  { id: 'L4', label: '左小指', hand: 'L', finger: 4 },
  { id: 'L3', label: '左薬指', hand: 'L', finger: 3 },
  { id: 'L2', label: '左中指', hand: 'L', finger: 2 },
  { id: 'L1', label: '左人差', hand: 'L', finger: 1 },
  { id: 'R1', label: '右人差', hand: 'R', finger: 1 },
  { id: 'R2', label: '右中指', hand: 'R', finger: 2 },
  { id: 'R3', label: '右薬指', hand: 'R', finger: 3 },
  { id: 'R4', label: '右小指', hand: 'R', finger: 4 },
] as const;

function renderFingerRadarSvg(
  stats: readonly { label: string; n: number; avgMs: number; missPct: number }[],
  maxMs: number,
): string {
  const size = 210;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 68;
  const count = stats.length;

  const point = (idx: number, ratio: number): [number, number] => {
    const angle = -Math.PI / 2 + (idx / count) * Math.PI * 2;
    return [cx + Math.cos(angle) * maxR * ratio, cy + Math.sin(angle) * maxR * ratio];
  };

  const rings = [0.33, 0.66, 1].map(r => {
    const pts = Array.from({ length: count }, (_, i) => point(i, r).map(v => v.toFixed(1)).join(',')).join(' ');
    return `<polygon points="${pts}" class="radar-grid" />`;
  }).join('');

  const axes = stats.map((s, i) => {
    const [x2, y2] = point(i, 1);
    const [lx, ly] = point(i, 1.24);
    return `
      <line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="radar-axis" />
      <text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="middle" class="radar-label">${esc(s.label)}</text>
    `;
  }).join('');

  // Speed score: faster (lower latency) extends further outward
  const speedPts = stats.map((s, i) => {
    const ratio = s.n > 0 ? Math.max(0.2, Math.min(1, 1 - (s.avgMs / (maxMs * 1.25)))) : 0.2;
    return point(i, ratio).map(v => v.toFixed(1)).join(',');
  }).join(' ');

  // Accuracy score: higher accuracy extends further outward
  const accPts = stats.map((s, i) => {
    const ratio = s.n > 0 ? Math.max(0.2, Math.min(1, 1 - s.missPct / 20)) : 0.2;
    return point(i, ratio).map(v => v.toFixed(1)).join(',');
  }).join(' ');

  return `
    <div class="finger-radar-wrap">
      <svg viewBox="0 0 ${size} ${size}" class="finger-radar" role="img" aria-label="8指の速度・正確率バランスレーダー">
        ${rings}
        ${axes}
        <polygon points="${accPts}" class="radar-poly-acc" />
        <polygon points="${speedPts}" class="radar-poly-speed" />
      </svg>
      <div class="small muted radar-legend">
        <span><i class="radar-swatch is-speed"></i>速度</span>
        <span><i class="radar-swatch is-acc"></i>正確率</span>
      </div>
    </div>
  `;
}

export function renderFingerBalance(report: Report): string {
  const buckets = new Map<string, { latencySum: number; missSum: number; n: number }>();
  for (const f of FINGER_ORDER) buckets.set(f.id, { latencySum: 0, missSum: 0, n: 0 });
  const hands = { L: { n: 0, lat: 0, miss: 0 }, R: { n: 0, lat: 0, miss: 0 } };

  for (const k of report.keys as KeyStat[]) {
    if (k.n < 3) continue;
    const pos = FINGER[k.key.toLowerCase()];
    if (!pos || pos.finger === 0) continue;
    const id = `${pos.hand}${pos.finger}`;
    const b = buckets.get(id);
    if (b) {
      b.n += k.n;
      b.latencySum += k.latencyMs * k.n;
      b.missSum += k.misses;
    }
    const h = hands[pos.hand];
    h.n += k.n;
    h.lat += k.latencyMs * k.n;
    h.miss += k.misses;
  }

  const totalN = hands.L.n + hands.R.n;
  if (totalN < 20) {
    return `
      <section class="rp-card rp-fingers">
        <div class="rp-title"><span>04　指別バランス分析</span><span class="muted small">左右の手・8指の速度と精度</span></div>
        <p class="muted small">各指で数打鍵以上記録されると、指ごとの速度バランスを表示します。</p>
      </section>
    `;
  }

  const stats = FINGER_ORDER.map(f => {
    const b = buckets.get(f.id)!;
    const avgMs = b.n > 0 ? b.latencySum / b.n : 0;
    const missPct = b.n > 0 ? (b.missSum / b.n) * 100 : 0;
    return { ...f, n: b.n, avgMs, missPct };
  });

  const maxMs = Math.max(120, ...stats.map(s => s.avgMs));
  const populated = stats.filter(s => s.n >= 5);
  const slowest = populated.length ? populated.reduce((a, b) => b.avgMs > a.avgMs ? b : a) : null;
  const leftAvg = hands.L.n ? Math.round(hands.L.lat / hands.L.n) : 0;
  const rightAvg = hands.R.n ? Math.round(hands.R.lat / hands.R.n) : 0;

  const bars = stats.map(s => {
    const pct = s.n ? Math.max(12, Math.min(100, Math.round((s.avgMs / maxMs) * 100))) : 0;
    const slowClass = slowest && slowest.id === s.id ? 'is-slowest' : '';
    return `
      <div class="finger-col ${slowClass}">
        <div class="finger-val mono">${s.n ? `${Math.round(s.avgMs)}ms` : '—'}</div>
        <div class="finger-track"><div class="finger-fill" style="height:${pct}%"></div></div>
        <div class="finger-name">${s.label}</div>
        <div class="finger-miss mono">${s.n ? `${s.missPct.toFixed(1)}%` : ''}</div>
      </div>
    `;
  }).join('');

  const tip = slowest
    ? `最も時間がかかっている指は <strong>${slowest.label}</strong>（平均 ${Math.round(slowest.avgMs)}ms / ミス率 ${slowest.missPct.toFixed(1)}%）。基礎ドリルでの意識的な反復が効果的です。`
    : 'データ収集中です。';

  return `
    <section class="rp-card rp-fingers">
      <div class="rp-title">
        <span>04　指別バランス分析</span>
        <span class="muted small mono">左手 ${leftAvg}ms vs 右手 ${rightAvg}ms</span>
      </div>
      <div class="finger-balance-layout">
        <div class="finger-grid">${bars}</div>
        ${renderFingerRadarSvg(stats, maxMs)}
      </div>
      <p class="rp-note jp">${tip}</p>
    </section>
  `;
}
