/**
 * @file plane/ts/enums.ts
 * @brief 図形の表示状態、線の種類、残る推論理由の数値を定義する。
 */

/**
 * @brief 図形の通常表示と強調状態を表す。
 */
export enum ShapeMode {
    /**
     * @brief 未指定または通常の状態。
     */
    none,
    /**
     * @brief 依存先の強調。
     */
    depend,
    /**
     * @brief 操作対象の強調。
     */
    target = 4,
    /**
     * @brief 第一の対象の強調。
     */
    target1,
    /**
     * @brief 第二の対象の強調。
     */
    target2,
}

/**
 * @brief 直線・半直線・線分の種別を表す。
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
     * @brief 二点間の線分。
     */
    line_segment = 3
}

/**
 * @brief 三角形の合同を認める理由を表す。
 */
export enum TriangleCongruenceReason {
    /**
     * @brief 未指定または通常の状態。
     */
    none,
    /**
     * @brief 三組の辺がそれぞれ等しい。
     */
    side_side_side,
    /**
     * @brief 二組の辺とその間の角がそれぞれ等しい。
     */
    side_angle_side,
    /**
     * @brief 一組の辺とその両端の角がそれぞれ等しい。
     */
    angle_side_angle,
};

/**
 * @brief 疑似数式（局所図カード）の種類を表す。
 */
export enum PseudoEquationKind {
    /**
     * @brief 未指定または通常の状態。
     */
    none = 50,
    /**
     * @brief 角の和が平角となる関係。
     */
    angle_sum_pi,
    /**
     * @brief 角の和が直角（余角）となる関係。
     */
    angle_sum_right,
    /**
     * @brief 角の和が周角（2π）となる関係。
     */
    angle_sum_2pi,
    /**
     * @brief 角の分割和が全体の角と等しい関係。
     */
    angle_sum_equal,
    /**
     * @brief 線分の分割和が全体の長さと等しい関係。
     */
    length_sum_equal,
    /**
     * @brief 多角形の面積の分割和が全体の面積と等しい関係。
     */
    area_sum_equal,
    /**
     * @brief 三角形の面積が平行四辺形の面積の半分である関係。
     */
    area_half_equal,
    /**
     * @brief 4線分の比例関係（a : b = c : d）。
     */
    length_ratio,
}

/**
 * @brief 等長を認める理由を表す。
 */
export enum LengthEqualityReason {
    /**
     * @brief 未指定または通常の状態。
     */
    none = 100,
    /**
     * @brief 半径の等しい円・円弧に基づく等長。
     */
    radii_equal,
    /**
     * @brief 同じ円・円弧の半径に基づく等長。
     */
    common_circle,
    /**
     * @brief 合同な三角形の対応に基づく等長または等角。
     */
    congruent_triangles = 105,
    /**
     * @brief 登録済みの同値な組に基づく関係。
     */
    equivalence_class = 108,
    /**
     * @brief 疑似数式の比較に基づく等長。
     */
    pseudo_equation = 109,
};

/**
 * @brief 等角を認める理由を表す。
 */
export enum AngleEqualityReason {
    /**
     * @brief 未指定または通常の状態。
     */
    none = 200,
    // Preserve recorded reason values after removing retired reasons.
    /**
     * @brief 合同な三角形の対応に基づく等長または等角。
     */
    congruent_triangles = 204,
    /**
     * @brief 相似な三角形の対応に基づく等角。
     */
    similar_triangles = 206,
    /**
     * @brief 疑似数式の比較に基づく等角。
     */
    pseudo_equation = 207,
    /**
     * @brief 登録済みの同値な組（推移律・直角一致）に基づく等角。
     */
    equivalence_class = 208,
}

/**
 * @brief 等積を認める理由を表す。
 */
export enum AreaEqualityReason {
    /**
     * @brief 未指定または通常の状態。
     */
    none = 300,
    /**
     * @brief 合同な三角形に基づく等積。
     */
    congruent_triangles,
    /**
     * @brief 底辺と高さが等しい（平行線間の）図形に基づく等積。
     */
    same_base_parallel,
    /**
     * @brief 疑似数式の比較に基づく等積。
     */
    pseudo_equation,
    /**
     * @brief 登録済みの同値な組（推移律）に基づく等積。
     */
    equivalence_class,
}

/**
 * @brief 三角形の相似を認める理由を表す。
 */
export enum TriangleSimilarityReason {
    /**
     * @brief 未指定または通常の状態。
     */
    none = 700,
    /**
     * @brief 二組の角がそれぞれ等しい。
     */
    two_equal_angle_pairs,
};

console.log(`Loaded: enums`);
