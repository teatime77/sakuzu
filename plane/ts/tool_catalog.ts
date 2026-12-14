/** 使用するツールと図形クラスの対応。登録処理はbootstrapから呼び出す。 */
import { TT } from "@i18n";
import { AngleEqualityConstraint, LengthEqualityConstraint, ParallelConstraint, PerpendicularConstraint } from "./constraint";
import { AngleEquality } from "./deduction/angle_equality";
import { ExprTransform } from "./deduction/expr_transform";
import { LengthEquality } from "./deduction/length_equality";
import { ParallelDetector } from "./deduction/parallel_detector";
import { Proposition } from "./deduction/proposition";
import { ParallelogramClassifier, RhombusClassifier } from "./deduction/quadrilateral";
import { ShapeEquation } from "./deduction/shape_equation";
import { TriangleCongruence } from "./deduction/triangle_congruence";
import { TriangleDetector } from "./deduction/triangle_detector";
import { TriangleSimilarity } from "./deduction/triangle_similarity";
import { Angle, DimensionLine, LengthSymbol } from "./dimension_symbol";
import { AngleBisector, ArcArcIntersection, CircleCircleTangent, CirclePointTangent, FootOfPerpendicular, LineArcIntersection, LineLineIntersection, Midpoint, Motion, PerpendicularLine } from "./geometry";
import type { MathEntity } from "./json";
import { TextBlock } from "./json";
import { ArcByCircle, ArcByLengthSymbol, ArcByPoint, CircleByPoint, CircleByRadius, Ellipse, LineByPoints, ParallelLine, Point, Polygon } from "./shape";
import { Assumption, Statement } from "./statement";
import type { Builder } from "./tool";
import { AngleBisectorBuilder, AngleBuilder, AngleEqualityBuilder, ArcByPointBuilder, ArcByRadiusBuilder, AssumptionBuilder, CircleByPointBuilder, CircleByRadiusBuilder, CircleCircleTangentBuilder, CirclePointTangentBuilder, DimensionLineBuilder, EllipseBuilder, EqualityConstraintBuilder, ExprTransformBuilder, IntersectionBuilder, LengthEqualityBuilder, LengthSymbolBuilder, LineSegmentBuilder, MidpointBuilder, MotionBuilder, ParallelConstraintBuilder, ParallelDetectorBuilder, ParallelLineBuilder, PerpendicularBuilder, PerpendicularConstraintBuilder, PerpendicularLineBuilder, PointBuilder, PolygonBuilder, PropositionBuilder, QuadrilateralClassifierBuilder, RangeTool, SelectionTool, ShapeEquationBuilder, StatementBuilder, TextBlockBuilder, TriangleCongruenceBuilder, TriangleSimilarityBuilder } from "./tool";
import { setToolList } from "./tool_registry";

const tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][] = [
    [ SelectionTool             , "selection"          , TT("selection")          , [  ] ],
    [ PointBuilder              , "point"              , TT("point")              , [ Point ] ],
    [ MidpointBuilder           , "mid_point"          , TT("mid point")          , [ Midpoint ] ],
    [ IntersectionBuilder       , "intersection"       , TT("intersection")       , [ LineLineIntersection, LineArcIntersection, ArcArcIntersection ] ],
    [ LineSegmentBuilder        , "line_segment"       , TT("line segment")       , [ LineByPoints ] ],
    [ PolygonBuilder            , "polygon"            , TT("polygon")            , [ Polygon ] ],
    [ PerpendicularBuilder      , "perpendicular"      , TT("perpendicular")      , [ FootOfPerpendicular ] ],
    [ PerpendicularLineBuilder  , "perpendicular_line" , TT("perpendicular")      , [ PerpendicularLine ] ],
    [ ParallelLineBuilder       , "parallel_line"      , TT("parallel line")      , [ ParallelLine ] ],
    [ AngleBisectorBuilder      , "angle_bisector"     , TT("angle bisector")     , [ AngleBisector ]],
    [ CircleByPointBuilder      , "circle_by_point"    , TT("circle by point")    , [ CircleByPoint ] ],
    [ CircleByRadiusBuilder     , "circle_by_radius"   , TT("circle by radius")   , [ CircleByRadius ] ],
    [ ArcByPointBuilder         , "arc_by_point"       , TT("arc by point")       , [ ArcByPoint ] ],
    [ ArcByRadiusBuilder        , "arc_by_radius"      , TT("arc by radius")      , [ ArcByLengthSymbol, ArcByCircle ] ],
    [ AngleBuilder              , "angle"              , TT("angle")              , [ Angle ] ],
    [ LengthSymbolBuilder       , "length_symbol"      , TT("length symbol")      , [ LengthSymbol ] ],
    [ TriangleCongruenceBuilder , "triangle_congruence", TT("triangle congruence"), [ TriangleCongruence ] ],
    [ TriangleSimilarityBuilder , "triangle_similarity", TT("triangle similarity"), [ TriangleSimilarity ] ],
    [ LengthEqualityBuilder     , "equal_length"       , TT("equal length")       , [ LengthEquality ] ],
    [ AngleEqualityBuilder      , "equal_angle"        , TT("equal angle")        , [ AngleEquality ] ],
    [ ParallelDetectorBuilder   , "parallel_detector"  , TT("parallel detector")  , [ ParallelDetector ] ],
    [ EqualityConstraintBuilder , "equality_constraint", TT("equality constraint"), [ LengthEqualityConstraint, AngleEqualityConstraint ] ],
    [ AssumptionBuilder         , "assumption"         , TT("assumption")         , [ Assumption ] ],
    [ ParallelConstraintBuilder , "parallel_constraint", TT("parallel constraint"), [ ParallelConstraint ]],
    [ PerpendicularConstraintBuilder , "perpendicular_constraint" , TT("perpendicular constraint"), [ PerpendicularConstraint ]],
    [ QuadrilateralClassifierBuilder, "quadrilateral_classifier", TT("quadrilateral classifier"), [ ParallelogramClassifier, RhombusClassifier, TriangleDetector ]],
    [ ShapeEquationBuilder      , "shape_equation"     , TT("shape equation")     , [ ShapeEquation ] ],
    [ ExprTransformBuilder      , "expr_transform"     , TT("expression transformation"), [ ExprTransform ] ],
    [ PropositionBuilder        , "proposition"        , TT("proposition")        , [ Proposition ] ],
    [ TextBlockBuilder          , "text"               , TT("text")               , [ TextBlock ] ],
];

const edit_tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][] = [
    [ RangeTool                 , "range"              , TT("range")              , [  ] ],
    [ EllipseBuilder            , "ellipse"            , TT("ellipse")            , [ Ellipse ] ],
    [ CirclePointTangentBuilder , "tangent_point"      , TT("tangent point")      , [ CirclePointTangent ] ],
    [ CircleCircleTangentBuilder, "tangent_circles"    , TT("tangent circles")    , [ CircleCircleTangent ] ],
    [ DimensionLineBuilder      , "dimension_line"     , TT("dimension line")     , [ DimensionLine ] ],
    [ StatementBuilder          , "statement"          , TT("statement")          , [ Statement ] ],
    [ MotionBuilder             , "animation"          , TT("animation")          , [ Motion ] ],
];

/** ツール一覧の登録は、画面を生成する前に一度行う。 */
export function initializeToolCatalog(): void {
    setToolList(tool_list, edit_tool_list);
}
