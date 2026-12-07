repo: onicool/game_typing
やること: 残りの改善タスクを、このファイルの順番どおりに1つのTaskセッションで順次実行し、各タスクごとにPRを作成する

進め方の約束：
- タスクは番号順に1つずつ処理する。前のタスクのPRがマージされるのを待たず、main の最新を取得し直してから次のタスクのブランチを切ること（前のPRが未マージで、その変更に依存するタスクは、依存先のブランチを基点にしてよい。その場合はPR本文に基点を明記する）
- 各タスクとも：担当ファイル以外は変更しない／npm ci のうえ npm test・npm run typecheck・npm run build を実行して結果をPR本文に書く／mainへのマージはしない
- 1つのタスクが失敗・詰まった場合は、そのタスクを飛ばして次へ進み、最終報告に理由を書くこと（全体を止めない）
- 作業フォルダはタスクごとに分ける（~/gemini-runs/<タスク名>）

## Step 0（前提確認）：Phase 0 分割
- main に src/views/ と src/styles/ の分割が入っているか確認する。入っていなければ、先に docs/gemini-tasks/impl-phase0-split.md の指示どおりに Phase 0 を実行し、PRを作成してから次へ進む（この場合は Phase 0 のブランチを以降の基点にする）

## Step 1：バージョン情報の表示
- docs/gemini-tasks/impl-version-display.md の指示どおりに実行する（タイトル画面フッターにバージョン＋ビルド日時を表示、version は 1.1.0）

## Step 2：T2 打鍵ステージ＆キャレット刷新
- docs/gemini-tasks/impl-t2-stage.md の指示どおりに実行する

## Step 3：T3 ガイドキーボード強化
- docs/gemini-tasks/impl-t3-keyboard.md の指示どおりに実行する

## Step 4：T11 語彙パック＆学習モードの実装
- 対象ファイル：src/game/vocab.ts、src/game/srs.ts、src/views/vocab.ts（いずれも新規）、結線に必要な範囲でのみ src/app/state.ts と index.html
- 内容：
  - WordPackローダー：src/content/wordpacks/*.json（law/ai/security/culture/english、各50語投入済み）を読み込み、docs/improvement-plan-v2.md の WordEntry / WordPack 契約に沿って型付けする
  - ドメイン用語モード：用語と意味を表示し、読みをローマ字で入力（既存のNFA判定を流用）。ドメイン別パックから出題
  - 英単語モード：順向き（日本語の意味→英単語をタイプ）と逆向き（英単語→意味確認しながらタイプ）、exampleEn表示オプション
  - SRS連携：ミスした単語を記録し、簡易SM-2（1日→3日→7日→…）で再出題。記録はブラウザ保存（既存の記録保存基盤に相乗り）。既存の弱点分析に単語単位の弱点を統合
  - リザルトに「今日覚えた用語」一覧を表示
- vocab.ts / srs.ts には単体テストを付けること

## Step 5：T6 テーマ体系
- 対象ファイル：src/styles/themes.css、src/styles/tokens.css、src/ui/theme-catalog.ts
- 内容：新テーマ（藍染 ai／桜和紙 sakura／夜桜ネオン墨 yoru）の追加、質感レイヤー、選択時の即プレビュー。既存の ThemeId 契約を壊さない

## Step 6：T7 ゴースト並走＆HUD
- 対象ファイル：src/ui/play-hud.ts、src/game/ghost.ts
- 内容：自己ベストゴーストバー、WPM/KPSメーター、FEVERゲージ発光、コンボ称号バナー

## Step 7：T8 リザルト演出
- 対象ファイル：src/ui/result-visuals.ts、src/game/timeline.ts、src/styles/result.css
- 内容：段位印の押印アニメーション、カウントアップ、ラン内スパークライン、結果カードの画像コピー

## Step 8：T9 デイリー目標
- 対象ファイル：src/game/missions.ts、src/styles/home.css
- 内容：3つのミニ目標と報酬バッジ、プロフィール進捗、ホームのカード刷新

## Step 9：T10 分析ダッシュボード
- 対象ファイル：src/ui/report.ts、src/styles/analytics.css
- 内容：ヒートマップの詳細ツールチップ、成長グラフの対話化、指別レーダー

## 最終報告
- Step ごとに「完了／PRのURL／テスト結果」または「未了と理由」を一覧で書くこと
