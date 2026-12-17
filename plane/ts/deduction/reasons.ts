/**
 * @file plane/ts/deduction/reasons.ts
 * @brief 推論理由の説明・画像・教材への対応と使用記録。
 */
import { MyError, TT } from "@i18n";
import { AngleEqualityReason, ExprTransformReason, IsoscelesTriangleReason, LengthEqualityReason, ParallelogramReason, ParallelReason, PropositionReason, RhombusReason, ShapeEquationReason, ShapeType, TriangleCongruenceReason, TriangleQuadrilateralClass, TriangleSimilarityReason } from "../enums";

/**
 * @brief 理由番号と現在言語の読み上げ説明を対応付ける。
 * @return 対象のキーと値を組み合わせた対応表。
 */
function makeReasonMsgMap(){
    return new Map<number, string>([
        [ TriangleCongruenceReason.side_side_side, TT("Since three pairs of sides of two triangles are equal,")],
        [ TriangleCongruenceReason.side_angle_side, TT("Since two pairs of sides of two triangles are equal, and the included angles are equal,")],
        [ TriangleCongruenceReason.angle_side_angle, TT("Since two pairs of angles of two triangles are equal, and the included sides are equal,")],

        [ ShapeEquationReason.sum_of_angles_is_pi, TT("Since the sum of the angles is π,")],
        [ ShapeEquationReason.sum_of_angles_is_equal, TT("Since the sum of the angles is equal,")],
        [ ShapeEquationReason.sum_of_lengths_is_equal, TT("Since the sum of the lengths is equal,")],
        [ ShapeEquationReason.sum_of_interior_angles_of_triangle_is_pi, TT("Since the sum of the interior angles of a triangle is π,")],
        [ ShapeEquationReason.sum_of_interior_angles_of_quadrilateral_is_2pi, TT("Since the sum of the interior angles of a quadrilateral is 2 π,")],
        [ ShapeEquationReason.exterior_angle_theorem, TT("Since the exterior angle of a triangle equals the sum of two remote interior angles,")],

        [ LengthEqualityReason.radii_equal, TT("Since the two circles have the same radius,")],
        [ LengthEqualityReason.common_circle, TT("Since two length symbols are the radii of the same circle,")],
        [ LengthEqualityReason.parallel_lines_distance, TT("Since the distance between two parallel lines is constant,")],
        [ LengthEqualityReason.not_used, TT("Since the two circles have the same radius,")],
        [ LengthEqualityReason.congruent_triangles, TT("Since the two triangles are congruent,")],
        [ LengthEqualityReason.parallelogram_opposite_sides, TT("Since the opposite sides of a parallelogram are equal in length,")],
        [ LengthEqualityReason.parallelogram_diagonal_bisection, TT("Since the diagonals of a parallelogram intersect at the midpoint,")],
        [ LengthEqualityReason.equivalence_class, TT("Since these two length symbols are equal to another length symbol,")],
        [ LengthEqualityReason.midpoint, TT("Since the midpoint bisects the line segment,")],

        [ AngleEqualityReason.vertical_angles, TT("Since vertical angles are equal,")],
        [ AngleEqualityReason.parallel_line_angles, TT("Since the corresponding angles of parallel lines are equal,")],
        [ AngleEqualityReason.angle_bisector, TT("Since these angles are formed by the angle bisectors,")],
        [ AngleEqualityReason.congruent_triangles, TT("Since the two triangles are congruent,")],
        [ AngleEqualityReason.parallelogram_opposite_angles, TT("Since the diagonals of a parallelogram are congruent,")],
        [ AngleEqualityReason.similar_triangles, TT("Since the two triangles are similar,") ],
        [ AngleEqualityReason.isosceles_triangle_base_angles, TT("Since the base angles of an isosceles triangle are equal,")],

        [ ParallelogramReason.each_opposite_sides_are_equal, TT("Since each opposite sides are equal,")],
        [ ParallelogramReason.each_opposite_sides_are_parallel, TT("Since each opposite sides are parallel,")],
        [ ParallelogramReason.each_opposite_angles_are_equal, TT("Since each opposite angles are equal,")],
        [ ParallelogramReason.one_opposite_sides_are_parallel_and_equal, TT("Since one opposite sides are parallel and equal,")],
        [ ParallelogramReason.each_diagonal_bisections, TT("Since the diagonals intersect at their midpoints,")],

        [ RhombusReason.all_sides_are_equal, TT("Since all four sides are equal in length,")],

        [ IsoscelesTriangleReason.two_sides_are_equal, TT("Since two sides are equal in length,")],

        [ ParallelReason.parallelogram, TT("Since the opposite sides of a parallelogram are parallel,") ],
        [ ParallelReason.corresponding_angles_or_alternate_angles_are_equal, TT("Since corresponding angles or alternate angles are equal,")],
        [ ParallelReason.supplementary_angles, TT("Since the sum of the two interior angles on the same side is π,")],

        [ TriangleSimilarityReason.two_equal_angle_pairs, TT("Since both pairs of angles in two triangles are equal,")],

        [ ExprTransformReason.transposition, TT("Transpose the term.") ],
        [ ExprTransformReason.equality, TT("From the above equations,") ],
        [ ExprTransformReason.add_equation, TT("Add two equations together.") ],
        [ ExprTransformReason.substitution, TT("Substitute the term.") ],
        [ ExprTransformReason.dividing_equation, TT("Dividing an equation by the same term.") ],
        [ ExprTransformReason.arg_shift, TT("Shift the argument.")],

        [0 , TT("no reason")],
    ]);
}

