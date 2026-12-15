/** 描画と図形間の参照を保存する形式。Env・DOM・操作履歴は含めない。 */
export interface VectorJSON { x: number; y: number; }

export interface EntityJSONProperties {
    id: string;
    order?: number;
    visible?: boolean;
    name?: string;
    color?: string;
    lineWidth?: number;
    caption?: string;
}

interface PointProperties extends EntityJSONProperties {
    position: VectorJSON;
    bound?: string;
}
export interface PointJSON extends PointProperties { className: "Point"; }
export interface MidpointJSON extends PointProperties { className: "Midpoint"; pointA: string; pointB: string; }
export interface LineLineIntersectionJSON extends PointProperties { className: "LineLineIntersection"; lineA: string; lineB: string; }
export interface LineByPointsJSON extends EntityJSONProperties { className: "LineByPoints"; lineKind: number; pointA: string; pointB: string; }
export interface RelatedLineJSON extends EntityJSONProperties { className: "ParallelLine" | "PerpendicularLine"; lineKind: number; pointA: string; line: string; }
export interface FootJSON extends EntityJSONProperties { className: "FootOfPerpendicular"; lineKind: number; pointA: string; line: string; foot: string; }
export interface CircleByPointJSON extends EntityJSONProperties { className: "CircleByPoint"; center: string; point: string; }
export interface CircleByRadiusJSON extends EntityJSONProperties { className: "CircleByRadius"; center: string; lengthSymbol: string; }
export interface EllipseJSON extends EntityJSONProperties { className: "Ellipse"; center: string; xPoint: string; radiusY: number; }
export interface ArcByPointJSON extends EntityJSONProperties { className: "ArcByPoint"; center: string; pointA: string; pointB: string; }
interface ArcByRadiusProperties extends EntityJSONProperties {
    center: string;
    pointA: string;
    pointB: string;
    startAngle: number;
    endAngle: number;
}
export interface ArcByCircleJSON extends ArcByRadiusProperties { className: "ArcByCircle"; circle: string; }
export interface ArcByLengthSymbolJSON extends ArcByRadiusProperties { className: "ArcByLengthSymbol"; lengthSymbol: string; }
export interface PolygonJSON extends EntityJSONProperties { className: "Polygon" | "Triangle" | "Quadrilateral"; points: string[]; lines: string[]; }
export interface AngleJSON extends EntityJSONProperties { className: "Angle"; lineA: string; directionA: number; lineB: string; directionB: number; intersection: string; angleMark: number; outerAngle: boolean; }
export interface BisectorJSON extends EntityJSONProperties { className: "AngleBisector"; lineKind: number; pointA: string; lineA: string; directionA: number; lineB: string; directionB: number; }
export interface LengthSymbolJSON extends EntityJSONProperties { className: "LengthSymbol"; pointA: string; pointB: string; lengthKind: number; }
export interface LineArcIntersectionJSON extends EntityJSONProperties { className: "LineArcIntersection"; line: string; arc: string; pointA: string; pointB: string; }
export interface ArcArcIntersectionJSON extends EntityJSONProperties { className: "ArcArcIntersection"; arc1: string; arc2: string; pointA: string; pointB: string; }
export interface LengthConstraintJSON extends EntityJSONProperties { className: "LengthEqualityConstraint"; lengthSymbolA: string; lengthSymbolB: string; }
export interface AngleConstraintJSON extends EntityJSONProperties { className: "AngleEqualityConstraint"; shapes: string[]; textBlock?: string; }
export interface LineConstraintJSON extends EntityJSONProperties { className: "ParallelConstraint" | "PerpendicularConstraint"; lineA: string; lineB: string; }
export type StatementJSONClass = "Statement" | "LengthEquality" | "AngleEquality" | "TriangleCongruence" | "TriangleSimilarity" | "ParallelDetector" | "TriangleDetector" | "ParallelogramClassifier" | "RhombusClassifier";
export interface StatementJSON extends EntityJSONProperties {
    className: StatementJSONClass;
    reason: number;
    shapes: string[];
    auxiliaryShapes: string[];
    mathText?: string;
    shapeClass?: number;
}
export interface AssumptionJSON extends EntityJSONProperties {
    className: "Assumption";
    equation: string;
    textBlock: string;
}
export interface ShapeEquationJSON extends Omit<StatementJSON, "className" | "shapeClass"> {
    className: "ShapeEquation";
    equation: string;
    textBlock: string;
}
export interface TextBlockJSON extends EntityJSONProperties {
    className: "TextBlock";
    text: string;
    isTex: boolean;
    offset: VectorJSON;
    parent?: string;
    position: VectorJSON;
    rotation?: number;
}

export type MathEntityJSON = PointJSON | MidpointJSON | LineLineIntersectionJSON | LineByPointsJSON | RelatedLineJSON | FootJSON
    | CircleByPointJSON | CircleByRadiusJSON | EllipseJSON | ArcByPointJSON | ArcByCircleJSON | ArcByLengthSymbolJSON | PolygonJSON | AngleJSON | BisectorJSON | LengthSymbolJSON
    | LineArcIntersectionJSON | ArcArcIntersectionJSON | LengthConstraintJSON | AngleConstraintJSON | LineConstraintJSON | StatementJSON
    | AssumptionJSON | ShapeEquationJSON | TextBlockJSON;

export interface ShapeDocumentJSON {
    type: "sakuzu-shapes";
    version: 1;
    roots: string[];
    entities: MathEntityJSON[];
    view: { min: VectorJSON; max: VectorJSON; };
}
