/**
 * @file plane/ts/geometry_order.ts
 * @brief 点の周回方向を判定し、三点・四点の並びをそろえる。
 */
// Point ordering only; no relation state, registration or UI dependencies.
import { assert, MyError } from "@i18n";
import type { Point } from "./shape";

/**
 * @brief 三点の外積の符号から周回方向を調べる。
 * @param points 対象の点の配列。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isClockwise(points : Point[]) : boolean {
    assert(points.length == 3);
    const [A, B, C] = points.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した二次元ベクトル。
         */
        x => x.position);
    const AB = B.sub(A);
    const AC = C.sub(A);
    
    const cross_product = AB.cross(AC);
    assert(cross_product != 0);

    return 0 < cross_product;
}

/**
 * @brief 三点または四点の周回順を既存の条件に従ってそろえる。
 * @param points 対象の点の配列。
 * @return 取得・生成した座標と所属先を持つ点の配列。
 */
export function toClockwisePoints(points : Point[]) : Point[] {
    if(points.length == 3){

        if(isClockwise(points)){
            return points.slice();
        }
        else{
            return [2, 1, 0].map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param i 対象の添字。
                 * @return 取得・生成した座標と所属先を持つ点。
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
