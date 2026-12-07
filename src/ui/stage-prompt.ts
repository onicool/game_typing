import { normalizeReading } from '../engine/romaji';
import type { Round } from '../game/round';

export interface StagePromptNodes {
  stageTag: HTMLElement;
  passageBox: HTMLElement;
  passagePrev: HTMLElement;
  passageCurr: HTMLElement;
  passageNext: HTMLElement;
  wordDisplay: HTMLElement;
  wordReading: HTMLElement;
  romajiStrip: HTMLElement;
  lookahead: HTMLElement;
}

const MAX_WINDOW = 44;

/**
 * Reusable-DOM prompt renderer for the play stage:
 * - Zero full innerHTML replacement per keystroke
 * - Smooth sliding caret tracking active character
 * - Pop/sublimation animation on newly typed characters & themed miss feedback
 * - Slide-in transition for lookahead words
 * - Immersive focus dimming for passage mode
 */
export class StagePrompt {
  private readonly nodes: StagePromptNodes;
  private readonly caretEl: HTMLSpanElement;
  private readonly leadEllipsis: HTMLSpanElement;
  private readonly trailEllipsis: HTMLSpanElement;
  private readonly charPool: HTMLSpanElement[] = [];

  private readonly rdDoneEl: HTMLSpanElement;
  private readonly rdRestEl: HTMLSpanElement;

  private readonly lookLabelEl: HTMLSpanElement;
  private readonly lookNextEl: HTMLSpanElement;
  private readonly lookFollowingEl: HTMLSpanElement;
  private readonly lookFinalEl: HTMLSpanElement;

  private lastWordKey = '';
  private lastTypedLen = 0;
  private lastWinStart = 0;
  private lastLookNextText = '';
  private lastSegmentIdx = -1;
  private activeSpan: HTMLSpanElement | null = null;

  constructor(nodes: StagePromptNodes) {
    this.nodes = nodes;

    // Initialize reusable romaji strip children
    this.nodes.romajiStrip.textContent = '';
    this.caretEl = document.createElement('span');
    this.caretEl.className = 'romaji-caret';
    this.caretEl.setAttribute('aria-hidden', 'true');
    this.nodes.romajiStrip.appendChild(this.caretEl);

    this.leadEllipsis = document.createElement('span');
    this.leadEllipsis.className = 'ch-done ch-ellipsis';
    this.leadEllipsis.textContent = '…';
    this.leadEllipsis.hidden = true;
    this.nodes.romajiStrip.appendChild(this.leadEllipsis);

    for (let i = 0; i < MAX_WINDOW; i++) {
      const span = document.createElement('span');
      span.className = 'ch-slot';
      span.hidden = true;
      this.charPool.push(span);
      this.nodes.romajiStrip.appendChild(span);
    }

    this.trailEllipsis = document.createElement('span');
    this.trailEllipsis.className = 'ch-rest ch-ellipsis';
    this.trailEllipsis.textContent = '…';
    this.trailEllipsis.hidden = true;
    this.nodes.romajiStrip.appendChild(this.trailEllipsis);

    // Initialize reusable reading spans
    this.nodes.wordReading.textContent = '';
    this.rdDoneEl = document.createElement('span');
    this.rdDoneEl.className = 'rd-done';
    this.rdRestEl = document.createElement('span');
    this.rdRestEl.className = 'rd-rest';
    this.nodes.wordReading.append(this.rdDoneEl, this.rdRestEl);

    // Initialize reusable lookahead nodes
    this.nodes.lookahead.textContent = '';
    this.lookFinalEl = document.createElement('span');
    this.lookFinalEl.className = 'muted';
    this.lookFinalEl.textContent = '最終ワード';
    this.lookFinalEl.hidden = true;

    this.lookLabelEl = document.createElement('span');
    this.lookLabelEl.textContent = '次:';
    this.lookNextEl = document.createElement('span');
    this.lookNextEl.className = 'lookahead-word';
    this.lookFollowingEl = document.createElement('span');
    this.lookFollowingEl.className = 'lookahead-word lookahead-next';
    this.nodes.lookahead.append(this.lookFinalEl, this.lookLabelEl, this.lookNextEl, this.lookFollowingEl);
  }

