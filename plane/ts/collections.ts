/** 配列の末尾を取得する補助処理。 */


export function lastItem<T>(v : Array<T>) : T {
    return v[v.length - 1];
}
