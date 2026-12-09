import { COURSE_META, DICTIONARIES } from '../content/words';
import { evaluateMatsuriScore, MATSURI_DURATION_MS } from '../fx/matsuri';
import { type RoundMode } from '../game/round';
import { evaluateRank } from '../game/rank';
import { dailySeed, recordKey, todayKey } from '../game/profile';
import { loadMissionState, renderDailyMissionsCard } from '../game/missions';
import { getDueCards, loadSrsState } from '../game/srs';
import { analyze } from '../stats/analyze';
import { loadEvents } from '../stats/store';
import {
  EFFECT_INTENSITY_LABELS,
  isSelectableEffectIntensity,
  SELECTABLE_EFFECT_INTENSITIES,
} from '../fx/intensity';
import {
  $,
  appBus,
  appMain,
  applyGlobalAppearance,
  audio,
  esc,
  isCourseId,
  isDurationSec,
  isFxLevel,
  isHomeMode,
  isPrecisionPreset,
  isSoundProfile,
  isTheme,
  renderRankSeal,
  settings,
  state,
  syncSettingsUi,
  type AppActions,
  type HomeMode,
} from '../app/state';
import { renderVocab } from './vocab';

// 開閉状態は保存しない（初期状態は閉、別画面へ移動したらリセット）
let detailsOpen = false;
let viewListenerAttached = false;

function ensureViewResetListener() {
  if (viewListenerAttached) return;
  viewListenerAttached = true;
  appBus.on('view:change', ({ view }) => {
    if (view !== 'home') detailsOpen = false;
  });
}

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

function modeLabel(m: HomeMode): string {
  if (m === 'score') return 'スコアアタック';
  if (m === 'rush') return 'エンドレスラッシュ';
  if (m === 'precision') return '精度サバイバル';
  return '今日のデイリー';
}

function startDailyRun(actions: AppActions) {
  audio.ensure();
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
}

