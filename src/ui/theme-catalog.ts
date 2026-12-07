import type { ThemeId } from '../app/contracts';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  shortLabel: string;
  polarity: 'light' | 'dark';
  description: string;
  swatches: readonly [bg: string, accent: string, jade: string];
}

export const THEME_CATALOG: readonly ThemeMeta[] = [
  {
    id: 'washi',
    name: '和紙',
    shortLabel: '和紙 (明)',
    polarity: 'light',
    description: '目に優しい生成り和紙と朱印の標準テーマ',
    swatches: ['#f6f2ea', '#d94826', '#0f8b6d'],
  },
  {
    id: 'sumi',
    name: '墨漆',
    shortLabel: '墨漆 (暗)',
    polarity: 'dark',
    description: '集中力を高める深い墨色と朱のダークテーマ',
    swatches: ['#151413', '#ef6340', '#2dd4a8'],
  },
  {
    id: 'ai',
    name: '藍染',
    shortLabel: '藍染 (暗)',
    polarity: 'dark',
    description: '静謐な日本の藍色に空色の光を添えた集中テーマ',
    swatches: ['#0f1b2d', '#56b4e9', '#38d9a9'],
  },
  {
    id: 'sakura',
    name: '桜和紙',
    shortLabel: '桜和紙 (明)',
    polarity: 'light',
    description: '淡い桜色の和紙に紅梅アクセントの軽やかなテーマ',
    swatches: ['#fbf2f4', '#d64972', '#1b8a6b'],
  },
  {
    id: 'yoru',
    name: '夜桜ネオン墨',
    shortLabel: '夜桜 (暗)',
    polarity: 'dark',
    description: '夜空の墨に桜ネオンと翡翠が映える没入テーマ',
    swatches: ['#120e18', '#ff5ca8', '#3ce6c4'],
  },
] as const;

const THEME_ID_SET = new Set<string>(THEME_CATALOG.map(t => t.id));

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && THEME_ID_SET.has(value);
}

export function getThemeMeta(id: ThemeId): ThemeMeta {
  return THEME_CATALOG.find(t => t.id === id) ?? THEME_CATALOG[0];
}

export function nextThemeId(current: ThemeId): ThemeId {
  const idx = THEME_CATALOG.findIndex(t => t.id === current);
  return THEME_CATALOG[(idx + 1) % THEME_CATALOG.length].id;
}

/**
 * Applies a theme immediately to document.body for instant preview or commitment.
 */
export function applyThemePreview(id: ThemeId, target: HTMLElement | null = typeof document !== 'undefined' ? document.body : null): void {
  if (!target) return;
  target.dataset.theme = id;
}

/**
 * Renders an accessible theme swatch selector with hover/focus instant preview.
 */
export function mountThemeCatalog(
  container: HTMLElement,
  current: ThemeId,
  onSelect: (id: ThemeId) => void,
  onPreview: (id: ThemeId) => void = applyThemePreview,
): () => void {
  let committed = current;

  const render = () => {
    container.innerHTML = `
      <div class="theme-catalog" role="group" aria-label="外観テーマ選択">
        ${THEME_CATALOG.map(t => `
          <button type="button" class="theme-swatch-btn" data-theme-id="${t.id}" aria-pressed="${t.id === committed}" title="${t.description}">
            <span class="theme-swatch-dots" aria-hidden="true">
              <i style="background:${t.swatches[0]}"></i>
              <i style="background:${t.swatches[1]}"></i>
              <i style="background:${t.swatches[2]}"></i>
            </span>
            <b>${t.name}</b>
            <small>${t.polarity === 'light' ? 'ライト' : 'ダーク'}</small>
          </button>
        `).join('')}
      </div>
    `;
  };

  const handleClick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-theme-id]');
    const id = btn?.dataset.themeId;
    if (!isThemeId(id)) return;
    committed = id;
    onPreview(id);
    onSelect(id);
    render();
  };

  const handlePreview = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-theme-id]');
    const id = btn?.dataset.themeId;
    if (isThemeId(id)) onPreview(id);
  };

  const handleLeave = () => {
    onPreview(committed);
  };

  render();
  container.addEventListener('click', handleClick);
  container.addEventListener('pointerover', handlePreview);
  container.addEventListener('focusin', handlePreview);
  container.addEventListener('pointerleave', handleLeave);

  return () => {
    container.removeEventListener('click', handleClick);
    container.removeEventListener('pointerover', handlePreview);
    container.removeEventListener('focusin', handlePreview);
    container.removeEventListener('pointerleave', handleLeave);
  };
}