  getActiveCharRect(): DOMRect {
    return this.activeSpan?.getBoundingClientRect() ?? this.nodes.romajiStrip.getBoundingClientRect();
  }

  sync(round: Round, wasMiss: boolean): void {
    const w = round.word;
    const normReading = normalizeReading(w.reading);
    const kanaDone = round.session.kanaDone;
    const typedLen = round.session.typed.length;
    const guide = round.session.guide;

    const wordKey = `${round.wordsDone}:${w.display}:${w.reading}`;
    const wordChanged = wordKey !== this.lastWordKey;
    const justTypedIdx = !wordChanged && !wasMiss && typedLen > this.lastTypedLen ? typedLen - 1 : -1;

    // 1. Stage tag
    const pick = round.currentPick;
    if (pick.target) {
      this.nodes.stageTag.textContent = `弱点ターゲット: ${pick.target}`;
      this.nodes.stageTag.className = 'stage-tag is-weak';
    } else if (w.source) {
      const srcText = w.source.person ? `${w.source.person} · ${w.source.title}` : w.source.title;
      this.nodes.stageTag.textContent = srcText;
      this.nodes.stageTag.className = 'stage-tag';
    } else {
      this.nodes.stageTag.textContent = `${round.wordsDone + 1}語目`;
      this.nodes.stageTag.className = 'stage-tag';
    }

    // 2. Passage vs word display (with immersive focus in passage mode)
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
      this.nodes.passageBox.hidden = false;
      this.nodes.passageBox.classList.add('is-immersive');
      this.nodes.passagePrev.textContent = activeIdx > 0 ? w.segments[activeIdx - 1].display : '';
      this.nodes.passageCurr.textContent = `【文 ${activeIdx + 1}/${w.segments.length}】 ${w.segments[activeIdx].display}`;
      this.nodes.passageNext.textContent = activeIdx + 1 < w.segments.length ? `次文: ${w.segments[activeIdx + 1].display}` : '最終文';
      if (activeIdx !== this.lastSegmentIdx || wordChanged) {
        this.nodes.passageCurr.classList.remove('is-focus-shift');
        void this.nodes.passageCurr.offsetWidth;
        this.nodes.passageCurr.classList.add('is-focus-shift');
        this.lastSegmentIdx = activeIdx;
      }
      this.nodes.wordDisplay.hidden = true;
    } else {
      this.nodes.passageBox.hidden = true;
      this.nodes.passageBox.classList.remove('is-immersive');
      this.lastSegmentIdx = -1;
      this.nodes.wordDisplay.hidden = false;
      if (wordChanged || this.nodes.wordDisplay.textContent !== w.display) {
        this.nodes.wordDisplay.textContent = w.display;
        if (wordChanged) {
          this.nodes.wordDisplay.classList.remove('is-word-enter');
          void this.nodes.wordDisplay.offsetWidth;
          this.nodes.wordDisplay.classList.add('is-word-enter');
        }
      }
    }

