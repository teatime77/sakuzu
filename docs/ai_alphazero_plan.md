# sakuzu AI AlphaZero 方式実装計画書（1クリック逆算カリキュラム × 2モード統合探索）

本ドキュメントは、`sakuzu` の非言語・純粋視覚 2 モード証明 AI（通常モード `PureClickGeometryNet` ＋ 定理適用モード `TheoremDetectorNet`）に対して、**AlphaZero 方式の統合探索・協調学習**および**1 クリック単位の逆算カリキュラム（Backplay / Reverse Curriculum）**を導入するための実装計画を定めるものである。

既存の設計・ロードマップとの関係は以下の通りである。

- [ai_architecture_design.md](./ai_architecture_design.md)：2 モード純粋視覚 AI と 512×512 完全マルコフ画面の仕様（変更なし・そのまま前提とする）
- [ai_phase5_roadmap.md](./ai_phase5_roadmap.md)：Phase 5（探索・蒸留・GRPO・自律問題生成）の全体方針（本計画は Phase 5B〜5D を AlphaZero 方式へ深化・統合する実行計画）
- [ai_training_guide.md](./ai_training_guide.md)：ローカル生成＋Colab Pro GPU 学習の運用ガイド

---

## 1. 背景と設計コンセプト

### 1.1 解決したい 3 つの根本課題

1. **証明手順の複数順序・別解問題**
   - 正解の証明手順は 1 通りではない（例：`A→B` と `B→A`、`A→B→C→D` と `C→D→A→B`）。
   - 教師 JSON の 1 本道のみを単峰性ラベルで模倣する方式では、数学的に正しい別順序を選んでも不正解扱いとなり、汎化と評価精度の頭打ちを招く。
2. **通常モード AI と定理適用 AI の個別学習によるミスマッチ**
   - 現在は両モデルが独立した教師データと損失で学習されており、「定理 AI が検出したが通常 AI が対応付けを完了できない」「通常盤面で定理 AI が誤発火して証明が止まる」といった連携失敗が学習へフィードバックされない。
3. **長い証明のスパース報酬・コールドスタート問題**
   - 15〜50 クリックを要する未解決定理を 0 手目から探索しても、証明完了報酬（$z = 1$）がほとんど得られず、探索・強化学習の学習信号が立ち上がらない。

### 1.2 本計画の 3 本柱

| 柱 | 概要 | 対応する先行研究 |
|---|---|---|
| **柱 1：1 クリック逆算カリキュラム（Backplay）** | 証明完了の「あと 1 クリック前 → 2 クリック前 → … → $n$ クリック前」から探索を開始し、成功率に応じて 1 クリックずつ手前へ陣地を広げる | Reverse Curriculum Generation (Florensa et al., 2017) / Backplay (Resnick et al., 2018) |
| **柱 2：統合 MCTS ＋ 訪問分布 $\pi_{\text{MCTS}}$ の多峰性蒸留** | 通常クリックと定理適用候補を同一の MCTS 探索木内で競わせ、置換表（状態ハッシュ）で合流を管理し、訪問分布 $\pi_{\text{MCTS}}$ を多峰性ターゲットマップとして蒸留する | AlphaZero (Silver et al., 2017) / HTPS (Lample et al., 2022) / df-pn |
| **柱 3：勝敗連動による 2 モード協調学習（段階的統合）** | まず 2 モデル分離のまま探索の勝敗結果を両 AI へ同時還流し（合成事前学習の利点と忘却耐性を保護）、十分なデータ循環後に共有バックボーン 3 ヘッド統合モデルを検討する | Expert Iteration / AlphaProof / DeepSeek-Prover |

### 1.3 なぜ「1 手＝1 クリック」単位の逆算が成立するのか

`sakuzu` の 512×512 統合画面（[ai_architecture_design.md](./ai_architecture_design.md) 3.3 節）は、以下の 3 層で **1 クリックごとの操作途中状態を完全に視覚化（完全マルコフ化）** している。

