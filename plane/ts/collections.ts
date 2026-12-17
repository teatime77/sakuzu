/**
 * @file plane/ts/collections.ts
 * @brief 作図内部で使う配列の小さな補助関数。
 */
/**
 * @brief 配列の末尾を取得する補助処理。
 * @param v 演算または変換の対象となる値の並び。
 * @return 対象の要素。
 */


export function lastItem<T>(v : Array<T>) : T {
    return v[v.length - 1];
}
