# sakuzu 抜本的アーキテクチャ改造計画書（最小公理カーネル × 述語一元化 × 学習駆動パイプライン）

本ドキュメントは、`sakuzu` のコードベース全体（`plane/ts`・`app`・`tools` 合計約 5.2 万行）に蓄積したハードコーディング・重複実装・手書きヒューリスティックを抜本的に整理し、**「最小限の幾何カーネル」「データとしての公理・定理」「学習結果・強化学習に委ねる探索・カリキュラム・問題生成」** へと再構築するための設計方針と移行ロードマップを定めるものである。

関連ドキュメント：
- [project_overview.md](./project_overview.md)：現行のプロジェクト全体概要
- [ai_architecture_design.md](./ai_architecture_design.md)：非言語・純粋視覚 AI の基本設計
- [ai_alphazero_plan.md](./ai_alphazero_plan.md)：1 クリック逆算カリキュラム × 統合 MCTS 計画
- [random_problem_generation_spec.md](./random_problem_generation_spec.md)：テンプレート非依存のランダム結合グラフ問題生成仕様

---

## 1. 現状診断と抜本改造の 3 原則

### 1.1 現状コードベースの課題（約 52,300 行の棚卸し）

| 層 | 主なファイルと現状行数 | ハードコーディング・肥大化の構造的要因 |
|---|---|---|
| **幾何推論・関係ストア** | `plane/ts/deduction/*`（4,025 行）、`relations.ts`（1,599 行）、`tool.ts`（2,796 行） | 三角形合同・相似・円半径等長・平行線と面積・平行線と比・平行四辺形半分などが専用関数・専用ツール・専用 `enum` としてハードコーディングされている。一部に座標近似フォールバック（`cross < 1e-3`, `> 1e-2`）も混在 |
| **幾何述語の 5 重重複** | `relations.ts`（1,599）、`theorem_apply.ts`（1,574）、`theorem_goal.ts`（1,580）、`property_discovery.ts`（1,132）、`random_problem_generator.ts`（1,978） | 等角・直角・等長・平行・垂直・等積・等半径・共円・比例・和関係の抽出・照合・検証・適用・数値検査が 5 ファイルに重複実装されている |
| **AI 画面・セッション** | `ai_workspace.ts`（2,889 行）、`ai_session.ts`（2,499 行）、`automation_bridge.ts`（1,385 行） | 多数の推論ツール・理由選択アイコン描画と進行状態検査（`drawToolIconVector` / `drawEnumIconVector` / `inspectToolProgress`）がツール数に比例して肥大化 |
| **探索・蒸留・学習** | `eval_visual_student.py`（3,738）、`distill_trajectories.py`（2,092）、`train_visual_student.py`（1,307）、`train_theorem_detector.py`（1,490）、`train_grpo.py`（500） | `greedy / beam / mcts / rollout` の 4 探索経路、手書きスコア（`score_beam_node`・`compute_matching_progress_bonus`）、複雑なクリック種別剪定ルール、3 本立て学習スクリプト、Playwright 制御の重複 |
| **カリキュラム・問題生成** | `run_alphazero_backplay.py`（1,051）、`run_curriculum_loop.py`（726）、`generate_self_problems.mjs`（1,826）、`compile_exercise_dsl.mjs`（1,952） | 固定ヒント減衰（`0.20 / 0.45 / 0.65`）、固定昇降格ルール（`0.8 / 0.2`）、固定 4 段階難易度（`L1〜L4`）、手書き 11 問題テンプレート（`TEMPLATE_SPECS`）、手書き候補スコア（`scoreCandidate`） |

### 1.2 抜本改造の 3 原則

1. **Axiom-as-Data（幾何法則の公理・定理 JSON 化）**
   - 等長・等角・平行・垂直・等積・合同・相似などの幾何学的判断を TypeScript の手続きコードから追い出し、すべて `public/drawings/00_公理/` 配下の**図形公理 JSON**（およびそれから証明された定理 JSON）として統一的に扱う。
   - エンジン本体は**「動的作図」「汎用同値類」「純粋量代数」「部分グラフ同型マッチング＆適用」の最小カーネル**のみに徹する。
2. **Single Source of Truth（幾何述語の宣言的一元化）**
   - 幾何関係の型・抽出・対応付け・検証・適用・数値判定を 1 つの**述語レジストリ（`PredicateRegistry`）**へ集約し、5 ファイルにまたがるコピペ構造を根絶する。
3. **Learning-Over-Heuristics（探索・学習進行・問題生成の学習化）**
   - 人間が書いた探索スコア式・クリック剪定ルール・固定カリキュラム・固定ヒント減衰・手書き問題テンプレートを廃止し、**学習済み Policy/Value による統一 MCTS・学習進捗（Learning Progress）ベースの自動カリキュラム（PLR / バンディット）・教師 RL 問題生成・共有バックボーン統合モデル**へ置き換える。

---

## 2. 全体アーキテクチャのビフォー／アフター