function startNonDailyRun(actions: AppActions, mode: Exclude<HomeMode, 'daily'>) {
  audio.ensure();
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
  const rMode: RoundMode = dict.kind === 'passage' && mode === 'score' ? 'passage' : modeToRoundMode(mode);
  const ruleKey = ruleKeyForHome(mode);
  const pb = state.profile.records[recordKey(rMode, dict.id, ruleKey)]?.score ?? null;

  if (mode === 'score') {
    actions.launchRun({
      label: dict.name,
      mode: rMode,
      dict,
      ruleKey: rMode === 'passage' ? 'passage' : `${state.durationSec}s`,
      durationMs: rMode === 'passage' ? undefined : state.durationSec * 1000,
      previousBestScore: pb,
    });
  } else if (mode === 'rush') {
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

function openVocabView(actions: AppActions) {
  if (actions.navigateVocab) {
    actions.navigateVocab();
    return;
  }
  state.round = null;
  state.currentView = 'vocab';
  applyGlobalAppearance();
  appBus.emit('view:change', { view: 'vocab' });
  renderVocab(actions);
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
  if (state.homeMode === 'daily') {
    startDailyRun(actions);
    return;
  }
  startNonDailyRun(actions, state.homeMode);
}

export function startQuickPlay(actions: AppActions) {
  const mode: Exclude<HomeMode, 'daily'> = state.homeMode === 'daily' ? 'score' : state.homeMode;
  startNonDailyRun(actions, mode);
}

export function renderHome(actions: AppActions) {
  ensureViewResetListener();

  const bestRankEval = evaluateRank(state.profile.bestRating / 60, 1);
  const today = todayKey();
  const dailyDoneToday = state.profile.daily.todayDate === today && state.profile.daily.todayAttempts > 0;
  const currentRuleKey = ruleKeyForHome(state.homeMode);

  const selectedDict = DICTIONARIES.find(d => d.id === state.selectedCourseId) ?? DICTIONARIES[0];
  const selectedCourseMeta = COURSE_META.find(c => c.id === selectedDict.id);
  const selectedIsPassage = state.homeMode === 'score' && selectedDict.kind === 'passage';

  const quickPlayMode: Exclude<HomeMode, 'daily'> = state.homeMode === 'daily' ? 'score' : state.homeMode;
  const quickPlayRuleText = quickPlayMode === 'score'
    ? (selectedDict.kind === 'passage' ? '完走計測' : `${state.durationSec}秒`)
    : quickPlayMode === 'rush'
      ? '初期30秒'
      : state.precisionPreset === '30w3l'
        ? '30語 / ライフ3'
        : state.precisionPreset === '15w1l'
          ? '15語 / 一撃必中'
          : '15語 / ライフ3';
  const quickPlaySummary = `${modeLabel(quickPlayMode)} · ${selectedCourseMeta?.title ?? selectedDict.name} · ${quickPlayRuleText}`;

  const dailySummary = dailyDoneToday
    ? `本日の記録 ${state.profile.daily.todayBestScore.toLocaleString()}点 · 連続 ${state.profile.daily.streak}日`
    : `日付固定シード · 60秒勝負 · 連続 ${state.profile.daily.streak}日`;

  const dueVocabCount = getDueCards(loadSrsState()).length;
  const vocabSummary = dueVocabCount > 0
    ? `要復習 ${dueVocabCount}語 · 専門用語・英単語を間隔反復`
    : '専門用語・英単語を間隔反復（SRS）で習得';

  const missionState = loadMissionState(today);
  const missionsHtml = renderDailyMissionsCard(missionState, today);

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

  const detailsSummaryMeta = `${modeLabel(state.homeMode)} · ${selectedCourseMeta?.title ?? selectedDict.name} · ${state.theme === 'washi' ? '和紙' : '墨漆'}`;

  appMain.innerHTML = `
    <section class="home-hero-compact" aria-label="ホーム導入">
      <div class="home-hero-head">
        <div>
          <p class="eyebrow">正統派タイピング道場</p>
          <h1 class="home-title">打つたび、指が研ぎ澄まされる。</h1>
        </div>
        <span class="start-hint"><kbd>Space</kbd> または <kbd>Enter</kbd> で「打つ」を即開始</span>
      </div>

      <div class="home-choices" role="group" aria-label="メインメニュー3択">
        <button type="button" class="home-choice is-primary" id="home-quick-play">
          <div class="home-choice-top">
            <span class="home-choice-tag">PLAY</span>
            <span class="home-choice-arrow" aria-hidden="true">→</span>
          </div>
          <strong class="home-choice-title">打つ</strong>
          <span class="home-choice-desc">${esc(quickPlaySummary)}</span>
        </button>

        <button type="button" class="home-choice is-daily" id="home-quick-daily">
          <div class="home-choice-top">
            <span class="home-choice-tag">DAILY</span>
            <span class="home-choice-arrow" aria-hidden="true">→</span>
          </div>
          <strong class="home-choice-title">デイリー</strong>
          <span class="home-choice-desc">${esc(dailySummary)}</span>
        </button>

        <button type="button" class="home-choice is-vocab" id="home-quick-vocab">
          <div class="home-choice-top">
            <span class="home-choice-tag">LEARN</span>
            <span class="home-choice-arrow" aria-hidden="true">→</span>
          </div>
          <strong class="home-choice-title">学ぶ</strong>
          <span class="home-choice-desc">${esc(vocabSummary)}</span>
        </button>
      </div>
    </section>

    ${missionsHtml}

    <details class="home-details" id="home-details"${detailsOpen ? ' open' : ''}>
      <summary class="home-details-summary">
        <div class="home-details-summary-left">
          <span class="eyebrow" style="margin:0">詳細設定</span>
          <strong class="home-details-title">コース・モード・テーマ・音・演出・各種メニュー</strong>
          <span class="small muted home-details-meta">${esc(detailsSummaryMeta)}</span>
        </div>
        <span class="home-details-chevron" aria-hidden="true"></span>
      </summary>

      <div class="home-details-body">
        <aside class="profile-summary" aria-label="あなたの到達記録">
          ${renderRankSeal(state.profile.bestRating > 0 ? bestRankEval.grade : '—', state.profile.bestRating > 0 ? bestRankEval.title : '初挑戦', state.profile.bestRating > 0 ? bestRankEval.accent : 'muted')}
          <div class="profile-stats">
            <div class="profile-stat"><small>最高段位評定</small><b>${state.profile.bestRating > 0 ? state.profile.bestRating : '—'}</b></div>
            <div class="profile-stat"><small>最大コンボ</small><b>${state.profile.bestCombo > 0 ? `${state.profile.bestCombo}打` : '—'}</b></div>
            <div class="profile-stat"><small>累計打鍵</small><b>${state.profile.totalKeys.toLocaleString()}</b></div>
            <div class="profile-stat"><small>デイリー連続</small><b>${state.profile.daily.streak}日</b></div>
          </div>
        </aside>

        ${weaknessBanner}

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
            <div class="rule-strip-left">
              <span class="eyebrow" style="margin:0">ルール設定</span>
              <div>${ruleControls}</div>
            </div>
            <button type="button" class="btn primary" id="home-start-btn">この設定でスタート</button>
          </div>
        </section>

        ${coursesHtml ? `<section class="home-details-courses">${coursesHtml}</section>` : ''}

        <section class="home-prefs-panel" aria-label="テーマ・音・演出設定">
          <div class="section-head" style="margin-bottom:0.75rem">
            <h2>テーマ・音・演出</h2>
            <button type="button" class="btn ghost compact" id="home-open-settings-btn">詳細な環境設定を開く</button>
          </div>
          <div class="home-prefs-grid">
            <div class="home-pref-item">
              <span class="eyebrow">外観テーマ</span>
              <div class="seg" id="home-theme-seg">
                <button type="button" data-theme="washi" aria-pressed="${state.theme === 'washi'}">和紙 (明)</button>
                <button type="button" data-theme="sumi" aria-pressed="${state.theme === 'sumi'}">墨漆 (暗)</button>
              </div>
            </div>

            <div class="home-pref-item">
              <span class="eyebrow">打鍵音色・効果音</span>
              <div class="home-pref-controls">
                <div class="seg" id="home-sound-seg">
                  <button type="button" data-sound="tactile" aria-pressed="${state.soundProfile === 'tactile'}">タクタイル</button>
                  <button type="button" data-sound="crystal" aria-pressed="${state.soundProfile === 'crystal'}">クリスタル</button>
                  <button type="button" data-sound="typewriter" aria-pressed="${state.soundProfile === 'typewriter'}">タイプ</button>
                  <button type="button" data-sound="minimal" aria-pressed="${state.soundProfile === 'minimal'}">控えめ</button>
                </div>
                <button type="button" class="btn compact" id="home-sound-toggle" aria-pressed="${state.soundEnabled}">${state.soundEnabled ? '音オン' : '音オフ'}</button>
              </div>
            </div>

            <div class="home-pref-item">
              <span class="eyebrow">視覚演出</span>
              <div class="home-pref-controls">
                <div class="seg" id="home-fx-seg">
                  <button type="button" data-fx="full" aria-pressed="${state.fxLevel === 'full'}">フル</button>
                  <button type="button" data-fx="subtle" aria-pressed="${state.fxLevel === 'subtle'}">控えめ</button>
                  <button type="button" data-fx="off" aria-pressed="${state.fxLevel === 'off'}">オフ</button>
                </div>
                <div class="seg" id="home-intensity-seg">
                  ${SELECTABLE_EFFECT_INTENSITIES.map(v => `<button type="button" data-intensity="${v}" aria-pressed="${state.effectIntensity === v}">${EFFECT_INTENSITY_LABELS[v]}</button>`).join('')}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="home-nav-links" aria-label="ドリル・分析への導線">
          <button type="button" class="btn" id="home-nav-drills">基礎・弱点特訓へ</button>
          <button type="button" class="btn" id="home-nav-analytics">分析・記録へ</button>
          <button type="button" class="btn" id="home-nav-vocab">語彙学習へ</button>
        </section>
      </div>
    </details>
  `;

  // Top 3 choices
  $('home-quick-play')?.addEventListener('click', () => startQuickPlay(actions));
  $('home-quick-daily')?.addEventListener('click', () => startDailyRun(actions));
  $('home-quick-vocab')?.addEventListener('click', () => openVocabView(actions));

  // Accordion open/close (do not persist)
  const detailsEl = $('home-details') as HTMLDetailsElement | null;
  detailsEl?.addEventListener('toggle', () => {
    detailsOpen = detailsEl.open;
  });

  // Details actions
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

  // Theme, sound & FX controls inside details
  $('home-theme-seg')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-theme]');
    if (!btn || !isTheme(btn.dataset.theme)) return;
    state.theme = btn.dataset.theme;
    settings.set('kaida.theme', state.theme);
    applyGlobalAppearance();
    syncSettingsUi();
    renderHome(actions);
  });

  $('home-sound-seg')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-sound]');
    if (!btn || !isSoundProfile(btn.dataset.sound)) return;
    state.soundProfile = btn.dataset.sound;
    audio.profile = state.soundProfile;
    settings.set('kaida.soundProfile', state.soundProfile);
    audio.preview();
    syncSettingsUi();
    renderHome(actions);
  });

  $('home-sound-toggle')?.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    audio.enabled = state.soundEnabled;
    settings.set('sound', state.soundEnabled);
    syncSettingsUi();
    renderHome(actions);
  });

  $('home-fx-seg')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-fx]');
    if (!btn || !isFxLevel(btn.dataset.fx)) return;
    state.fxLevel = btn.dataset.fx;
    settings.set('kaida.fxLevel', state.fxLevel);
    applyGlobalAppearance();
    syncSettingsUi();
    renderHome(actions);
  });

  $('home-intensity-seg')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-intensity]');
    if (!btn || !isSelectableEffectIntensity(btn.dataset.intensity)) return;
    state.effectIntensity = btn.dataset.intensity;
    settings.set('kaida.effectIntensity', state.effectIntensity);
    applyGlobalAppearance();
    syncSettingsUi();
    renderHome(actions);
  });

  $('home-open-settings-btn')?.addEventListener('click', () => {
    $('open-settings')?.click();
  });

  $('home-nav-drills')?.addEventListener('click', () => actions.navigateDrills());
  $('home-nav-analytics')?.addEventListener('click', () => actions.navigateAnalytics());
  $('home-nav-vocab')?.addEventListener('click', () => openVocabView(actions));
}

export function handleHomeKeydown(e: KeyboardEvent, tag: string | undefined, actions: AppActions) {
  if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && tag !== 'BUTTON' && tag !== 'SUMMARY') {
    e.preventDefault();
    startQuickPlay(actions);
  }
}
