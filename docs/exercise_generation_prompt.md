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
- 既存定理の適用（`anchors` には、定理の仮定・結論に対応する本図上の角・長さ・点・直線の ID を 2〜6 個列挙する。定理で使う角記号・長さ記号は適用前に作図しておくこと。定理適用が生成した比例式等の `PseudoEquation` を後続ステップで参照したい場合は `"id": "eq_1"` を付与できる）:
  `{ "cmd": "apply_theorem", "id": "eq_1", "theorem": "<下の既存定理一覧の相対パス>", "anchors": ["...", "..."] }`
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

## 5. 定理仕様・コンパイル通過のための重要な注意点
- **`01_直線と角/四角形の内角の和は360度.json` の仕様**：
  仮定は凸四角形の4辺と4つの内角のみ（対角線は不要）。適用すると4つの内角の和 $= 360^\circ$（`angle_sum_2pi`）の疑似数式が直接転記されるため、大小2つの四角形に適用して `equal_angle(reason: "pseudo_equation")` で残りの角の等角を導く構成がそのまま成立する。
- **`06_円の性質/接弦定理.json` の仕様**：
  円と接点・中心を結ぶ半径・接線（`assume_perpendicular` または `perpendicular_line`）・内接三角形の3辺・接弦角と円周角を準備すれば、接線が左右どちら向き（鏡像配置）であっても適用可能。**ただし接点を通る2本の弦は、直径（中心と接点を結ぶ半径の直線）を挟んで反対側に配置すること**（中心が内接三角形の内部に入る配置）。2本の弦が直径の同じ側にあると、接点周りの4直線の巡回順（`checkCyclicLineOrder`）が定理元図と一致せず候補から除外される。
- **`06_円の性質/円に内接する四角形の性質.json` の仕様**：
  この定理は「対角和 = 180° の `pseudo_equation`」ではなく、**「内角＋外角 = 180°」と「内対角 ＝ 外角」を直接結論として導く**。適用時は外角・内角・内対角を `anchors` に指定し、既に成立した内対角＝外角を末尾の `pseudo_equation` / `equal_angle` で二重証明しないこと。
- **`02_三角形・四角形/直角三角形の合同条件.json` の仕様**：
  この定理の仮定は **「斜辺が等しい ＋ 直角 ＋ 1つの鋭角が等しい」** 版（「斜辺と他の1辺」ではない）。適用時は2つの直角・斜辺の長さ記号（共通斜辺なら同じ長さ記号）・対応する1組の鋭角を事前に作図し、鋭角の等角を仮定または既証明にして `anchors` に含めること。
- **`03_相似・線分の比・三平方の定理/平行線と線分の比.json` の仕様**：
  結論として生成される比例式は **頂点から伸びる2辺上の4線分の比（例：`AE : AB = AF : AC`）のみ**であり、平行線本体の長さの比（例：`EF : BC`）は含まれない。平行線本体の長さを比例式に使う構成は避けること。
- **比の定理（`平行線と線分の比` / `三角形の内角の二等分線と比` / `三角形の外角の二等分線と比`）と `equal_length(pseudo_equation)` の使い方**：
  比例式に関わる **4つの `length` 記号すべてを `apply_theorem` より前に作図して `anchors` に列挙**すること。また **`equal_length(reason: "pseudo_equation")` は必ず異なる2枚の疑似数式（2つの比例式等）を比較する仕様**であり、1枚の比例式（例：`AM : MB = PA : PB`）と単なる等長（`PA = PB`）だけでは導出できない。必ず2つの比例式を比較して等長を結論（`conclusions: ["len_X", "len_Y"]`）にする構成にすること（例：`内角/外角の二等分線と比` ＋ `平行線と線分の比` で共通の比 `AB : AC` を作り、もう1組の等長から残り2辺の等長を導く）。