    // 3. Reading highlight (reused spans)
    const isLiteralEnglish = w.display === w.reading && /^[a-zA-Z0-9\s.,'-]+$/.test(w.display);
    if (isLiteralEnglish) {
      this.rdDoneEl.textContent = '';
      this.rdRestEl.textContent = '';
    } else {
      const sliceReading = normReading.slice(segStart, segEnd);
      const localDone = Math.max(0, Math.min(sliceReading.length, kanaDone - segStart));
      this.rdDoneEl.textContent = sliceReading.slice(0, localDone);
      this.rdRestEl.textContent = sliceReading.slice(localDone);
    }

    // 4. Romaji character spans (DOM-reused pool + sliding caret)
    const winStart = guide.length <= MAX_WINDOW ? 0 : Math.max(0, typedLen - 12);
    const winEnd = guide.length <= MAX_WINDOW ? guide.length : Math.min(guide.length, winStart + MAX_WINDOW);
    const visibleCount = winEnd - winStart;
    const windowShifted = winStart !== this.lastWinStart;

    this.leadEllipsis.hidden = winStart <= 0;
    this.trailEllipsis.hidden = winEnd >= guide.length;
    this.activeSpan = null;

    for (let slot = 0; slot < MAX_WINDOW; slot++) {
      const span = this.charPool[slot];
      if (slot >= visibleCount) {
        span.hidden = true;
        span.removeAttribute('id');
        span.className = 'ch-slot';
        continue;
      }
      const guideIdx = winStart + slot;
      const ch = guide[guideIdx] === ' ' ? '␣' : guide[guideIdx];
      span.hidden = false;
      if (span.textContent !== ch) span.textContent = ch;

      if (guideIdx < typedLen) {
        span.removeAttribute('id');
        if (guideIdx === justTypedIdx) {
          span.className = 'ch-done';
          void span.offsetWidth;
          span.className = 'ch-done is-just-typed';
        } else {
          span.className = 'ch-done';
        }
      } else if (guideIdx === typedLen) {
        span.id = 'active-romaji-ch';
        this.activeSpan = span;
        if (wasMiss) {
          span.className = 'ch-active';
          void span.offsetWidth;
          span.className = 'ch-active is-miss';
        } else {
          span.className = 'ch-active';
        }
      } else {
        span.removeAttribute('id');
        span.className = 'ch-rest';
      }
    }

    this.updateCaret(wordChanged || windowShifted, wasMiss);

    // 5. Lookahead strip (slide-in on word advance)
    if (round.mode === 'passage' || (Number.isFinite(round.wordLimit) && round.wordsDone + 1 >= round.wordLimit)) {
      this.lookFinalEl.hidden = false;
      this.lookLabelEl.hidden = true;
      this.lookNextEl.hidden = true;
      this.lookFollowingEl.hidden = true;
      this.lastLookNextText = '';
    } else {
      const nextText = round.nextWord.display;
      const hasFollowing = !(Number.isFinite(round.wordLimit) && round.wordsDone + 2 >= round.wordLimit);
      this.lookFinalEl.hidden = true;
      this.lookLabelEl.hidden = false;
      this.lookNextEl.hidden = false;
      this.lookNextEl.textContent = nextText;
      this.lookFollowingEl.hidden = !hasFollowing;
      this.lookFollowingEl.textContent = hasFollowing ? round.followingWord.display : '';

      if (nextText !== this.lastLookNextText && this.lastLookNextText !== '') {
        this.lookNextEl.classList.remove('is-entering');
        this.lookFollowingEl.classList.remove('is-entering');
        void this.lookNextEl.offsetWidth;
        this.lookNextEl.classList.add('is-entering');
        if (hasFollowing) this.lookFollowingEl.classList.add('is-entering');
      }
      this.lastLookNextText = nextText;
    }

    this.lastWordKey = wordKey;
    this.lastTypedLen = typedLen;
    this.lastWinStart = winStart;
  }

  private updateCaret(snap: boolean, wasMiss: boolean): void {
    const target = this.activeSpan;
    if (!target) {
      this.caretEl.style.opacity = '0';
      return;
    }
    const x = target.offsetLeft;
    const y = target.offsetTop + target.offsetHeight - 3;
    const w = Math.max(target.offsetWidth, 8);

    this.caretEl.classList.toggle('is-miss', wasMiss);
    if (snap) {
      this.caretEl.classList.add('is-snap');
      this.caretEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      this.caretEl.style.width = `${w}px`;
      this.caretEl.style.opacity = '1';
      void this.caretEl.offsetWidth;
      this.caretEl.classList.remove('is-snap');
    } else {
      this.caretEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      this.caretEl.style.width = `${w}px`;
      this.caretEl.style.opacity = '1';
    }
  }
}
