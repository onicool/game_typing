import { describe, expect, it } from 'vitest';
import {
  buildVocabDictionary,
  entryToTypingWord,
  findWordEntry,
  getWordPack,
  listWordPacks,
  vocabWordKey,
} from './vocab';
import { applyReviewResult, createEmptySrsState } from './srs';

const DAY_MS = 86_400_000;

describe('WordPack loader & vocabulary modes', () => {
  it('loads all 5 domain packs dynamically with 50 valid entries each', () => {
    const packs = listWordPacks();
    expect(packs.map(p => p.domain)).toEqual(['law', 'ai', 'security', 'culture', 'english']);
    for (const pack of packs) {
      expect(pack.entries.length).toBe(50);
      expect(pack.title.length).toBeGreaterThan(0);
    }
    expect(findWordEntry('law-001')?.word).toBe('不法行為');
    expect(findWordEntry('english-001')?.word).toBe('achieve');
  });

  it('converts domain-jp, en-forward, and en-reverse entries accurately', () => {
    const lawEntry = findWordEntry('law-001')!;
    const jpWord = entryToTypingWord(lawEntry, 'domain-jp');
    expect(jpWord.display).toBe('不法行為');
    expect(jpWord.reading).toBe('ふほうこうい');
    expect(jpWord.source?.title).toContain('民法');

    const enEntry = findWordEntry('english-001')!;
    const fwd = entryToTypingWord(enEntry, 'en-forward', true);
    expect(fwd.display).toBe(enEntry.meaning);
    expect(fwd.reading).toBe('achieve');
    expect(fwd.source?.title).toBe(enEntry.exampleEn);

    const rev = entryToTypingWord(enEntry, 'en-reverse', true);
    expect(rev.display).toBe('achieve');
    expect(rev.reading).toBe('achieve');
    expect(rev.source?.title).toBe(enEntry.meaning);
    expect(rev.source?.person).toBe(enEntry.exampleEn);
  });

  it('prioritizes due SRS entries when building a vocab dictionary', () => {
    const pack = getWordPack('law')!;
    const t0 = 1_700_000_000_000;
    let srs = createEmptySrsState();
    srs = applyReviewResult(srs, { wordId: 'law-020', domain: 'law', mode: 'domain-jp' }, 1, t0);

    const built = buildVocabDictionary(
      pack,
      { domain: 'law', mode: 'domain-jp', count: 5 },
      srs,
      t0 + 2 * DAY_MS,
    );

    expect(built.dueCountUsed).toBe(1);
    expect(built.entries[0].id).toBe('law-020');
    expect(built.dict.words).toHaveLength(5);
    const firstWord = built.dict.words[0];
    expect(built.entryByWordKey.get(vocabWordKey(firstWord.display, firstWord.reading))?.id).toBe('law-020');
  });
});
