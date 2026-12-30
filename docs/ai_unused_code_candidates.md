# AI 自動証明の枠組みで使われない削除候補コード調査書

本ドキュメントは、`sakuzu` コードベース全体（`plane/ts`・`app`・`i18n`・`layout`・`tools`）を調査し、**AI による自動証明の枠組み（学習・探索・蒸留・自律問題生成・ヘッドレス評価）において使われていない削除候補コード**を、安全性・影響範囲別に整理したものである。

関連ドキュメント：
- [architecture_overhaul_plan.md](./architecture_overhaul_plan.md)：抜本的アーキテクチャ改造計画書
- [ai_architecture_design.md](./ai_architecture_design.md)：非言語・純粋視覚 AI アーキテクチャ設計書
- [phase_r2_detailed_design.md](./phase_r2_detailed_design.md)：Phase R2（最小幾何カーネル・v4 移行）詳細設計

---

## 1. 調査の前提と現行データ・実行経路の事実

### 1.1 `public/` 配下の問題 JSON（全 336 件）の実測結果
- **形式バージョン**：全 336 件が `version: 4` へ移行済み（`version: 3` は 0 件）。
- **使用されている操作種別（`op`）**：`click`（16,391）、`tool`（8,659）、`property`（1,287）、`theorem`（889）、`enum`（125）。
- **使用されているツール（16 種）**：
  - 作図：`LineSegmentBuilder` / `PointBuilder` / `LengthSymbolBuilder` / `AngleBuilder` / `IntersectionBuilder` / `PolygonBuilder` / `CircleByPointBuilder` / `PerpendicularLineBuilder` / `ParallelLineBuilder` / `CircleByRadiusBuilder`
  - 拘束：`EqualityConstraintBuilder` / `PerpendicularConstraintBuilder` / `ParallelConstraintBuilder`
  - 演繹・分岐：`AlgebraBuilder` / `PseudoEquationBuilder` / `CaseSplitBuilder`（＋ `theorem` による定理・公理適用）
- **使用されている `property` 操作**：`lineKind`（1,287 件）の **1 種類のみ**。
- **使用されている `enum` 値**：`PseudoEquationKind` の 8 種（`51`〜`58`）すべてが使用中（`area_half_equal = 57` も 6 件あり）。

### 1.2 現行の AI 自動証明パイプライン
- **学習・探索オーケストレーション**：`tools/run_self_learning.py` → `tools/train_alphazero.py`（`tools/unified_model.py`） / `tools/eval_visual_student.py` / `tools/distill_trajectories.py` / `tools/teacher_rl.py`
- **実行環境**：`tools/sakuzu_env.py` → `tools/node_env_worker.mjs`（または Playwright 経由の `app/automation_bridge.ts`）→ `app/ai_session.ts` → `plane/ts/`（`ai_workspace.ts` / `ai_target_map.ts` / 最小カーネル）
- ※ `MotionBuilder` / `Motion`、`StatementBuilder`、`RangeTool` は本調査時点で削除済み。

### 1.3 削除候補の分類（Tier A〜D）

| 区分 | 位置づけ | 削除のしやすさ | 目安規模 |
|---|---|---|---:|
| **Tier A** | AI・人間 UI ともに不要／完全未使用のデッドコード・移行完了済みツール | **即削除可能** | 約 2,000 行 |
| **Tier B** | Phase R4 統合後に残存する旧 Python 学習・カリキュラム・Colab スクリプト群 | **共通ヘルパー抽出後に削除可能** | 約 6,500〜9,000 行 |
| **Tier C** | 現行 336 問では未使用だが、将来の幾何表現・AI ツールバー構成と要相談 | **仕様判断が必要** | 約 800 行 |
| **Tier D** | 音声読み上げ・多言語字幕・人間向けブラウザ DOM UI 層 | **人間 UI を残すか次第（要分離設計）** | 約 8,500 行 |

---

## 2. Tier A：即削除候補（完全未使用・役割終了済み）

AI 自動証明だけでなく、現行のブラウザ UI やデータセットでも使われていないコード群。

### A-1. 楕円ツール・楕円図形と `edit_tool_list` 機構
`MotionBuilder`・`StatementBuilder`・`RangeTool` の削除後、`edit_tool_list` に残っているのは `EllipseBuilder` のみ。`public/` 336 問での使用回数は 0 件で、AI ワークスペースにも未搭載。

