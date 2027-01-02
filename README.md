# sakuzu

数式や図形名を使わずに、基本作図・幾何拘束・公理／定理適用・疑似数式カード・場合分けによって初等平面幾何の作図と証明を行う Web アプリケーション、および非言語・純粋視覚による AI 自動証明パイプラインです。

詳しい機能一覧・拡張予定・操作方法（Web UI / AI CLI）・アイコンおよびモジュール構成は **[docs/overview.md](docs/overview.md)** を参照してください。

## 主な特徴

- **最小公理カーネル（JSON `version: 4`）**：公理 10 件（`public/drawings/00_axioms/`）＋定理 36 件（`public/drawings/`）＋演習問題 290 件（`public/exercises/`）を英語 `snake_case` パスで収録。循環証明ゼロ（DAG 検証済み）。
- **インタラクティブ Web UI**：17 種の作図・拘束・疑似数式・代数導出・場合分けツール、定理ポップアップ適用、操作履歴再生、日英多言語 UI（`public/i18n/locales/`）、2 コース全 12 レッスンのチュートリアル（`public/tutorials/`）。
- **非言語・純粋視覚 AI 自動証明**：512×512 完全マルコフ統合画面（18 ツール構成）、Chromium レスの Node Skia 常駐ワーカー（`@napi-rs/canvas`）、共有バックボーン 3 ヘッド統合モデル `UnifiedAlphaZeroNet`、統一 PUCT MCTS、PLR × EXP3 自己学習ループ、PAIRED 教師 RL 問題生成。

## クイックスタート

```bash
npm install
npm run dev
```

ブラウザで表示された URL を開くと作図画面が起動します（`?mode=tutorial` でチュートリアル付き起動、`?text_lang=jpn` / `eng` で表示言語指定）。

## 主なコマンド

```bash
# 静的チェック・ビルド・API ドキュメント生成
npm run typecheck             # TypeScript 型チェック
npm run check:cycles          # 実行時 import/export の循環依存チェック
npm run build                 # 型チェック + dist/ 本番ビルド
npm run preview               # dist/ プレビュー起動
npm run docs                  # Doxygen コメントから work/docs/index.html を生成

# 定理依存 DAG・目標達成の一括検証
node src/mjs/verify_theorem_dag.mjs \
    --drawings-dir public/drawings \
    --exercises-dir public/exercises \
    --check-goals \
    --export-dag work/theorem_dag.json
```

AI データ生成・学習・MCTS 評価・自己学習の具体的なコマンドは [docs/overview.md](docs/overview.md#52-ai-自動証明パイプラインcli) を参照してください。

## ディレクトリ概要

| パス | 内容 |
|---|---|
| `src/ts/` | 作図・幾何推論・定理照合・UI・チュートリアル・AI ワークスペース本体（TypeScript 64 ファイル） |
| `src/mjs/` | Node Skia 常駐ワーカー・教師 RL ワーカー・DAG 検証・循環検査・ドキュメント生成（6 ファイル） |
| `src/py/` | AI データ生成・環境アダプタ・`UnifiedAlphaZeroNet`・学習／MCTS 評価／自己学習（13 ファイル） |
| `public/drawings/` | 公理 10 件＋定理 36 件（AI 学習・DAG 検証対象） |
| `public/exercises/` | 演習問題 290 件（AI 学習・評価対象） |
| `public/tutorials/` | チュートリアル 12 レッスン（AI 学習対象外） |
| `public/i18n/` | UI 多言語辞書（`locales/eng.json`, `locales/jpn.json`）等（AI 学習対象外） |
| `docs/overview.md` | 総合ドキュメント（機能・拡張予定・操作方法・アイコン／モジュール説明） |

## 開発規約

コードの作成・修正時は [AGENTS.md](AGENTS.md) および [CODING_RULES.md](CODING_RULES.md) に従い、TypeScript を変更した場合は `npm run typecheck` と `npm run check:cycles` を実行してください。
