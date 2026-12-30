# ランダム作図・逐次拘束・不変性質探索による自律問題生成仕様

本ドキュメントは、テンプレートに依存せず `sakuzu` の既存機能（作図・拘束・再計算・不変性質探索）のみを用いて、初等幾何の未知証明問題を自律生成・検証・解答するための仕様を定めるものである。

関連ドキュメント：
- [ai_phase5_roadmap.md](./ai_phase5_roadmap.md)：Phase 5 全体ロードマップ（Phase 5D 自律問題生成の位置づけ）
- [plane/ts/constraint.ts](../plane/ts/constraint.ts)：`sakuzu` の幾何拘束と逐次座標補正の実装
- [plane/ts/property_discovery.ts](../plane/ts/property_discovery.ts)：性質候補の数値探索・点摂動・不変性検証の実装
- [plane/ts/theorem_goal.ts](../plane/ts/theorem_goal.ts) / [plane/ts/deduction/pseudo_equation.ts](../plane/ts/deduction/pseudo_equation.ts)：比例・積（`length_ratio`）を含む証明目標の抽出・自動判定および疑似数式カード表現
- [tools/generate_self_problems.mjs](../tools/generate_self_problems.mjs)：現行テンプレート方式の Phase 5D-1 問題生成スクリプト

---

## 1. 目的と基本設計方針

### 1.1 背景と目的
現行の [tools/generate_self_problems.mjs](../tools/generate_self_problems.mjs) は、あらかじめ用意された 11 種の幾何テンプレートに対して座標・比率をランダム化する方式であり、生成成功率が高い反面、テンプレート外の構造を持つ未知問題を生み出せない。

本仕様では、以下の手順によって**テンプレート非依存の自律問題生成**を実現する。

1. 点・線分・円などの基本作図操作をランダムに実行し、図形の結合グラフを生成する。
2. 等長・等角・平行・垂直などの拘束操作を 1 つずつランダムに適用する。
3. 矛盾や干渉によって既存の拘束が崩れた場合は数値的に検出し、その拘束を棄却する。
4. 拘束した部分以外で、等長・等角・平行・垂直・直角・比例／積などの性質が成り立つ部分を数値的に探索する。
5. 頂点を微小移動させて、すべての仮定拘束を維持したまま対象性質が恒常的に成り立ち続けるか検証する。
6. 恒常性が確認された性質を主張とする証明問題を作成し、AI による証明探索へ渡す。

### 1.2 連立ソルバーを使わない設計方針
- 汎用的な連立数値制約ソルバーは導入せず、**`sakuzu` 既存の作図操作・拘束操作と逐次補正のみ**を使用する。
- 複数拘束の矛盾・過拘束・`sakuzu` 逐次補正同士の干渉（後の補正が前の補正を崩す現象）は、**全仮定拘束の数値チェックによる矛盾検出と棄却（ロールバック）**で排除する。
- これにより、生成されたすべての問題が **`sakuzu` の `operations` JSON として 100% 再現可能** であり、既存の学習・評価・蒸留パイプライン（`eval_visual_student.py` / `distill_trajectories.py` / `run_curriculum_loop.py`）へそのまま投入できる。

### 1.3 実装言語と責務分担（TypeScript 生成 ⇔ Python 証明）
処理系は以下の通り疎結合に分離し、問題 JSON（`version: 3`）をインターフェースとする。

- **定理候補の生成・検証（TypeScript：`plane/ts/`）**：
  - Stage 1〜5 のコアロジック（ランダム作図・逐次拘束・矛盾検出・性質探索・恒常性検証・問題 JSON 生成・往復検証）はすべて TypeScript で実装し、`npm run typecheck`（`tsc --noEmit`）の型検査対象に含める。
  - 大量バッチ生成用の CLI は、`node:module` の `registerHooks` で TypeScript モジュールを直接読み込む薄い Node ランナーとし、並列実行とファイル出力のみを担当する。
  - コアロジックが `plane/ts/` に収まるため、将来ブラウザ UI から直接ランダム問題生成を呼び出す用途にも対応できる。
