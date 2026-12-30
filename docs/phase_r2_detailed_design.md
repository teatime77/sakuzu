# Phase R2 詳細設計書：拡張定理マッチング ＆ 直接主張型公理 JSON 化 ＆ 最小カーネル化

本ドキュメントは、[architecture_overhaul_plan.md](./architecture_overhaul_plan.md) における **Phase R2** の詳細設計を定めるものである。Phase R1（[phase_r1_detailed_design.md](./phase_r1_detailed_design.md)）で構築した `EquivalenceStore` / `BipartiteEquivalenceStore` および `PredicateRegistry` の上に、以下の 4 つを実装する。

1. **拡張定理マッチング器**：[theorem_matching.ts](../plane/ts/theorem_matching.ts) に円・多角形の結合照合を追加し、`app/drawings.ts` と `app/ai_session.ts` の重複グラフ構築を統一する。
2. **直接主張型公理 JSON ライブラリ（`00_公理/`）**：三角形合同（SSS/SAS/ASA）・相似（AA）・円半径等長・平行四辺形の半分などを図形公理 JSON として定義し、鶏卵問題を避ける `axiomConclusions` 宣言仕様を導入する。
3. **最小幾何カーネル化と旧推論コードの完全削除**：`plane/ts/deduction/` の 5 ファイル、座標近似フォールバック、旧 5 推論ビルダー、推移律ツール、旧理由選択メニュー、`congruentTriangles` / `similarTriangles` を削除し、純粋量代数カーネルと統合 `AlgebraBuilder` へ集約する。
4. **`version: 4` JSON 移行と定理依存 DAG 検証**：既存 39 定理 ＋ 260 演習問題（計 299 問）を `version: 4` へ自動移行し、座標近似ゼロ・循環証明ゼロを機械検証する。

---

## 1. 詳細設計 A：拡張定理マッチング器（`theorem_matching.ts`）

### 1.1 `MatchGraph` への円・多角形ノード追加

現在の `MatchGraph` は `points` と `lines` のみを持つため、`同円の半径は等しい` のような円主体の公理や、多角形面積公理を部分グラフ同型で直接拘束できない。以下の通り後方互換な拡張を行う。

```typescript
/**
 * @brief マッチング対象の円・円弧を表す。
 */
export interface MatchCircle {
    /**
     * @brief 円・円弧を識別するID。
     */
    readonly id: string;
    /**
     * @brief 中心点のID。
     */
    readonly centerId: string;
    /**
     * @brief この円周上に属する点のID一覧（中心点は除く）。
     */
    readonly pointIds: string[];
}

/**
 * @brief マッチング対象の多角形を表す。
 */
export interface MatchPolygon {
    /**
     * @brief 多角形を識別するID。
     */
    readonly id: string;
    /**
     * @brief 頂点IDの周回順一覧。
     */
    readonly vertexIds: string[];
}

export interface MatchGraph {
    readonly points: MatchPoint[];
    readonly lines: MatchLine[];
    /**
     * @brief グラフに含まれる円・円弧の一覧（省略時は空配列扱い）。
     */
    readonly circles?: MatchCircle[];
    /**
     * @brief グラフに含まれる多角形の一覧（省略時は空配列扱い）。
     */
    readonly polygons?: MatchPolygon[];
}
```

- `TheoremMatchInput` に `readonly circlePairs?: [string, string][]` を追加する。
- `TheoremMatchSolution` に `readonly circleMap?: Map<string, string>` を追加する。
- `TheoremMatchResult` に `readonly commonCirclePairs?: [string, string][]` を追加する。
- `TheoremApply`（[plane/ts/operation.ts](../plane/ts/operation.ts)）に `circleMap?: Record<string, string>` を追加し、保存・再生時の円対応を確定させる（未指定の旧 JSON では `TheoremEntityMapper.mapCircleArc` へフォールバック）。

### 1.2 バックトラック探索における円・多角形の制約伝搬

