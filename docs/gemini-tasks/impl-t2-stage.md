repo: onicool/game_typing
やること: T2 打鍵ステージ＆キャレット刷新の実装をPRで提出

前提（重要）：
- 本タスクは Phase 0（gemini/phase0-split のPR）が main にマージされた後に開始すること。開始時点で main に src/views/ と src/styles/ の分割が存在しない場合は、作業を始めずその旨を報告して終了すること

手順：
1. リポジトリを ~/gemini-tasks/t2-stage にcloneしてください（他のTaskと作業フォルダを共有しないこと）。docs/improvement-plan-v2.md の T2 を読んでください
2. 作業ブランチ gemini/t2-stage を切ってください
3. 打鍵表示を刷新してください
   - 現状の innerHTML 全置換を廃止し、DOM再利用で文字単位の表示を更新する
   - キャレットは滑らかにスライド追従させる
   - 打鍵した文字にポップ／昇華アニメーション、ミス文字には既存テーマに馴染む明示
   - 次ワード（Lookahead）のスライドイン表示
   - 長文モードでは没入フォーカス（現在行以外を減光）
   - prefers-reduced-motion が有効な場合はアニメーションを抑制すること
4. 変更ファイルは src/ui/stage-prompt.ts（新規）と src/styles/play.css、および結線に必要な最小限の src/views/play.ts だけに限定してください。他のファイルは編集しないでください
5. npm ci のうえ npm test、npm run typecheck、npm run build を実行し、全て通ることを確認してください。結果はPR本文に書いてください
6. コミット・pushして Pull Request を作成してください。mainへのマージはしないでください
7. 最終報告には、変更概要・実行した確認の結果・PRのURLを書いてください
