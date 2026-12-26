# 幾何演習問題生成プロンプト（Web ChatGPT / Codex 共通・案A 高水準DSL仕様）

このドキュメントのプロンプトは **`sakuzu` のソースコードを読ませる必要がない自己完結形式** になっています。  
そのまま **Web 版 ChatGPT** に貼り付けて演習問題（高水準 DSL JSON）を生成できます。

> **使い分けの目安**
> - **Web ChatGPT（おすすめ・手軽）**：下のプロンプトをそのまま貼り付けて 5〜15 問ずつ生成する。`sakuzu` のソースファイルは不要。
> - **Codex（大量生成＋自動デバッグ向け）**：生成後に変換・検証コマンド（`node tools/compile_exercise_dsl.mjs`）を自分で回してエラーを自動修正させたい場合のみ使用。

---

## そのまま貼り付けて使えるプロンプト

````markdown
あなたは初等平面幾何（中学〜高校数学レベル）の作図・証明問題設計の専門家です。
私が開発している幾何証明アプリ「sakuzu」のAI学習用に、**既存の定理を実際に適用して解く演習問題（補題・練習問題）**を、下記で指定する **高水準DSL（JSON形式）** で作成してください。

# 目的（重要）
- 有名な大定理を新しく発明するのではなく、**既存の39定理を使って 3〜15 手で解ける良質な演習問題**を増やすことが目的です。
- 特に、後述の「優先して適用してほしい既存定理」を証明の中で `apply_theorem` として使う問題を多く作ってください。
- 幾何学的に 100% 正確で、指定する 2D 座標が実際に仮定（等長・平行・垂直・共円など）を数値的に満たしている必要があります（例：`AB = AC` の仮定なら、座標上も `|A-B| == |A-C|` になるように厳密に配置する）。

# 座標系ルール
- 右手系 2D 直交座標（`x` は右が正、`y` は上が正）。
- すべての点は概ね `x ∈ [-4.0, 4.0]`、`y ∈ [-2.5, 2.5]` の範囲にバランスよく収め、点同士が近すぎない（距離 0.8 以上）ようにしてください。
- 仮定で「平行」「垂直」「二等辺」「中点」「円周上」などを使う場合、座標も小数第4位レベルで厳密にその関係を満たす数値にしてください（平行線・垂線・交点・円周上の点は、なるべく計算済みの点ではなく `parallel_line` / `perpendicular_line` / `intersection` / `circle` コマンドで作図してください）。

# 出力JSONフォーマット（配列）
```json
[
  {
    "id": "ex001_parallel_z_alt_vert",
    "title": "平行線の錯角と対頂角の連鎖",
    "category": "01_直線と角",
    "used_theorems": [
      "01_直線と角/対頂角は等しい.json",
      "01_直線と角/平行線の錯角は等しい.json"
    ],
    "assumptions": [
      { "cmd": "point", "id": "A", "x": -2.5, "y": 1.2 },
      { "cmd": "point", "id": "B", "x": 2.5, "y": 1.2 },
      { "cmd": "line", "id": "l1", "p1": "A", "p2": "B" },
      { "cmd": "point", "id": "C", "x": -2.5, "y": -1.2 },
      { "cmd": "parallel_line", "id": "l2", "line": "l1", "point": "C" },
      { "cmd": "point", "id": "P", "x": -1.5, "y": -2.2 },
      { "cmd": "point", "id": "Q", "x": 1.5, "y": 2.2 },
      { "cmd": "line", "id": "t", "p1": "P", "p2": "Q" },
      { "cmd": "intersection", "id": "U", "s1": "l1", "s2": "t" },
      { "cmd": "intersection", "id": "V", "s1": "l2", "s2": "t" },
      { "cmd": "point_on", "id": "U_r", "on": "l1", "t": 0.9 },
      { "cmd": "point_on", "id": "V_r", "on": "l2", "t": 4.0 },
      { "cmd": "angle", "id": "ang_top_ext", "p1": "Q", "vertex": "U", "p2": "U_r" },
      { "cmd": "angle", "id": "ang_bot_int", "p1": "U", "vertex": "V", "p2": "V_r" }
    ],
    "proof": [
      { "cmd": "angle", "id": "ang_top_int", "p1": "V", "vertex": "U", "p2": "A" },
      {
        "cmd": "apply_theorem",
        "theorem": "01_直線と角/対頂角は等しい.json",
        "anchors": ["ang_top_ext", "ang_top_int"]
      },
      {
        "cmd": "apply_theorem",
        "theorem": "01_直線と角/平行線の錯角は等しい.json",
        "anchors": ["ang_top_int", "ang_bot_int"]
      },
      {
        "cmd": "equal_angle",
        "reason": "equivalence_class",
        "a": "ang_top_ext",
        "b": "ang_bot_int"
      }
    ],
    "conclusions": ["ang_top_ext", "ang_bot_int"],
    "expected_conclusion_summary": "対頂角と平行線の錯角の推移律により2角が等しい"
  }
]
```

