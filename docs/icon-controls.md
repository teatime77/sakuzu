# ボタン・ツール・図形の性質のアイコン一覧

現在のソースコード（2026-12-25 時点）で `public/plane/images` から画面に読み込まれる **47種類** のアイコンを機能別にまとめる。現在使われていない廃止アイコンは除外している。

通常の作図ツールに加え、理由・種別選択ダイアログ、属性欄、図形履歴、再生中のポインター、言語設定を含む。「編集モードのみ」と記したツールは `mode=edit` で追加される。作図ツールの画像は、対応する図形・命題の履歴ボタンや属性欄の参照表示にも使われる。同じ画像を複数の機能で共有している場合は、その用途を説明に併記する。一覧の画像欄は `48×48`、操作方法欄の画像は `24×24` で表示する。

---

## 1. 図形の作成

参照: [tool.ts](../plane/ts/tool.ts)、[tool_context.ts](../plane/ts/tool_context.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/point.png" alt="点" width="48" height="48"> | 点 | クリックした位置に点を作る。 | <ol><li><img src="../public/plane/images/point.png" alt="点" width="24" height="24">をクリックする。</li><li>点を置く位置をクリックする。直線や円・円弧に所属させる場合は、その上をクリックする。</li></ol> |
| <img src="../public/plane/images/intersection.png" alt="交点" width="48" height="48"> | 交点 | 直線同士、直線と円・円弧、円・円弧同士の交点を作る。 | <ol><li><img src="../public/plane/images/intersection.png" alt="交点" width="24" height="24">をクリックする。</li><li>交点を作る二つの直線・円・円弧を順にクリックする。</li></ol> |
| <img src="../public/plane/images/line_segment.png" alt="線分" width="48" height="48"> | 線分 | 二点を指定して線分を作る。属性欄では線の種類を線分に切り替える画像としても使う。 | <ol><li><img src="../public/plane/images/line_segment.png" alt="線分" width="24" height="24">をクリックする。</li><li>始点と終点を順にクリックする。</li></ol><br>線種の変更は、<ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>対象の線をクリックする。</li><li>属性欄の線の種類で<img src="../public/plane/images/line_segment.png" alt="線分" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/polygon.png" alt="多角形" width="48" height="48"> | 多角形 | 頂点を順に指定して多角形を作る。等積の導出ツール、疑似数式カードの「面積の分割和」、多角形の履歴表示でも共有する。 | <ol><li><img src="../public/plane/images/polygon.png" alt="多角形" width="24" height="24">をクリックする。</li><li>頂点を順にクリックする。</li><li>三つ以上の頂点を指定した後、最初の頂点を再度クリックして閉じる。</li></ol> |
| <img src="../public/plane/images/perpendicular_line.png" alt="垂線" width="48" height="48"> | 垂線 | 既存の線とその線上の指定点を通る垂線を作る。疑似数式カードの「角の和が直角（余角）」でも共有する。 | <ol><li><img src="../public/plane/images/perpendicular_line.png" alt="垂線" width="24" height="24">をクリックする。</li><li>基準となる線をクリックする。</li><li>垂線を通す点をクリックする。</li></ol> |
| <img src="../public/plane/images/parallel_line.png" alt="平行線" width="48" height="48"> | 平行線 | 既存の線に平行で指定点を通る直線を作る。等積の理由「底辺と高さが等しい（平行線間）」でも共有する。 | <ol><li><img src="../public/plane/images/parallel_line.png" alt="平行線" width="24" height="24">をクリックする。</li><li>基準となる線をクリックする。</li><li>平行線を通す点をクリックする。</li></ol> |
| <img src="../public/plane/images/circle_by_point.png" alt="中心と通過点による円" width="48" height="48"> | 中心と通過点による円 | 中心と円周上の点を指定して円を作る。 | <ol><li><img src="../public/plane/images/circle_by_point.png" alt="中心と通過点による円" width="24" height="24">をクリックする。</li><li>中心をクリックする。</li><li>円周上の点をクリックする。</li></ol> |
| <img src="../public/plane/images/circle_by_radius.png" alt="半径を指定する円" width="48" height="48"> | 半径を指定する円 | 中心と寸法記号を指定し、その長さを半径とする円を作る。 | <ol><li><img src="../public/plane/images/circle_by_radius.png" alt="半径を指定する円" width="24" height="24">をクリックする。</li><li>中心をクリックする。</li><li>半径に使う寸法記号をクリックする。</li></ol> |
| <img src="../public/plane/images/arc_by_point.png" alt="点で指定する円弧" width="48" height="48"> | 点で指定する円弧 | 中心、開始点、終了点を順に指定して円弧を作る。 | <ol><li><img src="../public/plane/images/arc_by_point.png" alt="点で指定する円弧" width="24" height="24">をクリックする。</li><li>中心、開始点、終了点を順にクリックする。</li></ol> |
| <img src="../public/plane/images/arc_by_radius.png" alt="半径を指定する円弧" width="48" height="48"> | 半径を指定する円弧 | 寸法記号または既存の円・円弧から半径を参照し、中心と開始・終了方向を指定して円弧を作る。 | <ol><li><img src="../public/plane/images/arc_by_radius.png" alt="半径を指定する円弧" width="24" height="24">をクリックする。</li><li>半径の参照元となる寸法記号または円・円弧をクリックする。</li><li>中心、開始方向、終了方向を順にクリックする。</li></ol> |
| <img src="../public/plane/images/ellipse.png" alt="楕円" width="48" height="48"> | 楕円 | 中心、一方の軸の端点、もう一方の半径を指定して楕円を作る。編集モードのみ。 | <ol><li><img src="../public/plane/images/ellipse.png" alt="楕円" width="24" height="24">をクリックする。</li><li>中心、一方の軸の端点、もう一方の半径を決める位置を順にクリックする。</li></ol> |

---

## 2. 角・長さの記号の作成

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/angle.png" alt="角記号" width="48" height="48"> | 角記号 | 交わる二直線と向きを指定し、反時計回りの角を表す記号を付ける。 | <ol><li><img src="../public/plane/images/angle.png" alt="角記号" width="24" height="24">をクリックする。</li><li>共通の点で交わる二直線を、角の始辺側・終辺側の順にクリックする。</li></ol> |
| <img src="../public/plane/images/length_symbol.png" alt="寸法記号" width="48" height="48"> | 寸法記号 | 線分または二点間の長さを表す記号を付ける。等長の指定・導出、半径参照、比例式に使う。 | <ol><li><img src="../public/plane/images/length_symbol.png" alt="寸法記号" width="24" height="24">をクリックする。</li><li>対象の線分をクリックする。または、両端の二点を順にクリックする。</li></ol> |

---

## 3. 図形への拘束

既存の図形に仮定としての等長・等角・平行・垂直条件を設定するツール。性質の導出は次の節のツールを使う。

参照: [tool.ts](../plane/ts/tool.ts)、[constraint.ts](../plane/ts/constraint.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/equality_constraint.png" alt="等長・等角の拘束" width="48" height="48"> | 等長・等角の拘束 | 二つの寸法記号または二つの角を選び、長さまたは角度を等しくする拘束を設定する。 | <ol><li><img src="../public/plane/images/equality_constraint.png" alt="等長・等角の拘束" width="24" height="24">をクリックする。</li><li>等しくする二つの寸法記号、または二つの角記号を順にクリックする。</li></ol> |
| <img src="../public/plane/images/parallel_constraint.png" alt="平行の拘束" width="48" height="48"> | 平行の拘束 | 二直線を選び、平行になる拘束を設定する。 | <ol><li><img src="../public/plane/images/parallel_constraint.png" alt="平行の拘束" width="24" height="24">をクリックする。</li><li>拘束する二つの直線を順にクリックする。</li></ol> |
| <img src="../public/plane/images/perpendicular_constraint.png" alt="垂直の拘束" width="48" height="48"> | 垂直の拘束 | 二直線を選び、垂直になる拘束を設定する。 | <ol><li><img src="../public/plane/images/perpendicular_constraint.png" alt="垂直の拘束" width="24" height="24">をクリックする。</li><li>拘束する二つの直線を順にクリックする。</li></ol> |

---

## 4. 図形の性質の導出

選択した図形と登録済みの関係・理由から性質を導くツールと、理由選択ダイアログで使われるアイコン。

参照: [tool.ts](../plane/ts/tool.ts)、[reasons.ts](../plane/ts/deduction/reasons.ts)、[selection_dialog.ts](../plane/ts/selection_dialog.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/triangle_congruence.png" alt="三角形の合同" width="48" height="48"> | 三角形の合同 | 対応する頂点の順に二つの三角形を選び、合同条件（SSS / SAS / ASA）から合同を導く。等長・等角・等積の理由選択、および疑似数式カードの「平行四辺形の半分」でも共有する。 | <ol><li><img src="../public/plane/images/triangle_congruence.png" alt="三角形の合同" width="24" height="24">をクリックする。</li><li>一つ目の三角形の三頂点を順にクリックする。</li><li>対応する順序で二つ目の三角形の三頂点をクリックする。</li></ol> |
| <img src="../public/plane/images/triangle_similarity.png" alt="三角形の相似" width="48" height="48"> | 三角形の相似 | 二つの三角形を選び、二組の角の等しさから相似を導く。等角の理由選択、および疑似数式カードの「比例式」でも共有する。 | <ol><li><img src="../public/plane/images/triangle_similarity.png" alt="三角形の相似" width="24" height="24">をクリックする。</li><li>一つ目の三角形の三頂点を順にクリックする。</li><li>対応する順序で二つ目の三角形の三頂点をクリックする。</li></ol> |
| <img src="../public/plane/images/equal_length.png" alt="等長の導出" width="48" height="48"> | 等長 | 理由と二つの寸法記号を指定して等長を導く。 | <a id="length-operations"></a><table><caption>等長の理由（5種類）</caption><thead><tr><th>理由</th><th>操作方法</th></tr></thead><tbody><tr><td>等しい半径</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/radii_equal.png" alt="等しい半径" width="24" height="24">をクリックする。</li><li>同じ半径を持つ二円の半径を表す寸法記号を二つクリックする。</li></ol></td></tr><tr><td>同じ円の半径</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/common_circle.png" alt="同じ円の半径" width="24" height="24">をクリックする。</li><li>同じ円の半径を表す二つの寸法記号と、共通の円をクリックする。</li></ol></td></tr><tr><td>合同な三角形の対応辺</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/triangle_congruence.png" alt="三角形の合同" width="24" height="24">をクリックする。</li><li>合同な二三角形の対応する辺の寸法記号を二つクリックする。</li></ol></td></tr><tr><td>等長の推移（同値類）</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/equivalence_class.png" alt="推移律" width="24" height="24">をクリックする。</li><li>共通の長さを通じて等しい二つの寸法記号をクリックする。</li></ol></td></tr><tr><td>疑似数式の比較</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/shape_equation.png" alt="疑似数式" width="24" height="24">をクリックする。</li><li>長さの和カードや比例式から等長となる二つの寸法記号をクリックする。</li></ol></td></tr></tbody></table> |
| <img src="../public/plane/images/equal_angle.png" alt="等角の導出" width="48" height="48"> | 等角 | 理由と二つの角記号を指定して等角を導く。 | <a id="angle-operations"></a><table><caption>等角の理由（4種類）</caption><thead><tr><th>理由</th><th>操作方法</th></tr></thead><tbody><tr><td>合同な三角形の対応角</td><td><ol><li><img src="../public/plane/images/equal_angle.png" alt="等角" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/triangle_congruence.png" alt="三角形の合同" width="24" height="24">をクリックする。</li><li>合同な二三角形の対応する二つの角記号をクリックする。</li></ol></td></tr><tr><td>相似な三角形の対応角</td><td><ol><li><img src="../public/plane/images/equal_angle.png" alt="等角" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/triangle_similarity.png" alt="三角形の相似" width="24" height="24">をクリックする。</li><li>相似な二三角形の対応する二つの角記号をクリックする。</li></ol></td></tr><tr><td>疑似数式の比較</td><td><ol><li><img src="../public/plane/images/equal_angle.png" alt="等角" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/shape_equation.png" alt="疑似数式" width="24" height="24">をクリックする。</li><li>角の和・補角・余角・周角カード比較から等しい二つの角記号をクリックする。</li></ol></td></tr><tr><td>等角の推移（同値類・直角一致）</td><td><ol><li><img src="../public/plane/images/equal_angle.png" alt="等角" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/equivalence_class.png" alt="推移律" width="24" height="24">をクリックする。</li><li>推移律または直角同士の一致で等しい二つの角記号をクリックする。</li></ol></td></tr></tbody></table> |
| <img src="../public/plane/images/polygon.png" alt="等積の導出" width="48" height="48"> | 等積 | 理由と二つの多角形を指定して面積が等しいことを導く（多角形ツールと画像を共有）。 | <a id="area-operations"></a><table><caption>等積の理由（4種類）</caption><thead><tr><th>理由</th><th>操作方法</th></tr></thead><tbody><tr><td>合同な三角形</td><td><ol><li><img src="../public/plane/images/polygon.png" alt="等積" width="24" height="24">（等積ツール）をクリックする。</li><li><img src="../public/plane/images/triangle_congruence.png" alt="三角形の合同" width="24" height="24">をクリックする。</li><li>合同な二つの三角形をクリックする。</li></ol></td></tr><tr><td>底辺と高さが等しい（等積変形）</td><td><ol><li><img src="../public/plane/images/polygon.png" alt="等積" width="24" height="24">（等積ツール）をクリックする。</li><li><img src="../public/plane/images/parallel_line.png" alt="平行線" width="24" height="24">をクリックする。</li><li>底辺を共有し対頂点が平行線上にある二つの多角形をクリックする。</li></ol></td></tr><tr><td>疑似数式の比較</td><td><ol><li><img src="../public/plane/images/polygon.png" alt="等積" width="24" height="24">（等積ツール）をクリックする。</li><li><img src="../public/plane/images/shape_equation.png" alt="疑似数式" width="24" height="24">をクリックする。</li><li>面積の和・半分カードや比例⇔等積変換から等積となる二つの多角形をクリックする。</li></ol></td></tr><tr><td>等積の推移（同値類）</td><td><ol><li><img src="../public/plane/images/polygon.png" alt="等積" width="24" height="24">（等積ツール）をクリックする。</li><li><img src="../public/plane/images/equivalence_class.png" alt="推移律" width="24" height="24">をクリックする。</li><li>共通の図形を通じて等積な二つの多角形をクリックする。</li></ol></td></tr></tbody></table> |
| <img src="../public/plane/images/radii_equal.png" alt="等しい半径" width="48" height="48"> | 等しい半径 | 同じ長さの半径を持つ二円から半径の等長を導く理由。 | [等長の操作方法](#length-operations)を参照。 |
| <img src="../public/plane/images/common_circle.png" alt="同じ円の半径" width="48" height="48"> | 同じ円の半径 | 二つの寸法記号が同じ円の半径であることを使う等長の理由。 | [等長の操作方法](#length-operations)を参照。 |
| <img src="../public/plane/images/equivalence_class.png" alt="推移律（同値類）" width="48" height="48"> | 推移律（同値類） | 別の図形を介して等しいことから等長・等角・等積を導く理由。 | [等長](#length-operations)・[等角](#angle-operations)・[等積](#area-operations)の操作方法を参照。 |

---

## 5. 疑似数式カード・場合分け

数式や文字を使わずに、角の和・長さの和・面積の和/半分・比例関係を表す局所図カードと、背理法・位置分類に使う場合分けツール。

参照: [pseudo_equation.ts](../plane/ts/deduction/pseudo_equation.ts)、[case_tree.ts](../plane/ts/case_tree.ts)、[case_split_spec.md](case_split_spec.md)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/shape_equation.png" alt="疑似数式カード" width="48" height="48"> | 疑似数式カード | 種別と図形を指定し、角・長さ・面積・比例の関係カードを作成する。等長・等角・等積の理由選択でも共有する。 | <a id="pseudo-equation-operations"></a><table><caption>疑似数式カードの種別（8種類）</caption><thead><tr><th>種別</th><th>操作方法</th></tr></thead><tbody><tr><td>角の和が平角（π）</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="疑似数式カード" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/sum_of_angles_is_pi.png" alt="角の和が平角" width="24" height="24">をクリックする。</li><li>一直線上の平角をなす角記号を順にクリックし、Enterで確定する。</li></ol></td></tr><tr><td>角の和が直角（余角）</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="疑似数式カード" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/perpendicular_line.png" alt="余角" width="24" height="24">をクリックする。</li><li>和が直角となる角記号を順にクリックし、Enterで確定する。</li></ol></td></tr><tr><td>角の和が周角（2π）</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="疑似数式カード" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/sum_of_interior_angles_of_quadrilateral_is_2pi.png" alt="周角" width="24" height="24">をクリックする。</li><li>1点の周りを埋める角記号を順にクリックし、Enterで確定する。</li></ol></td></tr><tr><td>角の分割和</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="疑似数式カード" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/sum_of_angles_is_equal.png" alt="角の分割和" width="24" height="24">をクリックする。</li><li>全体の角記号と、それを分割する角記号をクリックし、Enterで確定する。</li></ol></td></tr><tr><td>長さの分割和</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="疑似数式カード" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/sum_of_lengths_is_equal.png" alt="長さの分割和" width="24" height="24">をクリックする。</li><li>全体の寸法記号と、それを分割する寸法記号をクリックし、Enterで確定する。</li></ol></td></tr><tr><td>面積の分割和</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="疑似数式カード" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/polygon.png" alt="面積の分割和" width="24" height="24">をクリックする。</li><li>全体の多角形と、それを分割する多角形をクリックし、Enterで確定する。</li></ol></td></tr><tr><td>平行四辺形の半分（2T = P）</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="疑似数式カード" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/triangle_congruence.png" alt="平行四辺形の半分" width="24" height="24">をクリックする。</li><li>三角形と、それを2倍に含む平行四辺形をクリックする。</li></ol></td></tr><tr><td>4線分の比例式（a:b = c:d）</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="疑似数式カード" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/triangle_similarity.png" alt="比例式" width="24" height="24">をクリックする。</li><li>相似三角形や平行線から比例する4つの寸法記号を順にクリックする。</li></ol></td></tr></tbody></table> |
| <img src="../public/plane/images/sum_of_angles_is_pi.png" alt="角の和が平角" width="48" height="48"> | 角の和が平角（π） | 選んだ角の和が平角であることを表す疑似数式カード種別。 | [疑似数式カードの種別サブテーブル](#pseudo-equation-operations)を参照。 |
| <img src="../public/plane/images/sum_of_interior_angles_of_quadrilateral_is_2pi.png" alt="角の和が周角" width="48" height="48"> | 角の和が周角（2π） | 選んだ角の和が周角（1周）であることを表す疑似数式カード種別。 | [疑似数式カードの種別サブテーブル](#pseudo-equation-operations)を参照。 |
| <img src="../public/plane/images/sum_of_angles_is_equal.png" alt="角の分割和" width="48" height="48"> | 角の分割和 | 一つの角が分割した角の和に等しいことを表す疑似数式カード種別。 | [疑似数式カードの種別サブテーブル](#pseudo-equation-operations)を参照。 |
| <img src="../public/plane/images/sum_of_lengths_is_equal.png" alt="長さの分割和" width="48" height="48"> | 長さの分割和 | 線分の長さが分割した線分の和に等しいことを表す疑似数式カード種別。 | [疑似数式カードの種別サブテーブル](#pseudo-equation-operations)を参照。 |
| <img src="../public/plane/images/bullet_list.png" alt="場合分け" width="48" height="48"> | 場合分け | 円または直線に対する点の位置関係（円周上・内部・外部など）を3ケースへ自動分岐し、キャンバス右上の場合分け木へ追加する。 | <ol><li><img src="../public/plane/images/bullet_list.png" alt="場合分け" width="24" height="24">をクリックする。</li><li>基準となる円または直線をクリックする。</li><li>対象となる点をクリックして3ケースを生成する。</li></ol> |

---

## 6. 選択・属性の表示設定・編集ツール

参照: [tool.ts](../plane/ts/tool.ts)、[property.ts](../plane/ts/property.ts)、[shape_history.ts](../plane/ts/shape_history.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/selection.png" alt="選択" width="48" height="48"> | 選択 | 図形を選択して属性を表示し、移動可能な点をドラッグして移動する。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>図形をクリックして属性を表示する。移動できる点はドラッグする。</li></ol> |
| <img src="../public/plane/images/range.png" alt="範囲選択" width="48" height="48"> | 範囲選択 | ドラッグした矩形内の点をまとめて選択し、共通属性を表示する。編集モードのみ。 | <ol><li><img src="../public/plane/images/range.png" alt="範囲選択" width="24" height="24">をクリックする。</li><li>選択範囲の一端から他端までドラッグして離す。</li></ol> |
| <img src="../public/plane/images/statement.png" alt="命題・定理適用" width="48" height="48"> | 命題の対象図形の編集 / 定理適用履歴 | 命題に関連付ける図形を選択・編集する（編集モードのみ）。また、図形履歴では定理適用（`TheoremApplication`）のアイコンとして使われる。 | <ol><li><img src="../public/plane/images/statement.png" alt="命題" width="24" height="24">をクリックする。</li><li>関連付ける図形・命題をクリックする（複数指定はCtrlを押しながらクリック）。</li></ol> |
| <img src="../public/plane/images/line.png" alt="直線の表示" width="48" height="48"> | 直線（属性） | 属性欄で、二点を通って両方向へ延びる直線に切り替える。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">で対象の線をクリックする。</li><li>属性欄の線の種類で<img src="../public/plane/images/line.png" alt="直線の表示" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/half_line_1.png" alt="半直線の表示" width="48" height="48"> | 半直線（属性） | 属性欄で、始点から終点方向へ延びる半直線に切り替える。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">で対象の線をクリックする。</li><li>属性欄の線の種類で<img src="../public/plane/images/half_line_1.png" alt="半直線の表示" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/half_line_2.png" alt="逆向きの半直線の表示" width="48" height="48"> | 逆向きの半直線（属性） | 属性欄で、反対側を始点とする半直線に切り替える。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">で対象の線をクリックする。</li><li>属性欄の線の種類で<img src="../public/plane/images/half_line_2.png" alt="逆向きの半直線の表示" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/angle_0.png" alt="直角記号" width="48" height="48"> | 直角記号（属性） | 属性欄で角の表示記号を直角の印に切り替える。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">で対象の角記号をクリックする。</li><li>属性欄の角の印で<img src="../public/plane/images/angle_0.png" alt="直角記号" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/angle_1.png" alt="一重の角記号" width="48" height="48"> | 一重の角記号（属性） | 属性欄で角を一重の弧で表示する。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">で対象の角記号をクリックする。</li><li>属性欄の角の印で<img src="../public/plane/images/angle_1.png" alt="一重の角記号" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/angle_2.png" alt="二重の角記号" width="48" height="48"> | 二重の角記号（属性） | 属性欄で角を二重の弧で表示する。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">で対象の角記号をクリックする。</li><li>属性欄の角の印で<img src="../public/plane/images/angle_2.png" alt="二重の角記号" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/angle_3.png" alt="三重の角記号" width="48" height="48"> | 三重の角記号（属性） | 属性欄で角を三重の弧で表示する。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">で対象の角記号をクリックする。</li><li>属性欄の角の印で<img src="../public/plane/images/angle_3.png" alt="三重の角記号" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/angle_4.png" alt="四重の角記号" width="48" height="48"> | 四重の角記号（属性） | 属性欄で角を四重の弧で表示する。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">で対象の角記号をクリックする。</li><li>属性欄の角の印で<img src="../public/plane/images/angle_4.png" alt="四重の角記号" width="24" height="24">をクリックする。</li></ol> |

---

## 7. 操作履歴・再生・言語設定

参照: [plane_ui.ts](../plane/ts/plane_ui.ts)、[playback_context.ts](../plane/ts/playback_context.ts)、[language-settings.ts](../app/language-settings.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/undo.png" alt="元に戻す" width="48" height="48"> | 元に戻す | 作図操作を元に戻す。 | <ol><li><img src="../public/plane/images/undo.png" alt="元に戻す" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/redo.png" alt="やり直す" width="48" height="48"> | やり直す | 元に戻した作図操作をやり直す。 | <ol><li><img src="../public/plane/images/redo.png" alt="やり直す" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/animation.png" alt="アニメーション" width="48" height="48"> | アニメーション | 点などの移動を属性変更として記録する。編集モードのみ。 | <ol><li><img src="../public/plane/images/animation.png" alt="アニメーション" width="24" height="24">をクリックする。</li><li>移動する点をドラッグし、ボタンを離す。</li></ol> |
| <img src="../public/plane/images/pointer_move.png" alt="再生中の移動ポインター" width="48" height="48"> | 移動ポインター | 操作再生中、次の操作位置まで移動するポインターを表示する（操作ボタンではない）。 | クリック操作はない。通常再生中に自動表示される。 |
| <img src="../public/plane/images/pointer.png" alt="再生中の操作位置" width="48" height="48"> | 操作位置ポインター | 操作再生中、クリックなどの操作位置を示す（操作ボタンではない）。 | クリック操作はない。再生中に操作位置へ自動表示される。 |
| <img src="../public/plane/images/volume.png" alt="音声の言語" width="48" height="48"> | 音声の言語 | 読み上げ音声の言語を選ぶダイアログを開く。 | <ol><li><img src="../public/plane/images/volume.png" alt="音声の言語" width="24" height="24">をクリックする。</li><li>ダイアログ内で音声に使う言語をクリックする。</li></ol> |
| <img src="../public/plane/images/subtitle.png" alt="字幕の言語" width="48" height="48"> | 字幕の言語 | 表示する字幕・文章の言語を選ぶダイアログを開く。 | <ol><li><img src="../public/plane/images/subtitle.png" alt="字幕の言語" width="24" height="24">をクリックする。</li><li>ダイアログ内で表示に使う言語をクリックする。</li></ol> |
