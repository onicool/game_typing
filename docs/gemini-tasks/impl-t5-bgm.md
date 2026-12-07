repo: onicool/game_typing
やること: T5 ダイナミックBGM＆ビート連動の実装をPRで提出

手順：
1. リポジトリを ~/gemini-tasks/t5-bgm にcloneしてください（他のTaskと作業フォルダを共有しないこと）。docs/improvement-plan-v2.md の T5 を読み、既存の src/fx/bgm.ts の構造を確認してください
2. 作業ブランチ gemini/t5-bgm を切ってください
3. src/fx/bgm.ts を強化してください：新スタイル「Zen（和モダン・尺八／琴風）」の追加、コンボ／FEVER段階でドラム・アルペジオ層が段階的に解禁されるアダプティブ構成、HUD脈動用のビート通知コールバック追加。既存の呼び出し側インターフェースは壊さないでください
4. 変更は src/fx/bgm.ts と、そのテスト src/fx/bgm.test.ts だけに限定してください。他のファイルは編集しないでください（新スタイルの選択肢をUIに足す結線は後工程で行うので、今回はしないこと）
5. npm ci のうえ npm test、npm run typecheck、npm run build を実行し、全て通ることを確認してください。結果はPR本文に書いてください
6. コミット・pushして Pull Request を作成してください。mainへのマージはしないでください
7. 最終報告には、変更概要・実行した確認の結果・PRのURLを書いてください
