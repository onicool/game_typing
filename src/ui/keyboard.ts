import { FINGER } from '../stats/layout';

export type KeyboardMode = 'always' | 'on-miss' | 'hidden';

const ROWS: readonly string[][] = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-'],
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ';'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '/'],
];

const FINGER_NAMES: Record<string, string> = {
  L4: '左手・小指',
  L3: '左手・薬指',
  L2: '左手・中指',
  L1: '左手・人差し指',
  R1: '右手・人差し指',
  R2: '右手・中指',
  R3: '右手・薬指',
  R4: '右手・小指',
};

export function fingerName(key: string): string {
  const lower = key.toLowerCase();
  if (lower === ' ') return '親指（Space）';
  const info = FINGER[lower];
  if (!info) return '';
  return FINGER_NAMES[`${info.hand}${info.finger}`] ?? '';
}

export function fingerZone(key: string): string {
  const lower = key.toLowerCase();
  if (lower === ' ') return 'thumb';
  const info = FINGER[lower];
  if (!info) return 'neutral';
  return `${info.hand.toLowerCase()}${info.finger}`;
}

function buildHandSvg(side: 'left' | 'right'): string {
  if (side === 'left') {
    return `
      <svg class="kb-hand-svg kb-hand-left" viewBox="0 0 88 76" aria-hidden="true">
        <rect class="kb-finger zone-l4" data-finger="l4" x="6" y="20" width="11" height="30" rx="5.5" />
        <rect class="kb-finger zone-l3" data-finger="l3" x="20" y="10" width="12" height="38" rx="6" />
        <rect class="kb-finger zone-l2" data-finger="l2" x="35" y="6" width="12" height="42" rx="6" />
        <rect class="kb-finger zone-l1" data-finger="l1" x="50" y="12" width="12" height="36" rx="6" />
        <rect class="kb-finger zone-thumb" data-finger="thumb" x="65" y="34" width="16" height="12" rx="6" transform="rotate(24 73 40)" />
        <path class="kb-palm" d="M10 48 C10 44 62 44 64 48 L62 64 C60 70 16 70 12 64 Z" />
      </svg>
    `;
  }
  return `
    <svg class="kb-hand-svg kb-hand-right" viewBox="0 0 88 76" aria-hidden="true">
      <rect class="kb-finger zone-thumb" data-finger="thumb" x="7" y="34" width="16" height="12" rx="6" transform="rotate(-24 15 40)" />
      <rect class="kb-finger zone-r1" data-finger="r1" x="26" y="12" width="12" height="36" rx="6" />
      <rect class="kb-finger zone-r2" data-finger="r2" x="41" y="6" width="12" height="42" rx="6" />
      <rect class="kb-finger zone-r3" data-finger="r3" x="56" y="10" width="12" height="38" rx="6" />
      <rect class="kb-finger zone-r4" data-finger="r4" x="71" y="20" width="11" height="30" rx="5.5" />
      <path class="kb-palm" d="M24 48 C26 44 78 44 78 48 L76 64 C72 70 28 70 26 64 Z" />
    </svg>
  `;
}

function keyLabel(k: string): string {
  return k === ' ' ? 'SPACE' : k.toUpperCase();
}

export class TactileKeyboard {
  private container: HTMLElement | null = null;
  private keys = new Map<string, HTMLElement>();
  private guideEl: HTMLElement | null = null;
  private compareEl: HTMLElement | null = null;
  private boardEl: HTMLElement | null = null;
  private fingerEls: SVGElement[] = [];
  private mode: KeyboardMode = 'always';
  private expected: string[] = [];
  private missRevealed = false;
  private pressTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private compareTimer: ReturnType<typeof setTimeout> | null = null;
  private correctHintTimer: ReturnType<typeof setTimeout> | null = null;

