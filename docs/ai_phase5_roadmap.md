# sakuzu AI Phase 5 作業方針（探索・強化学習・自律問題生成ロードマップ）

本ドキュメントは、Phase 1〜4 で構築した非言語・純粋視覚 2 モード証明AI（通常モード `PureClickGeometryNet` ＋ 定理適用モード `TheoremDetectorNet`）を次の段階へ引き上げる **Phase 5（強化学習・探索・自己問題生成）** の設計・作業方針を定めるものである。

既存のアーキテクチャ・学習パイプライン・演習問題DSL仕様については以下を参照のこと。

- [ai_architecture_design.md](./ai_architecture_design.md)：2モード純粋視覚AIの全体設計（Phase 1〜4）
- [ai_training_guide.md](./ai_training_guide.md)：学習スクリプト・Colab Pro 運用ガイド
- [exercise_generation_prompt.md](./exercise_generation_prompt.md)：高水準DSLによる演習問題拡充仕様

---

## 1. 現在地（Phase 4 完了時点 ＋ 演習問題基盤）

- **ベースライン成績（`eval_runs/colab_two_mode_last_v3`・全39定理 `--auto-theorem-detect`）**：
  - 証明成功：**`11 / 39`**
  - 作図進行：**`33 / 39`（84.6%）**
- **Phase 4 後に完了済みの土台整備**：
  - `public/drawings` 主要定理の純粋仮定化と、`plane/ts`（マッチング・定理適用・目標抽出・推論規則）の強化
  - 演習問題DSLコンパイラ（[tools/compile_exercise_dsl.mjs](../tools/compile_exercise_dsl.mjs)）の構築と `public/exercises/` の学習パイプライン統合（[augment_drawings.py](../tools/augment_drawings.py) / [generate_dataset.py](../tools/generate_dataset.py) / [train_theorem_detector.py](../tools/train_theorem_detector.py) / [colab_prepare.sh](../tools/colab_prepare.sh)）
  - [train_visual_student.py](../tools/train_visual_student.py) における Stage 4（ヒントなし仕上げ）突入後の `val_hit` 最大による `best.pt` 選抜

---

## 2. Phase 5 の基本方針

### 2.1 なぜ素の強化学習（PPO 単体）だけでは不十分か

`sakuzu` の通常モードAIは、出力空間が **`128 × 128 = 16,384` ピクセル** と極めて広く、さらに数手〜数十手連続で正確な点・線分・記号・ツールアイコンをクリックして初めて証明完了報酬が得られるスパース報酬問題である。

- ランダム探索ベースの素の強化学習をそのまま適用すると、探索効率が極端に悪く、証明完了サンプルをほとんど得られない。
- 報酬勾配のみで自由更新すると、模倣学習で獲得した精密なクリック分布が崩れる（**破滅的忘却**）リスクが高い。

### 2.2 `sakuzu` が持つ 3 つの強力な武器

一方で、`sakuzu` には他のドメインにない以下の 3 つの強みがある。

1. **厳密な幾何検証器**：[plane/ts/theorem_goal.ts](../plane/ts/theorem_goal.ts) の `extractTheoremGoals` / `evaluateTheoremGoals` により、部分目標の達成度と証明完了を 100% 厳密かつ自動判定できる。
2. **作図を進められる初期方策**：模倣学習済みの `PureClickGeometryNet`（$\pi_{\text{BC}}$）が既に 84.6% の定理で作図を進行でき、クリック候補を数点の空間ピークに絞り込める。
3. **既存の不変性質発見エンジン**：[plane/ts/property_discovery.ts](../plane/ts/property_discovery.ts) の `discoverInvariantProperties` により、任意の作図に対して点の摂動でも崩れない真の幾何的性質（等角・直角・等長・平行・垂直）を自動発見できる。

### 2.3 全体構成（AlphaProof / AlphaGeometry 型 4 段階）

これら 3 つの武器を活かし、**「土台固め → 探索＆蒸留 → KL 正則化 RL → 自律問題生成」** の 4 段階（**Phase 5A → 5B → 5C → 5D**）で段階的に拡張する。

