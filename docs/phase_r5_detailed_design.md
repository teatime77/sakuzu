# Phase R5 詳細設計書：教師 RL 問題生成（PAIRED 共進化）＆ Chromium レス Node 常駐高速化

作成日: 2026-12-30  
上位設計: [architecture_overhaul_plan.md](./architecture_overhaul_plan.md)（第 5.3 節・第 6.2 節・第 8 章）  
前提完了: Phase R1〜R4（最小公理カーネル・v4 全 336 問題・`SakuzuEnv`・依存グラフ剪定・統一 PUCT MCTS・`UnifiedAlphaZeroNet`・`train_alphazero.py`・`run_self_learning.py`）

---

## 1. Phase R5 の目的

Phase R5 は抜本改造計画の最終フェーズであり、以下の 2 本柱を完成させる：

1. **Chromium レス Node 常駐バックエンド（`tools/node_env_worker.mjs` ＋ `NodeWorkerSakuzuBackend`）**
   - Playwright / Chromium 起動・CDP 通信・Vite 開発サーバを不要にし、Node.js 常駐プロセス上で `AiProofSession`＋`plane/ts/` を直接実行する。
   - 描画は `@napi-rs/canvas`（インストール済みの場合はネイティブ Skia）→ `canvas` → 依存ゼロ純 JS RGBA/PNG ラスタライザの 3 段自動フォールバックで動作する。
   - `SakuzuEnv` のバックエンド差し替え（`--backend node`）だけで `eval_visual_student.py`・`distill_trajectories.py`・`run_self_learning.py` のすべてが高速化される。

2. **教師 RL 問題生成（PAIRED / Asymmetric Self-Play：`tools/teacher_problem_worker.mjs` ＋ `tools/teacher_rl.py`）**
   - 人間のテンプレートや固定プリセットに頼らず、**教師ポリシー $\pi_{\text{teacher}}(a_t \mid s_t)$** が基本作図＋逐次拘束の操作列を強化学習で生成する。
   - 環境側（`sakuzu` カーネル）が矛盾検出・頂点摂動不変性検証（`discoverInvariantProperties`＋`isPropertyCandidateAlreadyEstablished`）・往復目標検証を行い、非自明な未知問題（`version: 4`）を抽出する。
   - 教師報酬（PAIRED 準拠）：
     $$R_{\text{teacher}}(\text{problem}) = \begin{cases} -1.0 & \text{（縮退・矛盾・非自明な不変性質なし）} \\ +0.1 & \text{（非自明な不変性質を発見したが生徒成功率 } p \in \{0, 1\}\text{）} \\ 4 p (1 - p) + \lambda_{\text{nov}} \cdot \text{Novelty}(\text{problem}) & \text{（生徒成功率 } p \in (0, 1)\text{、理想は } p \approx 0.5\text{）} \end{cases}$$
   - 教師ポリシーは GRPO（グループ相対アドバンテージ＋エントロピー正則化）で更新され、生徒が成長すると自然に高難度な図形構成へと共進化する。

---

## 2. コンポーネント別詳細設計

### 2.1 Chromium レス Node 常駐ワーカー（`tools/node_env_worker.mjs`）
- **通信プロトコル**：標準入力/標準出力の 1 行 1 JSON（JSON-Lines RPC）。`{ id, method, params }` → `{ id, ok, result | error }`。
- **サポートメソッド**：`window.__sakuzuAutomation` と 100% 同名・同仕様：
  - `initAiProofSession`, `captureAiWorkspace`, `executeAiClick`, `submitTheoremCandidates`, `replayAiSessionActions`, `pruneCurrentProof`, `computeAiTargetMapForOp`, `computeWorkspaceBboxForShapeIds`, `captureTheoremTemplate`, `getStateSummary`, `reset`, `ping`
- **Canvas プロバイダ**：
  1. `@napi-rs/canvas` が導入済みなら `createCanvas(w, h)` を直接使用（Skia ネイティブ高速描画）。
  2. 未導入でも内蔵の最小 RGBA ソフトウェアラスタライザ＋`zlib.deflateSync` PNG エンコーダにより外部依存ゼロで即時稼働する。

### 2.2 教師問題生成ワーカー（`tools/teacher_problem_worker.mjs`）
- JSON-Lines RPC の常駐 Node プロセスとして、教師 RL エージェントの 1 手ごとの作図・拘束アクションを実行する。
- **離散行動空間（13 行動）**：
  - `0: add_free_point`, `1: add_segment`, `2: add_point_on_line`, `3: add_circle`, `4: add_point_on_circle`, `5: add_parallel_line`, `6: add_perpendicular_line`, `7: add_intersection`, `8: add_probes`（角・長さ記号の付与）, `9: add_equality_constraint`, `10: add_parallel_constraint`, `11: add_perpendicular_constraint`, `12: finish_and_discover`
- **観測特徴ベクトル（16 次元）**：自由点数・束縛点数・直線数・円数・角数・長さ記号数・拘束数・ステップ進行率・直近失敗フラグ・連結度など。
- **終了処理**：`finish_and_discover`（または最大手数到達）時に `discoverInvariantProperties` → `isPropertyCandidateAlreadyEstablished` → 往復目標検証（`extractTheoremGoals` / `evaluateTheoremGoals`）を実行し、有効な `version: 4` 問題 JSON と構造シグネチャ（新規性計算用）を返す。

### 2.3 教師 RL トレーナー＆共進化接続（`tools/teacher_rl.py` ＋ `tools/run_self_learning.py`）
- **モデル**：16 次元観測 → 2 層 MLP（64 ユニット）→ 13 行動のカテゴリカル分布 $\pi_{\text{teacher}}(a_t \mid s_t)$（PyTorch 利用可能時は PyTorch、未導入環境でも動作する NumPy ポリシー勾配フォールバックを内蔵）。
- **新規性スコア**：発見した問題の構造シグネチャ `(propertyKind, pointBucket, lineBucket, circleBucket, constraintBucket)` の出現回数 $c$ に対して $\text{Novelty} = 1 / \sqrt{1 + c}$。
- **共進化ループ**：`tools/run_self_learning.py --problem-generator teacher` を指定すると、各ラウンドで教師 RL が問題バッチを生成 → 生徒が探索・評価 → 生徒の成功率 $p$ を教師へフィードバックして GRPO 更新する。

---

## 3. 段階的実装手順（Step R5-1 〜 R5-3）

| ステップ | 作業内容 | 対象ファイル |
|---|---|---|
| **Step R5-1** | Chromium レス Node 常駐ワーカー実装 ＋ `SakuzuEnv` に `NodeWorkerSakuzuBackend` 追加 ＋ `--backend` 接続 | `tools/node_env_worker.mjs`, `tools/sakuzu_env.py`, `tools/eval_visual_student.py`, `tools/distill_trajectories.py` |
| **Step R5-2** | 教師 RL 用ステップ作図・不変性質発見ワーカー実装 | `tools/teacher_problem_worker.mjs` |
| **Step R5-3** | 教師 RL（PAIRED / GRPO）実装 ＋ `run_self_learning.py` への共進化ループ接続 | `tools/teacher_rl.py`, `tools/run_self_learning.py` |