- **定理の証明・蒸留・学習（Python：`tools/`）**：
  - TypeScript 側が出力した未解決問題 JSON 群を入力とし、既存の Python パイプライン（PyTorch モデル＋Playwright 探索・蒸留・カリキュラムループ）で証明探索・成功軌跡の蒸留・再学習を行う。

---

## 2. 全体処理フロー

```mermaid
flowchart TD
    S1["Stage 1: ランダム結合グラフ作図<br/>点・線上点・円周上点・線分・円・交点"] --> Q1{"幾何品質・非縮退OK?"}
    Q1 -- "No" --> FAIL["試行棄却"]
    Q1 -- "Yes" --> S2["Stage 2: 逐次ランダム拘束<br/>1件ずつ追加 + 全仮定拘束の数値検証"]
    S2 --> Q2{"矛盾・崩れ検出?"}
    Q2 -- "Yes" --> RB["直前の拘束をロールバック<br/>別候補を試行 / 打ち切り"]
    RB --> S2
    Q2 -- "No" --> S2B{"目標拘束数に到達?"}
    S2B -- "No" --> S2
    S2B -- "Yes" --> S3["Stage 3: 候補性質の数値探索<br/>拘束済み・自動推論で既知の自明性質を除外"]
    S3 --> Q3{"非自明候補あり?"}
    Q3 -- "No" --> FAIL
    Q3 -- "Yes" --> S4["Stage 4: 頂点摂動による恒常性検証<br/>全仮定維持 + 候補性質維持を確認"]
    S4 --> Q4{"恒常的に成立?"}
    Q4 -- "No" --> FAIL
    Q4 -- "Yes" --> S5["Stage 5: 問題JSON化・往復検証<br/>AI証明探索・成功軌跡の蒸留へ"]
```

---

## 3. Stage 1：ランダム結合グラフ作図仕様

### 3.1 使用する基本作図操作
結合グラフは `sakuzu` の正規の操作列（`operations`）として記録しながら構築する。使用する操作は以下の通り。

| 操作種別 | 使用ツール（`ToolSelection`） | 役割・狙い |
|---|---|---|
| 自由点の追加 | `PointBuilder` | グラフの初期頂点を配置する |
| 線上点の追加 | `PointBuilder`（線分クリック） | 既存線分上に拘束された点を作り、角や分割線分を増やす |
| 円周上点の追加 | `PointBuilder`（円クリック） | 同一円周上の点を作り、半径等長・円周角の種を増やす |
| 線分の追加 | `LineSegmentBuilder` | 既存の 2 点を結び、頂点間を接続する（結果として折れ線・交差・閉路などを形成する） |
| 円の追加 | `CircleByPointBuilder` | 既存の 2 点（中心・通過点）から円を作る |
| 交点の追加 | `IntersectionBuilder` | 既存の線分・円同士の交点を生成し、結合密度を高める |

※ 必要に応じて `LineKind.line`（直線）への切替、あるいはオプションで `ParallelLineBuilder` / `PerpendicularLineBuilder` を混ぜることも許容するが、基本モードでは上記 6 操作で結合グラフを構築する。

### 3.2 接続性を確保する生成ルール
完全に独立した点・線分・円をバラバラに並べると要素間の関係が生まれず、拘束の波及による非自明性質がほとんど現れない。一方で、対頂角や平行線の同位角・錯角などの基本定理は閉路を持たない構造で成立するため、**閉路は必須とせず接続性のみを確保する**。

1. **シード図形の配置と連結成長**：最初に 2〜3 個の自由点と 1 本以上の線分（または円）を配置し、以降は既存要素と接続する操作（既存点同士を結ぶ、既存線分上・円周上に点を置く、既存図形同士の交点を作る）を優先して連結な図形を成長させる（閉路の有無は問わない）。
2. **既存要素の再利用優先**：
   - 線分は既存頂点ペアのうち未接続のペアから選ぶ。
   - 円は既存の点を中心・通過点として選ぶ（既に同一の円が存在する場合はスキップ）。
   - 交点は実際に画面内で有限交点を持つ線分・円ペアから選ぶ（既知の共有端点は除外）。
