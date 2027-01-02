# sakuzu 総合ドキュメント（overview）

本書は、初等平面幾何の作図・証明・非言語純粋視覚 AI 自動証明アプリ **sakuzu** の最新仕様・機能・操作方法・アイコンおよびモジュール構成を 1 冊にまとめたドキュメントです。

詳細なクラス・関数レベルの API リファレンスは `npm run docs` で `src/` の Doxygen コメントから自動生成される [`work/docs/index.html`](../work/docs/index.html) を参照してください。

---

## 目次

1. [実現された機能](#1-実現された機能)
2. [幾何推論カーネルの詳細設計](#2-幾何推論カーネルの詳細設計)
   - [2.1 述語レジストリ（`PredicateRegistry`）](#21-述語レジストリpredicateregistry)
   - [2.2 汎用同値類ストア（`EquivalenceStore` / `BipartiteEquivalenceStore`）](#22-汎用同値類ストアequivalencestore--bipartiteequivalencestore)
   - [2.3 疑似数式カード（`PseudoEquation`）](#23-疑似数式カードpseudoequation)
   - [2.4 純粋量代数消去（`AlgebraDeduction`）](#24-純粋量代数消去algebradeduction)
   - [2.5 大小関係矛盾検出と場合分け自動棄却](#25-大小関係矛盾検出と場合分け自動棄却)
3. [ニューラルネットワークの構造と学習方法](#3-ニューラルネットワークの構造と学習方法)
   - [3.1 生徒モデル `UnifiedAlphaZeroNet` の構造](#31-生徒モデル-unifiedalphazeronet-の構造)
   - [3.2 教師モデル `TeacherPolicyNet` の構造](#32-教師モデル-teacherpolicynet-の構造)
   - [3.3 マルチタスク教師あり学習と KL-GRPO（`train_alphazero.py`）](#33-マルチタスク教師あり学習と-kl-grpotrain_alphazeropy)
   - [3.4 PUCT MCTS・蒸留・自動カリキュラム・教師 RL 共進化](#34-puct-mcts蒸留自動カリキュラム教師-rl-共進化)
4. [拡張予定の機能](#4-拡張予定の機能)
5. [操作方法](#5-操作方法)
   - [5.1 Web アプリ（ブラウザ UI）](#51-web-アプリブラウザ-ui)
   - [5.2 AI 自動証明パイプライン（CLI）](#52-ai-自動証明パイプラインcli)
6. [アイコン・ディレクトリ・モジュールの説明](#6-アイコンディレクトリモジュールの説明)
   - [6.1 アイコン一覧](#61-アイコン一覧)
   - [6.2 ディレクトリ構成](#62-ディレクトリ構成)
   - [6.3 モジュール・ファイル一覧](#63-モジュールファイル一覧)
7. [用語集](#7-用語集)

---

## 1. 実現された機能

### 1.1 基本思想：非言語・純粋視覚による幾何証明
- **文字・点名・数式を使わない証明体系**：点ラベル（$A, B, C$）や一般の数式入力に頼らず、**基本作図・幾何拘束・公理／定理適用・疑似数式カード・場合分け**のみで中学〜高校（数学A・I・II）の主要な平面幾何定理（五心、チェバ・メネラウス、円周角とその逆、接弦定理、方べきとその逆、トレミー、三平方、正弦・余弦・加法定理など）を一貫して証明できます。
- **複数環境分離（`Env`）**：作図状態・図形 ID・幾何関係・操作履歴・再生制御はすべて `Env` インスタンスごとに独立しており、メイン画面と定理ポップアップのような複数画面同時動作が可能です。

### 1.2 最小公理カーネルと幾何推論エンジン（`src/ts/`）
- **最小公理カーネル（JSON `version: 4`）**：
  - 三角形の合同（SSS / SAS / ASA）・相似（AA）・同円／等半径円の半径等長・平行線の同位角（および逆）・平行線と面積・平行四辺形の半分といった幾何法則をハードコーディングせず、**`public/drawings/00_axioms/` の 10 件の公理 JSON** としてデータ駆動で扱います。
  - 推論ステップは **公理／定理適用（`TheoremApplication`）・疑似数式／代数導出（`PseudoEquation` / `AlgebraDeduction`）・場合分け（`CaseSplit`）** に一元化されています。
- **述語レジストリ（`PredicateRegistry`）＆汎用同値類ストア（`EquivalenceStore`）**：
  - 等角・直角・等長・平行・垂直・等積・等半径・共円といった全幾何述語の抽出・写像・論理検証・適用・目標評価を [`src/ts/theorem/predicates.ts`](../src/ts/theorem/predicates.ts) に一元化しています。
  - 等長・等角・等積・平行などの同値類と推移律は `EquivalenceStore` が自動管理し、Undo / Redo に連動する履歴ログ（`relationLogs`）を備えています。
- **疑似数式カード（8 種）と純粋量代数消去**：
  - 角の和が平角（$\pi$）・直角（$\pi/2$）・周角（$2\pi$）・角の分割和・長さの分割和・面積の分割和・平行四辺形の半分（$2T = P$）・4 線分の比例式（$a:b = c:d$）を局所図カードとして表現します。
  - `AlgebraBuilder` により、2 枚のカード間の共通項消去・比例の推移／合成約分・比例 $\Leftrightarrow$ 等積変換（長方形の面積等積）を自動導出します。
- **場合分け木と大小関係矛盾検出（[`case_tree.ts`](../src/ts/entities/case_tree.ts)）**：
  - 円または直線に対する点の位置関係（円周上／内部／外部、直線上／片側半平面）を 1 クリックで 3 ケースに自動分岐します。
  - 和の疑似数式（$a + b = c \Rightarrow c > a$）と仮定・既証明の等号との矛盾を自動検出し、背理法的にケースを棄却できます。
- **定理照合・適用・目標判定・依存グラフ剪定**：
  - 定理図形（$G_A$）と作図図形（$G_B$）を同一座標系へ重ねてバックトラックで 1:1 対応付けし、仮定条件を厳密検証した上で主張（結論）を適用します。
  - 仮定時点（`theoremStartIndex`）と完了時点の差分から証明目標（`TheoremGoal`）を自動抽出し、任意の作図環境で達成判定を行えます。
  - [`proof_pruner.ts`](../src/ts/theorem/proof_pruner.ts) により、証明完了後の図形依存グラフをゴールから逆向き BFS で辿って不要な作図・空振り・無関係な定理適用を除去できます。
  - [`property_discovery.ts`](../src/ts/theorem/property_discovery.ts) により、自由点の微小摂動テストで図形の非自明な不変性質（等角・等長・平行・垂直・直角）を自動発見できます。

### 1.3 Web UI・教材・多言語・チュートリアル機能
- **ブラウザ作図ワークスペース**：上部メニューバー（ハンバーガーメニュー・定理作成/一覧・Undo/Redo・再生・線種切替バー）、左作図ツールバー（17 ツール）、中央 Canvas（ズーム・パン・座標軸・方眼・格子吸着）、右図形履歴パネル、字幕／トースト通知で構成されます。
- **定理適用ポップアップ**：定理一覧から選んだ定理を別ウインドウで重ね表示し、上下/左右反転・移動・回転・図形対応付け・自動対応探索・仮定検証付き定理適用を行えます。
- **日英 UI 多言語化（`public/i18n/locales/`）**：[`eng.json`](../public/i18n/locales/eng.json) / [`jpn.json`](../public/i18n/locales/jpn.json) によるツール名・トースト・定理名・カテゴリ名・エラーメッセージの即時切替、および音声・字幕言語の Cookie／URL パラメーター保存に対応しています。
- **インタラクティブ・チュートリアル（`public/tutorials/`）**：左ペインに開閉できる 2 コース全 12 レッスン（基本操作 9 レッスン＋基本作図 3 レッスン）を搭載し、お手本再生・リアルタイム課題達成判定・花火／桜吹雪演出・ファンファーレ効果音に対応しています。

### 1.4 収録データセット（`public/drawings/`・`public/exercises/`）
全 336 件の JSON は `version: 4`・英語 `snake_case` パスへ統一済みで、`node src/mjs/verify_theorem_dag.mjs` により公理分離・循環証明ゼロ（`isDag=true`）・全件往復目標達成を検証済みです。

| カテゴリ（英語ディレクトリ名） | 日本語カテゴリ名 | `public/drawings/` | `public/exercises/` |
|---|---|---:|---:|
| `00_axioms` | 公理 | 10 | — |
| `01_lines_and_angles` | 直線と角 | 5 | 43 |
| `02_triangles_and_quadrilaterals` | 三角形・四角形 | 7 | 51 |
| `03_similarity_and_pythagoras` | 相似・線分の比・三平方の定理 | 5 | 43 |
| `04_triangle_centers` | 三角形の五心 | 5 | 58 |
| `05_ceva_and_menelaus` | チェバ・メネラウス | 2 | 35 |
| `06_circles` | 円の性質 | 8 | 60 |
| `07_trigonometry` | 図形と計量・三角関数 | 4 | — |
| **合計** | | **46（公理10＋定理36）** | **290** |

### 1.5 AI 自動証明パイプライン（`src/ts/ai/`・`src/mjs/`・`src/py/`）
- **512×512 完全マルコフ統合画面（18 ツール構成）**：
  - 上部ツールバー（18 ツール：`SelectionTool`〜`CaseSplitBuilder` の 17 種＋`TheoremApply`）、中央キャンバス（通常モードまたは理由選択グリッド／定理 2 分割画面）、下部ステータスバーを 1 枚の 512×512 画像に収めています。
  - 現在画面 `curr`（3ch）と目標画面 `goal`（3ch）を合わせた `6ch × 512×512` のみをモデル入力とします。
- **Chromium レス Node Skia 常駐ワーカー（[`node_env_worker.mjs`](../src/mjs/node_env_worker.mjs)）**：
  - Playwright / Chromium / HTTP サーバー不要で、`@napi-rs/canvas`（Skia）により Node.js 常駐プロセス上で `AiProofSession` を高速実行します（JSON-Lines RPC）。
- **共有バックボーン 3 ヘッド統合モデル（`UnifiedAlphaZeroNet`）**：
  - GroupNorm 残差ピラミッド＋16×16 2D Self-Attention の共有エンコーダから、以下の 3 ヘッドを同時に出力します。
    1. **Click Policy Head**（`128×128` 空間クリックヒートマップ）
    2. **Theorem/Axiom OBB Head**（`64×64` のクラス・幅高・中心オフセット・角度 $(\sin\theta, \cos\theta)$・反転予測。$O(2)$ 標準化により回転＋反転の曖昧さを解消）
    3. **Value Head**（証明成功確率 $V(s) \in [0, 1]$）
- **統一 PUCT MCTS ＆循環証明防止 DAG**：
  - [`eval_visual_student.py`](../src/py/train/eval_visual_student.py) が統一 PUCT MCTS エンジンで通常クリックと定理適用を統合探索し、`TheoremDag` により循環証明を生む候補定理を自動除外します。
- **依存グラフ逆探索剪定＆蒸留（[`distill_trajectories.py`](../src/py/train/distill_trajectories.py)）**：
  - 成功軌跡を `proof_pruner` で最短本質手順へ剪定し、多峰性 MCTS 訪問分布と Value 目標を次ラウンド学習データへ蒸留します。
- **自動カリキュラム自己学習＆教師 RL 問題生成**：
  - [`run_self_learning.py`](../src/py/train/run_self_learning.py) が PLR（Prioritized Level Replay）と Discounted EXP3 非定常バンディットにより、残り手数（Backplay）とヒント強度を自動配分します。
  - [`teacher_rl.py`](../src/py/train/teacher_rl.py)＋[`teacher_problem_worker.mjs`](../src/mjs/teacher_problem_worker.mjs) が PAIRED / Asymmetric Self-Play 方式（13 離散作図行動＋不変性質発見＋GRPO 更新）で生徒の現在実力に合った未知問題を自律生成します。

---

## 2. 幾何推論カーネルの詳細設計

sakuzu の論理推論エンジンは、座標の数値近似に頼らず、**述語レジストリ・汎用同値類ストア・疑似数式カード・純粋量代数消去・大小関係矛盾検出**の 5 つの機構を組み合わせて厳密な幾何証明を実行します。

### 2.1 述語レジストリ（`PredicateRegistry`）

実装：[`src/ts/theorem/predicates.ts`](../src/ts/theorem/predicates.ts)、[`src/ts/theorem/predicate_types.ts`](../src/ts/theorem/predicate_types.ts)。

幾何述語（等角・等長・平行・垂直・等積・比例式など）に関する「仮定抽出」「定理適用」「証明目標判定」「不変性質発見」を 1 つのコーデック（`GeometricPredicateCodec`）へ一元化したレジストリです。

#### 登録されている全 13 述語コーデック（`PREDICATE_REGISTRY`）
1. `equal_angle`（等角）
2. `right_angle`（直角）
3. `equal_length`（等長）
4. `parallel`（平行）
5. `perpendicular`（垂直）
6. `equal_area`（等積）
7. `equal_circle_arc`（等半径円）
8. `point_on_circle`（共円・円周上の点）
9. `length_ratio`（線分の比例式：交差積 $a_1 \cdots d_k = c_1 \cdots b_m$ のマルチセット同値で左右入替含め判定）
10. `angle_sum`（角の和：直角・平角・周角・分割和）
11. `length_sum`（長さの分割和）
12. `area_sum`（面積の分割和・平行四辺形の半分）
13. `case_split_proved`（場合分け木全体の証明完了）

#### 共通インターフェース（6 メソッド）
| メソッド | 役割 |
|---|---|
| `extractFacts(index, options)` | 作図環境 `Env` から成立中の事実を抽出（可視性・主張図形フィルタ対応） |
| `factKey(fact)` | 重複除去・差分計算（仮定状態 vs 完了状態）用の正規化キー生成 |
| `mapFact(factA, mapper)` | 定理側（$G_A$）の事実を 1:1 対応表 `mapper` で作図側（$G_B$）へ写像 |
| `verifyLogical(env, fact)` | 座標の数値近似を使わず、`env.relations` 上で論理的に成立しているか厳密検証 |
| `applyToEnv(envB, factB)` | 検証通過後の主張を作図側 `envB` へ拘束・疑似数式・証明済み色マーク付きで適用 |
| `toGoal` / `evaluateGoal` | 証明目標（`TheoremGoal`）への変換と任意環境での達成判定 |

各コーデックは `capabilities`（`hypothesis / apply / goal / discovery`）を持ち、定理適用（`APPLY_PREDICATE_CODECS`：8 種）・目標抽出（`GOAL_PREDICATE_CODECS`：10 種）・不変性質発見の既成立チェック（`isPropertyCandidateAlreadyEstablished`）で共通利用されます。

---

### 2.2 汎用同値類ストア（`EquivalenceStore` / `BipartiteEquivalenceStore`）

実装：[`src/ts/relations/equivalence_store.ts`](../src/ts/relations/equivalence_store.ts)、[`src/ts/relations/relation_history.ts`](../src/ts/relations/relation_history.ts)、[`src/ts/relations/relations.ts`](../src/ts/relations/relations.ts)。

推移律（$a = b \land b = c \Rightarrow a = c$）や対立関係（垂直・補角）を推論ツールなしで**データ構造レベルで自動閉包**しつつ、変更ログ（`TrackedArray` / `TrackedSet` → `View.relationLogs`）によって Undo / Redo に完全連動させるコンテナです。

1. **`EquivalenceStore<T>`（通常の同値類ストア）**
   - 内部表現：`TrackedArray<TrackedSet<T>>`。
   - `unite(a, b)` で 2 要素を統合し、複数グループに跨る場合は自動マージします。`areEquivalent(a, b)` で同一同値類に属するかを判定します。
   - 用途：`equalLengthStore`（等長）、`equalAreaStore`（等積）、`equalCircleArcStore`（等半径円）。
2. **`BipartiteEquivalenceStore<T>`（二部同値類ストア）**
   - 内部表現：`TrackedArray<[TrackedSet<T>, TrackedSet<T>]>`。各グループが表側（`side: 0`）・裏側（`side: 1`）の 2 集合ペアを持ちます。
   - `uniteSameSide(a, b)` で同じ側へ統合（別ペア間は表同士・裏同士でマージ）、`uniteOppositeSide(a, b)` で反対側へ統合（別ペア間は交差マージ）します。
   - 用途：
     - **`parallelPerpStore`（直線）**：平行＝同じ側、垂直＝反対側。「同一直線に垂直な 2 直線は平行」「平行線の一方に垂直なら他方にも垂直」が登録と同時に自動成立します。
     - **`angleEquivStore`（角記号）**：等角＝同じ側、補角（和が $\pi$）＝反対側。「等しい角の補角同士は等しい」「補角の補角は元の角と等しい」が自動成立します。

---

### 2.3 疑似数式カード（`PseudoEquation`）

実装：[`src/ts/deduction/pseudo_equation.ts`](../src/ts/deduction/pseudo_equation.ts)、[`src/ts/deduction/pseudo_equation_deduction.ts`](../src/ts/deduction/pseudo_equation_deduction.ts)、[`src/ts/deduction/pseudo_equation_render.ts`](../src/ts/deduction/pseudo_equation_render.ts)。

文字式を使わずに、図形の量（角・長さ・面積・比）の和・半分・比例関係をキャンバス左側に並べる「局所図カード」として表現・保持する仕組みです。生成時（`makePseudoEquation`）に幾何学的成立条件を厳密検証し、重複カード（`hasEquivalentPseudoEquation`）の生成を防ぎます。

| 種別（`PseudoEquationKind`） | 保持する関係 | 幾何学的な成立条件 |
|---|---|---|
| `angle_sum_pi` | $\sum \alpha_i = \pi$（平角） | 共通頂点で隣接角が半直線を共有して連結し、始辺と終辺が一直線の逆向き |
| `angle_sum_right` | $\sum \alpha_i = \pi/2$（余角） | 共通頂点で連結し、始辺と終辺が `isPerpendicular` または登録済み直角で直交 |
| `angle_sum_2pi` | $\sum \alpha_i = 2\pi$（周角） | 共通頂点で連結し、最後の角の終辺が最初の角の始辺に戻り 1 周する |
| `angle_sum_equal` | $\sum \alpha_i = \alpha_{\text{total}}$ | 共通頂点で連結した角列の始辺・終辺が全体の角 $\alpha_{\text{total}}$ の両辺と一致 |
| `length_sum_equal` | $\sum l_i = l_{\text{total}}$ | 同一直線上の線分が端点を順に共有して連結し、両端が $l_{\text{total}}$ の両端と一致 |
| `area_sum_equal` | $\sum S_i = S_{\text{total}}$ | 多角形群が重なりなく全体多角形 $S_{\text{total}}$ を分割する |
| `area_half_equal` | $T + T = P$（平行四辺形の半分） | 平行四辺形と対角線で区切られる三角形（内部表現：`areaTerms = [T, T], areaTotal = P`） |
| `length_ratio` | $\frac{\prod a_i}{\prod b_j} = \frac{\prod c_k}{\prod d_m}$ | 平行線と線分の比（タレス型 4 線分）、相似公理適用、または比例カード同士の導出 |

生成されたカードは `setRelations()` で `env.relations`（`angleSums` / `lengthSums` / `areaSums` / `proportionalLengths`）へ登録されます。

---

### 2.4 純粋量代数消去（`AlgebraDeduction`）

実装：[`src/ts/deduction/algebra_deduction.ts`](../src/ts/deduction/algebra_deduction.ts)、[`src/ts/deduction/pseudo_equation_deduction.ts`](../src/ts/deduction/pseudo_equation_deduction.ts)。

疑似数式カード同士の純粋な代数操作（UI では `AlgebraBuilder` ツール）だけで、等角・等長・等積・新しい比例式を統一的に導出します。

1. **和の等式の統一消去（`deduceEqualityFromSumEquations<T>`：角・長さ・面積共通）**
   - すべての和カードを共通型 `SumEquation<T>`（左辺 `terms`、右辺 `total` または定数和 `constantKind`）へ正規化し、`cancelEqualItems` で同一要素→既知同値要素の順に 1 対 1 消去します。
   - **和の等式**：2 つの分割和で左辺がすべて消去できれば右辺同士が等しい（$a + b = c,\; a' + b' = d,\; a=a', b=b' \Rightarrow c = d$）。
   - **差の消去**：同一の定数和同士または等しい右辺を持つ分割和同士で左辺が 1 対 1 だけ残れば、残り同士が等しい（例：$a + c = \pi,\; b + c = \pi \Rightarrow a = b$）。
   - **半分規則**：同一の定数和または等しい右辺に対して 2 倍の形（$2a = C,\; 2b = C$、または $2a = c,\; 2b = c$）なら半分同士が等しい（$a = b$）。
2. **単一比例式の自己簡約（`deduceLengthEqualityFromSingleRatio`）**
   - 同一の比例式カードを 2 回クリックした場合、約分後の $a/b = 1 \Rightarrow a = b$、あるいは 4 項比例 $a:b = c:d$ において 1 組の等長から残りの等長（例：$b = d \Rightarrow a = c$）を導出します。
3. **2 枚の比例式からの推移・合成約分・等長導出（`deduceLengthRatioFromPseudoEquations` / `deduceLengthEqualityFromRatioPair`）**
   - **推移律**：合比入替形（$a:b = c:d \Leftrightarrow a:c = b:d$）と逆比を含めて共通比を検出し、新たな比例式や等長を導出します。
   - **積の合成＋約分（チェバ・メネラウス向け）**：2 枚の比例式を左右入替・逆比の 4 通りで掛け合わせ、各辺の分子・分母間および両辺の分子同士・分母同士を `cancelEqualItems` で約分し、項数が減少すれば新しい `length_ratio` カードを生成します。
4. **比例 $\Leftrightarrow$ 長方形等積変換（`deduceRectangleAreaFromRatio`）**
   - 比例式カード $a:b = c:d$ と 2 つの論理長方形（辺長 $a \times d$ と $b \times c$）から $ad = bc$ に基づく等積（`equal_area`）を導出します（三平方の定理・方べきの定理・トレミーの定理で使用）。

---

### 2.5 大小関係矛盾検出と場合分け自動棄却

実装：[`src/ts/relations/relations.ts`](../src/ts/relations/relations.ts)（`hasOrderContradiction` / `hasContradiction`）、[`src/ts/entities/case_tree.ts`](../src/ts/entities/case_tree.ts)、[`src/ts/ui/view.ts`](../src/ts/ui/view.ts)。

「円周角の定理の逆」「方べきの定理の逆」のような背理法証明のため、**「正の量の分割和は各部分より真に大きい（$a + b = c \Rightarrow c > a,\; c > b$）」**という不等関係と、既知の等値関係（$=$）の矛盾を自動検出します。

#### グラフ閉路検出アルゴリズム（`hasOrderContradiction<T>`）
角（`hasAngleContradiction`）・長さ（`hasLengthContradiction`）・面積（`hasAreaContradiction`）の 3 ドメイン共通で以下を実行します：
1. **狭義不等辺の抽出**：登録済みの全分割和（項数 $\ge 2$ の $t_1 + t_2 + \dots = \text{total}$）から、有向辺 $\text{total} \to t_i$（$\text{total} > t_i$）を収集する。
2. **同値類への縮約**：既知の等値関係（`isEqualAngle` / `isEqualLength` / `isEqualArea`）を用いて全要素を同値類代表ノード $0 \dots n-1$ に縮約する。始点と終点が同一同値類に入れば即座に $x > x$ の矛盾とする。
3. **ワーシャル・フロイド法による閉路判定**：隣接行列 `reach[n][n]` の推移閉包を計算し、任意の $i$ で `reach[i][i] === true`（$x_1 > x_2 > \dots > x_1$ の閉路）が成立した時点で矛盾（`true`）を返す。

#### 場合分け木（`CaseTree`）との連動
- 操作ごとに [`view.ts`](../src/ts/ui/view.ts) が `hasContradiction(env)` を評価します。
- 進行中の場合分けケース（`status === "open"`）で矛盾を検出すると、そのケースを自動的に **`rejected`（棄却）** へ遷移させ、`CaseTree.propagateUp()` で親ノードを再評価します。
- 3 分岐のうち **2 ケースが `rejected` になった場合**（例：円に対する第 4 点の「内部」「外部」が両方とも矛盾で棄却された場合）、残る 1 ケース（例：「円周上」）が唯一成立するものとして自動的に **`proved` へ確定**し、親ノードも証明完了となります。

---

## 3. ニューラルネットワークの構造と学習方法

sakuzu の自動証明 AI は、証明を解く**生徒モデル（`UnifiedAlphaZeroNet`）**と、生徒の現在実力に合った未知問題を作図生成する**教師モデル（`TeacherPolicyNet`）**の 2 つのニューラルネットワークで構成されます。いずれも文字ラベルや数式トークンを使わず、幾何構造そのものから学習します。

### 3.1 生徒モデル `UnifiedAlphaZeroNet` の構造

実装：[`src/py/env/unified_model.py`](../src/py/env/unified_model.py)。1 回の順伝播で **通常クリック方策（Policy）・公理/定理 OBB 検出（Theorem OBB）・盤面勝率予測（Value）** の 3 ヘッドを同時出力する共有バックボーン型ネットワークです。

#### 入力テンソル（完全マルコフ 6ch 画像）
- 形状：`(B, 6, 512, 512)`（`float32`, `[0, 1]` 正規化）
- 構成：現在の 512×512 統合画面 `curr`（3ch RGB）と目標画面 `goal`（3ch RGB）をチャネル方向に結合します。
  - `curr`：`y ∈ [0, 64)` 上部 18 ツールバー、`y ∈ [64, 448)` メインキャンバス（通常作図／理由選択グリッド／定理 2 分割画面）、`y ∈ [448, 512)` 下部ステータスバー。
  - `goal`：仮定（青）＋証明すべき主張（赤）を同一座標系で描画した目標画像。

#### 全体アーキテクチャとテンソル形状遷移（既定 `base_ch = 32`）

```mermaid
flowchart TD
    IN["入力: [curr(3ch), goal(3ch)]<br/>(B, 6, 512, 512)"] --> E1["enc1: ResConvBlock(6→32)<br/>512×512"]
    E1 -->|"MaxPool 2×2"| E2["enc2: ResConvBlock(32→64)<br/>256×256"]
    E2 -->|"MaxPool 2×2"| E3["enc3: ResConvBlock(64→128)<br/>128×128"]
    E3 -->|"MaxPool 2×2"| E4["enc4: ResConvBlock(128→192)<br/>64×64"]
    E4 -->|"MaxPool 2×2"| E5["enc5: ResConvBlock(192→256)<br/>32×32"]
    E5 -->|"MaxPool 2×2"| BN["bottleneck: ResConvBlock(256→256)<br/>+ SpatialAttentionBlock × 2 (8-head, 2D SinCos PE)<br/>b: (B, 256, 16, 16)"]

    BN -->|"GAP → MLP"| H3["Head 3: Value Head<br/>256 → 128 → 1<br/>value_logit (B,)"]

    BN -->|"up5 + skip(enc5)"| D5["dec5: ResConvBlock(512→192)<br/>32×32"]
    D5 -->|"up4 + skip(enc4)"| D4["dec4: ResConvBlock(384→128)<br/>d4: (B, 128, 64, 64)"]
    D4 -->|"up3 + skip(enc3)"| D3["dec3: ResConvBlock(256→64)<br/>d3: (B, 64, 128, 128)"]

    D4 --> H2["Head 2: Theorem/Axiom OBB Head (64×64)<br/>cls(C) / wh(2) / off(2) / angle(2) / flip(4)"]
    D3 --> H1["Head 1: Click Policy Head<br/>64 → 32 → 1<br/>policy_logits (B, 128, 128)"]
```

#### 基本構成ブロックと設計意図
- **`ResConvBlock(in_ch, out_ch)`**：
  - `Conv2d(3×3, pad=1, bias=False) → GroupNorm(最大8グループ) → SiLU → Conv2d(3×3, pad=1, bias=False) → GroupNorm → 残差加算（チャネル不一致時は 1×1 Conv）→ SiLU`。
  - 白背景の疎な線画かつ小バッチ学習でも BatchNorm のように統計量が暴れない **GroupNorm** を全層で採用しています。
- **`SpatialAttentionBlock(dim=256, num_heads=8)`**：
  - `16×16 = 256` トークンへ、座標 `[-1, 1]` 上の **2D 正弦波位置エンコーディング**（Y 軸・X 軸の `sin/cos`）を加算し、Pre-LayerNorm の Multi-Head Self-Attention（`dropout=0.1`）＋ 2 層 FFN（`256 → 512 → 256`, SiLU）を 2 層積みます。
  - 畳み込みの局所受容野だけでは捉えにくい「上部ツールバー状態 ↔ キャンバス内の離れた図形 ↔ 定理 2 分割画面の左右対応」の大域的関係を直接参照できます。
- **共有 FPN デコーダ**：
  - `ConvTranspose2d(2×2, stride=2)` によるアップサンプルとエンコーダ各段（`e5`, `e4`, `e3`）のスキップ結合により、高解像度の位置精度を復元します。

#### 3 つの出力ヘッドとパラメータ数（`base_ch = 32`、公理＋定理 `C = 46` クラス時）

| モジュール | 出力形状・活性化 | パラメータ数 | 役割 |
|---|---|---:|---|
| 共有エンコーダ（`enc1`〜`enc5`, `bottleneck`, `attn1`, `attn2`） | `b: (B, 256, 16, 16)` | 4,194,304 | 盤面・目標の視覚特徴抽出と大域的空間アテンション |
| 共有 FPN デコーダ（`up5/dec5`, `up4/dec4`, `up3/dec3`） | `d4: 64×64`, `d3: 128×128` | 2,631,744 | 多解像度特徴の復元 |
| **Head 1：Click Policy**（`policy_head`） | `(B, 128, 128)` 生ロジット | 18,529 | 次にクリックすべき位置の 2D 確率分布（4px 格子精度） |
| **Head 2：Theorem/Axiom OBB**（`cls/wh/off/angle/flip` 5分岐） | 各 `(B, out_ch, 64, 64)` | 372,920 | CenterNet-OBB 型アンカーフリー検出器（下記詳細） |
| **Head 3：Value**（`value_head`） | `(B,)` スカラーロジット | 33,025 | GAP 特徴から証明成功確率 $V(s) = \sigma(\text{logit}) \in [0, 1]$ を予測 |
| **合計** | | **7,250,522**（約 7.25M） | （定理 OBB 無効時は 6,877,602） |

- **Head 2（Theorem/Axiom OBB）の 5 分岐詳細**（いずれも `d4 (128ch)` から `Conv3×3(128→64) → GroupNorm → SiLU → Conv1×1(64→out_ch)`）：
  1. `cls_head`（`C` ch）：各公理・定理の中心ヒートマップロジット。
  2. `wh_head`（`2` ch + `sigmoid`）：正規化外接サイズ $(w_{\text{norm}}, h_{\text{norm}}) \in (0, 1)^2$。
  3. `off_head`（`2` ch + `0.5 * tanh`）：セル中心からのサブピクセルオフセット $(\Delta x, \Delta y) \in (-0.5, 0.5)^2$。
  4. `angle_head`（`2` ch + L2 正規化）：$360^\circ$ 境界不連続を避ける回転単位ベクトル $(\sin\theta, \cos\theta)$。推論時は $\operatorname{atan2}(\sin\theta, \cos\theta)$ で角度へ復元。
  5. `flip_head`（`4` ch）：反転クラス 4 値ロジット（`none / flipH / flipV / flipH+flipV`）。
- **推論デコード（`decode_theorem_detections`）**：`sigmoid(cls_logits)` に対し `3×3 MaxPool` による高速 NMS を適用し、局所最大かつ `score >= score_threshold`（既定 `0.35`）の上位 `top_k` 件を候補として返します。
- **部分転移ロード（`load_unified_checkpoint`）**：形状一致テンソルのみを選択ロードでき、旧 `PureClickGeometryNet` チェックポイントの `head.* → policy_head.*` 変換にも対応しています。

---

### 3.2 教師モデル `TeacherPolicyNet` の構造

実装：[`src/py/train/teacher_rl.py`](../src/py/train/teacher_rl.py)。生徒 AI のレベルに合わせて未知の `version: 4` 幾何問題を 1 手ずつ作図・拘束する軽量ポリシーネットワークです（PyTorch 非依存の純 NumPy 実装・JSON 永続化）。

- **構造**：2 層 MLP（総パラメータ数 **1,933**）
  - **入力（16 次元）**：自由点数・束縛点数・直線数・円数・角記号数・寸法記号数・拘束数・ステップ進行率・直近失敗フラグ・連結度などの構造特徴ベクトル。
  - **隠れ層（64 ユニット）**：全結合 `16 → 64` ＋ `tanh` 活性化。
  - **出力（13 離散行動）**：全結合 `64 → 13` ＋ 実行不能行動への `-1e9` マスキング ＋ Softmax。
    - 行動空間：`0: add_free_point`, `1: add_segment`, `2: add_point_on_line`, `3: add_circle`, `4: add_point_on_circle`, `5: add_parallel_line`, `6: add_perpendicular_line`, `7: add_intersection`, `8: add_probes`（角・寸法記号付与）, `9: add_equality_constraint`, `10: add_parallel_constraint`, `11: add_perpendicular_constraint`, `12: finish_and_discover`（終了＋不変性質発見）。

---

### 3.3 マルチタスク教師あり学習と KL-GRPO（`train_alphazero.py`）

[`src/py/train/train_alphazero.py`](../src/py/train/train_alphazero.py) は、`UnifiedAlphaZeroNet` の 3 ヘッドとオンライン強化学習（GRPO）を単一ループで同時に最適化するマルチタスクトレーナーです。

#### 最適化とデータ供給
- **オプティマイザ＆スケジューラ**：`AdamW`（既定 `lr = 2e-4`, `weight_decay = 1e-4`）＋ **`CosineAnnealingLR`**（最終 `eta_min = lr * 0.05`）、勾配ノルムクリッピング `2.0`。
- **混合精度（AMP）**：CUDA 使用時は `torch.amp.autocast("cuda", dtype=torch.float16)` ＋ `GradScaler` を使用し、数値安定性が重要なすべての損失計算（`log_softmax`, Focal Loss, BCE, KL）は明示的に **FP32（`.float()`）** で評価します。
- **並列プリフェッチ**：Policy+Value・Theorem OBB・検証の 3 つの `DataLoader` すべてでマルチワーカー（`pin_memory=True`, `persistent_workers=True`, `prefetch_factor=2`）による非同期先読みを行います。
- **リーク防止グループ分割＆チェックポイント選抜**：
  - `split_by_group()` により、拡張・蒸留サフィックス（`__aug01`, `__distill` 等）を除いた**元の問題・定理グループ単位**で `train / val`（既定 `val_ratio = 0.15`）に分割します。
  - 検証セットは常に**ヒントなし（`hint_strength = 0.0`）**で評価し、クリック命中率 `val_hit`・Value 校正 `val_brier`・未見定理 OBB 検証損失 `val_th_loss`・正解近傍確率 `val_th_pos_p`・負例偽陽性率 `val_th_neg_fp` を毎エポック [`train_summary.json`](../work/checkpoints/unified/train_summary.json) に記録します。`best.pt` は `val_loss + 0.25 * val_th_loss` 最小で選抜されます。

#### 1 ステップの結合損失関数

各イテレーションで以下の 3 系統の損失を合算して逆伝播します：

$$\mathcal{L}_{\text{total}} = \underbrace{\mathcal{L}_{\text{policy}} + \lambda_{\text{val}}\,\mathcal{L}_{\text{value}}}_{\text{(A) Policy + Value}} + \underbrace{\lambda_{\text{th}}\,\mathcal{L}_{\text{theorem}}}_{\text{(B) Theorem OBB（確率 } p_{\text{mix}}\text{）}} + \underbrace{\mathcal{L}_{\text{GRPO}}}_{\text{(C) KL-GRPO（任意・確率 } 0.5\text{）}}$$

既定ハイパーパラメーター：$\lambda_{\text{val}} = 0.5$、$\lambda_{\text{th}} = 0.5$、定理バッチ混合確率 $p_{\text{mix}} = 0.35$。

#### (A) Click Policy + Value 学習
- **Click Policy 損失（空間ソフトクロスエントロピー）**：
  - 教師データには、`sakuzu` が距離場（点＝ガウス円、線分/半直線＝カプセル、円＝円環、角記号＝弧帯、ボタン＝矩形）から厳密計算して `.f16z`（float16 + zlib）保存した `128×128` 確率マップ $T$ を総和 1 に正規化して用います。
  - `128×128 = 16,384` セルに平坦化したソフトクロスエントロピーを最小化します（失敗軌跡など `train_policy = False` のサンプルはマスク除外し Value のみ学習）：
    $$\mathcal{L}_{\text{policy}} = -\frac{1}{|M|}\sum_{b \in M}\sum_{i=1}^{16384} \tilde{T}_{b,i}\,\log \operatorname{softmax}(\hat{z}_b)_i$$
- **Value 損失（割引勝率 BCE）**：
  - 成功エピソードのステップ $t$（全 $T$ ステップ）には割引ターゲット $y_t = \gamma^{(T-1)-t}$（既定 $\gamma = 0.96$）、失敗エピソードには $y_t = 0$ を与え、Binary Cross-Entropy with Logits で学習します。
- **フラットヒント重畳（`render_uniform_hints_pil`）**：
  - 学習時に `hint_strength` $h \in (0, 1]$ が指定された場合、確率 $h$ で対象図形マスクへ一様色の半透明黄色（`#facc15`, 不透明度 $0.45 h$, サイズ倍率 `1.8x`）を重畳します。グラデーションを付けないことで「一番濃い画素だけを探す」ショートカット学習を防ぎ、損失教師には常に元の滑らかな距離場マップを使います。

#### (B) Theorem/Axiom OBB 学習（実データ＋合成＋ハードネガティブ＋$O(2)$ 標準化）
- **サンプル混合比率**：
  - `workspace_samples.json` から抽出した実画面 `theorem_detections`（`35%`）、探索フィードバック正例（`15%`）、実通常盤面＋探索誤発火ハードネガティブ負例（`15%`、全セル目標 `0`）、残りをオンザフライ合成テンプレートで混合学習します（元問題グループ単位で `train / val` を厳密分離）。
- **オンザフライ合成シーン生成（`synthesize_detection_sample`）**：
  - [`catalog.json`](../work/theorem_templates/catalog.json) の白背景透過テンプレート（`*_hyp.png`, `*_goal.png`）から 1〜2 個を選び、ランダムな背景ノイズ（線分・円・点）・スケール・任意回転（$-180^\circ \sim 180^\circ$）・反転を適用して 512×512 統合画面へ合成します。
  - **Goal Dropout**：`50%` は通常ゴール表示、`25%` はゴールにも背景ノイズ重畳（多段証明の途中ステップ模擬）、`25%` はゴール全面黒（目標が遠い局面でも `curr` の幾何構造だけから適用可能な定理を検出できるようにする）。
- **2 次元直交群 $O(2)$ の標準化（`canonicalize_o2_transform`）**：
  - 2D では「上下反転＋角度 $\theta$」と「左右反転トグル＋角度 $\theta + 180^\circ$」がピクセル単位で完全一致するため、そのまま学習するとラベル矛盾で角度誤差が約 $90^\circ$ で頭打ちになります。これを防ぐため、実データ・合成データともに `flip_v = True` の教師ラベルを必ず `flip_h = not flip_h, flip_v = False, angle_deg = wrap(angle_deg + 180°)` の標準形へ一意変換しています。
- **CenterNet 2D ガウス軟化＋OBB 損失**：
  - `cls_head` 最終層バイアスを `-2.19`（初期 sigmoid 確率 $\approx 0.1$）で初期化し、教師ヒートマップには外接サイズに応じた半径 `2〜6` セルの 2D ガウス分布を描画します。
  $$\mathcal{L}_{\text{theorem}} = \mathcal{L}_{\text{cls}} + 2.0\,\mathcal{L}_{\text{wh}} + 1.0\,\mathcal{L}_{\text{off}} + 1.5\,\mathcal{L}_{\text{ang}} + 1.0\,\mathcal{L}_{\text{flip}}$$
  - $\mathcal{L}_{\text{cls}}$：CenterNet Modified Focal Loss（$\alpha = 2, \beta = 4$、中心近傍の負例重みを $(1 - Y_{cxy})^4$ で軟化、正例セル数で正規化）
  - $\mathcal{L}_{\text{wh}}, \mathcal{L}_{\text{off}}$：正例セルのみを対象とした Smooth L1 損失
  - $\mathcal{L}_{\text{ang}}$：正例セルにおける単位ベクトル $(\sin\theta, \cos\theta)$ の余弦距離 $1 - (\hat{u} \cdot u)$
  - $\mathcal{L}_{\text{flip}}$：正例セルのみを対象とした 4 クラス Cross-Entropy 損失

#### (C) KL 正則化 GRPO（`--rollout-dir` 指定時）
- 探索ロールアウトから収集した `(state, action_cell, old_log_prob, advantage, value_target)` に対し、凍結した参照モデル $\pi_{\text{ref}}$ からの逸脱を抑える KL 罰則付きクリッピング方策勾配を適用します：
  $$\mathcal{L}_{\text{GRPO}} = -\mathbb{E}\!\left[\min\!\bigl(r_t A_t,\;\operatorname{clip}(r_t, 1-\varepsilon, 1+\varepsilon) A_t\bigr)\right] + \beta_{\text{KL}}\,D_{\text{KL}}(\pi_\theta \,\|\, \pi_{\text{ref}}) + \lambda_{\text{val}}\,\mathcal{L}_{\text{value}}$$
  （$r_t = \exp(\log \pi_\theta(a_t \mid s_t) - \log \pi_{\text{old}}(a_t \mid s_t))$、既定 $\varepsilon = 0.2$, $\beta_{\text{KL}} = 0.04$）

---

### 3.4 PUCT MCTS・蒸留・自動カリキュラム・教師 RL 共進化

教師あり学習で初期モデルを作った後は、以下の AlphaZero 型自己学習サイクル（[`run_self_learning.py`](../src/py/train/run_self_learning.py)）で自律的に証明能力を引き上げます。

```mermaid
flowchart LR
    TEACHER["教師 RL (TeacherPolicyNet)<br/>13行動で作図＋拘束生成<br/>(PAIRED + GRPO)"] -->|"未知問題 JSON"| PLR["PLR 自動カリキュラム<br/>タスク座標 τ=(問題, n, h)<br/>優先度サンプリング"]
    PLR -->|"出題バッチ"| MCTS["生徒探索 (UnifiedAlphaZeroNet)<br/>統一 PUCT MCTS + TheoremDag"]
    MCTS -->|"成功軌跡・訪問分布・誤発火"| DISTILL["依存グラフ逆探索剪定<br/>+ 多峰性ターゲット蒸留"]
    DISTILL -->|"clean / mcts_policy /<br/>failed_value / th_fb"| TRAIN["マルチタスク更新<br/>(train_alphazero.py)"]
    TRAIN -->|"新 best.pt"| MCTS
    MCTS -->|"成功率 p・Value誤差"| PLR
    MCTS -->|"生徒成功率 p"| TEACHER
    TRAIN -->|"ホールドアウト改善量"| BANDIT["Discounted EXP3<br/>メタ制御バンディット"]
    BANDIT -.->|"探索予算・LR・KL・生成数"| MCTS
```

1. **統一 PUCT MCTS（[`eval_visual_student.py`](../src/py/train/eval_visual_student.py)）**
   - 1 回のネットワーク推論から、通常クリック上位候補（Click Policy）と適用可能な公理・定理候補（Theorem OBB、事前に `TheoremDag` で循環証明を生む候補を厳密除外）を単一の探索木へ展開します。
   - 各ノードでは PUCT 式で子ノードを選択します（既定 $c_{\text{puct}} = 1.5$）：
     $$a^* = \arg\max_a \left( Q(s, a) + c_{\text{puct}} \cdot P(s, a) \cdot \frac{\sqrt{N(s)}}{1 + N(s, a)} \right)$$
   - 葉ノード評価には Value Head $V(s)$ を用い、終端報酬は報酬ハックを防ぐ最小スパース報酬（証明完了時 $1 - 0.1 \times \text{steps} / \text{max\_steps}$、未完了 $0$）へ統一しています。

2. **依存グラフ逆探索剪定と蒸留（[`distill_trajectories.py`](../src/py/train/distill_trajectories.py)）**
   - 成功軌跡に対し TypeScript 側 `proof_pruner`（ゴール図形からの依存グラフ逆向き BFS）を適用し、空振りクリック・不要な補助線・無関係な定理適用を除去した最短本質証明を `clean/` として書き出します。
   - あわせて MCTS の訪問確率分布から多峰性ガウシアンターゲットマップ（`mcts_policy/`）を生成し、失敗エピソードは Value 負例（`train_policy = False`, $y = 0$）、探索中の定理成功例・低 Q 値誤発火は定理検出フィードバック（`positives` / `hard_negatives`）として次ラウンドへ還流します。

3. **PLR × Discounted EXP3 自動カリキュラム（[`run_self_learning.py`](../src/py/train/run_self_learning.py)）**
   - 統一タスク座標 $\tau = (\text{problem\_id}, n, h)$（$n$：Backplay 残りクリック数、`0` がフル証明、$h$：ヒント強度）ごとに学習可能性スコアを算出します：
     $$S(\tau) = 0.45\,\mathbb{E}\!\left[|z - V_\theta(s)|\right] + 0.35\,\left|\hat{p}_t(\tau) - \hat{p}_{t-1}(\tau)\right| + 0.20\,\hat{p}_t(\tau)\bigl(1 - \hat{p}_t(\tau)\bigr)$$
     （未訪問タスクには $+0.15$ ボーナス）。スコア分布（温度 $0.5$）と未訪問経過（staleness、混合率 $\rho = 0.25$）の混合から出題するため、固定ルールなしで「ヒントあり短手数 → ヒントなしフル証明」への遷移が自動創発します。
   - ラウンド単位のメタ戦略（4 アーム：MCTS 展開数 `60〜140`・定理混在比 `0.30〜0.50`・学習率倍率 `0.5〜1.2`・KL 係数 `0.02〜0.08`・教師問題生成数 `0〜16`）は、ホールドアウト評価の改善量を報酬とする **Discounted EXP3**（$\gamma = 0.15$, 割引率 $0.85$）が動的選択します。

4. **PAIRED 教師 RL 更新（[`teacher_rl.py`](../src/py/train/teacher_rl.py)）**
   - 教師が生成した問題について、矛盾検出＋頂点摂動不変性検証＋往復目標検証を通過したものだけを生徒へ出題し、生徒の成功率 $p$ と構造シグネチャの新規性 $\text{Novelty} = 1/\sqrt{1 + c}$ から PAIRED 報酬を与えます：
     $$R_{\text{teacher}} = \begin{cases} -1.0 & \text{（縮退・矛盾・非自明な不変性質なし）} \\ +0.1 & \text{（有効だが生徒成功率 } p \in \{0, 1\}\text{）} \\ 4p(1-p) + 0.25\,\text{Novelty} & \text{（} 0 < p < 1\text{、} p \approx 0.5 \text{ で最大）} \end{cases}$$
   - グループ相対アドバンテージ $A_i = \operatorname{clip}\!\bigl((R_i - \bar{R}) / (\sigma_R + 10^{-4}), -3, 3\bigr)$ とエントロピー正則化（係数 `0.02`）による GRPO 方策勾配更新（`lr = 0.015`）で教師 MLP を更新し、生徒の成長に合わせて難易度が自動上昇する共進化を実現します。

---

## 4. 拡張予定の機能

1. **新 18 ツール構成・英語パスでの学習データ再生成と `UnifiedAlphaZeroNet` 本学習**
   - 英語化された 336 問題および新 18 ツール配置（`Arc` 系削除後）で、[`theorem_dag.json`](../work/theorem_dag.json)・定理テンプレート PNG・教師データセット・Backplay トレースを一式再生成し、Colab Pro GPU（L4 / A100）等で統合モデルを新規学習・ベンチマーク評価する。
2. **自己学習ループ（PLR × EXP3）と PAIRED 教師 RL 共進化の本格稼働**
   - 教師 RL が生成した未知問題と既存 336 問を組み合わせ、ホールドアウト集合での証明成功率を指標に、補助線や多段定理適用が必要な高難度問題へ段階的に証明能力を伸ばす。
3. **ブラウザ UI と AI 自動証明の連携**
   - 学習済みモデルによる証明結果 JSON のブラウザ再生確認・ヒートマップ可視化に加え、必要に応じて対話的な AI ヒント／自動証明実行ワークフローを整備する。
4. **チュートリアル・問題集・多言語の拡充**
   - `public/tutorials/` の追加コース（定理証明・応用作図など）や `public/exercises/07_trigonometry/` の演習問題追加、および `public/i18n/locales/` の対応言語拡充。
5. **作図・保存機能の細部拡充**
   - 必要に応じた新規公理・定理 JSON の追加、および操作履歴だけでなく図形プロパティ詳細の復元対応など。

---

## 5. 操作方法

### 5.1 Web アプリ（ブラウザ UI）

#### 起動・ビルド・静的検証コマンド
```bash
npm install               # 依存パッケージ導入（Node.js 22 推奨）
npm run dev               # Vite 開発サーバー起動（ローカルファイル保存・一覧API対応）
npm run typecheck         # TypeScript 型チェック（tsc --noEmit）
npm run check:cycles      # 実行時 import/export の循環依存チェック
npm run build             # 型チェック + 本番バンドル生成（dist/）
npm run preview           # dist/ の静的プレビュー起動
npm run docs              # Doxygen コメントから work/docs/index.html を生成
```

#### URL パラメーター
| パラメーター | 例 | 説明 |
|---|---|---|
| `mode` | `?mode=edit` / `?mode=tutorial` | 起動モード。未指定時は `edit`。`tutorial` を指定すると左チュートリアルペインを開いた状態で起動する。 |
| `text_lang` | `?text_lang=jpn` / `?text_lang=eng` | 画面 UI・字幕の表示言語（Cookie 保存値より優先）。 |
| `voice_lang` | `?voice_lang=jpn` / `?voice_lang=eng` | 読み上げ音声の言語（Cookie 保存値より優先）。 |

#### 基本作図・画面操作
1. **作図**：左ツールバーからツールを選び、キャンバス上の点・直線・円などを順にクリックします（選択時に画面下部のトーストに操作手順が表示されます）。
2. **選択と移動**：`選択` ツールで図形をクリックして選択し、自由点・線上点・円上点はドラッグで動かせます。拘束が設定されている場合は拘束を満たすよう座標が自動補正されます。
3. **線種の切替**：`選択` ツールで線をクリックすると上部メニューバー右端に線種バーが現れ、**線分・直線・半直線・逆向き半直線**へ切り替えられます。
4. **表示操作**：マウスホイールで拡大縮小、ドラッグ（空白領域）で表示位置の移動、ハンバーガーメニューから **座標軸・方眼・格子吸着** の ON/OFF を切り替えられます。
5. **履歴・再生**：上部メニューバーの **元に戻す / やり直す** で編集を戻せます。**再生 / 停止 / 早送り** で操作列をステップ再生でき、右側の図形履歴ボタンをクリックすると該当図形を強調し再生開始位置を指定できます。
6. **キーボードショートカット**：
   - `Escape`：開いているメニュー／ダイアログを閉じる。開いていなければ入力途中のツールをリセットする。
   - `Enter`：**疑似数式**ツールで可変個の図形を選び終えた際に確定する。

#### 定理の作成と適用
- **定理を作成する**：
  1. 仮定となる図形と拘束を作図します。
  2. 上部メニューバーの **定理開始** をクリックし、仮定終了位置（`theoremStartIndex`）を記録します。
  3. 補助線・定理適用・疑似数式・代数導出などで証明を進めます。
  4. **定理完了** をクリックし、定理の主張（結論）となる図形をクリックして選択します。
  5. ハンバーガーメニュー → **作図を保存** で JSON として保存します。
- **既存の定理を適用する**：
  1. 上部メニューバーの **定理一覧** をクリックし、適用したい公理または定理を選びます。
  2. 定理ポップアップが開くので、必要に応じて **上下反転・左右反転・移動・回転** で作図と向きを合わせます。
  3. 定理側の角・寸法記号・点・直線をクリック → 作図側の対応する図形をクリックしてヒント対応を付けます（省略可）。
  4. **対応を探索** をクリックして 1:1 対応と仮定条件を検証し、確定したら **定理を適用** をクリックします。

#### チュートリアルの利用
- ハンバーガーメニュー → **チュートリアル**（または `?mode=tutorial`）で左ペインを開きます。
- レッスンを選び、**お手本** で自動作図デモを見たあと、**チャレンジ** を押して手順どおりに作図するとリアルタイムで達成判定されます。**やり直す** で初期図形へ戻せます。

---

### 5.2 AI 自動証明パイプライン（CLI）

#### パイプライン全体像

```mermaid
flowchart LR
    RAW["public/drawings (46件)<br/>public/exercises (290件)"] -->|"Step 1"| DAG["verify_theorem_dag.mjs<br/>→ work/theorem_dag.json"]
    RAW -->|"Step 2a (任意)"| AUG["augment_drawings.py<br/>相似変換水増し JSON"]
    RAW -->|"Step 2b"| DS["generate_dataset.py<br/>512×512 PNG + .f16z"]
    AUG -.-> DS
    RAW -->|"Step 2c"| BP["build_backplay_traces.py<br/>Backplay trace.json 群"]
    RAW -->|"Step 2d"| TPL["train_alphazero.py --export-templates<br/>定理テンプレート PNG + catalog.json"]
    DS -->|"Step 3"| TR["train_alphazero.py<br/>→ best.pt / last.pt"]
    TPL --> TR
    TR -->|"Step 4a"| EV["eval_visual_student.py<br/>統一 PUCT MCTS 評価"]
    DAG --> EV
    EV -->|"Step 4b"| CMP["compare_eval_runs.py<br/>Run 比較レポート"]
    EV -->|"Step 4c"| DST["distill_trajectories.py<br/>剪定・蒸留 + 定理FB"]
    DST -.->|"再学習 / 次ラウンド"| TR
    TR -->|"Step 5"| SL["run_self_learning.py<br/>PLR × EXP3 × 教師RL 共進化"]
    BP --> SL
    TPL --> SL
```

#### 前提環境と運用ルール

> **重要事項**
> - **入力対象データの厳守**：AI の学習・評価・DAG 検証の入力は **`public/drawings` と `public/exercises` のみ**とし、`public/tutorials` や `public/i18n` を混ぜないでください。
> - **非互換変更時の再生成**：ツールバー構成（18 ツール）や英語パスを変更した後は、旧チェックポイント・旧 `.f16z`・旧テンプレート・旧 [`theorem_dag.json`](../work/theorem_dag.json) を使い回さず、Step 1〜2 からすべて再生成してください。
> - **各スクリプトのオプションと出力形式の詳細**：コマンドラインオプション一覧および生成ファイル（[`theorem_dag.json`](../work/theorem_dag.json)、`workspace_samples.json`、`trace.json`、`eval_result.json` 等）の正確なフォーマット定義は、**各スクリプトファイルの先頭コメント**（および `npm run docs` で生成される API ドキュメント）に記載しています。
> - **必要ランタイム**：
>   - Node.js 22 系＋`npm install` 済み（`@napi-rs/canvas` による Chromium レス高速描画を使用）。
>   - Python 3.12 系＋`torch`, `numpy`, `pillow`（仮想環境 `.venv` 利用推奨）。
>   - **GTX 1070（Pascal `sm_61`）など旧世代 GPU の注意**：最新の CUDA 12.6+ 向け PyTorch は `sm_61` 非対応のため、ローカル GPU 実行時は `pip install torch==2.6.0 --index-url https://download.pytorch.org/whl/cu124` を使用してください（RTX 20 系以降なら最新 CUDA 版で可）。
> - **メモリと並列数（`--workers`）の目安**：Node Skia ワーカーは 1 プロセスあたり数百 MB を消費するため、RAM 8 GB クラスの PC では **`--workers 2`〜`3`** を推奨します。

#### 実行環境に応じて調整するオプション一覧

各スクリプトの標準入出力フォルダ／ファイル（`public/drawings`, `public/exercises`, `work/...`）はすべて既定値として統一されているため省略できます。以下の**ハードウェア／実行環境に依存するオプションのみ**、お使いの PC や Colab GPU に合わせて指定してください。

| オプション | 対象ステップ | ローカル PC（RAM 8GB / GTX 1070 8GB）目安 | Colab Pro（L4 24GB / A100 40GB）目安 | 説明 |
|---|---|---|---|---|
| `--workers` | Step 2b, 2c, 4a, 4c, 5 | `2`〜`3` | `4`〜`8` | 並列 Node Skia ワーカー数（1 プロセス数百 MB 消費。メモリ不足時は減らす） |
| `--batch-size` / `--train-batch-size` | Step 3, 5 | `4`〜`8` | `12`（L4） / `16`（A100） | GPU VRAM に応じた 1 ステップあたりバッチサイズ |
| `--num-workers` / `--train-num-workers` | Step 3, 5 | `2` | `4`〜`6` | PyTorch `DataLoader` の非同期先読み CPU ワーカー数（`-1` で CUDA 時 4 / CPU 時 0） |

---

#### Step 1：定理依存 DAG の検証と出力

全 336 件（公理 10・定理 36・演習 290）の公理分離・循環証明ゼロ（`isDag=true`）・全件往復目標達成を一括検証します。

- **使用スクリプト**：[`src/mjs/verify_theorem_dag.mjs`](../src/mjs/verify_theorem_dag.mjs)（オプション・出力形式・サマリー説明は先頭コメント参照）
- **既定入力**：`public/drawings/`（46 件）、`public/exercises/`（290 件）
- **既定出力テキストファイル**：[`work/theorem_dag.json`](../work/theorem_dag.json)

```bash
# DAG 検証 + work/theorem_dag.json 出力（高速・数秒）
node src/mjs/verify_theorem_dag.mjs

# 全 336 件の往復目標達成チェックも含める場合
node src/mjs/verify_theorem_dag.mjs --check-goals
```

---

#### Step 2：学習データ・Backplay トレース・定理テンプレート生成（ローカル CPU + Node Skia）

すべて CPU＋Node.js（`@napi-rs/canvas`）処理であり GPU を使わないため、**ローカル PC で実行する**のが最も高速かつ安全です（通常は `--skip-existing` を付けずに実行し、途中中断からの再開や新規問題の差分追加時のみ `--skip-existing` を付与してください）。

- **Step 2a（任意・相似変換水増し）**
  - スクリプト：[`src/py/data/augment_drawings.py`](../src/py/data/augment_drawings.py)
  - 既定入力：`public/drawings/`・`public/exercises/`
  - 既定出力テキストファイル：[`work/drawings_augmented_manifest.json`](../work/drawings_augmented_manifest.json)、`work/drawings_augmented/` 配下の水増し JSON 群
- **Step 2b（512×512 画像＋`.f16z` ターゲットマップ生成）**
  - スクリプト：[`src/py/data/generate_dataset.py`](../src/py/data/generate_dataset.py)
  - 既定入力：`public/drawings/`・`public/exercises/`（水増し版を使う場合のみ `--input work/drawings_augmented` を指定）
  - 既定出力テキストファイル：[`work/dataset_workspace/summary.json`](../work/dataset_workspace/summary.json)、各問題配下の `workspace_samples.json`（＋PNG / `.f16z`）
- **Step 2c（Backplay 逆算トレース生成）**
  - スクリプト：[`src/py/data/build_backplay_traces.py`](../src/py/data/build_backplay_traces.py)
  - 既定入力：`public/drawings/`・`public/exercises/`
  - 既定出力テキストファイル：[`work/backplay_traces/traces_index.json`](../work/backplay_traces/traces_index.json)、各問題配下の `trace.json`
- **Step 2d（全公理・定理テンプレート PNG 出力）**
  - スクリプト：[`src/py/train/train_alphazero.py`](../src/py/train/train_alphazero.py)（内部ヘルパー：[`src/py/env/dataset_utils.py`](../src/py/env/dataset_utils.py)）
  - 既定入力：`public/drawings/`（46 件）
  - 既定出力テキストファイル：[`work/theorem_templates/catalog.json`](../work/theorem_templates/catalog.json)（＋`th_XXX_hyp.png` / `th_XXX_goal.png`）

```bash
# Step 2a (任意): 2D 相似変換で JSON を水増し（鏡映なし、既定 5 バリエーション）
python3 src/py/data/augment_drawings.py

# Step 2b: 512x512 統合画面 + 128x128 距離場ターゲットマップ生成（--workers は環境に合わせて調整）
# （途中再開・差分追加時のみ --skip-existing を付与）
python3 src/py/data/generate_dataset.py --workers 2

# Step 2c: Backplay 逆算カリキュラム用トレース生成（--workers は環境に合わせて調整）
# （途中再開・差分追加時のみ --skip-existing を付与）
python3 src/py/data/build_backplay_traces.py --workers 2

# Step 2d: 全公理・定理テンプレート PNG 出力
python3 src/py/train/train_alphazero.py --export-templates
```

---

#### Step 3：統合モデル（`UnifiedAlphaZeroNet`）の学習

Click Policy・Theorem/Axiom OBB・Value（および任意で KL-GRPO）を単一コマンドでマルチタスク学習します。

- **使用スクリプト**：[`src/py/train/train_alphazero.py`](../src/py/train/train_alphazero.py)（オプション・出力形式・サマリー説明は先頭コメント参照）
- **既定入力テキストファイル**：[`work/dataset_workspace/summary.json`](../work/dataset_workspace/summary.json) 配下の `workspace_samples.json` 群、[`work/theorem_templates/catalog.json`](../work/theorem_templates/catalog.json)（追加学習時：[`work/dataset_distilled/distill_summary.json`](../work/dataset_distilled/distill_summary.json) 配下・`work/theorem_fb/` 配下の `meta.json` 群）
- **既定出力テキストファイル**：[`work/checkpoints/unified/train_summary.json`](../work/checkpoints/unified/train_summary.json)（およびバイナリ `best.pt` / `last.pt`）

```bash
# 1. 件数と構成の事前確認（GPU 不要・数秒で完了）
python3 src/py/train/train_alphazero.py --dry-run

# 2. マルチタスク本学習（--batch-size / --num-workers は GPU/CPU 環境に合わせて調整）
python3 src/py/train/train_alphazero.py --epochs 60 --batch-size 12 --num-workers 4

# 3. 蒸留データ・定理フィードバックを加えた追加学習（別ディレクトリへ保存する場合）
python3 src/py/train/train_alphazero.py \
    --extra-dataset-dir work/dataset_distilled --extra-repeat 2 \
    --theorem-feedback-dir work/theorem_fb \
    --init-from work/checkpoints/unified/best.pt \
    --output-dir work/checkpoints/unified_r2 \
    --epochs 20 --batch-size 12 --num-workers 4 --lr 1e-4
```

##### ローカル生成 ⇔ Colab Pro GPU 学習の分業手順（統合ノートブック [`src/py/train/colab_pipeline.ipynb`](../src/py/train/colab_pipeline.ipynb)）
数万個の小ファイル（PNG / `.f16z`）を Google Drive マウント（FUSE）上で直接読むと極端に遅くなるため、無圧縮 `tar` で 1 ファイルに固めて Drive へ配置し、統合ノートブック [`src/py/train/colab_pipeline.ipynb`](../src/py/train/colab_pipeline.ipynb) で `/content/sakuzu`（ローカル SSD）へ展開して実行します（Step 3・Step 4・Step 5 を 1 本で実行でき、全ステップの途中経過をリアルタイム表示します）。
1. **ローカルで梱包**：
   ```bash
   # Step 3（学習）のみの場合
   tar --exclude='__pycache__' --exclude='*.pyc' -cf work/colab_bundle.tar \
       src/__init__.py src/py public/drawings \
       work/theorem_dag.json work/theorem_templates work/dataset_workspace

   # Step 4 / Step 5（MCTS 評価・自己学習）も Colab で実行する場合（フルバンドル）
   tar --exclude='__pycache__' --exclude='*.pyc' -cf work/colab_bundle.tar \
       package.json package-lock.json tsconfig.json \
       src/__init__.py src/py src/ts src/mjs \
       public/drawings public/exercises \
       work/theorem_dag.json work/theorem_templates work/dataset_workspace work/backplay_traces
   ```
2. **Google Drive へ配置**：`work/colab_bundle.tar` を `MyDrive/sakuzu/colab_bundle.tar` にアップロード。
3. **Colab Pro（L4 / A100）で [`src/py/train/colab_pipeline.ipynb`](../src/py/train/colab_pipeline.ipynb) を実行**：
   - セル 1〜2（共通）：GPU 自動チューニング・Drive マウント・`/content/sakuzu` 展開・`--dry-run` 確認。
   - セル 3（Step 4/5 のみ）：Node.js 22＋`npm ci` セットアップ（Step 3 のみ時はスキップ）。
   - セル 4〜6：必要な Step を実行（既定 60 秒おきにエポック内ステップ％・損失・ETA をリアルタイム表示し、保存先のみ Drive へ毎エポック永続化）。
   - セル 7〜8：学習曲線グラフ表示・`AUTO_UNASSIGN=True` 時の完了後自動解放。
4. **ローカルへ回収**：学習完了後、`best.pt` と [`work/checkpoints/unified/train_summary.json`](../work/checkpoints/unified/train_summary.json) をローカルの `work/checkpoints/unified/` へ配置して Step 4 へ進みます。

---

#### Step 4：統一 PUCT MCTS 評価・比較・軌跡蒸留

- **Step 4a（評価・MCTS 探索）**
  - スクリプト：[`src/py/train/eval_visual_student.py`](../src/py/train/eval_visual_student.py)
  - 既定入力テキストファイル：`public/drawings/`、[`work/theorem_dag.json`](../work/theorem_dag.json)（Backplay 時：[`work/backplay_traces/traces_index.json`](../work/backplay_traces/traces_index.json) 配下の `trace.json`）、既定チェックポイント `work/checkpoints/unified/best.pt`
  - 既定出力テキストファイル：[`work/eval_runs/mcts_v1/summary.json`](../work/eval_runs/mcts_v1/summary.json)、各問題配下の `eval_result.json`（rollout モード時は [`work/eval_runs/mcts_v1/rollouts_index.json`](../work/eval_runs/mcts_v1/rollouts_index.json)）
- **Step 4b（複数 Run の比較レポート生成）**
  - スクリプト：[`src/py/train/compare_eval_runs.py`](../src/py/train/compare_eval_runs.py)
  - 入力テキストファイル：比較対象各 Run の [`work/eval_runs/mcts_v1/summary.json`](../work/eval_runs/mcts_v1/summary.json) および `eval_result.json` 群（比較したい Run ディレクトリを引数指定）
  - 出力テキストファイル：[`work/eval_runs/compare.md`](../work/eval_runs/compare.md)、[`work/eval_runs/compare.csv`](../work/eval_runs/compare.csv)
- **Step 4c（依存グラフ剪定＋蒸留データ生成）**
  - スクリプト：[`src/py/train/distill_trajectories.py`](../src/py/train/distill_trajectories.py)
  - 既定入力テキストファイル：[`work/eval_runs/mcts_v1/summary.json`](../work/eval_runs/mcts_v1/summary.json) 配下の `eval_result.json` 群
  - 既定出力テキストファイル：[`work/dataset_distilled/distill_summary.json`](../work/dataset_distilled/distill_summary.json)、`clean/`・`mcts_policy/`・`failed_value/` 配下の `workspace_samples.json`、定理フィードバック `work/theorem_fb/` 配下の `meta.json` 群

```bash
# Step 4a: 統一 PUCT MCTS で評価（--workers は環境に合わせて調整）
python3 src/py/train/eval_visual_student.py --workers 2 --no-save-images

# Step 4a (Backplay 例): ゴールから残り 3 クリック地点から探索
python3 src/py/train/eval_visual_student.py \
    --backplay-trace-dir work/backplay_traces \
    --remaining-clicks 3 --backplay-auto-max-steps \
    --output work/eval_runs/backplay_n3 --workers 2 --no-save-images

# Step 4b: 複数評価 Run の比較レポート生成（比較対象 Run を指定）
python3 src/py/train/compare_eval_runs.py \
    greedy=work/eval_runs/greedy_v1 \
    mcts=work/eval_runs/mcts_v1 \
    --only-diff --markdown work/eval_runs/compare.md --csv work/eval_runs/compare.csv

# Step 4c: 成功軌跡の依存グラフ剪定＋多峰性 MCTS 蒸留＋定理フィードバック出力
python3 src/py/train/distill_trajectories.py --use-mcts-policy --workers 2 --overwrite
```

---

#### Step 5：自動カリキュラム自己学習ループ

1 ラウンドごとに「教師 RL 問題生成 → PLR バッチ出題＆MCTS 探索 → 依存グラフ剪定＆蒸留 → マルチタスク更新 → ホールドアウト評価＆PLR/EXP3/教師 GRPO 更新」を自動反復します。

- **使用スクリプト**：[`src/py/train/run_self_learning.py`](../src/py/train/run_self_learning.py)（内部で [`teacher_rl.py`](../src/py/train/teacher_rl.py)・[`eval_visual_student.py`](../src/py/train/eval_visual_student.py)・[`distill_trajectories.py`](../src/py/train/distill_trajectories.py)・[`train_alphazero.py`](../src/py/train/train_alphazero.py) を呼び出し）
- **既定入力テキストファイル**：`public/drawings/`・`public/exercises/`、[`work/dataset_workspace/summary.json`](../work/dataset_workspace/summary.json) 配下、[`work/theorem_templates/catalog.json`](../work/theorem_templates/catalog.json)、[`work/backplay_traces/traces_index.json`](../work/backplay_traces/traces_index.json)、再開時は [`work/self_learning/self_learning_state.json`](../work/self_learning/self_learning_state.json)
- **既定出力テキストファイル**：[`work/self_learning/self_learning_state.json`](../work/self_learning/self_learning_state.json)、[`work/self_learning/teacher_policy.json`](../work/self_learning/teacher_policy.json)、各ラウンドの `work/self_learning/round_XXXX/plr_plan.json`

```bash
# 既定パスで自己学習ループを実行（並列数・バッチサイズは環境に合わせて調整）
python3 src/py/train/run_self_learning.py \
    --rounds 10 --workers 2 --train-batch-size 12 --train-num-workers 4
```

---

#### Step 6：教師 RL 問題生成器の単体実行

通常は Step 5 から自動呼び出しされますが、未知問題の生成確認や PAIRED GRPO 更新の単体実行も可能です。

- **使用スクリプト**：[`src/py/train/teacher_rl.py`](../src/py/train/teacher_rl.py)（バックエンドワーカー：[`src/mjs/teacher_problem_worker.mjs`](../src/mjs/teacher_problem_worker.mjs)）
- **既定入力テキストファイル**：[`work/teacher_policy.json`](../work/teacher_policy.json)、（PAIRED 更新時）[`work/teacher_samples/teacher_batch.json`](../work/teacher_samples/teacher_batch.json)・[`work/eval_runs/teacher_eval/summary.json`](../work/eval_runs/teacher_eval/summary.json)
- **既定出力テキストファイル**：[`work/teacher_policy.json`](../work/teacher_policy.json)、[`work/teacher_samples/teacher_batch.json`](../work/teacher_samples/teacher_batch.json)、`work/teacher_samples/` 配下の生成問題 JSON 群

```bash
# 未知の version 4 幾何問題を既定 8 問生成し、ブートストラップ報酬で 1 回更新
python3 src/py/train/teacher_rl.py --bootstrap-update

# 生徒の評価結果を使って PAIRED GRPO 更新を実行
python3 src/py/train/teacher_rl.py --update-batch-meta work/teacher_samples/teacher_batch.json
```

---

## 6. アイコン・ディレクトリ・モジュールの説明

### 6.1 アイコン一覧

現行ソースコードから `public/plane/images/` を参照しているアクティブなアイコンを機能別にまとめます。  
（※`public/plane/images/` 内には旧バージョンの廃止機能向け画像ファイルが一部残存していますが、以下は現行 UI で実際に使用されているものです）

#### (1) 左作図ツールバー（ブラウザ 17 ツール ＋ AI 専用 18 番目）
ブラウザ画面の並び順（[`src/ts/interaction/tool.ts`](../src/ts/interaction/tool.ts)）は、AI 512×512 統合画面の上部ツールバー（[`src/ts/ai/ai_tool_specs.ts`](../src/ts/ai/ai_tool_specs.ts)）の 1〜17 番目と完全一致します（18 番目は AI 専用の `TheoremApply`）。

| 順 | 画像 | ファイル名 | ツールクラス名 | 名称・機能 |
|---:|:---:|---|---|---|
| 1 | <img src="../public/plane/images/selection.png" alt="選択" width="32" height="32"> | `selection.png` | `SelectionTool` | **選択**：図形を選択、線の種類変更、点のドラッグ移動 |
| 2 | <img src="../public/plane/images/point.png" alt="点" width="32" height="32"> | `point.png` | `PointBuilder` | **点**：自由点、または直線・円上の束縛点を作成 |
| 3 | <img src="../public/plane/images/line_segment.png" alt="線分" width="32" height="32"> | `line_segment.png` | `LineSegmentBuilder` | **線分**：2 点を結ぶ線分を作成（線種バーでも共有） |
| 4 | <img src="../public/plane/images/polygon.png" alt="多角形" width="32" height="32"> | `polygon.png` | `PolygonBuilder` | **多角形**：3 頂点以上を順に選び始点再クリックで閉じる |
| 5 | <img src="../public/plane/images/circle_by_point.png" alt="中心と通過点の円" width="32" height="32"> | `circle_by_point.png` | `CircleByPointBuilder` | **中心と通過点の円**：中心と円周上の 1 点から円を作成 |
| 6 | <img src="../public/plane/images/circle_by_radius.png" alt="半径指定の円" width="32" height="32"> | `circle_by_radius.png` | `CircleByRadiusBuilder` | **半径指定の円**：中心と寸法記号から円を作成 |
| 7 | <img src="../public/plane/images/angle.png" alt="角記号" width="32" height="32"> | `angle.png` | `AngleBuilder` | **角記号**：交わる 2 直線の反時計回りの角記号を作成 |
| 8 | <img src="../public/plane/images/length_symbol.png" alt="寸法記号" width="32" height="32"> | `length_symbol.png` | `LengthSymbolBuilder` | **寸法記号**：線分または 2 点間の長さ記号を作成 |
| 9 | <img src="../public/plane/images/intersection.png" alt="交点" width="32" height="32"> | `intersection.png` | `IntersectionBuilder` | **交点**：直線同士・直線と円・円同士の交点を作成 |
| 10 | <img src="../public/plane/images/parallel_line.png" alt="平行線" width="32" height="32"> | `parallel_line.png` | `ParallelLineBuilder` | **平行線**：基準直線に平行で指定点を通る直線を作成 |
| 11 | <img src="../public/plane/images/perpendicular_line.png" alt="垂線" width="32" height="32"> | `perpendicular_line.png` | `PerpendicularLineBuilder` | **垂線**：基準直線に垂直で指定点を通る直線を作成 |
| 12 | <img src="../public/plane/images/equality_constraint.png" alt="等長・等角拘束" width="32" height="32"> | `equality_constraint.png` | `EqualityConstraintBuilder` | **等長・等角拘束**：2 寸法記号または 2 角記号の等しさを拘束 |
| 13 | <img src="../public/plane/images/parallel_constraint.png" alt="平行拘束" width="32" height="32"> | `parallel_constraint.png` | `ParallelConstraintBuilder` | **平行拘束**：2 直線が平行になる拘束を設定 |
| 14 | <img src="../public/plane/images/perpendicular_constraint.png" alt="垂直拘束" width="32" height="32"> | `perpendicular_constraint.png` | `PerpendicularConstraintBuilder` | **垂直拘束**：2 直線が垂直になる拘束を設定 |
| 15 | <img src="../public/plane/images/pseudo_equation.png" alt="疑似数式" width="32" height="32"> | `pseudo_equation.png` | `PseudoEquationBuilder` | **疑似数式**：種別を選び図形から関係カード（8 種）を作成 |
| 16 | <img src="../public/plane/images/algebra_deduction.png" alt="代数導出" width="32" height="32"> | `algebra_deduction.png` | `AlgebraBuilder` | **代数導出**：2 枚の疑似数式カード等から新しい関係を導出 |
| 17 | <img src="../public/plane/images/bullet_list.png" alt="場合分け" width="32" height="32"> | `bullet_list.png` | `CaseSplitBuilder` | **場合分け**：円または直線に対する点の位置関係で 3 分岐 |
| 18 | （AI 専用ベクター描画） | [`ai_icons.ts`](../src/ts/ai/ai_icons.ts) 内描画 | `TheoremApply` | **定理適用（AI ツールバー専用）**：AI 画面で定理適用モードへ遷移 |

#### (2) 疑似数式カード種別ダイアログ（8 種：[`src/ts/interaction/reasons.ts`](../src/ts/interaction/reasons.ts)）

| 画像 | ファイル名 | 列挙値 (`PseudoEquationKind`) | 内容 |
|:---:|---|---|---|
| <img src="../public/plane/images/sum_of_angles_is_pi.png" alt="平角" width="32" height="32"> | `sum_of_angles_is_pi.png` | `angle_sum_pi` | 角の和が $180^\circ$（$\pi$） |
| <img src="../public/plane/images/perpendicular_line.png" alt="直角" width="32" height="32"> | `perpendicular_line.png` | `angle_sum_right` | 角の和が $90^\circ$（直角・余角） |
| <img src="../public/plane/images/sum_of_interior_angles_of_quadrilateral_is_2pi.png" alt="周角" width="32" height="32"> | `sum_of_interior_angles_of_quadrilateral_is_2pi.png` | `angle_sum_2pi` | 角の和が $360^\circ$（周角） |
| <img src="../public/plane/images/sum_of_angles_is_equal.png" alt="角の分割和" width="32" height="32"> | `sum_of_angles_is_equal.png` | `angle_sum_equal` | 角の分割和（$a + b = c$） |
| <img src="../public/plane/images/sum_of_lengths_is_equal.png" alt="長さの分割和" width="32" height="32"> | `sum_of_lengths_is_equal.png` | `length_sum_equal` | 長さの分割和（$a + b = c$） |
| <img src="../public/plane/images/polygon.png" alt="面積の分割和" width="32" height="32"> | `polygon.png` | `area_sum_equal` | 面積の分割和（$A + B = C$） |
| <img src="../public/plane/images/triangle_congruence.png" alt="平行四辺形の半分" width="32" height="32"> | `triangle_congruence.png` | `area_half_equal` | 平行四辺形の半分（$2T = P$） |
| <img src="../public/plane/images/triangle_similarity.png" alt="線分の比" width="32" height="32"> | `triangle_similarity.png` | `length_ratio` | 線分の比（$a : b = c : d$） |

#### (3) 上部メニューバー・ハンバーガーメニュー・線種バー（[`src/ts/ui/workspace_dom.ts`](../src/ts/ui/workspace_dom.ts)）

| 画像 | ファイル名 | 配置 | 名称・機能 |
|:---:|---|---|---|
| <img src="../public/plane/images/hamburger.png" alt="メニュー" width="32" height="32"> | `hamburger.png` | 上部バー | ハンバーガーメニュー開閉 |
| <img src="../public/plane/images/theorem_start.png" alt="定理開始" width="32" height="32"> | `theorem_start.png` | 上部バー | 定理の仮定終了位置（`theoremStartIndex`）を記録 |
| <img src="../public/plane/images/theorem_finish.png" alt="定理完了" width="32" height="32"> | `theorem_finish.png` | 上部バー | 定理の主張（結論）図形の選択ツールへ切替 |
| <img src="../public/plane/images/theorem_list.png" alt="定理一覧" width="32" height="32"> | `theorem_list.png` | 上部バー | 定理一覧を開きポップアップで適用 |
| <img src="../public/plane/images/undo.png" alt="元に戻す" width="32" height="32"> | `undo.png` | 上部バー | 直前の操作を元に戻す |
| <img src="../public/plane/images/redo.png" alt="やり直す" width="32" height="32"> | `redo.png` | 上部バー | 元に戻した操作をやり直す |
| <img src="../public/plane/images/play.png" alt="再生" width="32" height="32"> | `play.png` | 上部バー | 操作履歴を通常速度で再生 |
| <img src="../public/plane/images/stop.png" alt="停止" width="32" height="32"> | `stop.png` | 上部バー | 操作履歴の再生を停止 |
| <img src="../public/plane/images/fast_forward.png" alt="早送り" width="32" height="32"> | `fast_forward.png` | 上部バー | 操作履歴を早送り再生 |
| <img src="../public/plane/images/line_segment.png" alt="線分" width="32" height="32"> | `line_segment.png` | 線種バー | 選択中の線を線分へ変更 |
| <img src="../public/plane/images/line.png" alt="直線" width="32" height="32"> | `line.png` | 線種バー | 選択中の線を直線へ変更 |
| <img src="../public/plane/images/half_line_1.png" alt="半直線" width="32" height="32"> | `half_line_1.png` | 線種バー | 選択中の線を半直線（始点→終点方向）へ変更 |
| <img src="../public/plane/images/half_line_2.png" alt="逆向き半直線" width="32" height="32"> | `half_line_2.png` | 線種バー | 選択中の線を逆向き半直線へ変更 |
| <img src="../public/plane/images/drawing_list.png" alt="作図一覧" width="32" height="32"> | `drawing_list.png` | メニュー内 | 保存済み作図一覧から読み込み |
| <img src="../public/plane/images/open_drawing.png" alt="作図を開く" width="32" height="32"> | `open_drawing.png` | メニュー内 | ローカルの JSON ファイルを選択して読み込み |
| <img src="../public/plane/images/save_drawing.png" alt="作図を保存" width="32" height="32"> | `save_drawing.png` | メニュー内 | 現在の作図を名前付き JSON として保存 |
| <img src="../public/plane/images/axis.png" alt="座標軸" width="32" height="32"> | `axis.png` | メニュー内 | 座標軸の表示切替 |
| <img src="../public/plane/images/grid.png" alt="方眼" width="32" height="32"> | `grid.png` | メニュー内 | 方眼（グリッド）の表示切替 |
| <img src="../public/plane/images/snap_to_grid.png" alt="格子吸着" width="32" height="32"> | `snap_to_grid.png` | メニュー内 | 格子吸着（Snap to Grid）の有効/無効切替 |
| <img src="../public/plane/images/language.png" alt="言語" width="32" height="32"> | `language.png` | メニュー内 | 表示・音声言語の選択ダイアログを開く |
| <img src="../public/plane/images/tutorial.png" alt="チュートリアル" width="32" height="32"> | `tutorial.png` | メニュー内 | 左ペインのチュートリアル UI を開閉 |

#### (4) 定理適用ポップアップ＆履歴・再生ポインター（[`src/ts/app/drawings.ts`](../src/ts/app/drawings.ts)・[`shape_history.ts`](../src/ts/ui/shape_history.ts)・[`playback_context.ts`](../src/ts/interaction/playback_context.ts)）

| 画像 | ファイル名 | 用途 | 機能 |
|:---:|---|---|---|
| <img src="../public/plane/images/flip_vertical.png" alt="上下反転" width="32" height="32"> | `flip_vertical.png` | 定理ポップアップ | 定理図形を上下反転 |
| <img src="../public/plane/images/flip_horizontal.png" alt="左右反転" width="32" height="32"> | `flip_horizontal.png` | 定理ポップアップ | 定理図形を左右反転 |
| <img src="../public/plane/images/move.png" alt="移動" width="32" height="32"> | `move.png` | 定理ポップアップ | 定理ポップアップの移動操作モード |
| <img src="../public/plane/images/rotate.png" alt="回転" width="32" height="32"> | `rotate.png` | 定理ポップアップ | 定理図形の回転操作モード |
| <img src="../public/plane/images/match_search.png" alt="対応を探索" width="32" height="32"> | `match_search.png` | 定理ポップアップ | 1:1 対応のバックトラック探索を実行 |
| <img src="../public/plane/images/apply_theorem.png" alt="定理を適用" width="32" height="32"> | `apply_theorem.png` | 定理ポップアップ | 仮定検証を通過した定理主張を作図へ適用 |
| <img src="../public/plane/images/clear_match.png" alt="対応クリア" width="32" height="32"> | `clear_match.png` | 定理ポップアップ | 手動指定・探索結果の対応付けを解除 |
| <img src="../public/plane/images/statement.png" alt="定理適用履歴" width="32" height="32"> | `statement.png` | 図形履歴 | 適用された定理（`TheoremApplication`）の履歴ボタン |
| <img src="../public/plane/images/pointer_move.png" alt="移動ポインター" width="32" height="32"> | `pointer_move.png` | 再生表示 | 操作再生時に次のクリック位置へ移動するポインター |
| <img src="../public/plane/images/pointer.png" alt="操作位置ポインター" width="32" height="32"> | `pointer.png` | 再生表示 | 操作再生時のクリック位置を示すポインター |

---

### 6.2 ディレクトリ構成

```text
sakuzu/
├── index.html                  # アプリケーション HTML エントリポイント
├── package.json                # npm スクリプト・依存定義（Vite, TypeScript, @napi-rs/canvas）
├── tsconfig.json               # TypeScript 設定・パスエイリアス（@plane, @i18n 等）
├── vite.config.ts              # Vite ビルド・開発サーバー設定
├── local_files_plugin.ts       # 開発サーバー用ローカル作図ファイル一覧／保存 API プラグイン
├── AGENTS.md / CODING_RULES.md # AI エージェント・開発者向けコーディング規約
├── docs/
│   └── overview.md             # 本ドキュメント（プロジェクト総合資料）
├── public/
│   ├── drawings/               # 公理 10 件（00_axioms/）＋ 定理 36 件（AI 学習・DAG 検証対象）
│   ├── exercises/              # 演習問題 290 件（AI 学習・評価対象）
│   ├── tutorials/              # チュートリアル 2 コース 12 レッスン＋日英辞書（AI 学習対象外）
│   ├── i18n/                   # UI 多言語辞書 locales/（eng.json, jpn.json）＋旧翻訳テキスト（AI 学習対象外）
│   └── plane/images/           # UI・ツール・ダイアログ用アイコン PNG 群
├── src/
│   ├── plane.css               # 画面全体・ツールバー・チュートリアル用スタイルシート
│   ├── ts/                     # ブラウザ／ヘッドレス共通の TypeScript 本体（64 ファイル）
│   ├── mjs/                    # Node.js 実行スクリプト・常駐ワーカー・静的解析（6 ファイル）
│   └── py/                     # AI データ生成・環境アダプタ・モデル・学習／評価（13 ファイル）
├── work/                       # 生成成果物（Doxygen HTML、データセット、チェックポイント、評価結果）
└── tmp/                        # 一時作業ファイル・メモ
```

---

### 6.3 モジュール・ファイル一覧

#### TypeScript 本体（`src/ts/`：全 64 ファイル・循環依存ゼロ）

| フォルダ | ファイル | 責務 |
|---|---|---|
| **ルート** | [`index.ts`](../src/ts/index.ts) | アプリ向けの公開 API 集約 |
| **`base/`** | [`index.ts`](../src/ts/base/index.ts) | 翻訳・音声・2D ベクトル・共通ユーティリティの公開集約 |
| | [`i18n_ui.ts`](../src/ts/base/i18n_ui.ts) | キーベース JSON 辞書（`public/i18n/locales/`）による UI・定理名の多言語化と即時再描画 |
| | [`reading.ts`](../src/ts/base/reading.ts) | 翻訳表と置換を含む読み上げ文管理 |
| | [`speech.ts`](../src/ts/base/speech.ts) | ブラウザ音声合成と早送り時の境界通知・音声言語切替 |
| | [`util.ts`](../src/ts/base/util.ts) | 再生モード・DOM 取得・配列/集合・待機・URL 解析の共通処理 |
| | [`vector.ts`](../src/ts/base/vector.ts) | 2 次元座標・方向を表す `Vec2` ベクトル演算 |
| **`core/`** | [`bootstrap.ts`](../src/ts/core/bootstrap.ts) | 機能間のサービス接続初期化（循環依存回避）および画面・入力イベント配線 |
| | [`display_settings.ts`](../src/ts/core/display_settings.ts) | 図形・記号の既定寸法、線幅、仮定色／証明済色などの表示色定義 |
| | [`entity_base.ts`](../src/ts/core/entity_base.ts) | 作図要素の基底クラス `MathEntity`・識別子・共通属性 |
| | [`enums.ts`](../src/ts/core/enums.ts) | 表示状態（`ShapeMode`）・線種（`LineKind`）・疑似数式種別（`PseudoEquationKind`）定義 |
| | [`env.ts`](../src/ts/core/env.ts) | 1 作図環境の状態・図形 ID マップ・関係・画面・再生・寿命（`AbortController`）管理 |
| | [`geometry_math.ts`](../src/ts/core/geometry_math.ts) | 座標・角度・交点・射影などの純粋な 2D 幾何計算 |
| | [`matrix.ts`](../src/ts/core/matrix.ts) | 2D 連立計算用の行列・逆行列演算 |
| **`entities/`** | [`shape.ts`](../src/ts/entities/shape.ts) | 図形基底 `Shape`・点 `Point`（自由点・束縛点）と基本ユーティリティ |
| | [`line.ts`](../src/ts/entities/line.ts) | 線分／直線／半直線（`LineByPoints`）・平行線・垂線の図形モデル |
| | [`circle.ts`](../src/ts/entities/circle.ts) | 円（`CircleByPoint`, `CircleByRadius`）および円弧基底と偏角計算 |
| | [`polygon.ts`](../src/ts/entities/polygon.ts) | 多角形・三角形の図形モデルと面積マーク設定 |
| | [`intersections.ts`](../src/ts/entities/intersections.ts) | 2 直線・直線と円・2 円の交点構成図形 |
| | [`dimension_symbol.ts`](../src/ts/entities/dimension_symbol.ts) | 角記号（`Angle`）・寸法記号（`LengthSymbol`）の描画と幾何関係更新 |
| | [`constraint.ts`](../src/ts/entities/constraint.ts) | 等長・等角・平行・垂直拘束の登録と逐次座標補正ソルバー |
| | [`statement.ts`](../src/ts/entities/statement.ts) | 理由・対象図形を持つ記述クラスと強調・読み上げ表示 |
| | [`case_tree.ts`](../src/ts/entities/case_tree.ts) | 場合分け木構造モデル・状態集約・キャンバス右上への描画とヒットテスト |
| **`relations/`** | [`equivalence_store.ts`](../src/ts/relations/equivalence_store.ts) | 変更履歴（`relationLogs`）対応の汎用同値類ストア・二部同値類ストア |
| | [`relation_history.ts`](../src/ts/relations/relation_history.ts) | Undo/Redo 用の変更記録付きコレクション（`MySet` / `MyArray` / `MyMap`） |
| | [`relations.ts`](../src/ts/relations/relations.ts) | 所属・等長・等角・平行・垂直・等積・大小関係の登録と検索 |
| **`deduction/`** | [`pseudo_equation.ts`](../src/ts/deduction/pseudo_equation.ts) | 疑似数式（局所図カード）の本体クラスと幾何関係登録 |
| | [`pseudo_equation_deduction.ts`](../src/ts/deduction/pseudo_equation_deduction.ts) | 角・長さ・面積・比例の疑似数式生成および和等式推論ロジック |
| | [`pseudo_equation_render.ts`](../src/ts/deduction/pseudo_equation_render.ts) | 疑似数式カードの配置計算・当たり判定・Canvas 2D 描画 |
| | [`algebra_deduction.ts`](../src/ts/deduction/algebra_deduction.ts) | 疑似数式カード同士の代数消去・比例合成・比例 $\Leftrightarrow$ 等積変換 |
| **`theorem/`** | [`predicate_types.ts`](../src/ts/theorem/predicate_types.ts) | 幾何述語・証明目標・性質候補・エンティティ索引の共通型定義 |
| | [`predicates.ts`](../src/ts/theorem/predicates.ts) | 全幾何述語の抽出・写像・論理検証・適用・目標評価を一元化する述語レジストリ |
| | [`entity_mapping.ts`](../src/ts/theorem/entity_mapping.ts) | 作図環境の事前索引・座標フォールバック付き参照（`Goal*Ref`）・$G_A \to G_B$ 図形写像 |
| | [`theorem_matching.ts`](../src/ts/theorem/theorem_matching.ts) | 同一座標系上の定理図形 $G_A$ と作図図形 $G_B$ のバックトラック 1:1 対応付け |
| | [`theorem_apply.ts`](../src/ts/theorem/theorem_apply.ts) | 1:1 対応に基づく仮定厳密検証と主張適用（`TheoremApplication`） |
| | [`theorem_goal.ts`](../src/ts/theorem/theorem_goal.ts) | 仮定状態と完了状態の差分から証明目標を抽出・自動達成判定 |
| | [`proof_pruner.ts`](../src/ts/theorem/proof_pruner.ts) | ゴール図形からの依存グラフ逆向き BFS による不要ステップ剪定 |
| | [`property_discovery.ts`](../src/ts/theorem/property_discovery.ts) | 性質候補の数値探索・自由点微小摂動・不変性検証 |
| **`interaction/`** | [`operation.ts`](../src/ts/interaction/operation.ts) | 操作記録クラス群と `version: 4` JSON の読込・保存 |
| | [`playback.ts`](../src/ts/interaction/playback.ts) | 操作列からの作図再構成・強調・音声再生 |
| | [`playback_context.ts`](../src/ts/interaction/playback_context.ts) | 再生開始位置・再生中ポインター表示の管理 |
| | [`property_context.ts`](../src/ts/interaction/property_context.ts) | 名前から setter を解決する属性適用ヘルパー |
| | [`reasons.ts`](../src/ts/interaction/reasons.ts) | 疑似数式種別コードと説明文・アイコン名の対応表 |
| | [`selection_dialog.ts`](../src/ts/interaction/selection_dialog.ts) | 疑似数式種別などの選択ダイアログ生成と再生入力接続 |
| | [`selection_tools.ts`](../src/ts/interaction/selection_tools.ts) | 図形選択・点ドラッグ・プレビュー回転・定理主張選択ツール群 |
| | [`tool_base.ts`](../src/ts/interaction/tool_base.ts) | 全ツール基底 `Tool` と図形生成基底 `Builder` |
| | [`tool_context.ts`](../src/ts/interaction/tool_context.ts) | 登録ツール一覧の参照・ツール名検索・ツールボタン生成 |
| | [`tool.ts`](../src/ts/interaction/tool.ts) | 17 ツールのクリック／ドラッグ入力処理とツールカタログ登録 |
| **`ui/`** | [`view.ts`](../src/ts/ui/view.ts) | Canvas 座標変換・描画ループ・近傍ヒット判定・Undo/Redo・再計算管理 |
| | [`workspace_dom.ts`](../src/ts/ui/workspace_dom.ts) | メニューバー・ハンバーガーメニュー・線種バー・ツール領域・トースト DOM 生成 |
| | [`canvas_grid.ts`](../src/ts/ui/canvas_grid.ts) | 座標軸・目盛り方眼線の描画と格子吸着座標計算 |
| | [`shape_history.ts`](../src/ts/ui/shape_history.ts) | 右側図形履歴ボタンの生成・強調・再生開始位置接続 |
| **`app/`** | [`main.ts`](../src/ts/app/main.ts) | 独立作図画面の起動エントリポイント・ボタン／ファイル／チュートリアル接続 |
| | [`drawings.ts`](../src/ts/app/drawings.ts) | 名前付き作図の保存・作図一覧読込・定理一覧からのポップアップ適用管理 |
| | [`local_files.ts`](../src/ts/app/local_files.ts) | Vite 開発サーバーのローカルファイル API クライアント |
| | [`language_settings.ts`](../src/ts/app/language_settings.ts) | 表示言語・音声言語の URL／Cookie 復元とダイアログ切替 |
| | [`playback_control.ts`](../src/ts/app/playback_control.ts) | アプリ全体の再生排他制御と停止世代管理 |
| | [`popup_window.ts`](../src/ts/app/popup_window.ts) | ドラッグ移動・左上リサイズ・閉じる操作を備えたポップアップウインドウ |
| | [`tutorial.ts`](../src/ts/app/tutorial.ts) | 左ペインのチュートリアル UI・お手本再生・達成判定・演出・効果音管理 |
| **`ai/`** | [`ai_tool_specs.ts`](../src/ts/ai/ai_tool_specs.ts) | 18 AI ツールの入力スロット・ヒット解決モード・メニュー定義の一元管理 |
| | [`ai_icons.ts`](../src/ts/ai/ai_icons.ts) | 512×512 画面用の非言語ベクターアイコン描画 |
| | [`ai_workspace.ts`](../src/ts/ai/ai_workspace.ts) | 512×512 統合画面（ツールバー・キャンバス・定理 2 分割・ステータスバー）描画と領域解決 |
| | [`ai_target_map.ts`](../src/ts/ai/ai_target_map.ts) | 距離場ベースの `128×128` ターゲットマップ生成と入力ヒント描画 |
| | [`ai_session.ts`](../src/ts/ai/ai_session.ts) | クリックルーティング・定理候補キュー・却下リスト・自動照合適用・リプレイ管理 |

#### Node.js スクリプト・ワーカー（`src/mjs/`：6 ファイル）

| ファイル | 責務 |
|---|---|
| [`verify_theorem_dag.mjs`](../src/mjs/verify_theorem_dag.mjs) | 公理分離・定理依存 DAG（循環証明ゼロ）・全件往復目標達成の一括検証と [`theorem_dag.json`](../work/theorem_dag.json) 出力 |
| [`headless_plane_loader.mjs`](../src/mjs/headless_plane_loader.mjs) | Node.js 上で `src/ts/` をヘッドレス実行するための DOM シム・TS ローダー・再生ヘルパー |
| [`node_env_worker.mjs`](../src/mjs/node_env_worker.mjs) | Chromium レスで `AiProofSession` を常駐実行する JSON-Lines RPC ワーカー（`@napi-rs/canvas` 使用） |
| [`teacher_problem_worker.mjs`](../src/mjs/teacher_problem_worker.mjs) | 教師 RL エージェントの 13 行動作図・拘束・不変性質発見を実行する常駐 RPC ワーカー |
| [`check_module_cycles.mjs`](../src/mjs/check_module_cycles.mjs) | TypeScript 実行時 import/export グラフからの循環依存検出ツール（`npm run check:cycles`） |
| [`generate_docs.mjs`](../src/mjs/generate_docs.mjs) | TS Compiler API と Python `ast` で `src/` の Doxygen 風 HTML ドキュメントを生成（`npm run docs`） |

#### Python AI パイプライン（`src/py/`：13 ファイル）

| フォルダ | ファイル | 責務 |
|---|---|---|
| **`data/`** | [`augment_drawings.py`](../src/py/data/augment_drawings.py) | 相似変換（回転・拡縮・平行移動）による学習用 JSON の水増し |
| | [`generate_dataset.py`](../src/py/data/generate_dataset.py) | Node Skia 常駐ワーカーを用いた 512×512 画像＋`.f16z` ターゲットマップの並列生成 |
| | [`build_backplay_traces.py`](../src/py/data/build_backplay_traces.py) | 1 クリック逆算カリキュラム（Backplay）用の `trace.json`・[`traces_index.json`](../work/backplay_traces/traces_index.json) 生成 |
| **`env/`** | [`sakuzu_env.py`](../src/py/env/sakuzu_env.py) | [`node_env_worker.mjs`](../src/mjs/node_env_worker.mjs) への統一環境アダプタ（`SakuzuEnv`・スナップショット・リプレイ・剪定） |
| | [`theorem_dag.py`](../src/py/env/theorem_dag.py) | [`theorem_dag.json`](../work/theorem_dag.json) の構築・読み込み・循環証明防止フィルタ（`TheoremDag`） |
| | [`unified_model.py`](../src/py/env/unified_model.py) | 共有バックボーン 3 ヘッド統合モデル `UnifiedAlphaZeroNet`（Policy + OBB + Value） |
| | [`dataset_utils.py`](../src/py/env/dataset_utils.py) | 学習・評価で共有するデータセット読み込み・合成定理 OBB 生成・テンプレート出力ヘルパー |
| **`train/`** | [`train_alphazero.py`](../src/py/train/train_alphazero.py) | `UnifiedAlphaZeroNet` 単一マルチタスクトレーナー（Policy + Value + Theorem OBB + KL-GRPO・テンプレート出力対応） |
| | [`eval_visual_student.py`](../src/py/train/eval_visual_student.py) | 統一 PUCT MCTS による評価・探索スクリプト（Backplay・ロールアウト・可視化出力対応） |
| | [`compare_eval_runs.py`](../src/py/train/compare_eval_runs.py) | 複数評価 Run の成功率・Gain/Regression・カテゴリ別比較レポート（Markdown / CSV）生成 |
| | [`distill_trajectories.py`](../src/py/train/distill_trajectories.py) | 探索成功軌跡の依存グラフ逆探索剪定＋多峰性 MCTS ターゲット蒸留 |
| | [`run_self_learning.py`](../src/py/train/run_self_learning.py) | PLR × Discounted EXP3 による自動カリキュラム自己学習オーケストレーター |
| | [`teacher_rl.py`](../src/py/train/teacher_rl.py) | PAIRED / Asymmetric Self-Play 方式の教師 RL 問題生成器（GRPO 更新） |
| | [`colab_pipeline.ipynb`](../src/py/train/colab_pipeline.ipynb) | Colab Pro GPU 用統合ノートブック（Step 3 学習・Step 4 評価/蒸留・Step 5 自己学習・リアルタイム進捗表示・グラフ可視化） |

---

## 7. 用語集

本書に登場する幾何推論・機械学習・探索・実装関連の主な専門用語を簡潔にまとめます。

### 7.1 幾何・推論エンジン関連

| 用語 | 説明 |
|---|---|
| **最小公理カーネル** | 合同・相似・平行線などの幾何法則をプログラムへ直書きせず公理 JSON データへ分離し、カーネル側は結合・同値類・量代数・照合だけを担う最小構成の推論基盤。 |
| **DAG（有向非巡回グラフ）** | 向きのある辺を持ち、どの頂点から辿っても自分へ戻る閉路（循環）が存在しないグラフ。sakuzu では定理間の依存関係に循環証明がないことを検証・保証するために用いる。 |
| **逆向き BFS（幅優先探索）** | 証明のゴール図形を起点に、各図形の依存関係（親図形・根拠操作）を逆方向へ幅優先で辿るグラフ探索。ゴールに無関係な作図・空振り・不要な定理適用を除去する剪定（[`proof_pruner.ts`](../src/ts/theorem/proof_pruner.ts)）に使う。 |
| **ワーシャル・フロイド法** | グラフの全頂点対の到達可能性（推移閉包）を $O(n^3)$ で計算するアルゴリズム。大小関係矛盾検出で $x_1 > x_2 > \dots > x_1$ のような閉路（自己矛盾）を検出するために用いる。 |
| **同値類 / 二部同値類** | 推移律で結ばれる「等しいもの同士の集合」。二部同値類はさらに表側・裏側の 2 集合ペアで管理し、平行⇔垂直や等角⇔補角のような対立関係も同時に自動推論する。 |
| **バックトラック** | 候補を順に試し、条件に反したら直前の分岐へ戻って別候補を試す探索手法。定理側図形（$G_A$）と作図側図形（$G_B$）の 1:1 対応付け（[`theorem_matching.ts`](../src/ts/theorem/theorem_matching.ts)）に用いる。 |
| **頂点摂動テスト** | 作図内の自由点を微小量動かして拘束を再計算し、移動後も保たれる等角・等長・平行・垂直などを「偶然ではない不変の幾何性質」として自動抽出する検証手法（[`property_discovery.ts`](../src/ts/theorem/property_discovery.ts)）。 |

### 7.2 ニューラルネットワーク構造・画像表現関連

| 用語 | 説明 |
|---|---|
| **完全マルコフ画面** | 過去の操作履歴を別メモリで持たなくても、現在の 1 枚の 512×512 画像（＋目標画像）だけを見れば次の最適行動に必要な全状態（選択中ツール・盤面・進行状況）が読み取れる画面設計。 |
| **共有バックボーン・マルチタスク学習** | 1 つの画像エンコーダ／デコーダを複数タスク（Click Policy・Theorem OBB・Value）で共用し同時学習する構成。推論コストを抑えつつ幾何特徴表現を相互強化できる。 |
| **GroupNorm 残差ピラミッド** | 畳み込み層を「残差接続（入力を出力へ足し戻す構造）＋ GroupNorm（チャネルを小グループに分けて正規化する層）」で構成し、解像度を段階的に縮小（512→16）しながら特徴抽出するエンコーダ構造。白背景の疎な線画や小バッチでも BatchNorm より安定して学習できる。 |
| **SiLU（Swish）活性化関数** | $x \cdot \sigma(x)$ で定義される滑らかな非線形活性化関数。ReLU のように負領域で勾配が完全ゼロにならず、残差 CNN や FFN で安定した表現力を得る。 |
| **Pre-LayerNorm** | Attention や FFN の**前**に LayerNorm を置き、残差経路をそのまま通す正規化配置。深い層や学習初期でも勾配伝播が安定しやすい。 |
| **転置畳み込み（`ConvTranspose2d`）** | 特徴マップの空間解像度を拡大（アップサンプル）する学習可能な畳み込み層。FPN デコーダで $16 \to 32 \to 64 \to 128$ へ解像度を復元する際に用いる。 |
| **FPN デコーダ** | Feature Pyramid Network。低解像度の特徴をアップサンプルしながらエンコーダ各段の高解像度特徴（スキップ結合）と合流させ、細かいクリック位置精度を復元する復号器。 |
| **Spatial Self-Attention（2D 正弦波 PE 付き）** | 画像特徴マップの各空間格子（16×16）に縦横のサイン・コサイン位置情報を付加し、画面上の離れた場所同士（ツールバーと盤面図形など）の関連を直接計算する自己注意層。 |
| **GAP（Global Average Pooling）** | 特徴マップの空間方向（縦×横）全体を平均して 1 本のベクトルに集約する処理。Value Head で盤面全体の勝率を予測する前段に用いる。 |
| **生ロジット（Logit）** | Softmax や Sigmoid を通す前の未正規化な実数出力。損失計算時に直接受け取ることで数値安定性を確保する。 |
| **CenterNet-OBB** | アンカー枠を使わず、物体の中心ヒートマップと幅・高さ・中心オフセット・回転角・反転向きを直接予測する回転矩形（Oriented Bounding Box）検出方式。盤面上の公理・定理パターン検出に用いる。 |
| **サブピクセルオフセット** | 検出格子（`64×64` の 1 セル＝`8×8px`）の中心から実際の物体中心までの端数ズレ $(\Delta x, \Delta y) \in (-0.5, 0.5)$。格子量子化による位置誤差を連続値で補正する。 |
| **$(\sin\theta, \cos\theta)$ 単位ベクトル表現** | 角度 $\theta$ を直接スカラー回帰すると $-180^\circ$ と $+180^\circ$ の境界で不連続誤差が生じるため、L2 正規化した単位ベクトル $(\sin\theta, \cos\theta)$ を予測して $\operatorname{atan2}$ で復元する表現法。 |
| **2 次元直交群 $O(2)$ / $O(2)$ 標準化** | 2 次元平面上で距離と角度を保つ変換全体（任意回転と鏡映／反転の組）がなす数学的な群。「上下反転＋角度 $\theta$」と「左右反転トグル＋角度 $\theta + 180^\circ$」が同一画像になる二重表現があるため、`flip_v = False`・$\theta \in [-180^\circ, 180^\circ)$ へ一意正規化（$O(2)$ 標準化）してラベル矛盾を防ぐ。 |
| **NMS（非最大値抑制）** | Non-Maximum Suppression。近傍に重複検出された候補からスコアが局所最大のピークだけを残す後処理（`3×3 MaxPool` で高速実行）。 |
| **距離場ターゲットマップ（`.f16z`）** | 正解図形（点・線分・円・角・ボタン）からの距離に応じた滑らかな確率分布を 128×128 格子で生成し、float16＋zlib 圧縮で保存した教師データ。 |

### 7.3 学習手法・損失関数・最適化関連

| 用語 | 説明 |
|---|---|
| **ソフトクロスエントロピー** | 正解ラベルが 1 点だけのワンホット（0/1）ではなく、広がりを持つ連続的な確率分布 $\tilde{T}$（距離場ターゲットマップや MCTS 訪問分布）であるときの交差エントロピー損失 $-\sum_i \tilde{T}_i \log p_i$。線分や円周のように許容クリック領域が面・線として広がるタスクに適する。 |
| **Binary Cross-Entropy with Logits** | ネットワークの生出力（ロジット）への Sigmoid 適用と 2 値交差エントロピー損失を、数値的に安定した 1 つの式へ統合した損失関数（`BCEWithLogitsLoss`）。確率 $0$ や $1$ 付近での $\log(0)$ による数値不安定を防ぐ。 |
| **Focal Loss（CenterNet 型）** | 識別が容易な多数の負例（背景セル）の損失寄与を $(1-p)^\alpha$ や $p^\alpha$ で大きく減衰させ、ごく少数の正例（定理中心セル）と難しい境界サンプルへ学習を集中させる分類損失。 |
| **フラットヒント重畳** | 学習時の入力画像へ正解図形マスクを**一様色（グラデーションなし）の半透明黄色**で重ねる補助手法。濃淡グラデーションを付けないことで「一番濃い画素だけを探す」ショートカット学習を防ぎつつ、幾何図形とクリック位置の対応を促す。 |
| **Goal Dropout** | 定理 OBB 検出の合成学習時に一定確率で目標画像 `goal` に背景ノイズを重ねたり全面黒（ゼロ埋め）に隠したりする正則化手法。目標が遠い多段証明の途中でも現在盤面 `curr` の幾何構造だけで適用可能な定理を検出できるようにする。 |
| **AdamW** | 適応的学習率手法 Adam に、勾配正規化から切り離した重み減衰（Decoupled Weight Decay）を組み合わせた最適化アルゴリズム。 |
| **勾配ノルムクリッピング** | 全パラメーターの勾配ベクトルの L2 ノルムが上限値（sakuzu では `2.0`）を超えたとき、方向を保ったままスケーリングして抑え込む手法。勾配爆発による学習崩壊を防ぐ。 |
| **AMP（自動混合精度学習）** | Automatic Mixed Precision。順伝播・逆伝播の多くを FP16 で高速化しつつ、数値安定性が必要な損失計算や重み更新は FP32 で維持する手法。 |
| **GradScaler** | FP16 混合精度学習（AMP）で微小な勾配が 0 に丸められる（アンダーフロー）のを防ぐため、逆伝播前に損失を定数倍し、重み更新直前に元へ戻す（`unscale_`）機構。 |
| **並列プリフェッチ** | GPU が現在バッチを学習している裏で、複数 CPU ワーカー（`DataLoader` の `num_workers`・`pin_memory`・`persistent_workers`・`prefetch_factor`）が次バッチの画像読み込み・デコード・合成を非同期に先読みし、GPU の待ち時間（I/O 律速）を解消する仕組み。 |
| **転移初期化 / 部分転移ロード** | 既存の学習済みチェックポイントから、層名とテンソル形状が一致する重みだけを新モデルへ引き継いで初期化する手法。ヘッド追加や構成変更後の再学習立ち上がりを速める。 |
| **データリーク防止グループ分割** | 水増しや蒸留で派生した同一問題由来のサンプルが訓練（train）と検証（val）の両方へ混入しないよう、元の問題・定理グループ単位で分割する検証設計。 |
| **割引収益ターゲット** | 成功エピソードの各ステップに対し、ゴールまでの残り手数に応じて割引率 $\gamma^{(T-1)-t}$ を掛けた教師価値。ゴールに近い局面ほど高い勝率 $V(s)$ を学ばせる。 |
| **Brier スコア** | 確率予測の校正精度を測る平均二乗誤差 $\frac{1}{N}\sum(V(s) - y)^2$。0 に近いほど Value Head の勝率予測が正確であることを示す。 |

### 7.4 探索・強化学習・自己学習関連

| 用語 | 説明 |
|---|---|
| **統一 PUCT MCTS** | 通常クリック行動と定理適用行動を単一のモンテカルロ木探索（MCTS）へ統合し、予測価値 $Q(s,a)$（活用）と方策事前確率 $P(s,a)$・訪問回数に基づく探索項の和（PUCT 式）が最大の枝を反復展開する AlphaZero 型探索アルゴリズム。 |
| **スパース報酬** | 途中経過に細かな手書き加点を与えず、証明が完了した終端でのみ報酬を与える設計。本質でない寄り道で点数を稼ぐ報酬ハックを防ぐ。 |
| **Backplay（逆算カリキュラム）** | 正解証明の途中（ゴールから残り $n$ クリックの局面）から探索を始め、成功に応じて徐々に $n$ を増やしてフル証明へ近づける逆算型の段階学習。 |
| **蒸留（Distillation）** | MCTS 探索で得られた高品質な成功軌跡（依存グラフ剪定後の最短手順や多峰性訪問確率分布）を教師データ化し、ニューラルネット本体へ再学習させて推論力へ定着させる処理。 |
| **多峰性ターゲット分布** | 同一局面で複数の異なる有効手（対称な 2 点の選択など）が存在するとき、単一ピークではなく複数ピークを持つ確率分布。MCTS 訪問分布から生成することで多様な正解手を学べる。 |
| **ハードネガティブ** | モデルが高い確信度で誤検出した負例サンプル。明示的に負例として再学習させることで誤発火（偽陽性）を効率よく抑制できる。 |
| **KL-GRPO** | Group Relative Policy Optimization に参照モデル $\pi_{\text{ref}}$ との KL ダイバージェンス罰則を加えた強化学習手法。ロールアウト群内の相対報酬でアドバンテージを計算し、方策の急激な崩壊を防ぎながら更新する。 |
| **KL ダイバージェンス** | 2 つの確率分布間の乖離を測る情報量距離 $D_{\text{KL}}(\pi_\theta \,\|\, \pi_{\text{ref}})$。強化学習で罰則項として加え、現在方策が参照モデルから過度に逸脱・忘却するのを防ぐ。 |
| **方策比クリッピング** | 新旧方策の確率比 $r_t = \pi_\theta(a \mid s)/\pi_{\text{old}}(a \mid s)$ を $[1-\varepsilon, 1+\varepsilon]$ の範囲に制限し、1 回の更新で方策が極端に変化するのを防ぐ安定化手法（PPO / GRPO で採用）。 |
| **グループ相対アドバンテージ** | グループ内ロールアウト報酬を平均・標準偏差で標準化した $(R_i - \bar{R})/(\sigma_R + \epsilon)$。別個の Critic ネットワークを持たずに各行動の相対的な良し悪しを評価できる。 |
| **エントロピー正則化** | 方策分布のエントロピー $H(\pi) = -\sum p \log p$ を大きく保つボーナス項。教師 RL 等で特定の 1 行動ばかりを選ぶ探索崩壊を防ぐ。 |
| **PLR（Prioritized Level Replay）** | 各課題（問題・残り手数・ヒント強度の組）の Value 予測誤差・学習進捗・成功率の分散 $p(1-p)$ から「今もっとも伸びる課題」を優先出題し、固定ルールなしでカリキュラムを自動進行させる手法。 |
| **Staleness（未訪問経過補正）** | PLR で長期間出題されていない課題にも経過ラウンド数に応じた選出確率を割り当て、古い統計のまま放置されるのを防ぐ仕組み。 |
| **Discounted EXP3** | 学習進行に伴い最適戦略が変化する非定常環境向けの割引バンディットアルゴリズム。ホールドアウト改善量を報酬として、探索予算・学習率・KL 係数などのメタ設定を動的に選び分ける。 |
| **ホールドアウト集合** | 訓練や探索の更新には一切使わず、汎化性能やメタ戦略（EXP3）の報酬測定だけに固定確保しておく評価用問題セット。 |
| **PAIRED / Asymmetric Self-Play** | 教師 AI と生徒 AI の共進化枠組み。生徒がちょうど半分程度解ける難易度（$p \approx 0.5$）かつ新規性の高い問題を作図できたときに教師 AI へ最大報酬を与え、生徒の成長に合わせて問題難易度を自動進化させる。 |

### 7.5 実行環境・ツール関連

| 用語 | 説明 |
|---|---|
| **Node Skia 常駐ワーカー** | ブラウザ（Chromium / Playwright）を起動せず、Node.js 上のネイティブ 2D 描画ライブラリ `@napi-rs/canvas`（Skia）で 512×512 描画と幾何環境実行を高速処理する常駐プロセス。 |
| **JSON-Lines RPC** | 標準入出力で 1 行 1 JSON のリクエスト／レスポンスをやり取りする軽量なプロセス間通信方式。Python と Node.js ワーカー間の連携に用いる。 |
| **i18n（国際化）** | Internationalization。UI 文言や定理名をソースコードから辞書ファイル（`public/i18n/locales/*.json`）へ分離し、日本語・英語などを動的に切り替えられる設計。 |
