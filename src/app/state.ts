import { DICTIONARIES, type Dictionary, type Word } from '../content/words';
import { type Round, type RoundMode, type RoundResult } from '../game/round';
import { loadProfile, type ProfileState, type ProfileUpdateResult } from '../game/profile';
import type { PatchSource } from '../stats/select';
import type { SessionMeta } from '../stats/store';
import type { Report, Vuln } from '../stats/types';
import { createSettingsStore, isBoolean, isSpellingPreferences, isVolume } from '../storage/settings';
import { Audio, type SoundProfile } from '../fx/audio';
import { ProceduralBgm, type BgmStyle } from '../fx/bgm';
import { CanvasFx, type FxLevel, type ThemeName } from '../fx/canvas-fx';
import {
  EFFECT_INTENSITY_LABELS,
  getEffectIntensityProfile,
  isEffectIntensity,
  isSelectableEffectIntensity,
  SELECTABLE_EFFECT_INTENSITIES,
  type EffectIntensity,
} from '../fx/intensity';
import { DialogFocus } from '../ui/dialog';
import { TactileKeyboard, type KeyboardMode } from '../ui/keyboard';

// ---- DOM & Formatting Utilities ----------------------------------------

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function renderRankSeal(grade: string, title: string, accent: string, large = false): string {
  return `
    <div class="rank-seal accent-${esc(accent)}${large ? ' is-lg' : ''}">
      <span class="rank-seal-grade">${esc(grade)}</span>
      <span class="rank-seal-title">${esc(title)}</span>
    </div>
  `;
}

// ---- Core App Types ----------------------------------------------------

export type HomeMode = 'score' | 'rush' | 'precision' | 'daily' | 'matsuri';
export type PrecisionPreset = '15w3l' | '30w3l' | '15w1l';
export type ViewName = 'home' | 'play' | 'result' | 'drills' | 'analytics' | 'vocab';
export type ModalId = 'pause-dialog' | 'settings-dialog';
export type AnalyticsMetric = 'latency' | 'miss';

export interface ActiveRunConfig {
  label: string;
  mode: RoundMode;
  dict: Dictionary;
  ruleKey: string;
  durationMs?: number;
  maxLives?: number;
  wordLimit?: number;
  seed?: number;
  isDaily?: boolean;
  isMatsuri?: boolean;
  drillId?: string;
  focusTarget?: string | null;
  source?: PatchSource;
  previousBestScore: number | null;
}

export interface CompletedRunView {
  config: ActiveRunConfig;
  result: RoundResult;
  elapsedMs: number;
  saveStatus: 'persistent' | 'memory' | 'saving';
  profileUpdate: ProfileUpdateResult;
  matsuriPreviousBest?: number | null;
  matsuriIsNewRecord?: boolean;
}

export interface CachedAnalyticsReport {
  dictId: string;
  data: Report;
  sessions: SessionMeta[];
}

export interface HomeWeakness {
  vuln: Vuln;
  dictId: string;
}

export interface AppActions {
  navigateHome: () => void;
  navigateDrills: () => void;
  navigateAnalytics: () => void;
  navigateVocab?: () => void;
  launchRun: (config: ActiveRunConfig) => void;
  startFundamentalsDrill: (drillId: string) => void;
  startWeaknessDrill: (dictId: string, focusLabel?: string) => Promise<void>;
  startMissedReview: (words: Word[]) => void;
  showResult: () => void;
}

// ---- Typed Event Bus ---------------------------------------------------

export interface AppEventMap {
  'view:change': { view: ViewName };
  'appearance:change': { theme: ThemeName; fxLevel: FxLevel; effectIntensity?: EffectIntensity };
  'settings:sync': void;
  'weakness:updated': { weakness: HomeWeakness | null };
  'run:finished': { view: CompletedRunView };
}

type EventHandler<T> = (payload: T) => void;

export function createEventBus<Events extends object>() {
  const listeners = new Map<keyof Events, Set<EventHandler<never>>>();
  return {
    on<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): () => void {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(handler as EventHandler<never>);
      return () => { set?.delete(handler as EventHandler<never>); };
    },
    off<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): void {
      listeners.get(event)?.delete(handler as EventHandler<never>);
    },
    emit<K extends keyof Events>(event: K, payload: Events[K]): void {
      const set = listeners.get(event);
      if (!set) return;
      for (const fn of set) {
        (fn as EventHandler<Events[K]>)(payload);
      }
    },
  };
}

export const appBus = createEventBus<AppEventMap>();

// ---- Settings Validators -----------------------------------------------

export const isTheme = (v: unknown): v is ThemeName => v === 'washi' || v === 'sumi';
export const isKbMode = (v: unknown): v is KeyboardMode => v === 'always' || v === 'on-miss' || v === 'hidden';
export const isSoundProfile = (v: unknown): v is SoundProfile =>
  v === 'tactile' || v === 'crystal' || v === 'typewriter' || v === 'minimal';
