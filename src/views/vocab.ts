import type { WordDomain, WordEntry } from '../app/contracts';
import { recordKey, todayKey } from '../game/profile';
import {
  applyReviewResult,
  getDueCards,
  getLearnedToday,
  loadSrsState,
  recordLearnedToday,
  saveSrsState,
  summarizeWordWeaknesses,
  type SrsStoreState,
  type VocabStudyMode,
} from '../game/srs';
import {
  buildVocabDictionary,
  findWordEntry,
  getWordPack,
  listWordPacks,
  vocabWordKey,
} from '../game/vocab';
import { $, appBus, appMain, audio, esc, state, type AppActions } from '../app/state';

interface ActiveVocabMeta {
  dictId: string;
  domain: WordDomain;
  mode: VocabStudyMode;
  entryByWordKey: Map<string, WordEntry>;
}

let selectedDomain: WordDomain = 'law';
let englishDirection: 'en-forward' | 'en-reverse' = 'en-forward';
let showExampleEn = true;
let sessionCount = 15;
let srsState: SrsStoreState = loadSrsState();
let activeVocabMeta: ActiveVocabMeta | null = null;
let integrationInitialized = false;

export function getVocabSrsState(): SrsStoreState {
  return srsState;
}

export function renderLearnedWordsSection(entries: WordEntry[]): string {
  if (!entries.length) return '';
  return `
    <section class="word-tape-card" id="result-learned-vocab">
      <div class="section-head" style="margin-bottom:0.4rem">
        <h2 style="font-size:0.96rem">今日覚えた用語 (${entries.length}語)</h2>
        <span class="small muted">SRS に自動記録されました</span>
      </div>
      <div class="word-tape">
        ${entries.map(e => `
          <div class="word-chip" style="flex-direction:column;align-items:flex-start;gap:0.15rem;max-width:340px">
            <strong>${esc(e.word)}${e.reading ? ` <small>(${esc(e.reading)})</small>` : ''}</strong>
            <span class="small muted">${esc(e.meaning)}</span>
            ${e.exampleEn ? `<span class="small mono muted">${esc(e.exampleEn)}</span>` : ''}
          </div>
        `).join('')}
      </div>
    </section>
  `;
}

/**
 * Hooks into appBus run:finished so completed vocabulary runs update SRS
 * and append the "今日覚えた用語" summary card to the result screen.
 */
export function initVocabIntegration(): void {
  if (integrationInitialized) return;
  integrationInitialized = true;

  appBus.on('run:finished', ({ view }) => {
    if (!activeVocabMeta || view.config.dict.id !== activeVocabMeta.dictId) return;
    const meta = activeVocabMeta;
    activeVocabMeta = null;

    const now = Date.now();
    const learnedEntries: WordEntry[] = [];
    const learnedIds: string[] = [];

    for (const rec of view.result.wordHistory) {
      const entry = meta.entryByWordKey.get(vocabWordKey(rec.word.display, rec.word.reading));
      if (!entry) continue;
      srsState = applyReviewResult(
        srsState,
        { wordId: entry.id, domain: meta.domain, mode: meta.mode },
        rec.misses,
        now,
      );
      learnedEntries.push(entry);
      learnedIds.push(entry.id);
    }

    const today = todayKey(new Date(now));
    srsState = recordLearnedToday(srsState, learnedIds, today);
    saveSrsState(srsState);

    const uniqueEntries = Array.from(new Map(learnedEntries.map(e => [e.id, e])).values());
    if (uniqueEntries.length > 0) {
      queueMicrotask(() => {
        const resultWrap = document.querySelector('.result-wrap');
        if (!resultWrap || document.getElementById('result-learned-vocab')) return;
        resultWrap.insertAdjacentHTML('beforeend', renderLearnedWordsSection(uniqueEntries));
      });
    }
  });
}

export function startVocabSession(actions: AppActions, srsOnly = false): void {
  const pack = getWordPack(selectedDomain);
  if (!pack) return;
  initVocabIntegration();
  audio.ensure();

  const mode: VocabStudyMode = selectedDomain === 'english' ? englishDirection : 'domain-jp';
  const built = buildVocabDictionary(
    pack,
    {
      domain: selectedDomain,
      mode,
      count: sessionCount,
      showExampleEn,
      srsOnly,
    },
    srsState,
  );
  if (!built.dict.words.length) return;

  activeVocabMeta = {
    dictId: built.dict.id,
    domain: selectedDomain,
    mode,
    entryByWordKey: built.entryByWordKey,
  };

  const ruleKey = srsOnly ? 'srs' : `${sessionCount}w`;
  const pb = state.profile.records[recordKey('drill', built.dict.id, ruleKey)]?.score ?? null;
  actions.launchRun({
    label: built.dict.name,
    mode: 'drill',
    dict: built.dict,
    ruleKey,
    wordLimit: built.dict.words.length,
    previousBestScore: pb,
  });
}

