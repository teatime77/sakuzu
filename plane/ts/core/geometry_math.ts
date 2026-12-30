/**
 * @file plane/ts/core/geometry_math.ts
 * @brief 座標・角度の計算を担当する。図形を参照する計算でも登録状態や画面を変更しない。
 */
import { assert, MyError, Vec2 } from "@i18n";
import { Mat2 } from "./matrix";
import type { AbstractLine, Point } from "../entities/shape";

// Coordinate calculations only. Shape state, registration and UI belong to callers.
// The projection formulas assume unit vectors for e and normal.
/**
 * @brief 基準点と方向から指定位置の射影座標を求める。
 * @param position 位置を表す二次元座標。
 * @param pos1 基準点の座標。
 * @param e 支持直線の単位方向。内部では正規化しない。
 * @return 支持直線への射影座標。
 * @details eは単位ベクトルを前提に、pos1 + e * dot(e, position - pos1)を計算する。内部で正規化しない。図形の登録や所属状態は変更しない。
 */
export function calcFootFrom2Pos(position : Vec2, pos1 : Vec2, e : Vec2) : Vec2 {
    const v = position.sub(pos1);
    const h = e.dot(v);

    const foot = pos1.add(e.mul(h));

    return foot;
}

/**
 * @brief 指定した法線方向で基準線と位置の差を測る。
 * @param normal 基準線の法線。単位長で渡したときだけ戻り値は実距離になる。
 * @param pointA 基準となる点。
 * @param position 位置を表す二次元座標。
 * @return 法線と位置差の内積の絶対値。
 * @details abs(dot(normal, position - pointA))を返す。normalを正規化しないため、ユークリッド距離となるのは単位法線を渡した場合。
 */
export function distanceFromLine(normal : Vec2, pointA : Vec2, position : Vec2) : number {
    return Math.abs( normal.dot(position.sub(pointA)) );
}

/**
 * @brief 線の基準点と方向を使って指定位置の射影座標を求める。
 * @param position 位置を表す二次元座標。
 * @param line 対象の線。
 * @return 支持直線への射影座標。
 * @details 線の基準点と方向をcalcFootFrom2Posへ渡す。方向の単位ベクトルという前提も引き継ぐ。
 */
export function calcFootOfPerpendicular(position:Vec2, line: AbstractLine) : Vec2 {
    return calcFootFrom2Pos(position, line.pointA.position, line.e);
}

/**
 * @brief 二線を再計算し、方向の連立方程式から交点を求める。
 * @param l1 交点を求める一方の線。
 * @param l2 交点を求める他方の線。
 * @return 両直線の交点座標。
 * @details 両線を再計算して連立一次方程式を解く。平行・同一直線などの特異行列に対する別の戻り値は用意しない。
 */
export function calcLineLineIntersection(l1 : AbstractLine, l2 : AbstractLine) : Vec2 {
    l1.calc();
    l2.calc();
    if(l1.e == undefined || l2.e == undefined){
        throw new MyError();
    }

    /*
    l1.p1 + u l1.e = l2.p1 + v l2.e

    l1.p1.x + u l1.e.x = l2.p1.x + v l2.e.x
    l1.p1.y + u l1.e.y = l2.p1.y + v l2.e.y

    l1.e.x, - l2.e.x   u = l2.p1.x - l1.p1.x
    l1.e.y, - l2.e.y   v = l2.p1.y - l1.p1.y

    */
    const m = new Mat2([[l1.e.x, - l2.e.x], [l1.e.y, - l2.e.y]]);
    const v = new Vec2(l2.pointA.position.x - l1.pointA.position.x, l2.pointA.position.y - l1.pointA.position.y);
    const mi = m.inv();
    const uv = mi.dot(v);
    const u = uv.x;

    const position = l1.pointA.position.add(l1.e.mul(u));

    return position;
}

/**
 * @brief ラジアンの角度を度へ変換する。
 * @param radian 度へ変換する角度。単位はrad。
 * @return 度に変換した角度。
 */
export function toDegree(radian : number) : number {
    return radian * 180 / Math.PI;
}

/**
 * @brief 保存された角の値を現行の補正方法で範囲判定する。
 * @param start 範囲の開始位置。
 * @param theta 判定または変換する角度。
 * @param end 範囲の終了位置。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 * @details 負の値へ180を足した後に始点を引き、負の差へ360を足して比較する実装。ラジアン用の2π正規化ではない。
 */
export function inRange(start : number, theta : number, end : number) : boolean {
    /**
     * @brief 負の角度へ現行の補正値を足す。
     * @param x X成分または演算の入力値。
     * @return 取得・生成した数値。
     */
    const f = (x:number)=>{ return 0 <= x ? x : 180 + x };

    [start , theta, end] = [ f(start), f(theta), f(end)];
    [ theta, end ] = [ theta - start, end - start ];

    /**
     * @brief 負の角度へ現行の補正値を足す。
     * @param x X成分または演算の入力値。
     * @return 取得・生成した数値。
     */
    const g = (x:number)=>{ return 0 <= x ? x : 360 + x };
    [theta, end] = [ g(theta), g(end)];

    assert(0 <= theta && 0 <= end);
    return theta <= end;
}

/**
 * @brief 元の区間での比率を保って別の区間へ線形変換する。
 * @param src_min 変換元範囲の下限。
 * @param src_val 変換する値。
 * @param src_max 変換元範囲の上限。
 * @param dst_min 変換先範囲の下限。
 * @param dst_max 変換先範囲の上限。
 * @return 指定した変換先範囲へ線形に写した値。
 */
export function linear(src_min : number, src_val : number, src_max : number, dst_min : number, dst_max : number) : number {
    const ratio = (src_val - src_min) / (src_max - src_min);
    const dst_val = dst_min + ratio * (dst_max - dst_min);

    return dst_val;
}

/**
 * @brief 二点を含む矩形のX・Yの最小値と最大値を求める。
 * @param p1 一方の位置。
 * @param p2 他方の位置。
 * @return [最小X, 最小Y, 最大X, 最大Y]の順の四値。
 */
export function MinMaxXY(p1 : Vec2, p2 : Vec2) : [number,number,number,number] {
    const min_x = Math.min(p1.x, p2.x);
    const min_y = Math.min(p1.y, p2.y);

    const max_x = Math.max(p1.x, p2.x);
    const max_y = Math.max(p1.y, p2.y);

    return [ min_x, min_y, max_x, max_y ];
}

/**
 * @brief 負の角度に一周分を加える。
 * @param theta 一度の加算で非負にする角度。単位はrad。
 * @return 負の場合だけ2πを足した角度。
 * @details 負の値へ2πを一度だけ加える。任意の回転数を含む値を剰余で正規化する関数ではない。
 */
function normalizeAngle(theta : number) : number {
    return 0 <= theta ? theta : theta + 2 * Math.PI;
}

/**
 * @brief 始角を基準として角度が終角までの範囲に入るか調べる。
 * @param start 範囲の始角。単位はrad。
 * @param theta 判定する角度。単位はrad。
 * @param end 範囲の終角。単位はrad。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isBetweenAngles(start : number, theta : number, end : number ){
    theta  = normalizeAngle(theta - start);
    end    = normalizeAngle(end - start);

    assert(0 <= theta && 0 <= end);
    return theta <= end;
}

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