```mermaid
flowchart TB
    subgraph BEFORE["現行アーキテクチャ（約 5.2 万行）"]
        B1["専用推論コード群<br/>congruence / similarity / length / angle / area / pseudo_eq"]
        B2["5ファイルに重複する幾何述語分岐<br/>relations / theorem_apply / theorem_goal / discovery / generator"]
        B3["多数ツール・理由メニュー<br/>AI画面・ツールバー肥大化"]
        B4["4探索経路 + 手書きスコア + 固定カリキュラム3種<br/>eval / distill / backplay / curriculum / 3学習スクリプト"]
        B5["固定11テンプレート + 手書き候補スコア<br/>generate_self_problems / random_problem_generator"]
    end

    subgraph AFTER["抜本改造後アーキテクチャ（目標 約 2.0〜2.4 万行）"]
        A1["最小幾何カーネル<br/>1. 動的作図  2. 汎用同値類<br/>3. 純粋量代数  4. 拡張定理照合器"]
        A2["宣言的 述語レジストリ<br/>PredicateRegistry（1箇所定義）"]
        A3["公理・定理図形ライブラリ<br/>00_公理/*.json + 証明済み定理群<br/>（合同・相似・円半径・平行線比・面積等）"]
        A4["統一環境アダプタ SakuzuEnv<br/>+ 依存グラフ逆探索剪定"]
        A5["UnifiedAlphaZeroNet<br/>（Click Policy + Theorem OBB + Value）<br/>+ 統一 PUCT MCTS"]
        A6["学習駆動メタ制御<br/>・自動カリキュラム（PLR / Bandit）<br/>・教師RL 問題生成（Teacher Policy）"]

        A2 --> A1
        A3 --> A1
        A1 --> A4
        A4 --> A5
        A5 <--> A6
    end

    BEFORE ==> AFTER
```

---

## 3. 改造柱 1：最小幾何カーネルと「公理・定理 JSON 化」

### 3.1 エンジン本体（最小カーネル）に残す 4 部品

幾何学の個別法則をデータ側へ移したあとにエンジン本体へ残すのは、**定理 JSON だけでは組合せ爆発する構造的・代数的コアのみ**とする。

| 部品 | 責務 | 現行からの変化 |
|---|---|---|
| **1. 動的幾何作図エンジン** | 点・線・円・円弧・交点・多角形・角記号・寸法記号の生成、依存グラフ再計算、4 種拘束（仮定設定用） | ほぼ維持（不要な旧編集・表示分岐のみ整理） |
| **2. 汎用同値類ストア** | 反射律・対称律・推移律の自動閉包を管理するジェネリック `EquivalenceStore<T>` と、二部同値類 `BipartiteEquivalenceStore<T>`（平行/垂直・等角/補角） | `relations.ts`（1,599 行）に重複している 6 種類の集合マージ関数を 2 クラスへ統合。**推移律（`equivalence_class`）はツールクリック不要で常に自動成立**とする |
| **3. 純粋な量代数カーネル** | 幾何固有の判定を一切持たない抽象的な和の消去（$a+c=b+c \Rightarrow a=b$, $2a=2b \Rightarrow a=b$）、比例の乗法合成・約分、狭義順序（全体＞部分）による矛盾検出（`a > a`） | `pseudo_equation_deduction.ts`（1,538 行）から平行線比・長方形積・平行四辺形半分などの幾何固有・数値近似ロジックを完全分離し、純粋代数器のみ残す |
| **4. 拡張定理マッチング＆適用エンジン** | 結合グラフ（点・線・**円・円周上点・多角形**）の部分グラフ同型探索、述語レジストリ経由の仮定検証・主張適用、場合分け木（`CaseTree`） | `theorem_matching.ts` に円ノード・円周上点エッジ・多角形ノードを追加し、円・面積・比の公理も同一エンジンで適用可能にする |

### 3.2 ハードコーディングから `00_公理/` 図形 JSON へ移行する法則一覧

現在、推論コードとしてハードコーディングされている規則を以下のように図形公理 JSON 化する。

| 現行のハードコーディング箇所 | 移行先の公理・定理 JSON | エンジン側で削除できるもの |
|---|---|---|
| `triangle_congruence.ts`（SSS / SAS / ASA）＋ `length_equality.ts`・`angle_equality.ts`・`area_equality.ts` の `congruent_triangles` | `00_公理/三角形の合同_SSS.json`<br>`00_公理/三角形の合同_SAS.json`<br>`00_公理/三角形の合同_ASA.json`<br>（仮定＝合同条件の等辺・等角、主張＝残り対応辺等長・対応角等角・等積を直接付与） | `triangle_congruence.ts` 全体、`TriangleCongruenceBuilder`、全 `congruent_triangles` 分岐、`relations.congruentTriangles` |
| `triangle_similarity.ts`（AA）＋ `angle_equality.ts` の `similar_triangles` ＋ `pseudo_equation_deduction.ts` の相似比生成 | `00_公理/三角形の相似_AA.json`<br>（仮定＝2 組の等角、主張＝第 3 角等角＋対応辺の比例式 `length_ratio`） | `triangle_similarity.ts` 全体、`TriangleSimilarityBuilder`、`similar_triangles` 分岐、`relations.similarTriangles` |
| `length_equality.ts` の `common_circle` / `radii_equal` | `00_公理/同円の半径は等しい.json`<br>`00_公理/等半径円の半径は等しい.json` | `length_equality.ts` の半径関連関数、`LengthEqualityReason.common_circle / radii_equal` |
| `area_equality.ts` の `same_base_parallel`（数値近似混入） | 既存定理 `02_三角形・四角形/平行線と面積.json`（公理または基本定理として統一適用） | `makeAreaEqualityBySameBaseParallel` と座標近似判定 `areSegmentsParallel` |
| `pseudo_equation_deduction.ts` の `isParallelRatioPair`（数値近似混入） | 既存定理 `03_相似・線分の比・三平方の定理/平行線と線分の比.json`（主張＝比例式 `length_ratio`） | `isParallelRatioPair`（約 70 行） |
| `pseudo_equation_deduction.ts` の `makeAreaHalfEqualPseudoEquation`（ベクトル近似） | `00_公理/平行四辺形の半分.json`（仮定＝2 組の対辺平行、主張＝面積和 $T+T=P$） | `makeAreaHalfEqualPseudoEquation` と `PseudoEquationKind.area_half_equal` 専用判定 |
| `pseudo_equation_deduction.ts` の `deduceAreaEqualityFromRatio`（長方形座標近似） | `00_公理/比例と長方形の面積.json`（仮定＝直角・平行による長方形＋比例式 $a:b=c:d$、主張＝等積）※あるいは純粋量代数で「直交 2 辺の積＝面積」を定義 | `getRectangleSideLengths`・`deduceAreaEqualityFromRatio` の座標近似判定 |

