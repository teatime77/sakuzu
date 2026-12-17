/**
 * @file plane/ts/shape_json.ts
 * @brief 描画と図形間の参照を保存する型定義。実際の検証・復元はshape_storage.tsが行う。
 */
import type { TheoremEvidenceJSON } from "./theorem/theorem_application";
import type { MathGraphJSON } from "./math_storage";
import type { StoredValueJSON } from "./value_storage";
/**
 * @brief 描画と図形間の参照を保存する形式。Env・DOM・操作履歴は含めない。
 */
export interface VectorJSON {
    /**
     * @brief 横方向の座標成分。
     */
    x: number;
    /**
     * @brief 縦方向の座標成分。
     */
    y: number; }

/**
 * @brief 図形JSONで共有するID・表示・名前などの基本属性。
 */
export interface EntityJSONProperties {
    /**
     * @brief 参照や識別に用いるID。
     */
    id: string;
    /**
     * @brief 図形の依存順序を表す番号。
     */
    order?: number;
    /**
     * @brief 画面に表示するかどうか。
     */
    visible?: boolean;
    /**
     * @brief 対象を識別・表示する名前。
     */
    name?: string;
    /**
     * @brief 描画に用いる色。
     */
    color?: string;
    /**
     * @brief 描画する線の太さ。
     */
    lineWidth?: number;
    /**
     * @brief 図形に添える名前・説明の表示。
     */
    caption?: string;
    /**
     * @brief 読み上げを省略する設定。
     */
    mute?: boolean;
    /**
     * @brief 説明表示の待ち時間の倍率。
     */
    interval?: number;
    /**
     * @brief 文書のmath.terms内にある数式の参照番号。旧文書では未指定。
     */
    equationTerm?: number;
}

/**
 * @brief 点の位置と、移動先を制限する図形IDの共通属性。
 */
interface PointProperties extends EntityJSONProperties {
    /**
     * @brief 対象の位置。
     */
    position: VectorJSON;
    /**
     * @brief 点の移動先を制限する直線または円弧。
     */
    bound?: string;
}
/**
 * @brief 位置を持つ点を保存するJSON属性。
 */
export interface PointJSON extends PointProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "Point"; }
/**
 * @brief 二点の中間位置から計算する中点を保存するJSON属性。
 */
export interface MidpointJSON extends PointProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "Midpoint";
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB: string; }
/**
 * @brief 二直線の交点として定まる点を保存するJSON属性。
 */
export interface LineLineIntersectionJSON extends PointProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "LineLineIntersection";
    /**
     * @brief 定義に用いる一つ目の直線。
     */
    lineA: string;
    /**
     * @brief 定義に用いる二つ目の直線。
     */
    lineB: string; }
/**
 * @brief 二点で定まる直線・半直線・線分を保存するJSON属性。
 */
export interface LineByPointsJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "LineByPoints";
    /**
     * @brief 直線・半直線・線分を区別する種類。
     */
    lineKind: number;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB: string; }
/**
 * @brief 参照直線に平行または垂直な直線のJSON属性。
 */
export interface RelatedLineJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "ParallelLine" | "PerpendicularLine";
    /**
     * @brief 直線・半直線・線分を区別する種類。
     */
    lineKind: number;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * @brief 定義の参照元となる直線。
     */
    line: string; }
/**
 * @brief 垂線の基準点・参照直線・足のIDを持つJSON属性。
 */
export interface FootJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "FootOfPerpendicular";
    /**
     * @brief 直線・半直線・線分を区別する種類。
     */
    lineKind: number;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * @brief 定義の参照元となる直線。
     */
    line: string;
    /**
     * @brief 直線へ下ろした垂線の足。
     */
    foot: string; }
/**
 * @brief 中心点と円周上の点で定まる円を保存するJSON属性。
 */
export interface CircleByPointJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "CircleByPoint";
    /**
     * @brief 円・円弧・楕円の中心点。
     */
    center: string;
    /**
     * @brief 定義または操作の対象となる点。
     */
    point: string; }
/**
 * @brief 中心点と寸法記号の長さで定まる円を保存するJSON属性。
 */
export interface CircleByRadiusJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "CircleByRadius";
    /**
     * @brief 円・円弧・楕円の中心点。
     */
    center: string;
    /**
     * @brief 半径や長さの参照元となる寸法記号。
     */
    lengthSymbol: string; }
/**
 * @brief 中心・横軸を定める点・縦半径で定まる楕円を保存するJSON属性。
 */
export interface EllipseJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "Ellipse";
    /**
     * @brief 円・円弧・楕円の中心点。
     */
    center: string;
    /**
     * @brief 楕円の横軸を定める点。
     */
    xPoint: string;
    /**
     * @brief 楕円の縦軸方向の半径。
     */
    radiusY: number; }
