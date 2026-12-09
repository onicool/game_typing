import { DICTIONARIES } from '../content/words';
import { MILESTONES } from '../game/profile';
import { analyze } from '../stats/analyze';
import { modelMedianKanaPerSec, POPULATION_MODEL } from '../stats/population';
import { loadEvents, loadSessions } from '../stats/store';
import type { Report } from '../stats/types';
import { renderFingerBalance, renderReport } from '../ui/report';
import { $, appMain, esc, state, type AppActions } from '../app/state';

function analyticsTargetName(id: string): string {
  if (id === 'all') return '全コース総合';
  return DICTIONARIES.find(d => d.id === id)?.name ?? id;
}

function analyticsDrillDict(id: string): string {
  return id === 'all' ? 'jp-core' : id;
}

function attachModelMedianOverlay(host: HTMLElement, report: Report): void {
  if (typeof host.querySelector !== 'function') return;
  const pts = report.trend
    .filter(p => Number.isFinite(p.kanaPerSec) && Number.isFinite(p.accuracy))
    .slice(-30);
  if (pts.length < 2) return;

  const medianKps = modelMedianKanaPerSec();
  const legend = host.querySelector<HTMLElement>('.rp-trend .trend-legend');
  if (legend && !legend.querySelector('.trend-model-ref-legend')) {
    const span = document.createElement('span');
    span.className = 'trend-model-ref-legend muted';
    span.textContent = `　点線: モデル中央値（参考 ${POPULATION_MODEL.meanWpm} WPM ≈ ${medianKps.toFixed(1)} 字/秒）`;
    legend.appendChild(span);
  }

  const svg = host.querySelector<SVGSVGElement>('.rp-trend svg.trend');
  if (!svg || svg.querySelector('.trend-model-ref')) return;

  const speed = pts.map(p => p.kanaPerSec!);
  const speedLo = Math.max(0, Math.min(...speed) * 0.85);
  const speedHi = Math.max(1, Math.max(...speed) * 1.15);
  if (medianKps < speedLo || medianKps > speedHi) return;

  const W = 560;
  const H = 170;
  const P = 44;
  const top = 24;
  const bottom = H - 24;
  const y = bottom - ((medianKps - speedLo) / (speedHi - speedLo || 1)) * (bottom - top);

  const ns = 'http://www.w3.org/2000/svg';
  const g = document.createElementNS(ns, 'g');
  g.setAttribute('class', 'trend-model-ref');

  const line = document.createElementNS(ns, 'line');
  line.setAttribute('x1', String(P));
  line.setAttribute('y1', y.toFixed(1));
  line.setAttribute('x2', String(W - P));
  line.setAttribute('y2', y.toFixed(1));
  line.setAttribute('class', 'trend-model-median-line');

  const label = document.createElementNS(ns, 'text');
  label.setAttribute('x', String(W - P - 4));
  label.setAttribute('y', Math.max(top + 10, y - 4).toFixed(1));
  label.setAttribute('text-anchor', 'end');
  label.setAttribute('class', 'trend-model-median-label');
  label.textContent = `モデル中央値（参考 ${medianKps.toFixed(1)}字/秒）`;

  g.appendChild(line);
  g.appendChild(label);

  const firstDotGroup = svg.querySelector('.trend-hit-group');
  if (firstDotGroup) svg.insertBefore(g, firstDotGroup);
  else svg.appendChild(g);
}

export function renderAnalyticsShell(actions: AppActions) {
  const dictOptions = [
    `<option value="all"${state.analyticsDictId === 'all' ? ' selected' : ''}>すべてのコース・ドリル（総合）</option>`,
    ...DICTIONARIES.map(d =>
      `<option value="${esc(d.id)}"${d.id === state.analyticsDictId ? ' selected' : ''}>${esc(d.name)}</option>`,
    ),
  ].join('');

  const ownedSet = new Set(state.profile.milestones);
  const milestonesGrid = MILESTONES.map(m => {
    const owned = ownedSet.has(m.id);
    return `
      <div class="milestone-card${owned ? ' is-owned' : ''}">
        <div class="milestone-badge">${esc(m.badge)}</div>
        <div class="milestone-info">
          <b>${esc(m.title)}</b>
          <small>${esc(m.description)}</small>
        </div>
      </div>
    `;
  }).join('');

  appMain.innerHTML = `
    <div class="analytics-wrap">
      <div class="analytics-toolbar">
        <div style="display:flex;align-items:center;gap:0.65rem">
          <label for="analytics-dict" class="small muted">対象範囲:</label>
          <select id="analytics-dict" class="btn compact">${dictOptions}</select>
        </div>
        <button type="button" class="btn jade compact" id="analytics-weak-mix">現在の課題で15語特訓</button>
      </div>

      <div id="report-host"><p class="muted">記録を読み込んでいます…</p></div>
      <div id="finger-balance-host"></div>

      <section class="rp-card">
        <div class="rp-title">
          <span>05　達成マイルストーン (${state.profile.milestones.length} / ${MILESTONES.length})</span>
          <span class="small muted">累計 ${state.profile.totalSessions}ラン · ${state.profile.totalWords.toLocaleString()}語</span>
        </div>
        <div class="milestone-grid">${milestonesGrid}</div>
      </section>

      <section class="rp-card" id="recent-sessions-card">
        <div class="rp-title"><span>06　最近のセッション</span><span class="small muted">直近10件</span></div>
        <div id="recent-sessions-body" class="small muted">読み込み中…</div>
      </section>
    </div>
  `;

  $('analytics-dict')?.addEventListener('change', e => {
    state.analyticsDictId = (e.target as HTMLSelectElement).value;
    void loadAnalyticsData(actions);
  });
  $('analytics-weak-mix')?.addEventListener('click', () => {
    const top = state.cachedReport?.data.vulns[0];
    void actions.startWeaknessDrill(analyticsDrillDict(state.analyticsDictId), top?.label);
  });
}

