/**
 * 描画と図形間の参照を保存する型定義。実際の検証・復元はshape_storage.tsが行う。
 */
import type { TheoremEvidenceJSON } from "./theorem/theorem_application";
import type { MathGraphJSON } from "./math_storage";
import type { StoredValueJSON } from "./value_storage";
/**
 * 描画と図形間の参照を保存する形式。Env・DOM・操作履歴は含めない。
 */
export interface VectorJSON {
    /**
     * 横方向の座標成分。
     */
    x: number;
    /**
     * 縦方向の座標成分。
     */
    y: number; }

/**
 * 図形JSONで共有するID・表示・名前などの基本属性。
 */
export interface EntityJSONProperties {
    /**
     * 参照や識別に用いるID。
     */
    id: string;
    /**
     * 図形の依存順序を表す番号。
     */
    order?: number;
    /**
     * 画面に表示するかどうか。
     */
    visible?: boolean;
    /**
     * 対象を識別・表示する名前。
     */
    name?: string;
    /**
     * 描画に用いる色。
     */
    color?: string;
    /**
     * 描画する線の太さ。
     */
    lineWidth?: number;
    /**
     * 図形に添える名前・説明の表示。
     */
    caption?: string;
    /**
     * 読み上げを省略する設定。
     */
    mute?: boolean;
    /**
     * 説明表示の待ち時間の倍率。
     */
    interval?: number;
    /**
     * 文書のmath.terms内にある数式の参照番号。旧文書では未指定。
     */
    equationTerm?: number;
}

/**
 * 点の位置と、移動先を制限する図形IDの共通属性。
 */
interface PointProperties extends EntityJSONProperties {
    /**
     * 対象の位置。
     */
    position: VectorJSON;
    /**
     * 点の移動先を制限する直線または円弧。
     */
    bound?: string;
}
/**
 * 位置を持つ点を保存するJSON属性。
 */
export interface PointJSON extends PointProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "Point"; }
/**
 * 二点の中間位置から計算する中点を保存するJSON属性。
 */
export interface MidpointJSON extends PointProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "Midpoint";
    /**
     * 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * 定義に用いる二つ目の点。
     */
    pointB: string; }
/**
 * 二直線の交点として定まる点を保存するJSON属性。
 */
export interface LineLineIntersectionJSON extends PointProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "LineLineIntersection";
    /**
     * 定義に用いる一つ目の直線。
     */
    lineA: string;
    /**
     * 定義に用いる二つ目の直線。
     */
    lineB: string; }
/**
 * 二点で定まる直線・半直線・線分を保存するJSON属性。
 */
export interface LineByPointsJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "LineByPoints";
    /**
     * 直線・半直線・線分を区別する種類。
     */
    lineKind: number;
    /**
     * 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * 定義に用いる二つ目の点。
     */
    pointB: string; }
/**
 * 参照直線に平行または垂直な直線のJSON属性。
 */
export interface RelatedLineJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "ParallelLine" | "PerpendicularLine";
    /**
     * 直線・半直線・線分を区別する種類。
     */
    lineKind: number;
    /**
     * 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * 定義の参照元となる直線。
     */
    line: string; }
/**
 * 垂線の基準点・参照直線・足のIDを持つJSON属性。
 */
export interface FootJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "FootOfPerpendicular";
    /**
     * 直線・半直線・線分を区別する種類。
     */
    lineKind: number;
    /**
     * 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * 定義の参照元となる直線。
     */
    line: string;
    /**
     * 直線へ下ろした垂線の足。
     */
    foot: string; }
/**
 * 中心点と円周上の点で定まる円を保存するJSON属性。
 */
export interface CircleByPointJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "CircleByPoint";
    /**
     * 円・円弧・楕円の中心点。
     */
    center: string;
    /**
     * 定義または操作の対象となる点。
     */
    point: string; }
/**
 * 中心点と寸法記号の長さで定まる円を保存するJSON属性。
 */
export interface CircleByRadiusJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "CircleByRadius";
    /**
     * 円・円弧・楕円の中心点。
     */
    center: string;
    /**
     * 半径や長さの参照元となる寸法記号。
     */
    lengthSymbol: string; }
/**
 * 中心・横軸を定める点・縦半径で定まる楕円を保存するJSON属性。
 */
export interface EllipseJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "Ellipse";
    /**
     * 円・円弧・楕円の中心点。
     */
    center: string;
    /**
     * 楕円の横軸を定める点。
     */
    xPoint: string;
    /**
     * 楕円の縦軸方向の半径。
     */
    radiusY: number; }
