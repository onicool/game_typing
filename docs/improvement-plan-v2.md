# 快打 — KAIDA 改善計画 v2（語彙学習組み込み版）

対象リポジトリ：onicool/game_typing（TypeScript + Vite + Vitest、NFAローマ字判定・経験ベイズ弱点分析・4プレイモード・Web Audio打鍵音＆BGM・Canvas FX）
公開先：Cloudflare（game-typing、main へ push で自動デプロイ）

## v2での変更点

1. ワードチョイスを「特定ドメイン知識学習」に寄せる（法律／AI／セキュリティ／教養）
2. 英単語学習モードを追加し、タイピングと語彙学習を兼ねる
3. 単語コンテンツをコードから分離し、JSONパック形式で量産・差し替え可能にする
4. 既存の弱点分析と接続し、ミスした単語の間隔反復（SRS）を実装する
5. 実行体制：実装はN150側エージェント（Codex／agy）が worktree 分離で並行実施。Geminiウェブ版は計画批評と単語パック量産に使う（リポジトリを読めないため実装は担わない）

## Phase 0：基盤整備（1スレッド・先行）

- `npm ci`、`npm test` / `npm run typecheck` のグリーン確認
- main.ts（約1,800行）を責務分割（純リファクタ、挙動変更なし）
  - `src/app/state.ts`、`src/views/{home,play,result,drills,analytics}.ts`
- style.css を `@import` 分割：`src/styles/{tokens,themes,layout,home,play,keyboard,result,analytics}.css`
- 共有インターフェース契約の確定：`FxEvent`、`ThemeId`、`RunTimelineSample`、`MissionDef`、**`WordEntry` / `WordPack`（新規）**

### WordEntry 契約（新規・最重要）

```ts
interface WordEntry {
  id: string;            // 一意ID（例: law-001）
  word: string;          // 表示語（日本語用語 or 英単語）
  reading?: string;      // 日本語用語の読み（ひらがな）
  romaji?: string;       // ローマ字入力用（日本語モード）
  meaning: string;       // 意味の簡潔な説明（1〜2文）
  example?: string;      // 例文（用語の使われ方）
  exampleEn?: string;    // 英単語モード用の英語例文
  domain: 'law' | 'ai' | 'security' | 'culture' | 'english';
  level: 1 | 2 | 3;      // 難易度
}
interface WordPack {
  domain: WordEntry['domain'];
  title: string;
  entries: WordEntry[];
}
```

- 配置：`src/content/wordpacks/{law,ai,security,culture,english}.json`
- パック追加・差し替えにコード変更は不要、という状態を Phase 0 で保証する

## 学習モード設計（新規）

### ドメイン用語モード（日本語）
- 用語と意味を表示し、読みをローマ字で入力する（既存NFA判定を流用）
- 出題はドメイン別パックから選択。プレイ後に「今日覚えた用語」一覧をリザルトに表示

### 英単語モード
- 順向き：日本語の意味を見て英単語をタイプ（スペル学習）
- 逆向き：英単語を見て意味を確認しながらタイプ（読解語彙の定着）
- 例文（exampleEn）表示オプション付き

### 間隔反復（SRS）連携
- ミスした単語・モードを記録し、既存の経験ベイズ弱点分析に単語単位の弱点を統合
- 再出題間隔は簡易SM-2方式（1日→3日→7日→…）。記録はブラウザ保存（既存の記録保存基盤に相乗り）

## Phase 1：並行開発（worktree分離・専有ファイル制）

| # | スレッド | 内容 | 専有ファイル |
|---|---|---|---|
| T1 | キネティックFX・和モダン演出 | 墨しぶき・筆致スラッシュ・金箔舞い・衝撃波・FEVER背景オーラ・残時間ビネット | `src/fx/canvas-fx.ts` |
| T2 | 打鍵ステージ＆キャレット刷新 | DOM再利用化、スライドキャレット、文字ポップ、次ワードLookahead | `src/ui/stage-prompt.ts`, `src/styles/play.css` |
| T3 | ガイドキーボード強化 | 3Dキー沈み込み、指ゾーン色分け、指インジケーター、ミス対比表示 | `src/ui/keyboard.ts`, `src/styles/keyboard.css` |
| T4 | 打鍵SFX拡張 | 和音色（拍子木・琴）、メカ軸音色、コンボ和音変化、ミス時ダッキング | `src/fx/audio.ts` |
| T5 | ダイナミックBGM | Zenスタイル追加、コンボ/FEVERで層が解禁されるアダプティブ構成、ビート通知 | `src/fx/bgm.ts` |
| T6 | テーマ体系 | 新テーマ（藍染 ai／桜和紙 sakura／夜桜ネオン墨 yoru）、質感レイヤー、即プレビュー | `src/styles/themes.css`, `src/styles/tokens.css`, `src/ui/theme-catalog.ts` |
| T7 | ゴースト並走＆HUD | 自己ベストゴーストバー、WPM/KPSメーター、FEVERゲージ発光、コンボ称号バナー | `src/ui/play-hud.ts`, `src/game/ghost.ts` |
| T8 | リザルト演出 | 段位印の押印アニメーション、カウントアップ、ラン内スパークライン、結果カード画像コピー | `src/ui/result-visuals.ts`, `src/game/timeline.ts`, `src/styles/result.css` |
| T9 | デイリー目標 | 3つのミニ目標と報酬バッジ、プロフィール進捗、ホームのカード刷新 | `src/game/missions.ts`, `src/styles/home.css` |
| T10 | 分析ダッシュボード | ヒートマップ詳細ツールチップ、成長グラフ対話化、指別レーダー | `src/ui/report.ts`, `src/styles/analytics.css` |
| **T11** | **語彙パック＆学習モード（新規）** | WordPackローダー、ドメイン用語モード、英単語モード（順／逆）、SRSスケジューラ、リザルトの「今日覚えた用語」 | `src/content/wordpacks/*.json`, `src/game/vocab.ts`, `src/game/srs.ts`, `src/views/vocab.ts` |

### 単語パックの初期投入量（目安）
- law（民法・不法行為・発信者情報開示・手続）：50語
- ai（LLM・学習・推論まわり）：50語
- security（攻撃・防御・認証まわり）：50語
- culture（教養短文の語彙から）：30語
- english（頻出英単語、CEFR B1〜C1）：100語
- 生成はGeminiウェブ版に分担（別紙プロンプト使用）。意味・例文の正確性は投入前に目視チェックし、法律ドメインは特に一次情報と齟齬がないか確認する

## Phase 2：統合・ポリッシュ（1〜2スレッド）

- 全ブランチを順に統合し、`src/views/*.ts` と index.html（新テーマ・新音色・新モードの選択肢）へ結線
- `npm test && npm run typecheck && npm run build` グリーン確認
- ブラウザ実機確認：コントラスト、60fps負荷、`prefers-reduced-motion`、IMEガード、モバイル表示
- main へ push → Cloudflare自動デプロイ → 公開URLで表示確認

## モデル配分

- 設計・レビュー・統合（Phase 0/2）とビジュアル系（T1, T2, T6, T8）：設計力の高いモデル
- 仕様明確な実装（T3, T4, T5, T7, T9, T10, T11）：実装ワーカーへ分散
- 単語パック生成：Geminiウェブ版（JSON出力のみ、コードは書かせない）

## 未決事項（着手前に決める）

1. スコープ：T1〜T11全部か、体験直結（T1〜T5, T7, T8）＋語彙（T11）に絞るか
2. 世界観：和モダン正統進化でよいか
3. 英単語のレベル帯：B1〜C1想定でよいか（子ども向けにA帯を足すか）
