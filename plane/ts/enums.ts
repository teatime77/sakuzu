/**
 * @file plane/ts/enums.ts
 * @brief 図形・選択・推論理由の番号定義。操作記録や保存済みデータでも使う。
 */

/**
 * @brief 通常・依存元・操作対象を区別する図形の強調モード。
 */
export enum ShapeMode {
    /**
     * @brief 通常表示。
     */
    none,
    /**
     * @brief 依存元として強調する。
     */
    depend,
    /**
     * @brief 一つ目の依存元として強調する。
     */
    depend1,
    /**
     * @brief 二つ目の依存元として強調する。
     */
    depend2,
    /**
     * @brief 操作対象として強調する。
     */
    target,
    /**
     * @brief 一つ目の対象として強調する。
     */
    target1,
    /**
     * @brief 二つ目の対象として強調する。
     */
    target2,
}

/**
 * @brief 直線・正半直線・逆半直線・線分を区別する保存済みの種類番号。
 */
export enum LineKind {
    /**
     * @brief 両方向へ延びる直線。
     */
    line = 0,
    /**
     * @brief 基準点から正方向へ延びる半直線。
     */
    ray  = 1,
    /**
     * @brief 基準点から逆方向へ延びる半直線。
     */
    ray_reverse = 2,
    /**
     * @brief 二点の間の線分。
     */
    line_segment = 3
}

/**
 * @brief 三角形の合同条件を区別する理由番号。
 */
export enum TriangleCongruenceReason {
    /**
     * @brief 未選択または該当なし。
     */
    none,
    /**
     * @brief 三組の辺がそれぞれ等しい合同条件。
     */
    side_side_side,
    /**
     * @brief 二組の辺とその間の角がそれぞれ等しい合同条件。
     */
    side_angle_side,
    /**
     * @brief 一組の辺とその両端の角がそれぞれ等しい合同条件。
     */
    angle_side_angle,
};

/**
 * @brief 図形から等式を導く根拠の番号。
 */
export enum ShapeEquationReason {
    /**
     * @brief 未選択または該当なし。
     */
    none = 50,
    /**
     * @brief 隣接する角の和が平角になる関係。
     */
    sum_of_angles_is_pi,
    /**
     * @brief 角と、それを分ける角の和が等しい関係。
     */
    sum_of_angles_is_equal,
    /**
     * @brief 線分の長さの和が等しい関係。
     */
    sum_of_lengths_is_equal,
    /**
     * @brief 三角形の内角の和がπになる関係。
     */
    sum_of_interior_angles_of_triangle_is_pi,
    /**
     * @brief 四角形の内角の和が2πになる関係。
     */
    sum_of_interior_angles_of_quadrilateral_is_2pi,
    /**
     * @brief 三角形の外角と対する二内角の和の関係。
     */
    exterior_angle_theorem,
}

/**
 * @brief 等長と判断する根拠の番号。
 */
export enum LengthEqualityReason {
    /**
     * @brief 未選択または該当なし。
     */
    none = 100,
    /**
     * @brief 半径が等しいことを根拠とする。
     */
    radii_equal,
    /**
     * @brief 同じ円の半径であることを根拠とする。
     */
    common_circle,
    /**
     * @brief 平行線間の距離を根拠とする。
     */
    parallel_lines_distance,
    /**
     * @brief 番号を保持するための未使用項目。
     */
    not_used,
    /**
     * @brief 合同な三角形の対応を根拠とする。
     */
    congruent_triangles,
    /**
     * @brief 平行四辺形の対辺を根拠とする。
     */
    parallelogram_opposite_sides,
    /**
     * @brief 平行四辺形の対角線の二等分を根拠とする。
     */
    parallelogram_diagonal_bisection,
    /**
     * @brief 登録済みの同値集合を根拠とする。
     */
    equivalence_class,
    /**
     * @brief 中点による二等分を根拠とする。
     */
    midpoint,
};

/**
 * @brief 数式変形の操作を区別する理由番号。
 */
export enum ExprTransformReason {
    /**
     * @brief 未選択または該当なし。
     */
    none = 150,
    /**
     * @brief 項を反対側の辺へ移す操作。
     */
    transposition,
    /**
     * @brief 等式を使う変形。
     */
    equality,
    /**
     * @brief 等式の両辺をそれぞれ加算する操作。
     */
    add_equation,
    /**
     * @brief 等式の一方をもう一方で置き換える操作。
     */
    substitution,
    /**
     * @brief 等式の両辺を同じ式で割る操作。
     */
    dividing_equation,
    /**
     * @brief 式の中の項の位置を移す操作。
     */
    arg_shift,
}