3. **上限とサイズ制御**：点数・線分数・円数に上限を設け、グラフが過度に複雑化・密集することを防ぐ（目安は 8.1 節を参照）。

### 3.3 幾何品質・非縮退フィルタ
作図の各ステップ後、以下をすべて満たさない場合はそのステップを破棄する。

- すべての実点が有限座標であり、描画領域内（例：$|x| \le 5.2,\; |y| \le 2.65$）に収まっていること。
- 異なる任意の 2 点間の距離が最小閾値以上（例：$d \ge 0.28$）であること。
- 同一頂点を共有する異なる 2 線分のなす角が極端に狭くも広くもないこと（例：$\sin\theta \ge 0.12$）。
- 重複線分・重複円・半径過小／過大の円（例：$0.4 \le r \le 3.0$ 以外）を生成しないこと。

### 3.4 寸法記号（角記号・長さ記号）の付与
拘束（Stage 2）および性質探索（Stage 3）の対象となる `Angle` / `LengthSymbol` は、以下のルールで付与する。

- **長さ記号（`LengthSymbolBuilder`）**：線分または結合グラフ上の主要頂点ペアに対して付与する（拘束候補および等長探索候補として必要）。
- **角記号（`AngleBuilder`）**：共通頂点を持つ 2 線分の組（$\sin\theta \ge 0.12$）に対して付与する。
- 全ペアへ無差別に付与すると記号が重なり視覚認識を阻害するため、**拘束に使う記号＋探索対象の代表記号（上限個数付き）**に絞るか、Stage 3 の探索時のみ一時付与して主張に関与しない不要記号を整理する方式を採る（最終出力の視認性確保のため、採用主張と仮定に関係ない余剰記号は最小限に抑える）。

---

## 4. Stage 2：逐次ランダム拘束と矛盾検出仕様

### 4.1 対象となる拘束操作
`sakuzu` の既存拘束操作を 1 件ずつランダムに選択・適用する。

| 拘束種別 | ツール / クラス | 座標補正の現行挙動（`plane/ts/constraint.ts`） |
|---|---|---|
| 等長拘束 | `EqualityConstraintBuilder` / `LengthEqualityConstraint` | 最後尾に生成された 1 点を円周上または垂直二等分線上へ射影 |
| 平行拘束 | `ParallelConstraintBuilder` / `ParallelConstraint` | `lineB.pointB` を `lineA` と平行になる方向へ射影 |
| 垂直拘束 | `PerpendicularConstraintBuilder` / `PerpendicularConstraint` | `lineB.pointB` を `lineA` と垂直になる方向へ射影 |
| 等角拘束 | `EqualityConstraintBuilder` / `AngleEqualityConstraint` | 頂点と 1 辺を共有する 2 角（角の二等分線）のみ共通辺の端点を射影。それ以外は関係登録のみ |

### 4.2 逐次適用とロールバック手順
目標拘束数 $C_{\text{target}}$（例：1〜4 件）に達するか、最大試行回数に達するまで以下を繰り返す。

1. **候補抽出**：現時点でまだ直接拘束されておらず、かつ自動推論上も未成立のペア（2 長さ記号、2 線分、2 角記号）を列挙する。
   - すでに数値的に一致しているペア（偶然または構造上すでに等しいペア）は、不要・重複拘束を避けるため原則スキップする。
2. **仮適用（スナップショット取得後）**：候補を 1 件ランダムに選び、対応する拘束操作を `sakuzu` 環境へ適用する。
3. **矛盾・干渉検出（4.3 節）**：
   - 追加直後の状態で、**今回追加した拘束を含むすべての仮定拘束**が数値的に成立しているか検証する。
   - 非縮退条件（3.3 節）を満たしているか検証する。
   - さらに**予備の微小摂動チェック**（例：2〜3 回）を行い、頂点を少し動かした瞬間に仮定拘束が崩れないか検証する。
4. **採否決定**：
   - すべて通過した場合：その拘束を確定し、操作列へ採用する。
   - 1 つでも失敗した場合：**直前の拘束追加をロールバック**（スナップショット復元または確定済み操作列からの再構築）し、別の候補を試す。