| 対象ファイル | 削除候補シンボル・箇所 | 備考 |
|---|---|---|
| [plane/ts/interaction/tool.ts](../plane/ts/interaction/tool.ts) | `EllipseBuilder`、`edit_tool_list` | `edit_tool_list` ごと廃止可能 |
| [plane/ts/interaction/tool_context.ts](../plane/ts/interaction/tool_context.ts) | `editToolList`、`availableTools()` 内の `AppMode.edit` 分岐 | 通常ツール一覧のみへ簡素化 |
| [plane/ts/entities/shape.ts](../plane/ts/entities/shape.ts) | `Ellipse` クラス、`CircleArcEllipse`（`CircleArc` へ統合可能） | `CircleArcEllipse` は `Ellipse` との共通基底のため不要になる |
| [plane/ts/ui/view.ts](../plane/ts/ui/view.ts) | `drawEllipse()`、`CircleArcEllipse` 参照 | `CircleArc` に簡略化 |

### A-2. `plane/ts` 内の完全未使用クラス・Phase R2 取り残し関数
どのファイル（`plane/ts`・`app`・`tools`）からも呼ばれていないデッドコード。

| 対象ファイル | 削除候補シンボル | 根拠 |
|---|---|---|
| [plane/ts/entities/shape.ts](../plane/ts/entities/shape.ts) | `Quadrilateral` クラス | 定義のみで一度も生成・参照されていない |
| [plane/ts/relations/relations.ts](../plane/ts/relations/relations.ts) | `findTrianglePairByAngles`、`findTrianglePairByLengthSymbols`、`getTrianglesByAngle`、`getTrianglesByLengthSymbol`、`findAnglesInPolygon`、`findAngleBy3points`、`angleMatches3points` | Phase R2 で旧三角形合同・相似ビルダーを削除した際の取り残しヘルパー群（外部参照 0 件） |

### A-3. 旧 AI キャンバス単体レンダラ `ai_render.ts` と未使用 Bridge API
現行 AI は 512×512 統合画面の [plane/ts/ai/ai_workspace.ts](../plane/ts/ai/ai_workspace.ts) を使用しており、初期版の [plane/ts/ai/ai_render.ts](../plane/ts/ai/ai_render.ts)（835 行）はほぼ死蔵されている。

| 対象ファイル | 削除候補シンボル・箇所 | 根拠・注意点 |
|---|---|---|
| [app/automation_bridge.ts](../app/automation_bridge.ts) | `captureAiCanvasPngBase64`、`inspectRelationsSummary`、`verifyTheoremApply` | `tools/` 全体から参照 0 件の完全未使用 API |
| [plane/ts/ai/ai_render.ts](../plane/ts/ai/ai_render.ts)（835 行）<br>[app/automation_bridge.ts](../app/automation_bridge.ts) | ファイル全体、`captureAiCanvasWithViewport`、`plane/ts/index.ts` の再エクスポート | [tools/generate_dataset.py](../tools/generate_dataset.py) の旧 non-workspace モード（1 箇所）のみ参照。旧モードを廃止すれば丸ごと削除可能 |

### A-4. 役割を終えた移行スクリプト・環境固定スクリプト

| 対象ファイル | 行数 | 根拠 |
|---|---:|---|
| [tools/migrate_v3_to_v4.mjs](../tools/migrate_v3_to_v4.mjs) | 884 | `public/` 配下の全 336 件が既に `version: 4` 移行済み（再移行予定がなければ不要） |
| [tools/augment.ps1](../tools/augment.ps1) | 4 | Windows 固有の固定パス（`D:\usr\venv\playwright\...`）を呼ぶ旧補助スクリプト |

---

## 3. Tier B：旧世代 Python 学習・カリキュラム・Colab スクリプト群

Phase R3〜R5 の抜本改造（`SakuzuEnv`・`UnifiedAlphaZeroNet`・`train_alphazero.py`・`run_self_learning.py`・`node_env_worker.mjs`）により、旧パイプラインのスクリプト群が並存している。

### B-1. 旧カリキュラムオーケストレータ（置換完了済み）

| 対象ファイル | 行数 | 置き換え先 | 削除時の注意点 |
|---|---:|---|---|
| [tools/run_alphazero_backplay.py](../tools/run_alphazero_backplay.py) | 1,051 | [tools/run_self_learning.py](../tools/run_self_learning.py) | 旧 Colab（`colab_alphazero_loop.ipynb` / `colab_launch_az1.sh`）からのみ参照 |
| [tools/run_curriculum_loop.py](../tools/run_curriculum_loop.py) | 726 | [tools/run_self_learning.py](../tools/run_self_learning.py) | 参照元なし（コメント参照のみ） |

### B-2. 旧 3 本立て学習スクリプト（共通ヘルパー抽出後に削除可能）