/**
 * @brief 中心と二つの端点で定まる円弧を保存するJSON属性。
 */
export interface ArcByPointJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "ArcByPoint";
    /**
     * @brief 円・円弧・楕円の中心点。
     */
    center: string;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB: string; }
/**
 * @brief 半径を他要素から得る円弧の中心・端点・角度の共通属性。
 */
interface ArcByRadiusProperties extends EntityJSONProperties {
    /**
     * @brief 円・円弧・楕円の中心点。
     */
    center: string;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB: string;
    /**
     * @brief 円弧の開始角。単位はラジアン。
     */
    startAngle: number;
    /**
     * @brief 円弧の終了角。単位はラジアン。
     */
    endAngle: number;
}
/**
 * @brief 参照円と同じ半径を持つ円弧を保存するJSON属性。
 */
export interface ArcByCircleJSON extends ArcByRadiusProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "ArcByCircle";
    /**
     * @brief 定義の参照元となる円。
     */
    circle: string; }
/**
 * @brief 寸法記号の長さを半径とする円弧を保存するJSON属性。
 */
export interface ArcByLengthSymbolJSON extends ArcByRadiusProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "ArcByLengthSymbol";
    /**
     * @brief 半径や長さの参照元となる寸法記号。
     */
    lengthSymbol: string; }
/**
 * @brief 頂点と辺の直線で定まる多角形を保存するJSON属性。
 */
export interface PolygonJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "Polygon" | "Triangle" | "Quadrilateral";
    /**
     * @brief 図形を構成する点の並び。
     */
    points: string[];
    /**
     * @brief 図形を構成する直線の並び。
     */
    lines: string[]; }
/**
 * @brief 二直線の向きと交点で定まる角の表示記号を保存するJSON属性。
 */
export interface AngleJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "Angle";
    /**
     * @brief 定義に用いる一つ目の直線。
     */
    lineA: string;
    /**
     * @brief 一つ目の直線について選択した向き。
     */
    directionA: number;
    /**
     * @brief 定義に用いる二つ目の直線。
     */
    lineB: string;
    /**
     * @brief 二つ目の直線について選択した向き。
     */
    directionB: number;
    /**
     * @brief 角の頂点となる交点のID。
     */
    intersection: string;
    /**
     * @brief 等角の区別に用いる表示記号番号。
     */
    angleMark: number;
    /**
     * @brief 外角を表示するかどうか。
     */
    outerAngle: boolean; }
/**
 * @brief 二直線の向きと通過点を持つ角の二等分線のJSON属性。
 */
export interface BisectorJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "AngleBisector";
    /**
     * @brief 直線・半直線・線分を区別する種類。
     */
    lineKind: number;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * @brief 定義に用いる一つ目の直線。
     */
    lineA: string;
    /**
     * @brief 一つ目の直線について選択した向き。
     */
    directionA: number;
    /**
     * @brief 定義に用いる二つ目の直線。
     */
    lineB: string;
    /**
     * @brief 二つ目の直線について選択した向き。
     */
    directionB: number; }
/**
 * @brief 二点間の長さと等長の表示記号を結び付ける図形を保存するJSON属性。
 */
export interface LengthSymbolJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "LengthSymbol";
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB: string;
    /**
     * @brief 寸法記号の表示種類。
     */
    lengthKind: number; }
/**
 * @brief 直線と円弧の交点を保持する構成要素を保存するJSON属性。
 */
export interface LineArcIntersectionJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "LineArcIntersection";
    /**
     * @brief 定義の参照元となる直線。
     */
    line: string;
    /**
     * @brief 交点計算に用いる円または円弧。
     */
    arc: string;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB: string; }
/**
 * @brief 二つの円弧の交点を保持する構成要素を保存するJSON属性。
 */
export interface ArcArcIntersectionJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "ArcArcIntersection";
    /**
     * @brief 交点計算に用いる一つ目の円弧。
     */
    arc1: string;
    /**
     * @brief 交点計算に用いる二つ目の円弧。
     */
    arc2: string;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB: string; }
/**
 * @brief 二つの寸法記号IDを持つ等長拘束のJSON属性。
 */
export interface LengthConstraintJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "LengthEqualityConstraint";
    /**
     * @brief 一つ目の寸法記号。
     */
    lengthSymbolA: string;
    /**
     * @brief 二つ目の寸法記号。
     */
    lengthSymbolB: string; }
/**
 * @brief 対象図形IDと文字ブロックIDを持つ等角拘束のJSON属性。
 */