#### 設計決定（確定）：合同・相似は直接主張型公理を採用する
- **採用方針（直接主張型公理）**：`三角形の合同_SAS.json` の主張自体に「残り 1 辺の等長・残り 2 角の等角・三角形の等積」をすべて含めておけば、適用した瞬間に必要な結論が一括で成立し、**「合同を宣言する 7 クリック → さらに対応辺等長を宣言する 4 クリック」という 2 段階操作が 1 回の定理適用で完結する**。
- これにより、`TriangleCongruence` / `TriangleSimilarity` クラス、`relations.congruentTriangles` / `similarTriangles`（`relations.ts` 中でも最も複雑な頂点順管理コード）を Phase R2 でまるごと削除できる。
- ※ 逆に「2 つの三角形の合同・相似そのもの」を結論にしたい演習問題がある場合は、主張を「全対応辺・全対応角の等しさ」として目標抽出すれば完全に表現できる。

#### 厳密性の向上（数値近似の完全追放）
- `area_equality.ts`（`cross < 1e-3`, `areaRatio < 1e-2`）や `pseudo_equation_deduction.ts`（`v01.sub(v32).len() / v01.len() > 1e-2`, `Math.abs(r1 - r2) > 1e-2`）に残存していた **「図の座標がたまたま近いだけで通ってしまう数値フォールバック」をすべて撤廃** する。
- 証明フェーズでは 100% 論理関係（公理・定理適用・同値類・純粋量代数）のみを許し、数値判定は「仮定の作図・矛盾検出・不変性質の発見（`property_discovery.ts`）」のみに厳格分離する。

### 3.3 推論ツールと AI 画面の大幅簡素化

公理 JSON 化＋同値類自動閉包により、証明フェーズの推論ツールは以下へ圧縮される。

| 項目 | 現行 | 抜本改造後 |
|---|---|---|
| **演繹ツール群** | `TriangleCongruenceBuilder`, `TriangleSimilarityBuilder`, `LengthEqualityBuilder`, `AngleEqualityBuilder`, `AreaEqualityBuilder`, `PseudoEquationBuilder`, `TheoremApply`（7 種＋理由メニュー多数） | **`TheoremApply`（公理・定理適用）** ＋ **`AlgebraBuilder`（和・比の疑似数式カード生成・消去）** ＋ **`CaseSplitBuilder`（場合分け）** の 3 種のみ |
| **理由選択画面（`enum_select`）** | `LengthEqualityReason` / `AngleEqualityReason` / `AreaEqualityReason` / `PseudoEquationKind` の計 20 以上のアイコン | 純粋量代数のカード種別（角の和・長さの和・面積の和・比例の 4〜5 種）のみに激減 |
| **推移律（`equivalence_class`）** | ツールで明示クリックして登録 | `EquivalenceStore` が常時自動閉包（操作不要） |
| **AI 画面コード（`ai_workspace.ts`）** | 2,889 行（多数のツールアイコン・理由アイコン・進行スロット描画） | ツール種別・理由種別の削減に伴い描画・進行検査コードが大幅に縮小 |

---

## 4. 改造柱 2：幾何述語レジストリ（`PredicateRegistry`）による 5 重重複の根絶

### 4.1 現状の重複構造

現在、以下の 10 種の幾何述語について、ほぼ同じ `switch` / `for` ブロックが 5 ファイルに重複している。

- 述語一覧：`equal_angle`, `right_angle`, `equal_length`, `parallel`, `perpendicular`, `equal_area`, `equal_circle_arc`, `point_on_circle`, `sum_relation`（角・長さ・面積）, `length_ratio`
- 重複ファイル：`relations.ts` / `theorem_apply.ts` / `theorem_goal.ts` / `property_discovery.ts` / `random_problem_generator.ts`

### 4.2 統一インターフェース `GeometricPredicateCodec` の設計

新規モジュール `plane/ts/predicates.ts` を設け、全幾何述語を以下の単一インターフェースで宣言的に定義する。