| 対象ファイル | 行数 | 置き換え先 | 現状残っている依存（要移設） |
|---|---:|---|---|
| [tools/train_visual_student.py](../tools/train_visual_student.py) | 1,307 | [tools/train_alphazero.py](../tools/train_alphazero.py) | `train_alphazero.py` が `collect_and_split_datasets` / `load_target_map_f16z` / `render_uniform_hints_pil` を、`eval_visual_student.py` が旧チェックポイント互換用の `build_model_class` / `load_pure_click_checkpoint` を import |
| [tools/train_theorem_detector.py](../tools/train_theorem_detector.py) | 1,490 | [tools/train_alphazero.py](../tools/train_alphazero.py) | `train_alphazero.py` が `flip_flags_to_class` / `synthesize_detection_sample` / `white_to_transparent_rgba` を、`eval_visual_student.py` が `build_detector_model_class` / `decode_theorem_detections` を import（※`--export-templates` 機能も要確認） |
| [tools/train_grpo.py](../tools/train_grpo.py) | 500 | [tools/train_alphazero.py](../tools/train_alphazero.py) | `train_alphazero.py` が `load_rollout_samples` のみ import |

> **整理方針**：上記 7〜8 個の共通データ読み込み・合成関数を軽量モジュール（例：`tools/dataset_utils.py`）へ抽出し、旧 2 モデル分離型チェックポイント互換が不要になれば、**旧 3 スクリプトの学習ループ・旧モデル定義（計約 2,500〜3,000 行）を丸ごと削除可能**。

### B-3. 旧 Playwright 直結モード・旧 Colab 群・手書き DSL コンパイラ

| 対象ファイル | 行数 | 位置づけ・削除判断のポイント |
|---|---:|---|
| [tools/generate_dataset.py](../tools/generate_dataset.py) の旧 non-workspace モード | 一部（全体 1,415） | `loadDrawing` / `stepNext` / `captureAiCanvasWithViewport` を使う旧画像出力経路は不要。また Playwright 直接制御を `SakuzuEnv` へ寄せればさらに圧縮可能 |
| [tools/build_backplay_traces.py](../tools/build_backplay_traces.py) | 1,287 | Playwright 直接制御が重複している。`SakuzuEnv`（Node ワーカー）対応へ書き換えるか、Backplay を動的生成へ一本化すれば大幅削減可能 |
| `tools/colab_*.sh`・`tools/colab_*.ipynb` | 約 825＋ipynb | 旧 `train_visual_student.py` / `train_theorem_detector.py` / `run_alphazero_backplay.py` を前提にしているため、新パイプライン（`run_self_learning.py` + `node_env_worker.mjs`）へ移行済みなら整理対象 |
| [tools/compile_exercise_dsl.mjs](../tools/compile_exercise_dsl.mjs) | 2,375 | 手書き高水準演習 DSL（`tmp/exercises_dsl/`）のコンパイラ。今後 Teacher RL / ランダム結合グラフ問題生成（[random_problem_generation_spec.md](./random_problem_generation_spec.md)）へ完全移行し、DSL 問題を新規作成・再コンパイルしないならアーカイブ／削除候補 |

---

## 4. Tier C：仕様判断が必要な候補（現行 336 問で未使用だが幾何・AI 設計に関わるもの）

### C-1. 円弧作図ツール・円弧図形
- **対象**：
  - [plane/ts/interaction/tool.ts](../plane/ts/interaction/tool.ts)：`ArcByPointBuilder`、`ArcByRadiusBuilder`
  - [plane/ts/entities/shape.ts](../plane/ts/entities/shape.ts)：`ArcByPoint`、`ArcByRadius`、`ArcByLengthSymbol`、`ArcByCircle`（約 400 行）
  - [plane/ts/entities/dimension_symbol.ts](../plane/ts/entities/dimension_symbol.ts) / [plane/ts/ai/ai_workspace.ts](../plane/ts/ai/ai_workspace.ts) / [app/ai_session.ts](../app/ai_session.ts) 内の `ArcByPoint` / `ArcByRadius` 分岐
- **根拠**：`public/` 全 336 問で使用回数 0 件（円作図にはすべて `CircleByPointBuilder` / `CircleByRadiusBuilder` が使われている）。
- **判断ポイント**：コンパスによる部分円弧作図を将来 AI に使わせる予定がなければ削除することで、**AI ツールバーのアクション空間（ボタン数）も縮小**できる。ただし削除すると既存学習済みモデルのツールバー座標配置が変わるため、再学習タイミングで合わせて整理するのが望ましい。