/**
 * @brief 等角と判断する根拠の番号。
 */
export enum AngleEqualityReason {
    /**
     * @brief 未選択または該当なし。
     */
    none = 200,
    /**
     * @brief 対頂角を根拠とする。
     */
    vertical_angles,
    /**
     * @brief 平行線の同位角・錯角を根拠とする。
     */
    parallel_line_angles,
    /**
     * @brief 角の二等分線を根拠とする。
     */
    angle_bisector,
    /**
     * @brief 合同な三角形の対応を根拠とする。
     */
    congruent_triangles,
    /**
     * @brief 平行四辺形の対角を根拠とする。
     */
    parallelogram_opposite_angles,
    /**
     * @brief 相似な三角形の対応を根拠とする。
     */
    similar_triangles,
    /**
     * @brief 二等辺三角形の底角を根拠とする。
     */
    isosceles_triangle_base_angles,
}

/**
 * @brief 図形の主張の種類を区別する理由番号。
 */
export enum PropositionReason {
    /**
     * @brief 未選択または該当なし。
     */
    none = 250,
    /**
     * @brief 角の等しさについての主張。
     */
    angle_equality,
    /**
     * @brief 長さの等しさについての主張。
     */
    length_equality,
    /**
     * @brief 対象の関係を表す数式。
     */
    equation,
}

/**
 * @brief 判定結果となる三角形・四角形の種類番号。
 */
export enum TriangleQuadrilateralClass {
    /**
     * @brief 未選択または該当なし。
     */
    none = 300,
    /**
     * @brief 台形。
     */
    trapezoid,
    /**
     * @brief 平行四辺形。
     */
    parallelogram,
    /**
     * @brief ひし形。
     */
    rhombus,
    /**
     * @brief 二等辺三角形。
     */
    isoscelesTriangle,
}

/**
 * @brief 平行四辺形と判定する条件の番号。
 */
export enum ParallelogramReason {
    /**
     * @brief 未選択または該当なし。
     */
    none = 400,
    /**
     * @brief 二組の対辺がそれぞれ等しい条件。
     */
    each_opposite_sides_are_equal,
    /**
     * @brief 二組の対辺がそれぞれ平行な条件。
     */
    each_opposite_sides_are_parallel,
    /**
     * @brief 二組の対角がそれぞれ等しい条件。
     */
    each_opposite_angles_are_equal,
    /**
     * @brief 一組の対辺が平行かつ等しい条件。
     */
    one_opposite_sides_are_parallel_and_equal,
    /**
     * @brief 対角線が互いを二等分する条件。
     */
    each_diagonal_bisections,
}

/**
 * @brief ひし形と判定する条件の番号。
 */
export enum RhombusReason {
    /**
     * @brief 未選択または該当なし。
     */
    none = 500,
    /**
     * @brief すべての辺が等しい条件。
     */
    all_sides_are_equal,
}

/**
 * @brief 二等辺三角形と判定する条件の番号。
 */
export enum IsoscelesTriangleReason {
    /**
     * @brief 未選択または該当なし。
     */
    none = 520,
    /**
     * @brief 二辺が等しい条件。
     */
    two_sides_are_equal,
}

/**
 * @brief 平行と判断する根拠の番号。
 */
export enum ParallelReason {
    /**
     * @brief 未選択または該当なし。
     */
    none = 600,
    /**
     * @brief 平行四辺形。
     */
    parallelogram,
    /**
     * @brief 同位角または錯角が等しいことを根拠とする。
     */
    corresponding_angles_or_alternate_angles_are_equal,
    /**
     * @brief 角の和が平角であることを根拠とする。
     */
    supplementary_angles,
}

/**
 * @brief 三角形の相似条件を区別する理由番号。
 */
export enum TriangleSimilarityReason {
    /**
     * @brief 未選択または該当なし。
     */
    none = 700,
    /**
     * @brief 二組の角がそれぞれ等しい相似条件。
     */
    two_equal_angle_pairs,
};

/**
 * @brief 図形の種類を選択するメニューの番号。
 */
export enum ShapeType {
    /**
     * @brief 平行四辺形。
     */
    parallelogram = 800,
    /**
     * @brief ひし形。
     */
    rhombus,
    /**
     * @brief 二等辺三角形。
     */
    isosceles_triangle,
}

console.log(`Loaded: enums`);