/**
 * 中心と二つの端点で定まる円弧を保存するJSON属性。
 */
export interface ArcByPointJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "ArcByPoint";
    /**
     * 円・円弧・楕円の中心点。
     */
    center: string;
    /**
     * 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * 定義に用いる二つ目の点。
     */
    pointB: string; }
/**
 * 半径を他要素から得る円弧の中心・端点・角度の共通属性。
 */
interface ArcByRadiusProperties extends EntityJSONProperties {
    /**
     * 円・円弧・楕円の中心点。
     */
    center: string;
    /**
     * 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * 定義に用いる二つ目の点。
     */
    pointB: string;
    /**
     * 円弧の開始角。単位はラジアン。
     */
    startAngle: number;
    /**
     * 円弧の終了角。単位はラジアン。
     */
    endAngle: number;
}
/**
 * 参照円と同じ半径を持つ円弧を保存するJSON属性。
 */
export interface ArcByCircleJSON extends ArcByRadiusProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "ArcByCircle";
    /**
     * 定義の参照元となる円。
     */
    circle: string; }
/**
 * 寸法記号の長さを半径とする円弧を保存するJSON属性。
 */
export interface ArcByLengthSymbolJSON extends ArcByRadiusProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "ArcByLengthSymbol";
    /**
     * 半径や長さの参照元となる寸法記号。
     */
    lengthSymbol: string; }
/**
 * 頂点と辺の直線で定まる多角形を保存するJSON属性。
 */
export interface PolygonJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "Polygon" | "Triangle" | "Quadrilateral";
    /**
     * 図形を構成する点の並び。
     */
    points: string[];
    /**
     * 図形を構成する直線の並び。
     */
    lines: string[]; }
/**
 * 二直線の向きと交点で定まる角の表示記号を保存するJSON属性。
 */
export interface AngleJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "Angle";
    /**
     * 定義に用いる一つ目の直線。
     */
    lineA: string;
    /**
     * 一つ目の直線について選択した向き。
     */
    directionA: number;
    /**
     * 定義に用いる二つ目の直線。
     */
    lineB: string;
    /**
     * 二つ目の直線について選択した向き。
     */
    directionB: number;
    /**
     * 角の頂点となる交点のID。
     */
    intersection: string;
    /**
     * 等角の区別に用いる表示記号番号。
     */
    angleMark: number;
    /**
     * 外角を表示するかどうか。
     */
    outerAngle: boolean; }
/**
 * 二直線の向きと通過点を持つ角の二等分線のJSON属性。
 */
export interface BisectorJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "AngleBisector";
    /**
     * 直線・半直線・線分を区別する種類。
     */
    lineKind: number;
    /**
     * 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * 定義に用いる一つ目の直線。
     */
    lineA: string;
    /**
     * 一つ目の直線について選択した向き。
     */
    directionA: number;
    /**
     * 定義に用いる二つ目の直線。
     */
    lineB: string;
    /**
     * 二つ目の直線について選択した向き。
     */
    directionB: number; }
/**
 * 二点間の長さと等長の表示記号を結び付ける図形を保存するJSON属性。
 */
export interface LengthSymbolJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "LengthSymbol";
    /**
     * 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * 定義に用いる二つ目の点。
     */
    pointB: string;
    /**
     * 寸法記号の表示種類。
     */
    lengthKind: number; }
/**
 * 直線と円弧の交点を保持する構成要素を保存するJSON属性。
 */
export interface LineArcIntersectionJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "LineArcIntersection";
    /**
     * 定義の参照元となる直線。
     */
    line: string;
    /**
     * 交点計算に用いる円または円弧。
     */
    arc: string;
    /**
     * 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * 定義に用いる二つ目の点。
     */
    pointB: string; }
/**
 * 二つの円弧の交点を保持する構成要素を保存するJSON属性。
 */
export interface ArcArcIntersectionJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "ArcArcIntersection";
    /**
     * 交点計算に用いる一つ目の円弧。
     */
    arc1: string;
    /**
     * 交点計算に用いる二つ目の円弧。
     */
    arc2: string;
    /**
     * 定義に用いる一つ目の点。
     */
    pointA: string;
    /**
     * 定義に用いる二つ目の点。
     */
    pointB: string; }
/**
 * 二つの寸法記号IDを持つ等長拘束のJSON属性。
 */
export interface LengthConstraintJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "LengthEqualityConstraint";
    /**
     * 一つ目の寸法記号。
     */
    lengthSymbolA: string;
    /**
     * 二つ目の寸法記号。
     */
    lengthSymbolB: string; }
