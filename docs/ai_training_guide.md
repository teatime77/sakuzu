# sakuzu AI 学習スクリプト・Colab 学習ノートブック解説

本ドキュメントは、`sakuzu` の非言語・純粋視覚AIを学習するための以下の3ファイル（および補助シェルスクリプト）の仕組み・設計意図・使い方を解説する。

- [tools/train_theorem_detector.py](../tools/train_theorem_detector.py)：定理適用モードAI（`TheoremDetectorNet`）のテンプレート出力・合成＋実データ学習・デコード
- [tools/train_visual_student.py](../tools/train_visual_student.py)：通常モードAI（`PureClickGeometryNet`）の3軸ヒントカリキュラム学習
- [tools/colab_train.ipynb](../tools/colab_train.ipynb)：Google Colab Pro（VS Code Colab 拡張 / ブラウザ版）での統合学習ノートブック

AI の全体設計や画面レイアウト仕様については [ai_architecture_design.md](./ai_architecture_design.md) を参照のこと。

---

## 1. 全体の学習・評価パイプライン

データ生成とライブ評価は Playwright でローカルの `sakuzu` アプリを操作する必要があり、重いニューラルネット学習は Colab Pro GPU（L4 / A100）で実行する分業構成となっている。

```mermaid
flowchart LR
    A["ローカル: tools/colab_prepare.sh<br/>テンプレート出力 + 実データ生成"] --> B["tmp/colab_bundle.tar<br/>(コード + テンプレート + 実データ)"]
    B --> C["Google Drive<br/>MyDrive/sakuzu/colab_bundle.tar"]
    C --> D["Colab Pro: tools/colab_train.ipynb<br/>SSD(/content)へ展開して高速学習"]
    D --> E["Google Drive<br/>checkpoints/theorem_detector/<br/>checkpoints/pure_click/"]
    E --> F["ローカル: tools/colab_eval.sh<br/>2モード自律ライブ評価"]
```

### 関連ファイル一覧

| ファイル | 役割 |
|---|---|
| [tools/train_theorem_detector.py](../tools/train_theorem_detector.py) | 定理テンプレート出力・任意回転/反転対応の定理検出器学習・NMSデコード |
| [tools/train_visual_student.py](../tools/train_visual_student.py) | 純粋クリック空間ヒートマップ予測器の学習（3軸ヒントカリキュラム付き） |
| [tools/colab_train.ipynb](../tools/colab_train.ipynb) | VS Code / Colab Pro 上で2モデルを自動チューニング学習・可視化するノートブック |
| [tools/colab_prepare.sh](../tools/colab_prepare.sh) | ローカルでテンプレート出力・データ生成・`tmp/colab_bundle.tar` 梱包を一括実行 |
| [tools/colab_eval.sh](../tools/colab_eval.sh) | 学習済み `best.pt` を使ってローカルで2モード自律ライブ評価を実行 |

---

## 2. `tools/train_theorem_detector.py` 解説（定理適用モードAI）

現在の作図画面 `curr` と目標画面 `goal` を重ねた `6ch × 512×512` 画像から、「どの定理を、どの位置・大きさ・回転角・反転向きで適用できそうか」を検出する **CenterNet-OBB 型アンカーフリー物体検出器（`TheoremDetectorNet`）** の学習スクリプトである。

### 2.1 実行モード

1. **テンプレート一括出力（`--export-templates`）**
   - ローカルで `npm run dev` を起動した状態で Playwright 経由で `window.__sakuzuAutomation.captureTheoremTemplate()` を呼び出し、`public/drawings/` 配下の全定理について以下を `theorem_templates/` へ書き出す。
     - `th_XXX_hyp.png`：仮定時点（`theoremStartIndex`）の `256×256` PNG
     - `th_XXX_goal.png`：仮定（青）＋主張（赤）の `256×256` PNG
     - `catalog.json`：定理ID・相対パス・正規化外接サイズ（`box_width_norm`, `box_height_norm`）の一覧
2. **データ確認（`--dry-run`）**
   - PyTorch を使わずに `catalog.json` の定理数と `real_dataset_dir` 内の実データ OBB 件数のみを表示する。