  mount(container: HTMLElement | null) {
    this.unmount();
    if (!container) return;
    this.container = container;
    container.innerHTML = '';

    const wrap = document.createElement('div');
    wrap.className = 'kb-trainer';
    this.boardEl = wrap;

    const guide = document.createElement('div');
    guide.className = 'kb-guide-bar';
    guide.setAttribute('aria-live', 'polite');
    this.guideEl = guide;
    wrap.append(guide);

    const compare = document.createElement('div');
    compare.className = 'kb-miss-compare';
    compare.setAttribute('role', 'status');
    compare.hidden = true;
    this.compareEl = compare;
    wrap.append(compare);

    const deck = document.createElement('div');
    deck.className = 'kb-deck';

    const leftHand = document.createElement('div');
    leftHand.className = 'kb-hand-panel';
    leftHand.innerHTML = `${buildHandSvg('left')}<span class="kb-hand-label">左手</span>`;

    const rightHand = document.createElement('div');
    rightHand.className = 'kb-hand-panel';
    rightHand.innerHTML = `${buildHandSvg('right')}<span class="kb-hand-label">右手</span>`;

    const rowsWrap = document.createElement('div');
    rowsWrap.className = 'kb-board';

    ROWS.forEach((row, idx) => {
      const rowEl = document.createElement('div');
      rowEl.className = `kb-tr-row kb-row-${idx}`;
      for (const ch of row) {
        const cap = document.createElement('div');
        cap.className = `kb-cap zone-${fingerZone(ch)}${ch === 'f' || ch === 'j' ? ' is-homing' : ''}`;
        cap.dataset.key = ch;
        const label = document.createElement('span');
        label.className = 'kb-cap-label';
        label.textContent = ch.toUpperCase();
        cap.append(label);
        if (ch === 'f' || ch === 'j') {
          const bump = document.createElement('i');
          bump.className = 'kb-homing-bump';
          cap.append(bump);
        }
        rowEl.append(cap);
        this.keys.set(ch, cap);
      }
      rowsWrap.append(rowEl);
    });

    const spaceRow = document.createElement('div');
    spaceRow.className = 'kb-tr-row kb-row-space';
    const spaceCap = document.createElement('div');
    spaceCap.className = 'kb-cap kb-cap-space zone-thumb';
    spaceCap.dataset.key = ' ';
    const spLabel = document.createElement('span');
    spLabel.className = 'kb-cap-label';
    spLabel.textContent = 'SPACE';
    spaceCap.append(spLabel);
    spaceRow.append(spaceCap);
    rowsWrap.append(spaceRow);
    this.keys.set(' ', spaceCap);

    deck.append(leftHand, rowsWrap, rightHand);
    wrap.append(deck);
    container.append(wrap);

    this.fingerEls = Array.from(wrap.querySelectorAll<SVGElement>('.kb-finger[data-finger]'));
    this.syncVisibility();
    this.renderExpected();
  }

  unmount() {
    for (const timer of this.pressTimers.values()) clearTimeout(timer);
    this.pressTimers.clear();
    if (this.compareTimer) {
      clearTimeout(this.compareTimer);
      this.compareTimer = null;
    }
    if (this.correctHintTimer) {
      clearTimeout(this.correctHintTimer);
      this.correctHintTimer = null;
    }
    this.keys.clear();
    this.fingerEls = [];
    this.guideEl = null;
    this.compareEl = null;
    this.boardEl = null;
    if (this.container) this.container.innerHTML = '';
    this.container = null;
  }

  setMode(mode: KeyboardMode) {
    this.mode = mode;
    if (mode !== 'on-miss') this.missRevealed = false;
    this.syncVisibility();
  }

  getMode(): KeyboardMode {
    return this.mode;
  }

  setExpected(expected: string[]) {
    this.expected = expected;
    this.renderExpected();
  }

