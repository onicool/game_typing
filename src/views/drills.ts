import { DICTIONARIES, type Word } from '../content/words';
import { DRILL_CATALOG, buildReviewDictionary, getDrillCourse } from '../content/drills';
import { recordKey } from '../game/profile';
import { analyze } from '../stats/analyze';
import { PatchSource } from '../stats/select';
import { loadEvents } from '../stats/store';
import { $, appMain, audio, esc, state, type AppActions } from '../app/state';

export function startFundamentalsDrill(drillId: string, actions: AppActions) {
  const drill = getDrillCourse(drillId);
  if (!drill) return;
  audio.ensure();
  const pb = state.profile.records[recordKey('drill', drill.dict.id, '20w')]?.score ?? null;
  actions.launchRun({
    label: drill.name,
    mode: 'drill',
    dict: drill.dict,
    ruleKey: '20w',
    wordLimit: drill.wordLimit,
    drillId: drill.id,
    previousBestScore: pb,
  });
}

export async function startWeaknessDrill(dictId: string, focusLabel: string | undefined, actions: AppActions) {
  audio.ensure();
  const dict = DICTIONARIES.find(d => d.id === dictId && d.kind !== 'passage') ?? DICTIONARIES[0];
  const events = await loadEvents(dict.id);
  const rep = analyze(events, { dict: dict.id });
  const seed = Math.floor(Math.random() * 2 ** 32);
  const source = new PatchSource(dict.words, dict.id, rep.vulns, state.prefs, { seed, focus: focusLabel });
  const pb = state.profile.records[recordKey('drill', dict.id, 'weak15')]?.score ?? null;
  actions.launchRun({
    label: focusLabel ? `弱点特訓「${focusLabel}」` : `AI弱点ミックス · ${dict.name}`,
    mode: 'drill',
    dict,
    ruleKey: 'weak15',
    wordLimit: 15,
    focusTarget: focusLabel ?? null,
    source,
    seed,
    previousBestScore: pb,
  });
}

export function startMissedReview(words: Word[], actions: AppActions) {
  if (!words.length) return;
  audio.ensure();
  const dict = buildReviewDictionary(words);
  actions.launchRun({
    label: `ミス語復習 (${dict.words.length}語)`,
    mode: 'drill',
    dict,
    ruleKey: 'review',
    wordLimit: dict.words.length,
    previousBestScore: null,
  });
}

export function renderDrills(actions: AppActions) {
  appMain.innerHTML = `
    <div class="drills-wrap">
      <section class="ai-drill-banner">
        <div>
          <p class="eyebrow">トンプソン抽出・弱点克服</p>
          <h1 style="margin:0 0 0.25rem;font-size:1.45rem;font-weight:900">AI 弱点ミックス練習</h1>
          <p class="small muted" style="margin:0">過去の打鍵速度とミス傾向から、あなたのボトルネックになっているキーを含む語を優先出題します（15語）。</p>
        </div>
        <button type="button" class="btn jade" id="drill-ai-start">AI弱点ミックスを開始</button>
      </section>

      <div>
        <div class="section-head">
          <h2>基礎フォーム別ドリル（各20語）</h2>
          <span class="small muted">正しい指づかいとリズムを体に定着させます</span>
        </div>
        <div class="drill-grid" id="drill-grid">
          ${DRILL_CATALOG.map(d => {
            const st = state.profile.drillCompletions[d.id];
            const statText = st
              ? `完了 ${st.count}回 · 最高精度 ${(st.bestAccuracy * 100).toFixed(1)}%`
              : '未完了';
            return `
              <article class="drill-card">
                <div>
                  <p class="eyebrow">${esc(d.subtitle)}</p>
                  <h3>${esc(d.name)}</h3>
                </div>
                <p>${esc(d.description)}</p>
                <div class="drill-keys">
                  ${d.focusKeys.map(k => `<kbd>${esc(k === ' ' ? 'SPACE' : k.toUpperCase())}</kbd>`).join('')}
                </div>
                <div class="drill-foot">
                  <span class="small muted">${statText}</span>
                  <button type="button" class="btn primary compact" data-drill-id="${esc(d.id)}">練習する</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;

  $('drill-ai-start')?.addEventListener('click', () => {
    void actions.startWeaknessDrill('jp-core', state.topHomeWeakness?.vuln.label);
  });

  $('drill-grid')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-drill-id]');
    if (btn?.dataset.drillId) actions.startFundamentalsDrill(btn.dataset.drillId);
  });
}