/**
 * @brief 理由番号から読み上げ説明を引く遅延初期化の表。
 */
let reasonMsgMap : Map<number, string> | undefined;

/**
 * @brief 理由番号の説明を返す。説明が定義されていなければ例外を送出する。
 * @param reason 成立根拠を表す理由番号。
 * @return 理由番号の説明。
 */
export function reasonMsg(reason : number) : string {
    if(reasonMsgMap == undefined){
        reasonMsgMap = makeReasonMsgMap();
    }

    const text = reasonMsgMap.get(reason);
    if(text != undefined){
        return text;
    }

    throw new MyError();
}

/**
 * @brief 推論理由から関連教材のIDへの対応。証明済み状態は表さない。
 */
export const reasonToDoc = new Map<number, number>([
    [ ShapeEquationReason.sum_of_interior_angles_of_triangle_is_pi, 18 ],
    [ ShapeEquationReason.sum_of_interior_angles_of_quadrilateral_is_2pi, 21 ],
    [ ShapeEquationReason.sum_of_interior_angles_of_quadrilateral_is_2pi, 23 ],

    [ AngleEqualityReason.vertical_angles, 17 ],
    [ AngleEqualityReason.parallelogram_opposite_angles, 10 ],
    [ AngleEqualityReason.angle_bisector, 2 ],
    [ AngleEqualityReason.isosceles_triangle_base_angles, 3 ],

    [ LengthEqualityReason.parallel_lines_distance, 16 ],
    [ LengthEqualityReason.parallelogram_opposite_sides, 10 ],
    [ LengthEqualityReason.parallelogram_diagonal_bisection, 11 ],

    [ ParallelogramReason.each_opposite_sides_are_equal, 1],
    [ ParallelogramReason.each_opposite_angles_are_equal, 22],
    [ ParallelogramReason.one_opposite_sides_are_parallel_and_equal, 12],
    [ ParallelogramReason.each_diagonal_bisections, 9],
]);

/**
 * @brief 操作・理由の番号からボタン画像の名前への対応。
 */