```mermaid
flowchart LR
    A["Phase 5A<br/>土台固め<br/>演習拡充 + 検出器HN + 方策強化"] --> B["Phase 5B<br/>探索＆蒸留<br/>Top-K探索 + Value Head + Expert Iteration"]
    B --> C["Phase 5C<br/>方策最適化<br/>KL付き GRPO / PPO + 並列ロールアウト"]
    C --> D["Phase 5D<br/>自律問題生成<br/>ランダム作図 + 不変性質発見<br/>無限カリキュラムループ"]
    D -.->|"未知問題・新解を還流"| B
```

---

## 3. 各フェーズの詳細作業方針

### Phase 5A：強化学習の土台固め（演習拡充・検出器ハードネガティブ・方策基盤強化）

強化学習に入る前に、`v3` 評価で顕在化した 2 つの明確なボトルネック（**定理検出器の誤発火**と**実データの偏り・不足**）を解消し、初期方策 $\pi_{\text{BC}}$ と検出器の品質を底上げする。

#### 5A-1. 演習問題拡充と学習パイプライン統合（基盤統合済み・データ拡充継続）
- ChatGPT / Codex による高水準DSL演習問題（`tmp/exercises_dsl/`）を [compile_exercise_dsl.mjs](../tools/compile_exercise_dsl.mjs) で検証し、合格問題を `public/exercises/` へ蓄積する。
- 検出器のクラス一覧は `public/drawings/` の **39 定理固定**（`theorem_templates/catalog.json`）のまま、`public/exercises/` 由来の軌跡と `TheoremApply` 実検出データを `dataset_workspace` へ統合して学習する。
- 優先目標：実データ 0 件の重要定理（`円周角の定理`, `平行線と線分の比`, `内角/外角の二等分線と比`, `四角形の内角の和は360度` 等）のカバー率を引き上げる。

#### 5A-2. `TheoremDetectorNet` のハードネガティブ学習（最優先実装）
- **課題**：`正弦定理` や `二等辺三角形の頂角の二等分線` 等で、定理適用すべきでない通常盤面に対して `平行線の錯角は等しい` などが誤発火する。
- **対策**：[train_theorem_detector.py](../tools/train_theorem_detector.py) において、`dataset_workspace` 内の**定理適用ではない通常操作ステップ（`op_kind != "theorem_icon"` の実盤面 `[curr, goal]`）**を**ハードネガティブ負例（全クラス中心ヒートマップ目標 = 0、`pos_mask` = 全 False）**として学習サンプルへ **20〜30%** 混合する。
- **実装上の注意点**：
  - 負例のみで構成されたミニバッチでも `centernet_focal_loss`・回帰損失（`wh`, `off`, `ang`, `flip`）が `NaN` にならず、負例の偽陽性ロジットのみを適切に抑制するよう損失計算とログ集計（`ang_err`, `flip_acc` の分母）を安全化する。
  - CLI オプション（例：`--hard-neg-ratio 0.25`）で混合比率を調整可能とし、`--dry-run` でも利用可能なハードネガティブ件数を表示する。
  - 検証セットにも一定割合のハードネガティブ（または偽陽性率指標 `val_neg_fp`）を設け、誤発火減少を定量確認できるようにする。

#### 5A-3. 通常モードAI（`PureClickGeometryNet`）の拡張強化と再学習
- 既存の 2D 相似変換（回転・拡大縮小・平行移動）＋定理対応付け逆順拡張に加え、学習時の軽微な視覚摂動（コントラスト・線幅近傍の軽微な変動など）を検討・導入する。
  - ※ 左右反転（鏡映）を適用する場合は、反時計回りの角定義・ツールバー固定位置との整合に注意が必要であり、画像・ターゲットマップの幾何整合が保証できる範囲に限定する。
- Stage 4（ヒントなし仕上げ）突入後の `val_hit` 最大基準で `best.pt` を選抜し、Colab Pro で再学習する。

