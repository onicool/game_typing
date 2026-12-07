repo: onicool/game_typing
やること: T4 打鍵SFX拡張の実装をPRで提出

手順：
1. リポジトリを ~/gemini-tasks/t4-sfx にcloneしてください（他のTaskと作業フォルダを共有しないこと）。docs/improvement-plan-v2.md の T4 を読み、既存の src/fx/audio.ts の構造を確認してください
2. 作業ブランチ gemini/t4-sfx を切ってください
3. src/fx/audio.ts を強化してください：音色追加（和モダン「拍子木・琴」、メカニカル「リニア／タクタイル」）、コンボ段階に応じた和音ハーモニーの変化、押印音・ライフ割裂音の追加、ミス時のダッキング。既存の呼び出し側インターフェースは壊さないでください
4. 変更は src/fx/audio.ts と、そのテスト src/fx/audio.test.ts だけに限定してください。他のファイルは編集しないでください（新しい音色の選択肢をUIに足す結線は後工程で行うので、今回はしないこと）
5. npm ci のうえ npm test、npm run typecheck、npm run build を実行し、全て通ることを確認してください。結果はPR本文に書いてください
6. コミット・pushして Pull Request を作成してください。mainへのマージはしないでください
7. 最終報告には、変更概要・実行した確認の結果・PRのURLを書いてください
