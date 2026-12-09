import { type RoundResult } from '../game/round';
import { evaluateRank } from '../game/rank';
import { evaluateMatsuriScore } from '../fx/matsuri';
import { $, appMain, esc, renderRankSeal, state, type AppActions } from '../app/state';

export function buildResultCoach(res: RoundResult): string {
  const parts: string[] = [];
  if (res.wordsDone === 0) {
    return 'まずは1語を焦らず確実に打ち切ることから始めましょう。';
  }
  if (res.accuracy >= 0.985) {
    parts.push('正確率が極めて安定しています。');
  } else if (res.accuracy < 0.92) {
    parts.push('スピードより先に「1打目の迷いをなくす」意識を置くと、かえって速度も伸びます。');
  } else {
    parts.push('良いリズムで打てています。');
  }
  if (res.slowBigram) {
    parts.push(`特に <code>${esc(res.slowBigram.pair)}</code> の繋がりが標準より +${Math.round(res.slowBigram.excessMs)}ms 遅れています。下の「弱点特訓」が効きます。`);
  } else if (res.missedKey) {
    parts.push(`キー <code>${esc(res.missedKey.key.toUpperCase())}</code> でミスが ${res.missedKey.count}回集中しています。ホームポジションからの指の移動を確認しましょう。`);
  } else if (res.missedWords.length > 0) {
    parts.push(`ミスが出た ${res.missedWords.length}語をすぐ復習すると指の記憶に定着します。`);
  } else if (res.accuracy >= 0.985) {
    parts.push('次のランクへ向けて、視線を「次の語（Lookahead）」へ少し早めに移してみましょう。');
  }
  return parts.join(' ');
}

