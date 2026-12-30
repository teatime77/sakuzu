# Phase R4 詳細設計書：3ヘッド統合モデル・単一トレーナー・PLR×バンディット自動カリキュラム

作成日: 2026-12-30  
上位設計: [architecture_overhaul_plan.md](./architecture_overhaul_plan.md)（第 5.4 節・第 6.1 節・第 7.3 節・第 8 章）  
前提完了: Phase R1（述語レジストリ・汎用同値類ストア）、Phase R2（公理 10 件 JSON 化・旧 5 推論ファイル削除・全 336 JSON の v4 移行）、Phase R3（`TheoremDag`・`SakuzuEnv`・依存グラフ剪定・統一 PUCT MCTS・旧 11 テンプレート撤廃）

---

## 1. Phase R4 の目的と廃止対象

Phase R4 では、モデルの 2 分割・トレーナーの 3 分割・固定カリキュラムスケジュール 3 種を撤廃し、**1 つの共有バックボーンモデル・1 本のマルチタスクトレーナー・1 本の自動カリキュラム自己学習ループ**へ統合する。

### 廃止・置換するハードコーディングと重複
1. **モデル 2 分割**（`PureClickGeometryNet` ＋ `TheoremDetectorNet`）→ **3 ヘッド共有バックボーン統合モデル `UnifiedAlphaZeroNet`**（`tools/unified_model.py`）
2. **トレーナー 3 分割**（`train_visual_student.py` 1,307 行 ＋ `train_theorem_detector.py` 1,490 行 ＋ `train_grpo.py` 500 行 = 3,297 行）→ **単一マルチタスクトレーナー `tools/train_alphazero.py`**
3. **固定カリキュラム 3 種**
   - `compute_hint_curriculum`（`0.20 / 0.45 / 0.65` の 4 段階固定ヒント減衰）
   - `run_alphazero_backplay.py`（1,051 行）の `update_problem_frontiers`（`promote >= 0.8`, `demote < 0.2`, 70%/30% 固定混合）
   - `run_curriculum_loop.py`（726 行）の `CURRICULUM_STAGES`（`L1_easy 〜 L4_mixed` 固定 4 段階）
   → **PLR（Prioritized Level Replay）× 非定常バンディット（Discounted EXP3）統合ループ `tools/run_self_learning.py`**

---

## 2. 3 ヘッド共有バックボーン統合モデル（`tools/unified_model.py`）

```text
入力: [curr(3ch), goal(3ch)]  6ch @ 512×512
  │
  ▼ 共有エンコーダ（GroupNorm ResConvBlock ピラミッド）
  ├── s1: 256×256 (C)
  ├── s2: 128×128 (2C)  ── skip ──► Head 1: Click Policy (128×128 空間ロジット)
  ├── s3:  64×64  (4C)  ── skip ──► Head 2: Theorem/Axiom OBB (64×64: cls, wh, offset, sincos, flip)
  ├── s4:  32×32  (6C)
  └── s5:  16×16  (8C) ─► 2D Self-Attention (×2) ─┬─► Head 3: Value (GAP → MLP → V(s) ∈ [0,1])
                                                   └─► FPN デコーダ（s5 → 32 → 64 → 128）
```

### 設計ポイント
- **1 回の順伝播で全出力を取得**：`forward(x)` が `{ "policy_logits", "value_logit", "theorem_preds" }` を返し、MCTS 展開時の推論コストを半減する。
- **既存デコーダとの互換**：`theorem_preds` は `decode_theorem_detections` がそのまま消費できるフォーマット（`cls_logits`, `reg_wh`, `reg_offset`, `reg_angle`, `flip_logits`）とする。
- **転移初期化**：`load_unified_checkpoint(model, ckpt)` は新形式（`arch == "UnifiedAlphaZeroNet"`）に加え、旧 `PureClickGeometryNet`（`best.pt`）からのエンコーダ／ポリシー／バリュー部分重み転移ロードにも対応する。
- **`eval_visual_student.py` 統合**：`VisualPolicyRunner` がチェックポイントの `arch` を自動判別し、`UnifiedAlphaZeroNet` なら単一モデル 1 順伝播で Policy＋Value＋Theorem OBB を同時推論する（旧 2 チェックポイント構成も後方互換維持）。

---

## 3. 単一マルチタスクトレーナー（`tools/train_alphazero.py`）

1 つの学習ステップで以下 4 種の損失を統合最適化する：