1. **選択中ツールアイコンの緑枠表示**
2. **キャンバス上の選択済み図形ハイライト（および合同・相似・比例式の非言語順序マーク）**
3. **画面下ステータスバーの進行スロット図（現在のツール種別と進行位置）**

そのため、1 操作ブロック（例：ツール選択 → 理由選択 → 1 点目 → 2 点目の計 4 クリック、三角形合同の計 7 クリック、定理適用のアイコン＋対応付け列）の途中から再開しても、**単一の 6ch 画像 `[curr, goal]` だけで次の 1 クリックが一意に定まる**。

結果として、ブロック単位より **1 クリック単位** で遡る方が：
- 重い操作（合同 7 クリック、定理適用数クリック）でも「最後の 1 クリック」から確実に成功体験を立ち上げられる。
- 価値関数 $V(s)$ が動的計画法（価値反復）のように 1 ステップずつゴール側から手前へ滑らかに伝播する。
- 操作列をブロック分割する複雑さを避け、展開済み AI クリック列のインデックス指定だけで単純かつ厳密に途中局面を再現できる。

---

## 2. 既存実装の棚卸しと拡張ポイント

`sakuzu` には Phase 5 向けの主要部品が既に実装されている。これらを最大限再利用し、不足分のみを最小限の差分で追加する。

| コンポーネント | 現状（実装済み） | AlphaZero 方式での追加・拡張内容 |
|---|---|---|
| [app/automation_bridge.ts](../app/automation_bridge.ts) | `initAiProofSession`, `executeAiClick`, `replayAiSessionActions`, `submitTheoremCandidates`, `computeAiTargetMapForOp`, `evaluateTheoremGoals` | 複数ターゲット合成用 API（必要時）、定理適用途中状態を含む `AiSessionReplayAction[]` の完全リプレイ整合確認 |
| [tools/generate_dataset.py](../tools/generate_dataset.py) | 証明 JSON を AI クリック列へ展開して `workspace_samples.json` / `theorem_detections.json` を出力 | 展開済み AI クリック列（`replay_actions.json`：座標・定理候補投入を含む完全再現トレース）の同時書き出し（または専用トレース生成モード） |
| [tools/eval_visual_student.py](../tools/eval_visual_student.py) | Greedy / Beam / MCTS / Rollout、状態ハッシュ重複排除、`--auto-theorem-detect`、並列ワーカー | **① 残り $n$ クリック局面からの開始（Backplay）**、**② MCTS ルート訪問分布 $\pi_{\text{MCTS}}$ の保存**、**③ 定理候補の探索木分岐＋定理成否ログ出力**、**④ 置換表（状態評価キャッシュ）** |
| [tools/distill_trajectories.py](../tools/distill_trajectories.py) | `clean`（2 段階剪定）/ `recovery`（DAgger）/ `failed_value` の蒸留 | **① $\pi_{\text{MCTS}}$ からの多峰性ターゲットマップ生成**、**② 定理 AI 向けの探索正例（`theorem_detections.json`）＋探索ハードネガティブ（`theorem_hard_negatives.json`）抽出** |
| [tools/train_visual_student.py](../tools/train_visual_student.py) | `PureClickGeometryNet`（Policy + Value 2 ヘッド）、`--extra-dataset-dir` 統合学習 | 多峰性 $\pi_{\text{MCTS}}$ ターゲットマップは既存 2D 空間クロスエントロピー損失でそのまま学習可能。必要に応じソフトラベル重み・Value 損失重みの調整のみ |
| [tools/train_theorem_detector.py](../tools/train_theorem_detector.py) | CenterNet-OBB、合成データ＋実データ＋通常盤面ハードネガティブ学習 | 探索由来の定理正例・誤発火ハードネガティブ（`distilled_theorem/`）を追加読み込みする CLI オプション |
| [tools/train_grpo.py](../tools/train_grpo.py) | 128×128 空間上の厳密 KL 正則化付き GRPO | Backplay 開始局面からのロールアウトグループをそのまま学習可能（開始手数メタ情報の集計ログ追加のみ） |
| [tools/run_curriculum_loop.py](../tools/run_curriculum_loop.py) | 自律問題生成＋探索＋蒸留＋ホールドアウト監視＋Colab バンドル作成 | **問題別 $n_i$（残りクリック数）適応カリキュラム管理**を統合、または専用オーケストレータ `tools/run_alphazero_backplay.py` を新設 |