# 使用可能なコマンド一覧（これ以外のコマンド名は使わないこと）

## 1. 図形の作成（`assumptions` / `proof` 両方で使用可）
- 自由点:
  `{ "cmd": "point", "id": "A", "x": 0.0, "y": 2.0 }`
- 線分・直線・円上の点:
  - 線分 `p1→p2` 上の比率 `t ∈ (0, 1)`（または延長線 `t < 0`, `t > 1`）:
    `{ "cmd": "point_on", "id": "D", "on": "AB", "t": 0.5 }`
  - 円上の角度 `angle_deg`（度、x軸正方向から反時計回り）:
    `{ "cmd": "point_on", "id": "P", "on": "c1", "angle_deg": 45.0 }`
- 線分 / 直線:
  `{ "cmd": "segment", "id": "AB", "p1": "A", "p2": "B" }`
  `{ "cmd": "line", "id": "l_AB", "p1": "A", "p2": "B" }`（両端へ無限に延びる直線）
- 平行線（指定点を通る指定線に平行な直線）:
  `{ "cmd": "parallel_line", "id": "l_DE", "line": "BC", "point": "D" }`
- 垂線（**指定線上の点**を通る垂線）:
  `{ "cmd": "perpendicular_line", "id": "h", "line": "BC", "point": "H" }`
  ※ `point` は必ず `line` 上にある点を使うこと。
- 円（中心 `center` と円周上の1点 `point`）:
  `{ "cmd": "circle", "id": "c1", "center": "O", "point": "A" }`
- 交点（2直線・線分と円・2円。交点が2個ある場合は `near: [x, y]` で選ぶ側を指定）:
  `{ "cmd": "intersection", "id": "M", "s1": "AC", "s2": "BD", "near": [0.0, 0.0] }`
- 多角形（頂点を周回順に指定）:
  `{ "cmd": "polygon", "id": "tri_ABC", "points": ["A", "B", "C"] }`
- 角記号（辺 `vertex→p1` と `vertex→p2` がなす **180°未満の角** を自動で作成。2辺の直線/線分が事前に作図済みであること。180°超の優角が必要なときのみ `"reflex": true` を付与）:
  `{ "cmd": "angle", "id": "ang_ABC", "p1": "A", "vertex": "B", "p2": "C" }`
- 長さ記号（2点間の長さ。2点が事前に作図済みであること）:
  `{ "cmd": "length", "id": "len_AB", "p1": "A", "p2": "B" }`

## 2. 仮定の拘束（`assumptions` 専用）
- 等長 / 等角の仮定（同種の記号2つ）:
  `{ "cmd": "assume_equal", "a": "len_AB", "b": "len_AC" }`
- 平行の仮定（2直線/線分）:
  `{ "cmd": "assume_parallel", "a": "AB", "b": "CD" }`
- 垂直の仮定（2直線/線分。交点が存在すること）:
  `{ "cmd": "assume_perpendicular", "a": "AB", "b": "CD" }`

## 3. 証明の推論ステップ（`proof` 専用）
- 既存定理の適用（`anchors` には、定理の仮定・結論に対応する本図上の角・長さ・点・直線の ID を 2〜6 個列挙する。定理で使う角記号・長さ記号は適用前に作図しておくこと）:
  `{ "cmd": "apply_theorem", "theorem": "<下の既存定理一覧の相対パス>", "anchors": ["...", "..."] }`
- 三角形の合同（対応する頂点順に3点ずつ。合同条件 SSS/SAS/ASA は仮定または既証明の等長・等角・共通辺で自動判定される。**重要：共通辺も含め、合同条件に使うすべての辺・角には事前に `length` / `angle` 記号を作図しておくこと**）:
  `{ "cmd": "congruent_triangles", "tri1": ["A", "B", "M"], "tri2": ["A", "C", "M"] }`
- 三角形の相似（対応する頂点順に3点ずつ。2組の等角が事前に成立していること）:
  `{ "cmd": "similar_triangles", "tri1": ["A", "B", "C"], "tri2": ["D", "E", "F"] }`
- 等長の導出:
  `{ "cmd": "equal_length", "reason": "congruent_triangles" | "common_circle" | "radii_equal" | "equivalence_class" | "pseudo_equation", "a": "len_1", "b": "len_2" }`
- 等角の導出:
  `{ "cmd": "equal_angle", "reason": "congruent_triangles" | "similar_triangles" | "equivalence_class" | "pseudo_equation", "a": "ang_1", "b": "ang_2" }`
- 等積の導出:
  `{ "cmd": "equal_area", "reason": "congruent_triangles" | "same_base_parallel" | "equivalence_class" | "pseudo_equation", "a": "poly_1", "b": "poly_2" }`
