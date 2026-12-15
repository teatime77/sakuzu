/**
 * 図形・選択・推論理由の番号定義。操作記録や保存済みデータでも使う。
 */

/**
 * 通常・依存元・操作対象を区別する図形の強調モード。
 */
export enum ShapeMode {
    /**
     * 通常表示。
     */
    none,
    /**
     * 依存元として強調する。
     */
    depend,
    /**
     * 一つ目の依存元として強調する。
     */
    depend1,
    /**
     * 二つ目の依存元として強調する。
     */
    depend2,
    /**
     * 操作対象として強調する。
     */
    target,
    /**
     * 一つ目の対象として強調する。
     */
    target1,
    /**
     * 二つ目の対象として強調する。
     */
    target2,
}

/**
 * 直線・正半直線・逆半直線・線分を区別する保存済みの種類番号。
 */
export enum LineKind {
    /**
     * 両方向へ延びる直線。
     */
    line = 0,
    /**
     * 基準点から正方向へ延びる半直線。
     */
    ray  = 1,
    /**
     * 基準点から逆方向へ延びる半直線。
     */
    ray_reverse = 2,
    /**
     * 二点の間の線分。
     */
    line_segment = 3
}

/**
 * 三角形の合同条件を区別する理由番号。
 */
export enum TriangleCongruenceReason {
    /**
     * 未選択または該当なし。
     */
    none,
    /**
     * 三組の辺がそれぞれ等しい合同条件。
     */
    side_side_side,
    /**
     * 二組の辺とその間の角がそれぞれ等しい合同条件。
     */
    side_angle_side,
    /**
     * 一組の辺とその両端の角がそれぞれ等しい合同条件。
     */
    angle_side_angle,
};

/**
 * 図形から等式を導く根拠の番号。
 */
export enum ShapeEquationReason {
    /**
     * 未選択または該当なし。
     */
    none = 50,
    /**
     * 隣接する角の和が平角になる関係。
     */
    sum_of_angles_is_pi,
    /**
     * 角と、それを分ける角の和が等しい関係。
     */
    sum_of_angles_is_equal,
    /**
     * 線分の長さの和が等しい関係。
     */
    sum_of_lengths_is_equal,
    /**
     * 三角形の内角の和がπになる関係。
     */
    sum_of_interior_angles_of_triangle_is_pi,
    /**
     * 四角形の内角の和が2πになる関係。
     */
    sum_of_interior_angles_of_quadrilateral_is_2pi,
    /**
     * 三角形の外角と対する二内角の和の関係。
     */
    exterior_angle_theorem,
}

/**
 * 等長と判断する根拠の番号。
 */
export enum LengthEqualityReason {
    /**
     * 未選択または該当なし。
     */
    none = 100,
    /**
     * 半径が等しいことを根拠とする。
     */
    radii_equal,
    /**
     * 同じ円の半径であることを根拠とする。
     */
    common_circle,
    /**
     * 平行線間の距離を根拠とする。
     */
    parallel_lines_distance,
    /**
     * 番号を保持するための未使用項目。
     */
    not_used,
    /**
     * 合同な三角形の対応を根拠とする。
     */
    congruent_triangles,
    /**
     * 平行四辺形の対辺を根拠とする。
     */
    parallelogram_opposite_sides,
    /**
     * 平行四辺形の対角線の二等分を根拠とする。
     */
    parallelogram_diagonal_bisection,
    /**
     * 登録済みの同値集合を根拠とする。
     */
    equivalence_class,
    /**
     * 中点による二等分を根拠とする。
     */
    midpoint,
};

/**
 * 数式変形の操作を区別する理由番号。
 */
export enum ExprTransformReason {
    /**
     * 未選択または該当なし。
     */
    none = 150,
    /**
     * 項を反対側の辺へ移す操作。
     */
    transposition,
    /**
     * 等式を使う変形。
     */
    equality,
    /**
     * 等式の両辺をそれぞれ加算する操作。
     */
    add_equation,
    /**
     * 等式の一方をもう一方で置き換える操作。
     */
    substitution,
    /**
     * 等式の両辺を同じ式で割る操作。
     */
    dividing_equation,
    /**
     * 式の中の項の位置を移す操作。
     */
    arg_shift,
}