1. **連結成分計算（`computeGraphComponents`）の拡張**：
   - 点と直線の接続に加え、「円 `c` ⇔ 中心点 `c.centerId`」「円 `c` ⇔ 円周上点 `p ∈ c.pointIds`」も無向エッジとして連結成分へ組み込む。これにより、直線を持たない円公理（例：中心と 2 半径のみ）も 1 つの連結成分として扱える。
2. **円の制約伝搬（`propagate`）**：
   - 円 `cA -> cB` が対応済みなら、`cA.centerId -> cB.centerId` を自動割当する（ただし `cA.centerId` が `graphA.points` に含まれる場合）。
   - 円 `cA -> cB` が対応済みかつ円周上点 `pA ∈ cA` が対応済みなら、`pointMap(pA) ∈ cB.pointIds` を検査し、違反なら即枝刈りする。
   - 未対応の円 `cA` について、中心点と円周上点のうち 2 点以上が対応済みで、それらすべてを包含する GB 側の円がちょうど 1 つなら自動的に `cA -> cB` を確定する。
3. **多角形制約の検査（`isConsistent`）**：
   - `graphA.polygons` に含まれる多角形 `polyA` の全頂点が対応済みになった時点で、対応先頂点集合と一致する多角形が `graphB.polygons` に存在することを検証する（面積公理の誤マッチ防止）。
