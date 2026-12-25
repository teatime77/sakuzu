# sakuzu プロジェクト概要

本ドキュメントは、`sakuzu` プロジェクトの設計思想・コード構成・これまでの開発履歴・学習済みモデル `best.pt` の経緯と Ubuntu 24 での実行方法・今後の課題をまとめたものである。  
Ubuntu 24 環境の Antigravity への引き継ぎ、およびブラウザ版 Gemini / ChatGPT への技術相談の前提資料として利用できる。

---

## 1. プロジェクトの目的と基本思想（最重要）

* **最終目標**：生徒AIに、**LLM（大規模言語モデル）のような言語的処理ではなく、「図形的直観」によって高度な平面幾何の推論を行わせること**。
* **非言語の原則**：
  * 数式・定理名・図形名（点 $A, B, C$ や `shapeId` の数字バッジなど）のような**言語的・記号的要素はAIの入出力に使わない**。
  * 角度記号（弧・扇形塗り・色分け）や長さ記号（ティック・色分け）のような**幾何的性質そのものを表す視覚マーク**は許容し、純粋な画像（空間情報）から「どこに補助線を引くか・どの図形を選ぶか」を直感させる。
* **`sakuzu` アプリ本体の特徴**：
  * 数式・図形名を使わず、**基本作図＋幾何関係＋定理適用＋疑似数式カード4種（角の和・補角／長さの和／面積の和・2倍／比例式）＋場合分け木**のみで、中学〜高校（数学A・I・II）の主要平面幾何定理を一貫して証明できる Vite + TypeScript 製 Web アプリ。
  * 詳細は [plane_geometry_theorems.md](plane_geometry_theorems.md) および [case_split_spec.md](case_split_spec.md) を参照。

---

## 2. sakuzu の機能詳細（ソースコードなしで分かる全体仕様）

`sakuzu` は単なるお絵かきツールではなく、**「動的幾何作図エンジン」「幾何関係・演繹推論エンジン」「定理マッチング・適用エンジン」「非言語の疑似数式・場合分けエンジン」**を統合した平面幾何証明環境である。

### 2.1 基本作図と動的幾何（ドラッグ再計算）
* **作図できる図形**：
  * **点**：平面上の自由点、直線・線分・円・円弧上に拘束された半自由点。
  * **交点**：2直線の交点、直線と円/円弧の交点、2円/円弧の交点。
  * **線**：2点を通る線分（属性で「直線」「半直線」「逆向き半直線」「線分」を切替可能）、既存の線に平行な直線（指定点を通る）、既存の線に垂直な直線（線上の点を通る）。
  * **円・円弧・多角形**：中心＋通過点の円、中心＋寸法記号を半径とする円、中心＋2端点の円弧、半径参照＋方向の円弧、任意頂点数の多角形、楕円（編集モード）。
  * **記号**：角記号（交わる2直線と向きを指定して反時計回りの角を定義）、寸法記号（線分または2点間の長さを定義）。
* **動的再計算**：作図要素は依存グラフ（`dependencies` と計算順序 `order`）で管理されており、自由点や半自由点をドラッグして動かすと、交点・平行線・垂線・円・角・寸法記号がリアルタイムに自動再計算される。

### 2.2 拘束機能（仮定条件の設定と座標自動調整）
* **対応する拘束**：**等長拘束**・**等角拘束**・**平行拘束**・**垂直拘束**。
* 拘束を設定すると、対応する点の位置が条件を満たすように自動補正され、対象の図形・記号が**仮定色（青色）**と等長・等角マークで表示され、幾何関係ストアへ登録される。

