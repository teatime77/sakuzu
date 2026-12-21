/**
 * @file plane/ts/collections.ts
 * @brief 作図内部で使う配列の末尾参照を補助する。
 */


/**
 * @brief 配列の末尾の要素を参照する。
 * @param v 演算するベクトルまたはコレクションの要素。
 * @return 入力配列の末尾要素。空配列ではundefined。
 * @details 配列の末尾を取得する補助処理。
 */
export function lastItem<T>(v : Array<T>) : T {
    return v[v.length - 1];
}
