/**
 * @file plane/ts/geometry_order.ts
 * @brief 幾何関係の処理で用いる図形と点の順序を整える。
 */
// Point ordering only; no relation state, registration or UI dependencies.
import { assert, MyError } from "@i18n";
import type { Point } from "./shape";

/**
 * @brief 三点の外積が正かを判定する。一直線の三点は前提違反とする。
 * @param points 対象の点を順に並べた配列。
 * @return 三点の外積が正かを表す真偽値。
 */
export function isClockwise(points : Point[]) : boolean {
    assert(points.length == 3);
    const [A, B, C] = points.map(
        /**
         * @brief 対象の位置を取り出す。
         * @param x 点の処理対象。
         * @return 計算または生成した二次元ベクトル。
         */
        x => x.position);
    const AB = B.sub(A);
    const AC = C.sub(A);

    const cross_product = AB.cross(AC);
    assert(cross_product != 0);

    return 0 < cross_product;
}

/**
 * @brief 三点または四点を、作図内の時計回り判定に合う順へ並べ替える。
 * @param points 対象の点を順に並べた配列。
 * @return 対象の点の配列。
 */
export function toClockwisePoints(points : Point[]) : Point[] {
    if(points.length == 3){

        if(isClockwise(points)){
            return points.slice();
        }
        else{
            return [2, 1, 0].map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param i 処理対象の数値または添字。
                 * @return 対象の点。
                 */
                i => points[i]);
        }
    }

    if(points.length != 4){
        throw new MyError();
    }

    const [p1, p2, p3] = toClockwisePoints(points.slice(0, 3));
    const p4 = points[3];
    if(isClockwise([p1,p4,p2])){
        return [p1, p4, p2, p3];
    }
    else if(isClockwise([p2, p4, p3])){
        return [p1, p2, p4, p3 ];
    }
    else if(isClockwise([p3, p4, p1])){
        return [p3, p4, p1, p2];
    }
    else{

        throw new MyError();
    }
}