### 2.3 幾何関係ストアと演繹（推論）機能
* 作図環境（`Env`）ごとに幾何関係ストアを持ち、点の所属（線上・円上）、平行、垂直、直角、等角・補角、等長、等積、角の和、長さの和、面積の和、比例関係、合同三角形、相似三角形を管理する（Undo / Redo で関係も巻き戻し可能）。
* **演繹ツール**：
  * **三角形の合同**：3組の辺（SSS）、2組の辺とその間の角（SAS）、1組の辺とその両端の角（ASA）を自動判定して合同を登録。
  * **三角形の相似**：2組の角の等しさから相似を登録。
  * **等長の導出**：等しい半径、同じ円の半径、合同な三角形の対応辺、推移律（同値類）、疑似数式カードの比較。
  * **等角の導出**：合同な三角形の対応角、相似な三角形の対応角、推移律・直角同士の一致、疑似数式カードの比較。
  * **等積の導出**：合同な三角形、底辺共有＋平行線による等積変形、推移律、疑似数式カードの比較。
* 推論で導かれた性質は**証明済み色（赤色）**と対応するマークで視覚化される。

### 2.4 疑似数式カード（数式を使わない代数推論）
* 数式や変数名を使わず、キャンバス左側に**局所図カード**として幾何量（角・長さ・面積・比）の関係を並べて表示・推論できる。
* **8種類のカード**：
  1. 角の和が平角（$\pi$）
  2. 角の和が直角（余角）
  3. 角の和が周角（$2\pi$）
  4. 角の分割和（$a + b = c$）
  5. 長さの分割和（$a + b = c$）
  6. 面積の分割和（$A + B = C$）
  7. 平行四辺形の半分（$2T = P$）
  8. 4線分の比例式（$a : b = c : d$）
* **カード間から自動導出できる推論**：
  * 2枚の和カードの比較による**共通項の消去**（例：$a + c = \pi$ と $b + c = \pi$ から $a = b$ を導く）。
  * **角の2倍・半分ルール**（円周角の定理や内接四角形の対角和などで使用）。
  * **比例式の推移・合成（掛け算と約分）**（チェバの定理・メネラウスの定理などで使用）。
  * **比例 ⇔ 等積変換**（$a : b = c : d \Leftrightarrow ad = bc$ の長方形等積変換。三平方・方べき・トレミーの定理などで使用）。

### 2.5 場合分け機能（木構造＋大小関係による自動棄却）
* 場合分けツールで円または直線を1回クリックすると、その位置に3つの配置ケース（円なら「円周上／内部／外部」、直線なら「直線上／半平面A／半平面B」）を自動生成し、キャンバス右上に**場合分け木（`CaseTree`）**を描画する（入れ子の分岐も可能）。
* 和の疑似数式（$a + b = c$）から「全体 ＞ 部分（$c > a, c > b$）」の大小関係と推移律を自動導出し、既知の等値関係（$x = y$）と矛盾（$x > y$）が起きたケースを**自動棄却（`rejected`）**する。
* 子ノードの証明済み・棄却状態は親ノードへボトムアップ集約され、背理法や文字式を使わずに円周角の定理の逆・方べきの定理の逆などを証明できる。

### 2.6 定理の作成・保存・一覧・結合グラフマッチング・定理適用
* **ファイル保存・読込**：作図や定理はすべて操作列 JSON（`version 3`）としてローカルファイルへ保存・読込でき、階層ツリー形式の「作図一覧」「定理一覧」から呼び出せる。
* **定理の仮定と主張の指定**：
  * 作図の途中で「定理開始」を押すと仮定と証明の境界（`theoremStartIndex`）が記録される。
  * 証明後に「定理完了」を押して主張となる図形・記号をクリック選択すると、`theoremConclusionShapeIds` として保存される。
