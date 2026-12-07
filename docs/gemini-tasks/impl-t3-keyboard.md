repo: onicool/game_typing
やること: T3 ガイドキーボード＆手元ビジュアル強化の実装をPRで提出

前提（重要）：
- 本タスクは Phase 0（gemini/phase0-split のPR）が main にマージされた後に開始すること。開始時点で main に src/styles/keyboard.css の分割が存在しない場合は、作業を始めずその旨を報告して終了すること
- T2（gemini/t2-stage）とは作業フォルダ・ブランチを分け、担当ファイルが重ならない範囲で並行実施してよい

手順：
1. リポジトリを ~/gemini-tasks/t3-keyboard にcloneしてください（他のTaskと作業フォルダを共有しないこと）。docs/improvement-plan-v2.md の T3 を読んでください
2. 作業ブランチ gemini/t3-keyboard を切ってください
3. 既存の src/ui/keyboard.ts を強化してください
   - キーキャップの3D沈み込み表現（押下時に視覚的に沈む）
   - 指ゾーン色分けの洗練（既存の配色体系を維持しつつ識別性を上げる）
   - 左右の「指インジケーター（SVG）」で、次に使う指を提示
   - ミス時に「押したキー vs 正解キー」を対比表示
   - 呼び出し側インターフェースは壊さないこと
4. 変更ファイルは src/ui/keyboard.ts と src/styles/keyboard.css だけに限定してください。他のファイルは編集しないでください
5. npm ci のうえ npm test、npm run typecheck、npm run build を実行し、全て通ることを確認してください。結果はPR本文に書いてください
6. コミット・pushして Pull Request を作成してください。mainへのマージはしないでください
7. 最終報告には、変更概要・実行した確認の結果・PRのURLを書いてください