export interface AngleConstraintJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "AngleEqualityConstraint";
    /**
     * @brief 処理・関係の対象となる図形の並び。
     */
    shapes: string[];
    /**
     * @brief 説明や数式を表示する文字ブロック。
     */
    textBlock?: string; }
/**
 * @brief 二つの直線IDを持つ平行・垂直拘束のJSON属性。
 */
export interface LineConstraintJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "ParallelConstraint" | "PerpendicularConstraint";
    /**
     * @brief 定義に用いる一つ目の直線。
     */
    lineA: string;
    /**
     * @brief 定義に用いる二つ目の直線。
     */
    lineB: string; }
/**
 * @brief 図形JSONへ保存できる命題クラス名の一覧。
 */
export type StatementJSONClass = "Statement" | "LengthEquality" | "AngleEquality" | "TriangleCongruence" | "TriangleSimilarity" | "ParallelDetector" | "TriangleDetector" | "ParallelogramClassifier" | "RhombusClassifier" | "ShapeProposition";
/**
 * @brief 理由・選択図形・補助図形で関係を述べる命題を保存するJSON属性。
 */
export interface StatementJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: StatementJSONClass;
    /**
     * @brief 成立根拠を表す理由番号。
     */
    reason: number;
    /**
     * @brief 処理・関係の対象となる図形の並び。
     */
    shapes: string[];
    /**
     * @brief 理由や補助条件を示す図形の並び。
     */
    auxiliaryShapes: string[];
    /**
     * @brief 関係を説明する数式文字列。
     */
    mathText?: string;
    /**
     * @brief 判定した図形の種類。
     */
    shapeClass?: number;
    /**
     * @brief 保存済み定理による導出の場合の名前・主張・図形対応。
     */
    theorem?: TheoremEvidenceJSON;
}
/**
 * @brief 証明の前提として入力した数式と、その文字表示を保存するJSON属性。
 */
export interface AssumptionJSON extends EntityJSONProperties {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "Assumption";
    /**
     * @brief 対象の関係を表す数式。
     */
    equation: string;
    /**
     * @brief 説明や数式を表示する文字ブロック。
     */
    textBlock: string;
}
/**
 * @brief 選択した図形と理由から導いた等式と、その文字表示を保存するJSON属性。
 */
export interface ShapeEquationJSON extends Omit<StatementJSON, "className" | "shapeClass"> {
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "ShapeEquation";
    /**
     * @brief 対象の関係を表す数式。
     */
    equation: string;
    /**
     * @brief 説明や数式を表示する文字ブロック。
     */
    textBlock: string;
}
/**
 * @brief 数式または文字列をDOM上へ表示する数学的要素を保存するJSON属性。
 */
export interface TextBlockJSON extends EntityJSONProperties {
    /**
     * @brief 数式から表示を再生成するか。falseなら個別編集した文字をそのまま復元する。
     */
    equationDisplay?: boolean;
    /**
     * @brief 対象の種類を表すクラス名。
     */
    className: "TextBlock";
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text: string;
    /**
     * @brief 文字列をTeXとして描画するかどうか。
     */
    isTex: boolean;
    /**
     * @brief 基準位置からの相対変位。
     */
    offset: VectorJSON;
    /**
     * @brief この対象を含む親への参照。
     */
    parent?: string;
    /**
     * @brief 対象の位置。
     */
    position: VectorJSON;
    /**
     * @brief 文字や表示の回転角。
     */
    rotation?: number;
}

/**
 * @brief 円外の点から円へ引く接線。接点表示用の点と線の端点は別IDのまま保存する。
 */
export interface CirclePointTangentJSON extends EntityJSONProperties {
    /**
     * @brief 点と円の接線を識別するクラス名。
     */
    className: "CirclePointTangent";
    /**
     * @brief 接線を求める円のID。
     */
    circle: string;
    /**
     * @brief 円外の入力点のID。
     */
    point: string;
    /**
     * @brief 二つの接点表示用の点。配列順を接線と対応させる。
     */
    tangentPoints: string[];
    /**
     * @brief 二本の接線のID。各線の端点はLineByPoints側へ保存する。
     */
    lines: string[];
}

/**
 * @brief 二円の共通外接線。相似中心と二本の接線を参照で保持する。
 */
export interface CircleCircleTangentJSON extends EntityJSONProperties {
    /**
     * @brief 二円の接線を識別するクラス名。
     */
    className: "CircleCircleTangent";
    /**
     * @brief 一つ目の円のID。
     */
    circle1: string;
    /**
     * @brief 二つ目の円のID。
     */
    circle2: string;
    /**
     * @brief 相似中心の点のID。名前とラベルは点側へ保存する。
     */
    point: string;
    /**
     * @brief 二本の接線のID。配列順と各線の端点のIDを維持する。
     */
    lines: string[];
}