* **定理の適用と結合グラフマッチング**：
  * 「定理一覧」から任意の既存定理（例：`00_公理/平行線の同位角は等しい.json`）を選択すると、定理側の図形（GA）と作図側の図形（GB）をポップアップで対比表示できる。
  * 内部では GA と GB の**点・直線の結合グラフ（所属関係・方向・角・寸法記号）をバックトラック探索で 1:1 対応付け（部分グラフ同型マッチング）**する（`theorem_matching.ts`）。
  * 対応が確定すると、GA 側の仮定条件が GB 側で満たされているかを確認したうえで、GA の主張（等角・等長・等積・平行・垂直）を証明済み関係として GB へ自動付与し、操作履歴へ `TheoremApplication` として記録する（`theorem_apply.ts`）。

### 2.7 属性編集・操作履歴・再生・多言語音声/字幕
* **属性編集**：選択した図形の線種（直線・半直線・線分）、角記号のマーク（直角・1〜4重弧）、色、線幅、表示/非表示、発話ミュート等を編集できる。
* **操作履歴・Undo/Redo・再生**：すべての作図・推論操作を Undo / Redo でき、図形履歴パネルから任意ステップを起点に「通常再生（ポインター移動アニメーション付き）」「早送り」「停止」ができる。
* **表示補助**：座標軸表示（Axis）、グリッド表示（Grid）、グリッド吸着（Snap to Grid）。
* **12言語対応**：操作・推論ステップの説明を 12 言語の字幕および音声合成で読み上げ可能（言語設定は Cookie へ保存）。

### 2.8 自動化・AI 学習支援機能
* **Playwright 自動化ブリッジ（`window.__sakuzuAutomation`）**：外部スクリプトから作図 JSON の読込、1ステップ再生、単一操作 JSON のライブ実行、図形・関係数サマリーの取得、AI 向け正方形画像＋座標変換ビューポートのキャプチャを実行可能。
* **性質候補の自動発見・不変性検証（`plane/ts/property_discovery.ts`）**：現在の図形から等角・直角・等長・平行・垂直の候補を数値探索し、自由点・半自由点を微小移動させて崩れない性質（偶然の一致でない真の幾何性質）を自動判定する。

---

## 3. リポジトリ構成と主要ファイル

```text
sakuzu/
├── AGENTS.md                       # AIエージェント向け基本規則（作業前に CODING_RULES.md 必読）
├── CODING_RULES.md                 # TypeScript コーディング規約（Doxygen・ブレース・4スペース等）
├── package.json                    # dev / typecheck / check:cycles / build
├── app/
│   ├── main.ts                     # アプリ起動・UI接続・自動化ブリッジ登録
│   ├── drawings.ts                 # 定理・作図ファイルの読込/保存/定理適用UI
│   └── automation_bridge.ts        # Playwright 向け window.__sakuzuAutomation API
├── plane/ts/
│   ├── index.ts                    # アプリ向け公開API（@plane）
│   ├── env.ts                      # 作図状態（Env）管理
│   ├── shape.ts / geometry.ts      # 点・線・円・円弧・多角形・交点・垂線
│   ├── dimension_symbol.ts         # 角度記号（Angle）・長さ記号（LengthSymbol）
│   ├── relations.ts                # 幾何関係ストア（等角・等長・平行・垂直・合同・相似 等）
│   ├── constraint.ts               # 等長・等角・平行・垂直の制約適用
│   ├── theorem_apply.ts            # 定理適用処理
│   ├── case_tree.ts                # 場合分け木
│   ├── property_discovery.ts       # [新規] 性質候補探索・点の微小移動・不変性検証
│   └── ai_render.ts                # [新規] AI向け正方形高コントラスト描画（既定でラベルなし）
├── public/drawings/                # 公理2個＋定理37個＝計39個の version 3 作図JSON
├── tools/
│   ├── check-module-cycles.mjs     # plane/ts の循環依存チェック
│   ├── generate_dataset.py         # Playwright によるステップ実行・画像/レポート生成
│   ├── augment_drawings.py         # 2D相似変換（回転・拡大縮小・平行移動）によるJSON水増し
│   ├── train_visual_student.py     # 非言語・純粋視覚生徒AI（VisualGeometryNet）学習
│   └── eval_visual_student.py      # 学習済み best.pt によるライブ証明テスト＋ヒートマップ可視化
└── docs/
    ├── plane_geometry_theorems.md  # 高校までの平面幾何定理一覧と証明可能性
    ├── case_split_spec.md          # 場合分け仕様
    └── project_overview.md         # 本ドキュメント
```

