# Phase R1 詳細設計書：幾何述語レジストリ一元化 ＆ 汎用同値類ストア化

本ドキュメントは、[architecture_overhaul_plan.md](./architecture_overhaul_plan.md) における **Phase R1** の実装可能な詳細設計を定めるものである。

Phase R1 の目的は、既存の `version: 3` 全 39 定理・260 演習問題および外部 API（`app/*`・`tools/*`）との **100% 互換性を維持したまま**、以下の 2 つを完遂し、Phase R2（公理 JSON 化・直接主張型公理への移行）の安全な土台を築くことである。

1. **汎用同値類ストア（`EquivalenceStore<T>` / `BipartiteEquivalenceStore<T>`）の導入**と `plane/ts/relations.ts` の重複マージ処理・潜在バグの解消。
2. **幾何述語レジストリ（`PredicateRegistry`）および共通エンティティ対応付けモジュールの導入**により、`theorem_apply.ts`・`theorem_goal.ts`・`property_discovery.ts`・`random_problem_generator.ts` に散在する 5 重重複コードを一元化する。

---

## 1. スコープ・非スコープ・制約条件

### 1.1 スコープ（Phase R1 で行うこと）
- 新規モジュール 4 本の作成（いずれも `plane/ts/` 配下）：
  1. `plane/ts/equivalence_store.ts`（汎用同値類・二部同値類ストア）
  2. `plane/ts/entity_mapping.ts`（GA→GB 写像と座標フォールバック参照 `Goal*Ref` の解決）
  3. `plane/ts/predicate_types.ts`（述語・事実・参照・コーデックの型定義）
  4. `plane/ts/predicates.ts`（全幾何述語コーデックの実装と `PREDICATE_REGISTRY`）
- 既存モジュール 6 本のリファクタリング：
  - `plane/ts/relation_history.ts`（`MyArray.remove` の `T3` 記録バグ修正）
  - `plane/ts/relations.ts`（内部実装を `EquivalenceStore` / `BipartiteEquivalenceStore` へ置換）
  - `plane/ts/theorem_apply.ts`（`snapshot` / `verify` / `apply` をレジストリ駆動へ置換）
  - `plane/ts/theorem_goal.ts`（`extract` / `evaluate` をレジストリ駆動へ置換）
  - `plane/ts/property_discovery.ts`（数値判定・候補探索をレジストリ駆動へ置換）
  - `plane/ts/random_problem_generator.ts`（`isAlreadyEstablished` をレジストリの `verifyCandidateLogical` へ委譲）

### 1.2 非スコープ（Phase R2 以降へ先送りするもの）
- `public/drawings/`・`public/exercises/` の JSON 形式変更（`version: 3` のまま維持）。
- `TriangleCongruence` / `TriangleSimilarity` / 旧推論ビルダー（`LengthEqualityBuilder` 等）の削除（Phase R2 で直接主張型公理 JSON へ移行すると同時に削除）。
- `app/*`・`tools/*` の公開インターフェース変更（既存エクスポートシグネチャを完全維持）。

### 1.3 遵守すべき技術制約
- **循環依存ゼロ**：`npm run check:cycles` がエラー 0 で通ること。
- **Undo / Redo ログ互換**：`MySet`・`MyArray`・`MyMap` を通じた `View.relationLogs` 記録を維持すること。
- **コーディング規約**：新規・修正する全 TypeScript ファイルは [CODING_RULES.md](../CODING_RULES.md)（日本語 Doxygen ブロックコメント、全制御構文 `{}`、4 スペースインデント、`else` 改行）を厳守すること。

---

## 2. モジュール階層と依存関係グラフ（循環依存ゼロ保証）

`plane/docs/modules.md` の既存レイヤリングを厳守し、新規 4 モジュールを **Layer 0** と **Layer 4** へ配置する。

```mermaid
flowchart TD
    L0A["Layer 0: relation_history.ts<br/>MySet / MyArray / MyMap"]
    L0B["Layer 0 [新規]: equivalence_store.ts<br/>EquivalenceStore / BipartiteEquivalenceStore"]
    L1["Layer 1: relations.ts<br/>Relations クラス + 検索/登録ラッパー"]
    L2["Layer 2: shape.ts / dimension_symbol.ts / constraint.ts"]
    L3["Layer 3: deduction/* / theorem_matching.ts"]
    L4A["Layer 4 [新規]: predicate_types.ts<br/>型・インターフェース定義（type-only中心）"]
    L4B["Layer 4 [新規]: entity_mapping.ts<br/>GA→GB写像 + Goal*Ref生成/解決"]
    L4C["Layer 4 [新規]: predicates.ts<br/>各述語Codec + PREDICATE_REGISTRY"]
    L5A["Layer 5: theorem_apply.ts"]
    L5B["Layer 5: theorem_goal.ts"]
    L5C["Layer 5: property_discovery.ts"]
    L5D["Layer 5: random_problem_generator.ts"]

    L0A --> L0B
    L0B --> L1
    L1 --> L2
    L2 --> L3
    L3 --> L4A
    L3 --> L4B
    L4A --> L4C
    L4B --> L4C
    L4C --> L5A
    L4C --> L5B
    L4C --> L5C
    L4C --> L5D
    L5B --> L5D
    L5C --> L5D
```

