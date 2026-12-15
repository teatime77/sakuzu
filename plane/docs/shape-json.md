# 図形のプロパティJSON

操作履歴とは別に、図形・表示属性・参照・対応する関係を保存する。既存constructorは変更せず、読込側が座標をVec2へ、IDをオブジェクトへ変換する。

「図形JSON保存」でダウンロードし、「Open JSON」で読み込む。従来のversion 3操作履歴と、`type: "sakuzu-shapes"`のプロパティJSONを判別する。読込は対象Envの作図を置き換える。定理表示では別のEnvに読み込む。

「作図を保存」では同じ図形JSONに `name` を加えて名前付きで保存し、「作図一覧」から読み込める。編集後の別名保存もできる。保存先と手順は[名前付き作図の保存と読込](drawing-save.md)を参照する。

## APIと形式

```ts
import { getShapeDocument, getShapesText, loadShapesJSON } from "@plane";

const snapshot = getShapeDocument(drawingEnv);
const text = getShapesText(drawingEnv);
await loadShapesJSON(theoremEnv, snapshot); // Plane/Viewは初期化済み
```

対応クラスの`toJson()`で一要素も取得できる。参照先まで保存するときは`getShapeDocument()`を使う。Env・DOM・操作履歴・マウスの選択状態は保存しない。

```json
{
  "type": "sakuzu-shapes",
  "version": 1,
  "roots": ["123"],
  "entities": [
    {"className": "Point", "id": "123", "order": 0, "position": {"x": 12.3, "y": 23.4}}
  ],
  "view": {"min": {"x": 0, "y": 0}, "max": {"x": 30, "y": 30}}
}
```

`roots`はView.shapesのID列で、最上位要素と並び順を表す。`entities`には参照する要素を一度ずつ格納する。`order`は元の依存順序で、等長拘束が調整する点の選択にも使う。IDは既存の採番に合わせた非負整数の文字列とする。

依存順序の番号に欠番がある場合、読込では相対順序を維持した連番へ詰める。これにより、その後の作図で新しい依存順序の番号が既存要素と衝突しない。

ラベルはTextBlockとして保存し、親の`caption`とラベルの`parent`をIDで結ぶ。通常のラベルは先に生成して親のconstructorへ渡す。名前のある角の等角拘束・Assumption・ShapeEquationが生成する数式TextBlockは、生成後に保存IDへ対応付ける。数式HTMLに埋め込まれるTerm IDは保存せず、新しい式から生成する。

AssumptionとShapeEquationは`equation.str()`を`equation`文字列として保存する。読込側で`parseMath()`を呼び、Appであることを確認して既存constructorへ渡す。ShapeEquationでは等式であることも確認し、`reason`・`shapes`・`auxiliaryShapes`を別途復元する。パースと型の確認は現在の作図を消す前に行う。数式ノードのIDや、複数要素間での数式ノードの共有関係は保存しない。

ArcByCircleとArcByLengthSymbolは中心・端点・開始角・終了角と、半径を参照する円弧または寸法記号を保存する。読込では保存した端点をconstructorへ渡し、端点のIDと表示属性を維持する。

## 対応クラス

| 分類 | クラス |
|---|---|
| 点 | Point、Midpoint、LineLineIntersection |
| 線 | LineByPoints、ParallelLine、PerpendicularLine、FootOfPerpendicular、AngleBisector |
| 円・円弧・楕円 | CircleByPoint、CircleByRadius、ArcByPoint、ArcByCircle、ArcByLengthSymbol、Ellipse |
| 交点 | LineArcIntersection、ArcArcIntersection |
| 多角形 | Polygon、Triangle、Quadrilateral |
| 記号・文字 | Angle、LengthSymbol、TextBlock |
| 拘束 | LengthEqualityConstraint、AngleEqualityConstraint、ParallelConstraint、PerpendicularConstraint |
| 数式 | Assumption、ShapeEquation |
| 導出結果など | Statement、LengthEquality、AngleEquality、TriangleCongruence、TriangleSimilarity、ParallelDetector、TriangleDetector、ParallelogramClassifier、RhombusClassifier |

参照先から生成し、構造上の関係と`setRelations()`を登録する。線と線上の点の相互参照は生成後に接続する。拘束・導出結果のconstructorが印・名前・位置を変更するため、最後に保存した座標と表示属性を反映する。

導出結果は保存した結果を登録し、`verify()`による証明の再検証は行わない。拘束の機能も現在の実装と同じであり、等角拘束に座標補正を追加したものではない。

## 未対応

| クラス・構成 | 理由 |
|---|---|
| CirclePointTangent、CircleCircleTangent | 自動生成する点・線・ラベルの対応付けが必要 |
| DimensionLine | 寸法線専用ラベルの初期化・配置が他の図形と異なる |
| ExprTransform、EquationProposition | 数式ツリー内の部分式参照や、命題固有の参照の復元が必要 |
| ShapeProposition | 命題の履歴表示・登録経路が未対応 |
| Motion | 変更前後の値とオブジェクト参照の復元が必要 |
| 生成後に角の名前を変更した等角拘束 | 同じconstructorでも元と異なる数式表示になる可能性がある |
| 数式TextBlockの表示文字を個別に変更した構成 | 元の式からの表示再生成と両立しない |
| constructorの入力参照が循環する構成 | 特殊な生成経路が必要 |

未対応要素を省略したり、基底クラスへ変換したりはしない。クラス名・IDを示すエラーで拒否する。現在のall-kyozai.jsonの全教材を変換できるわけではない。

形式・未対応クラス・参照先などは、現在の作図を消す前に検査する。constructorや関係登録の途中で失敗した場合は読込先を空に戻す。元の作図を残す必要がある場合は、別のEnvを使う。

プロパティJSONには作図手順がないため、読込後は操作履歴として保存・再生できない。追加の作図を行った場合も「図形JSON保存」を使う。別の操作履歴JSONを開くと、この制限は解除される。
