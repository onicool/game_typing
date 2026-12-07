import type { WordDomain, WordEntry, WordPack } from '../app/contracts';
import type { Dictionary, Word } from '../content/words';
import { getDueCards, type SrsStoreState, type VocabStudyMode } from './srs';

export type { VocabStudyMode } from './srs';

export interface VocabSessionOptions {
  domain: WordDomain;
  mode: VocabStudyMode;
  count?: number;
  level?: 1 | 2 | 3 | 'all';
  showExampleEn?: boolean;
  srsOnly?: boolean;
}

export interface VocabTypingBuild {
  dict: Dictionary;
  entries: WordEntry[];
  entryByWordKey: Map<string, WordEntry>;
  dueCountUsed: number;
}

const DOMAIN_ORDER: readonly WordDomain[] = ['law', 'ai', 'security', 'culture', 'english'];

// Dynamic glob loader: adding or replacing JSON files under src/content/wordpacks/ requires zero code changes.
const packModules = import.meta.glob<WordPack>('../content/wordpacks/*.json', {
  eager: true,
  import: 'default',
});

function isValidWordEntry(e: unknown): e is WordEntry {
  if (!e || typeof e !== 'object') return false;
  const r = e as Record<string, unknown>;
  return typeof r.id === 'string'
    && typeof r.word === 'string'
    && typeof r.meaning === 'string'
    && typeof r.domain === 'string'
    && (r.level === 1 || r.level === 2 || r.level === 3);
}

function isValidWordPack(p: unknown): p is WordPack {
  if (!p || typeof p !== 'object') return false;
  const r = p as Record<string, unknown>;
  return typeof r.domain === 'string'
    && typeof r.title === 'string'
    && Array.isArray(r.entries)
    && r.entries.every(isValidWordEntry);
}

const PACK_MAP: Map<WordDomain, WordPack> = (() => {
  const map = new Map<WordDomain, WordPack>();
  for (const mod of Object.values(packModules)) {
    if (isValidWordPack(mod)) {
      map.set(mod.domain, mod);
    }
  }
  return map;
})();

const ENTRY_INDEX: Map<string, WordEntry> = (() => {
  const idx = new Map<string, WordEntry>();
  for (const pack of PACK_MAP.values()) {
    for (const entry of pack.entries) {
      idx.set(entry.id, entry);
    }
  }
  return idx;
})();

export function listWordPacks(): WordPack[] {
  const ordered: WordPack[] = [];
  for (const d of DOMAIN_ORDER) {
    const p = PACK_MAP.get(d);
    if (p) ordered.push(p);
  }
  for (const [d, p] of PACK_MAP.entries()) {
    if (!DOMAIN_ORDER.includes(d)) ordered.push(p);
  }
  return ordered;
}

export function getWordPack(domain: WordDomain): WordPack | undefined {
  return PACK_MAP.get(domain);
}

export function findWordEntry(id: string): WordEntry | undefined {
  return ENTRY_INDEX.get(id);
}

export function vocabWordKey(display: string, reading: string): string {
  return `${display}\u0000${reading}`;
}

export function entryToTypingWord(
  entry: WordEntry,
  mode: VocabStudyMode,
  showExampleEn = false,
): Word {
  if (mode === 'en-forward') {
    const target = entry.word.toLowerCase();
    const hint = showExampleEn && entry.exampleEn ? entry.exampleEn : '日本語の意味から英単語をタイプ';
    return {
      display: entry.meaning,
      reading: target,
      source: { title: hint, url: '', category: entry.domain },
    };
  }
  if (mode === 'en-reverse') {
    const target = entry.word.toLowerCase();
    return {
      display: entry.word,
      reading: target,
      source: {
        title: entry.meaning,
        url: '',
        category: entry.domain,
        person: showExampleEn && entry.exampleEn ? entry.exampleEn : undefined,
      },
    };
  }
  // domain-jp: show term & meaning, type reading via existing NFA romaji engine
  return {
    display: entry.word,
    reading: entry.reading ?? entry.romaji ?? entry.word,
    source: {
      title: entry.meaning,
      url: '',
      category: entry.domain,
      person: entry.example,
    },
  };
}

/**
 * Builds a Round-compatible Dictionary from a WordPack, prioritizing due SRS entries.
 */
export function buildVocabDictionary(
  pack: WordPack,
  options: VocabSessionOptions,
  srsState?: SrsStoreState,
  now = Date.now(),
): VocabTypingBuild {
  const count = Math.max(1, options.count ?? 15);
  const pool = options.level && options.level !== 'all'
    ? pack.entries.filter(e => e.level === options.level)
    : [...pack.entries];

  const poolById = new Map(pool.map(e => [e.id, e]));
  const selected: WordEntry[] = [];
  const usedIds = new Set<string>();

  let dueCountUsed = 0;
  if (srsState) {
    const dueCards = getDueCards(srsState, now, { domain: pack.domain, mode: options.mode });
    for (const card of dueCards) {
      if (selected.length >= count) break;
      const entry = poolById.get(card.wordId);
      if (entry && !usedIds.has(entry.id)) {
        selected.push(entry);
        usedIds.add(entry.id);
        dueCountUsed += 1;
      }
    }
  }

  if (!options.srsOnly) {
    for (const entry of pool) {
      if (selected.length >= count) break;
      if (!usedIds.has(entry.id)) {
        selected.push(entry);
        usedIds.add(entry.id);
      }
    }
  }

  const entryByWordKey = new Map<string, WordEntry>();
  const words: Word[] = selected.map(entry => {
    const w = entryToTypingWord(entry, options.mode, Boolean(options.showExampleEn));
    entryByWordKey.set(vocabWordKey(w.display, w.reading), entry);
    return w;
  });

  const modeLabel = options.mode === 'en-forward'
    ? '英単語(意味→スペル)'
    : options.mode === 'en-reverse'
      ? '英単語(読解定着)'
      : 'ドメイン用語';

  return {
    dict: {
      id: `vocab-${pack.domain}-${options.mode}`,
      name: `${modeLabel} · ${pack.title}`,
      label: pack.title,
      words,
    },
    entries: selected,
    entryByWordKey,
    dueCountUsed,
  };
}