3. **学習（既定モード）**
   - 合成データと任意の実データ（`theorem_detections.json`）を混合して `TheoremDetectorNet` を学習し、`best.pt` / `last.pt` / `history.json` を保存する。

### 2.2 オンザフライ合成データと実データ混合

実データ（`generate_dataset.py --ai-workspace` が出力する `theorem_detections.json`）だけでは回転・反転・配置バリエーションが不足するため、`TheoremDetectorDataset` が学習中に毎エポック新しい合成シーンを生成する。

- **背景模擬**：`512×512` の統合画面（上部ツールバー帯 `0..64px`・メインキャンバス `64..448px`・下部ステータスバー帯 `448..512px`）を再現し、ランダムな直線・円・点を背景ノイズとして描画する（`draw_background_noise_pil`）。
- **定理テンプレート重畳（`synthesize_detection_sample`）**：
  - 1〜2個の定理テンプレートを選び、白背景を透過化したうえで、ランダムなスケール・回転角（`-180°〜180°`）・反転を適用し、`curr` へ仮定テンプレート、`goal` へ目標テンプレートを合成する。
- **Goal Dropout（目標依存と目標非依存の両立）**：
  - `50%`：定理の目標テンプレートをそのまま `goal` に配置（直接ゴール一致型）
  - `25%`：`goal` にも背景ノイズ図形を重ねる（多段証明の途中ステップ模擬）
  - `25%`：`goal` を全面黒（ゼロ埋め）にする（目標情報が乏しい場合でも `curr` の幾何構造だけで適用可能な定理を検出できるようにする）
- **実データ混合（`--real-mix-ratio`、既定 `0.25`）**：
  - `--real-dataset-dir` を指定すると、指定確率で `theorem_detections.json` の実データサンプルを混ぜて学習し、合成と実画面のドメインギャップを埋める。
- **ハードネガティブ学習（`--hard-neg-ratio`、既定 `0.25`、Phase 5A）**：
  - `--real-dataset-dir` 配下の `workspace_samples.json` から、定理適用ではない通常盤面（`mode == "normal"` かつ `theorem_icon` / 定理対応付けステップ・`theorem_detections.json` 記載画像を除外）を負例（全クラス目標 `0`）として混合する。
  - 元問題グループ単位で `train` / `val`（85% / 15%）に分割し、検証時には通常の合成正例 200 サンプルに加えて、未見の通常盤面に対する偽陽性率 `val_neg_fp`（閾値 `--fp-threshold`、既定 `0.35`）・最大予測確率平均 `val_neg_max_p`・1盤面あたり負例損失 `val_neg_loss` を計測する。`best.pt` は `val_loss + 0.5 * val_neg_loss` 最小で選抜される。

### 2.3 2次元直交群 $O(2)$ の標準化（`canonicalize_o2_transform`）

2次元の回転＋反転では、**「上下反転＋角度 $\theta$」と「左右反転トグル＋角度 $\theta + 180^\circ$」がピクセル単位で完全に同一の画像**になる。

- 仮に4通りの反転クラス（`none / flipH / flipV / flipH+flipV`）と $[-180^\circ, 180^\circ)$ をそのまま教師ラベルにすると、同一画像に対して2通りの矛盾した正解ラベルが存在することになり、検証時に角度誤差が約 $90^\circ$・反転精度が $50\%$ 付近で頭打ちになる。
- これを解消するため、`canonicalize_o2_transform()` で `flip_v=True` のケースを等価な標準形へ一意に正規化している：
  - `flip_v=True` のとき：`flip_h = not flip_h`, `flip_v = False`, `angle_deg = wrap(angle_deg + 180°)`
- これにより、**左右反転・上下反転・任意回転のすべての変換を100%漏れなく表現しつつ、画像から角度と反転向きが一意に定まる**。

### 2.4 ネットワーク構造（`TheoremDetectorNet`）

パラメータ数は `base_ch=32`・39クラス時に約 **8.1M（8,103,281）**。