export function renderResult(actions: AppActions) {
  if (!state.lastResultView) {
    actions.navigateHome();
    return;
  }
  const { config, result, elapsedMs, saveStatus, profileUpdate, matsuriPreviousBest, matsuriIsNewRecord } = state.lastResultView;
  const isMatsuri = Boolean(config.isMatsuri);
  const matsuriEval = isMatsuri ? evaluateMatsuriScore(result.score) : null;
  const rankEval = evaluateRank(result.keysPerSec, result.accuracy);
  const failed = result.outcome === 'failed';
  const prevBestScore = isMatsuri ? (matsuriPreviousBest ?? null) : (profileUpdate.previousBest?.score ?? null);
  const scoreDelta = prevBestScore !== null ? result.score - prevBestScore : null;
  const isNewRecord = isMatsuri ? Boolean(matsuriIsNewRecord) : profileUpdate.isNewRecord;

  const focusTarget = result.slowBigram?.pair ?? result.missedKey?.key ?? null;
  const missedWords = result.missedWords;

  const milestonesHtml = profileUpdate.newlyUnlockedMilestones.length
    ? `
      <div class="milestone-unlock-strip">
        <strong style="align-self:center">実績解除</strong>
        ${profileUpdate.newlyUnlockedMilestones.map(m => `
          <span class="milestone-pill"><b>${esc(m.badge)}</b> ${esc(m.title)}</span>
        `).join('')}
      </div>
    `
    : '';

  const wordTapeHtml = result.wordHistory.length
    ? result.wordHistory.map(rec => `
      <span class="word-chip${rec.clean ? '' : ' is-missed'}">
        <span>${esc(rec.word.display)}</span>
        <small>${(rec.elapsedMs / 1000).toFixed(2)}s${rec.misses ? ` · ミス${rec.misses}` : ''}</small>
      </span>
    `).join('')
    : '<span class="small muted">完了したワードはまだありません</span>';

  const progressText = rankEval.nextGrade
    ? `次の段位 ${rankEval.nextGrade}（${rankEval.nextTitle}）まであと ${rankEval.pointsToNext} pt`
    : '最高段位「快打・極」に到達しています！';

  const saveLabel = saveStatus === 'persistent'
    ? 'この端末の履歴に保存済み'
    : saveStatus === 'memory'
      ? '一時保存（この画面のみ）'
      : '保存中…';

  appMain.innerHTML = `
    <div class="result-wrap">
      <section class="result-hero">
        <div class="result-rank-col">
          ${renderRankSeal(failed ? '敗' : rankEval.grade, failed ? 'ライフ消滅' : rankEval.title, failed ? 'muted' : rankEval.accent, true)}
          ${isNewRecord ? '<span class="new-record-badge">NEW RECORD!</span>' : ''}
        </div>

        <div class="result-metrics">
          <div class="res-stat">
            <small>スコア</small>
            <strong>${result.score.toLocaleString()}</strong>
            ${scoreDelta !== null ? `<span class="res-delta">${scoreDelta >= 0 ? `+${scoreDelta.toLocaleString()}` : scoreDelta.toLocaleString()} vs 自己ベスト</span>` : ''}
          </div>
          <div class="res-stat">
            <small>打鍵速度</small>
            <strong>${result.keysPerSec.toFixed(2)}<small style="display:inline;font-size:0.75rem"> 打/秒</small></strong>
            <span class="small muted mono">${Math.round(result.keysPerMin)} KPM</span>
          </div>
          <div class="res-stat">
            <small>正確率</small>
            <strong>${(result.accuracy * 100).toFixed(1)}%</strong>
            <span class="small muted mono">ミス ${result.misses}回</span>
          </div>
          <div class="res-stat">
            <small>最大コンボ</small>
            <strong>${result.maxChain}</strong>
            <span class="small muted mono">${result.cleanWords} / ${result.wordsDone} ノーミス</span>
          </div>
          <div class="res-stat">
            <small>${config.mode === 'rush' ? '到達Wave' : '評定値'}</small>
            <strong>${config.mode === 'rush' ? `Wave ${result.wave}` : result.rating}</strong>
            <span class="small muted mono">${(elapsedMs / 1000).toFixed(1)}秒</span>
          </div>
        </div>

        <div class="rank-progress-wrap">
          <div class="rank-progress-head">
            <span>${esc(config.label)}</span>
            <span class="mono">${esc(progressText)}</span>
          </div>
          <div class="rank-progress-track">
            <div class="rank-progress-fill" style="width:${Math.round(rankEval.progressInTier * 100)}%"></div>
          </div>
        </div>
      </section>

      ${matsuriEval ? `
        <div class="matsuri-eval-banner accent-${esc(matsuriEval.accent)}" id="matsuri-eval-banner">
          <div class="matsuri-eval-head">
            <span class="matsuri-tier-badge">${esc(matsuriEval.label)}</span>
            <strong>祭モード評価</strong>
            ${matsuriEval.nextLabel ? `<span class="small muted mono">次の「${esc(matsuriEval.nextLabel)}」まであと ${matsuriEval.pointsToNext.toLocaleString()}点</span>` : '<span class="small muted mono">最高位到達！</span>'}
          </div>
          <p class="matsuri-eval-comment">${esc(matsuriEval.comment)}</p>
        </div>
      ` : ''}

      ${milestonesHtml}

      <div class="result-coach"><strong>指導メモ:</strong> ${buildResultCoach(result)}</div>

      <div class="result-actions">
        <button type="button" class="btn primary" id="res-retry-btn">もう一回 <kbd>Space</kbd></button>
        ${missedWords.length ? `<button type="button" class="btn" id="res-review-btn">ミスした語だけ復習 (${missedWords.length}語) <kbd>M</kbd></button>` : ''}
        ${focusTarget ? `<button type="button" class="btn jade" id="res-weak-btn">弱点「${esc(focusTarget)}」を15語特訓 <kbd>W</kbd></button>` : ''}
        <button type="button" class="btn" id="res-analytics-btn">詳しい分析を見る <kbd>A</kbd></button>
        <button type="button" class="btn ghost" id="res-home-btn">ホームへ <kbd>H</kbd></button>
      </div>

      <section class="word-tape-card">
        <div class="section-head" style="margin-bottom:0.25rem">
          <h2 style="font-size:0.96rem">打鍵したワードの内訳</h2>
          <span class="small muted" id="result-save-state">${saveLabel}</span>
        </div>
        <div class="word-tape">${wordTapeHtml}</div>
      </section>
    </div>
  `;

  $('res-retry-btn')?.addEventListener('click', () => {
    if (state.lastResultView) actions.launchRun(state.lastResultView.config);
  });
  $('res-review-btn')?.addEventListener('click', () => {
    if (missedWords.length) actions.startMissedReview(missedWords);
  });
  $('res-weak-btn')?.addEventListener('click', () => {
    if (focusTarget) void actions.startWeaknessDrill(config.dict.id, focusTarget);
  });
  $('res-analytics-btn')?.addEventListener('click', () => actions.navigateAnalytics());
  $('res-home-btn')?.addEventListener('click', () => actions.navigateHome());
}

export function handleResultKeydown(e: KeyboardEvent, tag: string | undefined, actions: AppActions) {
  if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && tag !== 'BUTTON' && state.lastResultView) {
    e.preventDefault();
    actions.launchRun(state.lastResultView.config);
  } else if (e.key.toLowerCase() === 'm' && state.lastResultView?.result.missedWords.length) {
    e.preventDefault();
    actions.startMissedReview(state.lastResultView.result.missedWords);
  } else if (e.key.toLowerCase() === 'w' && state.lastResultView) {
    const focus = state.lastResultView.result.slowBigram?.pair ?? state.lastResultView.result.missedKey?.key;
    if (focus) {
      e.preventDefault();
      void actions.startWeaknessDrill(state.lastResultView.config.dict.id, focus);
    }
  } else if (e.key.toLowerCase() === 'a') {
    e.preventDefault();
    actions.navigateAnalytics();
  } else if (e.key.toLowerCase() === 'h' || e.key === 'Escape') {
    e.preventDefault();
    actions.navigateHome();
  }
}
