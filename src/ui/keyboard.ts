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

export class TactileKeyboard {
  private container: HTMLElement | null = null;
  private keys = new Map<string, HTMLElement>();
  private guideEl: HTMLElement | null = null;
  private boardEl: HTMLElement | null = null;
  private mode: KeyboardMode = 'always';
  private expected: string[] = [];
  private missRevealed = false;
  private pressTimers = new Map<string, ReturnType<typeof setTimeout>>();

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

    wrap.append(rowsWrap);
    container.append(wrap);
    this.syncVisibility();
    this.renderExpected();
  }

  unmount() {
    for (const timer of this.pressTimers.values()) clearTimeout(timer);
    this.pressTimers.clear();
    this.keys.clear();
    this.guideEl = null;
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
      }, 170);
      this.pressTimers.set(key, timer);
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
    if (!this.guideEl) return;
    const primary = this.expected[0];
    if (!primary) {
      this.guideEl.innerHTML = '<span class="kb-guide-muted">キーを入力すると開始します</span>';
      return;
    }
    const label = primary === ' ' ? 'SPACE' : primary.toUpperCase();
    const finger = fingerName(primary);
    const alts = this.expected.slice(1, 3).map(k => k === ' ' ? 'SPACE' : k.toUpperCase()).join(' / ');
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