export const enumToImgName = new Map<number, string>([
    [ TriangleCongruenceReason.side_side_side, "side_side_side" ],
    [ TriangleCongruenceReason.side_angle_side, "side_angle_side" ],
    [ TriangleCongruenceReason.angle_side_angle, "angle_side_angle" ],

    [ ShapeEquationReason.sum_of_angles_is_pi, "sum_of_angles_is_pi" ],
    [ ShapeEquationReason.sum_of_angles_is_equal, "sum_of_angles_is_equal" ],
    [ ShapeEquationReason.sum_of_lengths_is_equal, "sum_of_lengths_is_equal" ],
    [ ShapeEquationReason.sum_of_interior_angles_of_triangle_is_pi, "sum_of_interior_angles_of_triangle_is_pi" ],
    [ ShapeEquationReason.sum_of_interior_angles_of_quadrilateral_is_2pi, "sum_of_interior_angles_of_quadrilateral_is_2pi" ],
    [ ShapeEquationReason.exterior_angle_theorem, "exterior_angle_theorem" ],

    [ LengthEqualityReason.radii_equal, "radii_equal" ],
    [ LengthEqualityReason.common_circle, "common_circle" ],
    [ LengthEqualityReason.parallel_lines_distance, "parallel_lines_distance" ],
    [ LengthEqualityReason.congruent_triangles, "triangle_congruence" ],
    [ LengthEqualityReason.parallelogram_opposite_sides, "each_opposite_sides_are_equal" ],
    [ LengthEqualityReason.parallelogram_diagonal_bisection, "each_diagonal_bisections" ],
    [ LengthEqualityReason.equivalence_class, "equivalence_class" ],
    [ LengthEqualityReason.midpoint, "midpoint" ],

    [ ExprTransformReason.transposition, "transposition" ],
    [ ExprTransformReason.equality, "equality" ],
    [ ExprTransformReason.add_equation, "add_equation" ],
    [ ExprTransformReason.substitution, "substitution" ],
    [ ExprTransformReason.dividing_equation, "dividing_equation" ],
    [ ExprTransformReason.arg_shift, "arg_shift" ],

    [ AngleEqualityReason.vertical_angles, "vertical_angles" ],
    [ AngleEqualityReason.parallel_line_angles, "parallel_line_angles" ],
    [ AngleEqualityReason.angle_bisector, "angle_bisector" ],
    [ AngleEqualityReason.congruent_triangles, "triangle_congruence" ],
    [ AngleEqualityReason.parallelogram_opposite_angles, "each_opposite_angles_are_equal" ],
    [ AngleEqualityReason.similar_triangles, "triangle_similarity" ],
    [ AngleEqualityReason.isosceles_triangle_base_angles, "isosceles_triangle_base_angles" ],

    [ TriangleQuadrilateralClass.trapezoid, "" ],
    [ TriangleQuadrilateralClass.parallelogram, "quadrilateral_classifier" ],
    [ TriangleQuadrilateralClass.rhombus, "all_sides_are_equal" ],

    [ ParallelogramReason.each_opposite_sides_are_equal, "each_opposite_sides_are_equal" ],
    [ ParallelogramReason.each_opposite_sides_are_parallel, "each_opposite_sides_are_parallel" ],
    [ ParallelogramReason.each_opposite_angles_are_equal, "each_opposite_angles_are_equal" ],
    [ ParallelogramReason.one_opposite_sides_are_parallel_and_equal, "one_opposite_sides_are_parallel_and_equal" ],
    [ ParallelogramReason.each_diagonal_bisections, "each_diagonal_bisections" ],

    [ RhombusReason.all_sides_are_equal, "all_sides_are_equal" ],

    [ IsoscelesTriangleReason.two_sides_are_equal, "isosceles_triangle" ],

    [ ParallelReason.parallelogram, "quadrilateral_classifier" ],
    [ ParallelReason.corresponding_angles_or_alternate_angles_are_equal, "parallel_line_angles" ],
    [ ParallelReason.supplementary_angles, "parallel_by_supplementary_angles" ],

    [ TriangleSimilarityReason.two_equal_angle_pairs, "two_equal_angle_pairs" ],

    [ ShapeType.parallelogram, "quadrilateral_classifier" ],
    [ ShapeType.rhombus, "all_sides_are_equal" ],
    [ ShapeType.isosceles_triangle, "isosceles_triangle"],

    [ PropositionReason.angle_equality, "equal_angle" ],
    [ PropositionReason.length_equality, "equal_length" ],
    [ PropositionReason.equation, "expr_transform" ],
]);