### 開発時の必須チェック（TypeScript 変更時）
```bash
npm run typecheck
npm run check:cycles
```
※TypeScript の編集時は `CODING_RULES.md`（複数行 Doxygen コメント、単文 `if`/`for` でも `{}` 必須、`else` は改行、4スペースインデント）を必ず遵守すること。

---

## 4. これまでに実装した AI 関連機能

1. **定理データセットと Playwright 自動実行基盤**（`tools/generate_dataset.py` + `app/automation_bridge.ts`）
   * `public/drawings/` の全39定理（公理2＋定理37）をエラー 0・警告 0 で自動再生可能。
   * `window.__sakuzuAutomation` 経由で `loadDrawing`, `stepNext`, `executeOperation`, `captureAiCanvasWithViewport`, `getStateSummary` 等を提供。
2. **AI 向け純粋視覚レンダリング**（`plane/ts/ai_render.ts`）
   * 既存の画面描画（黒板風の濃緑背景）には一切影響を与えず、オフスクリーン Canvas 上に以下を描画する：
     * 図形外接矩形に合わせた**中央自動フィット＋正方形出力**（既定 `672×672`、`--ai-size 256` 指定可）
     * **白背景＋高コントラスト配色**
     * **鋭角の角度記号自動拡大＋半透明扇形塗り＋等角・等長の色分け**
     * **既定で ID バッジ・テキストなし**（`showLabels = false`）
     * 画像上の正規化座標 `(u, v)` と `sakuzu` 作図座標 `(x, y)` を相互変換するための `viewport`（`minX, minY, span, size`）を同時出力。
3. **2次元相似変換によるデータ拡張**（`tools/augment_drawings.py`）
   * 回転（`-180°〜+180°`）・一様拡大縮小・平行移動のみを適用（反時計回りの角度定義を壊す鏡映反転は行わない）。
   * 変換後の全クリック座標が `sakuzu` のキャンバス表示範囲に収まるよう自動フィット。
4. **自己出題・性質発見用の数値不変性検証**（`plane/ts/property_discovery.ts`）
   * 現在の作図から「等角・直角・等長・平行・垂直」の候補を探索（`findPropertyCandidates`）。
   * 自由点・半自由点を微小移動して依存図形を再計算（`perturbMovablePoints`）し、複数試行で崩れない性質だけを残す（`verifyPropertyInvariance` / `discoverInvariantProperties`）。検証後は必ず元の座標へ復元。
   * 将来的に「AI が自分で作図 → 不変な性質を発見 → 自分で証明」する自己学習ループ（AlphaZero 方式）の土台。

---

## 5. `best.pt` が作られた経緯

### 5.1 方針転換の経緯（VLM 路線の中止 → 純粋視覚モデルへ）
当初、Google Colab でマルチモーダル LLM（`Qwen2.5-VL-3B-Instruct` + 4bit QLoRA）と Set-of-Mark（`shapeId` バッジ付き画像＋定理名・操作履歴テキスト）による学習を試行したが、以下の理由からプロジェクトの本来の目的に反すると判断し、**VLM 関連スクリプトとデータはすべて削除**した。
* ベースモデルが LLM であり、図形的直観ではなく言語知識やテキスト履歴のパターンから次トークンを予測してしまう。
* 画像上の `shapeId` バッジも OCR を介した図形名ラベル（言語的要素）として機能してしまう。

これを受け、**言語・LLM・テキスト・ID を一切使わない純粋視覚空間ネットワーク（`VisualGeometryNet`）** へ全面的に切り替えて学習したのが `best.pt` である。