/**
 * 等角と判断する根拠の番号。
 */
export enum AngleEqualityReason {
    /**
     * 未選択または該当なし。
     */
    none = 200,
    /**
     * 対頂角を根拠とする。
     */
    vertical_angles,
    /**
     * 平行線の同位角・錯角を根拠とする。
     */
    parallel_line_angles,
    /**
     * 角の二等分線を根拠とする。
     */
    angle_bisector,
    /**
     * 合同な三角形の対応を根拠とする。
     */
    congruent_triangles,
    /**
     * 平行四辺形の対角を根拠とする。
     */
    parallelogram_opposite_angles,
    /**
     * 相似な三角形の対応を根拠とする。
     */
    similar_triangles,
    /**
     * 二等辺三角形の底角を根拠とする。
     */
    isosceles_triangle_base_angles,
}

/**
 * 図形の主張の種類を区別する理由番号。
 */
export enum PropositionReason {
    /**
     * 未選択または該当なし。
     */
    none = 250,
    /**
     * 角の等しさについての主張。
     */
    angle_equality,
    /**
     * 長さの等しさについての主張。
     */
    length_equality,
    /**
     * 対象の関係を表す数式。
     */
    equation,
}

/**
 * 判定結果となる三角形・四角形の種類番号。
 */
export enum TriangleQuadrilateralClass {
    /**
     * 未選択または該当なし。
     */
    none = 300,
    /**
     * 台形。
     */
    trapezoid,
    /**
     * 平行四辺形。
     */
    parallelogram,
    /**
     * ひし形。
     */
    rhombus,
    /**
     * 二等辺三角形。
     */
    isoscelesTriangle,
}

/**
 * 平行四辺形と判定する条件の番号。
 */
export enum ParallelogramReason {
    /**
     * 未選択または該当なし。
     */
    none = 400,
    /**
     * 二組の対辺がそれぞれ等しい条件。
     */
    each_opposite_sides_are_equal,
    /**
     * 二組の対辺がそれぞれ平行な条件。
     */
    each_opposite_sides_are_parallel,
    /**
     * 二組の対角がそれぞれ等しい条件。
     */
    each_opposite_angles_are_equal,
    /**
     * 一組の対辺が平行かつ等しい条件。
     */
    one_opposite_sides_are_parallel_and_equal,
    /**
     * 対角線が互いを二等分する条件。
     */
    each_diagonal_bisections,
}

/**
 * ひし形と判定する条件の番号。
 */
export enum RhombusReason {
    /**
     * 未選択または該当なし。
     */
    none = 500,
    /**
     * すべての辺が等しい条件。
     */
    all_sides_are_equal,
}

/**
 * 二等辺三角形と判定する条件の番号。
 */
export enum IsoscelesTriangleReason {
    /**
     * 未選択または該当なし。
     */
    none = 520,
    /**
     * 二辺が等しい条件。
     */
    two_sides_are_equal,
}

/**
 * 平行と判断する根拠の番号。
 */
export enum ParallelReason {
    /**
     * 未選択または該当なし。
     */
    none = 600,
    /**
     * 平行四辺形。
     */
    parallelogram,
    /**
     * 同位角または錯角が等しいことを根拠とする。
     */
    corresponding_angles_or_alternate_angles_are_equal,
    /**
     * 角の和が平角であることを根拠とする。
     */
    supplementary_angles,
}

/**
 * 三角形の相似条件を区別する理由番号。
 */
export enum TriangleSimilarityReason {
    /**
     * 未選択または該当なし。
     */
    none = 700,
    /**
     * 二組の角がそれぞれ等しい相似条件。
     */
    two_equal_angle_pairs,
};

/**
 * 図形の種類を選択するメニューの番号。
 */
export enum ShapeType {
    /**
     * 平行四辺形。
     */
    parallelogram = 800,
    /**
     * ひし形。
     */
    rhombus,
    /**
     * 二等辺三角形。
     */
    isosceles_triangle,
}

console.log(`Loaded: enums`);
