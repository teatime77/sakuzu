# ボタン・チェックボックスと図形の性質のアイコン一覧

## 継続して使用するアイコン（機能別）

2026-12-20時点のソースで、`public/plane/images` 直下から画面に読み込まれる79種類を、継続使用する機能と廃止対象に分けてまとめる。この節には継続使用する機能を掲載し、廃止対象は「番号付きボタン・チェックボックスの一覧について」の直前にまとめる。通常のツールに加え、理由選択メニュー、属性欄、図形履歴、再生中のポインターも含む。「編集モードのみ」と記したツールは編集モードで追加される。番号付きボタンの画像と説明は、後半の「作図画面」以降に掲載する。

作図ツールの画像は、対応する図形・命題の履歴ボタンや属性欄の参照図形にも使われる。同じ画像を複数の機能で共有している場合は、その用途を説明に併記する。メニューに表示されても処理が未対応の項目は、各行に明記する。操作方法は番号順に進める。理由・種類を選ぶ機能は、操作方法欄のサブテーブルに分けて示す。操作方法欄の画像は24×24、一覧の画像欄は48×48で表示する。

### 図形の作成

参照: [tool.ts](../plane/ts/tool.ts)、[tool_context.ts](../plane/ts/tool_context.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/point.png" alt="点" width="48" height="48"> | 点 | クリックした位置に点を作る。 | <ol><li><img src="../public/plane/images/point.png" alt="点" width="24" height="24">をクリックする。</li><li>点を置く位置をクリックする。直線や円に点を付ける場合は、その上をクリックする。</li></ol> |
| <img src="../public/plane/images/intersection.png" alt="交点" width="48" height="48"> | 交点 | 直線同士、直線と円・円弧、円・円弧同士の交点を作る。 | <ol><li><img src="../public/plane/images/intersection.png" alt="交点" width="24" height="24">をクリックする。</li><li>交点を作る二つの直線・円・円弧を順にクリックする。</li></ol> |
| <img src="../public/plane/images/line_segment.png" alt="線分" width="48" height="48"> | 線分 | 二点を指定して線分を作る。属性欄では線の種類を線分に切り替える画像としても使う。 | <ol><li><img src="../public/plane/images/line_segment.png" alt="線分" width="24" height="24">をクリックする。</li><li>始点と終点を順にクリックする。</li></ol><br>線種の変更は、<ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>対象の線をクリックする。</li><li>属性欄の線の種類で<img src="../public/plane/images/line_segment.png" alt="線分" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/polygon.png" alt="多角形" width="48" height="48"> | 多角形 | 頂点を順に指定して多角形を作る。多角形の履歴・参照表示にも使う。 | <ol><li><img src="../public/plane/images/polygon.png" alt="多角形" width="24" height="24">をクリックする。</li><li>頂点を順にクリックする。</li><li>三つ以上の頂点を指定した後、最初の頂点を再度クリックして閉じる。</li></ol> |
| <img src="../public/plane/images/circle_by_point.png" alt="中心と通過点による円" width="48" height="48"> | 中心と通過点による円 | 中心と円周上の点を指定して円を作る。 | <ol><li><img src="../public/plane/images/circle_by_point.png" alt="中心と通過点による円" width="24" height="24">をクリックする。</li><li>中心をクリックする。</li><li>円周上の点をクリックする。</li></ol> |
| <img src="../public/plane/images/circle_by_radius.png" alt="半径を指定する円" width="48" height="48"> | 半径を指定する円 | 中心と寸法記号を指定し、その長さを半径とする円を作る。 | <ol><li><img src="../public/plane/images/circle_by_radius.png" alt="半径を指定する円" width="24" height="24">をクリックする。</li><li>中心をクリックする。</li><li>半径に使う寸法記号をクリックする。</li></ol> |
| <img src="../public/plane/images/arc_by_point.png" alt="点で指定する円弧" width="48" height="48"> | 点で指定する円弧 | 中心、開始点、終了点を順に指定して円弧を作る。 | <ol><li><img src="../public/plane/images/arc_by_point.png" alt="点で指定する円弧" width="24" height="24">をクリックする。</li><li>中心、開始点、終了点を順にクリックする。</li></ol> |
| <img src="../public/plane/images/arc_by_radius.png" alt="半径を指定する円弧" width="48" height="48"> | 半径を指定する円弧 | 寸法記号または既存の円・円弧から半径を参照し、中心と開始・終了方向を指定して円弧を作る。 | <ol><li><img src="../public/plane/images/arc_by_radius.png" alt="半径を指定する円弧" width="24" height="24">をクリックする。</li><li>半径の参照元となる寸法記号または円・円弧をクリックする。</li><li>中心、開始方向、終了方向を順にクリックする。</li></ol> |
| <img src="../public/plane/images/ellipse.png" alt="楕円" width="48" height="48"> | 楕円 | 中心、一方の軸の端点、もう一方の半径を指定して楕円を作る。編集モードのみ。 | <ol><li><img src="../public/plane/images/ellipse.png" alt="楕円" width="24" height="24">をクリックする。</li><li>中心、一方の軸の端点、もう一方の半径を決める位置を順にクリックする。</li></ol> |

### 角・長さの記号と文字の作成

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/angle.png" alt="角" width="48" height="48"> | 角記号 | 二直線と角の向きを指定し、角を表す記号を付ける。 | <ol><li><img src="../public/plane/images/angle.png" alt="角" width="24" height="24">をクリックする。</li><li>共通の点で交わる二直線を、角を付けたい各辺の側で順にクリックする。</li></ol> |
| <img src="../public/plane/images/length_symbol.png" alt="寸法記号" width="48" height="48"> | 寸法記号 | 線分または二点間の長さを表す記号を付ける。等長の指定や半径の参照に使う。 | <ol><li><img src="../public/plane/images/length_symbol.png" alt="寸法記号" width="24" height="24">をクリックする。</li><li>対象の線分をクリックする。または、両端の二点を順にクリックする。</li></ol> |
| <img src="../public/plane/images/dimension_line.png" alt="寸法線" width="48" height="48"> | 寸法線 | 二点間の寸法線を作り、表示位置をずらして配置する。編集モードのみ。 | <ol><li><img src="../public/plane/images/dimension_line.png" alt="寸法線" width="24" height="24">をクリックする。</li><li>既存の二点を順にクリックする。</li><li>ポインターを動かして寸法線の位置を決め、もう一度クリックして確定する。</li></ol> |
| <img src="../public/plane/images/text.png" alt="文字" width="48" height="48"> | 文字 | クリックした位置に文字ブロックを配置する。内容や数式表示は属性欄で編集する。 | <ol><li><img src="../public/plane/images/text.png" alt="文字" width="24" height="24">をクリックする。</li><li>文字を置く位置をクリックする。</li><li>属性欄で文字の内容を編集する。</li></ol> |

### 図形への拘束

既存の図形に等長・等角・平行・垂直の条件を設定するツール。性質の導出は次の節のツールを使う。

参照: [tool.ts](../plane/ts/tool.ts)、[constraint.ts](../plane/ts/constraint.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/equality_constraint.png" alt="等長・等角の拘束" width="48" height="48"> | 等長・等角の拘束 | 二つの寸法記号または二つの角を選び、長さまたは角度を等しくする拘束を設定する。 | <ol><li><img src="../public/plane/images/equality_constraint.png" alt="等長・等角の拘束" width="24" height="24">をクリックする。</li><li>等しくする二つの寸法記号、または二つの角記号を順にクリックする。</li></ol> |
| <img src="../public/plane/images/parallel_constraint.png" alt="平行の拘束" width="48" height="48"> | 平行の拘束 | 二直線を選び、平行になる拘束を設定する。 | <ol><li><img src="../public/plane/images/parallel_constraint.png" alt="平行の拘束" width="24" height="24">をクリックする。</li><li>拘束する二つの直線を順にクリックする。位置を調整する側には二点で定義された直線が必要。</li></ol> |
| <img src="../public/plane/images/perpendicular_constraint.png" alt="垂直の拘束" width="48" height="48"> | 垂直の拘束 | 二直線を選び、垂直になる拘束を設定する。 | <ol><li><img src="../public/plane/images/perpendicular_constraint.png" alt="垂直の拘束" width="24" height="24">をクリックする。</li><li>拘束する二つの直線を順にクリックする。位置を調整する側には二点で定義された直線が必要。</li></ol> |

### 図形の性質の導出

選択した図形と、登録済みの関係・理由から性質を導くツール。理由選択メニューでも共有する画像がある。

参照: [tool.ts](../plane/ts/tool.ts)、[reasons.ts](../plane/ts/deduction/reasons.ts)、[selection_dialog.ts](../plane/ts/selection_dialog.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/triangle_congruence.png" alt="三角形の合同" width="48" height="48"> | 三角形の合同 | 対応する頂点の順に二つの三角形を選び、合同条件を調べて合同を導く。等長・等角の理由選択では合同な三角形を表す。 | <ol><li><img src="../public/plane/images/triangle_congruence.png" alt="三角形の合同" width="24" height="24">をクリックする。</li><li>一つ目の三角形の三頂点を順にクリックする。</li><li>対応する順序で二つ目の三角形の三頂点をクリックする。辺・角の等しい関係を先に登録しておく。</li></ol><br>等長・等角の理由では、[等長](#length-operations)を参照。 [等角](#angle-operations)を参照。 |
| <img src="../public/plane/images/triangle_similarity.png" alt="三角形の相似" width="48" height="48"> | 三角形の相似 | 二つの三角形を選び、二組の角の等しさから相似を導く。等角の理由選択でも使う。 | <ol><li><img src="../public/plane/images/triangle_similarity.png" alt="三角形の相似" width="24" height="24">をクリックする。</li><li>一つ目の三角形の三頂点を順にクリックする。</li><li>対応する順序で二つ目の三角形の三頂点をクリックする。対応する二組の等角を先に登録しておく。</li></ol><br>等角の理由では、[理由別のサブテーブル](#angle-operations)を参照。 |
| <img src="../public/plane/images/equal_length.png" alt="等長の導出" width="48" height="48"> | 等長 | 理由と二つの寸法記号を指定して等長を導く。「命題」では等長の主張を選ぶ画像にも使う。 | <a id="length-operations"></a><table><caption>等長の操作方法（4種類）<br>長さを指定するときは、線そのものではなく寸法記号をクリックする。</caption><thead><tr><th>理由・種類</th><th>操作方法</th></tr></thead><tbody><tr><td>等しい半径</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/radii_equal.png" alt="等しい半径" width="24" height="24">をクリックする。</li><li>同じ半径を持つ円の、半径を表す二つの寸法記号をクリックする。円の半径が等しい関係を先に登録しておく。</li></ol></td></tr><tr><td>同じ円の半径</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/common_circle.png" alt="同じ円の半径" width="24" height="24">をクリックする。</li><li>同じ円の半径を表す二つの寸法記号をクリックする。</li><li>共通する円をクリックする。</li></ol></td></tr><tr><td>合同な三角形の対応する辺</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/triangle_congruence.png" alt="三角形の合同" width="24" height="24">をクリックする。</li><li>合同を先に登録した二つの三角形の、対応する辺の寸法記号をクリックする。</li></ol></td></tr><tr><td>等長の推移</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/equivalence_class.png" alt="等長の推移" width="24" height="24">をクリックする。</li><li>別の長さを介して等しいことが登録済みの、二つの寸法記号をクリックする。</li></ol></td></tr></tbody></table><br>命題として入力する場合は、[命題のサブテーブル](#proposition-operations)を参照。 |
| <img src="../public/plane/images/equal_angle.png" alt="等角の導出" width="48" height="48"> | 等角 | 理由と二つの角を指定して等角を導く。「命題」では等角の主張を選ぶ画像にも使う。 | <a id="angle-operations"></a><table><caption>等角の操作方法（2種類）<br>角は作図上の角記号をクリックする。等長・等角・平行など、理由に必要な関係は先に登録しておく。</caption><thead><tr><th>理由・種類</th><th>操作方法</th></tr></thead><tbody><tr><td>合同な三角形の対応する角が等しい</td><td><ol><li><img src="../public/plane/images/equal_angle.png" alt="等角の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/triangle_congruence.png" alt="三角形の合同" width="24" height="24">をクリックする。</li><li>合同を先に登録した二つの三角形の、対応する二つの角記号をクリックする。三角形の頂点を再選択する必要はない。</li></ol></td></tr><tr><td>相似な三角形の対応する角が等しい</td><td><ol><li><img src="../public/plane/images/equal_angle.png" alt="等角の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/triangle_similarity.png" alt="三角形の相似" width="24" height="24">をクリックする。</li><li>相似を先に登録した二つの三角形の、対応する二つの角記号をクリックする。三角形の頂点を再選択する必要はない。</li></ol></td></tr></tbody></table><br>命題として入力する場合は、[命題のサブテーブル](#proposition-operations)を参照。 |
| <img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="48" height="48"> | 図形の分類 | 種類・理由・頂点を指定し、平行四辺形・ひし形・二等辺三角形を判定する。種類の選択では平行四辺形を表す。 | <a id="classification-operations"></a><table><caption>図形分類の操作方法（7通り）<br>理由に使う等長・等角・平行などの関係は、先に登録しておく。種類を選ぶ画面と、その次の理由を選ぶ画面では、同じ画像が続く場合がある。</caption><thead><tr><th>種類・理由</th><th>操作方法</th></tr></thead><tbody><tr><td>平行四辺形：二組の対辺が等しい</td><td><ol><li><img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>種類選択で<img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>理由選択で<img src="../public/plane/images/each_opposite_sides_are_equal.png" alt="二組の対辺の等長" width="24" height="24">をクリックする。</li><li>四頂点を周に沿ってクリックする。</li></ol></td></tr><tr><td>平行四辺形：二組の対辺が平行</td><td><ol><li><img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>種類選択で<img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>理由選択で<img src="../public/plane/images/each_opposite_sides_are_parallel.png" alt="二組の対辺の平行" width="24" height="24">をクリックする。</li><li>四頂点を周に沿ってクリックする。</li></ol></td></tr><tr><td>平行四辺形：二組の対角が等しい</td><td><ol><li><img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>種類選択で<img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>理由選択で<img src="../public/plane/images/each_opposite_angles_are_equal.png" alt="二組の対角の等角" width="24" height="24">をクリックする。</li><li>四頂点を周に沿ってクリックする。</li></ol></td></tr><tr><td>平行四辺形：一組の対辺が平行で等しい</td><td><ol><li><img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>種類選択で<img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>理由選択で<img src="../public/plane/images/one_opposite_sides_are_parallel_and_equal.png" alt="一組の対辺の平行と等長" width="24" height="24">をクリックする。</li><li>四頂点を周に沿ってクリックする。</li></ol></td></tr><tr><td>平行四辺形：対角線が互いを二等分する</td><td><ol><li><img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>種類選択で<img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>理由選択で<img src="../public/plane/images/each_diagonal_bisections.png" alt="対角線の二等分" width="24" height="24">をクリックする。</li><li>四頂点を周に沿ってクリックする。</li></ol></td></tr><tr><td>ひし形：四辺がすべて等しい</td><td><ol><li><img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>種類選択で<img src="../public/plane/images/all_sides_are_equal.png" alt="ひし形・四辺の等長" width="24" height="24">をクリックする。</li><li>理由選択で<img src="../public/plane/images/all_sides_are_equal.png" alt="ひし形・四辺の等長" width="24" height="24">をクリックする。</li><li>四頂点を周に沿ってクリックする。</li></ol></td></tr><tr><td>二等辺三角形：二辺が等しい</td><td><ol><li><img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>種類選択で<img src="../public/plane/images/isosceles_triangle.png" alt="二等辺三角形" width="24" height="24">をクリックする。</li><li>理由選択で<img src="../public/plane/images/isosceles_triangle.png" alt="二等辺三角形" width="24" height="24">をクリックする。</li><li>三頂点を周に沿ってクリックする。</li></ol></td></tr></tbody></table> |
| <img src="../public/plane/images/all_sides_are_equal.png" alt="ひし形・四辺の等長" width="48" height="48"> | ひし形・四辺の等長 | ひし形の種類選択と、四辺がすべて等しいことによるひし形の判定理由に使う。 | [ひし形の操作方法](#classification-operations)を参照。 |
| <img src="../public/plane/images/isosceles_triangle.png" alt="二等辺三角形" width="48" height="48"> | 二等辺三角形 | 二等辺三角形の種類選択と、二辺が等しいことによる判定理由に使う。 | [二等辺三角形の操作方法](#classification-operations)を参照。 |

### 等長・図形分類の理由

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/radii_equal.png" alt="等しい半径" width="48" height="48"> | 等しい半径 | 同じ長さの半径を持つ二円から、半径の等長を導く理由。 | [等長の「等しい半径」の操作方法](#length-operations)を参照。 |
| <img src="../public/plane/images/common_circle.png" alt="同じ円の半径" width="48" height="48"> | 同じ円の半径 | 二つの寸法記号が同じ円の半径であることを使う等長の理由。 | [等長の「同じ円の半径」の操作方法](#length-operations)を参照。 |
| <img src="../public/plane/images/equivalence_class.png" alt="等長の推移" width="48" height="48"> | 等長の推移 | 別の寸法記号とそれぞれ等しいことから、二つの長さの等しさを導く理由。 | [等長の「等長の推移」の操作方法](#length-operations)を参照。 |
| <img src="../public/plane/images/each_opposite_sides_are_equal.png" alt="二組の対辺の等長" width="48" height="48"> | 二組の対辺の等長 | 二組の対辺の等長から平行四辺形を判定する理由。 | [平行四辺形の判定](#classification-operations)を参照。 |
| <img src="../public/plane/images/each_opposite_sides_are_parallel.png" alt="二組の対辺の平行" width="48" height="48"> | 二組の対辺の平行 | 二組の対辺がそれぞれ平行であることから、平行四辺形を判定する理由。 | [二組の対辺の平行による判定](#classification-operations)を参照。 |
| <img src="../public/plane/images/each_opposite_angles_are_equal.png" alt="二組の対角の等角" width="48" height="48"> | 二組の対角の等角 | 二組の対角の等角から平行四辺形を判定する理由。 | [平行四辺形の判定](#classification-operations)を参照。 |
| <img src="../public/plane/images/one_opposite_sides_are_parallel_and_equal.png" alt="一組の対辺の平行と等長" width="48" height="48"> | 一組の対辺の平行と等長 | 一組の対辺が平行で長さも等しいことから、平行四辺形を判定する理由。 | [一組の対辺の平行と等長による判定](#classification-operations)を参照。 |
| <img src="../public/plane/images/each_diagonal_bisections.png" alt="対角線の二等分" width="48" height="48"> | 対角線の二等分 | 対角線が互いを二等分することから平行四辺形を判定する理由。 | [平行四辺形の判定](#classification-operations)を参照。 |

### 図形からの数式の導出

参照: [shape_equation.ts](../plane/ts/deduction/shape_equation.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/shape_equation.png" alt="図形から数式を導く" width="48" height="48"> | 図形から数式を導く | 理由と図形を指定し、角度・長さに関する数式を導くツール。 | <a id="shape-equation-operations"></a><table><caption>図形から数式を導く操作方法（6種類）</caption><thead><tr><th>理由・種類</th><th>操作方法</th></tr></thead><tbody><tr><td>角の和が180度</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="図形から数式を導く" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/sum_of_angles_is_pi.png" alt="角の和が180度" width="24" height="24">をクリックする。</li><li>名前を付けた、一直線上の角を分割する角記号を順にクリックする。</li><li>Enterキーで確定する。</li></ol></td></tr><tr><td>角の和の等しさ</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="図形から数式を導く" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/sum_of_angles_is_equal.png" alt="角の和の等しさ" width="24" height="24">をクリックする。</li><li>名前を付けた全体の角記号と、それを分割する角記号をクリックする。</li><li>Enterキーで確定する。</li></ol></td></tr><tr><td>長さの和の等しさ</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="図形から数式を導く" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/sum_of_lengths_is_equal.png" alt="長さの和の等しさ" width="24" height="24">をクリックする。</li><li>この理由による数式の導出処理は未対応。</li></ol></td></tr><tr><td>三角形の内角の和</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="図形から数式を導く" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/sum_of_interior_angles_of_triangle_is_pi.png" alt="三角形の内角の和" width="24" height="24">をクリックする。</li><li>内角の角記号を作り、それぞれに名前を付けておく。</li><li>三角形の三頂点を周に沿ってクリックする。三点目で確定する。</li></ol></td></tr><tr><td>四角形の内角の和</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="図形から数式を導く" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/sum_of_interior_angles_of_quadrilateral_is_2pi.png" alt="四角形の内角の和" width="24" height="24">をクリックする。</li><li>内角の角記号を作り、それぞれに名前を付けておく。</li><li>四角形の四頂点を周に沿ってクリックする。四点目で確定する。</li></ol></td></tr><tr><td>三角形の外角</td><td><ol><li><img src="../public/plane/images/shape_equation.png" alt="図形から数式を導く" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/exterior_angle_theorem.png" alt="三角形の外角" width="24" height="24">をクリックする。</li><li>名前を付けた外角一つと、隣り合わない二つの内角の角記号をクリックする。三つ目で確定する。</li></ol></td></tr></tbody></table> |
| <img src="../public/plane/images/sum_of_angles_is_pi.png" alt="角の和が180度" width="48" height="48"> | 角の和が180度 | 選んだ角の和が180度（π）であることを表す式を作る理由。 | [図形からの数式の理由別サブテーブル](#shape-equation-operations)を参照。 |
| <img src="../public/plane/images/sum_of_angles_is_equal.png" alt="角の和の等しさ" width="48" height="48"> | 角の和の等しさ | 一つの角が、それを分割した角の和に等しいことを式にする理由。 | [図形からの数式の理由別サブテーブル](#shape-equation-operations)を参照。 |
| <img src="../public/plane/images/sum_of_lengths_is_equal.png" alt="長さの和の等しさ" width="48" height="48"> | 長さの和の等しさ | 長さの和が等しいことを表す理由選択の画像。現在はメニューに表示されるが、この理由による数式の導出処理は未対応。 | [図形からの数式の理由別サブテーブル](#shape-equation-operations)を参照。 |
| <img src="../public/plane/images/sum_of_interior_angles_of_triangle_is_pi.png" alt="三角形の内角の和" width="48" height="48"> | 三角形の内角の和 | 三角形の内角の和が180度（π）であることを式にする理由。 | [図形からの数式の理由別サブテーブル](#shape-equation-operations)を参照。 |
| <img src="../public/plane/images/sum_of_interior_angles_of_quadrilateral_is_2pi.png" alt="四角形の内角の和" width="48" height="48"> | 四角形の内角の和 | 四角形の内角の和が360度（2π）であることを式にする理由。 | [図形からの数式の理由別サブテーブル](#shape-equation-operations)を参照。 |
| <img src="../public/plane/images/exterior_angle_theorem.png" alt="三角形の外角" width="48" height="48"> | 三角形の外角 | 三角形の外角が、隣り合わない二つの内角の和に等しいことを式にする理由。 | [図形からの数式の理由別サブテーブル](#shape-equation-operations)を参照。 |

### 仮定・命題と数式変形

参照: [tool.ts](../plane/ts/tool.ts)、[expr_transform.ts](../plane/ts/deduction/expr_transform.ts)、[proposition.ts](../plane/ts/deduction/proposition.ts)、[bootstrap.ts](../plane/ts/bootstrap.ts)、[text_block.ts](../plane/ts/text_block.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/assumption.png" alt="仮定" width="48" height="48"> | 仮定 | 入力した数式を仮定として追加する。 | <ol><li><img src="../public/plane/images/assumption.png" alt="仮定" width="24" height="24">をクリックする。</li><li>表示された入力欄に数式を入力し、入力ダイアログのOKで確定する。</li></ol> |
| <img src="../public/plane/images/proposition.png" alt="命題" width="48" height="48"> | 命題 | 等角・等長・数式の主張を作る。作成した命題の履歴・参照表示にも使う。 | <a id="proposition-operations"></a><table><caption>命題の操作方法（3種類）</caption><thead><tr><th>理由・種類</th><th>操作方法</th></tr></thead><tbody><tr><td>等角の主張</td><td><ol><li><img src="../public/plane/images/proposition.png" alt="命題" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/equal_angle.png" alt="等角の導出" width="24" height="24">をクリックする。</li><li>主張する二つの角記号をクリックする。</li></ol></td></tr><tr><td>等長の主張</td><td><ol><li><img src="../public/plane/images/proposition.png" alt="命題" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/equal_length.png" alt="等長の導出" width="24" height="24">をクリックする。</li><li>主張する二つの寸法記号をクリックする。</li></ol></td></tr><tr><td>数式の主張</td><td><ol><li><img src="../public/plane/images/proposition.png" alt="命題" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/expr_transform.png" alt="数式変形" width="24" height="24">をクリックする。</li><li>作図上の図形を一つクリックして入力ダイアログを開く。</li><li>主張する数式を入力し、入力ダイアログのOKで確定する。</li></ol></td></tr></tbody></table> |
| <img src="../public/plane/images/statement.png" alt="命題の対象図形" width="48" height="48"> | 命題の対象図形の編集 | 命題に関連付ける図形を選択・編集する。編集モードのみ。 | <ol><li><img src="../public/plane/images/statement.png" alt="命題の対象図形" width="24" height="24">をクリックする。</li><li>関連付ける図形・命題をクリックする。複数の図形をまとめて指定する場合はCtrlを押して順にクリックし、最後の図形をCtrlなしでクリックする。</li></ol> |
| <img src="../public/plane/images/expr_transform.png" alt="数式変形" width="48" height="48"> | 数式変形 | 変形の種類と式中の項を指定して数式を変形する。「命題」では数式による主張の選択にも使う。 | <a id="expression-operations"></a><table><caption>数式変形の操作方法（6種類）</caption><thead><tr><th>理由・種類</th><th>操作方法</th></tr></thead><tbody><tr><td>移項</td><td><ol><li><img src="../public/plane/images/expr_transform.png" alt="数式変形" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/transposition.png" alt="移項" width="24" height="24">をクリックする。</li><li>等式内の移項する項をクリックする。</li><li>Enterキーで確定する。</li></ol></td></tr><tr><td>等式からの等しさの導出</td><td><ol><li><img src="../public/plane/images/expr_transform.png" alt="数式変形" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/equality.png" alt="等式からの等しさの導出" width="24" height="24">をクリックする。</li><li>同じ式に等しい複数の変数を、それぞれの等式内でクリックする。</li><li>Enterキーで確定する。</li></ol></td></tr><tr><td>等式の加算</td><td><ol><li><img src="../public/plane/images/expr_transform.png" alt="数式変形" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/add_equation.png" alt="等式の加算" width="24" height="24">をクリックする。</li><li>加え合わせる二つの等式の辺を順にクリックする。</li><li>Enterキーで確定する。</li></ol></td></tr><tr><td>代入</td><td><ol><li><img src="../public/plane/images/expr_transform.png" alt="数式変形" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/substitution.png" alt="代入" width="24" height="24">をクリックする。</li><li>代入元の等式の辺をクリックする。</li><li>別の式の、置き換える部分をクリックする。</li><li>Enterキーで確定する。</li></ol></td></tr><tr><td>両辺の除算</td><td><ol><li><img src="../public/plane/images/expr_transform.png" alt="数式変形" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/dividing_equation.png" alt="両辺の除算" width="24" height="24">をクリックする。</li><li>割る対象の等式をクリックする。</li><li>表示された入力欄に両辺を割る式を入力し、入力ダイアログのOKで確定する。</li></ol></td></tr><tr><td>項の並べ替え</td><td><ol><li><img src="../public/plane/images/expr_transform.png" alt="数式変形" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/arg_shift.png" alt="項の並べ替え" width="24" height="24">をクリックする。</li><li>対象項をクリックする。この種別の変形確定処理は未対応。</li></ol></td></tr></tbody></table><br>命題として入力する場合は、[命題のサブテーブル](#proposition-operations)を参照。 |
| <img src="../public/plane/images/transposition.png" alt="移項" width="48" height="48"> | 移項 | 選んだ項を等式の反対側へ移す。 | [数式変形の種類別サブテーブル](#expression-operations)を参照。 |
| <img src="../public/plane/images/equality.png" alt="等式からの等しさの導出" width="48" height="48"> | 等式からの等しさの導出 | 同じ式に等しい複数の変数から、それらが互いに等しいことを表す等式を作る。 | [数式変形の種類別サブテーブル](#expression-operations)を参照。 |
| <img src="../public/plane/images/add_equation.png" alt="等式の加算" width="48" height="48"> | 等式の加算 | 二つの等式の対応する辺を加える。 | [数式変形の種類別サブテーブル](#expression-operations)を参照。 |
| <img src="../public/plane/images/substitution.png" alt="代入" width="48" height="48"> | 代入 | 等式の一方の辺を、別の式の一致する部分へ代入する。 | [数式変形の種類別サブテーブル](#expression-operations)を参照。 |
| <img src="../public/plane/images/dividing_equation.png" alt="両辺の除算" width="48" height="48"> | 両辺の除算 | 入力した同じ式で等式の両辺を割る。 | [数式変形の種類別サブテーブル](#expression-operations)を参照。 |
| <img src="../public/plane/images/arg_shift.png" alt="項の並べ替え" width="48" height="48"> | 項の並べ替え | 数式の項の位置変更を表す選択肢。現在はメニュー表示と対象項の選択があるが、変形の確定処理は未対応。 | [数式変形の種類別サブテーブル](#expression-operations)を参照。 |

### 選択・属性の表示設定

参照: [tool.ts](../plane/ts/tool.ts)、[property.ts](../plane/ts/property.ts)、[dimension_symbol.ts](../plane/ts/dimension_symbol.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/selection.png" alt="選択" width="48" height="48"> | 選択 | 図形を選択して属性を表示し、点などをドラッグして移動する。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>図形をクリックして属性を表示する。移動できる点などはドラッグする。</li></ol> |
| <img src="../public/plane/images/range.png" alt="範囲選択" width="48" height="48"> | 範囲選択 | ドラッグした範囲の点をまとめて選択し、共通の属性を表示する。編集モードのみ。 | <ol><li><img src="../public/plane/images/range.png" alt="範囲選択" width="24" height="24">をクリックする。</li><li>選択範囲の一端から他端までドラッグし、ボタンを離す。範囲内の点が選択される。</li></ol> |
| <img src="../public/plane/images/line.png" alt="直線の表示" width="48" height="48"> | 直線 | 属性欄で、二点を通って両方向へ延びる直線に切り替える。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>対象の線をクリックする。</li><li>属性欄の線の種類で<img src="../public/plane/images/line.png" alt="直線の表示" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/half_line_1.png" alt="半直線の表示" width="48" height="48"> | 半直線 | 属性欄で、一方の端点から他方へ向かって延びる半直線に切り替える。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>対象の線をクリックする。</li><li>属性欄の線の種類で<img src="../public/plane/images/half_line_1.png" alt="半直線の表示" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/half_line_2.png" alt="逆向きの半直線の表示" width="48" height="48"> | 逆向きの半直線 | 属性欄で、反対側の端点を始点とする半直線に切り替える。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>対象の線をクリックする。</li><li>属性欄の線の種類で<img src="../public/plane/images/half_line_2.png" alt="逆向きの半直線の表示" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/angle_0.png" alt="直角記号" width="48" height="48"> | 直角記号 | 属性欄で角の表示記号を直角の印に切り替える。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>対象の角記号をクリックする。</li><li>属性欄の角の印で<img src="../public/plane/images/angle_0.png" alt="直角記号" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/angle_1.png" alt="一重の角記号" width="48" height="48"> | 一重の角記号 | 属性欄で角を一重の弧で表示する。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>対象の角記号をクリックする。</li><li>属性欄の角の印で<img src="../public/plane/images/angle_1.png" alt="一重の角記号" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/angle_2.png" alt="二重の角記号" width="48" height="48"> | 二重の角記号 | 属性欄で角を二重の弧で表示する。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>対象の角記号をクリックする。</li><li>属性欄の角の印で<img src="../public/plane/images/angle_2.png" alt="二重の角記号" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/angle_3.png" alt="三重の角記号" width="48" height="48"> | 三重の角記号 | 属性欄で角を三重の弧で表示する。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>対象の角記号をクリックする。</li><li>属性欄の角の印で<img src="../public/plane/images/angle_3.png" alt="三重の角記号" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/angle_4.png" alt="四重の角記号" width="48" height="48"> | 四重の角記号 | 属性欄で角を四重の弧で表示する。 | <ol><li><img src="../public/plane/images/selection.png" alt="選択" width="24" height="24">をクリックする。</li><li>対象の角記号をクリックする。</li><li>属性欄の角の印で<img src="../public/plane/images/angle_4.png" alt="四重の角記号" width="24" height="24">をクリックする。</li></ol> |

### 操作履歴・再生・言語設定

参照: [plane_ui.ts](../plane/ts/plane_ui.ts)、[shape_history.ts](../plane/ts/shape_history.ts)、[playback_context.ts](../plane/ts/playback_context.ts)、[language-settings.ts](../app/language-settings.ts)。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/undo.png" alt="元に戻す" width="48" height="48"> | 元に戻す | 作図操作を元に戻す。 | <ol><li><img src="../public/plane/images/undo.png" alt="元に戻す" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/redo.png" alt="やり直す" width="48" height="48"> | やり直す | 元に戻した作図操作をやり直す。 | <ol><li><img src="../public/plane/images/redo.png" alt="やり直す" width="24" height="24">をクリックする。</li></ol> |
| <img src="../public/plane/images/animation.png" alt="アニメーション" width="48" height="48"> | アニメーション | 点などの移動を属性変更として記録する。編集モードのみ。 | <ol><li><img src="../public/plane/images/animation.png" alt="アニメーション" width="24" height="24">をクリックする。</li><li>移動する点をドラッグし、ボタンを離す。移動前後の位置が記録される。</li></ol> |
| <img src="../public/plane/images/pointer_move.png" alt="再生中の移動ポインター" width="48" height="48"> | 移動ポインター | 操作再生中、次の操作位置まで移動するポインターを表示する。操作ボタンではない。 | クリック操作はない。作図操作の通常再生中に自動表示される。 |
| <img src="../public/plane/images/pointer.png" alt="再生中の操作位置" width="48" height="48"> | 操作位置ポインター | 操作再生中、クリックなどの操作位置を示す。操作ボタンではない。 | クリック操作はない。作図操作の再生中に操作位置へ自動表示される。 |
| <img src="../public/plane/images/volume.png" alt="音声の言語" width="48" height="48"> | 音声の言語 | 読み上げ音声の言語を選ぶダイアログを開く。 | <ol><li><img src="../public/plane/images/volume.png" alt="音声の言語" width="24" height="24">をクリックする。</li><li>ダイアログ内で音声に使う言語をクリックする。</li></ol> |
| <img src="../public/plane/images/subtitle.png" alt="字幕の言語" width="48" height="48"> | 字幕の言語 | 表示する字幕・文章の言語を選ぶダイアログを開く。 | <ol><li><img src="../public/plane/images/subtitle.png" alt="字幕の言語" width="24" height="24">をクリックする。</li><li>ダイアログ内で表示に使う言語をクリックする。</li></ol> |

## 廃止する機能（定理の適用へ移行）

以下の専用作図機能と、指定した理由による導出機能は廃止対象とし、今後は定理の適用で作図・導出する。画像と操作方法は従来の手順を確認するために残す。等長・等角は、ここに挙げた理由のみを廃止対象とする。

### 図形の作成

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/mid_point.png" alt="中点の作成" width="48" height="48"> | 中点 | 二点の中点を作り、二つに分けた線分の等長関係も登録する。 | <ol><li><img src="../public/plane/images/mid_point.png" alt="中点の作成" width="24" height="24">をクリックする。</li><li>既存の二点を順にクリックする。</li></ol> |
| <img src="../public/plane/images/perpendicular.png" alt="垂線と垂足" width="48" height="48"> | 垂線・垂足 | 点から指定した直線へ垂線を下ろし、垂足までの線分を作る。 | <ol><li><img src="../public/plane/images/perpendicular.png" alt="垂線と垂足" width="24" height="24">をクリックする。</li><li>既存の点をクリックする。</li><li>垂線を下ろす直線をクリックする。</li></ol> |
| <img src="../public/plane/images/perpendicular_line.png" alt="直線上の点を通る垂線" width="48" height="48"> | 直線上の点を通る垂線 | 指定した直線上の点を通る垂直な直線を作る。 | <ol><li><img src="../public/plane/images/perpendicular_line.png" alt="直線上の点を通る垂線" width="24" height="24">をクリックする。</li><li>基準となる直線をクリックする。</li><li>その直線上の既存の点をクリックする。</li></ol> |
| <img src="../public/plane/images/parallel_line.png" alt="平行線" width="48" height="48"> | 平行線 | 指定した点を通り、選んだ直線に平行な直線を作る。 | <ol><li><img src="../public/plane/images/parallel_line.png" alt="平行線" width="24" height="24">をクリックする。</li><li>基準となる直線をクリックする。</li><li>平行線を通す既存の点をクリックする。</li></ol> |
| <img src="../public/plane/images/angle_bisector.png" alt="角の二等分線" width="48" height="48"> | 角の二等分線 | 二直線でできる角の二等分線を作る。等角の理由選択では、二等分線による二角の等しさを表す。 | <ol><li><img src="../public/plane/images/angle_bisector.png" alt="角の二等分線" width="24" height="24">をクリックする。</li><li>共通の点で交わる二直線を、二等分したい角の各辺の側で順にクリックする。二等分線と二つの角記号、等角関係が作られる。</li></ol><br>等角の理由として使う場合は、[理由別のサブテーブル](#retired-angle-operations)を参照。 |
| <img src="../public/plane/images/tangent_point.png" alt="点から円への接線" width="48" height="48"> | 点から円への接線 | 点と円を指定して接線を作る。編集モードのみ。 | <ol><li><img src="../public/plane/images/tangent_point.png" alt="点から円への接線" width="24" height="24">をクリックする。</li><li>対象の円をクリックする。</li><li>接線を引く既存の点をクリックする。</li></ol> |
| <img src="../public/plane/images/tangent_circles.png" alt="二円の共通接線" width="48" height="48"> | 二円の共通接線 | 二つの円を指定して共通接線を作る。編集モードのみ。 | <ol><li><img src="../public/plane/images/tangent_circles.png" alt="二円の共通接線" width="24" height="24">をクリックする。</li><li>二つの円を順にクリックする。</li></ol> |

### 図形の性質の導出

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/equal_length.png" alt="等長の導出" width="48" height="48"> | 等長 | 指定された理由による専用の導出を廃止し、今後は定理の適用で導出する。 | <a id="retired-length-operations"></a><table><caption>等長の操作方法（4種類）<br>長さを指定するときは、線そのものではなく寸法記号をクリックする。</caption><thead><tr><th>理由・種類</th><th>操作方法</th></tr></thead><tbody><tr><td>平行線間の距離</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/parallel_lines_distance.png" alt="平行線間の距離" width="24" height="24">をクリックする。</li><li>平行線間を結ぶ二つの寸法記号をクリックする。</li><li>二つの平行線をクリックする。必要な平行関係を先に登録しておく。</li></ol></td></tr><tr><td>平行四辺形の対辺</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/each_opposite_sides_are_equal.png" alt="二組の対辺の等長" width="24" height="24">をクリックする。</li><li>平行四辺形の判定を先に登録し、一組の対辺の寸法記号をクリックする。</li></ol></td></tr><tr><td>平行四辺形の対角線の二等分</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/each_diagonal_bisections.png" alt="対角線の二等分" width="24" height="24">をクリックする。</li><li>平行四辺形と対角線の交点を先に作り、同じ対角線の交点から両端までの二つの寸法記号をクリックする。</li></ol></td></tr><tr><td>中点による等長</td><td><ol><li><img src="../public/plane/images/equal_length.png" alt="等長の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/midpoint.png" alt="中点による等長" width="24" height="24">をクリックする。</li><li>この理由による手動の導出処理は未対応。</li><li>中点作成の<img src="../public/plane/images/mid_point.png" alt="中点の作成" width="24" height="24">をクリックして既存の二点をクリックすると、中点と二つの寸法記号、等長関係が自動登録される。</li></ol></td></tr></tbody></table> |
| <img src="../public/plane/images/equal_angle.png" alt="等角の導出" width="48" height="48"> | 等角 | 指定された理由による専用の導出を廃止し、今後は定理の適用で導出する。 | <a id="retired-angle-operations"></a><table><caption>等角の操作方法（5種類）<br>角は作図上の角記号をクリックする。等長・等角・平行など、理由に必要な関係は先に登録しておく。</caption><thead><tr><th>理由・種類</th><th>操作方法</th></tr></thead><tbody><tr><td>対頂角が等しい</td><td><ol><li><img src="../public/plane/images/equal_angle.png" alt="等角の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/vertical_angles.png" alt="対頂角" width="24" height="24">をクリックする。</li><li>二つの対頂角の角記号をクリックする。</li></ol></td></tr><tr><td>平行線の同位角・錯角が等しい</td><td><ol><li><img src="../public/plane/images/equal_angle.png" alt="等角の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/parallel_line_angles.png" alt="同位角・錯角" width="24" height="24">をクリックする。</li><li>平行関係を先に登録した直線について、同位角または錯角の二つの角記号をクリックする。</li></ol></td></tr><tr><td>角の二等分線による等角</td><td><ol><li><img src="../public/plane/images/equal_angle.png" alt="等角の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/angle_bisector.png" alt="角の二等分線" width="24" height="24">をクリックする。</li><li>二等分された二つの角記号をクリックする。この理由を選んだ後の導出処理は未対応。</li><li>等角を登録するには、<img src="../public/plane/images/angle_bisector.png" alt="角の二等分線" width="24" height="24">で二直線の角を二等分する。作成時に等角関係が自動登録される。</li></ol></td></tr><tr><td>平行四辺形の対角が等しい</td><td><ol><li><img src="../public/plane/images/equal_angle.png" alt="等角の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/each_opposite_angles_are_equal.png" alt="二組の対角の等角" width="24" height="24">をクリックする。</li><li>平行四辺形の対角の角記号を二つクリックする。</li><li>その平行四辺形の四頂点を周に沿ってクリックする。平行四辺形の判定を先に登録しておく。</li></ol></td></tr><tr><td>二等辺三角形の底角が等しい</td><td><ol><li><img src="../public/plane/images/equal_angle.png" alt="等角の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/isosceles_triangle_base_angles.png" alt="二等辺三角形の底角" width="24" height="24">をクリックする。</li><li>二等辺三角形の判定を先に登録し、その二つの底角の角記号をクリックする。</li></ol></td></tr></tbody></table> |
| <img src="../public/plane/images/parallel_detector.png" alt="平行の導出" width="48" height="48"> | 平行の導出 | 理由と対象を指定し、二直線の平行関係を導く。 | <a id="retired-parallel-operations"></a><table><caption>平行の操作方法（3種類）</caption><thead><tr><th>理由・種類</th><th>操作方法</th></tr></thead><tbody><tr><td>平行四辺形の対辺</td><td><ol><li><img src="../public/plane/images/parallel_detector.png" alt="平行の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/quadrilateral_classifier.png" alt="図形の分類" width="24" height="24">をクリックする。</li><li>平行四辺形の判定を先に登録し、一組の対辺をクリックする。</li></ol></td></tr><tr><td>同位角・錯角の等しさ</td><td><ol><li><img src="../public/plane/images/parallel_detector.png" alt="平行の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/parallel_line_angles.png" alt="同位角・錯角" width="24" height="24">をクリックする。</li><li>等角関係を先に登録した、二つの同位角または錯角の角記号をクリックする。</li></ol></td></tr><tr><td>同側内角の和が180度</td><td><ol><li><img src="../public/plane/images/parallel_detector.png" alt="平行の導出" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/parallel_by_supplementary_angles.png" alt="同側内角による平行" width="24" height="24">をクリックする。</li><li>同側内角となる二つの角記号をクリックする。</li></ol></td></tr></tbody></table> |

### 導出理由のアイコン

図形分類でも共用する画像は継続使用の一覧に残し、廃止する導出での使い方は上のサブテーブルに掲載する。

| 画像 | 名称 | 機能の説明 | 操作方法 |
|---|---|---|---|
| <img src="../public/plane/images/parallel_lines_distance.png" alt="平行線間の距離" width="48" height="48"> | 平行線間の距離 | 二つの平行線の間の距離が一定であることを使う等長の理由。 | [等長の「平行線間の距離」の操作方法](#retired-length-operations)を参照。 |
| <img src="../public/plane/images/midpoint.png" alt="中点による等長" width="48" height="48"> | 中点による等長 | 中点が線分を二等分することを表す理由選択の画像。現在はメニューに表示されるが、等長ツールでこの理由を選んだ後の導出処理は未対応。 | [等長の「中点による等長」の操作方法](#retired-length-operations)を参照。 |
| <img src="../public/plane/images/vertical_angles.png" alt="対頂角" width="48" height="48"> | 対頂角 | 対頂角が等しいことを使う等角の理由。 | [等角の「対頂角が等しい」の操作方法](#retired-angle-operations)を参照。 |
| <img src="../public/plane/images/parallel_line_angles.png" alt="同位角・錯角" width="48" height="48"> | 同位角・錯角 | 平行線の同位角・錯角から等角を導く理由。逆に、同位角・錯角の等しさから平行を導く理由にも使う。 | [等角の操作方法](#retired-angle-operations)を参照。<br>[平行の操作方法](#retired-parallel-operations)を参照。 |
| <img src="../public/plane/images/parallel_by_supplementary_angles.png" alt="同側内角による平行" width="48" height="48"> | 同側内角による平行 | 二つの同側内角の和が180度であることから、二直線の平行を導く理由。 | [同側内角による平行の操作方法](#retired-parallel-operations)を参照。 |
| <img src="../public/plane/images/isosceles_triangle_base_angles.png" alt="二等辺三角形の底角" width="48" height="48"> | 二等辺三角形の底角 | 二等辺三角形の底角が等しいことを使う等角の理由。 | [二等辺三角形の底角の操作方法](#retired-angle-operations)を参照。 |

## 番号付きボタン・チェックボックスの一覧について

2026-12-15時点のソースを確認した一覧。タイトルは現在の表示文字列を記載する。「機能の説明」は現行コードに基づき、「アイコンの絵柄案」は画像生成用の提案として記載する。同じタイトルでも役割が異なるものは分けている。

2026-12-17にNo.47〜No.52の図形の性質のアイコンを追加した。各表の「画像」欄には、対応するアイコンを表示する。No.47〜No.50は定理開始画面の主張入力に接続し、No.51・No.52は無効なボタンとして画像のみ表示する。主張入力の追加は、証明判定や定理適用の対応範囲を広げるものではない。

通常画面に加え、ダイアログ、定理プレビュー、属性編集で動的に生成する部品も対象。すでに画像を表示している作図ツール、推論理由、図形履歴、Undo／Redo、音声・字幕の言語設定を開くボタンは対象外。ブラウザー標準のファイル選択・警告・入力ダイアログのボタンも対象外。

## 作図画面

参照: [plane_ui.ts](../plane/ts/plane_ui.ts)、[main.ts](../app/main.ts)、[operation.ts](../plane/ts/operation.ts)、[view.ts](../plane/ts/view.ts)。

| No. | 画像 | 現在のタイトル | 種類 | 機能の説明 | アイコンの絵柄案 | 操作方法 |
|---|---|---|---|---|---|---|
| 1 | <img src="../public/plane/images/buttons/No.1.png" alt="No.1" width="48" height="48"> | Axis | チェックボックス | 座標軸の表示を切り替えるための設定。現在の実装上の動作については下記の注記を参照。 | 原点で交わる水平・垂直の座標軸と目盛り。 | <ol><li>作図画面の<img src="../public/plane/images/buttons/No.1.png" alt="No.1" width="24" height="24">をクリックする。</li></ol>現状は方眼表示が切り替わる（下記注記参照）。 |
| 2 | <img src="../public/plane/images/buttons/No.2.png" alt="No.2" width="48" height="48"> | Grid | チェックボックス | 方眼状の補助線の表示を切り替えるための設定。現在の実装上の動作については下記の注記を参照。 | 等間隔の縦線と横線による方眼。 | <ol><li>作図画面の<img src="../public/plane/images/buttons/No.2.png" alt="No.2" width="24" height="24">をクリックする。</li></ol>現状は座標軸表示が切り替わる（下記注記参照）。 |
| 3 | <img src="../public/plane/images/buttons/No.3.png" alt="No.3" width="48" height="48"> | Snap to Grid | チェックボックス | 作図時のクリック位置や移動位置を近くの格子点に合わせる設定を切り替える。 | 方眼の交点に点やカーソルが吸い寄せられる様子。 | <ol><li><img src="../public/plane/images/buttons/No.3.png" alt="No.3" width="24" height="24">をクリックする。</li><li>点を作成・移動する。再度クリックすると格子点への吸着を解除する。</li></ol> |
| 4 | <img src="../public/plane/images/buttons/No.4.png" alt="No.4" width="48" height="48"> | Save | ボタン | 記録された作図操作の履歴をJSONファイルとしてダウンロードする。操作履歴が揃っている作図が対象。 | 作図手順を表す番号付きの点・線の列と、下向きの保存矢印。 | <ol><li><img src="../public/plane/images/buttons/No.4.png" alt="No.4" width="24" height="24">をクリックする。</li><li>ダウンロードされた操作履歴JSONを保存する。</li></ol> |
| 5 | <img src="../public/plane/images/buttons/No.5.png" alt="No.5" width="48" height="48"> | 定理開始 | ボタン | 現在の作図を出発点として、これから証明する主張を入力する画面を開く。 | 幾何図形と、証明の開始を示す旗。 | <ol><li>出発点となる図形を作図する。</li><li><img src="../public/plane/images/buttons/No.5.png" alt="No.5" width="24" height="24">をクリックする。</li><li>主張の種類を選び、対象または数式を指定する。</li><li><img src="../public/plane/images/buttons/No.28.png" alt="No.28" width="24" height="24">をクリックする。</li></ol> |
| 6 | <img src="../public/plane/images/buttons/No.6.png" alt="No.6" width="48" height="48"> | 教材グラフ | ボタン | 教材同士の参照関係を示す関連図を開く。再生中の場合は再生を停止する。 | 複数の教材カードを矢印で結んだ関係図。 | <ol><li><img src="../public/plane/images/buttons/No.6.png" alt="No.6" width="24" height="24">をクリックする。</li><li>教材グラフ内の教材を選ぶ。</li></ol> |
| 7 | <img src="../public/plane/images/buttons/No.7.png" alt="No.7" width="48" height="48"> | Open JSON | ボタン | ファイル選択画面を開き、図形の状態または作図操作の履歴を保存したJSONを読み込む。 | 開いたフォルダーから、点・線の描かれた書類を取り出す。 | <ol><li><img src="../public/plane/images/buttons/No.7.png" alt="No.7" width="24" height="24">をクリックする。</li><li>ファイル選択画面で図形JSONまたは操作履歴JSONを選んで開く。</li></ol> |
| 8 | <img src="../public/plane/images/buttons/No.8.png" alt="No.8" width="48" height="48"> | 定理一覧 | ボタン | 保存済み定理の一覧を開き、対応指定に使う定理を選べるようにする。 | 幾何図形と証明を表す印が付いた複数のカード。 | <ol><li><img src="../public/plane/images/buttons/No.8.png" alt="No.8" width="24" height="24">をクリックする。</li><li>一覧で使う定理のボタンをクリックする。</li></ol> |
| 9 | <img src="../public/plane/images/buttons/No.9.png" alt="No.9" width="48" height="48"> | 作図を保存 | ボタン | 作図に名前を付けて保存する画面を開く。図形の状態を開発サーバーの `public/drawings` に保存する。 | 幾何図形のカードに名札と保存マークを付ける。 | <ol><li><img src="../public/plane/images/buttons/No.9.png" alt="No.9" width="24" height="24">をクリックする。</li><li>作図名を入力する。</li><li><img src="../public/plane/images/buttons/No.43.png" alt="No.43" width="24" height="24">をクリックする。</li></ol> |
| 10 | <img src="../public/plane/images/buttons/No.10.png" alt="No.10" width="48" height="48"> | 作図一覧 | ボタン | 保存済みの名前付き作図を一覧表示し、読み込む作図を選べるようにする。 | 点・線・円の描かれた複数の作図カード。 | <ol><li><img src="../public/plane/images/buttons/No.10.png" alt="No.10" width="24" height="24">をクリックする。</li><li>一覧で読み込む作図のボタンをクリックする。</li></ol> |
| 11 | <img src="../public/plane/images/buttons/No.11.png" alt="No.11" width="48" height="48"> | 図形JSON保存 | ボタン | 現在の図形とその属性・参照関係をJSONファイルとしてダウンロードする。 | 点・線・円をまとめた一枚の書類と、下向きの保存矢印。 | <ol><li><img src="../public/plane/images/buttons/No.11.png" alt="No.11" width="24" height="24">をクリックする。</li><li>ダウンロードされた図形JSONを保存する。</li></ol> |
| 12 | <img src="../public/plane/images/buttons/No.12.png" alt="No.12" width="48" height="48"> | Play | ボタン | 記録された作図操作を通常モードで再生する。 | 右向きの再生三角形。 | <ol><li>再生する操作履歴を読み込む。</li><li><img src="../public/plane/images/buttons/No.12.png" alt="No.12" width="24" height="24">をクリックする。</li></ol> |
| 13 | <img src="../public/plane/images/buttons/No.13.png" alt="No.13" width="48" height="48"> | Fast forward | ボタン | 作図操作を早送りモードで再生する。対象画面を再生中の場合は、その再生を早送りへ切り替える。 | 右向きに並んだ二つの三角形。 | <ol><li>再生する操作履歴を読み込むか、通常再生を開始する。</li><li><img src="../public/plane/images/buttons/No.13.png" alt="No.13" width="24" height="24">をクリックする。</li></ol> |
| 14 | <img src="../public/plane/images/buttons/No.14.png" alt="No.14" width="48" height="48"> | Stop | ボタン | 作図操作の再生と読み上げを停止する。 | 停止を示す正方形。 | <ol><li>再生中に<img src="../public/plane/images/buttons/No.14.png" alt="No.14" width="24" height="24">をクリックする。</li></ol> |

**Axis／Gridの実装上の注記:** `view.ts` は `showGrid(show_grid, show_axis)` に対して、Axisのチェック値、Gridのチェック値の順で渡している。そのため、現状のコードではAxisが方眼、Gridが座標軸の表示を切り替える接続になっている。上表の絵柄案はタイトルの意味に合わせている。今回、コードは変更していない。

保存関連は用途が異なる。`Save` は再生用の操作履歴のダウンロード、`図形JSON保存` は図形の状態のダウンロード、`作図を保存` はサーバー内への名前付き保存である。

## 属性欄のチェックボックス

参照: [property.ts](../plane/ts/property.ts)、[json.ts](../plane/ts/json.ts)、[playback.ts](../plane/ts/playback.ts)。選択対象の公開プロパティから動的に作られる。図形に付いた名前・説明の文字ブロックの属性として表示される場合もある。

| No. | 画像 | 現在のタイトル | 種類 | 機能の説明 | アイコンの絵柄案 | 操作方法 |
|---|---|---|---|---|---|---|
| 15 | <img src="../public/plane/images/buttons/No.15.png" alt="No.15" width="48" height="48"> | mute | チェックボックス | 選択対象の再生時の説明・読み上げ処理を省略する設定を切り替える。 | 説明の吹き出し、またはスピーカーに斜線。 | <ol><li>図形履歴などから対象を選び、属性欄を表示する。</li><li>属性欄で<img src="../public/plane/images/buttons/No.15.png" alt="No.15" width="24" height="24">をクリックする。</li></ol> |
| 16 | <img src="../public/plane/images/buttons/No.16.png" alt="No.16" width="48" height="48"> | visible | チェックボックス | 選択した図形や文字の表示属性を切り替える。編集画面では非表示対象も薄色などで見える場合がある。 | 開いた目。無効状態は目に斜線。 | <ol><li>図形を選び、属性欄を表示する。</li><li>属性欄で<img src="../public/plane/images/buttons/No.16.png" alt="No.16" width="24" height="24">をクリックする。</li></ol> |
| 17 | <img src="../public/plane/images/buttons/No.17.png" alt="No.17" width="48" height="48"> | isTex | チェックボックス | 選択した文字ブロックを数式として組版するか、通常の文字として表示するかを切り替える。 | 分数・平方根などを組み合わせた数式。 | <ol><li>文字ブロックを選び、属性欄を表示する。</li><li>属性欄で<img src="../public/plane/images/buttons/No.17.png" alt="No.17" width="24" height="24">をクリックする。</li></ol> |

`outerAngle` など、クラス内に存在していても現在の `getProperties()` で公開されていない真偽値は、表示されるチェックボックスに含めていない。

## 教材グラフ・教材再生バー

参照: [lessons.ts](../app/lessons.ts)。

| No. | 画像 | 現在のタイトル | 種類・場所 | 機能の説明 | アイコンの絵柄案 | 操作方法 |
|---|---|---|---|---|---|---|
| 18 | <img src="../public/plane/images/buttons/No.18.png" alt="No.18" width="48" height="48"> | 全教材を再生 | ボタン・教材グラフ | ローカル教材を一覧の順に通常モードで連続再生する。各教材の再生後に図形JSONへの保存・復元処理も行う。 | 複数の教材カードに再生三角形。 | <ol><li><img src="../public/plane/images/buttons/No.6.png" alt="No.6" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/buttons/No.18.png" alt="No.18" width="24" height="24">をクリックする。</li></ol> |
| 19 | <img src="../public/plane/images/buttons/No.19.png" alt="No.19" width="48" height="48"> | 全教材を早送り | ボタン・教材グラフ | ローカル教材を一覧の順に早送りモードで連続再生する。各教材の再生後に図形JSONへの保存・復元処理も行う。 | 複数の教材カードに早送りの二重三角形。 | <ol><li><img src="../public/plane/images/buttons/No.6.png" alt="No.6" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/buttons/No.19.png" alt="No.19" width="24" height="24">をクリックする。</li></ol> |
| 20 | <img src="../public/plane/images/buttons/No.20.png" alt="No.20" width="48" height="48"> | 停止 | ボタン・教材グラフ／教材再生バー | 教材の再生と読み上げを停止する。連続再生中は次の教材への進行も止める。 | 停止を示す正方形。No.14と共通にできる。 | <ol><li>教材の再生中に<img src="../public/plane/images/buttons/No.20.png" alt="No.20" width="24" height="24">をクリックする。</li></ol> |
| 21 | <img src="../public/plane/images/buttons/No.21.png" alt="No.21" width="48" height="48"> | 作図画面へ | ボタン・教材グラフ | 教材グラフを閉じて作図画面を表示する。 | 関係図から、点・線・円のある作図キャンバスへの矢印。 | <ol><li>教材グラフで<img src="../public/plane/images/buttons/No.21.png" alt="No.21" width="24" height="24">をクリックする。</li></ol> |
| 22 | <img src="../public/plane/images/buttons/No.22.png" alt="No.22" width="48" height="48"> | 教材グラフへ戻る | ボタン・教材再生バー | 教材の再生を停止し、教材の関連図へ戻る。 | 教材の関係図に戻る矢印。No.6と共通にできる。 | <ol><li>教材再生バーで<img src="../public/plane/images/buttons/No.22.png" alt="No.22" width="24" height="24">をクリックする。</li></ol> |
| 23 | <img src="../public/plane/images/buttons/No.23.png" alt="No.23" width="48" height="48"> | 各教材の名前（可変） | ボタン相当・グラフ内のノード | 選んだ教材を読み込み、その作図手順を通常モードで再生する。 | 教材ごとの内容を表す幾何図形のサムネイルに、小さな再生三角形。 | <ol><li><img src="../public/plane/images/buttons/No.6.png" alt="No.6" width="24" height="24">をクリックする。</li><li>再生したい教材ノードの<img src="../public/plane/images/buttons/No.23.png" alt="No.23" width="24" height="24">をクリックする。</li></ol> |

No.23はHTMLの `button` ではなく、ボタンの役割を持つクリック可能なSVGノード。表示名は教材データによって変わる。

## 「定理開始」の入力画面

参照: [theorem_start.ts](../plane/ts/theorem/theorem_start.ts)。

| No. | 画像 | 現在のタイトル | 種類 | 機能の説明 | アイコンの絵柄案 | 操作方法 |
|---|---|---|---|---|---|---|
| 24 | <img src="../public/plane/images/buttons/No.24.png" alt="No.24" width="48" height="48"> | 等長 | 選択ボタン | 作図上の寸法記号を二つ選び、二つの長さが等しいことを証明目標として入力するモードに切り替える。 | 二本の線分に同じ本数の等長マーク。 | <ol><li><img src="../public/plane/images/buttons/No.5.png" alt="No.5" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/buttons/No.24.png" alt="No.24" width="24" height="24">をクリックする。</li><li>等長を主張する二つの寸法記号をクリックする。</li></ol> |
| 25 | <img src="../public/plane/images/buttons/No.25.png" alt="No.25" width="48" height="48"> | 等角 | 選択ボタン | 作図上の角を二つ選び、二つの角度が等しいことを証明目標として入力するモードに切り替える。 | 二つの角に同じ弧のマーク。 | <ol><li><img src="../public/plane/images/buttons/No.5.png" alt="No.5" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/buttons/No.25.png" alt="No.25" width="24" height="24">をクリックする。</li><li>等角を主張する二つの角記号をクリックする。</li></ol> |
| 26 | <img src="../public/plane/images/buttons/No.26.png" alt="No.26" width="48" height="48"> | 数式 | 選択ボタン | 図形への参照を含む論理式を、文字入力で証明目標として指定するモードに切り替える。 | 数式の書かれた入力枠と鉛筆。 | <ol><li><img src="../public/plane/images/buttons/No.5.png" alt="No.5" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/buttons/No.26.png" alt="No.26" width="24" height="24">をクリックする。</li><li>主張の論理式を入力欄に入力する。</li></ol> |
| 27 | <img src="../public/plane/images/buttons/No.27.png" alt="No.27" width="48" height="48"> | 主張を追加 | ボタン | 入力中の主張を証明目標の一覧に追加し、続けて別の主張を入力できるようにする。 | 主張を表す数式カードに追加のプラス記号。 | <ol><li>定理開始画面で一つの主張を指定する。</li><li><img src="../public/plane/images/buttons/No.27.png" alt="No.27" width="24" height="24">をクリックする。</li><li>続けて次の主張を指定する。</li></ol> |
| 28 | <img src="../public/plane/images/buttons/No.28.png" alt="No.28" width="48" height="48"> | OK | ボタン | 入力した主張と現在の作図を、定理の開始状態として確定する。複数の主張はすべてを満たす証明目標になる。 | 幾何図形と目標の旗に確定のチェック。 | <ol><li>定理開始画面で証明目標を指定する。複数ある場合は主張を追加する。</li><li><img src="../public/plane/images/buttons/No.28.png" alt="No.28" width="24" height="24">をクリックする。</li></ol> |
| 29 | <img src="../public/plane/images/buttons/No.29.png" alt="No.29" width="48" height="48"> | キャンセル | ボタン | 入力途中の定理開始操作を取り消し、通常の作図操作に戻る。 | 目標の旗または入力カードに取消の印。 | <ol><li>定理開始画面で<img src="../public/plane/images/buttons/No.29.png" alt="No.29" width="24" height="24">をクリックする。</li></ol> |

等長・等角・数式は入力方法の選択であり、その関係が証明済みであることを表す操作ではない。

## 「定理の保存」の画面

参照: [theorem_save.ts](../plane/ts/theorem/theorem_save.ts)。

| No. | 画像 | 現在のタイトル | 種類 | 機能の説明 | アイコンの絵柄案 | 操作方法 |
|---|---|---|---|---|---|---|
| 30 | <img src="../public/plane/images/buttons/No.30.png" alt="No.30" width="48" height="48"> | OK | ボタン | 証明完了後の定理を、入力した名前で開発サーバーの `public/theorems` に保存する。 | 証明のチェックが付いた幾何図形の書類と保存マーク。 | <ol><li>証明完了後に開く定理保存画面で名前を入力する。</li><li><img src="../public/plane/images/buttons/No.30.png" alt="No.30" width="24" height="24">をクリックする。</li></ol> |
| 31 | <img src="../public/plane/images/buttons/No.31.png" alt="No.31" width="48" height="48"> | Cancel | ボタン | 定理の保存を取り消して保存画面を閉じる。 | 保存用の書類に取消の印。 | <ol><li>定理保存画面で<img src="../public/plane/images/buttons/No.31.png" alt="No.31" width="24" height="24">をクリックする。</li></ol> |

## 「定理一覧」の画面

参照: [theorem_browser.ts](../plane/ts/theorem/theorem_browser.ts)。

| No. | 画像 | 現在のタイトル | 種類 | 機能の説明 | アイコンの絵柄案 | 操作方法 |
|---|---|---|---|---|---|---|
| 32 | <img src="../public/plane/images/buttons/No.32.png" alt="No.32" width="48" height="48"> | 各定理の名前（可変） | ボタン | 選んだ定理の開始図形と主張を別画面に表示し、現在の作図との対応指定を始める。 | 定理ごとの開始図形のサムネイルと、二つの図を結ぶ線。 | <ol><li><img src="../public/plane/images/buttons/No.8.png" alt="No.8" width="24" height="24">をクリックする。</li><li>表示したい定理の<img src="../public/plane/images/buttons/No.32.png" alt="No.32" width="24" height="24">をクリックする。</li><li>定理側の点・角・寸法記号をクリックし、作図側の同じ種類の対象をクリックして対応を指定する。</li></ol> |
| 33 | <img src="../public/plane/images/buttons/No.33.png" alt="No.33" width="48" height="48"> | 閉じる | ボタン | 定理一覧を閉じる。 | 一覧カードに閉じる印。 | <ol><li>定理一覧で<img src="../public/plane/images/buttons/No.33.png" alt="No.33" width="24" height="24">をクリックする。</li></ol> |

## 定理プレビュー・対応指定の画面

参照: [theorem_preview.ts](../plane/ts/theorem/theorem_preview.ts)、[theorem_browser.ts](../plane/ts/theorem/theorem_browser.ts)。

| No. | 画像 | 現在のタイトル | 種類 | 機能の説明 | アイコンの絵柄案 | 操作方法 |
|---|---|---|---|---|---|---|
| 34 | <img src="../public/plane/images/buttons/No.34.png" alt="No.34" width="48" height="48"> | 上下反転 | ボタン | 定理側の図の表示を、画面中央を境に上下反転する。 | 水平の境界線の上下に、鏡映した非対称の三角形。 | <ol><li>定理プレビューを開く。</li><li><img src="../public/plane/images/buttons/No.34.png" alt="No.34" width="24" height="24">をクリックする。</li></ol> |
| 35 | <img src="../public/plane/images/buttons/No.35.png" alt="No.35" width="48" height="48"> | 左右反転 | ボタン | 定理側の図の表示を、画面中央を境に左右反転する。 | 垂直の境界線の左右に、鏡映した非対称の三角形。 | <ol><li>定理プレビューを開く。</li><li><img src="../public/plane/images/buttons/No.35.png" alt="No.35" width="24" height="24">をクリックする。</li></ol> |
| 36 | <img src="../public/plane/images/buttons/No.36.png" alt="No.36" width="48" height="48"> | 表示をリセット | ボタン | 定理側の図に加えた回転と反転を解除し、元の向きに戻す。 | 傾いた三角形を元の向きに戻す円形矢印。 | <ol><li>定理プレビューで<img src="../public/plane/images/buttons/No.36.png" alt="No.36" width="24" height="24">をクリックする。</li></ol> |
| 37 | <img src="../public/plane/images/buttons/No.37.png" alt="No.37" width="48" height="48"> | 対応を探索 | ボタン | 指定した点・角度・寸法記号の対応と図形のつながり・表示上の順序を使い、定理側と作図側の図形の対応を探索する。 | 二つの幾何図形を対応線で結び、虫眼鏡を重ねる。 | <ol><li>必要に応じて定理側と作図側の対象を順にクリックし、対応を指定する。</li><li><img src="../public/plane/images/buttons/No.37.png" alt="No.37" width="24" height="24">をクリックする。</li></ol> |
| 38 | <img src="../public/plane/images/buttons/No.38.png" alt="No.38" width="48" height="48"> | 探索結果を解除 | ボタン | 探索結果の色分け表示と追加指定の待機を取り消す。手動で登録した対応は残す。 | 色分けされた二つの図と、結果表示を消す消しゴム。 | <ol><li>定理プレビューで<img src="../public/plane/images/buttons/No.38.png" alt="No.38" width="24" height="24">をクリックする。</li></ol> |
| 39 | <img src="../public/plane/images/buttons/No.39.png" alt="No.39" width="48" height="48"> | 作図画面へ | ボタン | 定理プレビューを開いたまま、作図画面の位置へスクロールする。 | 作図キャンバスを指す移動矢印。 | <ol><li>定理プレビューで<img src="../public/plane/images/buttons/No.39.png" alt="No.39" width="24" height="24">をクリックする。</li></ol> |
| 40 | <img src="../public/plane/images/buttons/No.40.png" alt="No.40" width="48" height="48"> | 対応指定を終了 | ボタン | 定理プレビューを閉じ、対応指定用の選択操作を終えて元の作図操作に戻る。 | 二つの図を結ぶ作業の終了と、作図キャンバスへ戻る矢印。 | <ol><li>定理プレビューで<img src="../public/plane/images/buttons/No.40.png" alt="No.40" width="24" height="24">をクリックする。</li></ol> |
| 41 | <img src="../public/plane/images/buttons/No.41.png" alt="No.41" width="48" height="48"> | 解除 | ボタン・対応の各行 | その行に登録されている、定理側と作図側の一組の対応を削除する。 | 二点を結ぶ一本の対応線を外す、切れた鎖。 | <ol><li>対応一覧で、解除したい組の行にある<img src="../public/plane/images/buttons/No.41.png" alt="No.41" width="24" height="24">をクリックする。</li></ol> |
| 42 | <img src="../public/plane/images/buttons/No.42.png" alt="No.42" width="48" height="48"> | ◤ | ドラッグ用ボタン | プレビュー左上のハンドルをドラッグして、ポップアップの大きさを変更する。ツールチップは「左上をドラッグしてサイズを変更」。 | 枠の左上隅と、左上・右下方向の両矢印。 | <ol><li>プレビュー左上の<img src="../public/plane/images/buttons/No.42.png" alt="No.42" width="24" height="24">を押したままドラッグする。</li><li>希望する大きさでボタンを離す。</li></ol> |

No.42は文字タイトルではなく記号だが、文字として描画しているボタンなので補足対象に含めた。「表示をリセット」はポップアップの大きさを初期化する操作ではない。

## 名前付き作図の保存・一覧画面

参照: [drawings.ts](../app/drawings.ts)。

| No. | 画像 | 現在のタイトル | 種類・場所 | 機能の説明 | アイコンの絵柄案 | 操作方法 |
|---|---|---|---|---|---|---|
| 43 | <img src="../public/plane/images/buttons/No.43.png" alt="No.43" width="48" height="48"> | 保存 | ボタン・作図の保存 | 入力した名前で図形の状態を `public/drawings/作図名.json` に保存する。同名のファイルは上書きする。 | 名札の付いた作図カードと保存マーク。 | <ol><li>作図保存画面で保存名を入力する。</li><li><img src="../public/plane/images/buttons/No.43.png" alt="No.43" width="24" height="24">をクリックする。</li></ol> |
| 44 | <img src="../public/plane/images/buttons/No.44.png" alt="No.44" width="48" height="48"> | キャンセル | ボタン・作図の保存 | 名前付き作図の保存を取り消し、保存画面を閉じる。 | 作図の保存カードに取消の印。 | <ol><li>作図保存画面で<img src="../public/plane/images/buttons/No.44.png" alt="No.44" width="24" height="24">をクリックする。</li></ol> |
| 45 | <img src="../public/plane/images/buttons/No.45.png" alt="No.45" width="48" height="48"> | 各作図の名前（可変） | ボタン・作図一覧 | 保存済み作図を読み込み、現在の作図を置き換える。 | 保存内容の幾何図形サムネイルと、キャンバスへの読込矢印。 | <ol><li><img src="../public/plane/images/buttons/No.10.png" alt="No.10" width="24" height="24">をクリックする。</li><li>読み込みたい作図の<img src="../public/plane/images/buttons/No.45.png" alt="No.45" width="24" height="24">をクリックする。</li></ol> |
| 46 | <img src="../public/plane/images/buttons/No.46.png" alt="No.46" width="48" height="48"> | 閉じる | ボタン・作図一覧 | 作図一覧を閉じる。 | 一覧カードに閉じる印。No.33と共通にできる。 | <ol><li>作図一覧で<img src="../public/plane/images/buttons/No.46.png" alt="No.46" width="24" height="24">をクリックする。</li></ol> |

## 図形の性質の追加アイコン

No.47〜No.50は定理開始画面で種類を選び、平行・垂直は二直線、補角・余角は二角をクリックして主張を指定する。No.51・No.52は画像のみ表示し、入力操作は今後対応する。

| No. | 画像 | 名称 | 種類 | 性質の意味 | 対象 | 操作方法 |
|---|---|---|---|---|---|---|
| 47 | <img src="../public/plane/images/buttons/No.47.png" alt="No.47" width="48" height="48"> | 平行 | 図形の性質 | 二つの直線が平行である。 | 2直線。 | <ol><li><img src="../public/plane/images/buttons/No.5.png" alt="No.5" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/buttons/No.47.png" alt="No.47" width="24" height="24">をクリックする。</li><li>平行を主張する二直線を順にクリックする。</li></ol> |
| 48 | <img src="../public/plane/images/buttons/No.48.png" alt="No.48" width="48" height="48"> | 垂直 | 図形の性質 | 二つの直線が直角に交わる。 | 2直線。 | <ol><li><img src="../public/plane/images/buttons/No.5.png" alt="No.5" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/buttons/No.48.png" alt="No.48" width="24" height="24">をクリックする。</li><li>垂直を主張する二直線を順にクリックする。</li></ol> |
| 49 | <img src="../public/plane/images/buttons/No.49.png" alt="No.49" width="48" height="48"> | 補角 | 図形の性質 | 二つの角の和が180度（πラジアン）である。 | 2つの角。 | <ol><li><img src="../public/plane/images/buttons/No.5.png" alt="No.5" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/buttons/No.49.png" alt="No.49" width="24" height="24">をクリックする。</li><li>和が180度であることを主張する二つの角記号をクリックする。</li></ol> |
| 50 | <img src="../public/plane/images/buttons/No.50.png" alt="No.50" width="48" height="48"> | 余角 | 図形の性質 | 二つの角の和が90度（π/2ラジアン）である。 | 2つの角。 | <ol><li><img src="../public/plane/images/buttons/No.5.png" alt="No.5" width="24" height="24">をクリックする。</li><li><img src="../public/plane/images/buttons/No.50.png" alt="No.50" width="24" height="24">をクリックする。</li><li>和が90度であることを主張する二つの角記号をクリックする。</li></ol> |
| 51 | <img src="../public/plane/images/buttons/No.51.png" alt="No.51" width="48" height="48"> | 等比 | 図形の性質 | 二つの比が等しい。 | 比較する二つの比。 | 定理開始画面に画像のみ表示される。無効なボタンのため、クリックしても主張を入力できない。 |
| 52 | <img src="../public/plane/images/buttons/No.52.png" alt="No.52" width="48" height="48"> | 等積 | 図形の性質 | 二つの図形の面積が等しい。 | 面積を比較する2図形。 | 定理開始画面に画像のみ表示される。無効なボタンのため、クリックしても主張を入力できない。 |