### 5.2 `best.pt` のモデル構成（`tools/train_visual_student.py`）
* **モデル**：`VisualGeometryNet`（軽量な Conv/残差 U-Net、パラメータ数 **4,400,897**）
* **入力（テキストゼロ）**：
  * 直前フレーム画像 + 現在フレーム画像（ID バッジなしの純粋図形 RGB、各 `256×256` → 結合 `6ch × 256 × 256`）
  * 現在選択中のツールボタン番号（離散埋め込み `Embedding`）
* **出力**：
  1. `op_head`：次の操作種別（`tool` / `click` / `enum` / `done` の 4 クラス）
  2. `tool_head`：選択するツール番号（27 クラス）
  3. `heatmap_head`：U-Net デコーダによる **`64×64` の 2D 空間クリック位置確率マップ**（2D ガウシアン分布を教師として学習）
  4. `enum_head`：メニュー選択の離散クラス

### 5.3 `best.pt` の学習データと学習結果
* **データセット**：`public/drawings`（39定理）を `augment_drawings.py --variants 5` で 234 ファイルへ拡張 → `generate_dataset.py --ai-view`（ラベルなし・`ai_viewport` 付き）で生成。
  * 総サンプル数：**13,023**（`train=10,798`, `val=2,225`）※データリーク防止のため、拡張バリエーションを含め**元の定理グループ単位で train / val 分割**。
* **学習条件**：Google Colab GPU（CUDA）、`--epochs 30 --batch-size 32`（`lr=1e-3`, AdamW + CosineAnnealingLR）。
* **主な推移**：
  * Epoch 01：`train_loss=15.5346, op_acc=0.820, click_err=0.3130` | `val_loss=15.1519, op_acc=0.797, click_err=0.2810`
  * Epoch 07：`train_loss=13.4755, op_acc=0.844, click_err=0.2682` | `val_loss=13.8297, op_acc=0.849, click_err=0.2508`
  * Epoch 09：`val_loss=29.5254, op_acc=0.210`（白背景線画での `BatchNorm2d` 統計量ズレによる一過性スパイク。Epoch 10 で `14.7765` に復帰）
  * **Epoch 11（`best.pt` 保存エポック）**：`train_loss=12.8367, op_acc=0.863, click_err=0.2588` | **`val_loss=13.7446, op_acc=0.832, click_err=0.2730`**
  * Epoch 21：`val op_acc` 最高 **`0.863`**（テキスト・ID なしで未知定理の操作種別を 86.3% 予測）
  * Epoch 30：`train_loss=10.9155, op_acc=0.892, click_err=0.1901` | `val_loss=14.9508, op_acc=0.861, click_err=0.2772`

---

## 6. Ubuntu 24 での環境構築と `best.pt` の実行方法

### 6.1 環境構築（Ubuntu 24.04 LTS）

Node.js・Playwright の手順は Ubuntu 24.04 LTS（`x86_64`）全般で共通だが、**PyTorch の導入手順は搭載 GPU のアーキテクチャに依存する**ため、共通手順とハードウェア依存箇所を分けて記載する。

#### (1) Node.js（v22 LTS）とアプリ依存関係の導入（共通）
`package.json` で使用している `vite 7.3.8` は **Node.js 20.19+ または 22.12+** が必須である。Ubuntu 24.04 の標準 `apt` で入る Node.js（v18 系）では動作しないため、`nvm` 経由で Node.js 22 LTS を導入する。

```bash
# 1. 前提パッケージの導入（curl 未導入環境・venv 未導入環境向け）
sudo apt update && sudo apt install -y curl python3-venv

# 2. nvm をインストールしてシェルへ反映
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc

# 3. Node.js 22 LTS を導入し既定に設定
nvm install 22
nvm alias default 22
node -v && npm -v

# 4. プロジェクトの依存パッケージ導入と静的チェック
cd /path/to/sakuzu
npm install
npm run typecheck
npm run check:cycles
```