  press(rawKey: string, correct: boolean) {
    const key = rawKey.toLowerCase();
    const cap = this.keys.get(key);
    if (cap) {
      const prevTimer = this.pressTimers.get(key);
      if (prevTimer) clearTimeout(prevTimer);
      cap.classList.remove('is-hit', 'is-miss', 'is-pressed');
      void cap.offsetWidth;
      cap.classList.add('is-pressed', correct ? 'is-hit' : 'is-miss');
      const timer = setTimeout(() => {
        cap.classList.remove('is-pressed', 'is-hit', 'is-miss');
        this.pressTimers.delete(key);
      }, 190);
      this.pressTimers.set(key, timer);
    }

    if (!correct) {
      this.showMissComparison(key);
    } else {
      this.clearMissComparison();
    }

    if (this.mode === 'on-miss') {
      if (!correct) {
        this.missRevealed = true;
        this.syncVisibility();
      } else if (this.missRevealed) {
        this.missRevealed = false;
        this.syncVisibility();
      }
    }
  }

  private showMissComparison(pressedKey: string) {
    const primary = this.expected[0]?.toLowerCase();
    if (this.compareEl && primary) {
      const pressedLabel = keyLabel(pressedKey);
      const expectedLabel = keyLabel(primary);
      const expectedFinger = fingerName(primary);
      this.compareEl.hidden = false;
      this.compareEl.innerHTML = `
        <span class="kb-cmp-miss">押下 <kbd>${escapeHtml(pressedLabel)}</kbd></span>
        <span class="kb-cmp-arrow" aria-hidden="true">→</span>
        <span class="kb-cmp-correct">正解 <kbd>${escapeHtml(expectedLabel)}</kbd>${expectedFinger ? ` <small>(${escapeHtml(expectedFinger)})</small>` : ''}</span>
      `;
      if (this.compareTimer) clearTimeout(this.compareTimer);
      this.compareTimer = setTimeout(() => {
        if (this.compareEl) this.compareEl.hidden = true;
      }, 1700);
    }

    if (primary) {
      const expectedCap = this.keys.get(primary);
      if (expectedCap) {
        expectedCap.classList.remove('is-expected-correct');
        void expectedCap.offsetWidth;
        expectedCap.classList.add('is-expected-correct');
        if (this.correctHintTimer) clearTimeout(this.correctHintTimer);
        this.correctHintTimer = setTimeout(() => {
          expectedCap.classList.remove('is-expected-correct');
        }, 650);
      }
    }
  }

  private clearMissComparison() {
    if (this.compareTimer) {
      clearTimeout(this.compareTimer);
      this.compareTimer = null;
    }
    if (this.compareEl) this.compareEl.hidden = true;
  }

  private syncVisibility() {
    if (!this.container || !this.boardEl) return;
    const show = this.mode === 'always' || (this.mode === 'on-miss' && this.missRevealed);
    this.boardEl.classList.toggle('is-collapsed', !show);
    this.container.dataset.kbMode = this.mode;
  }

  private renderExpected() {
    const targets = new Set(this.expected.map(k => k.toLowerCase()));
    for (const [k, cap] of this.keys) {
      cap.classList.toggle('is-target', targets.has(k));
    }

    // Highlight active finger on SVG hand indicators
    const primary = this.expected[0];
    const primaryZone = primary ? fingerZone(primary) : '';
    for (const el of this.fingerEls) {
      el.classList.toggle('is-active', primaryZone !== '' && el.dataset.finger === primaryZone);
    }

    if (!this.guideEl) return;
    if (!primary) {
      this.guideEl.innerHTML = '<span class="kb-guide-muted">キーを入力すると開始します</span>';
      return;
    }
    const label = keyLabel(primary);
    const finger = fingerName(primary);
    const alts = this.expected.slice(1, 3).map(keyLabel).join(' / ');
    this.guideEl.innerHTML = `
      <span class="kb-guide-chip">次のキー <kbd>${escapeHtml(label)}</kbd>${finger ? ` <b>${escapeHtml(finger)}</b>` : ''}</span>
      ${alts ? `<span class="kb-guide-alt">別綴り候補: ${escapeHtml(alts)}</span>` : ''}
      <span class="kb-guide-hint"><kbd>F2</kbd> キーボード表示切替</span>
    `;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
