repo: onicool/game_typing
やること: Phase 0 基盤整備（main.ts／style.css の責務分割と共有インターフェース契約の確定）をPRで提出

背景：
- src/main.ts（約1,800行）と src/style.css（約1,700行）がモノリスで、後続の T2／T3 等が共有ファイルを触るため並行開発のボトルネックになっている
- 本タスクは挙動を一切変えない純リファクタが目的。機能追加・演出変更・文言変更はしないこと

手順：
1. リポジトリを ~/gemini-tasks/phase0-split にcloneしてください（他のTaskと作業フォルダを共有しないこと）。docs/improvement-plan-v2.md の Phase 0 を読んでください
2. 作業ブランチ gemini/phase0-split を切ってください
3. 分割前に npm ci を実行し、npm test、npm run typecheck、npm run build が全て通ることを確認してください（分割前の状態をPR本文に記録すること）
4. src/main.ts を画面・責務ごとに分割してください
   - src/app/state.ts（設定・状態・イベントバス）
   - src/views/home.ts / play.ts / result.ts / drills.ts / analytics.ts
   - main.ts はエントリとして残し、初期化と結線だけにすること
5. src/style.css を @import ベースで分割してください
   - src/styles/{tokens,themes,layout,home,play,keyboard,result,analytics}.css
   - カスケードの順序が変わって見た目が変わらないよう、import順に注意すること
6. 共有インターフェース契約を型として確定し、src/app/contracts.ts（または既存の型定義の置き場所）に集約してください
   - FxEvent、ThemeId、RunTimelineSample、MissionDef
   - WordEntry / WordPack（docs/improvement-plan-v2.md の定義どおり。src/content/wordpacks/*.json の既存データと整合すること）
   - 既に同等の型が存在する場合は二重定義せず、既存を正として集約すること
7. 分割後も npm test、npm run typecheck、npm run build が全て通ることを確認してください。テストの追加・削除はしないこと（分割に伴うimportパスの追随のみ可）
8. コミット・pushして Pull Request を作成してください。mainへのマージはしないでください
9. 最終報告には、分割前後の確認結果、作成したファイル一覧、PRのURLを書いてください