```typescript
/**
 * @brief 1種類の幾何述語に関する抽出・対応付け・検証・適用・数値判定を一元定義するコーデック。
 */
export interface GeometricPredicateCodec<TFact, TRef> {
    /**
     * @brief 述語識別子（例: "equal_angle", "parallel", "length_ratio"）。
     */
    readonly kind: PredicateKind;
    /**
     * @brief 環境から論理的に成立している事実一覧を抽出する。
     */
    extractFacts(env: Env): TFact[];
    /**
     * @brief 事実を座標フォールバック付き参照（目標判定・スナップショット用）へ変換する。
     */
    toRef(env: Env, fact: TFact): TRef;
    /**
     * @brief 定理側(GA)の事実を対応解(solution)によって作図側(GB)の事実へ写像する。
     */
    mapFact(
        factA: TFact,
        envA: Env,
        envB: Env,
        mapping: TheoremEntityMapping
    ): TFact | undefined;
    /**
     * @brief 作図環境で対象事実が論理的に成立しているか検証する（同値類・自動閉包込み）。
     */
    verifyLogical(env: Env, fact: TFact): boolean;
    /**
     * @brief 参照情報から環境内の実図形を解決して論理成立を検証する（目標評価用）。
     */
    verifyGoalRef(env: Env, ref: TRef): boolean;
    /**
     * @brief 対象事実を証明済み関係（および必要なら拘束・マーク）として環境へ適用する。
     */
    applyLogical(env: Env, fact: TFact, mode: "assumption" | "proved"): ApplyFactResult;
    /**
     * @brief 現在の座標上で数値的に成立しているか判定する（不変性質探索・矛盾検出用）。
     */
    holdsNumerically?(env: Env, fact: TFact, tol: NumericTolerances): boolean;
    /**
     * @brief 環境内の図形群から数値的に成立する候補を列挙する（自律問題生成用）。
     */
    discoverNumericalCandidates?(env: Env, tol: NumericTolerances): TFact[];
}
```

### 4.3 レジストリ化による削減効果

- **`theorem_apply.ts`（1,574 行 → 約 300 行）**：`snapshotTheoremHypotheses`・`verifyTheoremHypotheses`・`applyTheorem` の 3 関数は、いずれも `PREDICATE_REGISTRY` を 1 周する汎用ループになる。
- **`theorem_goal.ts`（1,580 行 → 約 300 行）**：`extractTheoremGoals` は「完了時 `extractFacts` と仮定時 `extractFacts` の差分」、`evaluateTheoremGoals` は各目標の `verifyGoalRef` 呼び出しに一本化される。
- **`property_discovery.ts`（1,132 行 → 約 350 行）**：性質種別ごとの分岐が消え、「`discoverNumericalCandidates` → 非自明性チェック（`!verifyLogical`）→ 頂点摂動ループで `holdsNumerically` 維持確認」の汎用フレームワークになる。
- **新述語の追加コスト**：将来たとえば「調和点列」「共線」「面積比」を追加したい場合も、レジストリに 1 エントリ足すだけで **仮定検証・主張適用・目標判定・不変性質発見のすべてに自動対応** する。

---

## 5. 改造柱 3：探索・蒸留・環境・モデルの統一と簡素化（`tools/`）

### 5.1 探索アルゴリズムを「統一 PUCT MCTS」1 本へ統合