### 4.3 矛盾・干渉の数値検出基準
環境に登録されたすべての仮定拘束 $c \in \mathcal{C}_{\text{assumed}}$ に対し、以下の数値判定関数 `holdsConstraint(c, tol)` が **すべて `true`** であることを要求する。

| 拘束クラス | 数値成立条件 | 既定許容誤差（目安） |
|---|---|---|
| `LengthEqualityConstraint` | $\|L_A - L_B\| \le \max(\varepsilon_{\text{abs}},\; \varepsilon_{\text{rel}} \cdot \max(L_A, L_B))$ | $\varepsilon_{\text{abs}} = 10^{-3},\; \varepsilon_{\text{rel}} = 10^{-3}$ |
| `AngleEqualityConstraint` | $\|\theta_A - \theta_B\| \le \varepsilon_{\text{ang}}$ | $\varepsilon_{\text{ang}} = 10^{-2}\;\text{rad}$ |
| `ParallelConstraint` | $\|e_A \times e_B\| \le \varepsilon_{\text{dir}}$（単位方向ベクトルの外積） | $\varepsilon_{\text{dir}} = 10^{-3}$ |
| `PerpendicularConstraint` | $\|e_A \cdot e_B\| \le \varepsilon_{\text{dir}}$（単位方向ベクトルの内積） | $\varepsilon_{\text{dir}} = 10^{-3}$ |

この数値検出により、以下の異常を一括で安全に排除できる。
- **数学的矛盾（過拘束）**：連立不可能な拘束の追加。
- **逐次補正同士の干渉**：同一頂点への複数拘束などで、後の `applyConstraint` が前の拘束を壊すケース。
- **未補正拘束の偽通過**：離れた 2 角の `AngleEqualityConstraint` のように座標補正が行われず角度が揃っていないケース（数値不一致として自動的に棄却される）。
- **拘束適用による図形破綻**：点が重なる・線分長がゼロになる・交点が消滅する・画面外へ飛ぶケース。

### 4.4 自由度（可動性）の保護
恒常性検証（Stage 4）を成立させるため、拘束追加後も少なくとも 1 つ以上の移動可能点（`getMovablePoints(env)`）が存在し、微小摂動によって図形が実際に変形できる（相似変換以外の自由度が残る、あるいは少なくとも点が非ゼロ移動して全仮定が維持される）状態を維持する。

---

## 5. Stage 3：拘束以外の性質の数値探索と非自明性フィルタ

### 5.1 数値探索の対象性質
[plane/ts/property_discovery.ts](../plane/ts/property_discovery.ts) の `findPropertyCandidates` を拡張し、以下の **6 種別** の候補を数値的に列挙する。

- `equal_angle`（等角）
- `right_angle`（直角）
- `equal_length`（等長）
- `parallel`（平行）
- `perpendicular`（垂直）
- `length_ratio`（比例・積の等式：$L_a : L_b = L_c : L_d \iff L_a \cdot L_d = L_b \cdot L_c$、および 2 乗型 $L_a \cdot L_b = L_c^2$）

※ 線分そのもの同士の等長・比例比較を含める場合は `includeSegments: true` とし、採用された候補に `LengthSymbol` が未付与であれば主張マーカー付与前に長さ記号を補完する（または最初から `LengthSymbol` ベースで探索する）。

#### `length_ratio`（比例・積）の高速探索アルゴリズム
図形内の長さ要素（`LengthSymbol` / 線分）が $m$ 本あるとき、すべての 2 要素の積 $P_{ij} = L_i \cdot L_j$（$0 \le i \le j < m$、2 乗 $L_i^2$ を含む）を配列に格納して値でソートする（計算量 $O(m^2 \log m)$）。隣接する積のうち相対誤差条件

$$
\frac{|P_{ij} - P_{kl}|}{\max(P_{ij}, P_{kl})} \le \varepsilon_{\text{ratio}} \quad (\text{既定目安: } \varepsilon_{\text{ratio}} = 2 \times 10^{-3})
$$

