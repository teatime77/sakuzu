/**
 * @file plane/ts/shape_order.ts
 * @brief 依存順序に従って作図要素を並べ、末尾の要素を選ぶ。
 */
import { lastItem } from "./collections";
import type { Shape } from "./shape";

/**
 * @brief 作図要素を依存順序で並べた配列を得る。
 * @param shapes 対象となる作図要素の配列。
 * @return 取得・生成したの配列。
 */
export function sortShape<T>(shapes : T[]) : T[] {
    return shapes.slice().sort(
        /**
         * @brief 二要素を比較し、並べる順序を決める。
         * @param a 一方の値。
         * @param b 他方の値。
         * @return 取得・生成した数値。
         */
        (a:T, b:T) => (a as Shape).order - (b as Shape).order);
}

/**
 * @brief 依存順序で最後の作図要素を選ぶ。
 * @param shapes 対象となる作図要素の配列。
 * @return 所属Viewにある最後の要素。
 */
export function lastShape<T>(shapes : T[]) : T {
    const sorted_shapes = sortShape<T>(shapes);

    return lastItem(sorted_shapes);
}
