import './style.css';
import { normalizeReading } from './engine/romaji';
import { COURSE_META, DICTIONARIES, type Dictionary, type Word } from './content/words';
import { DRILL_CATALOG, buildReviewDictionary, getDrillCourse } from './content/drills';
import { Round, type RoundMode, type RoundResult } from './game/round';
import { comboLabel, comboMultiplier } from './game/score';
import { evaluateRank } from './game/rank';
import {
  MILESTONES,
  dailySeed,
  loadProfile,
  recordKey,
  recordRunToProfile,
  saveProfile,
  todayKey,
  type ProfileState,
  type ProfileUpdateResult,
} from './game/profile';
import { analyze } from './stats/analyze';
import { loadBaselines, updateBaselines } from './stats/baselines';
import { PatchSource } from './stats/select';
import { loadEvents, loadSessions, saveSession, type SessionMeta } from './stats/store';
import type { Report, StoredKey, Vuln } from './stats/types';
import { createSettingsStore, isBoolean, isSpellingPreferences, isVolume } from './storage/settings';
import { Audio, type SoundProfile } from './fx/audio';
import { ProceduralBgm, type BgmStyle } from './fx/bgm';
import { CanvasFx, type FxLevel, type ThemeName } from './fx/canvas-fx';
import { DialogFocus } from './ui/dialog';
import { TactileKeyboard, type KeyboardMode } from './ui/keyboard';
import { renderFingerBalance, renderReport } from './ui/report';

// ---- DOM & Utilities ---------------------------------------------------

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const root = $('kaida-root');
const appMain = $('app-main');
const dialogs = new DialogFocus(root);

// ---- Settings & Validators ---------------------------------------------

const isTheme = (v: unknown): v is ThemeName => v === 'washi' || v === 'sumi';
const isKbMode = (v: unknown): v is KeyboardMode => v === 'always' || v === 'on-miss' || v === 'hidden';
const isSoundProfile = (v: unknown): v is SoundProfile =>
  v === 'tactile' || v === 'crystal' || v === 'typewriter' || v === 'minimal';
const isBgmStyle = (v: unknown): v is BgmStyle => v === 'off' || v === 'lofi' || v === 'drive';
const isFxLevel = (v: unknown): v is FxLevel => v === 'full' || v === 'subtle' || v === 'off';
type HomeMode = 'score' | 'rush' | 'precision' | 'daily';
const isHomeMode = (v: unknown): v is HomeMode => v === 'score' || v === 'rush' || v === 'precision' || v === 'daily';
const isDurationSec = (v: unknown): v is 30 | 60 | 90 => v === 30 || v === 60 || v === 90;
type PrecisionPreset = '15w3l' | '30w3l' | '15w1l';
const isPrecisionPreset = (v: unknown): v is PrecisionPreset => v === '15w3l' || v === '30w3l' || v === '15w1l';
const isCourseId = (v: unknown): v is string => typeof v === 'string' && DICTIONARIES.some(d => d.id === v);

const settings = createSettingsStore(issue => {
  const text = issue === 'invalid'
    ? '一部の設定データに互換性がありません。一時設定で動作し、元の保存データは保持しています。'
    : issue === 'unavailable'
      ? 'ブラウザの保存機能が制限されています。設定・記録はこの画面を開いている間のみ保持されます。'
      : '';
  for (const id of ['storage-status', 'settings-save-state']) {
    const el = $(id);
    if (el) {
      el.textContent = text;
      el.hidden = !text;
    }
  }
});

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let theme: ThemeName = settings.get('kaida.theme', 'washi', isTheme);
let kbMode: KeyboardMode = settings.get('kaida.kbMode', 'always', isKbMode);
let useCountdown: boolean = settings.get('kaida.countdown', false, isBoolean);
let soundProfile: SoundProfile = settings.get('kaida.soundProfile', 'tactile', isSoundProfile);
let soundEnabled: boolean = settings.get('sound', true, isBoolean);
let soundVolume: number = settings.get('volume', 0.75, isVolume);
let bgmStyle: BgmStyle = settings.get('kaida.bgmStyle', 'off', isBgmStyle);
let bgmVolume: number = settings.get('kaida.bgmVolume', 0.25, isVolume);
let fxLevel: FxLevel = settings.get('kaida.fxLevel', reducedMotion.matches ? 'subtle' : 'full', isFxLevel);
const prefs = settings.get('prefs', {}, isSpellingPreferences);

let homeMode: HomeMode = settings.get('kaida.mode', 'score', isHomeMode);
let selectedCourseId: string = settings.get('kaida.course', 'jp-core', isCourseId);
let durationSec: 30 | 60 | 90 = settings.get('kaida.durationSec', 60, isDurationSec);
let precisionPreset: PrecisionPreset = settings.get('kaida.precisionPreset', '15w3l', isPrecisionPreset);

let profile: ProfileState = loadProfile();

// ---- Subsystems --------------------------------------------------------

const audio = new Audio();
audio.enabled = soundEnabled;
audio.setVolume(soundVolume);
audio.profile = soundProfile;
audio.onAvailabilityChange = () => syncSettingsUi();

const bgm = new ProceduralBgm();
bgm.setStyle(bgmStyle);
bgm.setVolume(bgmVolume);

const canvasFx = new CanvasFx();
const keyboard = new TactileKeyboard();

// ---- App State ---------------------------------------------------------

type ViewName = 'home' | 'play' | 'result' | 'drills' | 'analytics';
let currentView: ViewName = 'home';
let openModal: 'pause-dialog' | 'settings-dialog' | null = null;

interface ActiveRunConfig {
  label: string;
  mode: RoundMode;
  dict: Dictionary;
  ruleKey: string;
  durationMs?: number;
  maxLives?: number;
  wordLimit?: number;
  seed?: number;
  isDaily?: boolean;
  drillId?: string;
  focusTarget?: string | null;
  source?: PatchSource;
  previousBestScore: number | null;
}

interface CompletedRunView {
  config: ActiveRunConfig;
  result: RoundResult;
  elapsedMs: number;
  saveStatus: 'persistent' | 'memory' | 'saving';
  profileUpdate: ProfileUpdateResult;
}

let activeConfig: ActiveRunConfig | null = null;
let round: Round | null = null;
let lastResultView: CompletedRunView | null = null;
let playRaf = 0;
let countdownTimer: ReturnType<typeof setInterval> | null = null;
let countdownLeft = 0;
let retryArmedUntil = 0;
let imeToastTimer: ReturnType<typeof setTimeout> | null = null;
let lastWaveNotified = 1;
let lastTimerExtendFlashUntil = 0;

// Analytics state
let analyticsDictId = 'all';
let analyticsMetric: 'latency' | 'miss' = 'latency';
let analyticsAbort: AbortController | null = null;
let cachedReport: { dictId: string; data: Report; sessions: SessionMeta[] } | null = null;
let topHomeWeakness: { vuln: Vuln; dictId: string } | null = null;

// Cached play DOM refs
interface PlayDom {
  timer: HTMLElement;
  lives: HTMLElement;
  wave: HTMLElement;
  score: HTMLElement;
  acc: HTMLElement;
  speed: HTMLElement;
  pace: HTMLElement;
  comboPill: HTMLElement;
  comboCount: HTMLElement;
  comboBadge: HTMLElement;
  rhythmDots: HTMLElement;
  feverFill: HTMLElement;
  stageCard: HTMLElement;
  stageTag: HTMLElement;
  passageBox: HTMLElement;
  passagePrev: HTMLElement;
  passageCurr: HTMLElement;
  passageNext: HTMLElement;
  wordDisplay: HTMLElement;
  wordReading: HTMLElement;
  romajiStrip: HTMLElement;
  lookahead: HTMLElement;
  startHint: HTMLElement;
  retryHint: HTMLElement;
  kbToggleBtn: HTMLElement;
  imeToast: HTMLElement;
  countdownOverlay: HTMLElement;
  countdownNum: HTMLElement;
}
let playDom: PlayDom | null = null;

// ---- Theme & Effect Sync -----------------------------------------------

function applyGlobalAppearance() {
  document.body.dataset.theme = theme;
  const effectiveFx: FxLevel = reducedMotion.matches && fxLevel === 'full' ? 'subtle' : fxLevel;
  root.classList.toggle('effects-off', effectiveFx === 'off');
  root.classList.toggle('app-typing', currentView === 'play' && !openModal);
  canvasFx.setTheme(theme);
  canvasFx.setLevel(effectiveFx);

  const toggleBtn = $('theme-toggle');
  if (toggleBtn) {
    toggleBtn.textContent = theme === 'washi' ? '和紙 (明)' : '墨漆 (暗)';
  }
  syncTopNav();
}