4. **自己対称（Pappus 型）と共有頂点の扱い**：
   - 現行の `theorem_matching.ts` は `reversePointMap` のキーを `${compId}:${pBId}` とすることで、異なる連結成分（例：`△ABC` と `△DEF`）が GB 側で共通頂点・共通辺を共有する配置（例：`△ABM` と `△ACM`）をすでに許容している。
   - ただし、現行の `componentsHaveDistinctImages`（[L834-L865](../plane/ts/theorem_matching.ts#L834-L865)）は「2 成分の点集合（ソート済み）が完全一致すると一律棄却」するため、二等辺三角形の自己合同 `△ABC ≡ △ACB`（`A->A, B->C, C->B`）が弾かれる。
   - そこで、**「全成分の対応順まで含めた同一像（恒等写像）」のみを棄却する** か、あるいは `allowSelfSymmetry` オプションにより反射対応 `B↔C` を許可し、恒等写像は `applyTheorem` の `factB.a === factB.b` 除外（`appliedCount === 0`）で自然に弾く設計とする。

### 1.3 `buildMatchGraphFromEnv` の共通化

現在 `app/drawings.ts` と `app/ai_session.ts` の両方に重複している `buildGraph` を `plane/ts/entity_mapping.ts`（または `theorem_matching.ts`）へ共通関数として切り出す。

```typescript
/**
 * @brief 作図環境と対象図形集合から定理マッチング用の結合グラフを構築する。
 * @param env 対象の作図環境。
 * @param shapes 対象図形一覧（省略時は表示中の全実図形）。
 * @param mapVec 座標・方向ベクトルの変換関数（省略時は恒等変換）。
 * @return 点・直線・円・多角形を含むマッチング用グラフ。
 */
export function buildMatchGraphFromEnv(
    env: Env,
    shapes?: readonly Shape[],
    mapVec?: (v: Vec2) => Vec2
): MatchGraph;
```

---

## 2. 詳細設計 B：直接主張型公理 JSON ライブラリ（`public/drawings/00_公理/`）

### 2.1 公理 JSON における「鶏卵問題」の解決：`axiomConclusions`

旧推論ツール（`TriangleCongruenceBuilder`・`AreaEqualityBuilder` 等）を削除すると、「公理 JSON 自身の中でどうやって結論（等積・比例式・面積和など）を `envA` へ登録するか」が問題になる（等角・等長・平行・垂直だけは既存の `Constraint` ビルダーで登録できるが、等積・比例式・面積和には `Constraint` ビルダーが存在しない）。

これを解決するため、`version: 4` の公理 JSON に**宣言的な `axiomConclusions` フィールド**を導入する。

```json
{
    "version": 4,
    "isAxiom": true,
    "operations": [
        "...仮定図形と仮定拘束のみ（theoremStartIndex 不要または末尾）..."
    ],
    "theoremConclusionShapeIds": ["15", "18", "21", "22", "23", "24"],
    "axiomConclusions": [
        { "kind": "equal_length", "ids": ["15", "18"] },
        { "kind": "equal_angle", "ids": ["21", "22"] },
        { "kind": "equal_angle", "ids": ["23", "24"] },
        { "kind": "equal_area", "ids": ["30", "31"] }
    ]
}
```

#### `axiomConclusions` の設計上の利点
1. **述語レジストリとの完全直結**：`axiomConclusions` の各エントリは Phase R1 で定義した `PredicateKind` と 1:1 対応し、公理ファイル読込時に `applyAxiomConclusions(envA, data.axiomConclusions)` を呼ぶだけで `envA.relations` へ直接登録される。
2. **仮定スナップショットとの厳密分離**：`operations` 実行直後（`axiomConclusions` 適用前）を仮定スナップショットとし、`axiomConclusions` 適用後を主張状態とするため、公理の仮定と主張の境界が 100% 明確になる。
3. **既存定理（証明あり）との統一**：通常の定理 JSON は `operations` の証明手順（公理・既証明定理の `TheoremApply`＋純粋量代数）だけで `envA` の完了状態を作り、`axiomConclusions` を持たない（`isAxiom` は `00_公理/` 配下のみに限定し、DAG 検証器で通常定理への混入を禁止する）。

### 2.2 `00_公理/` に整備する全 9 公理一覧

| # | ファイル名 | 仮定（`operations` 内の図形＋拘束） | 主張（`axiomConclusions`） | 置き換える旧コード |
|---:|---|---|---|---|
| 1 | `平行線の同位角は等しい.json` | 2 平行線と横断線、同位角 2 つ（既存） | `equal_angle` | （既存公理・v4 化） |
| 2 | `同位角が等しければ平行.json` | 2 直線と横断線、等しい同位角 2 つ（既存） | `parallel` | （既存公理・v4 化） |
| 3 | `三角形の合同_SSS.json` | 2 三角形（6 点・6 辺・6 長さ記号・6 内角・2 多角形）、3 組の辺が等長拘束 | 3 組の対応角 `equal_angle` ＋ `equal_area` | `triangle_congruence.ts` (SSS) ＋ 各 `congruent_triangles` |
| 4 | `三角形の合同_SAS.json` | 2 三角形、2 組の辺が等長拘束 ＋ 間の角が等角拘束 | 残り 1 辺 `equal_length` ＋ 残り 2 組 `equal_angle` ＋ `equal_area` | `triangle_congruence.ts` (SAS) ＋ 各 `congruent_triangles` |
| 5 | `三角形の合同_ASA.json` | 2 三角形、1 組の辺が等長拘束 ＋ 両端の 2 組の角が等角拘束 | 残り 2 辺 `equal_length` ＋ 残り 1 組 `equal_angle` ＋ `equal_area` | `triangle_congruence.ts` (ASA) ＋ 各 `congruent_triangles` |
| 6 | `三角形の相似_AA.json` | 2 三角形、2 組の対応角が等角拘束 | 残り 1 組 `equal_angle` ＋ 3 組の `length_ratio`（$AB:DE = BC:EF$ 等） | `triangle_similarity.ts` ＋ `similar_triangles` ＋ 相似比生成 |
| 7 | `同円の半径は等しい.json` | 中心 $O$ の 1 円と円周上の 2 点 $A, B$、長さ記号 $OA, OB$ | `equal_length(OA, OB)` | `length_equality.ts` (`common_circle`) |
| 8 | `等半径円の半径は等しい.json` | 等半径関係にある 2 円（`CircleByRadius` 等）と各半径記号 | `equal_length` | `length_equality.ts` (`radii_equal`) |
| 9 | `平行四辺形の半分.json` | 2 組の対辺が平行な四角形 $P$ と、1 辺を共有し対辺上に第 3 頂点を持つ三角形 $T$ | `area_sum(T + T = P)` | `pseudo_equation_deduction.ts` (`makeAreaHalfEqualPseudoEquation`) |

#### 既存定理へ一本化するもの（新規公理にしないもの）
- **平行線と面積**：旧 `AreaEqualityReason.same_base_parallel` は、既存の `02_三角形・四角形/平行線と面積.json` の `TheoremApply` へ一本化する（なお `平行線と面積.json` 自身の証明が平行四辺形の半分や合同・等積和を用いる形になっているか移行時に確認し、必要なら公理化する）。
- **平行線と線分の比（タレスの定理）**：旧 `isParallelRatioPair` は、既存の `03_相似・線分の比・三平方の定理/平行線と線分の比.json` の `TheoremApply` へ一本化する。

#### 部分作図された GB に対する柔軟な適用（直接主張型公理の要）
- `三角形の合同_SAS.json` には 3 辺・3 角・2 多角形がすべて含まれているが、適用先 GB では「証明に使う辺や角だけ」が作図されている場合が多い。
- したがって、公理適用時の結合グラフ（`MatchGraph`）には **「仮定に関与する点・線・円（および結論に必要な最小の点・線）」のみ** を必須ノードとし、主張側の未作図の角記号・寸法記号・多角形は `TheoremEntityMapper` で `undefined` になれば単にスキップする（現行の `applyTheorem` の挙動そのまま）。
- これにより、GB に不要な全 6 角や全 2 多角形を描かなくても 1 回の公理適用で必要な辺・角だけが即座に証明済みになる。

---

## 3. 詳細設計 C：最小幾何カーネル化と削除・統合対象

### 3.1 完全削除するファイル（計 5 ファイル・1,110 行）

| ファイル | 行数 | 移行先・処理 |
|---|---:|---|
| `plane/ts/deduction/triangle_congruence.ts` | 186 | `00_公理/三角形の合同_SSS/SAS/ASA.json` |
| `plane/ts/deduction/triangle_similarity.ts` | 99 | `00_公理/三角形の相似_AA.json` |
| `plane/ts/deduction/length_equality.ts` | 248 | 半径→公理 JSON、合同→公理 JSON、推移律→自動閉包、疑似数式→`AlgebraBuilder` |
| `plane/ts/deduction/angle_equality.ts` | 210 | 合同/相似→公理 JSON、推移律→自動閉包、疑似数式→`AlgebraBuilder` |
| `plane/ts/deduction/area_equality.ts` | 367 | 合同→公理 JSON、平行線→定理 JSON、推移律→自動閉包、疑似数式→`AlgebraBuilder`（`Polygon__setEqualAreaMarks` のみ `shape.ts` へ移設） |

### 3.2 座標近似フォールバックの完全撤廃

証明フェーズから以下の数値近似判定をすべて削除し、100% 論理関係のみにする。

| 廃止する数値近似箇所 | 現行コード | 置換後の純粋論理判定 |
|---|---|---|
| `area_equality.ts` L167 `areSegmentsParallel` | `Math.abs(vBase.unit().cross(vTop.unit())) < 1e-3` | 削除（`平行線と面積.json` の論理平行仮定で検証） |
| `area_equality.ts` L267 平行四辺形等積 | `areaRatio < 1e-2`, `cross(dir) < 1e-3` | 削除（公理・定理適用へ移行） |
| `pseudo_equation_deduction.ts` L748 `makeAreaHalfEqualPseudoEquation` | `v01.sub(v32).len() / v01.len() > 1e-2` 等 | 削除（`00_公理/平行四辺形の半分.json` へ移行） |
| `pseudo_equation_deduction.ts` L828 `getRectangleSideLengths` / L859 `deduceAreaEqualityFromRatio` | 辺長・直交の数値近似比較（`> 1e-2`） | 論理直角（`isPerpendicular`）＋論理対応辺長（`LengthSymbol`）のみを参照する純粋論理関数へ刷新（または公理化） |
| `pseudo_equation_deduction.ts` L918 `isParallelRatioPair` | `Math.abs(r1 - r2) / Math.max(r1, r2) > 1e-2` | 削除（`平行線と線分の比.json` へ移行） |
| `pseudo_equation_deduction.ts` L221 `makeAngleSumRightPseudoEquation` | `perpByGeom = Math.abs(eFirst.dot(eLast)) < 1e-2` | `isPerpendicular(env, first.lineA, last.lineB)` の論理判定のみを残す（向き確認の `cross > 0` のみ維持） |
| `theorem_apply.ts` 背理法共円転記 | `Math.abs(dist - radius) <= tol` | 場合分け木の `on_circle` 枝に記録された対象点と円から論理的に特定する |

### 3.3 純粋量代数カーネルと統合 `AlgebraBuilder`

旧 3 つの `EqualityBuilder` のうち、`pseudo_equation` 理由（2 枚の疑似数式カードを比較して等角・等長・等積・新比例式を導出する操作）だけが残る。これを単一の代数操作へ統合する。

- **純粋量代数カーネル（`plane/ts/deduction/pseudo_equation_deduction.ts` 縮小後・約 550 行）**：
  - 生成できる基本疑似数式カード（5 種類のみ）：
    1. `angle_sum_pi`（一直線上の連結角列の和＝$\pi$）
    2. `angle_sum_right`（論理直交 2 辺に挟まれた連結角列の和＝直角）
    3. `angle_sum_2pi`（一周する連結角列または 2 平角和の合成＝$2\pi$）
    4. `angle_sum_equal` / `length_sum_equal` / `area_sum_equal`（隣接分割和 $a + b = c$）
    5. （※ `length_ratio` カードは `三角形の相似_AA.json` や `平行線と線分の比.json` の定理適用、および比例カード 2 枚の合成で生成）
  - **統一消去関数 `deduceFromPseudoEquations(env, eq1, eq2)`**：
    - ユーザーまたは AI が **2 枚の疑似数式カードをクリックするだけ** で、カード種別に応じて自動判定する：
      - 角の和 2 枚 → `addEqualAngles`（等角を自動登録・証明済み色＆等角マーク付与）
      - 長さの和 2 枚 → `addEqualLengths`（等長を自動登録・証明済み色＆等長マーク付与）
      - 面積の和 2 枚 → `addEqualAreas`（等積を自動登録・証明済み色＆等積マーク付与）
      - 比例式 2 枚 → 新しい比例式カード（推移・積・約分）または等長（`deduceLengthEqualityFromRatioPair`）を自動登録
      - 単一比例式カード（`a:b = a:c` 等の自己消去）→ 同一カード 2 回クリックまたは自動簡約で等長登録
    - 結果を表す共通ステートメントクラス `AlgebraDeduction extends Statement` 1 クラスに統一し、旧 `AngleEquality` / `LengthEquality` / `AreaEquality` の 3 クラスを廃止する。

### 3.4 ツールバー・`enums.ts`・`relations.ts`・`ai_workspace.ts` の削減

| ファイル | 削除する要素 | 削減効果 |
|---|---|---|
| `plane/ts/enums.ts` | `TriangleCongruenceReason`, `TriangleSimilarityReason`, `LengthEqualityReason`, `AngleEqualityReason`, `AreaEqualityReason`, `PseudoEquationKind.area_half_equal` | 215 行 → 約 90 行 |
| `plane/ts/relations.ts` | `congruentTriangles`, `similarTriangles`, `addCongruentSimilarTriangles`, `addCongruentTriangles`, `addSimilarTriangles`, `getTrianglesByAngle`, `getTrianglesByLengthSymbol`, `findTrianglePairByAngles`, `findTrianglePairByLengthSymbols` | 1,347 行 → 約 950 行 |
| `plane/ts/predicates.ts` / `predicate_types.ts` | `congruentTrianglesCodec`, `similarTrianglesCodec`, `matchesTrianglePairLogical` | 約 200 行削減 |
| `plane/ts/tool.ts` | `TriangleSelector`, `TrianglePairSelector`, `TriangleCongruenceBuilder`, `TriangleSimilarityBuilder`, `LengthEqualityBuilder`, `AngleEqualityBuilder`, `AreaEqualityBuilder`（計 7 クラス） | 2,796 行 → 約 2,050 行 |
| `plane/ts/ai_workspace.ts` | 上記 5 ツールボタン（24 → 19 個）、旧 15 理由アイコン描画（`drawEnumIconVector`）、旧ツール進行スロット（`inspectToolProgress`） | 2,889 行 → 約 2,150 行 |

#### AI 画面における効果
- ツールバーのボタン数が減り、理由選択画面（`enum_select`）は「和のカード種別を選ぶ 1 ツールのみ」になる。
- 推移律クリックが不要になり、「合同 7 クリック → 対応辺 4 クリック」も「定理適用 1 回」へ統合されるため、**1 定理あたりの平均クリック数自体が短縮し、AI の探索難度（ホライズン長）が大幅に下がる**。

---

## 4. 詳細設計 D：`version: 4` 移行と定理依存 DAG 検証

### 4.1 `version: 4` JSON 形式

- `operation.ts` の `loadOperationsJSON` は `version >= 3` を受け付け、保存（`getOperationsText`）は `version: 4` を出力する。
- `data.axiomConclusions` が存在する場合は、`applyAxiomConclusions(env, data.axiomConclusions)` を用いて公理主張を登録するヘルパを `plane/ts/predicates.ts`（または `theorem_apply.ts`）に設ける。
- `TheoremApply` の JSON 形式：
  ```json
  {
      "op": "theorem",
      "theoremFile": "00_公理/三角形の合同_SAS.json",
      "pointMap": { "1": "10", "2": "11", "3": "12", "4": "10", "5": "11", "6": "13" },
      "lineMap": { "7": "20", "8": "21", "9": "22", "10": "20", "11": "23", "12": "24" },
      "circleMap": {},
      "anglePairs": [],
      "lengthSymbolPairs": []
  }
  ```

### 4.2 既存 299 問題（39 定理 ＋ 260 演習）の自動移行パイプライン

1. **変換スクリプト `tools/migrate_v3_to_v4.mjs`（新規）**：
   - 旧 `version: 3` の各 JSON をステップ実行しながら新 `version: 4` 操作列へ変換する：
     - `TriangleCongruenceBuilder`（SSS/SAS/ASA）を検知 → 対象 2 三角形の頂点・辺・対応角/長さ記号から `00_公理/三角形の合同_{SSS|SAS|ASA}.json` への `TheoremApply` を生成し、後続の `LengthEqualityBuilder/AngleEqualityBuilder/AreaEqualityBuilder(congruent_triangles)` を除去する。
     - `TriangleSimilarityBuilder`（AA）を検知 → `00_公理/三角形の相似_AA.json` への `TheoremApply` へ変換し、後続の `similar_triangles` 導出・相似比生成を吸収する。
     - `LengthEqualityBuilder(common_circle / radii_equal)` → `00_公理/同円の半径は等しい.json`（または `等半径円の半径は等しい.json`）への `TheoremApply` へ変換する。
     - `AreaEqualityBuilder(same_base_parallel)` → `02_三角形・四角形/平行線と面積.json` への `TheoremApply` へ変換する。
     - `PseudoEquationBuilder(area_half_equal)` → `00_公理/平行四辺形の半分.json` への `TheoremApply` へ変換する。
     - `PseudoEquationBuilder(length_ratio)` のうちタレス型（`isParallelRatioPair`）→ `03_相似・線分の比・三平方の定理/平行線と線分の比.json` への `TheoremApply` へ変換する。
     - 全 `equivalence_class` 操作 → 削除（`EquivalenceStore` 自動閉包で不要）。
     - 全 `pseudo_equation` 理由の等角・等長・等積 → 新 `AlgebraBuilder`（2 カードクリック）へ変換する。
2. **DSL コンパイラの更新（`tools/compile_exercise_dsl.mjs`）**：
   - 高水準演習 DSL（`tmp/exercises_dsl/batch*.json`）のコード生成バックエンドを `version: 4`（直接公理適用＋`AlgebraBuilder`）へ更新し、今後の新規演習問題も直接 `version: 4` で生成されるようにする。

### 4.3 定理依存 DAG 検証 ＆ 全件往復検証（`tools/verify_theorem_dag.mjs`）

新規検証スクリプト `tools/verify_theorem_dag.mjs` で以下 4 項目を一括検証する。

1. **公理・定理分離検査**：`axiomConclusions` を持つファイルが `public/drawings/00_公理/` 配下に厳密限定されていること。
2. **循環証明ゼロ（DAG 検査）**：全定理 JSON の `TheoremApply.theoremFile` から有向グラフを構築し、カーンのアルゴリズム（トポロジカルソート）で閉路が 0 件であること。
   - この DAG は Phase R3 にて `eval_visual_student.py` の `is_allowed_theorem_candidate`（旧・章番号比較）を置き換える正本データ（`theorem_dag.json`）としても出力する。
3. **全 299 問題往復検証**：`public/drawings/`（39 問）＋ `public/exercises/`（260 問）すべてについて、`theoremStartIndex` 時点で `completed === false`、終了時点で `completed === true` を確認する。
4. **数値近似ゼロ確認**：`plane/ts/deduction/`・`theorem_apply.ts`・`theorem_goal.ts` に座標誤差による論理フォールバックが残存していないこと。

---

## 5. Phase R2 の段階的実装順序（Step R2-1 〜 R2-5）

旧コードを削除する前に「新仕組みで全 299 問題が動くこと」を確立するため、以下の順序で進める。

| ステップ | 作業内容 | 主な対象ファイル |
|---|---|---|
| **Step R2-1** | 拡張 `theorem_matching.ts`（円・多角形対応・自己対称対応）＋ `buildMatchGraphFromEnv` 共通化 ＋ `operation.ts` `version: 4`・`circleMap`・`axiomConclusions` 対応 | `plane/ts/theorem_matching.ts`, `plane/ts/entity_mapping.ts`, `plane/ts/operation.ts`, `plane/ts/theorem_apply.ts`, `app/drawings.ts`, `app/ai_session.ts` |
| **Step R2-2** | `public/drawings/00_公理/` 新設 7 公理 JSON の作成（既存 2 公理の `axiomConclusions` 化含む） | `public/drawings/00_公理/*.json` |
| **Step R2-3** | 純粋量代数カーネル整備 ＋ 統合 `AlgebraBuilder`（`AlgebraDeduction`）実装 ＋ 数値近似フォールバック撤廃 | `plane/ts/deduction/pseudo_equation_deduction.ts`, `plane/ts/tool.ts`, `plane/ts/ai_workspace.ts` |
| **Step R2-4** | `tools/migrate_v3_to_v4.mjs` ＆ `tools/verify_theorem_dag.mjs` 作成、既存 39 定理＋260 演習を `version: 4` へ移行、`compile_exercise_dsl.mjs` 更新 | `tools/migrate_v3_to_v4.mjs`, `tools/verify_theorem_dag.mjs`, `tools/compile_exercise_dsl.mjs`, `public/drawings/**`, `public/exercises/**` |
| **Step R2-5** | 旧 5 推論ファイル・旧 5 ビルダー・`congruentTriangles` / `similarTriangles`・旧理由 `enum`・旧 AI ワークスペースアイコンの完全削除 ＋ `plane/docs/modules.md` 更新 | `plane/ts/deduction/*`, `plane/ts/enums.ts`, `plane/ts/relations.ts`, `plane/ts/predicates.ts`, `plane/ts/tool.ts`, `plane/ts/ai_workspace.ts`, `plane/ts/index.ts`, `plane/docs/modules.md` |