- **`06_円の性質/方べきの定理.json` の仕様**：
  仮定は「円＋円周上4点＋円内部で交わる2弦＋交点 `P`＋4長さ記号 `PA, PC, PB, PD`」。結論として比例式 `PA : PD = PB : PC` を生成する。別の比例式（もう1組の交わる弦や平行線比など）と組み合わせて `equal_length(reason: "pseudo_equation")` で等長を導いたり、比例式カード同士を `pseudo_equation(kind: "length_ratio")` で合成できる。
- **`05_チェバ・メネラウス/メネラウスの定理.json` / `チェバの定理.json` の仕様**：
  `メネラウスの定理` は「三角形＋辺および延長を横切る1直線＋6つの分割辺長さ記号」、`チェバの定理` は「三角形＋内部の1点を通る3直線＋6つの分割辺長さ記号」が純粋仮定。いずれも6線分の比例積（`length_ratio`）を結論として生成する。`apply_theorem` に `"id"` を付けておけば、2枚の比例式を `pseudo_equation(kind: "length_ratio", terms: ["eq1", "eq2"])` で合成・約分し、さらに単一比例式からの等長導出へ繋げられる。
- **`04_三角形の五心/`（`重心の存在と2対1の内分` / `外心の存在` / `内心の存在` / `傍心の存在`）の仕様**：
  - `重心の存在と2対1の内分`: 2辺の中点（等長仮定2組）＋2中線の交点 `G`＋4長さ記号 `GM, CG, GN, BG` から比例式 `GM : CG = GN : BG` を導く。
  - `外心の存在`: 2辺の垂直二等分線（中点等長2組＋`perpendicular_line` 2本）の交点 `O` から `OA = OB = OC`（3つの等長）を導く。
  - `内心の存在`: 三角形内部の点 `I` が2頂点の角の二等分線上にある仮定（等角2組）から、第3頂点の2角の等角（`∠BAI = ∠CAI`）を導く。
  - `傍心の存在`: 2辺の延長線（`line`）上の2外角の二等分線の交点 `J`（等角2組）から、第3頂点の内角の2等分（`∠BAJ = ∠CAJ`）を導く。
- **冗長ステップ・未使用記号の禁止**：
  `proof` 内に使われない角・長さ記号を作図したり、すでに成立している結論を後から再導出するステップを入れないこと。
- **IDの重複防止**：
  既存バッチと被らない連番 ID（`batch01`: `ex001〜ex010`、`batch02`: `ex011〜ex020`、`batch03`: `ex021〜ex035`、バッチ4以降は `ex036_...` など）を割り当てること。

# 既存39定理一覧（`apply_theorem.theorem` に指定可能な完全パス）

## 基本（既にデータあり）
- `00_公理/同位角が等しければ平行.json`
- `00_公理/平行線の同位角は等しい.json`
- `01_直線と角/対頂角は等しい.json`
- `01_直線と角/平行線の錯角は等しい.json`

