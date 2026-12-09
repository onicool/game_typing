import { COURSE_META, DICTIONARIES } from '../content/words';
import { evaluateMatsuriScore, MATSURI_DURATION_MS } from '../fx/matsuri';
import { type RoundMode } from '../game/round';
import { evaluateRank } from '../game/rank';
import { dailySeed, recordKey, todayKey } from '../game/profile';
import { analyze } from '../stats/analyze';
import { loadEvents } from '../stats/store';
import {
  $,
  appBus,
  appMain,
  audio,
  esc,
  isCourseId,
  isDurationSec,
  isHomeMode,
  isPrecisionPreset,
  renderRankSeal,
  settings,
  state,
  type AppActions,
  type HomeMode,
} from '../app/state';

function ruleKeyForHome(mode: HomeMode): string {
  if (mode === 'score') return `${state.durationSec}s`;
  if (mode === 'rush') return 'rush30';
  if (mode === 'precision') return state.precisionPreset;
  if (mode === 'matsuri') return 'matsuri60';
  return 'daily60';
}

function modeToRoundMode(m: HomeMode): RoundMode {
  if (m === 'rush') return 'rush';
  if (m === 'precision') return 'precision';
  return 'benchmark';
}

export async function refreshHomeWeakness(actions: AppActions) {
  try {
    const events = await loadEvents();
    const rep = analyze(events);
    const top = rep.vulns.find(v => v.severity !== 'INVESTIGATING') ?? null;
    state.topHomeWeakness = top ? { vuln: top, dictId: 'jp-core' } : null;
    appBus.emit('weakness:updated', { weakness: state.topHomeWeakness });
    if (state.currentView === 'home') renderHome(actions);
  } catch { /* non-blocking */ }
}

export function startFromHome(actions: AppActions) {
  audio.ensure();
  if (state.homeMode === 'daily') {
    const date = todayKey();
    const dict = DICTIONARIES.find(d => d.id === 'jp-core')!;
    const pb = state.profile.records[recordKey('benchmark', dict.id, 'daily60')]?.score ?? null;
    actions.launchRun({
      label: `デイリー (${date})`,
      mode: 'benchmark',
      dict,
      ruleKey: 'daily60',
      durationMs: 60_000,
      seed: dailySeed(date),
      isDaily: true,
      previousBestScore: pb,
    });
    return;
  }

  if (state.homeMode === 'matsuri') {
    const selected = DICTIONARIES.find(d => d.id === state.selectedCourseId);
    const dict = selected && selected.kind !== 'passage'
      ? selected
      : DICTIONARIES.find(d => d.id === 'jp-core') ?? DICTIONARIES[0];
    const pb = state.matsuriBestScore > 0 ? state.matsuriBestScore : null;
    actions.launchRun({
      label: `祭モード · ${dict.name}`,
      mode: 'benchmark',
      dict,
      ruleKey: 'matsuri60',
      durationMs: MATSURI_DURATION_MS,
      isMatsuri: true,
      previousBestScore: pb,
    });
    return;
  }

  const dict = DICTIONARIES.find(d => d.id === state.selectedCourseId) ?? DICTIONARIES[0];
  const rMode: RoundMode = dict.kind === 'passage' && state.homeMode === 'score' ? 'passage' : modeToRoundMode(state.homeMode);
  const ruleKey = ruleKeyForHome(state.homeMode);
  const pb = state.profile.records[recordKey(rMode, dict.id, ruleKey)]?.score ?? null;

  if (state.homeMode === 'score') {
    actions.launchRun({
      label: dict.name,
      mode: rMode,
      dict,
      ruleKey: rMode === 'passage' ? 'passage' : `${state.durationSec}s`,
      durationMs: rMode === 'passage' ? undefined : state.durationSec * 1000,
      previousBestScore: pb,
    });
  } else if (state.homeMode === 'rush') {
    actions.launchRun({
      label: `エンドレスラッシュ · ${dict.name}`,
      mode: 'rush',
      dict,
      ruleKey: 'rush30',
      durationMs: 30_000,
      previousBestScore: pb,
    });
  } else {
    const wordLimit = state.precisionPreset === '30w3l' ? 30 : 15;
    const maxLives = state.precisionPreset === '15w1l' ? 1 : 3;
    actions.launchRun({
      label: `精度サバイバル · ${dict.name}`,
      mode: 'precision',
      dict,
      ruleKey: state.precisionPreset,
      wordLimit,
      maxLives,
      previousBestScore: pb,
    });
  }
}

