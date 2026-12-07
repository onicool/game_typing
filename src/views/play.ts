import { normalizeReading } from '../engine/romaji';
import { Round } from '../game/round';
import { comboLabel, comboMultiplier } from '../game/score';
import { recordRunToProfile, saveProfile } from '../game/profile';
import { loadBaselines, updateBaselines } from '../stats/baselines';
import { saveSession, type SessionMeta } from '../stats/store';
import type { StoredKey } from '../stats/types';
import type { KeyboardMode } from '../ui/keyboard';
import {
  $,
  appBus,
  appMain,
  applyGlobalAppearance,
  audio,
  bgm,
  canvasFx,
  esc,
  keyboard,
  settings,
  showModal,
  state,
  type ActiveRunConfig,
  type AppActions,
} from '../app/state';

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
let playRaf = 0;
let countdownTimer: ReturnType<typeof setInterval> | null = null;
let countdownLeft = 0;
let retryArmedUntil = 0;
let imeToastTimer: ReturnType<typeof setTimeout> | null = null;
let lastWaveNotified = 1;
let lastTimerExtendFlashUntil = 0;

function clearCountdown() {
  if (countdownTimer !== null) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  countdownLeft = 0;
}

export function stopPlayLoops() {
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

export function pauseActiveRun(actions: AppActions) {
  if (state.currentView !== 'play' || !state.round || state.round.finished || state.openModal) return;
  if (countdownTimer !== null) {
    clearCountdown();
    actions.navigateHome();
    return;
  }
  state.round.pause(performance.now());
  bgm.pause();
  const note = $('pause-note');
  if (note && state.activeConfig) {
    note.textContent = `${state.activeConfig.label} — ${state.round.wordsDone}語完了 / 正確率 ${(state.round.accuracy() * 100).toFixed(1)}%`;
  }
  showModal('pause-dialog');
}

export function resumeActiveRun() {
  if (state.openModal === 'pause-dialog') showModal(null);
  if (state.round && state.round.paused && !state.round.finished) {
    state.round.resume(performance.now());
    bgm.resume();
  }
}

export function launchRun(config: ActiveRunConfig, actions: AppActions) {
  stopPlayLoops();
  showModal(null);

  state.activeConfig = config;
  const baselines = loadBaselines(config.dict);
  state.round = new Round(config.dict, state.prefs, {
    mode: config.mode,
    durationMs: config.durationMs,
    maxLives: config.maxLives,
    wordLimit: config.wordLimit,
    seed: config.seed,
    source: config.source,
    baselines,
  });

  state.currentView = 'play';
  lastWaveNotified = 1;
  lastTimerExtendFlashUntil = 0;
  retryArmedUntil = 0;
  applyGlobalAppearance();
  appBus.emit('view:change', { view: 'play' });
  renderPlayShell(actions);

  if (state.bgmStyle !== 'off') {
    bgm.setIntensity(0);
    bgm.start();
  }

  if (state.useCountdown) {
    startCountdown(actions);
  } else {
    startPlayAnimationLoop(actions);
  }
}

function renderPlayShell(actions: AppActions) {
  if (!state.activeConfig || !state.round) return;
  const isPrecision = state.round.mode === 'precision';
  const isRush = state.round.mode === 'rush';

  appMain.innerHTML = `
    <div class="play-wrap">
      <div class="hud-bar">
        <div class="hud-left">
          <button type="button" class="btn ghost compact" id="play-pause-btn" title="一時停止 (Esc)">一時停止</button>
          <span class="hud-course">${esc(state.activeConfig.label)}</span>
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

  $('play-pause-btn')?.addEventListener('click', () => pauseActiveRun(actions));
  playDom.kbToggleBtn.addEventListener('click', () => cycleKbMode());
  canvasFx.mount($('fx-canvas') as HTMLCanvasElement);
  keyboard.mount($('play-keyboard'));
  keyboard.setMode(state.kbMode);

  syncPromptDom(false);
  syncHudDom(performance.now());
}

export function cycleKbMode() {
  const order: KeyboardMode[] = ['always', 'on-miss', 'hidden'];
  state.kbMode = order[(order.indexOf(state.kbMode) + 1) % order.length];
  settings.set('kaida.kbMode', state.kbMode);
  keyboard.setMode(state.kbMode);
  syncHudDom(performance.now());
}

function startCountdown(actions: AppActions) {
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
      startPlayAnimationLoop(actions);
    }
  }, 850);
}

function startPlayAnimationLoop(actions: AppActions) {
  let prevT = performance.now();
  const step = (now: number) => {
    if (state.currentView !== 'play' || !state.round) return;
    const dt = Math.min(0.1, Math.max(0, (now - prevT) / 1000));
    prevT = now;

    state.round.tick(now, dt);
    if (state.round.finished) {
      finishActiveRun(actions);
      return;
    }

    syncHudDom(now);
    canvasFx.setFever(state.round.feverActive);
    bgm.setIntensity(state.round.feverActive ? 1 : Math.min(0.65, state.round.chain / 55));

    playRaf = requestAnimationFrame(step);
  };
  playRaf = requestAnimationFrame(step);
}

function syncHudDom(now: number) {
  const round = state.round;
  if (!playDom || !round || !state.activeConfig) return;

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
  const pb = state.activeConfig.previousBestScore;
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
  playDom.kbToggleBtn.textContent = state.kbMode === 'always'
    ? '鍵盤: 常時 (F2)'
    : state.kbMode === 'on-miss'
      ? '鍵盤: ミス時 (F2)'
      : '鍵盤: 非表示 (F2)';
  if (now < retryArmedUntil) {
    playDom.retryHint.innerHTML = '<strong><kbd>Enter</kbd> で即リトライ</strong>';
  } else {
    playDom.retryHint.innerHTML = '<kbd>Tab</kbd>→<kbd>Enter</kbd> リトライ';
  }
}

function syncPromptDom(wasMiss: boolean) {
  const round = state.round;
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

function showImeToast() {
  if (!playDom) return;
  playDom.imeToast.hidden = false;
  if (imeToastTimer) clearTimeout(imeToastTimer);
  imeToastTimer = setTimeout(() => {
    if (playDom) playDom.imeToast.hidden = true;
  }, 3500);
}

export function handlePlayKeydown(e: KeyboardEvent, actions: AppActions) {
  const round = state.round;
  if (!round || !playDom) return;

  // IME warning guard
  if (e.isComposing || e.key === 'Process' || e.key === 'Unidentified') {
    showImeToast();
    return;
  }

  if (e.key === 'Escape') {
    e.preventDefault();
    pauseActiveRun(actions);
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

  if (e.key === 'Enter' && performance.now() < retryArmedUntil && state.activeConfig) {
    e.preventDefault();
    retryArmedUntil = 0;
    actions.launchRun(state.activeConfig);
    return;
  }

  if (countdownTimer !== null) return;
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key.length !== 1) return;

  e.preventDefault();
  audio.ensure();
  if (state.bgmStyle !== 'off') bgm.resume();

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
    finishActiveRun(actions);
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
    if (round.finished) finishActiveRun(actions);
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
    finishActiveRun(actions);
  }
}

export function finishActiveRun(actions: AppActions) {
  if (!state.round || !state.activeConfig) return;
  const finishedRound = state.round;
  const config = state.activeConfig;
  state.round = null;

  stopPlayLoops();
  showModal(null);

  const res = finishedRound.result();
  const elapsedMs = finishedRound.elapsedMs(performance.now());
  const sessionId = `kaida-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const endedAt = Date.now();

  // Persist learned romaji prefs
  settings.set('prefs', state.prefs);
  updateBaselines(config.dict, finishedRound.log);

  const profileUpdate = recordRunToProfile(state.profile, {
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
  state.profile = profileUpdate.nextProfile;
  saveProfile(state.profile);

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

  state.lastResultView = {
    config,
    result: res,
    elapsedMs,
    saveStatus: 'saving',
    profileUpdate,
  };

  state.currentView = 'result';
  applyGlobalAppearance();
  appBus.emit('run:finished', { view: state.lastResultView });
  appBus.emit('view:change', { view: 'result' });
  actions.showResult();

  void saveSession(storedEvents, meta).then(status => {
    if (state.lastResultView && state.currentView === 'result') {
      state.lastResultView.saveStatus = status;
      const badge = $('result-save-state');
      if (badge) {
        badge.textContent = status === 'persistent'
          ? 'この端末の履歴に保存済み'
          : '一時保存（ブラウザのIndexedDBが制限されています）';
      }
    }
  });
}