#### (2) Python 仮想環境と共通パッケージ（Pillow / Playwright）の導入（共通）
Ubuntu 24.04 のシステム Python（Python 3.12）は PEP 668 により直接 `pip install` できないため、プロジェクト配下に `.venv` を作成して導入する。

```bash
cd /path/to/sakuzu
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install pillow playwright
```

#### (3) PyTorch の導入（★ハードウェア構成に依存）

> **現在の開発 PC のハードウェア構成（ハードウェア依存部分）**
> * **OS / アーキテクチャ**：Ubuntu 24.04.5 LTS（`x86_64`）
> * **GPU**：**NVIDIA GeForce GTX 1070**（VRAM 8GB、Pascal アーキテクチャ / Compute Capability **`sm_61`**）
> * **NVIDIA ドライバ**：`580.196.11`（CUDA 13.0 対応ドライバ導入済み）

**A. この PC（GTX 1070 / Pascal `sm_61`）で GPU を使う場合（★ハードウェア依存）：**  
通常の `pip install torch` を実行すると最新の CUDA 12.6 / 12.8+ 向けビルドが入り、**Pascal 世代（`sm_61`）のサポートが打ち切られているため GPU 実行時に `no kernel image is available for execution on the device` エラーになる**。  
GTX 1070 で CUDA を利用するには、`sm_61` カーネルを含む **`cu124` 向けの `torch==2.6.0` を明示指定**して導入する（NVIDIA ドライバ導入済みのため、OS 側への別途 CUDA Toolkit インストールは不要）。

```bash
source .venv/bin/activate
pip install torch==2.6.0 --index-url https://download.pytorch.org/whl/cu124
# torchvision が必要になった場合は同じ cu124 インデックスで追加:
# pip install torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cu124
```

**GTX 1070 での CUDA 動作確認（実際に `sm_61` 上でテンソル演算が通ることを確認）：**
```bash
python -c "import torch; print(torch.__version__, torch.version.cuda, torch.cuda.is_available(), torch.cuda.get_device_name(0)); x = torch.randn(4, 4, device='cuda'); print((x @ x).sum().item())"
```

**B. 別のハードウェア構成へ移行する場合の使い分け：**
* **RTX 20 シリーズ以降（Turing `sm_75` 以上）の NVIDIA GPU 搭載 PC**：`sm_61` の制約がないため、最新の CUDA 対応 PyTorch（`pip install torch` または公式サイト指定の最新 `cu12x` wheel）をそのまま利用できる。
* **NVIDIA GPU 非搭載 PC（CPU のみ）**：`pip install torch --index-url https://download.pytorch.org/whl/cpu` を導入する。`best.pt` は約 440 万パラメータと軽量なため、CPU でも 1 ステップ 0.1 秒未満で推論できる。
* **ARM64（`aarch64`）環境**：上記は `x86_64` 前提のため、ARM64 向けの PyTorch ビルドを選択する必要がある。

#### (4) Playwright 用 Chromium とシステム依存ライブラリの導入（共通）
Ubuntu 24.04 では Chromium 実行に必要な共有ライブラリが不足している場合があるため、`install-deps` もあわせて実行する。

```bash
source .venv/bin/activate
playwright install chromium
sudo .venv/bin/playwright install-deps chromium
```

### 6.2 `best.pt` の配置とライブ証明テスト実行
Colab から持ち帰った `best.pt` を例として `checkpoints/visual_student/best.pt` へ配置する。

**ターミナル1（Vite dev サーバー起動）：**
```bash
npm run dev
```