---

## 3. アーキテクチャ設計

### 3.1 2 段階のモデル統合戦略（忘却防止を優先）

`PureClickGeometryNet` と `TheoremDetectorNet` は同一入力（`[curr, goal] 6ch @ 512×512`）を持つため、最終的には単一ネットワークへ統合可能だが、**初期から強制的に単一バックボーン化すると「39 定理テンプレート合成データによる通常 UI クリック能力の破壊」および「稀な定理の忘却」のリスクが高い**。

そのため、本計画では **2 段階の移行戦略** を採る。

1. **フェーズ I（AZ-1〜AZ-4：2 モデル分離 × 統合 MCTS × 協調フィードバック）** ★主軸
   - ネットワーク重みは `PureClickGeometryNet`（Click Policy + Value）と `TheoremDetectorNet`（Theorem OBB Policy）を分離維持する。
   - **探索木（MCTS）と勝敗フィードバックループを 1 本に統合**する。
   - 合成データ事前学習による全 39 定理のカバレッジを守りながら、探索の成功・失敗を通じて 2 つの AI を協調進化させる。
2. **フェーズ II（AZ-5：共有バックボーン 3 ヘッド統合 `UnifiedAlphaZeroNet`）** ※将来オプション
   - Phase 5D の自律問題生成により、全定理を含む大量の実問題・成功軌跡が継続的に供給される段階へ到達した後に検討する。
   - 1 回の順伝播で `Click Policy (128×128)`・`Theorem OBB (64×64)`・`Value (scalar)` を同時出力し、MCTS 推論速度を約 2 倍に引き上げる。

### 3.2 統合探索木（MCTS）の行動空間と探索設計

ある盤面状態 $s = (\text{curr}, \text{goal})$ における MCTS の子ノード（行動 $a \in \mathcal{A}(s)$）を統一的に扱う。

```mermaid
flowchart TD
    S["盤面 s = (curr, goal)<br/>Value Head で V(s) を評価"] --> C1["Click(u1, v1)<br/>通常クリック Top-1"]
    S --> C2["Click(u2, v2)<br/>通常クリック Top-2"]
    S --> CK["Click(uK, vK)<br/>通常クリック Top-K"]
    S --> TH["Click(定理適用アイコン)"]
    TH --> T1["ApplyTheorem(k1, OBB1)<br/>検出候補 Top-1"]
    TH --> T2["ApplyTheorem(k2, OBB2)<br/>検出候補 Top-2"]
    TH --> TM["ApplyTheorem(kM, OBBM)<br/>検出候補 Top-M"]
    T1 --> M1["対応付けクリック列<br/>(通常AIのClick)"]
```

- **選択規則（PUCT）**：
  $$a^* = \arg\max_a \left( Q(s, a) + c_{\text{puct}} \cdot P(s, a) \cdot \frac{\sqrt{\sum_b N(s, b)}}{1 + N(s, a)} \right)$$
  - 通常クリックの事前確率 $P(s, a)$ は `PureClickGeometryNet` の空間確率（Top-$K$ ピーク上で正規化）。
  - 定理候補分岐の事前確率 $P(s, a)$ は `TheoremDetectorNet` の検出スコア（Top-$M$ 候補上で正規化）。