#### Phase 5A の目標・完了基準
- 全39定理ライブ評価（`--auto-theorem-detect`）：`11/39` → **目安 `16〜20 / 39`**
- 通常盤面での定理誤検出（偽陽性発火）の顕著な減少

---

### Phase 5B：探索付き自己対戦 ＆ 成功軌跡蒸留（Expert Iteration / ReST）★最優先・高ROI

強化学習の第一歩として最も安定し、投資対効果（ROI）が高いフェーズ。模倣学習モデルの「1手外すとループする」弱点を、推論時探索と成功軌跡の蒸留によって克服する。

#### 5B-1. Top-$K$ NMS ピーク分岐探索（Beam Search / MCTS）
- `PureClickGeometryNet` の `128 × 128` 空間ヒートマップから NMS 上位 $K$ 個のピーク（例：$K = 4 \sim 6$）を行動候補として抽出する。
- `sakuzu` の状態を巻き戻しながら（操作履歴スナップショット復元または操作列リプレイにより）複数経路を分岐探索する。
- 定理適用アイコン（または `--auto-theorem-detect`）で `TheoremDetectorNet` が提示した上位候補定理の切替も探索の分岐枝として統合する。
- 探索中の状態ハッシュ重複を排除し、無駄なサイクルを枝刈りする。

#### 5B-2. 価値ヘッド（Value Head）の追加（Policy + Value 2 ヘッド構造）
- `PureClickGeometryNet` のボトルネック特徴（`256ch @ 16 × 16`、2D Self-Attention 後）から分岐する軽量な価値ヘッド（Global Average Pooling → MLP → Sigmoid）を追加し、現在盤面から証明完了に到達できる推定確率 $V(\text{curr}, \text{goal}) \in [0, 1]$ を出力する。
- 既存 `PureClickGeometryNet` のチェックポイント（重み）から方策部分をそのまま引き継いで初期化できる互換ロード設計とする。
- Beam Search のノード順位付けや MCTS（PUCT）の葉ノード評価に $V(\text{curr}, \text{goal})$ を用いる。

#### 5B-3. 成功軌跡の自動剪定・蒸留と DAgger 的リカバリ学習
- 探索によって新たに発見された証明成功軌跡（未証明だった定理の初解、および既証明定理の別解）を収集する。
- **軌跡の自動剪定**：最終的な証明完了に寄与しない無駄な操作（無効クリック `miss`、重複図形生成、空振りキャンセル等）を自動除去したクリーン軌跡を生成し、学習データへ追加して再学習（Expert Iteration）する。
- **リカバリ学習（DAgger 的効果）**：探索途中で寄り道した盤面から最終的に証明へ復帰できたステップも教師データに含めることで、「1手外した後に元の軌道へ立て直す力」を通常モードAIへ内在化させる。
- 価値ヘッドは探索時の成功／失敗エピソード結果（および残り手数に応じた割引ラベル）で同時に更新する。

#### Phase 5B の目標・完了基準
- 探索付き評価（Beam / MCTS）で単発グリーディ評価を上回る証明成功数を達成する。
- 発見した新解を蒸留して再学習した結果、**探索なしの単発推論でも**証明成功数・未知問題への耐性が向上していること。

---

### Phase 5C：KL 正則化付き強化学習（GRPO / PPO）による方策最適化

Phase 5B で探索・価値予測・ロールアウト基盤が安定した段階で、証明完了報酬を直接最大化する強化学習へ移行する。

#### 5C-1. アルゴリズム：GRPO（Group Relative Policy Optimization）または KL 付き PPO
- 同一問題（＋ランダム回転・スケール等の幾何変換バリエーション）に対して、現在方策 $\pi_\theta$ から $G$ 本（例：$G = 8$ 本）のロールアウトを Top-$K$ 空間ピーク／温度付きサンプリングで実行する。
- グループ内の獲得報酬を正規化した相対アドバンテージにより方策を更新する（GRPO はベースライン計算が簡潔で価値関数誤差の影響を受けにくい。必要に応じて Phase 5B の Value Head を用いた PPO と比較選定する）。
- **KL 正則化ペナルティ**：模倣学習／Expert Iteration で得た参照方策 $\pi_{\text{ref}}$（初期 $\pi_{\text{BC}}$）との KL 発散 $\beta \, D_{\mathrm{KL}}(\pi_\theta \| \pi_{\text{ref}})$ を目的関数へ必ず加え、精密クリック分布の崩壊（破滅的忘却）を防ぐ。