**ターミナル2（`best.pt` によるライブ推論テスト）：**
```bash
source .venv/bin/activate

# ブラウザを表示して AI の操作を観察する場合（GUI 環境）
python tools/eval_visual_student.py \
    --url http://127.0.0.1:5173/plane/ \
    --drawing "public/drawings/03_相似・線分の比・三平方の定理/平行線と線分の比.json" \
    --checkpoint "checkpoints/visual_student/best.pt" \
    --output "eval_runs/visual_test1" \
    --headed --speed 1.0

# ヘッドレス（GUI なし・高速確認）の場合
python tools/eval_visual_student.py \
    --url http://127.0.0.1:5173/plane/ \
    --drawing "public/drawings/03_相似・線分の比・三平方の定理/平行線と線分の比.json" \
    --checkpoint "checkpoints/visual_student/best.pt" \
    --output "eval_runs/visual_test1"
```

### 6.3 出力結果の確認方法
実行後、`eval_runs/visual_test1/<定理名>/` に以下が出力される：
* `eval_result.json`：各ステップの予測操作、実行成否（`ok` / `error`）、図形数・関係数・推論数の増減。
* `predicted_drawing.json`：仮定＋AI の予測操作列（`sakuzu` の Open JSON でそのまま再生可能）。
* `images/step_XXXX.png`：AI に入力されたラベルなし正方形画像。
* `images/heatmap_XXXX.png`：**AI が予測した 2D クリック位置ヒートマップを赤い半透明で重ねた可視化画像**（AI の図形的直観がどこを見ているかを確認できる）。

### 6.4 Ubuntu 24 でのデータ水増し・再学習コマンド（参考）
```bash
source .venv/bin/activate

# 1. JSON 水増し（39定理 → 234ファイル）
python tools/augment_drawings.py --input public/drawings --output drawings_augmented --variants 5

# 2. ラベルなし AI 用画像生成（npm run dev 起動中。--ai-size 256 にすると容量が約1/5になり高速）
python tools/generate_dataset.py --input drawings_augmented --output dataset_ai_aug --ai-view --ai-size 256

# 3. 学習（ローカル GPU または Colab）
python tools/train_visual_student.py \
    --dataset-dir dataset_ai_aug \
    --output-dir checkpoints/visual_student_v2 \
    --epochs 30 --batch-size 32
```

---

## 7. 今後の課題・改善ロードマップ（v2 以降）

`best.pt`（v1）の学習ログから明らかになった具体的な改善ポイントは以下の通り（いずれも非言語の原則を維持したまま実装可能）。

1. **ゴール（証明すべき主張）の視覚的入力の追加（最優先）**
   * v1 では入力画像に「どの角・どの辺を証明したいか」が示されていないため、未知の定理で `val click_err ≈ 0.25〜0.27` に留まった。
   * `theoremConclusionShapeIds` に該当する図形だけをハイライトした「目標画像」を第 3 入力（`9ch`）として渡すことで、言語なしで目標を伝えられる。
2. **証明フェーズ特化学習（`--mode prove`）の検証**
   * v1 は仮定作図（白いキャンバスの何もない場所をクリック）も含んで学習したため `click_err` が押し上げられている。証明ステップのみでの精度を確認する。
3. **`BatchNorm2d` → `GroupNorm` への変更**
   * 白背景の疎な線画で起きた Epoch 9 の `val_loss` スパイク（`29.52`）を根本解消し、学習を安定させる。
4. **`enum`（疑似数式カード種別）および `theorem` 適用の非言語表現の拡張**
   * 現在 `train_visual_student.py` では `num_enums=1`（`ToolSelection` による先読み消費の影響）および `theorem` 操作が未学習。これらを視覚的・離散的行動空間へ組み込む必要がある。
5. **自己出題・自己解決ループ（AlphaZero 方式）への発展**
   * `plane/ts/property_discovery.ts`（点の微小移動で不変な図形性質を自動発見）と MCTS（モンテカルロ木探索）を組み合わせ、AI 自身が「作図 → 不変な性質の発見 → 証明」を繰り返してデータと推論力を自己強化する構成へ進める。