## ★今すぐ確実に適用可能＆優先して演習を増やしたい定理（整備・検証済み）
- `01_直線と角/三角形の内角の和は180度.json`
- `01_直線と角/三角形の外角の定理.json`
- `01_直線と角/四角形の内角の和は360度.json`
- `02_三角形・四角形/二等辺三角形の底角は等しい.json`
- `02_三角形・四角形/2角が等しい三角形は二等辺三角形.json`
- `02_三角形・四角形/二等辺三角形の頂角の二等分線は底辺を垂直二等分する.json`
- `02_三角形・四角形/直角三角形の合同条件.json`（斜辺と1つの鋭角が等しい版。独立2三角形・1辺共有図形の両方に対応済み）
- `02_三角形・四角形/平行四辺形の対辺は等しい.json`
- `02_三角形・四角形/平行四辺形になる条件.json`
- `02_三角形・四角形/平行線と面積.json`
- `02_三角形・四角形/中点連結定理.json`
- `03_相似・線分の比・三平方の定理/平行線と線分の比.json`（2辺上の4線分比 `AE:AB = AF:AC` のみ。平行線本体の比は含まない）
- `03_相似・線分の比・三平方の定理/三角形の内角の二等分線と比.json`
- `03_相似・線分の比・三平方の定理/三角形の外角の二等分線と比.json`
- `04_三角形の五心/外心の存在.json`（2辺の垂直二等分線の交点 `O` → `OA = OB = OC`）
- `04_三角形の五心/内心の存在.json`（2内角の二等分線の交点 `I` → 第3内角の二等分）
- `04_三角形の五心/傍心の存在.json`（2外角の二等分線の交点 `J` → 第3内角の二等分）
- `04_三角形の五心/重心の存在と2対1の内分.json`（2中線の交点 `G` → `GM : CG = GN : BG`）
- `05_チェバ・メネラウス/チェバの定理.json`（内部点を通る3チェビアン → 6線分の比例積）
- `05_チェバ・メネラウス/メネラウスの定理.json`（三角形を横切る直線 → 6線分の比例積）
- `06_円の性質/方べきの定理.json`（円内部で交わる2弦 → 4線分比例式 `PA:PD = PB:PC`）
- `06_円の性質/円周角の定理.json`（中心角 `= 2 × 円周角`、直径を通る形）
- `06_円の性質/円周角の定理の逆.json`（共円・点オン円拘束の転記に対応済み）
- `06_円の性質/円に内接する四角形の性質.json`（内角＋外角＝180°および内対角＝外角を直接導く）
- `06_円の性質/円の接線の性質.json`（円外の点から引いた2接線の長さは等しい）
- `06_円の性質/接弦定理.json`（一般内接三角形版・鏡像配置に対応済み）

## ※現在は使用を控える定理（次のバッチでは対象外）
- `03_相似・線分の比・三平方の定理/三平方の定理.json` / `三平方の定理の逆.json`
- `04_三角形の五心/垂心の存在.json`
- `06_円の性質/トレミーの定理.json` / `方べきの定理の逆.json`
- `07_図形と計量・三角関数/*`（正弦定理・余弦定理・加法定理・`sin2乗+cos2乗=1`）

# 生成の依頼
- 問題 ID は `ex036_...` 以降の連番（既存の `batch01.json` 〜 `batch03.json` と重複しない題材）にしてください。
- 新規に純粋仮定化が完了した **7定理（実データ未収録・最優先）** と、まだ収録数が少ない（3回）定理を重点的に組み合わせてください：
  - 最優先（新規開放7定理）: `方べきの定理.json`, `メネラウスの定理.json`, `チェバの定理.json`, `重心の存在と2対1の内分.json`, `外心の存在.json`, `内心の存在.json`, `傍心の存在.json`
  - 積み増し優先（現在3回）: `平行四辺形になる条件.json`, `平行四辺形の対辺は等しい.json`, `平行線と面積.json`, `直角三角形の合同条件.json`, `円に内接する四角形の性質.json`
- 1問あたり `apply_theorem` を 2〜4 回使う **3〜12 手** の良質な演習問題を **15 問**、有効な JSON 配列のみ出力してください。
- 各問題について、証明の飛躍がないか（すべての前提角・長さ記号・平行/等長条件が事前に作図・導出されているか、冗長ステップがないか）を自己検算してから出力してください。
````

---

## Codex 向け（自動生成＋コンパイル検証ループ用）プロンプト

Codex にワークスペース上で直接 JSON 作成 → `compile_exercise_dsl.mjs` による自動検証 → `[FAIL]` の自己修正まで一気通貫で行わせる場合は、以下を貼り付けて使用してください。

````markdown
リポジトリ内の `docs/exercise_generation_prompt.md` の高水準DSL仕様に従い、AI学習用の幾何演習問題バッチを新規作成して全問コンパイル通過（`[PASS]`）させてください。

