repo: onicool/game_typing
やること: バージョン情報の表示（Phase 0分割後の構成で再実装）をPRで提出

背景：旧PR #10 は分割前の src/main.ts／src/style.css 基点で作られたため main と競合し、取り込みできなかった。今回は分割後の構成に合わせて作り直すこと。

手順：
1. リポジトリを ~/gemini-runs/version-display-v2 にcloneし、現在の main（Phase 0分割済み：src/app/、src/views/、src/styles/）の構成を確認してください
2. 作業ブランチ gemini/version-display-v2 を切ってください
3. 実装内容：
   - ホーム画面（src/views/home.ts）のフッターに、控えめな表示で `v{バージョン}` とビルド日時（JST、YYYY-MM-DD HH:mm）を表示する
   - バージョンは package.json の version を正とし、1.1.0 に上げる（既に上がっていればそのまま）
   - ビルド日時はビルド時に埋め込む（vite.config.ts の define 等、既存構成に合う方法でよい）
   - 表示のスタイルは src/styles/home.css に最小限で追加する
4. 変更ファイルは src/views/home.ts、src/styles/home.css、vite.config.ts、package.json の範囲内に限定してください
5. npm ci のうえ npm test、npm run typecheck、npm run build を実行し、全て通ることを確認してください。結果はPR本文に書いてください
6. コミット・pushして Pull Request を作成してください。mainへのマージはしないでください
7. 最終報告には、変更概要・確認結果・PRのURLを書いてください