### C-2. `PseudoEquationKind.area_half_equal`
- **対象**：[plane/ts/core/enums.ts](../plane/ts/core/enums.ts)、[tool.ts](../plane/ts/interaction/tool.ts)、[pseudo_equation.ts](../plane/ts/deduction/pseudo_equation.ts)、[pseudo_equation_deduction.ts](../plane/ts/deduction/pseudo_equation_deduction.ts)、[pseudo_equation_render.ts](../plane/ts/deduction/pseudo_equation_render.ts)、[ai_workspace.ts](../plane/ts/ai/ai_workspace.ts)、[app/ai_session.ts](../app/ai_session.ts)
- **根拠**：[architecture_overhaul_plan.md](./architecture_overhaul_plan.md) では `00_公理/平行四辺形の半分.json` への移行対象とされているが、現行 `public/` JSON にまだ 6 件残存している。
- **判断ポイント**：該当 6 問を公理適用形式へ書き換えたうえで削除可能。

### C-3. AI ツールバー上の `SelectionTool` 枠
- **対象**：[plane/ts/ai/ai_workspace.ts](../plane/ts/ai/ai_workspace.ts#L413) の `AI_TOOLBAR_TOOL_NAMES` 先頭要素 `"SelectionTool"`
- **根拠**：証明フェーズでは一切使われない（`public/` 0 件）。人間 UI での図形選択・ドラッグには `SelectionTool` クラス自体が必要だが、AI のクリック行動空間から外せば誤クリック余地を減らせる（再学習タイミング向け）。

---

## 5. Tier D：人間向け解説・音声・ブラウザ DOM UI 層（運用方針次第で削除）

「非言語・純粋視覚 AI」の枠組み単体（`node_env_worker.mjs`＋`AiProofSession`＋最小幾何カーネル）だけを考えた場合、以下の 2 層は使われない。**人間がブラウザで図形閲覧・手動編集・デバッグを行う機能をどこまで残すか**で採否が決まる。

### D-1. 音声読み上げ・字幕・多言語翻訳・アニメーション再生層（約 1,900 行＋各図形の `reading()`）
AI 自動証明は非言語であり、操作再生も常に `PlayBack.stepSilent()` を用いるため、以下は AI 実行経路で完全に未使用。

| 対象ファイル・箇所 | 行数目安 | 役割（AI での不使用理由） |
|---|---:|---|
| [i18n/ts/speech.ts](../i18n/ts/speech.ts) | 512 | Web Speech API による音声読み上げ |
| [i18n/ts/reading.ts](../i18n/ts/reading.ts) | 705 | `Reading` / `Readable` / `TT()` 多言語辞書 / `loadTranslationMap`（AI は非言語） |
| [app/language-settings.ts](../app/language-settings.ts) | 164 | 音声・字幕の言語設定ダイアログ |
| [plane/ts/deduction/reasons.ts](../plane/ts/deduction/reasons.ts) | 62 | `reasonMsg()`（読み上げ用テキスト）・`enumToImgName`（DOM 選択ダイアログ用画像名） |
| `MathEntity` および全派生クラスの `reading()`・`mute`・`interval` | 約 20 クラスに分散 | 読み上げ文生成と発話待機秒数（`core/json.ts`, `entities/*.ts`, `deduction/*.ts`, `theorem/theorem_apply.ts`） |
| [plane/ts/entities/statement.ts](../plane/ts/entities/statement.ts) | 約 110 行分 | `showSelectedShapes` / `showReasonAndStatement` / `speakAndHighlight` / `speakReason` / `showAuxiliaryShapes` |
| [plane/ts/interaction/playback_context.ts](../plane/ts/interaction/playback_context.ts) | 172 | 再生中の赤い仮想ポインター移動・ハイライト・入力タイプ演出 |
| [plane/ts/interaction/playback.ts](../plane/ts/interaction/playback.ts) の非 silent 再生部分 | 約 250 行分 | `playShape()`・音声付き逐次再生（AI は `stepSilent()` のみ使用） |

> **補足**：`i18n/ts` のうち AI 自動証明コアが本当に必要としているのは [i18n/ts/vector.ts](../i18n/ts/vector.ts)（`Vec2`）と [i18n/ts/util.ts](../i18n/ts/util.ts) の純粋ユーティリティ（`MyError`, `assert`, `unique`, `range`, `lastItem`, `msg` 等）のみ。

### D-2. 人間向けブラウザ DOM UI・レイアウト層（約 6,200 行）
現状、`tools/headless_plane_loader.mjs` がダミーの DOM シムを張って `Plane`・`Layout`・`Property` の生成を空振りさせながらヘッドレス実行している。**ブラウザ上の人間向け作図・定理確認 UI を残すなら維持が必要**であり、完全にヘッドレス AI 専用エンジンへ振り切る場合のみ削除対象となる。

| 対象ファイル・箇所 | 行数 | 役割 |
|---|---:|---|
| [layout/ts/main.ts](../layout/ts/main.ts)・`layout_util.ts`・`misc.ts`・`index.ts`＋[i18n/ts/ui.ts](../i18n/ts/ui.ts) | 3,232 | 独自 DOM レイアウト・ウィジェットライブラリ |
| [plane/ts/ui/property.ts](../plane/ts/ui/property.ts)・[property_context.ts](../plane/ts/ui/property_context.ts) | 937 | 人間向け属性編集パネル（AI/JSON で必要なのは `setProperty` の `lineKind` 設定のみ） |
| [plane/ts/ui/plane_ui.ts](../plane/ts/ui/plane_ui.ts)・[shape_history.ts](../plane/ts/ui/shape_history.ts) | 396 | 人間向けツールバー・図形履歴ボタン UI |
| [plane/ts/interaction/selection_dialog.ts](../plane/ts/interaction/selection_dialog.ts) | 202 | DOM モーダルによる理由選択ダイアログ（AI 側は `ai_workspace.ts` のキャンバス描画で代替） |
| [plane/ts/interaction/tool.ts](../plane/ts/interaction/tool.ts) の `PreviewSelectionTool`・`TheoremConclusionSelectionTool` | 約 300 行分 | 人間向けの定理プレビュー回転・結論図形手動選択ツール |
| [app/drawings.ts](../app/drawings.ts)・[app/popup_window.ts](../app/popup_window.ts)・[app/playback-control.ts](../app/playback-control.ts)・[app/main.ts](../app/main.ts) | 2,070 | ブラウザ上の定理一覧・ポップアップ・手動再生バー・エントリ画面 |
| [app/automation_bridge.ts](../app/automation_bridge.ts) の Playwright 経由ブリッジ・[tools/serve_dist.py](../tools/serve_dist.py)・[tools/local-files-plugin.ts](../tools/local-files-plugin.ts) | 約 1,660 | Chromium/Playwright を使わず `node_env_worker.mjs` へ完全一本化する場合のみ削減対象 |

> **前提条件**：D-2 を削除する場合は、まず [plane/ts/ui/view.ts](../plane/ts/ui/view.ts) と [plane/ts/core/env.ts](../plane/ts/core/env.ts) から `Plane`・`Layout`・`HTMLElement` 依存を切り離し、Canvas 描画と幾何状態管理だけを純粋に切り出すリファクタリングが必要になる。

---

## 6. 推奨する整理ステップ

安全かつ効果の大きい順に、以下の段階で進めることを推奨する。

1. **Step 1（Tier A の一掃：約 2,000 行削減・リスク極小）**
   - `EllipseBuilder` / `Ellipse` / `edit_tool_list`、`Quadrilateral`、`relations.ts` の未使用 7 関数、`automation_bridge.ts` の未使用 3 API、`migrate_v3_to_v4.mjs`、`augment.ps1` を削除する。
   - `generate_dataset.py` の旧 non-workspace モードを整理し、`ai_render.ts`（835 行）を削除する。
2. **Step 2（Tier B の Python 統合整理：約 5,000 行削減・効果最大）**
   - `run_alphazero_backplay.py`・`run_curriculum_loop.py` を削除する。
   - `train_alphazero.py` / `eval_visual_student.py` が参照する共通ヘルパーを小モジュールへ抽出し、`train_visual_student.py`・`train_theorem_detector.py`・`train_grpo.py` の旧学習本体を整理する。
3. **Step 3（Tier D-1 の音声・読み上げ・アニメーション再生の整理：約 2,000 行削減）**
   - 人間向けブラウザ UI での閲覧・デバッグを残す場合でも、音声読み上げ・多言語字幕・仮想ポインター演出が不要であれば、ここを切り落とすだけで `plane/ts` と `i18n/ts` が大きく見通し良くなる。
4. **Step 4（Tier C・Tier D-2 の判断）**
   - 次回のモデル再学習タイミングで `ArcByPointBuilder` / `ArcByRadiusBuilder` / `SelectionTool`（AI ツールバー）や `area_half_equal` の扱いを決定する。
   - 人間向けブラウザ UI（D-2）は、問題確認・デバッグの利便性とのトレードオフを踏まえて維持または分離を判断する。