$$\mathcal{L} = \mathcal{L}_{\text{policy}}(\pi_\theta, \pi_{\text{target}}) + w_v \mathcal{L}_{\text{value}}(V_\theta, z) + w_{\text{th}} \mathcal{L}_{\text{theorem}}(\hat{y}_{\text{obb}}, y_{\text{obb}}) + w_{\text{grpo}} \bigl(\mathcal{L}_{\text{clip}} + \beta \, D_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}})\bigr)$$

- **Policy + Value 損失**：`workspace_samples.json`（基本データセット＋蒸留データセット＋`mcts_policy` 多峰性分布＋`failed_value` 負例）から読み込み。固定ヒント減衰関数は廃止し、明示指定またはカリキュラム側が渡した `hint_strength ∈ {0.0, 0.25, 0.5}` で動的ヒント描画を行う。
- **Theorem/Axiom OBB 損失**：全公理・定理テンプレート（`00_公理/*.json` を含む）からのオンザフライ合成サンプル＋`theorem_feedback/`（正例・ハードネガティブ）を一定比率で混在学習し、希少定理の忘却を防ぐ。
- **KL 正則化 GRPO 損失（任意 `--rollout-dir`）**：参照モデル $\pi_{\text{ref}}$ に対する全 128×128 空間厳密 KL 正則化付きで方策を更新する。

---

## 4. PLR × Discounted EXP3 自動カリキュラム（`tools/run_self_learning.py`）

### 4.1 統一タスク座標 $\tau = (\text{problem\_id},\; n,\; h)$
- $n$：Backplay 残りクリック数（例: `2, 4, 8, 16, full`）
- $h \in \{0.0, 0.25, 0.5\}$：ヒント強度
- 各タスク $\tau$ の統計（直近成功率 $\hat{p}_t(\tau)$、前回成功率 $\hat{p}_{t-1}(\tau)$、平均 Value 誤差 $\bar{e}_V(\tau) = \mathbb{E}[|z - V_\theta(s)|]$、未訪問経過ラウンド数）を `self_learning_state.json` へ永続化する。

### 4.2 PLR 優先度スコア（固定昇降格 `if` 文・固定ヒント減衰の全廃）
$$S(\tau) = w_{\text{val}} \cdot \bar{e}_V(\tau) + w_{\text{lp}} \cdot \bigl|\hat{p}_t(\tau) - \hat{p}_{t-1}(\tau)\bigr| + w_{\text{ent}} \cdot \hat{p}_t(\tau)\bigl(1 - \hat{p}_t(\tau)\bigr)$$
サンプリング分布：
$$P(\tau) = (1 - \rho) \cdot \frac{S(\tau)^{1/\beta_{\text{plr}}}}{\sum_{\tau'} S(\tau')^{1/\beta_{\text{plr}}}} + \rho \cdot P_{\text{staleness}}(\tau)$$

- 未解決のフル証明（$p \approx 0$）より、成功率 50% 付近（$p(1-p)$ 最大）や伸びている課題（$|\Delta p|$ 大）に自動で確率質量が集まり、ヒント離脱（$h \to 0$）と Backplay 後退（$n \to L$）が自然創発する。

### 4.3 メタ制御バンディット（Discounted EXP3）
- 各ラウンド開始時に、以下を束ねたメタ行動腕 $u_t$（バッチ構成比・MCTS 探索予算・学習率スケール・KL $\beta$）を Discounted EXP3 で選択する。
- ラウンド終了後に固定ホールドアウト問題集合を評価し、メタ報酬
  $$R_{\text{meta}} = \Delta \text{SolveRate}_{\text{holdout}} + 0.25 \cdot (-\Delta \text{Brier}_{\text{holdout}})$$
  によって腕の重みを更新する。

---

## 5. 段階的実装手順（Step R4-1 〜 R4-4）

| ステップ | 作業内容 | 対象ファイル |
|---|---|---|
| **Step R4-1** | 3 ヘッド共有バックボーン `UnifiedAlphaZeroNet` 実装（＋旧チェックポイント転移ロード） | `tools/unified_model.py` |
| **Step R4-2** | `eval_visual_student.py` の `VisualPolicyRunner` を `UnifiedAlphaZeroNet` 1 回順伝播対応へ拡張 | `tools/eval_visual_student.py` |
| **Step R4-3** | 単一マルチタスクトレーナー `tools/train_alphazero.py` 実装（Policy + Value + Theorem OBB + KL-GRPO） | `tools/train_alphazero.py` |
| **Step R4-4** | PLR × Discounted EXP3 自動カリキュラム統合ループ `tools/run_self_learning.py` 実装 | `tools/run_self_learning.py` |
