/**
 * @file plane/ts/shape_order.ts
 * @brief 図形の依存順序に基づく並び替え。
 */
import { lastItem } from "./collections";
import type { Shape } from "./shape";

/**
 * @brief 元配列を変えず、図形の処理順序番号で昇順に並べた配列を返す。
 * @param shapes 処理対象の図形の並び。
 * @return 対象の要素の配列。
 */
export function sortShape<T>(shapes : T[]) : T[] {
    return shapes.slice().sort(
        /**
         * @brief 並べ替えのために二つの要素の順序を比較する。
         * @param a 1番目の比較・演算対象。
         * @param b 2番目の比較・演算対象。
         * @return 計算または取得した数値。
         */
        (a:T, b:T) => (a as Shape).order - (b as Shape).order);
}

/**
 * @brief 処理順序番号が最後になる図形を返す。
 * @param shapes 処理対象の図形の並び。
 * @return 処理順序番号が最後になる図形。
 */
export function lastShape<T>(shapes : T[]) : T {
    const sorted_shapes = sortShape<T>(shapes);

    return lastItem(sorted_shapes);
}
