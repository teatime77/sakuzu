# Phase R3 詳細設計書：探索・剪定・環境アダプタ・問題生成の統一

作成日: 2026-12-30  
上位設計: [architecture_overhaul_plan.md](./architecture_overhaul_plan.md)（第 5 章・第 6.2 節・第 8 章）  
前提完了: Phase R1（述語レジストリ・汎用同値類ストア）、Phase R2（公理 10 件 JSON 化・旧 5 推論ファイル＆5 ビルダー削除・全 336 JSON の v4 移行・`plane/ts/` 9 フォルダ整理）

---

## 1. Phase R3 の目的とスコープ

Phase R1〜R2 により TypeScript 側の幾何推論カーネルは最小化・宣言化された。Phase R3 では、Python / Node の探索・蒸留・環境接続・自己問題生成レイヤに残る重複コードとハードコーディングを撤廃し、Phase R4（統合モデル＋自動カリキュラム）および Phase R5（教師 RL 問題生成・Chromium レス高速化）の土台を確立する。

### 廃止するハードコーディング・重複実装
1. `eval_visual_student.py`（3,738 行）の 4 重探索経路（`eval_one` / `eval_one_beam` / `eval_one_mcts` / `eval_one_rollout`）
2. `score_beam_node`・`compute_matching_progress_bonus`・複雑な中間シェイピング報酬係数
3. `extract_chapter_index` / `is_allowed_theorem_candidate`（ディレクトリ名先頭の章番号による定理フィルタ）
4. `distill_trajectories.py`（2,092 行）の UI 種別依存ルール剪定（`structural_prune_units`・ブロックアブレーション）
5. `generate_dataset.py` / `build_backplay_traces.py` / `eval_visual_student.py` / `distill_trajectories.py` 間の Playwright・Base64・リプレイ制御の重複
6. `generate_self_problems.mjs`（1,826 行）の固定 11 テンプレート（`TEMPLATE_SPECS`）と重複したヘッドレス DOM シム

---

## 2. コンポーネント別詳細設計

### 2.1 定理依存 DAG フィルタ（`tools/theorem_dag.py`）
- **入力**：`tmp/theorem_dag.json`（`verify_theorem_dag.mjs --export-dag` の出力）、未生成または更新時は `public/drawings/**/*.json` の `TheoremApply.theoremFile` からオンザフライ構築。
- **判定規則 `TheoremDag.is_allowed_candidate(target_rel, candidate_rel)`**：
  - `target_rel` が定理ノード（`public/drawings/` 配下）の場合：
    - `candidate_rel == target_rel`（自己参照）は不許可。
    - `candidate_rel` から `target_rel` へ有向経路が存在する場合（追加すると閉路＝循環証明になる場合）は不許可。
    - それ以外はフォルダ名・章番号に関わらずすべて許可。
  - `target_rel` が演習問題（`public/exercises/` や自律生成問題など `drawings` 外）の場合：
    - 既証明のすべての公理・定理を許可。

### 2.2 `tools/generate_self_problems.mjs` の簡素化
- 旧 11 テンプレート（`TEMPLATE_SPECS`, `buildTemplate`, `sampleTriangleVertices` 等、約 700 行）を完全削除。
- 重複していたヘッドレス DOM シム・TS ローダ（約 240 行）を [headless_plane_loader.mjs](../tools/headless_plane_loader.mjs) からのインポートへ置換。
- `plane/ts/discovery/random_problem_generator.ts`（`generateRandomGraphProblemsAttempt`）と `isPropertyCandidateAlreadyEstablished` のみを呼び出す薄い並列 CLI（約 350〜450 行）へ圧縮する。
- CLI 互換性：`--mode` は既定 `random-graph` とし、`--difficulty` の `easy/medium/hard` は `small/medium/large` へ透過変換する。

### 2.3 依存グラフ逆探索による厳密な軌跡剪定（`plane/ts/theorem/proof_pruner.ts`）
- **関数**：`pruneProofOperations(env, startIndex, conclusionShapeIds, rawOps)`
- **アルゴリズム**：
  1. `startIndex` 未満の操作（仮定作図）はそのまま保持する。
  2. 各操作 `opIdx >= startIndex` が生成した図形・記述・`RelationLog` を操作単位（`tool` ブロックまたは単発 `theorem` / `property` 操作）へ紐づける。
  3. 目標図形（`conclusionShapeIds`）および完了時のゴール述語を満たす図形・記述・関係から、`dependencies()`・`selectedShapes`・`auxiliaryShapes`・`RelationLog` 経由で **逆向き BFS** を行い、証明に寄与したエンティティ・記述集合 `neededEntities` を求める。
  4. `neededEntities` を生成・更新した操作ブロックのみを元の順序で抽出する。
  5. 剪定後操作列が空振り・欠落なく `evaluateTheoremGoals === completed` を満たすことを検証して返す（万一未達なら安全に元操作列へフォールバック）。