export function renderHome(actions: AppActions) {
  const bestRankEval = evaluateRank(state.profile.bestRating / 60, 1);
  const today = todayKey();
  const dailyDoneToday = state.profile.daily.todayDate === today && state.profile.daily.todayAttempts > 0;
  const currentRuleKey = ruleKeyForHome(state.homeMode);

  const selectedDict = DICTIONARIES.find(d => d.id === state.selectedCourseId);
  const selectedIsPassage = state.homeMode === 'score' && selectedDict?.kind === 'passage';

  const ruleControls = state.homeMode === 'score'
    ? (selectedIsPassage
      ? `<span class="small muted">選択中の長文コースは制限時間なしで完走タイムと正確率を計測します</span>`
      : `
        <div class="seg" id="home-duration-seg" aria-label="制限時間">
          ${([30, 60, 90] as const).map(s => `<button type="button" data-dur="${s}" aria-pressed="${state.durationSec === s}">${s}秒</button>`).join('')}
        </div>
      `)
    : state.homeMode === 'precision'
      ? `
        <div class="seg" id="home-precision-seg" aria-label="目標とライフ">
          <button type="button" data-preset="15w3l" aria-pressed="${state.precisionPreset === '15w3l'}">15語 / ライフ3</button>
          <button type="button" data-preset="30w3l" aria-pressed="${state.precisionPreset === '30w3l'}">30語 / ライフ3</button>
          <button type="button" data-preset="15w1l" aria-pressed="${state.precisionPreset === '15w1l'}">15語 / 一撃必中</button>
        </div>
      `
      : state.homeMode === 'rush'
        ? `<span class="small muted">初期30秒・1語クリアごとに時間延長（上限45秒）・ミスなしボーナスあり</span>`
        : state.homeMode === 'matsuri'
          ? `<span class="small muted">60秒スコアアタック・短めワード優先・ミスペナルティ軽減・常時FEVER祭演出${state.matsuriBestScore > 0 ? `・自己ベスト ${state.matsuriBestScore.toLocaleString()}点（${evaluateMatsuriScore(state.matsuriBestScore).label}）` : ''}</span>`
          : `<span class="small muted">日付固定シード（${esc(today)}）・60秒同条件勝負${dailyDoneToday ? `・本日の記録 ${state.profile.daily.todayBestScore.toLocaleString()}点` : ''}</span>`;

  const weaknessBanner = state.topHomeWeakness
    ? `
      <div class="weakness-callout">
        <div>
          <p class="eyebrow">AI 指づかい診断</p>
          <strong>苦手なキー遷移 <code>${esc(state.topHomeWeakness.vuln.label)}</code> が見つかっています</strong>
          <span class="small muted">（1000打あたり +${Math.round(state.topHomeWeakness.vuln.impact)}ms の改善余地）</span>
        </div>
        <button type="button" class="btn jade compact" id="home-weakness-btn">弱点を15語特訓する</button>
      </div>
    `
    : '';

  const coursesHtml = state.homeMode === 'daily'
    ? ''
    : `
      <div class="section-head">
        <h2>出題コース</h2>
        <span class="small muted">クリックで選択・ダブルクリックで即開始</span>
      </div>
      <div class="course-grid" id="home-courses">
        ${COURSE_META.map(c => {
          const dict = DICTIONARIES.find(d => d.id === c.id);
          const recMode: RoundMode = state.homeMode === 'score' && dict?.kind === 'passage' ? 'passage' : modeToRoundMode(state.homeMode);
          const recRule = recMode === 'passage' ? 'passage' : currentRuleKey;
          const rec = state.profile.records[recordKey(recMode, c.id, recRule)];
          const pbHtml = rec
            ? `<span>自己ベスト <strong>${rec.score.toLocaleString()}</strong>点</span><span class="mono"><b>${esc(rec.grade)}</b> (${(rec.accuracy * 100).toFixed(0)}%)</span>`
            : `<span>未挑戦</span><span>—</span>`;
          return `
            <button type="button" class="course-card" data-course="${esc(c.id)}" aria-pressed="${state.selectedCourseId === c.id}">
              <div class="course-top">
                <span class="course-badge">${esc(c.badge)}</span>
                <span class="course-level">${esc(c.level)}</span>
              </div>
              <div class="course-title">${esc(c.title)}</div>
              <div class="course-desc">${esc(c.description)}</div>
              <div class="course-pb">${pbHtml}</div>
            </button>
          `;
        }).join('')}
      </div>
    `;

  appMain.innerHTML = `
    <section class="home-hero">
      <div>
        <p class="eyebrow">正統派タイピング道場</p>
        <h1 class="home-title">打つたび、指が研ぎ澄まされる。</h1>
        <p class="home-lead">
          心地よい打鍵音とリアルタイムの指づかい解析で、楽しみながら確かな速さと正確さを身につけるタイピングゲーム。
        </p>
        <div class="home-cta-row">
          <button type="button" class="btn primary large" id="home-start-btn">スタート</button>
          <span class="start-hint"><kbd>Space</kbd> または <kbd>Enter</kbd> で即開始</span>
        </div>
      </div>

      <aside class="profile-summary" aria-label="あなたの到達記録">
        ${renderRankSeal(state.profile.bestRating > 0 ? bestRankEval.grade : '—', state.profile.bestRating > 0 ? bestRankEval.title : '初挑戦', state.profile.bestRating > 0 ? bestRankEval.accent : 'muted')}
        <div class="profile-stats">
          <div class="profile-stat"><small>最高段位評定</small><b>${state.profile.bestRating > 0 ? state.profile.bestRating : '—'}</b></div>
          <div class="profile-stat"><small>最大コンボ</small><b>${state.profile.bestCombo > 0 ? `${state.profile.bestCombo}打` : '—'}</b></div>
          <div class="profile-stat"><small>累計打鍵</small><b>${state.profile.totalKeys.toLocaleString()}</b></div>
          <div class="profile-stat"><small>デイリー連続</small><b>${state.profile.daily.streak}日</b></div>
        </div>
      </aside>
    </section>

    <section class="mode-panel" aria-label="モード選択">
      <div class="mode-tabs" id="home-mode-tabs">
        <button type="button" class="mode-tab" data-mode="score" aria-pressed="${state.homeMode === 'score'}">
          <div class="mode-tab-name"><span>スコアアタック</span><span class="mode-tab-tag">TIME</span></div>
          <p>制限時間内でコンボと精度を競う正統派計測。</p>
        </button>
        <button type="button" class="mode-tab" data-mode="rush" aria-pressed="${state.homeMode === 'rush'}">
          <div class="mode-tab-name"><span>エンドレスラッシュ</span><span class="mode-tab-tag">EXTEND</span></div>
          <p>1語打つごとに秒数延長。途切れない爽快連打。</p>
        </button>
        <button type="button" class="mode-tab" data-mode="precision" aria-pressed="${state.homeMode === 'precision'}">
          <div class="mode-tab-name"><span>精度サバイバル</span><span class="mode-tab-tag">LIFE</span></div>
          <p>限られたライフで正確な打ち切りを目指す集中戦。</p>
        </button>
        <button type="button" class="mode-tab" data-mode="daily" aria-pressed="${state.homeMode === 'daily'}">
          <div class="mode-tab-name"><span>今日のデイリー</span><span class="mode-tab-tag">DAILY</span></div>
          <p>毎日更新の固定シード60秒。連続記録を伸ばそう。</p>
        </button>
        <button type="button" class="mode-tab mode-tab-matsuri" data-mode="matsuri" aria-pressed="${state.homeMode === 'matsuri'}">
          <div class="mode-tab-name"><span>祭モード</span><span class="mode-tab-tag">MATSURI</span></div>
          <p>常時FEVER＆花火フィナーレ！短語連打で高倍率60秒。</p>
          <div class="mode-tab-best">${state.matsuriBestScore > 0 ? `BEST <b>${state.matsuriBestScore.toLocaleString()}</b>点 · ${esc(evaluateMatsuriScore(state.matsuriBestScore).label)}` : '未挑戦'}</div>
        </button>
      </div>
      <div class="rule-strip">
        <span class="eyebrow" style="margin:0">ルール設定</span>
        <div>${ruleControls}</div>
      </div>
    </section>

    ${weaknessBanner}
    ${coursesHtml}
  `;

  $('home-start-btn')?.addEventListener('click', () => startFromHome(actions));
  $('home-weakness-btn')?.addEventListener('click', () => {
    if (state.topHomeWeakness) void actions.startWeaknessDrill(state.topHomeWeakness.dictId, state.topHomeWeakness.vuln.label);
  });

  $('home-mode-tabs')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-mode]');
    if (!btn || !isHomeMode(btn.dataset.mode)) return;
    state.homeMode = btn.dataset.mode;
    settings.set('kaida.mode', state.homeMode);
    renderHome(actions);
  });

  $('home-duration-seg')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-dur]');
    if (!btn) return;
    const d = Number(btn.dataset.dur);
    if (isDurationSec(d)) {
      state.durationSec = d;
      settings.set('kaida.durationSec', state.durationSec);
      renderHome(actions);
    }
  });

  $('home-precision-seg')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-preset]');
    if (!btn || !isPrecisionPreset(btn.dataset.preset)) return;
    state.precisionPreset = btn.dataset.preset;
    settings.set('kaida.precisionPreset', state.precisionPreset);
    renderHome(actions);
  });

  const coursesEl = $('home-courses');
  coursesEl?.addEventListener('click', e => {
    const card = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-course]');
    if (!card || !isCourseId(card.dataset.course)) return;
    state.selectedCourseId = card.dataset.course;
    settings.set('kaida.course', state.selectedCourseId);
    renderHome(actions);
  });
  coursesEl?.addEventListener('dblclick', e => {
    const card = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-course]');
    if (!card || !isCourseId(card.dataset.course)) return;
    state.selectedCourseId = card.dataset.course;
    settings.set('kaida.course', state.selectedCourseId);
    startFromHome(actions);
  });
}

export function handleHomeKeydown(e: KeyboardEvent, tag: string | undefined, actions: AppActions) {
  if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && tag !== 'BUTTON') {
    e.preventDefault();
    startFromHome(actions);
  }
}
