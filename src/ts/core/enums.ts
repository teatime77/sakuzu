/**
 * @file plane/ts/core/enums.ts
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

console.log(`Loaded: enums`);