### 循環が起きない根拠
- `equivalence_store.ts` は `relation_history.ts` と `import type { Env }` のみに依存する。
- `entity_mapping.ts` と `predicates.ts` は Layer 1〜3 のみを参照し、`theorem_apply.ts` / `theorem_goal.ts` / `property_discovery.ts` / `random_problem_generator.ts` は一切参照しない。
- `shape_history.ts` が参照する `TheoremApplication` は引き続き `theorem_apply.ts` に置くため、既存の依存方向は一切変わらない。

---

## 3. 詳細設計 A：汎用同値類ストア（`equivalence_store.ts` ＆ `relations.ts`）

### 3.1 `relation_history.ts` の先行修正（1 箇所）

`MyArray.remove(x: T)`（[plane/ts/relation_history.ts](../plane/ts/relation_history.ts#L356-L368)）では、現在 `splice` の後に `this.data[index]` を読んでいるため、削除された要素ではなく「詰まった次の要素」が `T3` に記録されている。Phase R1 で以下のように修正する。

```typescript
const [removed] = this.data.splice(index, 1);
this.env.view!.relationLogs.push(new T3(this.data, removed, index));
```

### 3.2 `EquivalenceStore<T>` の設計（`plane/ts/equivalence_store.ts`）

対象：`equalLengths`（`LengthSymbol`）、`equalCircleArcs`（`CircleArc`）、`equalAreas`（`Polygon`、`isEqual` による値同値）。

```typescript
/**
 * @brief 変更履歴（relationLogs）に対応した汎用同値類ストアを表す。
 * @details 内部表現として既存のMyArray<MySet<T>>をそのまま所有し、既存参照互換性とUndoログ互換性を維持する。
 */
export class EquivalenceStore<T> {
    /**
     * @brief 同値類グループの配列（既存 env.relations.* の実体）。
     */
    readonly groups: MyArray<MySet<T>>;
    /**
     * @brief 2要素の同一性判定関数（既定は厳密等価）。
     */
    private readonly equals: (a: T, b: T) => boolean;

    constructor(env: Env, equals?: (a: T, b: T) => boolean);

    /**
     * @brief 全グループを初期化する。
     */
    clear(): void;

    /**
     * @brief 要素が所属する同値類グループを検索する。
     */
    findGroup(item: T): MySet<T> | undefined;

    /**
     * @brief 2要素を同じ同値類へ統合する（複数グループに跨る場合は自動でマージする）。
     */
    unite(a: T, b: T): void;

    /**
     * @brief 2要素が同一または同じ同値類に属するか判定する。
     */
    areEquivalent(a: T, b: T): boolean;

    /**
     * @brief 全同値類から順序なしペア一覧を重複なく列挙する。
     */
    enumeratePairs(filter?: (item: T) => boolean): [T, T][];
}
```

#### `Polygon` の値同値（`isEqual`）への対応
- `equalAreas` では異なる `Polygon` インスタンスでも頂点集合が一致すれば同一図形とみなす（`polyA.isEqual(polyB)`）。
- `equals` を渡した場合、`findGroup(item)` はまず `s.has(item)` を試し、見つからなければ `equals` で要素走査する（通常型では `O(1)` の `Set.has` のみで終了）。
- これにより `addEqualLengths`・`addEqualCircleArcs`・`addEqualAreas` と `isEqualLength`・`areEqualCircleArcs`・`isEqualArea` の 6 関数が、すべて `EquivalenceStore<T>` の 1〜3 行委譲へ圧縮される。

### 3.3 `BipartiteEquivalenceStore<T>` の設計（`plane/ts/equivalence_store.ts`）

対象：
- `perpendicularPairs`（`AbstractLine`：同側＝平行、異側＝垂直）
- `supplementaryAngles`（`Angle`：同側＝等角、異側＝補角）

```typescript
/**
 * @brief 対立関係（垂直・補角）と同値関係（平行・等角）を同時に管理する二部同値類ストアを表す。
 * @details 内部表現として既存のMyArray<[MySet<T>, MySet<T>]>をそのまま所有する。
 */
export class BipartiteEquivalenceStore<T> {
    /**
     * @brief 二部同値類ペアの配列（既存 env.relations.* の実体）。
     */
    readonly pairs: MyArray<[MySet<T>, MySet<T>]>;

    constructor(env: Env);

    /**
     * @brief 全ペアを初期化する。
     */
    clear(): void;

    /**
     * @brief 要素が所属するペアと側番号（0または1）を検索する。
     */
    locate(item: T): { readonly pair: [MySet<T>, MySet<T>]; readonly side: 0 | 1 } | undefined;

    /**
     * @brief 2要素を同じ側（平行・等角）へ統合する。
     * @return すでに同一ペアの反対側同士だった場合（例：補角同士が等角＝直角）は、そのペアを返す。それ以外はundefined。
     */
    uniteSameSide(a: T, b: T): [MySet<T>, MySet<T>] | undefined;

    /**
     * @brief 2要素を反対側（垂直・補角）へ統合する。
     * @return すでに同一ペアの同じ側同士だった場合（矛盾・直角化）はそのペアを返す。それ以外はundefined。
     */
    uniteOppositeSide(a: T, b: T): [MySet<T>, MySet<T>] | undefined;

    /**
     * @brief 指定要素と同じ側の集合を返す。
     */
    getSameSide(item: T): MySet<T> | undefined;

    /**
     * @brief 指定要素と反対側の集合を返す。
     */
    getOppositeSide(item: T): MySet<T> | undefined;

    /**
     * @brief 2要素が同じ側（平行・等角）に属するか調べる。
     */
    areSameSide(a: T, b: T): boolean;

    /**
     * @brief 2要素が反対側（垂直・補角）に属するか調べる。
     */
    areOppositeSide(a: T, b: T): boolean;

    /**
     * @brief 同じ側の全順序なしペアを重複なく列挙する。
     */
    enumerateSameSidePairs(filter?: (item: T) => boolean): [T, T][];

    /**
     * @brief 反対側の全順序なしペアを重複なく列挙する。
     */
    enumerateOppositeSidePairs(filter?: (item: T) => boolean): [T, T][];
}
```

#### 既存 `relations.ts` の 2 つの潜在バグを同時に修正
1. **旧 `addParallelLines` の `default: throw new MyError()` 問題**：
   - 2 本の平行線が「すでに別々の垂直グループに属する線同士」を結び付けたとき、旧コードは例外を投げていた。
   - `uniteSameSide(a, b)` では 2 つの二部ペア `[S0, S1]` と `[T0, T1]` について、`(side1, side2)` を揃えて `S[side1] ∪= T[side2]`・`S[1-side1] ∪= T[1-side2]` とマージし、旧ペアを `remove` する。
2. **旧 `addPerpendicularPairs` / `addSupplementaryAngles` の片側マージ漏れ**：
   - `a` と `b` が別々の既存ペアに属していた場合、旧コードは最初に見つかった片方だけに追加してしまい、要素が 2 ペアに重複存在していた。
   - `uniteOppositeSide(a, b)` では `locA` と `locB` の両方を調べ、別ペアならクロス対応 `S[sideA] ∪= T[1-sideB]`・`S[1-sideA] ∪= T[sideB]` で完全マージする。
3. **補角同士が等角になったときの直角化**：
   - `addEqualAngles` で `uniteSameSide(angle1, angle2)` が衝突ペアを返した場合（または `isLinearPair(angle1, angle2)` の場合）に、そのペアの全角を `rightAngles` へ追加し、各角の 2 直線を `addPerpendicularPairs` へ登録する既存挙動をそのまま保持する。

### 3.4 `Relations` クラスの互換維持設計

外部ファイル（`app/automation_bridge.ts`・`ai_render.ts`・`ai_workspace.ts`・`view.ts` 等）が `env.relations.equalLengths` 等を直接走査しても壊れないよう、`Relations` クラスは以下のようにストアと既存プロパティを併設する。

```typescript
export class Relations {
    readonly parallelPerpStore: BipartiteEquivalenceStore<AbstractLine>;
    readonly equalCircleArcStore: EquivalenceStore<CircleArc>;
    readonly angleEquivStore: BipartiteEquivalenceStore<Angle>;
    readonly equalLengthStore: EquivalenceStore<LengthSymbol>;
    readonly equalAreaStore: EquivalenceStore<Polygon>;

    // 既存コードとの 100% 互換プロパティ（ストアの内部コレクションへの参照）
    readonly perpendicularPairs: MyArray<[MySet<AbstractLine>, MySet<AbstractLine>]>;
    readonly equalCircleArcs: MyArray<MySet<CircleArc>>;
    readonly supplementaryAngles: MyArray<[MySet<Angle>, MySet<Angle>]>;
    readonly equalLengths: MyArray<MySet<LengthSymbol>>;
    readonly equalAreas: MyArray<MySet<Polygon>>;
    // ...以下既存プロパティ（angleSums, rightAngles, ...）そのまま維持
}
```

コンストラクタで `this.equalLengths = this.equalLengthStore.groups;` のように同一インスタンス参照を束縛するため、オーバーヘッドゼロ・破壊的変更ゼロで `relations.ts` の内部実装を全面刷新できる。

---

## 4. 詳細設計 B：共通エンティティ対応付け ＆ 参照解決（`entity_mapping.ts`）

現在、`theorem_apply.ts`（GA→GB 写像）と `theorem_goal.ts`（`Goal*Ref` 生成と任意 `Env` での座標フォールバック解決）に分散しているエンティティ探索ロジックを `plane/ts/entity_mapping.ts` へ集約する。

### 4.1 公開する 2 つの柱

#### 柱 1：`Goal*Ref` 参照生成と `EnvEntityIndex` による解決
現在 `theorem_goal.ts` は `extractTheoremGoals` と `evaluateTheoremGoals` の冒頭で毎回 `allPoints / allLines / allAngles / allSymbols / allPolygons` を 5 回フィルタ生成し、各 `resolve*` 関数へ 4 引数ずつ渡している。これを 1 つの索引オブジェクト `EnvEntityIndex` へまとめる。

```typescript
/**
 * @brief 環境内の実図形を種別ごとに事前索引化したスナップショット。
 */
export interface EnvEntityIndex {
    readonly env: Env;
    readonly points: Point[];
    readonly lines: AbstractLine[];
    readonly angles: Angle[];
    readonly lengthSymbols: LengthSymbol[];
    readonly polygons: Polygon[];
    readonly circles: CircleArc[];
}

export function buildEnvEntityIndex(env: Env): EnvEntityIndex;
export function makePointRef(pt: Point): GoalPointRef;
export function makeLineRef(env: Env, line: AbstractLine): GoalLineRef;
export function makeAngleRef(angle: Angle): GoalAngleRef;
export function makeLengthRef(sym: LengthSymbol): GoalLengthSymbolRef;
export function makePolygonRef(poly: Polygon): GoalPolygonRef;

export function resolvePointRef(index: EnvEntityIndex, ref: GoalPointRef): Point | undefined;
export function resolveLineRef(index: EnvEntityIndex, ref: GoalLineRef): AbstractLine | undefined;
export function resolveAngleRef(index: EnvEntityIndex, ref: GoalAngleRef): Angle | undefined;
export function resolveLengthRef(index: EnvEntityIndex, ref: GoalLengthSymbolRef): LengthSymbol | undefined;
export function resolvePolygonRef(index: EnvEntityIndex, ref: GoalPolygonRef): Polygon | undefined;
```

#### 柱 2：`TheoremEntityMapper`（GA → GB 写像コンテキスト）
現在 `theorem_apply.ts` の `verifyTheoremHypotheses` と `applyTheorem` で重複して組み立てている `userAngleMap` / `userLengthMap` / `anglesB` / `symbolsB` / `polygonsB` / `circlesB` および `resolveMappedAngleWithEquality` / `resolveMappedLengthWithEquality` を 1 つのクラス `TheoremEntityMapper` へ集約する。

```typescript
/**
 * @brief 定理側(GA)の図形を作図側(GB)の対応図形へ写像するコンテキスト。
 */
export class TheoremEntityMapper {
    readonly envA: Env;
    readonly envB: Env;
    readonly indexA: EnvEntityIndex;
    readonly indexB: EnvEntityIndex;
    readonly solution: TheoremMatchSolution;
    readonly userAngleMap: Map<Angle, Angle>;
    readonly userLengthMap: Map<LengthSymbol, LengthSymbol>;

    mapPoint(pointA: Point): Point | undefined;
    mapLine(lineA: AbstractLine): AbstractLine | undefined;
    mapAngle(angleA: Angle): Angle | undefined;
    mapAngleViaEquality(
        angleA: Angle,
        conclusionSet?: ReadonlySet<string>
    ): { readonly mapped: Angle; readonly touchesConclusion: boolean } | undefined;
    mapLengthSymbol(symA: LengthSymbol): LengthSymbol | undefined;
    mapLengthSymbolViaEquality(
        symA: LengthSymbol,
        conclusionSet?: ReadonlySet<string>
    ): LengthSymbol | undefined;
    mapPolygon(polyA: Polygon): Polygon | undefined;
    mapCircleArc(circleA: CircleArc): CircleArc | undefined;
    mapTriangle(triA: Triangle): Triangle | undefined;
}
```

- `findMappedAngle` の半直線上の対応点照合＋対頂角・補角の相対向き絞り込み（[theorem_apply.ts](../plane/ts/theorem_apply.ts#L217-L380)）も `TheoremEntityMapper.mapAngle` に 1 本化し、`verify` と `apply` の両方で同一ロジックを共有する。

---

## 5. 詳細設計 C：幾何述語レジストリ（`predicate_types.ts` ＆ `predicates.ts`）

### 5.1 対象とする全述語一覧と参加フェーズマトリクス

Phase R1 で扱う述語を漏れなく一覧化し、どの機能（仮定検証 / 定理適用 / 目標抽出・評価 / 数値発見・不変性検証）に参加するかを明確化する。

| `PredicateKind` | 仮定 (`verify`) | 主張適用 (`apply`) | 目標 (`goal`) | 数値発見 (`discovery`) | Phase R2 予定 |
|---|:---:|:---:|:---:|:---:|---|
| `equal_angle` | ○ | ○ | ○ | ○ | 維持 |
| `right_angle` | ○ | −（※1） | ○ | ○ | 維持 |
| `equal_length` | ○ | ○ | ○ | ○ | 維持 |
| `parallel` | ○ | ○ | ○ | ○ | 維持 |
| `perpendicular` | ○ | ○ | ○ | ○ | 維持 |
| `equal_area` | ○ | ○ | ○ | − | 維持 |
| `equal_circle_arc` | ○ | − | − | − | 維持 |
| `point_on_circle` | ○ | ○（※2） | − | − | 維持（数値判定撤廃） |
| `angle_sum` | − | ○ | ○ | − | 維持 |
| `length_sum` | − | − | ○ | − | 維持 |
| `area_sum` | − | − | ○ | − | 維持 |
| `length_ratio` | − | ○ | ○ | ○ | 維持 |
| `congruent_triangles` | − | ○ | ○ | − | **R2 で廃止**（直接主張公理化） |
| `similar_triangles` | − | ○ | ○ | − | **R2 で廃止**（直接主張公理化） |
| `case_split_proved` | − | − | ○ | − | 維持 |

- ※1：`right_angle` の適用は `perpendicular` および `equal_angle`（線対・補角一致）を通じて付与される現行仕様を維持する。
- ※2：`point_on_circle` の適用は背理法（`envA.caseTree.root !== undefined`）時の共円結論転記として現行仕様を維持し、Phase R2 で論理化へ移行する。

### 5.2 重要な細部仕様：フィルタリング規則の違いを明示する

現行コードの詳細調査で判明した、**絶対に潰してはならない 3 つの挙動差** を設計パラメータとして明示する。

1. **主張 ID フィルタの一致モード（`conclusionMatchMode`）**：
   - `applyTheorem`（定理適用）では、2 項関係（等角・等長・平行・垂直・等積）に対して **「片方でも `conclusionSet` に含まれれば適用（`"any"`）」** である（例：仮定の角と結論の角が等しい場合、結論側 ID のみが `theoremConclusionShapeIds` に入る）。
   - `extractTheoremGoals`（目標抽出）では、2 項関係に対して **「両方とも `conclusionSet` に含まれる（`"all"`）」** である。
   - → `PredicateExtractOptions` に `readonly conclusionMatchMode?: "any" | "all"` を明示し、両方の厳密仕様を 100% 再現する。
2. **直角判定の統一（`isAngleRightLogical`）**：
   - `angle.isRightAngle() || env.relations.rightAngles.has(angle) || isPerpendicular(env, angle.lineA, angle.lineB)` を単一ヘルパ `isAngleRightLogical(env, angle)` へ統一する。
   - さらに `right_angle` の検証（`verifyLogical` / `verifyGoalRef`）では、対応する `Angle` が未作図でも、対応する 2 直線が `isPerpendicular(env, lineA, lineB)` なら成立とみなす現行フォールバックをコーデック内に収める。
3. **履歴順序の保証（`TheoremApplication` → `createdConstraints`）**：
   - `applyTheorem` は `envB.view.addShape(theoremApp)` の**後**に `createdConstraints` を追加する。
   - そのため、各コーデックの `applyToEnv(envB, fact)` は `envB.view.addShape` を呼ばず、`{ applied: boolean, createdShapes: Shape[], affectedShapes: MathEntity[] }` を返す設計とする。

### 5.3 `GeometricPredicateCodec` の厳密な TypeScript 定義（`plane/ts/predicate_types.ts`）

```typescript
/**
 * @brief サポートする全幾何述語の識別子。
 */
export type PredicateKind =
    | "equal_angle"
    | "right_angle"
    | "equal_length"
    | "parallel"
    | "perpendicular"
    | "equal_area"
    | "equal_circle_arc"
    | "point_on_circle"
    | "angle_sum"
    | "length_sum"
    | "area_sum"
    | "length_ratio"
    | "congruent_triangles"
    | "similar_triangles"
    | "case_split_proved";

/**
 * @brief 事実抽出時のフィルタオプション。
 */
export interface PredicateExtractOptions {
    /**
     * @brief 除外する図形ID集合（仮定スナップショット時の主張図形除外）。
     */
    readonly excludeShapeIds?: ReadonlySet<string>;
    /**
     * @brief 対象とする主張図形ID集合（定理適用・目標抽出時）。
     */
    readonly conclusionShapeIds?: ReadonlySet<string>;
    /**
     * @brief conclusionShapeIdsの判定方式（any: 1つ以上含む、all: すべて含む）。
     */
    readonly conclusionMatchMode?: "any" | "all";
    /**
     * @brief trueの場合は表示中（visible）の図形のみを対象とする。
     */
    readonly visibleOnly?: boolean;
}

/**
 * @brief 1件の事実をGBへ適用した結果。
 */
export interface PredicateApplyResult {
    /**
     * @brief 実際に1件以上の関係・拘束を追加した場合はtrue。
     */
    readonly applied: boolean;
    /**
     * @brief 履歴へ追加すべき生成済み拘束・疑似数式（view.addShapeは呼出元が実行）。
     */
    readonly createdShapes: Shape[];
    /**
     * @brief 関係が付与された対象図形一覧（TheoremApplication.shapes用）。
     */
    readonly affectedShapes: MathEntity[];
}

/**
 * @brief 幾何述語1種別に関する抽出・写像・論理検証・適用・目標変換・数値判定の統一コーデック。
 */
export interface GeometricPredicateCodec<
    TKind extends PredicateKind = PredicateKind,
    TFact extends { readonly kind: TKind } = { readonly kind: TKind },
    TGoal extends { readonly kind: TKind } = { readonly kind: TKind },
> {
    /**
     * @brief 述語種別。
     */
    readonly kind: TKind;
    /**
     * @brief 各パイプラインへの参加フラグ。
     */
    readonly capabilities: {
        readonly hypothesis: boolean;
        readonly apply: boolean;
        readonly goal: boolean;
        readonly discovery: boolean;
    };

    /**
     * @brief 環境から論理的に成立している事実一覧を抽出する（重複除去済み）。
     */
    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): TFact[];

    /**
     * @brief 同一事実の重複排除に使う正規化キーを返す。
     */
    factKey(fact: TFact): string;

    /**
     * @brief GA側の事実をGB側の事実へ写像する（仮定検証・定理適用で使用）。
     */
    mapFact?(
        factA: TFact,
        mapper: TheoremEntityMapper,
        conclusionSet?: ReadonlySet<string>
    ): TFact | undefined;

    /**
     * @brief 環境で対象事実が論理的に成立しているか検証する。
     */
    verifyLogical(env: Env, fact: TFact): boolean;

    /**
     * @brief 仮定検証時の不成立メッセージを生成する（hypothesis=true時）。
     */
    describeFailure?(factA: TFact, mappedB?: TFact): string;

    /**
     * @brief 対象事実を証明済み関係・拘束としてGBへ適用する（apply=true時）。
     */
    applyToEnv?(envB: Env, factB: TFact): PredicateApplyResult;

    /**
     * @brief 事実を座標フォールバック付きTheoremGoalへ変換する（goal=true時）。
     */
    toGoal?(index: EnvEntityIndex, fact: TFact): TGoal;

    /**
     * @brief TheoremGoalが任意環境で論理的に達成されているか評価する（goal=true時）。
     */
    evaluateGoal?(index: EnvEntityIndex, goal: TGoal): boolean;
}
```

### 5.4 数値判定・不変性質発見との統合インターフェース（`predicates.ts`）

`property_discovery.ts` の 6 種の候補（`equal_angle`, `right_angle`, `equal_length`, `parallel`, `perpendicular`, `length_ratio`）では、`LengthSymbol` が未作図の線分（`LineByPoints`）も候補対象に含める仕様がある。そのため、`predicates.ts` では以下を共通提供する。

1. **数値判定ヘルパの集約**：`holdsPropertyCandidate`・`holdsConstraint`・`findPropertyCandidates` が使う基本数値関数（`measureAngleRad`, `measureLength`, `areLengthsEqual`, `areLinesParallel`, `areLinesPerpendicular`, `areLengthRatiosEqual`）を整理して公開。
2. **論理既成立チェックの一元化（`isPropertyCandidateAlreadyEstablished(env, candidate)`）**：
   - 現在 `random_problem_generator.ts`（[L1420-L1520](../plane/ts/random_problem_generator.ts#L1420-L1520)）に約 100 行で重複実装されている `isAlreadyEstablished` と `isLengthRatioAlreadyEstablished` を、`predicates.ts` の論理検証へ一本化する。
   - `LengthSymbol` を持つ線分は `env.relations.pointsToLengthSymbol` から解決して対応コーデックの `verifyLogical` を呼ぶだけで判定できる。

---

## 6. 既存 4 ファイルのリファクタリング設計（Before / After）

### 6.1 `plane/ts/relations.ts`（1,599 行 → 約 850 行）
- `addEqualLengths` / `isEqualLength` → `env.relations.equalLengthStore` へ委譲
- `addEqualAreas` / `isEqualArea` → `env.relations.equalAreaStore` へ委譲
- `addEqualCircleArcs` / `areEqualCircleArcs` → `env.relations.equalCircleArcStore` へ委譲
- `addParallelLines` / `addPerpendicularPairs` / `getParallelLines` / `getPerpendicularLines` / `isPerpendicular` → `env.relations.parallelPerpStore` へ委譲
- `addSupplementaryAngles` / `addEqualAngles` / `isEqualAngle` → `env.relations.angleEquivStore` へ委譲（線対・補角衝突時の直角＋垂直自動登録ロジックのみ残す）
- `initRelations` は各ストアの `.clear()` を呼ぶだけに整理。

### 6.2 `plane/ts/theorem_apply.ts`（1,574 行 → 約 380 行）
- 既存の公開型 `TheoremHypothesisSnapshot`・`VerifyTheoremHypothesesInput/Result`・`ApplyTheoremInput/Result`・`TheoremApplication` はすべてそのまま維持。
- **内部処理の置換**：
  - `snapshotTheoremHypotheses`：`HYPOTHESIS_CODECS` を走査して `extractFacts` を呼び、`TheoremHypothesisSnapshot` の各配列へ詰めるだけにする（約 200 行 → 約 55 行）。
  - `verifyTheoremHypotheses`：`TheoremEntityMapper` を構築し、スナップショット（または `extractFacts`）の各事実に対して `codec.mapFact` → `codec.verifyLogical` を回すだけにする（約 220 行 → 約 70 行）。
  - `applyTheorem`：`TheoremEntityMapper` を構築し、`APPLY_CODECS` ごとに `extractFacts(indexA, { conclusionShapeIds, conclusionMatchMode: "any" })` → `codec.mapFact` → 重複キー判定 → `codec.applyToEnv` を実行し、末尾で `TheoremApplication` と `createdConstraints` を履歴登録する（約 600 行 → 約 95 行）。
  - すべてのエンティティ検索関数（`findMappedAngle` 等）は `entity_mapping.ts` へ移管。

### 6.3 `plane/ts/theorem_goal.ts`（1,580 行 → 約 320 行）
- 既存の公開型 `TheoremGoal`・`TheoremGoalSet`・`TheoremGoalEvaluation`・`Goal*Ref` はすべてそのまま維持（`Goal*Ref` は `entity_mapping.ts` から再エクスポート）。
- **内部処理の置換**：
  - `extractTheoremGoals(startEnv, endEnv, theoremConclusionShapeIds)`：
    - `startIndex = buildEnvEntityIndex(startEnv)`、`endIndex = buildEnvEntityIndex(endEnv)` を構築。
    - `GOAL_CODECS` ごとに `endFacts = codec.extractFacts(endIndex, { conclusionShapeIds, conclusionMatchMode: "all" })` を抽出し、各事実を `goal = codec.toGoal(endIndex, fact)` へ変換したうえで **`!codec.evaluateGoal(startIndex, goal)`（仮定時点で未成立）のものだけを目標に追加** する。
    - ※ `length_ratio` の補助線等長置換および 0 件時フォールバック（重心 2:1 等、`hitCount >= 2`）と `case_split_proved` 抽出も、コーデックまたは専用フックで 100% 同一挙動を維持する。
  - `evaluateTheoremGoals(env, goalSet)`：
    - `index = buildEnvEntityIndex(env)` を 1 回構築し、各 `goal` に対し `getPredicateCodec(goal.kind).evaluateGoal!(index, goal)` を呼ぶだけの約 25 行のループへ圧縮する。

### 6.4 `plane/ts/property_discovery.ts` ＆ `plane/ts/random_problem_generator.ts`
- `property_discovery.ts`：重複していた数値判定と候補生成ロジックを整理し、型・公開 API（`findPropertyCandidates`, `holdsPropertyCandidate`, `holdsConstraint`, `verifyAllConstraintsHold`, `discoverInvariantProperties` 等）を完全維持する。
- `random_problem_generator.ts`：`isAlreadyEstablished` と `isLengthRatioAlreadyEstablished`（約 100 行）を削除し、`predicates.ts` の `isPropertyCandidateAlreadyEstablished(env, candidate)` の 1 行呼び出しへ置き換える。

---

## 7. テスト・検証計画（回帰ゼロの機械的保証）

Phase R1 は **挙動を一切変えない純粋な構造リファクタリング（＋二部同値類マージのバグ修正）** であるため、以下の 4 段階検証で 100% 回帰がないことを機械的に確認する。

### ステップ 1：静的検査・ビルド検査
```bash
npm run typecheck
npm run check:cycles
npm run build
```

### ステップ 2：変更前ベースラインのスナップショット取得（ゴールデンテスト）
Phase R1 の編集に入る前に、Node.js（既存の `registerHooks` ローダ使用）で **全 39 定理（`public/drawings`）＋全 260 演習問題（`public/exercises`）** に対し、以下を JSON スナップショットとして `tmp/r1_baseline.json` へ保存する。
- 各問題の `extractTheoremGoals(startEnv, endEnv, conclusionShapeIds)` の出力（目標件数・種別一覧）
- `evaluateTheoremGoals(startEnv, goalSet)` の結果（仮定時点では未完了であること）
- `evaluateTheoremGoals(endEnv, goalSet)` の結果（完了時点では `completed === true` であること）
- 各問題での `snapshotTheoremHypotheses(startEnv)` の結果
- 既存の `TheoremApplication` を含む問題における `verifyTheoremHypotheses` と `applyTheorem` の成否および `appliedCount`

### ステップ 3：単体テスト（新規ストアとバグ修正の確認）
一時検証スクリプト（`tmp/verify_phase_r1.mjs`）で以下を検証する。
1. `EquivalenceStore<T>`：推移マージ（`{A,B}` と `{C,D}` を `unite(B,C)` で統合）、`Polygon.isEqual` による別インスタンス同値判定。
2. `BipartiteEquivalenceStore<T>`：
   - 2 つの独立した垂直ペア `[l1]⊥[l2]` と `[l3]⊥[l4]` に対して `addParallelLines(l1, l3)` を呼んだとき、例外にならず `[l1,l3]⊥[l2,l4]` に統合され `isPerpendicular(l1, l4) === true` になること（旧実装のバグ修正確認）。
   - `addPerpendicularPairs(l1, l4)` で 2 つの独立ペアが正しくクロス統合されること。
   - 補角ペアの反対側同士に `addEqualAngles` を呼んだとき、両側が `rightAngles` に登録され `isPerpendicular` も成立すること。
3. `MyArray.remove` の `T3` ログに実際に削除された要素が記録されること。

### ステップ 4：ベースライン完全一致確認 ＋ ランダム問題生成ドライラン
- ステップ 2 と同じスクリプトを Phase R1 適用後に再実行し、`tmp/r1_baseline.json` と **全 299 問題で目標抽出・仮定スナップショット・完了判定が 100% 一致** することを確認する。
- ランダム問題生成のドライラン（`node tools/generate_self_problems.mjs --mode random-graph --difficulty small --count 5 --jobs 1 --dry-run`）がエラーなく通ることを確認する。

---

## 8. Phase R1 の実装順序（作業ステップ）

安全に差分を積み上げるため、以下の 5 ステップで順次実装・検証する。

1. **ベースライン採取**：全 299 問題のゴールデン結果 `tmp/r1_baseline.json` を採取する。
2. **Step R1-1（ストア基盤）**：`relation_history.ts` の `T3` 修正 ＋ `plane/ts/equivalence_store.ts` 新規作成 ＋ `plane/ts/relations.ts` のストア化（`typecheck` / `check:cycles` 通過確認）。
3. **Step R1-2（エンティティ写像＆述語レジストリ）**：`plane/ts/entity_mapping.ts`・`plane/ts/predicate_types.ts`・`plane/ts/predicates.ts` を新規作成（`typecheck` / `check:cycles` 通過確認）。
4. **Step R1-3（クライアント移行）**：`theorem_apply.ts` → `theorem_goal.ts` → `property_discovery.ts` → `random_problem_generator.ts` の順にレジストリ呼び出しへ切替・重複コード削除。
5. **Step R1-4（全件回帰検証＆ドキュメント更新）**：全 299 問題ベースライン比較、単体テスト、`npm run typecheck && npm run check:cycles && npm run build`、ランダム生成ドライランを通過させ、`plane/docs/modules.md` のモジュール表を更新して Phase R1 を完了とする。
