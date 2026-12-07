repo: onicool/game_typing
やること: サイトへのバージョン情報表示をPRで提出

手順：
1. リポジトリを ~/gemini-tasks/version-display にcloneしてください（他のTaskと作業フォルダを共有しないこと）
2. 作業ブランチ gemini/version-display を切ってください
3. タイトル画面（ホーム画面）の目立たない位置（フッター相当）に、バージョン情報を小さく表示してください
   - 表示内容は `v{package.json の version}` と、ビルド日時（JST、YYYY-MM-DD HH:mm 形式）
   - バージョン番号は package.json の version を単一の正として import してください（画面側に直書きしないこと）
   - ビルド日時は Vite の define 等でビルド時に埋め込む方式にし、表示側で `new Date()` を呼ばないこと（閲覧日時と混同させない）
   - あわせて package.json の version を 1.0.0 → 1.1.0 に上げてください（今回が表示機能の初回リリースのため）
   - スタイルは既存テーマ（和紙／墨漆）に馴染む控えめなものにし、レイアウト崩れがないこと
4. 変更ファイルは必要最小限にしてください（表示に関わるファイルと package.json のみ。他の機能は編集しないでください）
5. npm ci のうえ npm test、npm run typecheck、npm run build を実行し、全て通ることを確認してください。ビルド成果物に `v1.1.0` の文字列が含まれることも確認し、結果はPR本文に書いてください
6. コミット・pushして Pull Request を作成してください。mainへのマージはしないでください
7. 最終報告には、変更概要・実行した確認の結果・PRのURLを書いてください