export const isBgmStyle = (v: unknown): v is BgmStyle => v === 'off' || v === 'lofi' || v === 'drive';
export const isFxLevel = (v: unknown): v is FxLevel => v === 'full' || v === 'subtle' || v === 'off';
export { isEffectIntensity, isSelectableEffectIntensity };
export const isHomeMode = (v: unknown): v is HomeMode =>
  v === 'score' || v === 'rush' || v === 'precision' || v === 'daily' || v === 'matsuri';
export const isMatsuriBest = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0;
export const isDurationSec = (v: unknown): v is 30 | 60 | 90 => v === 30 || v === 60 || v === 90;
export const isPrecisionPreset = (v: unknown): v is PrecisionPreset =>
  v === '15w3l' || v === '30w3l' || v === '15w1l';
export const isCourseId = (v: unknown): v is string =>
  typeof v === 'string' && DICTIONARIES.some(d => d.id === v);

// ---- Root DOM & Subsystems ---------------------------------------------

export const root = $('kaida-root');
export const appMain = $('app-main');
export const dialogs = new DialogFocus(root);

export const settings = createSettingsStore(issue => {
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

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

export interface AppState {
  theme: ThemeName;
  kbMode: KeyboardMode;
  useCountdown: boolean;
  soundProfile: SoundProfile;
  soundEnabled: boolean;
  soundVolume: number;
  bgmStyle: BgmStyle;
  bgmVolume: number;
  fxLevel: FxLevel;
  effectIntensity: EffectIntensity;
  readonly prefs: Record<string, string>;

  homeMode: HomeMode;
  selectedCourseId: string;
  durationSec: 30 | 60 | 90;
  precisionPreset: PrecisionPreset;

  profile: ProfileState;
  matsuriBestScore: number;

  currentView: ViewName;
  openModal: ModalId | null;

  activeConfig: ActiveRunConfig | null;
  round: Round | null;
  lastResultView: CompletedRunView | null;

  analyticsDictId: string;
  analyticsMetric: AnalyticsMetric;
  analyticsAbort: AbortController | null;
  cachedReport: CachedAnalyticsReport | null;
  topHomeWeakness: HomeWeakness | null;
}

export const state: AppState = {
  theme: settings.get('kaida.theme', 'washi', isTheme),
  kbMode: settings.get('kaida.kbMode', 'always', isKbMode),
  useCountdown: settings.get('kaida.countdown', false, isBoolean),
  soundProfile: settings.get('kaida.soundProfile', 'tactile', isSoundProfile),
  soundEnabled: settings.get('sound', true, isBoolean),
  soundVolume: settings.get('volume', 0.75, isVolume),
  bgmStyle: settings.get('kaida.bgmStyle', 'off', isBgmStyle),
  bgmVolume: settings.get('kaida.bgmVolume', 0.25, isVolume),
  fxLevel: settings.get('kaida.fxLevel', reducedMotion.matches ? 'subtle' : 'full', isFxLevel),
  effectIntensity: settings.get('kaida.effectIntensity', 'standard', isSelectableEffectIntensity),
  prefs: settings.get('prefs', {}, isSpellingPreferences),

  homeMode: settings.get('kaida.mode', 'score', isHomeMode),
  selectedCourseId: settings.get('kaida.course', 'jp-core', isCourseId),
  durationSec: settings.get('kaida.durationSec', 60, isDurationSec),
  precisionPreset: settings.get('kaida.precisionPreset', '15w3l', isPrecisionPreset),

  profile: loadProfile(),
  matsuriBestScore: Math.floor(settings.get('kaida.matsuriBest', 0, isMatsuriBest)),

  currentView: 'home',
  openModal: null,

  activeConfig: null,
  round: null,
  lastResultView: null,

  analyticsDictId: 'all',
  analyticsMetric: 'latency',
  analyticsAbort: null,
  cachedReport: null,
  topHomeWeakness: null,
};

export const audio = new Audio();
audio.enabled = state.soundEnabled;
audio.setVolume(state.soundVolume);
audio.profile = state.soundProfile;
audio.setIntensity(state.effectIntensity);
audio.onAvailabilityChange = () => syncSettingsUi();

export const bgm = new ProceduralBgm();
bgm.setStyle(state.bgmStyle);
bgm.setVolume(state.bgmVolume);
bgm.setEffectIntensity(state.effectIntensity);

export const canvasFx = new CanvasFx();
canvasFx.setIntensity(state.effectIntensity);
export const keyboard = new TactileKeyboard();

// ---- Global Appearance, Nav, Settings UI & Modals ----------------------

export function syncTopNav() {
  document.querySelectorAll<HTMLButtonElement>('.topnav button[data-nav]').forEach(btn => {
    const target = btn.dataset.nav;
    const isCurrent = target === state.currentView || (state.currentView === 'result' && target === 'home');
    btn.setAttribute('aria-current', isCurrent ? 'page' : 'false');
  });
}

export function applyGlobalAppearance() {
  document.body.dataset.theme = state.theme;
  const isMatsuriPlay = state.currentView === 'play' && Boolean(state.activeConfig?.isMatsuri);
  const targetIntensity: EffectIntensity = isMatsuriPlay ? 'matsuri' : state.effectIntensity;
  const effectiveFx: FxLevel = reducedMotion.matches && state.fxLevel === 'full' ? 'subtle' : state.fxLevel;
  const effectiveIntensity: EffectIntensity =
    reducedMotion.matches || effectiveFx === 'off' ? 'standard' : targetIntensity;
  const intensityProfile = getEffectIntensityProfile(effectiveIntensity);

  document.body.dataset.effectIntensity = effectiveIntensity;
  root.style.setProperty('--miss-shake-scale', String(intensityProfile.shakeScale));
  root.style.setProperty('--fx-flash-brightness', String(intensityProfile.flashBrightness));
  root.classList.toggle('effects-off', effectiveFx === 'off');
  root.classList.toggle('app-typing', state.currentView === 'play' && !state.openModal);
  canvasFx.setTheme(state.theme);
  canvasFx.setLevel(effectiveFx);
  canvasFx.setIntensity(effectiveIntensity);
  audio.setIntensity(targetIntensity);
  bgm.setEffectIntensity(targetIntensity);

  const toggleBtn = $('theme-toggle');
  if (toggleBtn) {
    toggleBtn.textContent = state.theme === 'washi' ? '和紙 (明)' : '墨漆 (暗)';
  }
  syncTopNav();
  appBus.emit('appearance:change', {
    theme: state.theme,
    fxLevel: effectiveFx,
    effectIntensity: effectiveIntensity,
  });
}

function ensureEffectIntensityControl() {
  if (typeof document === 'undefined') return;
  if ($('set-effect-intensity')) return;
  const grid = document.querySelector('#settings-dialog .settings-grid');
  if (!grid) return;

  const row = document.createElement('div');
  row.className = 'setting-row';
  const buttons = SELECTABLE_EFFECT_INTENSITIES
    .map(v => `<button type="button" data-val="${v}">${EFFECT_INTENSITY_LABELS[v]}</button>`)
    .join('');
  row.innerHTML = `
    <div class="setting-label">
      <strong>演出</strong>
      <small>標準（現行相当）または派手（粒子・光・音の追加レイヤー）</small>
    </div>
    <div class="seg" id="set-effect-intensity">${buttons}</div>
  `;

  const fxRow = $('set-fx')?.closest('.setting-row');
  if (fxRow && fxRow.parentElement === grid) {
    grid.insertBefore(row, fxRow);
  } else {
    grid.appendChild(row);
  }

  row.querySelector('#set-effect-intensity')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-val]');
    if (!btn) return;
    const val = btn.dataset.val;
    if (!isSelectableEffectIntensity(val)) return;
    state.effectIntensity = val;
    settings.set('kaida.effectIntensity', val);
    applyGlobalAppearance();
    syncSettingsUi();
  });
}