現在 [eval_visual_student.py](file:///home/hamada/prj/sakuzu/tools/eval_visual_student.py)（3,738 行）には 4 つの探索関数と手書きヒューリスティックが並存している。

| 廃止するハードコーディング | 置き換え先（学習結果ベース） |
|---|---|
| `eval_one` / `eval_one_beam` / `eval_one_mcts` / `eval_one_rollout` の 4 重実装 | **単一の `run_mcts_episode(env, model, num_sims, temperature)`**。<br>・Greedy 評価：`num_sims=1, temperature=0`<br>・GRPO 確率ロールアウト：`num_sims=1, temperature>0`<br>・本格探索：`num_sims>1`（すべて同一コードパス） |
| `score_beam_node`（`6.0 * goal_ratio + 0.25 * rel + 0.60 * th_bonus - 0.35 * miss`） | **廃止**。MCTS の葉評価は学習済み Value Head $V(s)$、枝選択は Policy Prior $P(s,a)$ による PUCT のみを使用 |
| `compute_matching_progress_bonus`（`+0.22`, `-0.25`, `min(0.85)`） | **廃止**。対応付け途中の価値も 512×512 完全マルコフ画面から Value Head が学習する |
| `is_allowed_theorem_candidate`（ディレクトリ名先頭の章番号比較） | **定理依存 DAG（自動構築）** へ置き換え。各定理 JSON の `TheoremApplication` 履歴から有向グラフを構築し、循環辺を生む候補のみを厳密に除外（ファイル名・ディレクトリ名に依存しない） |

### 5.2 依存グラフ逆探索による軌跡剪定（`distill_trajectories.py` の大幅削減）

- **現状**：[distill_trajectories.py](file:///home/hamada/prj/sakuzu/tools/distill_trajectories.py)（2,092 行）の `structural_prune_units`・ブロック単位アブレーションが、UI クリック種別ごとの複雑なルールで無駄手を削っている。
- **抜本改造**：証明完了時に `env` が保持している図形・関係・`Statement` の **`dependencies()` 有向グラフをゴール図形から逆向き（BFS）に辿り、証明達成に寄与した操作（作図・定理適用・代数操作）だけを自動抽出** する。
  - 空振りクリック、使われなかった補助線、無関係な定理適用が UI 種別のルール分岐なしで 100% 厳密に除去される。
  - `distill_trajectories.py` は「依存グラフ剪定＋MCTS 訪問分布 $\pi_{\text{MCTS}}$ の多峰性ターゲット出力」だけの薄いスクリプト（目標 400〜600 行）に圧縮できる。

### 5.3 統一環境アダプタ `SakuzuEnv` と Chromium レス高速化

- **現状**：`generate_dataset.py`・`build_backplay_traces.py`・`eval_visual_student.py`・`distill_trajectories.py` の 4 本それぞれが Playwright 起動・Vite サーバー接続・Base64 PNG 変換・リプレイ処理を重複実装している。
- **抜本改造**：
  1. Python 側に Gymnasium 互換の単一環境クラス `tools/sakuzu_env.py`（`reset(problem, prefix_actions)` / `step(action)` / `clone_state()` / `restore_state()` / `prune_proof()`）を切り出し、全スクリプトの環境操作を一本化する。
  2. **バックエンドの差し替え可能化**：第 1 段階では既存 Playwright を裏側に隠蔽し、第 2 段階では **Node.js 常駐ワーカー＋オフスクリーン Canvas（`@napi-rs/canvas` 等）** へ差し替える。これによりブラウザ起動・CDP 通信・Base64 往復が消え、**MCTS / RL のスループットが 10 倍以上に向上** する（強化学習で学習進行や問題生成を回すための決定的な基盤となる）。

### 5.4 共有バックボーン 3 ヘッド統合モデル（`UnifiedAlphaZeroNet`）

[ai_alphazero_plan.md](./ai_alphazero_plan.md) の Step AZ-5 を前倒しして中核アーキテクチャに据える。

```mermaid
flowchart LR
    IN["入力: [curr, goal]<br/>6ch @ 512×512"] --> ENC["共有ビジュアルエンコーダ<br/>ResNet/ConvNeXt + 2D Self-Attention<br/>(256ch @ 16×16)"]
    ENC --> H1["Head 1: Click Policy<br/>128×128 空間ロジット"]
    ENC --> H2["Head 2: Theorem/Axiom OBB<br/>64×64 (cls, wh, off, ang, flip)"]
    ENC --> H3["Head 3: Value<br/>GAP → MLP → V(s) ∈ [0,1]"]
```

- **効果**：
  1. 1 回の順伝播でクリック候補・適用可能公理/定理候補・局面価値を同時計算でき、MCTS 推論コストが約半分になる。
  2. 通常モード AI と定理検出 AI の特徴表現が共有され、「この定理を適用すれば次の対応付けとゴール達成につながる」という協調表現を end-to-end で学習できる。
  3. `train_visual_student.py`・`train_theorem_detector.py`・`train_grpo.py` の 3 本立て（計 3,297 行）を **1 本の統合トレーナー `tools/train_alphazero.py`（マルチタスク損失＋KL 正則化）** へ統合できる。
  4. **希少定理の忘却防止**：学習バッチ内に「全公理・定理テンプレートの合成 OBB バッチ」と「実証明 AlphaZero（$\pi_{\text{MCTS}}$＋$z$）バッチ」を一定比率で混在させる（さらに混合比率自体も後述の自動スケジューラで調整可能）。

---

## 6. 改造柱 4：学習の進め方自体を強化学習・メタ学習で学ぶ

本改造の最大のハイライトとして、**「どの問題を・どの残り手数で・どれだけのヒントで・どのデータ比率で学ぶか」および「どんな新しい問題を生成するか」** に散在するハードコーディングを、すべて学習可能な仕組みへ置き換える。

### 6.1 自動カリキュラム学習（固定スケジュール 3 種の廃止と統合）

#### 廃止する固定ルール
- [train_visual_student.py](file:///home/hamada/prj/sakuzu/tools/train_visual_student.py#L66-L95) の `compute_hint_curriculum`（`0.20 / 0.45 / 0.65` の固定 4 段階ヒント減衰）
- [run_alphazero_backplay.py](file:///home/hamada/prj/sakuzu/tools/run_alphazero_backplay.py#L438-L517) の `update_problem_frontiers`（`promote >= 0.8`, `demote < 0.2`, `easy_jump_delta`, 70%/30% 固定混合）
- [run_curriculum_loop.py](file:///home/hamada/prj/sakuzu/tools/run_curriculum_loop.py#L69-L97) の `CURRICULUM_STAGES`（`L1_easy 〜 L4_mixed` 固定 4 段階）

#### 代替方式：学習進捗駆動の統合カリキュラム（PLR × 敵対的バンディット / Meta-RL）

すべての学習タスクを統一的な **タスク座標** $\tau = (\text{problem\_id},\; n,\; h)$ で表現する（$n$: Backplay 残りクリック数またはフル証明 $L$、$h \in \{0, 0.25, 0.5\}$: ヒント強度）。

1. **タスク優先度（Prioritized Level Replay: PLR）**：
   各タスク $\tau$ に対し、直近の探索・ロールアウト結果から以下の **学習可能性スコア（Regret / TD-Error 近似）** を算出する：
   $$S(\tau) = w_{\text{val}} \cdot \mathbb{E}\!\left[|z - V_\theta(s)|\right] + w_{\text{lp}} \cdot \left|\hat{p}_t(\tau) - \hat{p}_{t-1}(\tau)\right| + w_{\text{ent}} \cdot \hat{p}_t(\tau)\bigl(1 - \hat{p}_t(\tau)\bigr)$$
   - 第 1 項（Value 予測誤差）：モデルがまだ見誤っている局面（サプライズが大きい課題）
   - 第 2 項（Learning Progress）：直近で成功率が実際に変化している課題
   - 第 3 項（ベルヌーイ分散 $p(1-p)$）：成功率 0%（難しすぎ）や 100%（簡単すぎ）を自動で除外し、**50% 付近の「今いちばん伸びる境界（ZPD）」** に確率質量を集中させる。
   - **重要**：ヒントなし（$h=0$）のフル証明（$n=L$）がまだ $p \approx 0$ のときは自動的に「小さい $n$」や「ヒントあり $h>0$」が選ばれ、そこで成功率が上がると分散・進捗が移り、**固定の昇降格 `if` 文や固定エポック割合なしで自然に「ヒント離脱」と「Backplay 後退（$n \to L$）」が創発する**。

2. **ハイパー行動のメタ強化学習（EXP3 / 非定常バンディット → Meta-Controller）**：
   - ラウンド単位のメタ行動 $u_t$ として、以下をバンディット／軽量ポリシー勾配で選択する：
     - バッチ構成比（新規探索 / 過去復習 / 合成定理テンプレート / 自己生成問題）
     - 探索予算配分（軽量ロールアウト vs 深掘り MCTS）
     - 学習率スケール・KL 正則化係数 $\beta$ の段階
   - **メタ報酬 $R_{\text{meta}}$**：各ラウンド後の **固定ホールドアウト集合での評価指標改善量**（証明成功率の増分 $\Delta \text{SolveRate}_{\text{holdout}}$、および離散成功率が動かない序盤はホールドアウト対数尤度・Value Brier スコアの改善量）を与える。
   - これにより、`run_alphazero_backplay.py`（1,051 行）と `run_curriculum_loop.py`（726 行）を **単一の `tools/run_self_learning.py`（約 400 行）** へ統合できる。

### 6.2 問題生成の「教師 RL（Teacher Policy）」化

- **現状**：[generate_self_problems.mjs](file:///home/hamada/prj/sakuzu/tools/generate_self_problems.mjs)（1,826 行）の 11 テンプレート（`TEMPLATE_SPECS`）と、[random_problem_generator.ts](file:///home/hamada/prj/sakuzu/plane/ts/random_problem_generator.ts)（1,978 行）の手書き重み（`scoreCandidate`・固定プリセット）に依存している。
- **抜本改造**：
  1. **旧 11 テンプレートの完全廃止**：`generate_self_problems.mjs` のテンプレート生成部分を全削除し、TypeScript の結合グラフ生成コアへ一本化する。
  2. **教師エージェント $\pi_{\text{teacher}}$ の導入（PAIRED / Asymmetric Self-Play 方式）**：
     - **教師の行動空間**：`sakuzu` の基本作図（点・線上点・円上点・線分・円・交点）＋ 逐次拘束（等長・等角・平行・垂直）の操作列生成。生徒と同じ 512×512 視覚入力（または軽量なグラフ特徴）から次の作図・拘束を選ぶ。
     - **環境側の厳密フィルタ**：`sakuzu` 本体が「拘束の矛盾検出」と `PredicateRegistry` 経由の「非自明な不変性質の自動発見（頂点摂動テスト）」を実行する。
     - **教師への報酬設計**：
       $$R_{\text{teacher}}(\text{problem}) = \begin{cases} -1.0 & \text{（縮退・矛盾・不変性質なし）} \\ +0.1 & \text{（非自明な不変性質を発見したが生徒が 0\% または 100\%）} \\ +1.0 \cdot 4 p (1 - p) + \lambda_{\text{nov}} \cdot \text{Novelty}(\text{problem}) & \text{（生徒の成功率 } p \in (0, 1)\text{、理想は } p \approx 0.5\text{）} \end{cases}$$
     - 教師は GRPO / PPO で更新される。これにより：
       - **人間が演習問題 DSL やテンプレートを手作りし続けなくても**、生徒の現在レベルにぴったり合った「少し難しい未知の幾何定理」を教師 AI が自律的に設計できるようになる。
       - 生徒が成長して問題が簡単（$p \to 1$）になると教師の報酬が下がるため、教師は自然に補助線や定理連鎖が必要なより高度な図形構成へと進化する（共進化ループ）。

```mermaid
flowchart LR
    TEACHER["教師 AI (Teacher Policy)<br/>作図＋拘束を強化学習で生成"] -->|"候補作図"| KERNEL["sakuzu 最小カーネル<br/>矛盾検出 + 不変性質発見<br/>(PredicateRegistry)"]
    KERNEL -->|"非自明な未知問題"| PLR["自動カリキュラム (PLR / Bandit)<br/>学習進捗・Value誤差で出題配分"]
    PLR -->|"バッチ出題 (問題, n, h)"| STUDENT["生徒 AI (UnifiedAlphaZeroNet)<br/>統一 PUCT MCTS で証明探索"]
    STUDENT -->|"成功軌跡 (依存グラフ剪定)<br/>+ π_MCTS + Value目標"| UPDATE["生徒更新 (蒸留 + KL-GRPO)"]
    STUDENT -->|"成功率 p・Value誤差・新規性"| REWARD["教師報酬 & PLR更新"]
    REWARD -.-> TEACHER
    REWARD -.-> PLR
    UPDATE -.-> STUDENT
```

### 6.3 生徒側の報酬関数の最小化

- 現行の [compute_rollout_reward](file:///home/hamada/prj/sakuzu/tools/eval_visual_student.py#L812-L840) にある複数の手書き係数（`+10.0`, `+2.0`, `+3.0 * Δgoal`, `-0.08 * bad`）を整理し、Backplay と PLR によってスパース報酬問題が解消された後は、**最小報酬 $z \in \{0, 1\}$（完了時 $1 - \alpha \cdot \text{steps} / \text{max\_steps}$、未完了 $0$）** を基本とする。
- これにより、中間報酬の係数調整や報酬ハック対策コード自体を大幅に減らせる。

---

## 7. データ互換性と移行戦略（既存定理・演習問題・重みの扱い）

抜本改造では旧推論ツール（`TriangleCongruenceBuilder`・`LengthEqualityBuilder` 等）と理由メニューを廃止するため、既存の操作列 JSON（`version: 3`）を新形式（**`version: 4`：最小公理カーネル形式**）へ計画的に移行する。

### 7.1 `version: 4` JSON 仕様（簡素化される点）
- 推論ステップは **「`TheoremApplication`（`00_公理/*.json` または既証明定理の適用）」「`Algebra`（和・比のカード生成/消去）」「`CaseSplit`」の 3 種のみ** になる。
- 推移律ステップ（`equivalence_class`）は不要となり自動削除される（操作列が短縮される）。
- 仮定（`theoremStartIndex` 以前）と主張（`theoremConclusionShapeIds`）の構造は `version: 3` と互換を維持する。

### 7.2 既存 39 定理 ＋ 260 演習問題の移行手順
1. **公理 JSON 群の作成と単体検証**：`public/drawings/00_公理/` に合同（SSS/SAS/ASA）・相似（AA）・同円半径・平行線と面積・平行線と比などの基本公理 JSON を配置し、拡張マッチング器で 100% 適用できることをテストする。
2. **自動マイグレーション変換器（`tools/migrate_v3_to_v4.mjs`）**：
   - `public/drawings/`（39 件）および `public/exercises/`（260 件）の旧推論操作を、対応する `00_公理/` への `TheoremApplication` へ機械変換し、推移律ステップを除去する。
   - 変換が複雑な一部問題（または DSL ソース `tmp/exercises_dsl/` がある 260 問）は、`compile_exercise_dsl.mjs` の出力バックエンドを `version: 4` 対応へ更新して一括再コンパイルする。
3. **全件自動往復検証**：
   - 全問題で「仮定終了時に `completed === false`」「証明終了時に `completed === true`」「座標近似を一切使わずに成立」を自動検証する。
   - さらに全定理の `TheoremApplication` グラフに閉路（循環証明）がないことを DAG 検証器で確認する。

### 7.3 学習済みモデルの移行
- ツールバー構成と一部操作が変わるため、`version: 4` 移行後は **共有バックボーン（エンコーダ重み）のみ既存 `best.pt` から転移初期化** し、ヘッドを `version: 4` のデータ＋新公理テンプレートで再学習する（既存 `best.pt` の視覚特徴表現を活かしつつ、少ないエポックで新操作体系へ適応できる）。

---

## 8. 段階的実装ロードマップとコード削減見込み

一度にすべてを書き換えて破綻するのを防ぐため、依存関係順に **5 フェーズ（Phase R1 〜 R5）** で段階的に移行する。各フェーズ完了時に `npm run typecheck`・`npm run check:cycles`・自動検証テストがすべて通る状態を維持する。

```mermaid
flowchart LR
    R1["Phase R1<br/>述語レジストリ +<br/>汎用同値類ストア"] --> R2["Phase R2<br/>拡張マッチング +<br/>公理JSON化 + v4移行"]
    R2 --> R3["Phase R3<br/>SakuzuEnv統一 +<br/>依存グラフ剪定 +<br/>統一PUCT MCTS"]
    R3 --> R4["Phase R4<br/>UnifiedAlphaZeroNet +<br/>PLR/Bandit自動カリキュラム"]
    R4 --> R5["Phase R5<br/>教師RL問題生成 +<br/>Chromiumレス高速化"]
```

### 各フェーズの具体作業と完了基準

| フェーズ | 主な作業内容 | 完了基準（検証条件） |
|---|---|---|
| **Phase R1：述語一元化＆同値類共通化** | `plane/ts/predicates.ts`（`PredicateRegistry`）と汎用 `EquivalenceStore` を新設し、`relations.ts`・`theorem_apply.ts`・`theorem_goal.ts`・`property_discovery.ts` の重複ロジックを置換 | `typecheck` / `check:cycles` 通過、現行 `version: 3` 全 39 定理・260 演習の再生＆目標判定が 100% 一致 |
| **Phase R2：公理 JSON 化＆最小カーネル化** | `theorem_matching.ts` へ円・多角形照合を追加。`00_公理/` を整備し、`deduction/` の個別判定・数値フォールバック・旧推論ビルダー・推移律ツールを削除。既存問題群を `version: 4` へ移行 | 全 39 定理＋260 演習が座標近似ゼロ・循環証明ゼロ（DAG 検証 OK）で `completed === true` に到達 |
| **Phase R3：探索・剪定・環境の統一** | `tools/sakuzu_env.py` を新設。`eval_visual_student.py` の 4 探索経路・手書きスコアを統一 PUCT MCTS へ一本化。`distill_trajectories.py` を依存グラフ逆探索剪定へ刷新。`generate_self_problems.mjs` の旧 11 テンプレートを削除 | 統一 MCTS と依存グラフ剪定でエンドツーエンドの探索→蒸留→再学習が動作し、コード量が大幅減少 |
| **Phase R4：モデル統合＆自動カリキュラム** | `UnifiedAlphaZeroNet`（3 ヘッド共有バックボーン）＋単一トレーナー `train_alphazero.py` へ統合。`run_alphazero_backplay.py` / `run_curriculum_loop.py` / 固定ヒント減衰を PLR＋バンディット型の `run_self_learning.py` へ統合 | 固定ルールなしでヒント離脱・Backplay 進行・定理検出と通常クリックの協調改善をホールドアウトベンチマークで確認 |
| **Phase R5：教師 RL 問題生成＆高速化** | ランダム結合グラフ生成器に教師ポリシー $\pi_{\text{teacher}}$ を接続し、生徒の学習進捗（$p \approx 0.5$）＋新規性報酬で共進化ループを稼働。必要に応じて Node オフスクリーン Canvas へ移行し高速化 | 教師 RL がランダム生成より高い「非自明かつ生徒の成長に寄与する問題率」を達成し、ホールドアウト正解率が向上 |

### モジュール別コード削減見込み（概算）

| モジュール領域 | 現状行数 | 改造後目標 | 主な削減理由 |
|---|---:|---:|---|
| `plane/ts/deduction/*` | 4,025 | ~1,100 | 合同・相似・円半径・平行線比・面積等積の公理 JSON 化＋純粋量代数のみ残存 |
| `plane/ts/relations.ts` + `theorem_apply.ts` + `theorem_goal.ts` + `property_discovery.ts` | 5,885 | ~2,200 | `PredicateRegistry` 一元化＋汎用 `EquivalenceStore` 化 |
| `plane/ts/tool.ts` + `ai_workspace.ts` + `app/ai_session.ts` | 8,184 | ~4,200 | 旧推論ビルダー・理由選択メニュー・関連アイコン/進行検査の廃止 |
| `plane/ts/random_problem_generator.ts` + `tools/generate_self_problems.mjs` | 3,804 | ~1,500 | 固定 11 テンプレート削除＋`PredicateRegistry` 共有＋教師 RL 化 |
| `tools/eval_visual_student.py` + `distill_trajectories.py` + `generate_dataset.py` + `build_backplay_traces.py` | 8,537 | ~2,800 | `SakuzuEnv` 共通化＋統一 MCTS 一本化＋依存グラフ逆探索剪定 |
| `tools/train_*.py`（3 本）＋ `run_alphazero_backplay.py` ＋ `run_curriculum_loop.py` | 5,074 | ~1,800 | `UnifiedAlphaZeroNet` 単一トレーナー化＋PLR/Bandit 自動カリキュラム統合 |
| その他基盤（`shape.ts`, `view.ts`, `app/*`, `compile_exercise_dsl.mjs` 等） | ~16,800 | ~8,000〜10,000 | 不要ツール分岐・旧 DSL 互換コードの整理（必要に応じて継続圧縮） |
| **合計** | **約 52,300 行** | **約 21,600〜23,600 行** | **約 55〜60% 削減（かつハードコーディング・数値近似を構造的に排除）** |

---

## 9. 数学クラブ向け紹介（文章）で伝えられる設計の要点

本計画の思想は、数学クラブの方向けに現在の取り組みを文章で紹介する際の骨子としてもそのまま活用できる。

1. **非言語・純粋視覚の幾何証明 AI**：文字式や点の名前（$A, B, C$）を一切 AI に見せず、図形の画像だけから補助線の引き方・定理の適用箇所を直感させる試みであること。
2. **ユークリッド原論的な「公理・定理データ駆動」設計**：等長・等角・平行・合同・相似といった幾何法則をプログラムに書き込むのではなく、「図形の公理・定理データ」として持ち、計算機側は最小限の結合グラフ同型判定と同値類・量代数だけを行う構造を目指していること。
3. **AlphaZero 型探索と教師／生徒の共進化**：証明のゴールから 1 クリックずつ逆算して学ぶ仕組みや、どんな問題を解けば一番伸びるか・どんな未知定理を作図すべきか自体を強化学習で自律的に学ぶ方向へ発展させていること。
