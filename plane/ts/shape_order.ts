/** 図形の依存順序に基づく並び替え。 */
import { lastItem } from "./collections";
import type { Shape } from "./shape";

/**
 * 元配列を変えず、図形の処理順序番号で昇順に並べた配列を返す。
 */
export function sortShape<T>(shapes : T[]) : T[] {
    return shapes.slice().sort((a:T, b:T) => (a as Shape).order - (b as Shape).order);
}

/**
 * 処理順序番号が最後になる図形を返す。
 */
export function lastShape<T>(shapes : T[]) : T {
    const sorted_shapes = sortShape<T>(shapes);

    return lastItem(sorted_shapes);
}