```text
入力: [curr(3ch), goal(3ch)]  (B, 6, 512, 512)
  ├─ Enc1 (32  @ 512) -> Pool
  ├─ Enc2 (64  @ 256) -> Pool
  ├─ Enc3 (128 @ 128) -> Pool
  ├─ Enc4 (192 @ 64)  -> Pool
  ├─ Enc5 (256 @ 32)  -> Pool
  ├─ Bottleneck (256 @ 16) + 2層 SpatialAttentionBlock (8-head, 2D SinCos PE)
  ├─ Up5 + Skip(Enc5) -> Dec5 (192 @ 32)
  └─ Up4 + Skip(Enc4) -> Dec4 (192 @ 64)
        ├─ cls_head   -> (B, num_classes, 64, 64)  # 中心ヒートマップ (初期バイアス -2.19)
        ├─ wh_head    -> (B, 2, 64, 64)            # sigmoid: 正規化幅・高さ (w_norm, h_norm)
        ├─ off_head   -> (B, 2, 64, 64)            # tanh*0.5: サブピクセル中心オフセット
        ├─ angle_head -> (B, 2, 64, 64)            # L2正規化 (sin θ, cos θ)
        └─ flip_head  -> (B, 4, 64, 64)            # 反転クラス logits
```

- 正規化層には疎な白背景線画・小バッチでも安定する **GroupNorm** を採用。
- 角度予測は `360°` 境界の不連続を避けるため単位ベクトル $(\sin\theta, \cos\theta)$ として出力し、推論時に `atan2(sin, cos)` で角度へ復元する。

### 2.5 損失関数

各ヘッドの損失は数値安定性のためすべて FP32 で計算し、以下の重み付き和で最適化する：

$$\mathcal{L} = \mathcal{L}_{\text{cls}} + 2.0\,\mathcal{L}_{\text{wh}} + 1.0\,\mathcal{L}_{\text{off}} + 1.5\,\mathcal{L}_{\text{ang}} + 1.0\,\mathcal{L}_{\text{flip}}$$

- $\mathcal{L}_{\text{cls}}$：CenterNet 標準の Modified Focal Loss（$\alpha=2, \beta=4$）
- $\mathcal{L}_{\text{wh}}, \mathcal{L}_{\text{off}}$：正例グリッド点のみを対象とした Smooth L1 損失
- $\mathcal{L}_{\text{ang}}$：正例点における余弦距離 $1 - (\hat{u}\cdot u)$
- $\mathcal{L}_{\text{flip}}$：正例点におけるクロスエントロピー損失

### 2.6 推論デコード（`decode_theorem_detections`）

[eval_visual_student.py](../tools/eval_visual_student.py) から呼び出される推論関数。

1. `sigmoid(cls_logits)` に対して `3×3` MaxPool による高速 NMS を適用し、局所最大かつ `score >= score_threshold`（既定 `0.35`）のピークを抽出する。
2. スコア降順に最大 `top_k` 件（既定 `10` 件）を取り出し、`off_pred`・`wh_pred`・`angle_pred`・`flip_logits` を参照して `cx_norm, cy_norm, w_norm, h_norm, angle_deg, flip_h, flip_v, score` の辞書リストを返す。

### 2.7 主な CLI オプションとチェックポイント

| オプション | 既定値 | 説明 |
|---|---|---|
| `--export-templates` | `False` | Playwright 経由で全定理テンプレートPNGを出力して終了 |
| `--template-dir` | `theorem_templates` | テンプレートディレクトリ |
| `--real-dataset-dir` | `None` | 実データ（`generate_dataset.py --ai-workspace` 出力先、複数指定可） |
| `--real-mix-ratio` | `0.25` | 実データ正例の混合比率 |
| `--hard-neg-ratio` | `0.25` | 通常盤面ハードネガティブ負例の混合比率（`0` で無効化） |
| `--val-neg-samples` | `120` | 検証用ハードネガティブ評価の最大サンプル数 |
| `--fp-threshold` | `0.35` | 検証用偽陽性率（`val_neg_fp`）の判定スコア閾値 |
| `--output-dir` | `checkpoints/theorem_detector` | `best.pt` / `last.pt` / `history.json` 出力先 |
| `--epochs` | `40` | エポック数 |
| `--samples-per-epoch` | `1600` | 1エポックあたり学習サンプル数 |
| `--val-samples` | `200` | 検証サンプル数 |
| `--batch-size` / `--grad-accum` | `8` / `2` | マイクロバッチサイズ・勾配蓄積回数 |
| `--amp` | `auto` | 混合精度モード（`auto / bf16 / fp16 / off`） |
| `--resume` | `None` | 途中再開するチェックポイント（`last.pt` 等） |

