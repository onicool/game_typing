repo: onicool/game_typing
やること: T1 キネティックFX・和モダン演出の実装をPRで提出

手順：
1. リポジトリを ~/gemini-tasks/t1-fx にcloneしてください（他のTaskと作業フォルダを共有しないこと）。docs/improvement-plan-v2.md の T1 を読み、既存の src/fx/canvas-fx.ts の構造を確認してください
2. 作業ブランチ gemini/t1-fx を切ってください
3. src/fx/canvas-fx.ts を刷新してください：墨しぶき・筆致スラッシュ・金箔舞いのパーティクル、クリティカル時の衝撃波と微ヒットストップ、FEVER時の背景オーラ、残時間5秒の鼓動ビネット。世界観は「和モダン・正統派タイピング道場」を維持し、既存の呼び出し側インターフェース（FxEvent等）は壊さないでください
4. 変更は src/fx/canvas-fx.ts と、そのテスト src/fx/canvas-fx.test.ts だけに限定してください。他のファイルは編集しないでください
5. npm ci のうえ npm test、npm run typecheck、npm run build を実行し、全て通ることを確認してください。結果はPR本文に書いてください
6. コミット・pushして Pull Request を作成してください。mainへのマージはしないでください
7. 最終報告には、変更概要・実行した確認の結果・PRのURLを書いてください