export async function loadAnalyticsData(actions: AppActions) {
  state.analyticsAbort?.abort();
  const controller = new AbortController();
  state.analyticsAbort = controller;
  const filterDict = state.analyticsDictId === 'all' ? undefined : state.analyticsDictId;

  try {
    const [events, sessions] = await Promise.all([
      loadEvents(filterDict, undefined, controller.signal),
      loadSessions(filterDict, undefined, controller.signal),
    ]);
    if (controller.signal.aborted || state.currentView !== 'analytics') return;

    const data = analyze(events, filterDict ? { dict: filterDict } : undefined);
    // Attach kanaPerSec from SessionMeta for accurate trend chart
    const metaBySession = new Map(sessions.map(s => [s.session, s]));
    for (const pt of data.trend) {
      const m = metaBySession.get(pt.session);
      if (m && Number.isFinite(m.kanaPerSec)) pt.kanaPerSec = m.kanaPerSec;
    }

    state.cachedReport = { dictId: state.analyticsDictId, data, sessions };
    renderAnalyticsContent(analyticsTargetName(state.analyticsDictId), actions);
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') return;
    const host = $('report-host');
    if (host) host.innerHTML = '<p class="muted">履歴の読み込みに失敗しました。</p>';
  }
}

export function renderAnalyticsContent(dictName: string, actions: AppActions) {
  if (!state.cachedReport) return;
  const host = $('report-host');
  const fingerHost = $('finger-balance-host');
  const recentBody = $('recent-sessions-body');
  if (!host) return;

  renderReport(host, state.cachedReport.data, dictName, state.analyticsMetric);
  attachModelMedianOverlay(host, state.cachedReport.data);
  if (fingerHost) fingerHost.innerHTML = renderFingerBalance(state.cachedReport.data);

  if (recentBody) {
    const recent = [...state.cachedReport.sessions].reverse().slice(0, 10);
    recentBody.innerHTML = recent.length
      ? `
        <div class="rp-table-wrap">
          <table class="practice-table">
            <thead><tr><th>日時</th><th>コース / モード</th><th>評定</th><th>速度</th><th>正確率</th><th>スコア</th></tr></thead>
            <tbody>
              ${recent.map(s => {
                const cName = DICTIONARIES.find(d => d.id === s.dict)?.name ?? (s.dict === 'review-missed' ? 'ミス語復習' : s.dict);
                return `
                  <tr>
                    <td class="mono muted">${new Date(s.endedAt).toLocaleString('ja-JP', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                    <td>${esc(cName)} <span class="small muted">(${esc(s.mode)})</span></td>
                    <td class="mono"><b>${esc(s.grade ?? s.rank ?? '—')}</b></td>
                    <td class="mono">${s.kanaPerSec.toFixed(2)} 字/秒</td>
                    <td class="mono">${(s.accuracy * 100).toFixed(1)}%</td>
                    <td class="mono">${(s.score ?? 0).toLocaleString()}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `
      : '<p class="muted">セッション履歴はまだありません。</p>';
  }

  host.querySelector('[data-action="toggle-metric"]')?.addEventListener('click', () => {
    state.analyticsMetric = state.analyticsMetric === 'latency' ? 'miss' : 'latency';
    renderAnalyticsContent(dictName, actions);
  });

  host.querySelectorAll<HTMLElement>('[data-drill-key]').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.drillKey;
      if (k) void actions.startWeaknessDrill(analyticsDrillDict(state.analyticsDictId), k);
    });
  });

  host.querySelectorAll<HTMLElement>('[data-drill-index]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.drillIndex);
      const vuln = state.cachedReport?.data.vulns[idx];
      if (vuln) void actions.startWeaknessDrill(analyticsDrillDict(state.analyticsDictId), vuln.label);
    });
  });
}

export function handleAnalyticsKeydown(e: KeyboardEvent, actions: AppActions) {
  if (e.key === 'Escape') {
    e.preventDefault();
    actions.navigateHome();
  } else if (e.key.toLowerCase() === 'h') {
    e.preventDefault();
    state.analyticsMetric = state.analyticsMetric === 'latency' ? 'miss' : 'latency';
    renderAnalyticsContent(analyticsTargetName(state.analyticsDictId), actions);
  } else if (/^[1-8]$/.test(e.key) && state.cachedReport) {
    const vuln = state.cachedReport.data.vulns[Number(e.key) - 1];
    if (vuln) {
      e.preventDefault();
      void actions.startWeaknessDrill(analyticsDrillDict(state.analyticsDictId), vuln.label);
    }
  }
}