- **合流検出（置換表 / Transposition Table）**：
  - 盤面の幾何状態（図形・関係・現在ツール・選択済みスロット）の正規化ハッシュ $h(s)$ をキーとし、別順序（`A→B` と `B→A`）で同一状態へ到達した場合に、すでに計算済みの `PureClickGeometryNet` 出力（Policy / Value）を再利用する。
  - 無変化クリック（$h(s') = h(s)$）や同一経路上のサイクルは即座に枝刈りする。
- **終端評価と報酬 $z$**：
  - 証明完了（`goalEvaluation.completed === true`）：$z = 1.0$（最短化ボーナスを加える場合は $1.0 - \alpha \cdot \text{steps} / \text{max\_steps}$）
  - 規定手数超過／手詰まり：$z = 0.0$（必要に応じて探索の途中評価にのみ部分目標達成率を弱く補助参照するが、蒸留用の Value 教師信号は完了ベースを主とする）

### 3.3 MCTS 訪問分布 $\pi_{\text{MCTS}}$ による多峰性ターゲットマップ蒸留

従来の蒸留（[distill_trajectories.py](../tools/distill_trajectories.py)）は「最終的に成功した 1 本の軌跡」から単一ターゲットを抽出する。AlphaZero 方式ではこれに加えて、**MCTS で探索した各ステップの訪問分布**から多峰性ターゲットマップを生成する。

- ルート盤面 $s$ で展開された候補クリック群 $\{(u_j, v_j, N_j)\}_{j=1}^K$（ただし有効遷移かつ価値 $Q_j$ が一定以上の候補）から、訪問確率を算出する：
  $$\pi_j = \frac{N_j^{1/\tau}}{\sum_m N_m^{1/\tau}}$$
  （温度 $\tau$：序盤探索・多様性重視は $\tau = 1.0$、収束フェーズは $\tau \to 0.3$）
- 各候補 $(u_j, v_j)$ に対応する `AiClickTarget`（ボタン・図形）に対し、重み $\pi_j$ 付きで 128×128 距離場ガウスマップを合成・正規化して保存する：
  $$T(x, y) = \frac{1}{Z} \sum_{j=1}^K \pi_j \cdot \frac{\exp\left(-d(x, y; \text{target}_j)^2 / (2\sigma^2)\right)}{Z_j}$$
- これにより、**`A` を先にしても `B` を先にしても解けた盤面では、1 枚のターゲットマップ上に `A` と `B` の両方の山が訪問比率に応じて描かれる**。既存の `train_visual_student.py` の 2D 空間クロスエントロピー損失をそのまま用いて多峰性方策を学習できる。

### 3.4 1 クリック逆算カリキュラム（Backplay）の仕組み

#### 1) 教師 JSON の「展開済みクリックトレース」化
任意の教師 JSON（`public/drawings` および `public/exercises`）を一度リプレイし、証明フェーズ（`theoremStartIndex` 以降）の全操作を **1 クリック単位の再生可能行動列** $\mathbf{a} = [a_0, a_1, \dots, a_{L-1}]$ へ展開してキャッシュする（`backplay_traces/<rel_path>.json`）。

各要素 $a_t$ は既存の `AiSessionReplayAction` 互換とし、以下の 2 種のみで構成する：
- `{"kind": "click", "u": 0.42, "v": 0.61}`（ツール選択・理由選択・図形クリック・定理アイコン・対応付けクリック）
- `{"kind": "submit_theorem", "candidates": [...]}`（定理アイコン直後に自動で続く候補投入。クリック数カウント上は直前の `theorem_icon` クリックと一体の原子遷移として扱う）

#### 2) 残り $n$ クリック局面からの開始
総クリック長 $L$ の問題に対し、残りクリック数 $n \in \{1, 2, \dots, L\}$ を指定した場合：
1. `initAiProofSession(drawingData)` で仮定盤面（ステップ 0）を初期化する。
2. 先頭 $L - n$ クリック分の行動列 $[a_0, \dots, a_{L-n-1}]$ を `replayAiSessionActions` で高速再生する。
3. その直後の盤面 $s_{L-n}$ をスタート地点とし、**最大許容手数 `max_steps = max(n + margin, ceil(1.5 * n))`**（例：$n=1$ なら最大 3〜4 クリック、誤クリックからのリカバリ余地込み）で AI による MCTS または GRPO ロールアウトを実行する。
4. 証明完了（`evaluateTheoremGoals().completed === true`）に到達すれば成功（$z = 1$）。教師トレースと違う順序・別手順でゴールしても完全正解とする。

#### 3) 問題ごとの適応カリキュラム ＋ 累積混合（忘却防止）
全問題を一律に $n=1 \to 2 \to 3$ と進めるのではなく、問題 $i$ ごとに現在のフロンティア $n_i$ を `backplay_state.json` で管理する。

- **初期値**：既解決問題（フル証明できている問題）は $n_i = L_i$、未解決問題は $n_i = 1$ から開始。
- **出題時のサンプリング（累積混合）**：
  - ラウンドごとに各問題から複数エピソードを実行する際、**70% は現在のフロンティア $n_i$**、**30% は復習用の過去範囲 $[1, n_i - 1]$（およびランダム相似変換バリアント）** から抽出する。
  - これにより、$n_i$ が大きくなっても終盤の勝ち切り能力を忘れず、逆に $n_i$ が小さい段階で既解決問題の序盤作図能力を忘却することも防ぐ。
- **昇格・降格ルール**：
  - 問題 $i$ のフロンティア $n_i$ における探索成功率（またはロールアウト成功率）が **$\ge 80\%$** なら $n_i \leftarrow \min(L_i, n_i + \Delta)$（基本 $\Delta = 1$、$n_i$ が大きく成功率 100% 連続時は $\Delta = 2$ も許容）。
  - 成功率が **$< 20\%$** が 2 ラウンド連続したら $n_i \leftarrow \max(1, n_i - 1)$ へ戻して安定化する。
- **完了条件**：$n_i = L_i$（0 手目からのフル証明）で安定成功したら、その問題は「完全攻略済み」となり、以降はその問題の幾何変換バリアントや **Phase 5D の自動生成未知問題** へリソースを移す。

---

## 4. 段階的実装ロードマップ（Step AZ-1 〜 AZ-5）

既存機能を壊さず、各ステップ単体で効果検証できるよう 5 段階に分けて実装する。

### Step AZ-1：1 クリック展開トレース生成 ＆ Backplay 開始基盤

**目的**：任意の定理・演習 JSON について「残り $n$ クリック局面」を 100% 再現し、そこから `eval_visual_student.py` の探索・ロールアウトを開始できるようにする。

- **新規・変更ファイル**
  1. `tools/build_backplay_traces.py`（新規）：
     - `public/drawings` / `public/exercises`（および相似変換済み JSON）を Playwright で 1 回リプレイし、`AiSessionReplayAction[]` 形式の 1 クリック展開トレース（`backplay_traces/<rel>/trace.json`）を生成・検証する。
     - 各トレースについて「全行動リプレイ後に `completed === true`」「末尾 1 クリック前で `completed === false`」を自動検証し、整合しない問題（仮定時点で既に成立等）を除外リストへ記録する。
  2. [tools/eval_visual_student.py](../tools/eval_visual_student.py)（拡張）：
     - `--backplay-trace-dir <dir>` および `--remaining-clicks <n>`（または問題別 $n_i$ を指定する `--backplay-plan <json>`）を追加。
     - `initAiProofSession` 直後に先頭 $L - n$ クリックを `replayAiSessionActions` で進めてから、既存の `greedy` / `beam` / `mcts` / `rollout` を実行できるようにする。
     - 出力 `eval_result.json` / `rollout_group.json` に `backplay: {total_clicks, start_click_idx, remaining_clicks}` メタ情報を記録する。

- **検証基準（完了条件）**
  - 全対象問題で `trace.json` が生成でき、全件で「$L-1$ クリック時点は未完了、$L$ クリック時点で完了」が確認できること。
  - `--remaining-clicks 1` で `eval_visual_student.py` を走らせ、未解決定理でも残り 1 クリックから高確率に証明完了することをライブ確認できること。

---

### Step AZ-2：統合 MCTS の強化（訪問分布 $\pi_{\text{MCTS}}$・定理分岐・置換表）

**目的**：現在の `eval_one_mcts` を AlphaZero 型の「通常手＋定理適用統合 MCTS」へ拡張し、多峰性訪問分布と定理成否ログを出力する。

- **変更ファイル**
  1. [tools/eval_visual_student.py](../tools/eval_visual_student.py)：
     - **置換表（状態ハッシュキャッシュ）**：盤面状態ハッシュ $h(s)$ ごとに `PureClickGeometryNet` の推論結果（Top-$K$ 候補と $V(s)$）および `TheoremDetectorNet` の検出結果をキャッシュし、`A→B` と `B→A` の合流時の再推論コストを削減する。
     - **定理候補の MCTS 分岐統合**：定理適用アイコン展開時に Top-$M$ 個（既定 $M = 3$）の定理候補を子ノードとして独立分岐させ、各候補の対応付け成功／失敗を探索木内で比較する。
     - **ルート訪問分布の記録**：各選択ステップで `{candidates: [{u, v, visits, q_value, prior}, ...], temperature}` を `mcts_policy_trace` として `eval_result.json` へ保存する。
     - **定理探索イベントの記録**：探索中に試行された定理候補ごとに `{step, curr_image, goal_image, detection, applied, led_to_proof}` を `theorem_search_events` として記録する。

- **検証基準（完了条件）**
  - 同一シミュレーション回数で、置換表ありの方がノード展開数・処理速度が向上すること。
  - 独立手順を持つ定理（例：`外心の存在.json`）で、MCTS 訪問分布に複数の有効候補が記録されること。

---

### Step AZ-3：AlphaZero 蒸留パイプライン（多峰性 $\pi_{\text{MCTS}}$ ＋ 定理 AI 協調還流）

**目的**：探索結果から「通常 AI（多峰性 Policy + Value）」と「定理 AI（探索正例 + 探索ハードネガティブ）」の両方の学習データを自動生成し、協調学習ループを閉じる。

- **変更ファイル**
  1. [tools/distill_trajectories.py](../tools/distill_trajectories.py)：
     - **多峰性 $\pi_{\text{MCTS}}$ 蒸留モード（`--use-mcts-policy`）**：`mcts_policy_trace` の訪問比率 $\pi_j$ に基づき、複数 `AiClickTarget` の重み付き距離場ガウスマップを合成して `target_maps/step_xxxx.f16z` へ出力する。
     - **定理 AI 協調データ抽出（`--export-theorem-feedback <dir>`）**：
       - 証明完了軌跡に実際に寄与した定理適用（`applied == true` かつ剪定後も残存）を **新規実正例（`theorem_detections.json`）** として書き出す。
       - 探索中に発火したのに `applied == false` または証明失敗・剪定で不要となった盤面を **探索由来ハードネガティブ（`theorem_hard_negatives.json`）** として書き出す。
  2. [tools/train_theorem_detector.py](../tools/train_theorem_detector.py)：
     - `--extra-real-dataset-dir`（探索由来正例）および `--extra-hard-neg-dir`（探索由来誤発火負例）とそれぞれのサンプリング比率オプションを追加する。
     - 合成データ（全 39 定理テンプレート）のサンプリング下限（例：最低 50% 以上）を保持し、稀な定理の忘却を防ぐ。

- **検証基準（完了条件）**
  - 生成された多峰性ターゲットマップを可視化し、独立手順が複数ある盤面で複数ピークが正しく立っていること。
  - 探索由来ハードネガティブを加えて `train_theorem_detector.py` を再学習し、誤発火率（`val_neg_fp`）が低下しつつ検出リコールを維持できること。

---

### Step AZ-4：1 クリック適応 Backplay × AlphaZero 反復オーケストレータ

**目的**：`n = 1 → 2 → 3 → ... → L` の適応カリキュラム管理、探索（MCTS / Rollout）、蒸留、GRPO 更新、ホールドアウト監視を 1 本の反復ループとして回せるようにする。

- **新規・変更ファイル**
  1. `tools/run_alphazero_backplay.py`（新規、既存 [tools/run_curriculum_loop.py](../tools/run_curriculum_loop.py) の設計パターンを踏襲）：
     - `backplay_state.json` に全対象問題の `{problem_id, total_clicks, current_n, history, solved_full}` を永続化。
     - 1 ラウンドの処理フロー：
       1. 現在の `current_n` と復習枠（累積混合 $[1, n_i-1]$）から今ラウンドの実行計画 `backplay_plan.json` を作成。
       2. `eval_visual_student.py`（`--search-mode mcts` または `--search-mode rollout`）を並列ワーカー実行。
       3. `distill_trajectories.py` で通常 AI 用（`clean` / `mcts_policy` / `recovery` / `failed_value`）と定理 AI 用（正例＋探索ハードネガティブ）を抽出・累積プールへ統合。
       4. 固定ホールドアウト集合でのフル証明評価を実行し、退行がないことを監視。
       5. 問題ごとの成功率に基づき `current_n` を昇格／維持／降格し `backplay_state.json` を更新。
       6. Colab Pro 再学習用バンドル作成（`PureClickGeometryNet` の蒸留＋KL 付き GRPO、`TheoremDetectorNet` の協調微調整）。
  2. [tools/colab_prepare.sh](../tools/colab_prepare.sh) / [tools/colab_train.ipynb](../tools/colab_train.ipynb)：
     - Backplay 蒸留プール・GRPO ロールアウト・定理フィードバックを 1 バンドルで Colab Pro へ送り、両モデルを更新して戻せるオプションを追加。

- **検証基準（完了条件）**
  - `--dry-run` で状態遷移・計画生成・コマンド組み立てが確認できること。
  - 3〜5 ラウンドの Backplay 循環により、初期時点で未解決だった定理の `current_n` が順調に増加し、フル証明成功数（`eval_runs` での `proved / 39` およびホールドアウト演習問題の成功率）がベースラインを上回ること。

---

### Step AZ-5（将来オプション）：共有バックボーン 3 ヘッド統合（`UnifiedAlphaZeroNet`）

**着手条件**：Step AZ-4 により既存定理・演習の大部分が解けるようになり、かつ Phase 5D の自律問題生成（[tools/generate_self_problems.mjs](../tools/generate_self_problems.mjs)）で全 39 定理を十分カバーする大量の実データ循環が確立された後に着手する。

- **モデル構造**
  - 共有エンコーダ（`6ch @ 512×512` → `256ch @ 16×16` + 2D Self-Attention）
  - `Head 1`：Click Policy デコーダ（`128×128` 空間ロジット）
  - `Head 2`：Theorem OBB デコーダ（`64×64` の `cls / wh / off / angle / flip`）
  - `Head 3`：Value Head（GAP → MLP → Sigmoid）
- **重み移行とマルチタスク学習**
  - 初期重みは `PureClickGeometryNet` のエンコーダ＋Click/Value ヘッドを引き継ぎ、`Theorem OBB` ヘッドをまず固定エンコーダ上でウォームアップした後に、合成データバッチと実証明 AlphaZero バッチを交互（または勾配累積で同時）に更新する。

---

## 5. 反復サイクル全体の実行フロー（ローカル × Colab Pro）

```mermaid
flowchart LR
    T["教師JSON群<br/>drawings + exercises<br/>(+ Phase 5D 自律問題)"] --> TR["AZ-1: 1クリック展開<br/>backplay_traces/"]
    TR --> PLAN["AZ-4: 適応カリキュラム計画<br/>各問題の残り n_i クリック<br/>(70% フロンティア + 30% 復習)"]
    PLAN --> SEARCH["AZ-2: 統合 MCTS / Rollout<br/>(ローカル並列 Playwright)<br/>置換表 + 定理分岐"]
    SEARCH --> DISTILL["AZ-3: 協調蒸留<br/>・多峰性 π_MCTS + Value<br/>・定理 正例 / 探索HN"]
    DISTILL --> TRAIN["Colab Pro GPU 学習<br/>・PureClick: 蒸留 + KL-GRPO<br/>・TheoremDet: 合成 + 探索FB"]
    TRAIN --> EVAL["固定ホールドアウト評価<br/>退行監視 & n_i 昇格判定"]
    EVAL -.->|"次ラウンドへ (n_i -> n_i + 1)"| PLAN
```

---

## 6. 主要リスクと対策

| リスク | 発生メカニズム | 対策 |
|---|---|---|
| **終盤偏りによる序盤スキル忘却** | $n$ が小さい初期ラウンドで推論ツール操作ばかり学習し、補助線・作図能力が低下する | ① **累積混合**（既解決問題のフル軌跡＋模倣データのリプレイを常時混合）、② **KL 正則化**（[train_grpo.py](../tools/train_grpo.py) の $\beta \, D_{\mathrm{KL}}(\pi_\theta \| \pi_{\text{ref}})$）、③ ホールドアウト評価で退行検知時に学習率・混合比を自動抑制 |
| **定理 AI の希少定理忘却** | 探索で頻出する少数定理（錯角・同位角等）のフィードバックばかりで更新すると、他定理の検出性能が落ちる | `train_theorem_detector.py` の各エポックで **39 定理テンプレート合成データを最低 50% 以上維持**し、探索フィードバックは上限比率（20〜30%）で混合する |
| **1 クリック途中状態からの過剰依存（トレース追従バイアス）** | 教師トレース通りの途中盤面からしか学習しないと、自力で少し違う手順を踏んだ後に弱くなる | ① Backplay 中も **残り $n$ クリック内で見つけた別解・リカバリ手順**をすべて蒸留、② $n_i = L_i$ 到達後は相似変換バリアントと Phase 5D 自動生成問題へ移行 |
| **MCTS × Playwright の計算コスト** | 1 シミュレーションごとにリプレイが発生し、手数が長いと時間がかかる | ① 初期は $n$ が小さいため 1 エピソードが極短（1〜5 クリック）で高速、② **置換表による推論キャッシュ**、③ 並列ワーカー（`--workers 4〜6`）活用、④ 大量収集は軽量な `rollout`（GRPO）、難問突破は `mcts` と使い分ける |
| **定理適用途中状態のリプレイ整合** | 定理候補投入（`submitTheoremCandidates`）を挟む位置でちょうど $L - n$ が切れると境界が不自然になる | `theorem_icon` クリックと直後の `submit_theorem` を一体の 1 ステップとして扱い、対応付け画面へ遷移した直後を明確な境界にする |

---

## 7. 評価指標（KPI）とマイルストーン

各ラウンドで以下を自動集計し、改善と非退行を定量確認する。

1. **Backplay 進捗指標**
   - 平均進行率 $\frac{1}{M}\sum_i (n_i / L_i)$（0% → 100% への推移）
   - フル攻略達成問題数（$n_i = L_i$ かつ成功率 $\ge 80\%$）
2. **フル証明性能（0 手目からの完全自律評価）**
   - 全 39 定理（`--auto-theorem-detect`）の Greedy 成功数・MCTS 成功数
   - **固定ホールドアウト演習問題**（学習・Backplay に一切使わない問題群）の証明成功率
3. **2 モード連携品質**
   - 定理 AI の誤発火率（`val_neg_fp` および探索中の不要発火回数 / エピソード）
   - 定理適用アイコン押下後の **対応付け完了率**（定理 AI と通常 AI の噛み合わせ指標）
4. **多様性・効率性**
   - 発見された別解・短縮証明の件数および平均証明クリック数の推移

### 推奨着手順序（最短で成果を出すスケジュール）

1. **まず Step AZ-1 を実装・検証**：未解決定理の $n = 1, 2, 3$ クリック局面を再現し、現在のチェックポイントで「何クリック手前までなら自力で勝ち切れるか」を全問題で可視化する（これ自体が現状モデルの弱点診断になる）。
2. **次に Step AZ-3 の定理フィードバック＋Step AZ-4 の最小 Backplay ループを接続**：まずは既存の `rollout`（GRPO）＋ `clean/recovery` 蒸留で 1 クリック Backplay を数ラウンド回し、未解決定理が段階的に攻略できることを実証する。
3. **続いて Step AZ-2（統合 MCTS・置換表・$\pi_{\text{MCTS}}$ 多峰性蒸留）を投入**：複数順序の多峰性学習と難問探索を本格化する。
4. **最後に Phase 5D 自律問題生成と合流し、必要に応じて Step AZ-5（単一ネット統合）を検討**する。