#### 5C-2. 報酬設計（報酬ハック防止型）
無関係な図形を量産したり、同じ操作を繰り返して中間報酬を稼いだりする「報酬ハック」を防ぐため、以下を採用する。

| 報酬項目 | 設計値（目安） | 設計意図 |
|---|---|---|
| **主報酬（証明完了）** | `+10.0` | `evaluateTheoremGoals().completed === true` 到達時の疎な主報酬 |
| **最短化ボーナス** | `+2.0 × (1 - steps / max_steps)` | 完了時のみ付与。冗長な作図を抑え、簡潔な証明手順を優先させる |
| **ポテンシャル型中間報酬** | `+3.0 × Δ(satisfied / total)` | 部分目標達成率の増分。減った場合は負になるため往復ループで稼げない |
| **ペナルティ** | `-0.05 〜 -0.10` / 回 | 無効クリック（`miss`）・重複図形生成・キャンセル連発を抑制 |

#### 5C-3. 並列ロールアウト実行基盤
- 現在の 1 ブラウザ逐次実行（[eval_visual_student.py](../tools/eval_visual_student.py)）を拡張し、複数ワーカー（ローカルまたは Colab Pro 上の headless Chromium 並列、必要に応じて Node ヘッドレス側での軽量探索との併用）でロールアウト軌跡を収集する。
- **オフライン／準オンライン循環パイプライン**：ローカルまたは並列ワーカーでロールアウト収集 → 軌跡バッチを保存／転送 → Colab Pro GPU で GRPO / PPO バッチ更新 → 新チェックポイントで再ロールアウト、の反復サイクルを回す。

#### Phase 5C の目標・完了基準
- KL 制約下でクリック精度を損なうことなく、Phase 5B 時点より平均証明手数が短縮し、証明成功率がさらに向上すること。

---

### Phase 5D：自律問題生成（仮定・主張の自己生成による無限カリキュラム）

「AI が仮定と主張を自分で考え、39 定理のデータ数の壁を根本から突破する」最終フェーズ。

#### 5D-1. ランダム作図 ＋ 不変性質発見による自動出題
1. **仮定の自動生成**：自由点・線分・直線・平行線・垂線・円・交点・中点・角・長さ記号等の基本作図手順をランダムかつ幾何的に妥当な制約下で生成する（作図の多様性と数値的縮退回避のフィルタ付き）。
2. **真の主張候補の抽出**：[plane/ts/property_discovery.ts](../plane/ts/property_discovery.ts) の `discoverInvariantProperties` を実行し、自由点の微小摂動に対して常に成り立つ幾何性質（`equal_angle` / `right_angle` / `equal_length` / `parallel` / `perpendicular`）を抽出する。
3. **非自明性フィルタ**：
   - `assumptions` 終了時点で `sakuzu` の自動推論により既に成立済みの自明な性質は除外する。
   - 残った非自明な性質から主張図形群（`theoremConclusionShapeIds`）と `goalSet`、および仮定（青）＋主張（赤）の `goal` チャネル画像を自動生成し、**数千問規模の未知証明問題**を量産する。

#### 5D-2. カリキュラム自己成長ループ
- 短い作図・短い証明（2〜8手）の自動生成問題から開始し、Phase 5B（探索＋Expert Iteration）および Phase 5C（KL 付き GRPO）を回して自力で解けた問題の軌跡を学習データへ還流する。
- モデルの解決能力が上がるにつれ、仮定の図形数・補助線の深さ・定理連鎖数を段階的に引き上げる自動カリキュラムを構成する。
- 検証用ホールドアウト問題（学習に一切使わない定理・演習問題）での証明成功率を継続監視し、真の幾何汎化性能を評価する。