を満たす組 $\{i, j\}$ と $\{k, l\}$ を `length_ratio` 候補（`leftNum: [i], rightDen: [j], rightNum: [k], leftDen: [l]` 等の正規化形式）として抽出する。これにより、比例式（平行線と線分の比、角の二等分線と比、相似の辺の比）と積の等式（方べきの定理・接線版方べき）を 1 つの枠組みで統一的に発見できる。

### 5.2 非自明性フィルタ（除外ルール）
探索された候補のうち、以下に該当するものは除外する。

1. **仮定そのもの**：Stage 2 で直接拘束したペア。
2. **自動推論で既に成立済み**：`isAlreadyEstablished(env, candidate)` が `true` となるもの（推移律 $a=b, b=c \Rightarrow a=c$ や $l_1 \parallel l_2, l_2 \parallel l_3 \Rightarrow l_1 \parallel l_3$、既に直角マーク済みの角、`env.relations.proportionalLengths` に既登録の比例・積関係など）。
3. **同一要素・自明配置**：同一図形ペア、および優先度調整対象（同一頂点の対頂角など低価値な候補は優先度を下げるかオプションで除外する）。
4. **`length_ratio` 特有の自明除外**：
   - **共通因子の存在**：$\{i, j\} \cap \{k, l\} \neq \emptyset$ となる組（例：$L_a L_b = L_a L_c$ は単なる等長 $L_b = L_c$ へ還元されるため除外）。
   - **既知の等長からの自明積**：仮定・自動推論により既に $(L_i = L_k \land L_j = L_l)$ または $(L_i = L_l \land L_j = L_k)$ が成立している組は除外する。
   - **同一マルチセットの重複除去**：たすき掛けマルチセット $\{\{i, j\}, \{k, l\}\}$ が等しい表記揺れ（$a/b = c/d$ と $a/c = b/d$ や $a d = b c$ 等）は 1 候補へ正規化する。

---

## 6. Stage 4：頂点移動による恒常性検証仕様

Stage 3 で見つかった性質候補が「偶然その座標で成り立っただけ」ではなく「仮定から必然的に導かれる真の幾何性質」であることを確認するため、自由点・半自由点の微小移動による恒常性検証を行う。

### 6.1 `property_discovery.ts` に対する必要拡張（仮定拘束維持チェック）
既存の `verifyPropertyInvariance` は `isGeometryStateValid(env)`（有限値・非ゼロ方向ベクトル）のみをチェックしており、**摂動後にすべての仮定拘束が維持されているか**までは確認していない。

本仕様では、`VerifyInvarianceOptions`（または専用の検証関数）へ以下を追加する。

- **各摂動試行の有効条件**：
  1. `perturbMovablePoints(env, { ratio, random })` が `true` を返すこと。
  2. 幾何品質・非縮退条件（最小点間距離等）を満たすこと。
  3. **登録済みの全仮定拘束 $c \in \mathcal{C}_{\text{assumed}}$ について `holdsConstraint(c, tol) === true` であること。**
  4. （推奨オプション）**トポロジー保持チェック**：摂動前後で主要三角形の符号付き面積の符号（向き）が反転していないこと（別分岐へのジャンプを防止）。

- **仮定安定性の判定**：
  - 全試行（例：`trials = 6`、`maxAttempts = trials * 3`）のうち、上記 1〜3 をすべて満たした有効試行数 `validTrials` が下限（例：`Math.max(3, Math.ceil(trials * 0.6))`）未満の場合、**その仮定構成自体が不安定（頂点移動で拘束が崩れる）とみなして図形ごと棄却する**。

### 6.2 候補性質の恒常性判定
有効なすべての摂動試行（`validTrials` 回）において `holdsPropertyCandidate(candidate, tol) === true`（すなわち `passedTrials === validTrials`）を満たした候補のみを**恒常的に成立する真の性質**として採用する。`length_ratio` 候補についても同様に、各有効試行で $|L_a L_d - L_b L_c| / \max(L_a L_d, L_b L_c) \le \varepsilon_{\text{ratio}}$ が一貫して成立することを要求する。

※ 検証終了後は必ず `restorePointPositions(env, snapshot)` により元の座標へ復元する。

---

## 7. Stage 5：証明問題化・検証・AI 解答仕様