/**
 * 対象図形IDと文字ブロックIDを持つ等角拘束のJSON属性。
 */
export interface AngleConstraintJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "AngleEqualityConstraint";
    /**
     * 処理・関係の対象となる図形の並び。
     */
    shapes: string[];
    /**
     * 説明や数式を表示する文字ブロック。
     */
    textBlock?: string; }
/**
 * 二つの直線IDを持つ平行・垂直拘束のJSON属性。
 */
export interface LineConstraintJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "ParallelConstraint" | "PerpendicularConstraint";
    /**
     * 定義に用いる一つ目の直線。
     */
    lineA: string;
    /**
     * 定義に用いる二つ目の直線。
     */
    lineB: string; }
/**
 * 図形JSONへ保存できる命題クラス名の一覧。
 */
export type StatementJSONClass = "Statement" | "LengthEquality" | "AngleEquality" | "TriangleCongruence" | "TriangleSimilarity" | "ParallelDetector" | "TriangleDetector" | "ParallelogramClassifier" | "RhombusClassifier" | "ShapeProposition";
/**
 * 理由・選択図形・補助図形で関係を述べる命題を保存するJSON属性。
 */
export interface StatementJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: StatementJSONClass;
    /**
     * 成立根拠を表す理由番号。
     */
    reason: number;
    /**
     * 処理・関係の対象となる図形の並び。
     */
    shapes: string[];
    /**
     * 理由や補助条件を示す図形の並び。
     */
    auxiliaryShapes: string[];
    /**
     * 関係を説明する数式文字列。
     */
    mathText?: string;
    /**
     * 判定した図形の種類。
     */
    shapeClass?: number;
    /**
     * 保存済み定理による導出の場合の名前・主張・図形対応。
     */
    theorem?: TheoremEvidenceJSON;
}
/**
 * 証明の前提として入力した数式と、その文字表示を保存するJSON属性。
 */
export interface AssumptionJSON extends EntityJSONProperties {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "Assumption";
    /**
     * 対象の関係を表す数式。
     */
    equation: string;
    /**
     * 説明や数式を表示する文字ブロック。
     */
    textBlock: string;
}
/**
 * 選択した図形と理由から導いた等式と、その文字表示を保存するJSON属性。
 */
export interface ShapeEquationJSON extends Omit<StatementJSON, "className" | "shapeClass"> {
    /**
     * 対象の種類を表すクラス名。
     */
    className: "ShapeEquation";
    /**
     * 対象の関係を表す数式。
     */
    equation: string;
    /**
     * 説明や数式を表示する文字ブロック。
     */
    textBlock: string;
}
/**
 * 数式または文字列をDOM上へ表示する数学的要素を保存するJSON属性。
 */
export interface TextBlockJSON extends EntityJSONProperties {
    /**
     * 数式から表示を再生成するか。falseなら個別編集した文字をそのまま復元する。
     */
    equationDisplay?: boolean;
    /**
     * 対象の種類を表すクラス名。
     */
    className: "TextBlock";
    /**
     * 表示または処理の対象となる文字列。
     */
    text: string;
    /**
     * 文字列をTeXとして描画するかどうか。
     */
    isTex: boolean;
    /**
     * 基準位置からの相対変位。
     */
    offset: VectorJSON;
    /**
     * この対象を含む親への参照。
     */
    parent?: string;
    /**
     * 対象の位置。
     */
    position: VectorJSON;
    /**
     * 文字や表示の回転角。
     */
    rotation?: number;
}

/**
 * 円外の点から円へ引く接線。接点表示用の点と線の端点は別IDのまま保存する。
 */
export interface CirclePointTangentJSON extends EntityJSONProperties {
    /**
     * 点と円の接線を識別するクラス名。
     */
    className: "CirclePointTangent";
    /**
     * 接線を求める円のID。
     */
    circle: string;
    /**
     * 円外の入力点のID。
     */
    point: string;
    /**
     * 二つの接点表示用の点。配列順を接線と対応させる。
     */
    tangentPoints: string[];
    /**
     * 二本の接線のID。各線の端点はLineByPoints側へ保存する。
     */
    lines: string[];
}

/**
 * 二円の共通外接線。相似中心と二本の接線を参照で保持する。
 */
export interface CircleCircleTangentJSON extends EntityJSONProperties {
    /**
     * 二円の接線を識別するクラス名。
     */
    className: "CircleCircleTangent";
    /**
     * 一つ目の円のID。
     */
    circle1: string;
    /**
     * 二つ目の円のID。
     */
    circle2: string;
    /**
     * 相似中心の点のID。名前とラベルは点側へ保存する。
     */
    point: string;
    /**
     * 二本の接線のID。配列順と各線の端点のIDを維持する。
     */
    lines: string[];
}

