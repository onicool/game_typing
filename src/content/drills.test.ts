import { describe, expect, it } from 'vitest';
import { TypingSession } from '../engine/romaji';
import { buildReviewDictionary, DRILL_CATALOG } from './drills';
import { COURSE_META, DICTIONARIES } from './words';

describe('drills and expanded word courses', () => {
  it.each(DRILL_CATALOG)('types every word in drill $id cleanly', drill => {
    expect(drill.dict.words.length).toBeGreaterThanOrEqual(20);
    for (const word of drill.dict.words) {
      const session = new TypingSession(word.reading);
      expect(session.guide.length).toBeGreaterThan(0);
      for (const ch of session.guide) expect(session.input(ch).accepted).toBe(true);
      expect(session.complete).toBe(true);
    }
  });

  it('types every word in jp-basic and jp-master cleanly', () => {
    for (const id of ['jp-basic', 'jp-master']) {
      const dict = DICTIONARIES.find(d => d.id === id);
      expect(dict).toBeDefined();
      for (const word of dict!.words) {
        const session = new TypingSession(word.reading);
        for (const ch of session.guide) expect(session.input(ch).accepted).toBe(true);
        expect(session.complete).toBe(true);
      }
    }
    expect(COURSE_META.every(c => DICTIONARIES.some(d => d.id === c.id))).toBe(true);
  });

  it('deduplicates missed words when building a review dictionary', () => {
    const dict = buildReviewDictionary([
      { display: '朝', reading: 'あさ' },
      { display: '朝', reading: 'あさ' },
      { display: '傘', reading: 'かさ' },
    ]);
    expect(dict.id).toBe('review-missed');
    expect(dict.words).toHaveLength(2);
  });
});