export function syncSettingsUi() {
  const markSeg = (id: string, val: string) => {
    const seg = $(id);
    if (!seg) return;
    seg.querySelectorAll<HTMLButtonElement>('button[data-val]').forEach(btn => {
      btn.setAttribute('aria-pressed', btn.dataset.val === val ? 'true' : 'false');
    });
  };
  markSeg('set-theme', state.theme);
  markSeg('set-kb', state.kbMode);
  markSeg('set-countdown', state.useCountdown ? '3sec' : 'instant');
  markSeg('set-sound-profile', state.soundProfile);
  ensureEffectIntensityControl();
  markSeg('set-bgm-style', state.bgmStyle);
  markSeg('set-effect-intensity', state.effectIntensity);
  markSeg('set-fx', state.fxLevel);

  const sToggle = $('sound-toggle');
  const sStatus = $('sound-status');
  const sVol = $('sound-volume') as HTMLInputElement | null;
  if (sToggle) sToggle.textContent = state.soundEnabled ? 'オン' : 'オフ';
  if (sStatus) {
    sStatus.textContent = audio.unavailable
      ? '音声デバイスが利用できません（入力と保存は正常です）'
      : state.soundEnabled ? `音量 ${Math.round(state.soundVolume * 100)}%` : 'ミュート中';
  }
  if (sVol) sVol.value = String(state.soundVolume);

  const bVol = $('bgm-volume') as HTMLInputElement | null;
  if (bVol) bVol.value = String(state.bgmVolume);
  appBus.emit('settings:sync', undefined);
}

export function showModal(id: ModalId | null) {
  const origin = document.activeElement;
  for (const name of ['pause-dialog', 'settings-dialog'] as const) {
    const el = $(name);
    if (el) el.hidden = name !== id;
  }
  state.openModal = id;
  dialogs.show(id ? $(id) : null, origin);
  applyGlobalAppearance();
}

export function recordMatsuriBestScore(score: number): { previousBest: number | null; isNewRecord: boolean } {
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
  const previousBest = state.matsuriBestScore > 0 ? state.matsuriBestScore : null;
  const isNewRecord = safeScore > 0 && safeScore > state.matsuriBestScore;
  if (isNewRecord) {
    state.matsuriBestScore = safeScore;
    settings.set('kaida.matsuriBest', safeScore);
  }
  return { previousBest, isNewRecord };
}