保存される `.pt` には `arch`, `model_state`, `optimizer_state`, `scheduler_state`, `scaler_state`, `best_val_loss`, `theorem_files`, `img_size`, `grid_size`, `base_ch`, `epoch` が含まれる。

---

## 3. `tools/train_visual_student.py` 解説（通常モードAI）

現在の統合画面 `curr` と目標画面 `goal` の `6ch × 512×512` のみを入力とし、次にクリックすべき位置の **単一2次元空間ヒートマップ（`128×128`）** だけを予測する純粋視覚ネットワーク（`PureClickGeometryNet`）の学習スクリプトである。

### 3.1 データ読み込みとグループ分割

- `collect_workspace_samples()`：`dataset_workspace` 配下の全 `workspace_samples.json` を走査し、`curr_XXXX.png`、`goal_XXXX.png`、`target_maps/step_XXXX.f16z`（zlib 圧縮された IEEE 754 float16 の `128×128` 距離場確率マップ）、およびヒント描画用の `targets` メタ情報を収集する。
- `split_by_group()`：データ拡張サフィックス（`__aug01` 等）を除いた元定理名単位で `train` / `val` に分割（既定 `--val-ratio 0.15`）し、同一問題のデータリークを防ぐ。

### 3.2 3軸ヒントカリキュラム（`compute_hint_curriculum` / `render_uniform_hints_pil`）

最初からヒントなしで正確なクリック位置を学ばせるのは難しいため、学習進行度 $p \in [0, 1]$ に応じて以下の3軸を同時に変化させ、最終的にヒントなしで自律操作できるよう遷移させる。

| ステージ | 進行度 $p$ | ヒントサイズ倍率 (`size_scale`) | 不透明度 (`alpha`) | ヒント除去確率 (`drop_prob`) |
|---|---|---|---|---|
| **Stage 1（導入）** | $0.00 \to 0.20$ | `1.0x` 固定 | `0.55 → 0.45` | `0.10` 固定（約90%付与） |
| **Stage 2（拡大・減衰）** | $0.20 \to 0.45$ | `1.0x → 3.0x` | `0.45 → 0.20` | `0.10 → 0.60` |
| **Stage 3（完全離脱）** | $0.45 \to 0.65$ | `3.0x → 5.0x` | `0.20 → 0.00` | `0.60 → 1.00` |
| **Stage 4（ヒントなし仕上げ）** | $0.65 \to 1.00$ | `5.0x` 固定 | `0.00` 固定 | `1.00` 固定（残り35%を完全ヒントなしで学習） |

- **入力ヒントと損失ターゲットの分離**：
  - 入力画像上の黄色ヒント（`#facc15`）は、バイナリマスクから**一様色フラット塗り**として重畳する（`render_uniform_hints_pil`）。グラデーションを付けないことで「一番濃いピクセルを探す」ショートカット学習を防ぐ。
  - 対象図形種別ごとに形状を忠実に描画する（`button` / `point`：円、`segment` / `ray` / `line`：カプセル、`circle`：円環、`angle_arc`：円弧帯）。
  - 一方、**損失関数の教師データ**には `sakuzu` が距離場から厳密計算した滑らかな確率分布（`.f16z`）を常に使用する。
- **検証セット（`val`）は常にヒントなし**：
  - `val_ds = PureClickDataset(val_samples, apply_hints=False)` とし、常にヒントなしで評価する。
  - `best.pt` の選抜は、Stage 4（ヒントなし仕上げ：`progress >= 0.65` または `--no-hints`）に入った後に、実運用と直結する**ヒントなし検証命中率（`val_hit`）最大**（同率時は `val_loss` 最小）を基準に選ぶ（Stage 1〜3 の間は暫定的に `val_loss` 最小で更新し、Stage 4 到達時に `val_hit` 基準へ切り替える）。
  - また学習側で実際にヒントが描画された割合を `train_hint_frac`（ログ表記 `actual=...`）として毎エポック記録し、カリキュラムが正しく減衰していることを監視できる。

### 3.3 ネットワーク構造（`PureClickGeometryNet`）

パラメータ数は `base_ch=32` 時に約 **7.2M（7,174,657）**。