### 7.1 出力 JSON 形式（既存パイプライン完全互換）
採用された主張候補 1 件ごとに、現行の [tools/generate_self_problems.mjs](../tools/generate_self_problems.mjs) と同一フォーマットの未解決証明問題 JSON を出力する。

```json
{
  "version": 3,
  "operations": [
    "... Stage 1 のランダム作図操作列 ...",
    "... Stage 2 の確定済み拘束操作列 ...",
    "... 主張の目標マーカー操作列（theoremStartIndex 以降） ..."
  ],
  "theoremStartIndex": 42,
  "theoremConclusionShapeIds": ["shape_id_1", "shape_id_2"],
  "autoGenerated": {
    "mode": "random_graph",
    "difficulty": "small",
    "propertyKind": "equal_angle",
    "seed": 123456,
    "constraintCount": 2,
    "constraintKinds": ["length_equality", "parallel"],
    "validTrials": 6,
    "passedTrials": 6
  }
}
```

※ 主張の目標マーカー操作列は、既存の 5 種別については対応する制約ビルダー（`EqualityConstraintBuilder` / `ParallelConstraintBuilder` / `PerpendicularConstraintBuilder`）を、`length_ratio` については `PseudoEquationBuilder`（`PseudoEquationKind.length_ratio`）を用いて生成し、[theorem_goal.ts](../plane/ts/theorem_goal.ts) の目標抽出（`extractTheoremGoals`）へ渡す。

### 7.2 ラウンドトリップ検証（必須）
書き出し前に必ず独立したヘッドレス `Env` を 2 つ立ち上げ、`verifyProblemJson` 相当の往復検証を通過させる。

1. `operations[0 .. theoremStartIndex - 1]` 再生時点で、`extractTheoremGoals` が 1 つ以上の目標を抽出し、`evaluateTheoremGoals().completed === false` であること（仮定時点で未完了）。
2. `operations` 全体再生時点で、`evaluateTheoremGoals().completed === true` であること（主張マーカー適用で完了と判定される）。
3. `theoremStartIndex` 再生時点で、全仮定拘束が数値的に成立していること。

### 7.3 重複排除と種別バランス
- 同一作図からの採用上限 `maxPerConstruction`（既定 2 件）を設け、異なる性質種別を優先選択する。
- 全体の出力において 6 種別（`equal_angle`, `right_angle`, `equal_length`, `parallel`, `perpendicular`, `length_ratio`）の偏りを抑えるため、少ない種別を優先採用する。

### 7.4 AI 証明探索と学習還流
- 生成された問題群（例：`public/exercises_auto_random/` または `curriculum_runs/.../problems/`）を [tools/eval_visual_student.py](../tools/eval_visual_student.py)（Beam / MCTS / Rollout）で解かせる。
- **解けた問題のみ**が「現在の定理セット・操作空間で証明可能」であることが自動的に実証されるため、成功軌跡を [tools/distill_trajectories.py](../tools/distill_trajectories.py) で剪定・蒸留し、学習データへ還流する。
- 解けなかった問題も、Value Head の負例や将来の強化学習・カリキュラム再挑戦プールとして保持できる。

---

## 8. パラメータ設計と実装計画

### 8.1 難易度プリセット（目安）

| プリセット | 初期自由点数 | 線分追加数 | 円追加数 | 交点追加数 | 目標拘束数 | 想定される発見性質の例 |
|---|---:|---:|---:|---:|---:|---|
| `small` | 2〜4 | 2〜5 | 0〜1 | 0〜2 | 1〜2 | 対頂角、錯角・同位角、二等辺三角形、平行四辺形、直角・垂直二等分線 |
| `medium` | 4〜5 | 5〜8 | 1〜2 | 1〜3 | 2〜3 | 円周角、直径と直角、2 円の対称性、平行線と線分の比、角の二等分線と比、方べきの定理 |
| `large` | 5〜6 | 7〜11 | 1〜2 | 2〜4 | 2〜4 | 複数定理の連鎖が必要な複合問題（相似の辺の比・接線版方べき等を含む） |

### 8.2 想定される変更・新規対象ファイル