---

## 4. 推奨実装順序と影響ファイル一覧

いきなり Phase 5C（RL）へ飛ばず、以下の順序で 1 ステップずつ定量的改善を確認しながら進める。

| 項目 | フェーズ | 主な作業内容 | 主な対象ファイル | ステータス |
|---|---|---|---|---|
| **5A-1** | **5A** | `public/exercises/` の学習パイプライン統合・演習問題拡充 | `tools/augment_drawings.py`, `tools/generate_dataset.py`, `tools/train_theorem_detector.py`, `tools/colab_prepare.sh`, `tools/compile_exercise_dsl.mjs` | 統合完了・問題拡充中 |
| **5A-2** | **5A** | `TheoremDetectorNet` ハードネガティブ学習の実装・再学習 | `tools/train_theorem_detector.py`, `tools/colab_train.ipynb` | 実装完了・Colab再学習待ち |
| **5A-3** | **5A** | `PureClickGeometryNet` 視覚拡張強化・新 `best.pt` 再学習・39定理再評価 | `tools/train_visual_student.py`, `tools/colab_train.ipynb`, `tools/colab_prepare.sh`, `tools/colab_eval.sh` | 実装完了・Colab再学習＆評価待ち |
| **5B-1** | **5B** | Top-$K$ NMS ピーク分岐探索（Beam Search / 状態巻き戻しAPI）実装 | `app/ai_session.ts`, `app/automation_bridge.ts`, `tools/eval_visual_student.py` | 実装完了・ビルド＆評価待ち |
| **5B-2** | **5B** | Value Head 追加（Policy + Value 2ヘッド構造・互換ロード・Beam/MCTS 評価統合） | `tools/train_visual_student.py`, `tools/eval_visual_student.py`, `tools/colab_train.ipynb` | 実装完了・Colab再学習＆評価待ち |
| **5B-3** | **5B** | 成功軌跡の自動剪定・蒸留・DAgger 的リカバリ学習（Expert Iteration） | `tools/distill_trajectories.py`, `tools/train_visual_student.py`, `tools/eval_visual_student.py`, `tools/colab_prepare.sh`, `tools/colab_train.ipynb` | 実装完了・蒸留＆Expert Iteration 再学習待ち |
| **5C-1 〜 5C-3** | **5C** | 並列ロールアウト基盤 ＋ KL 正則化付き GRPO / PPO 学習実装 | `tools/eval_visual_student.py`, `tools/train_grpo.py`, `tools/colab_prepare.sh`, `tools/colab_train.ipynb` | 実装完了・ロールアウト収集＆Colab学習待ち |
| **5D-1 / 5D-2** | **5D** | ランダム作図 ＋ `discoverInvariantProperties` 自動出題＆自己成長ループ | `plane/ts/property_discovery.ts`, `tools/generate_self_problems.mjs`, `tools/run_curriculum_loop.py` | 実装完了・自己成長ループ実行待ち |

---

## 5. 運用・検証上の原則

1. **ローカル ⇔ Colab Pro の分業維持**：
   - `sakuzu` のビルド・Playwright データ生成・探索ロールアウト・ライブ評価はローカル環境で実行し、重いニューラルネット学習（5A 再学習・5B 蒸留・5C GRPO）は Colab Pro GPU（L4 / A100）で実行する。
2. **純粋視覚・非言語原則の維持**：
   - Phase 5 を通じても、AI モデルへの入力は共通ビューポートの `[curr(3ch), goal(3ch)]` 画像のみとし、定理名・テキスト・`shapeId`・ツール番号の直接入力は行わない。
3. **定量ベンチマークでの退行防止**：
   - 各サブフェーズの完了ごとに、固定ベンチマーク（全39定理 `--auto-theorem-detect` および検証用ホールドアウト演習問題）で成績・誤発火率・平均手数を記録し、改善を確認してから次フェーズへ進む。