export function renderVocab(actions: AppActions): void {
  initVocabIntegration();
  srsState = loadSrsState();

  const packs = listWordPacks();
  const activeMode: VocabStudyMode = selectedDomain === 'english' ? englishDirection : 'domain-jp';
  const dueAll = getDueCards(srsState);
  const dueForDomain = getDueCards(srsState, Date.now(), { domain: selectedDomain, mode: activeMode });
  const weaknesses = summarizeWordWeaknesses(srsState, Date.now(), 6);
  const learnedTodayIds = getLearnedToday(srsState, todayKey());
  const learnedTodayEntries = learnedTodayIds
    .map(id => findWordEntry(id))
    .filter((e): e is WordEntry => Boolean(e));

  const englishControls = selectedDomain === 'english'
    ? `
      <div class="rule-strip">
        <span class="eyebrow" style="margin:0">英単語モード設定</span>
        <div style="display:flex;flex-wrap:wrap;gap:0.65rem;align-items:center">
          <div class="seg" id="vocab-en-dir">
            <button type="button" data-dir="en-forward" aria-pressed="${englishDirection === 'en-forward'}">順向き（意味→スペル）</button>
            <button type="button" data-dir="en-reverse" aria-pressed="${englishDirection === 'en-reverse'}">逆向き（英単語→読解）</button>
          </div>
          <label class="small muted" style="display:inline-flex;align-items:center;gap:0.35rem;cursor:pointer">
            <input type="checkbox" id="vocab-example-en" ${showExampleEn ? 'checked' : ''}>
            英語例文（exampleEn）を表示
          </label>
        </div>
      </div>
    `
    : '';

  const weaknessHtml = weaknesses.length
    ? `
      <section class="rp-card">
        <div class="rp-title">
          <span>単語別 SRS 弱点リスト</span>
          <span class="small muted">再出題待ち ${dueAll.length}語</span>
        </div>
        <div class="word-tape">
          ${weaknesses.map(w => {
            const entry = findWordEntry(w.wordId);
            if (!entry) return '';
            return `
              <span class="word-chip is-missed">
                <span>${esc(entry.word)}</span>
                <small>ミス${w.lapses}回</small>
              </span>
            `;
          }).join('')}
        </div>
      </section>
    `
    : '';

  appMain.innerHTML = `
    <div class="drills-wrap">
      <section class="ai-drill-banner">
        <div>
          <p class="eyebrow">ドメイン語彙 & 間隔反復（SRS）</p>
          <h1 style="margin:0 0 0.25rem;font-size:1.45rem;font-weight:900">語彙パック学習モード</h1>
          <p class="small muted" style="margin:0">専門用語・英単語をタイピングしながら定着。ミスした語は簡易SM-2（1日→3日→7日…）で自動再出題します。</p>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:0.5rem">
          <button type="button" class="btn primary" id="vocab-start-btn">${sessionCount}語で学習スタート</button>
          ${dueForDomain.length ? `<button type="button" class="btn jade" id="vocab-srs-btn">要復習のみ (${dueForDomain.length}語)</button>` : ''}
        </div>
      </section>

      <section class="mode-panel">
        <div class="section-head">
          <h2>語彙パック選択</h2>
          <div class="seg" id="vocab-count-seg" aria-label="出題数">
            ${([10, 15, 25] as const).map(n => `<button type="button" data-count="${n}" aria-pressed="${sessionCount === n}">${n}語</button>`).join('')}
          </div>
        </div>
        <div class="course-grid" id="vocab-pack-grid">
          ${packs.map(p => {
            const dueCount = getDueCards(srsState, Date.now(), { domain: p.domain }).length;
            return `
              <button type="button" class="course-card" data-domain="${esc(p.domain)}" aria-pressed="${selectedDomain === p.domain}">
                <div class="course-top">
                  <span class="course-badge">${esc(p.domain.toUpperCase())}</span>
                  <span class="course-level">${p.entries.length}語</span>
                </div>
                <div class="course-title">${esc(p.title)}</div>
                <div class="course-pb">
                  <span>要復習</span>
                  <span class="mono"><b>${dueCount}</b>語</span>
                </div>
              </button>
            `;
          }).join('')}
        </div>
        ${englishControls}
      </section>

      ${weaknessHtml}
      ${renderLearnedWordsSection(learnedTodayEntries)}
    </div>
  `;

  $('vocab-start-btn')?.addEventListener('click', () => startVocabSession(actions, false));
  $('vocab-srs-btn')?.addEventListener('click', () => startVocabSession(actions, true));

  $('vocab-pack-grid')?.addEventListener('click', e => {
    const card = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-domain]');
    const domain = card?.dataset.domain as WordDomain | undefined;
    if (!domain) return;
    selectedDomain = domain;
    renderVocab(actions);
  });

  $('vocab-count-seg')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-count]');
    if (!btn) return;
    sessionCount = Number(btn.dataset.count);
    renderVocab(actions);
  });

  $('vocab-en-dir')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-dir]');
    const dir = btn?.dataset.dir;
    if (dir === 'en-forward' || dir === 'en-reverse') {
      englishDirection = dir;
      renderVocab(actions);
    }
  });

  $('vocab-example-en')?.addEventListener('change', e => {
    showExampleEn = (e.target as HTMLInputElement).checked;
  });
}