| ファイル | 言語・役割 | 変更内容 |
|---|---|---|
| [plane/ts/property_discovery.ts](../plane/ts/property_discovery.ts) | TypeScript（生成コア） | 登録済み全 `Constraint` の数値成立チェック関数（`verifyAllConstraintsHold`）の追加、`verifyPropertyInvariance` への `requireConstraintsHold` オプション追加、`length_ratio`（比例・積）候補の探索・恒常性検証の追加 |
| `plane/ts/random_problem_generator.ts`（新規） | TypeScript（生成コア） | Stage 1〜5 の本体実装（ランダム結合グラフ作図、逐次拘束と矛盾検出・ロールバック、非自明候補の選定、目標マーカー生成、往復検証、問題 JSON 構築） |
| [plane/ts/index.ts](../plane/ts/index.ts) | TypeScript（エクスポート） | `random_problem_generator.ts` および `property_discovery.ts` 追加 API の公開 |
| [tools/generate_self_problems.mjs](../tools/generate_self_problems.mjs) | Node CLI（薄いランナー） | `--mode template \| random-graph \| hybrid` を追加し、`random-graph` 時は `plane/ts/random_problem_generator.ts` を並列ワーカーから呼び出して JSON を書き出す |
| [tools/eval_visual_student.py](../tools/eval_visual_student.py) / [tools/distill_trajectories.py](../tools/distill_trajectories.py) | Python（定理証明・蒸留） | 生成された問題 JSON 群を入力として AI 証明探索（Beam / MCTS / Rollout）と成功軌跡の蒸留を実行（既存互換のまま利用、必要に応じて `length_ratio` 集計を補強） |
| [tools/run_curriculum_loop.py](../tools/run_curriculum_loop.py) | Python（オーケストレータ） | 問題生成モード（`--gen-mode`）を Node CLI へ受け渡し、生成（TypeScript）→ 証明・蒸留（Python）のループを接続 |

### 8.3 段階的な検証ステップ
1. **ステップ 1（生成率ベンチマーク）**：`--dry-run --verbose` で 100 試行程度を回し、各ステージの通過率（作図成功 → 拘束成立 → 非自明候補発見 → 恒常性通過 → 往復検証通過）と性質種別の内訳を計測する。
2. **ステップ 2（目視確認）**：生成された 10〜20 問を `sakuzu` UI 上で開き、図形の視認性・仮定の妥当性・主張の面白さを確認して生成重み（線分/円/交点/拘束の比率）を調整する。
3. **ステップ 3（AI 解答テスト）**：`eval_visual_student.py`（Beam 探索）で実際に何問解けるかを確認し、解けた軌跡の蒸留と再学習ループ（[tools/run_curriculum_loop.py](../tools/run_curriculum_loop.py)）へ統合する。

### 8.4 将来の拡張候補（本仕様のスコープ外）
- **離れた 2 角に対する `AngleEqualityConstraint` の座標補正追加**：現在は角の二等分線のみ補正されるため、片方の辺を回転補正できるようにすれば、等角仮定の採用率がさらに向上する。
- **反復射影（Relaxation）の導入**：同一頂点に複数拘束が付いた場合に `applyConstraint` を複数回反復適用するだけで、連立ソルバーなしでも両立できる拘束の組み合わせを広げられる。
- **共円（4 点が同一円周上）や中点・角の二等分線などの複合操作の追加**：Stage 1 の基本操作バリエーションを増やすことで、より多様な高校幾何定理をカバーできる。
- **仮定側での比拘束の追加**：現在は結論（主張）側での `length_ratio` 発見を主対象とするが、1 端点の伸縮によって $L_a / L_b = L_c / L_d$ を保つ座標補正付き比拘束を [constraint.ts](../plane/ts/constraint.ts) へ追加すれば、比例条件を仮定に含む問題（相似条件や平行線と比の逆など）も生成できる。
- **3 項積（メネラウス・チェバ型）の数値探索対応**：2 要素積 $L_i L_j = L_k L_l$ に加え、3 要素積 $L_a L_b L_c = L_d L_e L_f$ の一致探索へ拡張することで、メネラウス・チェバ系の定理も自動発見対象にできる。