```text
入力: [curr(3ch), goal(3ch)]  (B, 6, 512, 512)
  ├─ Enc1 (32  @ 512) -> Pool
  ├─ Enc2 (64  @ 256) -> Pool
  ├─ Enc3 (128 @ 128) -> Pool
  ├─ Enc4 (192 @ 64)  -> Pool
  ├─ Enc5 (256 @ 32)  -> Pool
  ├─ Bottleneck (256 @ 16) + 2層 SpatialAttentionBlock (8-head, 2D SinCos PE)
  ├─ Up5 + Skip(Enc5) -> Dec5 (192 @ 32)
  ├─ Up4 + Skip(Enc4) -> Dec4 (128 @ 64)
  └─ Up3 + Skip(Enc3) -> Dec3 (128 @ 128)
        └─ heatmap_head -> (B, 128, 128)  # 空間クリック logits
```

- `TheoremDetectorNet` より1段高い `128×128`（`4px` 格子）までデコードすることで、小さな点・角記号・ツールアイコン（`32×32px` = `8×8` グリッド）を精密にクリックできる。
- ボトルネックの 2D Self-Attention により、上部ツールバー・メインキャンバス・下部ステータスバー、さらには定理対応付け時の左右2分割領域間の大域的な対応関係を捉える。

### 3.4 損失関数と評価指標

- **損失関数（2D 空間クロスエントロピー）**：
  - `logits`（FP32）を `128×128 = 16,384` 次元に平坦化して `log_softmax` を取り、正規化済み距離場ターゲットマップ $T$ とのクロスエントロピー $-\sum_{i} T_i \log p_i$ を最小化する。
  - 許容領域が点ではなく線分・円周・ボタン矩形である場合も、領域全体へ確率質量が分布するため、妥当なクリック位置を柔軟に学習できる。
- **評価指標**：
  - `hit`（`hit_rate`）：予測ピーク位置のターゲットマップ値が、そのサンプルの最大ターゲット強度の `25%` 以上なら命中とみなす命中率。
  - `err`（`click_err`）：予測ピークと正解ピーク間の正規化ユークリッド距離（0〜$\sqrt{2}$）。

### 3.5 主な CLI オプションとチェックポイント

| オプション | 既定値 | 説明 |
|---|---|---|
| `--dataset-dir` | `dataset_workspace` | `generate_dataset.py --ai-workspace` 出力先 |
| `--output-dir` | `checkpoints/pure_click` | `best.pt` / `last.pt` / `history.json` 出力先 |
| `--img-size` | `512` | 入力解像度（出力ヒートマップは `img_size // 4`） |
| `--epochs` | `40` | エポック数（Colab ノートブックでは `60` を既定） |
| `--batch-size` / `--grad-accum` | `8` / `2` | マイクロバッチサイズ・勾配蓄積回数 |
| `--val-ratio` | `0.15` | 検証用に割り当てる元定理グループの割合 |
| `--no-hints` | `False` | カリキュラムを使わず最初からヒントなしで学習 |
| `--visual-aug-prob` | `0.5` | 学習時の軽微な線幅・コントラスト・ノイズ摂動の適用確率（`0` で無効化、検証時は常に無効） |
| `--amp` | `auto` | 混合精度モード（`auto / bf16 / fp16 / off`） |
| `--resume` | `None` | 途中再開するチェックポイント（`last.pt` 等） |
| `--dry-run` | `False` | データ件数・操作内訳・カリキュラム値のみ確認 |

---

## 4. 両学習スクリプト共通の高速化・安定化機構

1. **自動混合精度学習（`--amp auto`）**
   - CUDA デバイスの Compute Capability を自動判定して最適な精度を選ぶ：
     - **CC ≥ 8.0（Colab Pro L4 / A100 等）**：`bfloat16`（オーバーフローしにくく GradScaler 不要）
     - **7.0 ≤ CC < 8.0（Colab T4 等）**：`float16` ＋ `torch.amp.GradScaler`
     - **CC < 7.0（ローカル GTX 1070 等の Pascal 世代）または CPU**：`FP32`
   - いずれの場合も、数値安定性が重要な損失計算（`log_softmax`・Focal Loss・`acos`）は明示的に `.float()`（FP32）で評価する。