- 疑似数式（和・比例関係の登録）:
  `{ "cmd": "pseudo_equation", "kind": "angle_sum_pi" | "angle_sum_right" | "angle_sum_2pi" | "angle_sum_equal" | "length_sum_equal" | "area_sum_equal" | "area_half_equal" | "length_ratio", "terms": ["..."], "total": "..." }`
  - `angle_sum_pi` / `angle_sum_right` / `angle_sum_2pi`: `terms` に和が 180° / 90° / 360° になる角IDを列挙（`total` 不要）。
  - `angle_sum_equal` / `length_sum_equal` / `area_sum_equal`: `terms` の和が `total` と等しい。
  - `length_ratio`: `terms` に `[a, b, c, d]`（`a : b = c : d` を表す4つの長さ記号ID）。

## 4. `conclusions` のルール
- 証明したい主張を構成する図形 ID を列挙すること：
  - 等角（例：`∠A = ∠B`）→ `["ang_A", "ang_B"]`
  - 等長（例：`AB = CD`）→ `["len_AB", "len_CD"]`
  - 平行 / 垂直（例：`l1 // l2`, `l1 ⊥ l2`）→ `["l1", "l2"]`
  - 等積（例：`△ABC = △DBC`）→ `["tri_ABC", "tri_DBC"]`
  - 合同・相似 → 結論として導いた等角・等長または三角形頂点に対応する記号 ID
- **重要**：`conclusions` に含まれる関係は、`assumptions` 終了時点では未成立であり、`proof` の最終ステップ完了時点で成立していること。

# 既存39定理一覧（`apply_theorem.theorem` に指定可能な完全パス）

## 基本（既にデータあり）
- `00_公理/同位角が等しければ平行.json`
- `00_公理/平行線の同位角は等しい.json`
- `01_直線と角/対頂角は等しい.json`
- `01_直線と角/平行線の錯角は等しい.json`

## ★最優先で適用例を増やしたい定理（現在、実データ中の適用回数が 0 回）
- `01_直線と角/三角形の内角の和は180度.json`
- `01_直線と角/三角形の外角の定理.json`
- `01_直線と角/四角形の内角の和は360度.json`
- `02_三角形・四角形/二等辺三角形の底角は等しい.json`
- `02_三角形・四角形/2角が等しい三角形は二等辺三角形.json`
- `02_三角形・四角形/二等辺三角形の頂角の二等分線は底辺を垂直二等分する.json`
- `02_三角形・四角形/平行四辺形の対辺は等しい.json`
- `02_三角形・四角形/平行四辺形になる条件.json`
- `02_三角形・四角形/平行線と面積.json`
- `02_三角形・四角形/中点連結定理.json`
- `02_三角形・四角形/直角三角形の合同条件.json`
- `03_相似・線分の比・三平方の定理/平行線と線分の比.json`
- `03_相似・線分の比・三平方の定理/三角形の内角の二等分線と比.json`
- `03_相似・線分の比・三平方の定理/三角形の外角の二等分線と比.json`
- `03_相似・線分の比・三平方の定理/三平方の定理.json`
- `03_相似・線分の比・三平方の定理/三平方の定理の逆.json`
- `06_円の性質/円周角の定理.json`
- `06_円の性質/円周角の定理の逆.json`
- `06_円の性質/円に内接する四角形の性質.json`
- `06_円の性質/円の接線の性質.json`
- `06_円の性質/接弦定理.json`
- `06_円の性質/方べきの定理.json`
- `06_円の性質/方べきの定理の逆.json`

# 生成の依頼
まずは「★最優先で適用例を増やしたい定理」の中から異なる定理を組み合わせ、**難易度順（短い 3〜8 手の問題を中心に）に 10 問**、有効な JSON 配列のみを出力してください。
各問題について、証明の飛躍がないか（すべての前提角・長さ記号・平行/等長条件が事前に作図・導出されているか）を自己検算してから出力してください。
````

---

## 運用メモ（次のステップ）
1. Web 版 ChatGPT で上記のプロンプトを使って 10 問程度ずつ JSON 配列を生成し、`tmp/exercises_dsl/` 配下に保存する。
2. 変換・自動検証スクリプト（`tools/compile_exercise_dsl.mjs`）で以下を自動実行する：
   - DSL コマンドを `sakuzu` の正規操作列（`ToolSelection` / `EnumSelection` / `ClickShape` / `TheoremApply`）へ変換
   - `theoremStartIndex`（`assumptions` の末尾）と `theoremConclusionShapeIds` を自動設定
   - `evaluateTheoremGoals()` で「開始時未達成 → 完了時 100% 達成」を検証し、合格した問題だけを `public/exercises/` へ書き出す。