## タスク
1. `tmp/exercises_dsl/` にある既存バッチ（`batch01.json`, `batch02.json`, `batch03.json` 等）の ID・題材を確認し、重複しない連番 ID で新しいバッチファイル `tmp/exercises_dsl/batch04.json`（15問：`ex036_...` 〜 `ex050_...`）を作成する。
2. 新規に純粋仮定化が完了した以下の **7定理をすべて最低2回ずつ** 組み込みつつ、少数収録の定理も補強し、1問あたり `apply_theorem` を 2〜4 回組み合わせた 3〜12 手の良質な演習問題を作る（図形の向き・回転・鏡像・比率にもバリエーションを持たせること）：
   - 最優先（新規開放7定理 — 各2〜3問）:
     - `06_円の性質/方べきの定理.json`
     - `05_チェバ・メネラウス/メネラウスの定理.json`
     - `05_チェバ・メネラウス/チェバの定理.json`
     - `04_三角形の五心/重心の存在と2対1の内分.json`
     - `04_三角形の五心/外心の存在.json`
     - `04_三角形の五心/内心の存在.json`
     - `04_三角形の五心/傍心の存在.json`
   - 積み増し（現在3回）:
     - `02_三角形・四角形/平行四辺形になる条件.json`
     - `02_三角形・四角形/平行四辺形の対辺は等しい.json`
     - `02_三角形・四角形/平行線と面積.json`
     - `02_三角形・四角形/直角三角形の合同条件.json`
     - `06_円の性質/円に内接する四角形の性質.json`
3. 作成後、以下のコマンドでコンパイルと自動目標達成検証を実行する：
   `node tools/compile_exercise_dsl.mjs tmp/exercises_dsl/batch04.json --output-dir public/exercises --jobs 6`
4. `[FAIL]` になった問題があれば、下の「`[FAIL]` エラーの原因追求・デバッグ手順」に従って原因を特定し、`tmp/exercises_dsl/batch04.json` を修正して再実行し、**15問すべて `[PASS]` かつ `public/exercises/` へ出力された状態**にする。

## 制約（厳守）
- `plane/ts/`・`public/drawings/`・`tools/` の既存コードや定理ファイルは変更しないこと（問題DSLの修正のみで完結させること）。
- `docs/exercise_generation_prompt.md` の「使用可能なコマンド一覧」と「定理仕様・コンパイル通過のための重要な注意点」を厳守すること。
- ビルド（`npm run build`）や重い全体テストは実行しないこと。
- 最後に、作成した15問の ID・タイトル・使用定理一覧と、コンパイル結果（`Summary: 15/15 passed`）を簡潔に報告すること。
````

---

## `[FAIL]` エラーの原因追求・デバッグ手順

`compile_exercise_dsl.mjs` で `[FAIL]` が出たときは、当てずっぽうに座標やステップを書き換えず、以下の手順で原因を機械的に切り分けること。

### 1. まず失敗した 1 問だけ抜き出して `--verbose` 実行する
バッチ全体を再実行せず、失敗した 1 問だけを `/tmp/debug_ex.json`（長さ 1 の JSON 配列）に書き出して単問デバッグする：

```bash
node tools/compile_exercise_dsl.mjs /tmp/debug_ex.json --jobs 1 --verbose --dry-run
```

`--verbose` を付けると、各 `apply_theorem` が実際に採用した `pointMap`・`lineMap`・`anglePairs`・`lengthPairs` が出力される。

### 2. 「後ろのステップで失敗」でも、まず直前の `apply_theorem` の実マッチを疑う
`proof[k] [equal_angle / equal_length / equal_area]: relation not established with reason "equivalence_class"` や `"pseudo_equation"` が出た場合、**エラー箇所ではなく直前の `apply_theorem` が別の三角形・別の角に誤マッチして通過しているケース**が多い。
- `--verbose` の `pointMap` / `anglePairs` / `lengthPairs` を見て、狙った点・角・長さ ID が本当に結び付いているか確認する。
- 図中に別の成立可能な部分図形が存在すると、本命が弾かれて別解側で `appliedCount > 0` になり、`apply_theorem` 自体はエラーを出さずに通過してしまう。