/**
 * @brief 保存に対応する図形・命題・文字ブロックのJSON型の共用体。
 */
export type MathEntityJSON = PointJSON | MidpointJSON | LineLineIntersectionJSON | LineByPointsJSON | RelatedLineJSON | FootJSON
    | CircleByPointJSON | CircleByRadiusJSON | EllipseJSON | ArcByPointJSON | ArcByCircleJSON | ArcByLengthSymbolJSON | PolygonJSON | AngleJSON | BisectorJSON | LengthSymbolJSON
    | LineArcIntersectionJSON | ArcArcIntersectionJSON | LengthConstraintJSON | AngleConstraintJSON | LineConstraintJSON | StatementJSON
    | AssumptionJSON | ShapeEquationJSON | TextBlockJSON | CirclePointTangentJSON | CircleCircleTangentJSON
    | DimensionLineJSON | ExprTransformJSON | EquationPropositionJSON | MotionJSON;

/**
 * @brief 寸法線の端点・ずらす量・専用ラベル。法線と中心は復元後に再計算する。
 */
export interface DimensionLineJSON extends EntityJSONProperties {
    /**
     * @brief 寸法線のクラス名。
     */
    className: "DimensionLine";
    /**
     * @brief 一つ目の端点。
     */
    pointA: string;
    /**
     * @brief 二つ目の端点。
     */
    pointB: string;
    /**
     * @brief 法線方向へずらす量。
     */
    shift: number;
    /**
     * @brief 専用ラベルのID。
     */
    caption: string;
    /**
     * @brief 寸法線の文字属性。
     */
    text: string;
}

/**
 * @brief 数式変形の結果と選択項。数式は文書全体の参照表へ保存する。
 */
export interface ExprTransformJSON extends EntityJSONProperties {
    /**
     * @brief 数式変形のクラス名。
     */
    className: "ExprTransform";
    /**
     * @brief 変形理由。
     */
    reason: number;
    /**
     * @brief 表示・旧来の主張照合用の数式文字列。
     */
    equation: string;
    /**
     * @brief 結果の数式ノード。
     */
    equationTerm: number;
    /**
     * @brief 選択項のノード参照。別の図形の数式内の項とも共有できる。
     */
    terms: number[];
    /**
     * @brief 変形結果として登録した等角の対象ID。
     */
    equalAngles: string[];
    /**
     * @brief 所有する文字ブロック。
     */
    textBlock: string;
}

/**
 * @brief 数式命題。文字ブロックは所有する場合と、既存の表示を参照する場合がある。
 */
export interface EquationPropositionJSON extends Omit<ShapeEquationJSON, "className"> {
    /**
     * @brief 数式命題のクラス名。
     */
    className: "EquationProposition";
}

/**
 * @brief 一つの属性変更の対象と変更前後の値。
 */
export interface PropertyChangeJSON {
    /**
     * @brief 対象図形のID。
     */
    widget: string;
    /**
     * @brief 属性名。
     */
    propertyName: string;
    /**
     * @brief 変更前の値。
     */
    oldValue: StoredValueJSON;
    /**
     * @brief 変更後の値。
     */
    newValue: StoredValueJSON;
}

/**
 * @brief アニメーションの定義。実行中のタイマーや待機処理は含めない。
 */
export interface MotionJSON extends EntityJSONProperties {
    /**
     * @brief Motionのクラス名。
     */
    className: "Motion";
    /**
     * @brief 順序を保持した属性変更列。
     */
    propertyChanges: PropertyChangeJSON[];
}

/**
 * @brief 図形JSONの文書。ルートID・要素一覧・表示範囲を保持する。
 */
export interface ShapeDocumentJSON {
    /**
     * @brief 数式の共有参照表。数式を含まない文書と旧文書では省略できる。
     */
    math?: MathGraphJSON;
    /**
     * @brief 操作JSONと区別する固定の形式名sakuzu-shapes。
     */
    type: "sakuzu-shapes";
    /**
     * @brief 図形JSON形式の版。現在の対応値は1。
     */
    version: 1;
    /**
     * @brief 作図ビュー直下に置く要素ID。配列の順序も保持する。
     */
    roots: string[];
    /**
     * @brief 各IDにつき一度だけ記録する要素の属性一覧。
     */
    entities: MathEntityJSON[];
    /**
     * @brief 作図座標での表示範囲。DOMや画面寸法は保存しない。
     */
    view: {
        /**
         * @brief maxとは独立に保持する表示範囲の下限。
         */
        min: VectorJSON;
        /**
         * @brief minとは独立に保持する表示範囲の上限。
         */
        max: VectorJSON; };
}