/**
 * 保存に対応する図形・命題・文字ブロックのJSON型の共用体。
 */
export type MathEntityJSON = PointJSON | MidpointJSON | LineLineIntersectionJSON | LineByPointsJSON | RelatedLineJSON | FootJSON
    | CircleByPointJSON | CircleByRadiusJSON | EllipseJSON | ArcByPointJSON | ArcByCircleJSON | ArcByLengthSymbolJSON | PolygonJSON | AngleJSON | BisectorJSON | LengthSymbolJSON
    | LineArcIntersectionJSON | ArcArcIntersectionJSON | LengthConstraintJSON | AngleConstraintJSON | LineConstraintJSON | StatementJSON
    | AssumptionJSON | ShapeEquationJSON | TextBlockJSON | CirclePointTangentJSON | CircleCircleTangentJSON
    | DimensionLineJSON | ExprTransformJSON | EquationPropositionJSON | MotionJSON;

/**
 * 寸法線の端点・ずらす量・専用ラベル。法線と中心は復元後に再計算する。
 */
export interface DimensionLineJSON extends EntityJSONProperties {
    /**
     * 寸法線のクラス名。
     */
    className: "DimensionLine";
    /**
     * 一つ目の端点。
     */
    pointA: string;
    /**
     * 二つ目の端点。
     */
    pointB: string;
    /**
     * 法線方向へずらす量。
     */
    shift: number;
    /**
     * 専用ラベルのID。
     */
    caption: string;
    /**
     * 寸法線の文字属性。
     */
    text: string;
}

/**
 * 数式変形の結果と選択項。数式は文書全体の参照表へ保存する。
 */
export interface ExprTransformJSON extends EntityJSONProperties {
    /**
     * 数式変形のクラス名。
     */
    className: "ExprTransform";
    /**
     * 変形理由。
     */
    reason: number;
    /**
     * 表示・旧来の主張照合用の数式文字列。
     */
    equation: string;
    /**
     * 結果の数式ノード。
     */
    equationTerm: number;
    /**
     * 選択項のノード参照。別の図形の数式内の項とも共有できる。
     */
    terms: number[];
    /**
     * 変形結果として登録した等角の対象ID。
     */
    equalAngles: string[];
    /**
     * 所有する文字ブロック。
     */
    textBlock: string;
}

/**
 * 数式命題。文字ブロックは所有する場合と、既存の表示を参照する場合がある。
 */
export interface EquationPropositionJSON extends Omit<ShapeEquationJSON, "className"> {
    /**
     * 数式命題のクラス名。
     */
    className: "EquationProposition";
}

/**
 * 一つの属性変更の対象と変更前後の値。
 */
export interface PropertyChangeJSON {
    /**
     * 対象図形のID。
     */
    widget: string;
    /**
     * 属性名。
     */
    propertyName: string;
    /**
     * 変更前の値。
     */
    oldValue: StoredValueJSON;
    /**
     * 変更後の値。
     */
    newValue: StoredValueJSON;
}

/**
 * アニメーションの定義。実行中のタイマーや待機処理は含めない。
 */
export interface MotionJSON extends EntityJSONProperties {
    /**
     * Motionのクラス名。
     */
    className: "Motion";
    /**
     * 順序を保持した属性変更列。
     */
    propertyChanges: PropertyChangeJSON[];
}

/**
 * 図形JSONの文書。ルートID・要素一覧・表示範囲を保持する。
 */
export interface ShapeDocumentJSON {
    /**
     * 数式の共有参照表。数式を含まない文書と旧文書では省略できる。
     */
    math?: MathGraphJSON;
    /**
     * 操作JSONと区別する固定の形式名sakuzu-shapes。
     */
    type: "sakuzu-shapes";
    /**
     * 図形JSON形式の版。現在の対応値は1。
     */
    version: 1;
    /**
     * 作図ビュー直下に置く要素ID。配列の順序も保持する。
     */
    roots: string[];
    /**
     * 各IDにつき一度だけ記録する要素の属性一覧。
     */
    entities: MathEntityJSON[];
    /**
     * 作図座標での表示範囲。DOMや画面寸法は保存しない。
     */
    view: {
        /**
         * maxとは独立に保持する表示範囲の下限。
         */
        min: VectorJSON;
        /**
         * minとは独立に保持する表示範囲の上限。
         */
        max: VectorJSON; };
}