2. **マルチワーカー共有メモリ設計（`persistent_workers=True` + `share_memory_()`）**
   - PyTorch の `DataLoader(..., persistent_workers=True)` ではワーカープロセスが初回に複製されるため、通常の Python 属性（`self.epoch` や `self.progress`）をメインプロセスから更新してもワーカーへ反映されない。
   - 両スクリプトでは `torch.zeros(1).share_memory_()` を用いた共有メモリテンソルで `epoch` / `progress` を保持し、ワーカー再生成オーバーヘッドをゼロに抑えつつ毎エポック確実に状態が反映される設計としている。
3. **毎エポック永続化と `--resume` 再開**
   - 毎エポック終了時に `last.pt`（および最良更新時に `best.pt`）と `history.json` を書き出し、標準出力も `flush=True` する。
   - `--resume last.pt` を渡すと、`model_state`・`optimizer_state`・`scheduler_state`・`scaler_state`・`best_val_loss`・`epoch`・`history.json` を復元し、次のエポックからシームレスに再開できる。

---

## 5. `tools/colab_train.ipynb` 解説（Colab Pro / VS Code ノートブック）

VS Code の公式 **Google Colab 拡張機能（`Google.colab`）**（またはブラウザ版 Colab）から Colab Pro GPU ランタイムへ接続し、2モデルの学習と結果可視化を一貫実行するためのノートブックである。

### 5.1 セル構成

| セル | タイトル | 処理内容 |
|---|---|---|
| **Markdown** | 概要・事前準備 | ローカルバンドル作成・Drive 配置先・カーネル選択手順の案内 |
| **Cell 1** | 設定 ＆ GPU 自動チューニング | Drive/作業パス・学習 ON/OFF・エポック数・`RESUME` 等の設定定義と、接続 GPU の VRAM / CPU コア数に応じたバッチサイズ・ワーカー数自動決定 |
| **Cell 2** | Drive マウント ＆ SSD 展開 | `google.colab.drive.mount` を実行し、`MyDrive/sakuzu/colab_bundle.tar` を Colab の高速ローカル SSD（`/content/sakuzu_work`）へコピー＆展開（サイズ＋更新時刻が一致すれば再展開をスキップ）。直後に両スクリプトの `--dry-run` で件数・整合性を検証 |
| **Cell 3** | 定理適用モードAI 学習 | `RUN_DETECTOR=True` のとき `train_theorem_detector.py` をリアルタイム標準出力ストリーミングで実行し、`MyDrive/sakuzu/checkpoints/theorem_detector/` へ保存 |
| **Cell 4** | 通常モードAI 学習 | `RUN_PURE_CLICK=True` のとき `train_visual_student.py` を実行し、`MyDrive/sakuzu/checkpoints/pure_click/` へ保存 |
| **Cell 5** | 学習曲線可視化 ＆ 確認 | Drive 上の2つの `history.json` から 2×2 グラフ（検出器 Loss / 角度誤差＆反転精度、通常AI Loss / Hit Rate）を描画し、保存済み `.pt` 一覧とファイルサイズを表示 |

### 5.2 GPU 自動チューニング表（Cell 1）

| 検出 VRAM | 代表 GPU | `BATCH_SIZE` | `GRAD_ACCUM` | 実効バッチ | `NUM_WORKERS` | AMP (`auto`) |
|---|---|---:|---:|---:|---:|---|
| 35 GB 以上 | A100 (40/80GB) | 16 | 1 | 16 | `min(6, cpu-2)` | `bfloat16` |
| 20〜35 GB | L4 (24GB) | 12 | 2 | 24 | `min(6, cpu-2)` | `bfloat16` |
| 20 GB 未満 | T4 (16GB) | 8 | 2 | 16 | `min(6, cpu-2)` | `float16` |

### 5.3 なぜ「SSD へ展開 ＋ 保存先だけ Drive」なのか

- **読み込みを `/content/sakuzu_work` に置く理由**：Google Drive マウント（FUSE）上で数千枚の小さな PNG / `.f16z` をランダムアクセスすると I/O が極端に遅くなり GPU が遊んでしまう。無圧縮 `tar` で1ファイル転送して `/content/` のローカル SSD へ展開することで、I/O ボトルネックを解消している。
- **保存先（`--output-dir`）だけ Drive にする理由**：Colab のローカルディスクはセッション切断時に消えるが、チェックポイント（約 80〜95 MB）と `history.json` の書き出しは1エポック1回のみなので Drive 直接保存でも遅くならず、万一途中切断しても成果物が確実に残る。