function syncTopNav() {
  document.querySelectorAll<HTMLButtonElement>('.topnav button[data-nav]').forEach(btn => {
    const target = btn.dataset.nav;
    const isCurrent = target === currentView || (currentView === 'result' && target === 'home');
    btn.setAttribute('aria-current', isCurrent ? 'page' : 'false');
  });
}

function syncSettingsUi() {
  const markSeg = (id: string, val: string) => {
    const seg = $(id);
    if (!seg) return;
    seg.querySelectorAll<HTMLButtonElement>('button[data-val]').forEach(btn => {
      btn.setAttribute('aria-pressed', btn.dataset.val === val ? 'true' : 'false');
    });
  };
  markSeg('set-theme', theme);
  markSeg('set-kb', kbMode);
  markSeg('set-countdown', useCountdown ? '3sec' : 'instant');
  markSeg('set-sound-profile', soundProfile);
  markSeg('set-bgm-style', bgmStyle);
  markSeg('set-fx', fxLevel);

  const sToggle = $('sound-toggle');
  const sStatus = $('sound-status');
  const sVol = $('sound-volume') as HTMLInputElement | null;
  if (sToggle) sToggle.textContent = soundEnabled ? 'オン' : 'オフ';
  if (sStatus) {
    sStatus.textContent = audio.unavailable
      ? '音声デバイスが利用できません（入力と保存は正常です）'
      : soundEnabled ? `音量 ${Math.round(soundVolume * 100)}%` : 'ミュート中';
  }
  if (sVol) sVol.value = String(soundVolume);

  const bVol = $('bgm-volume') as HTMLInputElement | null;
  if (bVol) bVol.value = String(bgmVolume);
}

// ---- Modals ------------------------------------------------------------

function showModal(id: 'pause-dialog' | 'settings-dialog' | null) {
  const origin = document.activeElement;
  for (const name of ['pause-dialog', 'settings-dialog'] as const) {
    const el = $(name);
    if (el) el.hidden = name !== id;
  }
  openModal = id;
  dialogs.show(id ? $(id) : null, origin);
  applyGlobalAppearance();
}

function openSettings() {
  if (currentView === 'play' && round && round.started && !round.paused && !round.finished) {
    round.pause(performance.now());
    bgm.pause();
  }
  syncSettingsUi();
  showModal('settings-dialog');
}

function closeSettings() {
  showModal(null);
  if (currentView === 'play' && round && round.paused && !round.finished) {
    round.resume(performance.now());
    bgm.resume();
  }
}

function pauseActiveRun() {
  if (currentView !== 'play' || !round || round.finished || openModal) return;
  if (countdownTimer !== null) {
    clearCountdown();
    navigateHome();
    return;
  }
  round.pause(performance.now());
  bgm.pause();
  const note = $('pause-note');
  if (note && activeConfig) {
    note.textContent = `${activeConfig.label} — ${round.wordsDone}語完了 / 正確率 ${(round.accuracy() * 100).toFixed(1)}%`;
  }
  showModal('pause-dialog');
}

function resumeActiveRun() {
  if (openModal === 'pause-dialog') showModal(null);
  if (round && round.paused && !round.finished) {
    round.resume(performance.now());
    bgm.resume();
  }
}

// ---- Background Weakness Peek for Home ---------------------------------

async function refreshHomeWeakness() {
  try {
    const events = await loadEvents();
    const rep = analyze(events);
    const top = rep.vulns.find(v => v.severity !== 'INVESTIGATING') ?? null;
    topHomeWeakness = top ? { vuln: top, dictId: 'jp-core' } : null;
    if (currentView === 'home') renderHome();
  } catch { /* non-blocking */ }
}

// ---- View Switching ----------------------------------------------------

function stopPlayLoops() {
  if (playRaf) {
    cancelAnimationFrame(playRaf);
    playRaf = 0;
  }
  clearCountdown();
  if (imeToastTimer) {
    clearTimeout(imeToastTimer);
    imeToastTimer = null;
  }
  canvasFx.unmount();
  keyboard.unmount();
  playDom = null;
  bgm.stop();
}

function clearCountdown() {
  if (countdownTimer !== null) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  countdownLeft = 0;
}

function navigateHome() {
  stopPlayLoops();
  showModal(null);
  round = null;
  currentView = 'home';
  applyGlobalAppearance();
  renderHome();
  void refreshHomeWeakness();
}

function navigateDrills() {
  stopPlayLoops();
  showModal(null);
  round = null;
  currentView = 'drills';
  applyGlobalAppearance();
  renderDrills();
}

function navigateAnalytics() {
  stopPlayLoops();
  showModal(null);
  round = null;
  currentView = 'analytics';
  applyGlobalAppearance();
  renderAnalyticsShell();
  void loadAnalyticsData();
}

// ---- Home View ---------------------------------------------------------

function ruleKeyForHome(mode: HomeMode): string {
  if (mode === 'score') return `${durationSec}s`;
  if (mode === 'rush') return 'rush30';
  if (mode === 'precision') return precisionPreset;
  return 'daily60';
}

function renderRankSeal(grade: string, title: string, accent: string, large = false): string {
  return `
    <div class="rank-seal accent-${esc(accent)}${large ? ' is-lg' : ''}">
      <span class="rank-seal-grade">${esc(grade)}</span>
      <span class="rank-seal-title">${esc(title)}</span>
    </div>
  `;
}