### 3. 本命の対応が候補から弾かれるときの主な原因
狙った対応が選ばれない／`no graph match found` になる場合は、次の 2 点を優先確認する。

- **1 点周りの直線巡回順（`checkCyclicLineOrder`）と共線順（`checkCollinearOrder`）**：
  `plane/ts/theorem_matching.ts` は、1 点を通る 3 本以上の直線の角度巡回順（mod π、正順または鏡像反転）および 1 直線上の 3 点以上の並び順が、定理元図（`public/drawings/<定理>.json`）と一致することを要求する。
  - 例：`接弦定理.json` では接点周りが `接線 — 弦1 — 半径 — 弦2`（接線と半径が交互＝2本の弦が直径の両側）であり、2本の弦が直径の同じ側にあると本命の三角形は `matchTheoremShapes` の段階で完全に除外される。
  - 迷ったときは該当する `public/drawings/<定理>.json` を確認し、点配置の相対関係（中心が三角形の内部にあるか、点の内分・外分の順序など）を揃える。
- **仮定検証（`verifyTheoremHypotheses`）の不成立**：
  `graph matched (... embeddings), but none satisfied theorem hypotheses (...)` が出たら、括弧内の失敗理由をそのまま読む。
  - 座標上は等長・垂直・平行・共円でも、`assume_equal` / `assume_perpendicular` / `assume_parallel` や `point_on`（円周上拘束）、あるいは定理が参照する `length` / `angle` 記号が未作成だと不成立になる。

### 4. その他の頻出エラーとチェックポイント
- **`appliedCount === 0`**：
  結論側の角・長さ記号が未作成、または結論がすでに仮定・前ステップで成立済み。
- **`Verification failed: conclusion goals were ALREADY satisfied at theoremStartIndex`**：
  `assumptions` の段階だけで自動推論により結論が成立してしまっている（仮定の入れすぎ、同心円・共通半径による自動等長など）。
- **`Verification failed: after full replay only X/Y goals satisfied`**：
  `conclusions` に指定した図形ペアの関係が `proof` の最後まで明示的に登録されていない（最後の `equal_angle(equivalence_class)` などの抜け、または `conclusions` の ID 指定ミス）。
- **`congruent_triangles` / `similar_triangles` が受理されない**：
  共通辺・共通角も含め、合同/相似条件に使うすべての辺・角の `length` / `angle` 記号が事前に作図されているか、`tri1` と `tri2` の頂点対応順が一致しているかを確認する。
- **座標の幾何整合性（`assume_equal` 等による図形破綻）**：
  数値座標が仮定（等長・垂直・等角）と大きくズレていると、制約ソルバで図形が歪んだり交点が反転して巡回順が崩れる。計算で厳密な座標（小数第 4 位以上）を置いてから検証する。

---

## 運用メモ（次のステップ）
1. Web 版 ChatGPT または Codex で上記のプロンプトを使って 10〜15 問ずつ JSON 配列を生成し、`tmp/exercises_dsl/` 配下に保存する。
2. 変換・自動検証スクリプト（`tools/compile_exercise_dsl.mjs --jobs 6`）で以下を自動実行する：
   - DSL コマンドを `sakuzu` の正規操作列（`ToolSelection` / `EnumSelection` / `ClickShape` / `TheoremApply`）へ変換
   - `theoremStartIndex`（`assumptions` の末尾）と `theoremConclusionShapeIds` を自動設定
   - `evaluateTheoremGoals()` で「開始時未達成 → 完了時 100% 達成」を検証し、合格した問題だけを `public/exercises/` へ書き出す。