### 5.4 標準運用ワークフロー（ローカル ⇔ Colab Pro）

1. **ローカルでバンドル生成**
   ```bash
   # 既定で各定理5パターンの幾何拡張（回転・スケール・平行移動＋定理対応付け順序の逆順拡張）付き（計6倍）
   ./tools/colab_prepare.sh
   # 拡張なしで元39定理のみ生成したい場合:
   ./tools/colab_prepare.sh --variants 0
   # スクリプトだけ修正して再梱包したい場合（数秒）:
   ./tools/colab_prepare.sh --skip-generate
   ```
   → `tmp/colab_bundle.tar` が生成される（`tools/train_*.py`、`theorem_templates/`、`dataset_workspace/` を同梱）。
2. **Google Drive へ配置**
   - `tmp/colab_bundle.tar` を **`マイドライブ/sakuzu/colab_bundle.tar`** にアップロードする。
3. **VS Code で学習実行**
   - [tools/colab_train.ipynb](../tools/colab_train.ipynb) を開き、セル実行（▶）→ `Colab` → `New Colab Server` → GPU（L4 / A100）を選択して全セル実行する。
   - 新規学習時は `RESUME = False`、途中切断から再開するときのみ `RESUME = True` にする。
   - 完了後、コンピューティングユニット節約のため Colab セッションを切断する。
4. **ローカルへ回収＆ライブ評価**
   - `マイドライブ/sakuzu/checkpoints/` の `pure_click/best.pt` と `theorem_detector/best.pt` をローカルの `checkpoints/` 配下へ配置し、以下を実行する：
   ```bash
   ./tools/colab_eval.sh public/drawings/01_直線と角/平行線の錯角は等しい.json --headed --speed 1.0
   ```

---

## 6. 学習ログの見方とトラブルシューティング

### 正常に学習できているかのチェックポイント

- **`TheoremDetectorNet`**:
  - `train_loss` と `val_loss` がともに減少していること（例：`val_loss` 6.5 → 1.2 前後）。
  - `val_ang_deg` が初期の ~90° から 30° 前後以下へ低下し、`val_flip_acc` が Epoch 15〜20 以降に 0.7〜0.8 超へ伸びること（対頂角・二等辺三角形など左右対称な定理を含むため 1.0 には達しない）。
  - 最終エポックでも `val_loss` が下がり続けている場合は、`DETECTOR_EPOCHS` を 60〜80 へ伸ばすとさらに精度向上が見込める。
- **`PureClickGeometryNet`**:
  - ログの `actual=...` が、序盤（進行度 0〜20%）は ~0.90、中盤（20〜65%）で `0.90 → 0.00` へ減衰し、終盤（65〜100%）は `0.00` 固定でヒントなし仕上げに入っていること。
  - `val(no-hint) loss` の低下と `val(no-hint) hit` の上昇を確認すること。

### よくあるトラブルと対処

| 症状 | 原因と対処 |
|---|---|
| 再学習を回したのに 0 エポックで即終了する | `RESUME = True` のまま前回の最終エポック済み `last.pt` を読み込んでいる。新規学習時は Cell 1 で `RESUME = False` にする |
| `train_loss` だけ極端に下がり `val_loss` が悪化する | 過学習。通常モードAIで顕著な場合は、元データ件数（39定理・約740ステップ）の不足が主因のため、幾何データ拡張やエポック数・`lr` 調整を検討する |
| ローカル（GTX 1070 8GB）で CUDA OOM が出る | `--batch-size 4 --grad-accum 4 --num-workers 2` を指定する（実効バッチサイズは 16 のまま VRAM 使用量を半減できる） |
| VS Code 右上に `Select Kernel` が出ない | Microsoft の `Jupyter` 拡張（`ms-toolsai.jupyter`）を有効化し、セル左の ▶ ボタンを押すか `Ctrl+Shift+P` → `Notebook: Select Notebook Kernel` を実行する |
