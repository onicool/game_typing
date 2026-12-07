import './style.css';
import {
  $,
  appBus,
  applyGlobalAppearance,
  audio,
  bgm,
  dialogs,
  isBgmStyle,
  isFxLevel,
  isKbMode,
  isSoundProfile,
  isTheme,
  keyboard,
  reducedMotion,
  settings,
  showModal,
  state,
  syncSettingsUi,
  type AppActions,
} from './app/state';
import { handleHomeKeydown, refreshHomeWeakness, renderHome } from './views/home';
import {
  renderDrills,
  startFundamentalsDrill,
  startMissedReview,
  startWeaknessDrill,
} from './views/drills';
import {
  finishActiveRun,
  handlePlayKeydown,
  launchRun,
  pauseActiveRun,
  resumeActiveRun,
  stopPlayLoops,
} from './views/play';
import { handleResultKeydown, renderResult } from './views/result';
import { handleAnalyticsKeydown, loadAnalyticsData, renderAnalyticsShell } from './views/analytics';

// ---- Navigation & Cross-View Wiring ------------------------------------

function navigateHome() {
  stopPlayLoops();
  showModal(null);
  state.round = null;
  state.currentView = 'home';
  applyGlobalAppearance();
  appBus.emit('view:change', { view: 'home' });
  renderHome(actions);
  void refreshHomeWeakness(actions);
}

function navigateDrills() {
  stopPlayLoops();
  showModal(null);
  state.round = null;
  state.currentView = 'drills';
  applyGlobalAppearance();
  appBus.emit('view:change', { view: 'drills' });
  renderDrills(actions);
}

function navigateAnalytics() {
  stopPlayLoops();
  showModal(null);
  state.round = null;
  state.currentView = 'analytics';
  applyGlobalAppearance();
  appBus.emit('view:change', { view: 'analytics' });
  renderAnalyticsShell(actions);
  void loadAnalyticsData(actions);
}

const actions: AppActions = {
  navigateHome,
  navigateDrills,
  navigateAnalytics,
  launchRun: config => launchRun(config, actions),
  startFundamentalsDrill: drillId => startFundamentalsDrill(drillId, actions),
  startWeaknessDrill: (dictId, focusLabel) => startWeaknessDrill(dictId, focusLabel, actions),
  startMissedReview: words => startMissedReview(words, actions),
  showResult: () => renderResult(actions),
};

// ---- Settings Modal ----------------------------------------------------

function openSettings() {
  if (state.currentView === 'play' && state.round && state.round.started && !state.round.paused && !state.round.finished) {
    state.round.pause(performance.now());
    bgm.pause();
  }
  syncSettingsUi();
  showModal('settings-dialog');
}

function closeSettings() {
  showModal(null);
  if (state.currentView === 'play' && state.round && state.round.paused && !state.round.finished) {
    state.round.resume(performance.now());
    bgm.resume();
  }
}

// ---- Global Shell Listeners --------------------------------------------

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
    state.theme = state.theme === 'washi' ? 'sumi' : 'washi';
    settings.set('kaida.theme', state.theme);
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
      if (state.round && state.round.started) {
        state.round.finish(performance.now(), true);
        finishActiveRun(actions);
      } else {
        navigateHome();
      }
    } else if (act === 'retry') {
      if (state.activeConfig) actions.launchRun(state.activeConfig);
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
      state.theme = val;
      settings.set('kaida.theme', state.theme);
      applyGlobalAppearance();
    } else if (group === 'set-kb' && isKbMode(val)) {
      state.kbMode = val;
      settings.set('kaida.kbMode', state.kbMode);
      keyboard.setMode(state.kbMode);
    } else if (group === 'set-countdown') {
      state.useCountdown = val === '3sec';
      settings.set('kaida.countdown', state.useCountdown);
    } else if (group === 'set-sound-profile' && isSoundProfile(val)) {
      state.soundProfile = val;
      audio.profile = val;
      settings.set('kaida.soundProfile', val);
      audio.preview();
    } else if (group === 'set-bgm-style' && isBgmStyle(val)) {
      state.bgmStyle = val;
      settings.set('kaida.bgmStyle', val);
      bgm.setStyle(val);
      if (state.currentView === 'play' && val !== 'off') {
        bgm.start();
        if (state.openModal) bgm.pause();
      }
    } else if (group === 'set-fx' && isFxLevel(val)) {
      state.fxLevel = val;
      settings.set('kaida.fxLevel', val);
      applyGlobalAppearance();
    }
    syncSettingsUi();
  });

  $('preview-sound')?.addEventListener('click', () => audio.preview());
  $('sound-toggle')?.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    audio.enabled = state.soundEnabled;
    settings.set('sound', state.soundEnabled);
    syncSettingsUi();
  });
  $('sound-volume')?.addEventListener('input', e => {
    state.soundVolume = Number((e.target as HTMLInputElement).value);
    audio.setVolume(state.soundVolume);
    settings.set('volume', state.soundVolume);
    syncSettingsUi();
  });
  $('bgm-volume')?.addEventListener('input', e => {
    state.bgmVolume = Number((e.target as HTMLInputElement).value);
    bgm.setVolume(state.bgmVolume);
    settings.set('kaida.bgmVolume', state.bgmVolume);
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
        if (state.openModal === 'settings-dialog') closeSettings();
        else if (state.openModal === 'pause-dialog') resumeActiveRun();
      }
      return;
    }

    if (state.currentView === 'play') {
      handlePlayKeydown(e, actions);
      return;
    }

    // Non-typing shortcuts
    const tag = (e.target as HTMLElement | null)?.tagName;
    const inFormControl = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    if (inFormControl) return;

    if (state.currentView === 'home') {
      handleHomeKeydown(e, tag, actions);
    } else if (state.currentView === 'result') {
      handleResultKeydown(e, tag, actions);
    } else if (state.currentView === 'analytics') {
      handleAnalyticsKeydown(e, actions);
    }
  });

  // Auto-pause on hidden tab
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.currentView === 'play' && state.round && !state.round.paused && !state.round.finished && !state.openModal) {
      pauseActiveRun(actions);
    }
  });

  reducedMotion.addEventListener('change', () => applyGlobalAppearance());
}

// ---- Boot --------------------------------------------------------------

setupShellListeners();
applyGlobalAppearance();
syncSettingsUi();
renderHome(actions);
void refreshHomeWeakness(actions);