function renderHome() {
  const bestRankEval = evaluateRank(profile.bestRating / 60, 1);
  const today = todayKey();
  const dailyDoneToday = profile.daily.todayDate === today && profile.daily.todayAttempts > 0;
  const currentRuleKey = ruleKeyForHome(homeMode);

  const selectedDict = DICTIONARIES.find(d => d.id === selectedCourseId);
  const selectedIsPassage = homeMode === 'score' && selectedDict?.kind === 'passage';

  const ruleControls = homeMode === 'score'
    ? (selectedIsPassage
      ? `<span class="small muted">選択中の長文コースは制限時間なしで完走タイムと正確率を計測します</span>`
      : `
        <div class="seg" id="home-duration-seg" aria-label="制限時間">
          ${([30, 60, 90] as const).map(s => `<button type="button" data-dur="${s}" aria-pressed="${durationSec === s}">${s}秒</button>`).join('')}
        </div>
      `)
    : homeMode === 'precision'
      ? `
        <div class="seg" id="home-precision-seg" aria-label="目標とライフ">
          <button type="button" data-preset="15w3l" aria-pressed="${precisionPreset === '15w3l'}">15語 / ライフ3</button>
          <button type="button" data-preset="30w3l" aria-pressed="${precisionPreset === '30w3l'}">30語 / ライフ3</button>
          <button type="button" data-preset="15w1l" aria-pressed="${precisionPreset === '15w1l'}">15語 / 一撃必中</button>
        </div>
      `
      : homeMode === 'rush'
        ? `<span class="small muted">初期30秒・1語クリアごとに時間延長（上限45秒）・ミスなしボーナスあり</span>`
        : `<span class="small muted">日付固定シード（${esc(today)}）・60秒同条件勝負${dailyDoneToday ? `・本日の記録 ${profile.daily.todayBestScore.toLocaleString()}点` : ''}</span>`;

  const weaknessBanner = topHomeWeakness
    ? `
      <div class="weakness-callout">
        <div>
          <p class="eyebrow">AI 指づかい診断</p>
          <strong>苦手なキー遷移 <code>${esc(topHomeWeakness.vuln.label)}</code> が見つかっています</strong>
          <span class="small muted">（1000打あたり +${Math.round(topHomeWeakness.vuln.impact)}ms の改善余地）</span>
        </div>
        <button type="button" class="btn jade compact" id="home-weakness-btn">弱点を15語特訓する</button>
      </div>
    `
    : '';

  const coursesHtml = homeMode === 'daily'
    ? ''
    : `
      <div class="section-head">
        <h2>出題コース</h2>
        <span class="small muted">クリックで選択・ダブルクリックで即開始</span>
      </div>
      <div class="course-grid" id="home-courses">
        ${COURSE_META.map(c => {
          const dict = DICTIONARIES.find(d => d.id === c.id);
          const recMode: RoundMode = homeMode === 'score' && dict?.kind === 'passage' ? 'passage' : modeToRoundMode(homeMode);
          const recRule = recMode === 'passage' ? 'passage' : currentRuleKey;
          const rec = profile.records[recordKey(recMode, c.id, recRule)];
          const pbHtml = rec
            ? `<span>自己ベスト <strong>${rec.score.toLocaleString()}</strong>点</span><span class="mono"><b>${esc(rec.grade)}</b> (${(rec.accuracy * 100).toFixed(0)}%)</span>`
            : `<span>未挑戦</span><span>—</span>`;
          return `
            <button type="button" class="course-card" data-course="${esc(c.id)}" aria-pressed="${selectedCourseId === c.id}">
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
        ${renderRankSeal(profile.bestRating > 0 ? bestRankEval.grade : '—', profile.bestRating > 0 ? bestRankEval.title : '初挑戦', profile.bestRating > 0 ? bestRankEval.accent : 'muted')}
        <div class="profile-stats">
          <div class="profile-stat"><small>最高段位評定</small><b>${profile.bestRating > 0 ? profile.bestRating : '—'}</b></div>
          <div class="profile-stat"><small>最大コンボ</small><b>${profile.bestCombo > 0 ? `${profile.bestCombo}打` : '—'}</b></div>
          <div class="profile-stat"><small>累計打鍵</small><b>${profile.totalKeys.toLocaleString()}</b></div>
          <div class="profile-stat"><small>デイリー連続</small><b>${profile.daily.streak}日</b></div>
        </div>
      </aside>
    </section>

    <section class="mode-panel" aria-label="モード選択">
      <div class="mode-tabs" id="home-mode-tabs">
        <button type="button" class="mode-tab" data-mode="score" aria-pressed="${homeMode === 'score'}">
          <div class="mode-tab-name"><span>スコアアタック</span><span class="mode-tab-tag">TIME</span></div>
          <p>制限時間内でコンボと精度を競う正統派計測。</p>
        </button>
        <button type="button" class="mode-tab" data-mode="rush" aria-pressed="${homeMode === 'rush'}">
          <div class="mode-tab-name"><span>エンドレスラッシュ</span><span class="mode-tab-tag">EXTEND</span></div>
          <p>1語打つごとに秒数延長。途切れない爽快連打。</p>
        </button>
        <button type="button" class="mode-tab" data-mode="precision" aria-pressed="${homeMode === 'precision'}">
          <div class="mode-tab-name"><span>精度サバイバル</span><span class="mode-tab-tag">LIFE</span></div>
          <p>限られたライフで正確な打ち切りを目指す集中戦。</p>
        </button>
        <button type="button" class="mode-tab" data-mode="daily" aria-pressed="${homeMode === 'daily'}">
          <div class="mode-tab-name"><span>今日のデイリー</span><span class="mode-tab-tag">DAILY</span></div>
          <p>毎日更新の固定シード60秒。連続記録を伸ばそう。</p>
        </button>
      </div>
      <div class="rule-strip">
        <span class="eyebrow" style="margin:0">ルール設定</span>
        <div>${ruleControls}</div>
      </div>
    </section>

    ${weaknessBanner}
    ${coursesHtml}

    <footer class="home-version" aria-label="バージョン情報">
      <span class="mono">${esc(__APP_VERSION__)}</span>
      <span aria-hidden="true">·</span>
      <span class="mono">Build ${esc(__BUILD_TIME_JST__)} JST</span>
    </footer>
  `;

  $('home-start-btn')?.addEventListener('click', () => startFromHome());
  $('home-weakness-btn')?.addEventListener('click', () => {
    if (topHomeWeakness) startWeaknessDrill(topHomeWeakness.dictId, topHomeWeakness.vuln.label);
  });

  $('home-mode-tabs')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-mode]');
    if (!btn || !isHomeMode(btn.dataset.mode)) return;
    homeMode = btn.dataset.mode;
    settings.set('kaida.mode', homeMode);
    renderHome();
  });

  $('home-duration-seg')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-dur]');
    if (!btn) return;
    const d = Number(btn.dataset.dur);
    if (isDurationSec(d)) {
      durationSec = d;
      settings.set('kaida.durationSec', durationSec);
      renderHome();
    }
  });

  $('home-precision-seg')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-preset]');
    if (!btn || !isPrecisionPreset(btn.dataset.preset)) return;
    precisionPreset = btn.dataset.preset;
    settings.set('kaida.precisionPreset', precisionPreset);
    renderHome();
  });

  const coursesEl = $('home-courses');
  coursesEl?.addEventListener('click', e => {
    const card = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-course]');
    if (!card || !isCourseId(card.dataset.course)) return;
    selectedCourseId = card.dataset.course;
    settings.set('kaida.course', selectedCourseId);
    renderHome();
  });
  coursesEl?.addEventListener('dblclick', e => {
    const card = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-course]');
    if (!card || !isCourseId(card.dataset.course)) return;
    selectedCourseId = card.dataset.course;
    settings.set('kaida.course', selectedCourseId);
    startFromHome();
  });
}

function modeToRoundMode(m: HomeMode): RoundMode {
  if (m === 'rush') return 'rush';
  if (m === 'precision') return 'precision';
  return 'benchmark';
}

function startFromHome() {
  audio.ensure();
  if (homeMode === 'daily') {
    const date = todayKey();
    const dict = DICTIONARIES.find(d => d.id === 'jp-core')!;
    const pb = profile.records[recordKey('benchmark', dict.id, 'daily60')]?.score ?? null;
    launchRun({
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

  const dict = DICTIONARIES.find(d => d.id === selectedCourseId) ?? DICTIONARIES[0];
  const rMode: RoundMode = dict.kind === 'passage' && homeMode === 'score' ? 'passage' : modeToRoundMode(homeMode);
  const ruleKey = ruleKeyForHome(homeMode);
  const pb = profile.records[recordKey(rMode, dict.id, ruleKey)]?.score ?? null;

  if (homeMode === 'score') {
    launchRun({
      label: dict.name,
      mode: rMode,
      dict,
      ruleKey: rMode === 'passage' ? 'passage' : `${durationSec}s`,
      durationMs: rMode === 'passage' ? undefined : durationSec * 1000,
      previousBestScore: pb,
    });
  } else if (homeMode === 'rush') {
    launchRun({
      label: `エンドレスラッシュ · ${dict.name}`,
      mode: 'rush',
      dict,
      ruleKey: 'rush30',
      durationMs: 30_000,
      previousBestScore: pb,
    });
  } else {
    const wordLimit = precisionPreset === '30w3l' ? 30 : 15;
    const maxLives = precisionPreset === '15w1l' ? 1 : 3;
    launchRun({
      label: `精度サバイバル · ${dict.name}`,
      mode: 'precision',
      dict,
      ruleKey: precisionPreset,
      wordLimit,
      maxLives,
      previousBestScore: pb,
    });
  }
}

// ---- Drills View & Launchers -------------------------------------------

function startFundamentalsDrill(drillId: string) {
  const drill = getDrillCourse(drillId);
  if (!drill) return;
  audio.ensure();
  const pb = profile.records[recordKey('drill', drill.dict.id, '20w')]?.score ?? null;
  launchRun({
    label: drill.name,
    mode: 'drill',
    dict: drill.dict,
    ruleKey: '20w',
    wordLimit: drill.wordLimit,
    drillId: drill.id,
    previousBestScore: pb,
  });
}

async function startWeaknessDrill(dictId: string, focusLabel?: string) {
  audio.ensure();
  const dict = DICTIONARIES.find(d => d.id === dictId && d.kind !== 'passage') ?? DICTIONARIES[0];
  const events = await loadEvents(dict.id);
  const rep = analyze(events, { dict: dict.id });
  const seed = Math.floor(Math.random() * 2 ** 32);
  const source = new PatchSource(dict.words, dict.id, rep.vulns, prefs, { seed, focus: focusLabel });
  const pb = profile.records[recordKey('drill', dict.id, 'weak15')]?.score ?? null;
  launchRun({
    label: focusLabel ? `弱点特訓「${focusLabel}」` : `AI弱点ミックス · ${dict.name}`,
    mode: 'drill',
    dict,
    ruleKey: 'weak15',
    wordLimit: 15,
    focusTarget: focusLabel ?? null,
    source,
    seed,
    previousBestScore: pb,
  });
}

function startMissedReview(words: Word[]) {
  if (!words.length) return;
  audio.ensure();
  const dict = buildReviewDictionary(words);
  launchRun({
    label: `ミス語復習 (${dict.words.length}語)`,
    mode: 'drill',
    dict,
    ruleKey: 'review',
    wordLimit: dict.words.length,
    previousBestScore: null,
  });
}

function renderDrills() {
  appMain.innerHTML = `
    <div class="drills-wrap">
      <section class="ai-drill-banner">
        <div>
          <p class="eyebrow">トンプソン抽出・弱点克服</p>
          <h1 style="margin:0 0 0.25rem;font-size:1.45rem;font-weight:900">AI 弱点ミックス練習</h1>
          <p class="small muted" style="margin:0">過去の打鍵速度とミス傾向から、あなたのボトルネックになっているキーを含む語を優先出題します（15語）。</p>
        </div>
        <button type="button" class="btn jade" id="drill-ai-start">AI弱点ミックスを開始</button>
      </section>

      <div>
        <div class="section-head">
          <h2>基礎フォーム別ドリル（各20語）</h2>
          <span class="small muted">正しい指づかいとリズムを体に定着させます</span>
        </div>
        <div class="drill-grid" id="drill-grid">
          ${DRILL_CATALOG.map(d => {
            const st = profile.drillCompletions[d.id];
            const statText = st
              ? `完了 ${st.count}回 · 最高精度 ${(st.bestAccuracy * 100).toFixed(1)}%`
              : '未完了';
            return `
              <article class="drill-card">
                <div>
                  <p class="eyebrow">${esc(d.subtitle)}</p>
                  <h3>${esc(d.name)}</h3>
                </div>
                <p>${esc(d.description)}</p>
                <div class="drill-keys">
                  ${d.focusKeys.map(k => `<kbd>${esc(k === ' ' ? 'SPACE' : k.toUpperCase())}</kbd>`).join('')}
                </div>
                <div class="drill-foot">
                  <span class="small muted">${statText}</span>
                  <button type="button" class="btn primary compact" data-drill-id="${esc(d.id)}">練習する</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;

  $('drill-ai-start')?.addEventListener('click', () => {
    void startWeaknessDrill('jp-core', topHomeWeakness?.vuln.label);
  });

  $('drill-grid')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-drill-id]');
    if (btn?.dataset.drillId) startFundamentalsDrill(btn.dataset.drillId);
  });
}

// ---- Play View & Real-Time Loop ----------------------------------------

function launchRun(config: ActiveRunConfig) {
  stopPlayLoops();
  showModal(null);

  activeConfig = config;
  const baselines = loadBaselines(config.dict);
  round = new Round(config.dict, prefs, {
    mode: config.mode,
    durationMs: config.durationMs,
    maxLives: config.maxLives,
    wordLimit: config.wordLimit,
    seed: config.seed,
    source: config.source,
    baselines,
  });

  currentView = 'play';
  lastWaveNotified = 1;
  lastTimerExtendFlashUntil = 0;
  retryArmedUntil = 0;
  applyGlobalAppearance();
  renderPlayShell();

  if (bgmStyle !== 'off') {
    bgm.setIntensity(0);
    bgm.start();
  }

  if (useCountdown) {
    startCountdown();
  } else {
    startPlayAnimationLoop();
  }
}

function renderPlayShell() {
  if (!activeConfig || !round) return;
  const isPrecision = round.mode === 'precision';
  const isRush = round.mode === 'rush';

  appMain.innerHTML = `
    <div class="play-wrap">
      <div class="hud-bar">
        <div class="hud-left">
          <button type="button" class="btn ghost compact" id="play-pause-btn" title="一時停止 (Esc)">一時停止</button>
          <span class="hud-course">${esc(activeConfig.label)}</span>
        </div>
        <div class="hud-center">
          <div class="hud-timer" id="hud-timer">—</div>
          <div class="hud-lives" id="hud-lives" ${isPrecision ? '' : 'hidden'}></div>
          <div class="hud-wave" id="hud-wave" ${isRush ? '' : 'hidden'}>WAVE 1</div>
        </div>
        <div class="hud-right">
          <span class="hud-pace" id="hud-pace" hidden></span>
          <div class="hud-metric"><small>正確率</small><b id="hud-acc">100.0%</b></div>
          <div class="hud-metric"><small>速度</small><b id="hud-speed">0.0打/秒</b></div>
          <div class="hud-metric"><small>スコア</small><b id="hud-score">0</b></div>
        </div>
      </div>

      <section class="stage-card" id="stage-card">
        <div class="fever-track"><div class="fever-fill" id="fever-fill"></div></div>
        <canvas class="fx-canvas" id="fx-canvas"></canvas>

        <div class="stage-meta">
          <div class="stage-meta-left">
            <span class="stage-tag" id="stage-tag">準備完了</span>
            <span class="rhythm-dots" id="rhythm-dots" data-stage="0" title="打鍵リズム安定度" aria-label="リズム安定度"><i></i><i></i><i></i></span>
          </div>
          <div class="combo-pill" id="combo-pill">
            <span id="combo-count">0 CHAIN</span>
            <span class="combo-tier-badge" id="combo-badge" hidden></span>
          </div>
        </div>

        <div class="prompt-core">
          <div class="passage-box" id="passage-box" hidden>
            <div class="passage-prev" id="passage-prev"></div>
            <div class="passage-curr" id="passage-curr"></div>
            <div class="passage-next" id="passage-next"></div>
          </div>
          <div class="word-display" id="word-display"></div>
          <div class="word-reading" id="word-reading"></div>
          <div class="romaji-strip" id="romaji-strip" aria-live="off"></div>
        </div>

        <div class="stage-foot">
          <div class="lookahead" id="lookahead"></div>
          <div class="stage-foot-actions">
            <span id="start-hint">最初のキーを打つとスタート</span>
            <button type="button" class="inline-link-btn" id="play-kb-btn">鍵盤: 常時 (F2)</button>
            <span id="retry-hint"><kbd>Tab</kbd>→<kbd>Enter</kbd> リトライ</span>
          </div>
        </div>

        <div class="countdown-overlay" id="countdown-overlay" hidden>
          <div>
            <p class="eyebrow">構え</p>
            <div class="countdown-num" id="countdown-num">3</div>
          </div>
        </div>
      </section>

      <div class="ime-toast" id="ime-toast" role="alert" hidden>
        日本語入力（IME）がオンになっています。英数（半角）モードへ切り替えてください。
      </div>

      <div id="play-keyboard"></div>
    </div>
  `;

  playDom = {
    timer: $('hud-timer'),
    lives: $('hud-lives'),
    wave: $('hud-wave'),
    score: $('hud-score'),
    acc: $('hud-acc'),
    speed: $('hud-speed'),
    pace: $('hud-pace'),
    comboPill: $('combo-pill'),
    comboCount: $('combo-count'),
    comboBadge: $('combo-badge'),
    rhythmDots: $('rhythm-dots'),
    feverFill: $('fever-fill'),
    stageCard: $('stage-card'),
    stageTag: $('stage-tag'),
    passageBox: $('passage-box'),
    passagePrev: $('passage-prev'),
    passageCurr: $('passage-curr'),
    passageNext: $('passage-next'),
    wordDisplay: $('word-display'),
    wordReading: $('word-reading'),
    romajiStrip: $('romaji-strip'),
    lookahead: $('lookahead'),
    startHint: $('start-hint'),
    retryHint: $('retry-hint'),
    kbToggleBtn: $('play-kb-btn'),
    imeToast: $('ime-toast'),
    countdownOverlay: $('countdown-overlay'),
    countdownNum: $('countdown-num'),
  };

  $('play-pause-btn')?.addEventListener('click', () => pauseActiveRun());
  playDom.kbToggleBtn.addEventListener('click', () => cycleKbMode());
  canvasFx.mount($('fx-canvas') as HTMLCanvasElement);
  keyboard.mount($('play-keyboard'));
  keyboard.setMode(kbMode);

  syncPromptDom(false);
  syncHudDom(performance.now());
}

function cycleKbMode() {
  const order: KeyboardMode[] = ['always', 'on-miss', 'hidden'];
  kbMode = order[(order.indexOf(kbMode) + 1) % order.length];
  settings.set('kaida.kbMode', kbMode);
  keyboard.setMode(kbMode);
  syncHudDom(performance.now());
}

function startCountdown() {
  if (!playDom) return;
  countdownLeft = 3;
  playDom.countdownOverlay.hidden = false;
  playDom.countdownNum.textContent = '3';
  audio.countdown(3);

  countdownTimer = setInterval(() => {
    countdownLeft--;
    if (!playDom) {
      clearCountdown();
      return;
    }
    if (countdownLeft > 0) {
      playDom.countdownNum.textContent = String(countdownLeft);
      audio.countdown(countdownLeft as 2 | 1);
    } else {
      clearCountdown();
      playDom.countdownOverlay.hidden = true;
      audio.countdown(0);
      startPlayAnimationLoop();
    }
  }, 850);
}

function startPlayAnimationLoop() {
  let prevT = performance.now();
  const step = (now: number) => {
    if (currentView !== 'play' || !round) return;
    const dt = Math.min(0.1, Math.max(0, (now - prevT) / 1000));
    prevT = now;

    round.tick(now, dt);
    if (round.finished) {
      finishActiveRun();
      return;
    }

    syncHudDom(now);
    canvasFx.setFever(round.feverActive);
    bgm.setIntensity(round.feverActive ? 1 : Math.min(0.65, round.chain / 55));

    playRaf = requestAnimationFrame(step);
  };
  playRaf = requestAnimationFrame(step);
}

function syncHudDom(now: number) {
  if (!playDom || !round || !activeConfig) return;

  // Timer or word progress
  const rem = round.remainingMs(now);
  if (Number.isFinite(rem)) {
    const secs = rem / 1000;
    playDom.timer.textContent = `${secs.toFixed(1)}s`;
    playDom.timer.classList.toggle('is-urgent', round.started && secs <= 10);
    playDom.timer.classList.toggle('is-extended', now < lastTimerExtendFlashUntil);
  } else if (Number.isFinite(round.wordLimit)) {
    playDom.timer.textContent = `${round.wordsDone} / ${round.wordLimit}語`;
    playDom.timer.classList.remove('is-urgent', 'is-extended');
  } else {
    playDom.timer.textContent = `${(round.elapsedMs(now) / 1000).toFixed(1)}s`;
    playDom.timer.classList.remove('is-urgent', 'is-extended');
  }

  // Lives
  if (round.mode === 'precision') {
    const pips: string[] = [];
    for (let i = 0; i < round.maxLives; i++) {
      pips.push(`<span class="life-pip${i >= round.lives ? ' is-lost' : ''}"></span>`);
    }
    playDom.lives.innerHTML = pips.join('');
  }

  // Wave
  if (round.mode === 'rush') {
    playDom.wave.textContent = `WAVE ${round.wave}`;
  }

  // Accuracy, score & speed
  const acc = round.accuracy();
  playDom.acc.textContent = `${(acc * 100).toFixed(1)}%`;
  playDom.acc.className = round.correct + round.misses > 0
    ? (acc >= 0.98 ? 'is-jade' : acc < 0.92 ? 'is-danger' : '')
    : '';
  playDom.score.textContent = round.score.toLocaleString();
  const elapsedSec = round.elapsedMs(now) / 1000;
  const kps = round.started && elapsedSec > 0.25 ? round.correct / elapsedSec : 0;
  playDom.speed.textContent = `${kps.toFixed(1)}打/秒`;

  // PB pace delta (when comparing against a scored PB in timed runs)
  const pb = activeConfig.previousBestScore;
  if (pb && round.started && Number.isFinite(rem)) {
    const total = round.durationMs || 60_000;
    const prog = Math.min(1, round.elapsedMs(now) / total);
    const expectedAtNow = Math.round(pb * prog);
    const delta = round.score - expectedAtNow;
    playDom.pace.hidden = false;
    playDom.pace.textContent = `PB ${delta >= 0 ? '+' : ''}${delta}`;
    playDom.pace.className = `hud-pace ${delta >= 0 ? 'is-ahead' : 'is-behind'}`;
  } else {
    playDom.pace.hidden = true;
  }

  // Combo, rhythm cadence & Fever gauge
  playDom.feverFill.style.width = `${round.feverGauge.toFixed(1)}%`;
  playDom.stageCard.classList.toggle('is-fever', round.feverActive);
  playDom.rhythmDots.dataset.stage = String(round.stage);

  playDom.comboPill.classList.toggle('is-live', round.chain >= 3);
  playDom.comboCount.textContent = `${round.chain} CHAIN`;
  const label = comboLabel(round.chain, round.feverActive);
  const mult = comboMultiplier(round.chain, round.feverActive);
  if (label) {
    playDom.comboBadge.hidden = false;
    playDom.comboBadge.textContent = `${label} ×${mult.toFixed(mult % 1 === 0 ? 1 : 2)}`;
  } else {
    playDom.comboBadge.hidden = true;
  }

  // Hints
  playDom.startHint.hidden = round.started;
  playDom.kbToggleBtn.textContent = kbMode === 'always'
    ? '鍵盤: 常時 (F2)'
    : kbMode === 'on-miss'
      ? '鍵盤: ミス時 (F2)'
      : '鍵盤: 非表示 (F2)';
  if (now < retryArmedUntil) {
    playDom.retryHint.innerHTML = '<strong><kbd>Enter</kbd> で即リトライ</strong>';
  } else {
    playDom.retryHint.innerHTML = '<kbd>Tab</kbd>→<kbd>Enter</kbd> リトライ';
  }
}

function syncPromptDom(wasMiss: boolean) {
  if (!playDom || !round) return;
  const w = round.word;
  const normReading = normalizeReading(w.reading);
  const kanaDone = round.session.kanaDone;
  const typedLen = round.session.typed.length;
  const guide = round.session.guide;

  // Stage tag (source / weakness target / mode)
  const pick = round.currentPick;
  if (pick.target) {
    playDom.stageTag.textContent = `弱点ターゲット: ${pick.target}`;
    playDom.stageTag.className = 'stage-tag is-weak';
  } else if (w.source) {
    const srcText = w.source.person ? `${w.source.person} · ${w.source.title}` : w.source.title;
    playDom.stageTag.textContent = srcText;
    playDom.stageTag.className = 'stage-tag';
  } else {
    playDom.stageTag.textContent = `${round.wordsDone + 1}語目`;
    playDom.stageTag.className = 'stage-tag';
  }

  // Passage vs word display
  let segStart = 0;
  let segEnd = normReading.length;
  if (w.segments && w.segments.length > 0) {
    let cursor = 0;
    let activeIdx = w.segments.length - 1;
    for (let i = 0; i < w.segments.length; i++) {
      const segLen = normalizeReading(w.segments[i].reading).length;
      if (kanaDone < cursor + segLen || i === w.segments.length - 1) {
        activeIdx = i;
        segStart = cursor;
        segEnd = cursor + segLen;
        break;
      }
      cursor += segLen;
    }
    playDom.passageBox.hidden = false;
    playDom.passagePrev.textContent = activeIdx > 0 ? w.segments[activeIdx - 1].display : '';
    playDom.passageCurr.textContent = `【文 ${activeIdx + 1}/${w.segments.length}】 ${w.segments[activeIdx].display}`;
    playDom.passageNext.textContent = activeIdx + 1 < w.segments.length ? `次文: ${w.segments[activeIdx + 1].display}` : '最終文';
    playDom.wordDisplay.hidden = true;
  } else {
    playDom.passageBox.hidden = true;
    playDom.wordDisplay.hidden = false;
    playDom.wordDisplay.textContent = w.display;
  }

  // Reading highlight (omit duplicate reading if literal English)
  const isLiteralEnglish = w.display === w.reading && /^[a-zA-Z0-9\s.,'-]+$/.test(w.display);
  if (isLiteralEnglish) {
    playDom.wordReading.textContent = '';
  } else {
    const sliceReading = normReading.slice(segStart, segEnd);
    const localDone = Math.max(0, Math.min(sliceReading.length, kanaDone - segStart));
    playDom.wordReading.innerHTML =
      `<span class="rd-done">${esc(sliceReading.slice(0, localDone))}</span>`
      + `<span class="rd-rest">${esc(sliceReading.slice(localDone))}</span>`;
  }

  // Romaji character spans (sliding window for ultra-long passages)
  const winStart = guide.length <= 44 ? 0 : Math.max(0, typedLen - 12);
  const winEnd = guide.length <= 44 ? guide.length : Math.min(guide.length, winStart + 44);
  const chars: string[] = [];
  if (winStart > 0) chars.push('<span class="ch-done">…</span>');
  for (let i = winStart; i < winEnd; i++) {
    const ch = guide[i] === ' ' ? '␣' : guide[i];
    if (i < typedLen) {
      chars.push(`<span class="ch-done">${esc(ch)}</span>`);
    } else if (i === typedLen) {
      chars.push(`<span class="ch-active${wasMiss ? ' is-miss' : ''}" id="active-romaji-ch">${esc(ch)}</span>`);
    } else {
      chars.push(`<span class="ch-rest">${esc(ch)}</span>`);
    }
  }
  if (winEnd < guide.length) chars.push('<span class="ch-rest">…</span>');
  playDom.romajiStrip.innerHTML = chars.join('');

  // Lookahead strip
  if (round.mode === 'passage' || (Number.isFinite(round.wordLimit) && round.wordsDone + 1 >= round.wordLimit)) {
    playDom.lookahead.innerHTML = '<span class="muted">最終ワード</span>';
  } else if (Number.isFinite(round.wordLimit) && round.wordsDone + 2 >= round.wordLimit) {
    playDom.lookahead.innerHTML = `<span>次:</span><span class="lookahead-word">${esc(round.nextWord.display)}</span>`;
  } else {
    playDom.lookahead.innerHTML =
      `<span>次:</span><span class="lookahead-word">${esc(round.nextWord.display)}</span>`
      + `<span class="lookahead-word lookahead-next">${esc(round.followingWord.display)}</span>`;
  }

  keyboard.setExpected(round.session.expected);
}

function handlePlayKeydown(e: KeyboardEvent) {
  if (!round || !playDom) return;

  // IME warning guard
  if (e.isComposing || e.key === 'Process' || e.key === 'Unidentified') {
    showImeToast();
    return;
  }

  if (e.key === 'Escape') {
    e.preventDefault();
    pauseActiveRun();
    return;
  }

  if (e.key === 'F2') {
    e.preventDefault();
    cycleKbMode();
    return;
  }

  if (e.key === 'Tab') {
    e.preventDefault();
    retryArmedUntil = performance.now() + 1800;
    syncHudDom(performance.now());
    return;
  }

  if (e.key === 'Enter' && performance.now() < retryArmedUntil && activeConfig) {
    e.preventDefault();
    retryArmedUntil = 0;
    launchRun(activeConfig);
    return;
  }

  if (countdownTimer !== null) return;
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key.length !== 1) return;

  e.preventDefault();
  audio.ensure();
  if (bgmStyle !== 'off') bgm.resume();

  // Capture target character coordinates BEFORE mutating DOM
  const activeChar = document.getElementById('active-romaji-ch');
  const charRect = activeChar?.getBoundingClientRect() ?? playDom.romajiStrip.getBoundingClientRect();
  const cx = charRect.left + charRect.width * 0.5;
  const cy = charRect.top + charRect.height * 0.5;

  const stripRect = playDom.romajiStrip.getBoundingClientRect();
  const stripCx = stripRect.left + stripRect.width * 0.5;
  const stripCy = stripRect.top + stripRect.height * 0.5;

  const now = performance.now();
  const out = round.input(e.key, now, e.code);
  if (out.late) {
    finishActiveRun();
    return;
  }
  if (round.paused) return;

  if (!out.accepted) {
    audio.miss();
    keyboard.press(e.key, false);
    canvasFx.burstMiss(cx, cy);
    playDom.stageCard.classList.remove('is-miss-shake');
    void playDom.stageCard.offsetWidth;
    playDom.stageCard.classList.add('is-miss-shake');
    syncPromptDom(true);
    syncHudDom(now);
    if (round.finished) finishActiveRun();
    return;
  }

  // Accepted keystroke!
  audio.keyHit(round.chain, out.critical, round.feverActive);
  keyboard.press(e.key, true);
  canvasFx.burstKey(cx, cy, { critical: out.critical, fever: round.feverActive, combo: round.chain });

  if (out.feverActivated) {
    audio.feverStart();
    canvasFx.burstMilestone(stripCx, stripCy - 18, 'FEVER TIME!', 'gold');
  } else if (out.comboMilestone !== null) {
    const tier = out.comboMilestone >= 100 ? 3 : out.comboMilestone >= 50 ? 2 : 1;
    audio.comboMilestone(tier);
    canvasFx.burstMilestone(stripCx, stripCy - 16, `${out.comboMilestone} CHAIN!`, 'vermilion');
  }

  if (out.wordDone) {
    audio.wordClear(out.wordClean, round.feverActive);
    playDom.stageCard.classList.remove('is-word-punch');
    void playDom.stageCard.offsetWidth;
    playDom.stageCard.classList.add('is-word-punch');

    const label = out.timeExtendMs > 0
      ? `+${(out.timeExtendMs / 1000).toFixed(1)}s`
      : out.wordClean ? `CLEAN +${out.pointsDelta}` : `+${out.pointsDelta}`;
    canvasFx.burstWord(stripCx, stripCy, stripRect.width, { clean: out.wordClean, fever: round.feverActive, label });

    if (out.timeExtendMs > 0) {
      lastTimerExtendFlashUntil = now + 500;
      audio.timeExtend();
    }
    if (round.mode === 'rush' && round.wave > lastWaveNotified) {
      lastWaveNotified = round.wave;
      canvasFx.burstMilestone(stripCx, stripCy - 24, `WAVE ${round.wave}!`, 'jade');
    }
  }

  if (round.chain >= 3 && (round.chain % 5 === 0 || out.wordDone)) {
    playDom.comboPill.classList.remove('is-pop');
    void playDom.comboPill.offsetWidth;
    playDom.comboPill.classList.add('is-pop');
  }

  syncPromptDom(false);
  syncHudDom(now);

  if (round.finished) {
    finishActiveRun();
  }
}

function showImeToast() {
  if (!playDom) return;
  playDom.imeToast.hidden = false;
  if (imeToastTimer) clearTimeout(imeToastTimer);
  imeToastTimer = setTimeout(() => {
    if (playDom) playDom.imeToast.hidden = true;
  }, 3500);
}

// ---- Run Finish, Persistence & Result View -----------------------------

function finishActiveRun() {
  if (!round || !activeConfig) return;
  const finishedRound = round;
  const config = activeConfig;
  round = null;

  stopPlayLoops();
  showModal(null);

  const res = finishedRound.result();
  const elapsedMs = finishedRound.elapsedMs(performance.now());
  const sessionId = `kaida-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const endedAt = Date.now();

  // Persist learned romaji prefs
  settings.set('prefs', prefs);
  updateBaselines(config.dict, finishedRound.log);

  const profileUpdate = recordRunToProfile(profile, {
    mode: config.mode,
    courseId: config.dict.id,
    ruleKey: config.ruleKey,
    score: res.score,
    rating: res.rating,
    grade: res.grade,
    keysPerSec: res.keysPerSec,
    accuracy: res.accuracy,
    correctKeys: finishedRound.correct,
    wordsDone: res.wordsDone,
    maxChain: res.maxChain,
    wave: res.wave,
    outcome: res.outcome,
    isDaily: config.isDaily,
    drillId: config.drillId,
    now: endedAt,
  });
  profile = profileUpdate.nextProfile;
  saveProfile(profile);

  audio.finish(profileUpdate.isNewRecord);

  const storedEvents: StoredKey[] = finishedRound.log.map(entry => ({
    ...entry,
    session: sessionId,
    mode: config.mode,
    dict: config.dict.id,
  }));

  const meta: SessionMeta = {
    session: sessionId,
    dict: config.dict.id,
    mode: config.mode,
    kanaPerSec: res.kanaPerSec,
    accuracy: res.accuracy,
    endedAt,
    score: res.score,
    rank: res.grade,
    rating: res.rating,
    grade: res.grade,
    maxChain: res.maxChain,
    wordsDone: res.wordsDone,
    wave: res.wave,
    elapsedMs,
    durationMs: config.durationMs,
    courseId: config.dict.id,
    seed: finishedRound.seed,
    outcome: res.outcome === 'failed' ? 'lost' : res.outcome === 'cleared' ? 'cleared' : 'quit',
  };

  lastResultView = {
    config,
    result: res,
    elapsedMs,
    saveStatus: 'saving',
    profileUpdate,
  };

  currentView = 'result';
  applyGlobalAppearance();
  renderResult();

  void saveSession(storedEvents, meta).then(status => {
    if (lastResultView && currentView === 'result') {
      lastResultView.saveStatus = status;
      const badge = $('result-save-state');
      if (badge) {
        badge.textContent = status === 'persistent'
          ? 'この端末の履歴に保存済み'
          : '一時保存（ブラウザのIndexedDBが制限されています）';
      }
    }
  });
}

function buildResultCoach(res: RoundResult): string {
  const parts: string[] = [];
  if (res.wordsDone === 0) {
    return 'まずは1語を焦らず確実に打ち切ることから始めましょう。';
  }
  if (res.accuracy >= 0.985) {
    parts.push('正確率が極めて安定しています。');
  } else if (res.accuracy < 0.92) {
    parts.push('スピードより先に「1打目の迷いをなくす」意識を置くと、かえって速度も伸びます。');
  } else {
    parts.push('良いリズムで打てています。');
  }
  if (res.slowBigram) {
    parts.push(`特に <code>${esc(res.slowBigram.pair)}</code> の繋がりが標準より +${Math.round(res.slowBigram.excessMs)}ms 遅れています。下の「弱点特訓」が効きます。`);
  } else if (res.missedKey) {
    parts.push(`キー <code>${esc(res.missedKey.key.toUpperCase())}</code> でミスが ${res.missedKey.count}回集中しています。ホームポジションからの指の移動を確認しましょう。`);
  } else if (res.missedWords.length > 0) {
    parts.push(`ミスが出た ${res.missedWords.length}語をすぐ復習すると指の記憶に定着します。`);
  } else if (res.accuracy >= 0.985) {
    parts.push('次のランクへ向けて、視線を「次の語（Lookahead）」へ少し早めに移してみましょう。');
  }
  return parts.join(' ');
}

function renderResult() {
  if (!lastResultView) {
    navigateHome();
    return;
  }
  const { config, result, elapsedMs, saveStatus, profileUpdate } = lastResultView;
  const rankEval = evaluateRank(result.keysPerSec, result.accuracy);
  const failed = result.outcome === 'failed';
  const prevBest = profileUpdate.previousBest;
  const scoreDelta = prevBest ? result.score - prevBest.score : null;

  const focusTarget = result.slowBigram?.pair ?? result.missedKey?.key ?? null;
  const missedWords = result.missedWords;

  const milestonesHtml = profileUpdate.newlyUnlockedMilestones.length
    ? `
      <div class="milestone-unlock-strip">
        <strong style="align-self:center">実績解除</strong>
        ${profileUpdate.newlyUnlockedMilestones.map(m => `
          <span class="milestone-pill"><b>${esc(m.badge)}</b> ${esc(m.title)}</span>
        `).join('')}
      </div>
    `
    : '';

  const wordTapeHtml = result.wordHistory.length
    ? result.wordHistory.map(rec => `
      <span class="word-chip${rec.clean ? '' : ' is-missed'}">
        <span>${esc(rec.word.display)}</span>
        <small>${(rec.elapsedMs / 1000).toFixed(2)}s${rec.misses ? ` · ミス${rec.misses}` : ''}</small>
      </span>
    `).join('')
    : '<span class="small muted">完了したワードはまだありません</span>';

  const progressText = rankEval.nextGrade
    ? `次の段位 ${rankEval.nextGrade}（${rankEval.nextTitle}）まであと ${rankEval.pointsToNext} pt`
    : '最高段位「快打・極」に到達しています！';

  const saveLabel = saveStatus === 'persistent'
    ? 'この端末の履歴に保存済み'
    : saveStatus === 'memory'
      ? '一時保存（この画面のみ）'
      : '保存中…';

  appMain.innerHTML = `
    <div class="result-wrap">
      <section class="result-hero">
        <div class="result-rank-col">
          ${renderRankSeal(failed ? '敗' : rankEval.grade, failed ? 'ライフ消滅' : rankEval.title, failed ? 'muted' : rankEval.accent, true)}
          ${profileUpdate.isNewRecord ? '<span class="new-record-badge">NEW RECORD!</span>' : ''}
        </div>

        <div class="result-metrics">
          <div class="res-stat">
            <small>スコア</small>
            <strong>${result.score.toLocaleString()}</strong>
            ${scoreDelta !== null ? `<span class="res-delta">${scoreDelta >= 0 ? `+${scoreDelta.toLocaleString()}` : scoreDelta.toLocaleString()} vs 自己ベスト</span>` : ''}
          </div>
          <div class="res-stat">
            <small>打鍵速度</small>
            <strong>${result.keysPerSec.toFixed(2)}<small style="display:inline;font-size:0.75rem"> 打/秒</small></strong>
            <span class="small muted mono">${Math.round(result.keysPerMin)} KPM</span>
          </div>
          <div class="res-stat">
            <small>正確率</small>
            <strong>${(result.accuracy * 100).toFixed(1)}%</strong>
            <span class="small muted mono">ミス ${result.misses}回</span>
          </div>
          <div class="res-stat">
            <small>最大コンボ</small>
            <strong>${result.maxChain}</strong>
            <span class="small muted mono">${result.cleanWords} / ${result.wordsDone} ノーミス</span>
          </div>
          <div class="res-stat">
            <small>${config.mode === 'rush' ? '到達Wave' : '評定値'}</small>
            <strong>${config.mode === 'rush' ? `Wave ${result.wave}` : result.rating}</strong>
            <span class="small muted mono">${(elapsedMs / 1000).toFixed(1)}秒</span>
          </div>
        </div>

        <div class="rank-progress-wrap">
          <div class="rank-progress-head">
            <span>${esc(config.label)}</span>
            <span class="mono">${esc(progressText)}</span>
          </div>
          <div class="rank-progress-track">
            <div class="rank-progress-fill" style="width:${Math.round(rankEval.progressInTier * 100)}%"></div>
          </div>
        </div>
      </section>

      ${milestonesHtml}

      <div class="result-coach"><strong>指導メモ:</strong> ${buildResultCoach(result)}</div>

      <div class="result-actions">
        <button type="button" class="btn primary" id="res-retry-btn">もう一回 <kbd>Space</kbd></button>
        ${missedWords.length ? `<button type="button" class="btn" id="res-review-btn">ミスした語だけ復習 (${missedWords.length}語) <kbd>M</kbd></button>` : ''}
        ${focusTarget ? `<button type="button" class="btn jade" id="res-weak-btn">弱点「${esc(focusTarget)}」を15語特訓 <kbd>W</kbd></button>` : ''}
        <button type="button" class="btn" id="res-analytics-btn">詳しい分析を見る <kbd>A</kbd></button>
        <button type="button" class="btn ghost" id="res-home-btn">ホームへ <kbd>H</kbd></button>
      </div>

      <section class="word-tape-card">
        <div class="section-head" style="margin-bottom:0.25rem">
          <h2 style="font-size:0.96rem">打鍵したワードの内訳</h2>
          <span class="small muted" id="result-save-state">${saveLabel}</span>
        </div>
        <div class="word-tape">${wordTapeHtml}</div>
      </section>
    </div>
  `;

  $('res-retry-btn')?.addEventListener('click', () => {
    if (lastResultView) launchRun(lastResultView.config);
  });
  $('res-review-btn')?.addEventListener('click', () => {
    if (missedWords.length) startMissedReview(missedWords);
  });
  $('res-weak-btn')?.addEventListener('click', () => {
    if (focusTarget) void startWeaknessDrill(config.dict.id, focusTarget);
  });
  $('res-analytics-btn')?.addEventListener('click', () => navigateAnalytics());
  $('res-home-btn')?.addEventListener('click', () => navigateHome());
}

// ---- Analytics View ----------------------------------------------------

function analyticsTargetName(id: string): string {
  if (id === 'all') return '全コース総合';
  return DICTIONARIES.find(d => d.id === id)?.name ?? id;
}

function analyticsDrillDict(id: string): string {
  return id === 'all' ? 'jp-core' : id;
}

function renderAnalyticsShell() {
  const dictOptions = [
    `<option value="all"${analyticsDictId === 'all' ? ' selected' : ''}>すべてのコース・ドリル（総合）</option>`,
    ...DICTIONARIES.map(d =>
      `<option value="${esc(d.id)}"${d.id === analyticsDictId ? ' selected' : ''}>${esc(d.name)}</option>`,
    ),
  ].join('');

  const ownedSet = new Set(profile.milestones);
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
          <span>05　達成マイルストーン (${profile.milestones.length} / ${MILESTONES.length})</span>
          <span class="small muted">累計 ${profile.totalSessions}ラン · ${profile.totalWords.toLocaleString()}語</span>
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
    analyticsDictId = (e.target as HTMLSelectElement).value;
    void loadAnalyticsData();
  });
  $('analytics-weak-mix')?.addEventListener('click', () => {
    const top = cachedReport?.data.vulns[0];
    void startWeaknessDrill(analyticsDrillDict(analyticsDictId), top?.label);
  });
}

async function loadAnalyticsData() {
  analyticsAbort?.abort();
  const controller = new AbortController();
  analyticsAbort = controller;
  const filterDict = analyticsDictId === 'all' ? undefined : analyticsDictId;

  try {
    const [events, sessions] = await Promise.all([
      loadEvents(filterDict, undefined, controller.signal),
      loadSessions(filterDict, undefined, controller.signal),
    ]);
    if (controller.signal.aborted || currentView !== 'analytics') return;

    const data = analyze(events, filterDict ? { dict: filterDict } : undefined);
    // Attach kanaPerSec from SessionMeta for accurate trend chart
    const metaBySession = new Map(sessions.map(s => [s.session, s]));
    for (const pt of data.trend) {
      const m = metaBySession.get(pt.session);
      if (m && Number.isFinite(m.kanaPerSec)) pt.kanaPerSec = m.kanaPerSec;
    }

    cachedReport = { dictId: analyticsDictId, data, sessions };
    renderAnalyticsContent(analyticsTargetName(analyticsDictId));
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') return;
    const host = $('report-host');
    if (host) host.innerHTML = '<p class="muted">履歴の読み込みに失敗しました。</p>';
  }
}

function renderAnalyticsContent(dictName: string) {
  if (!cachedReport) return;
  const host = $('report-host');
  const fingerHost = $('finger-balance-host');
  const recentBody = $('recent-sessions-body');
  if (!host) return;

  renderReport(host, cachedReport.data, dictName, analyticsMetric);
  if (fingerHost) fingerHost.innerHTML = renderFingerBalance(cachedReport.data);

  if (recentBody) {
    const recent = [...cachedReport.sessions].reverse().slice(0, 10);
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
    analyticsMetric = analyticsMetric === 'latency' ? 'miss' : 'latency';
    renderAnalyticsContent(dictName);
  });

  host.querySelectorAll<HTMLElement>('[data-drill-key]').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.drillKey;
      if (k) void startWeaknessDrill(analyticsDrillDict(analyticsDictId), k);
    });
  });

  host.querySelectorAll<HTMLElement>('[data-drill-index]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.drillIndex);
      const vuln = cachedReport?.data.vulns[idx];
      if (vuln) void startWeaknessDrill(analyticsDrillDict(analyticsDictId), vuln.label);
    });
  });
}