- **ブリッジ公開**：`app/automation_bridge.ts` の `SakuzuAutomationAPI` に `pruneProofOperations()` を追加し、AI セッションの現在操作列（または渡された行動列）に対する最小必要操作インデックス列を返却する。

### 2.4 統一環境アダプタ（`tools/sakuzu_env.py`）
- **バックエンド抽象**：`SakuzuBackend` プロトコルを定義し、Phase R3 では `PlaywrightSakuzuBackend` を実装（Phase R5 で Chromium レス Node 常駐ワーカーへ無改造で差し替え可能にする）。
- **主要 API（`SakuzuEnv`）**：
  - `reset(drawing_json, prefix_actions=None) -> EnvStepResult`
  - `step_click(u, v) -> EnvStepResult`
  - `step_theorem_candidates(candidates, disable_on_empty=False) -> dict`
  - `replay(actions) -> EnvStepResult`（`clone_state` / `restore_state` の実体）
  - `capture(hint_targets=None, target_map_options=None) -> dict`
  - `prune_proof() -> dict`
  - 共通ユーティリティ：`decode_data_url_png`, `encode_png_data_url`, `norm_nfc`, `collect_drawing_entries`

### 2.5 統一 PUCT MCTS（`tools/eval_visual_student.py`）
- 4 つの探索関数を **単一の `run_mcts_episode(...)`** に一本化する：
  - `greedy`：`max_expansions=1`（各ステップで `num_sims=1`, `temperature=0`）
  - `rollout`：各ステップで `num_sims=1`, `temperature=args.rollout_temperature` を `G` 回実行
  - `mcts`（`beam` 指定も互換エイリアスとして受理）：PUCT 木探索（$Q(s,a) + c_{\text{puct}} P(s,a)\frac{\sqrt{N(s)}}{1 + N(s,a)}$、葉評価は学習済み Value Head $V_\theta(s)$ のみ）
- `score_beam_node`・`compute_matching_progress_bonus`・`extract_chapter_index`・`is_allowed_theorem_candidate` を完全削除。
- 報酬は最小スパース報酬（完了時 $1 - \alpha \cdot \text{steps}/\text{max\_steps}$、未完了 $0$）へ統一。
- 既存の CLI 引数および出力 JSON 形式（`summary.json`, `eval_result.json`, `rollouts_index.json`）は `run_alphazero_backplay.py` / `run_curriculum_loop.py` / `compare_eval_runs.py` 互換を維持する。

### 2.6 蒸留器の刷新（`tools/distill_trajectories.py`）
- `SakuzuEnv` を利用して Playwright 制御・画像デコード重複を削除。
- `structural_prune_units`・ブロック単位アブレーションを削除し、**依存グラフ逆探索剪定（`env.prune_proof()`）＋ 1 回のみの再生確認** に一本化する。
- `--use-mcts-policy`（多峰性 $\pi_{\text{MCTS}}$ ターゲット出力）、`--export-theorem-feedback`、`--backplay-tail-only`、`--workers`、`distill_summary.json` 互換を維持する。

---

## 3. 段階的実装手順（Step R3-1 〜 R3-5）

| ステップ | 作業内容 | 主な対象ファイル |
|---|---|---|
| **Step R3-1** | `tools/theorem_dag.py` 新設 ＋ `tools/generate_self_problems.mjs` の旧 11 テンプレート＆重複シム削除 | `tools/theorem_dag.py`, `tools/generate_self_problems.mjs` |
| **Step R3-2** | 依存グラフ逆探索剪定 `plane/ts/theorem/proof_pruner.ts` 実装 ＋ `index.ts` / `automation_bridge.ts` 公開 | `plane/ts/theorem/proof_pruner.ts`, `plane/ts/index.ts`, `app/automation_bridge.ts`, `plane/docs/modules.md` |
| **Step R3-3** | 統一環境アダプタ `tools/sakuzu_env.py` 新設（Playwright バックエンド＋共通ユーティリティ） | `tools/sakuzu_env.py` |
| **Step R3-4** | `tools/eval_visual_student.py` を `SakuzuEnv`＋`TheoremDag`＋統一 PUCT MCTS へ刷新 | `tools/eval_visual_student.py` |
| **Step R3-5** | `tools/distill_trajectories.py` を `SakuzuEnv`＋依存グラフ剪定へ刷新 | `tools/distill_trajectories.py` |