// ---- Global Event Wiring -----------------------------------------------

function setupShellListeners() {
  // Header nav
  document.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nav = btn.dataset.nav;
      if (nav === 'home') navigateHome();
      else if (nav === 'drills') navigateDrills();
      else if (nav === 'analytics') navigateAnalytics();
    });
  });

  $('theme-toggle')?.addEventListener('click', () => {
    theme = theme === 'washi' ? 'sumi' : 'washi';
    settings.set('kaida.theme', theme);
    applyGlobalAppearance();
    syncSettingsUi();
  });

  $('open-settings')?.addEventListener('click', () => openSettings());

  // Pause modal buttons
  $('pause-dialog')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-pause]');
    if (!btn) return;
    const act = btn.dataset.pause;
    if (act === 'resume') resumeActiveRun();
    else if (act === 'finish') {
      if (round && round.started) {
        round.finish(performance.now(), true);
        finishActiveRun();
      } else {
        navigateHome();
      }
    } else if (act === 'retry') {
      if (activeConfig) launchRun(activeConfig);
    } else if (act === 'home') {
      navigateHome();
    }
  });

  // Settings modal buttons
  const settingsDialog = $('settings-dialog');
  settingsDialog?.addEventListener('click', e => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-action="close-settings"]')) {
      closeSettings();
      return;
    }
    const segBtn = target.closest<HTMLButtonElement>('.seg button[data-val]');
    if (!segBtn || !segBtn.parentElement) return;
    const val = segBtn.dataset.val!;
    const group = segBtn.parentElement.id;

    if (group === 'set-theme' && isTheme(val)) {
      theme = val;
      settings.set('kaida.theme', theme);
      applyGlobalAppearance();
    } else if (group === 'set-kb' && isKbMode(val)) {
      kbMode = val;
      settings.set('kaida.kbMode', kbMode);
      keyboard.setMode(kbMode);
    } else if (group === 'set-countdown') {
      useCountdown = val === '3sec';
      settings.set('kaida.countdown', useCountdown);
    } else if (group === 'set-sound-profile' && isSoundProfile(val)) {
      soundProfile = val;
      audio.profile = val;
      settings.set('kaida.soundProfile', val);
      audio.preview();
    } else if (group === 'set-bgm-style' && isBgmStyle(val)) {
      bgmStyle = val;
      settings.set('kaida.bgmStyle', val);
      bgm.setStyle(val);
      if (currentView === 'play' && val !== 'off') {
        bgm.start();
        if (openModal) bgm.pause();
      }
    } else if (group === 'set-fx' && isFxLevel(val)) {
      fxLevel = val;
      settings.set('kaida.fxLevel', val);
      applyGlobalAppearance();
    }
    syncSettingsUi();
  });

  $('preview-sound')?.addEventListener('click', () => audio.preview());
  $('sound-toggle')?.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    audio.enabled = soundEnabled;
    settings.set('sound', soundEnabled);
    syncSettingsUi();
  });
  $('sound-volume')?.addEventListener('input', e => {
    soundVolume = Number((e.target as HTMLInputElement).value);
    audio.setVolume(soundVolume);
    settings.set('volume', soundVolume);
    syncSettingsUi();
  });
  $('bgm-volume')?.addEventListener('input', e => {
    bgmVolume = Number((e.target as HTMLInputElement).value);
    bgm.setVolume(bgmVolume);
    settings.set('kaida.bgmVolume', bgmVolume);
    syncSettingsUi();
  });

  // Global Keyboard
  window.addEventListener('keydown', e => {
    if (dialogs.active) {
      if (e.key === 'Tab') {
        dialogs.cycle(e);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (openModal === 'settings-dialog') closeSettings();
        else if (openModal === 'pause-dialog') resumeActiveRun();
      }
      return;
    }

    if (currentView === 'play') {
      handlePlayKeydown(e);
      return;
    }

    // Non-typing shortcuts
    const tag = (e.target as HTMLElement | null)?.tagName;
    const inFormControl = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    if (inFormControl) return;

    if (currentView === 'home') {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && tag !== 'BUTTON') {
        e.preventDefault();
        startFromHome();
      }
    } else if (currentView === 'result') {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && tag !== 'BUTTON' && lastResultView) {
        e.preventDefault();
        launchRun(lastResultView.config);
      } else if (e.key.toLowerCase() === 'm' && lastResultView?.result.missedWords.length) {
        e.preventDefault();
        startMissedReview(lastResultView.result.missedWords);
      } else if (e.key.toLowerCase() === 'w' && lastResultView) {
        const focus = lastResultView.result.slowBigram?.pair ?? lastResultView.result.missedKey?.key;
        if (focus) {
          e.preventDefault();
          void startWeaknessDrill(lastResultView.config.dict.id, focus);
        }
      } else if (e.key.toLowerCase() === 'a') {
        e.preventDefault();
        navigateAnalytics();
      } else if (e.key.toLowerCase() === 'h' || e.key === 'Escape') {
        e.preventDefault();
        navigateHome();
      }
    } else if (currentView === 'analytics') {
      if (e.key === 'Escape') {
        e.preventDefault();
        navigateHome();
      } else if (e.key.toLowerCase() === 'h') {
        e.preventDefault();
        analyticsMetric = analyticsMetric === 'latency' ? 'miss' : 'latency';
        renderAnalyticsContent(analyticsTargetName(analyticsDictId));
      } else if (/^[1-8]$/.test(e.key) && cachedReport) {
        const vuln = cachedReport.data.vulns[Number(e.key) - 1];
        if (vuln) {
          e.preventDefault();
          void startWeaknessDrill(analyticsDrillDict(analyticsDictId), vuln.label);
        }
      }
    }
  });

  // Auto-pause on hidden tab
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && currentView === 'play' && round && !round.paused && !round.finished && !openModal) {
      pauseActiveRun();
    }
  });

  reducedMotion.addEventListener('change', () => applyGlobalAppearance());
}

// ---- Boot --------------------------------------------------------------

setupShellListeners();
applyGlobalAppearance();
syncSettingsUi();
renderHome();
void refreshHomeWeakness();
