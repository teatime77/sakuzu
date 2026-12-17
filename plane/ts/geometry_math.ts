/**
 * @file plane/ts/geometry_math.ts
 * @brief 座標・角度・数値の計算。図形を受け取る処理も、図形のクラスを実行時には参照しない。
 */
import { assert, MyError, Vec2 } from "@i18n";
import { Mat2 } from "./matrix";
import type { AbstractLine } from "./shape";

// 図形の状態変更・関係登録・画面操作は呼出側が担当する。
/**
 * @brief 基準点と単位方向ベクトルへ指定位置を射影し、垂線の足の座標を返す。
 * @details 方向ベクトルeは単位ベクトルであることを前提に射影する。
 * @param position 対象位置の二次元座標。
 * @param pos1 直線の基準点。
 * @param e 直線の単位方向ベクトル。
 * @return 垂線の足の座標。
 */
export function calcFootFrom2Pos(position : Vec2, pos1 : Vec2, e : Vec2) : Vec2 {
    const v = position.sub(pos1);
    const h = e.dot(v);

    const foot = pos1.add(e.mul(h));

    return foot;
}

/**
 * @brief 法線と基準点から直線までの垂直距離を返す。法線の長さは呼出側が定める。
 * @details 単位法線を渡すと作図座標の距離になる。単位化は行わず、法線の長さに比例した値を返す。
 * @param normal 距離計算に使う法線ベクトル。
 * @param pointA 一つ目の点。
 * @param position 対象位置の二次元座標。
 * @return 法線と基準点から直線までの垂直距離。
 */
export function distanceFromLine(normal : Vec2, pointA : Vec2, position : Vec2) : number {
    return Math.abs( normal.dot(position.sub(pointA)) );
}

/**
 * @brief 中心・半径・円外の点から、二つの接点の座標を計算する。
 * @param center 円または回転の中心。
 * @param radius 円または円弧の半径。
 * @param position 対象位置の二次元座標。
 * @return 円外の指定位置から引いた二本の接線の接点座標。
 */
export function calcCirclePointTangent(center : Vec2, radius : number, position : Vec2) : [Vec2, Vec2] {
    const center_point_distance = center.distance(position);
    const tangent_point_distance = Math.sqrt(center_point_distance * center_point_distance - radius * radius);

    const [a, b, c] = [ radius, tangent_point_distance, center_point_distance ];
    const cos_theta = (b*b + c*c - a*a) / (2 * b * c );
    const theta  = Math.acos(cos_theta);

    const pc = center.sub(position);
    const tangent_positions : Vec2[] = [];
    for(const th of [theta, -theta]){
        const v = pc.rot(th).unit().mul(tangent_point_distance);

        const tangent_position = position.add(v);
        tangent_positions.push(tangent_position);
    }

    return tangent_positions as [Vec2, Vec2];
}

/**
 * @brief 指定位置から直線へ下ろした垂線の足を計算する。
 * @param position 対象位置の二次元座標。
 * @param line 処理対象の直線。
 * @return 計算または生成した二次元ベクトル。
 */
export function calcFootOfPerpendicular(position:Vec2, line: AbstractLine) : Vec2 {
    return calcFootFrom2Pos(position, line.pointA.position, line.e);
}

/**
 * @brief 二直線を再計算し、方向ベクトルの連立方程式から交点を求める。
 * @param l1 一つ目の直線。
 * @param l2 二つ目の直線。
 * @return 計算または生成した二次元ベクトル。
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
 * @brief ラジアンを度へ変換する。
 * @param radian 変換元の角度。単位はラジアン。
 * @return 度に変換した角度。
 */
export function toDegree(radian : number) : number {
    return radian * 180 / Math.PI;
}

/**
 * @brief 角度を相対位置へ変換し、開始角から終了角までの範囲内かを判定する。
 * @param start 対象区間の開始値。単位は度。
 * @param theta 判定する角度。単位は度。
 * @param end 対象区間の終了値。単位は度。
 * @return 角度を相対位置へ変換し、開始角から終了角までの範囲内かを表す真偽値。
 */
export function inRange(start : number, theta : number, end : number) : boolean {
    /**
     * @brief 負の角度へ180を加えて範囲判定用の値にそろえる。
     * @param x 演算または判定の対象となる数値。
     * @return 計算または取得した数値。
     */
    const f = (x:number)=>{ return 0 <= x ? x : 180 + x };

    [start , theta, end] = [ f(start), f(theta), f(end)];
    [ theta, end ] = [ theta - start, end - start ];

    /**
     * @brief 負の相対角度へ360を加えて一周分の範囲へそろえる。
     * @param x 演算または判定の対象となる数値。
     * @return 計算または取得した数値。
     */
    const g = (x:number)=>{ return 0 <= x ? x : 360 + x };
    [theta, end] = [ g(theta), g(end)];

    assert(0 <= theta && 0 <= end);
    return theta <= end;
}

/**
 * @brief 元の区間内の比率を、変換先の区間の数値へ写す。
 * @param src_min 変換元の区間の下限。
 * @param src_val 変換元の区間内の値。
 * @param src_max 変換元の区間の上限。
 * @param dst_min 変換先の区間の下限。
 * @param dst_max 変換先の区間の上限。
 * @return 変換先の区間へ写した値。
 */
export function linear(src_min : number, src_val : number, src_max : number, dst_min : number, dst_max : number) : number {
    const ratio = (src_val - src_min) / (src_max - src_min);
    const dst_val = dst_min + ratio * (dst_max - dst_min);

    return dst_val;
}

/**
 * @brief 二点を含む矩形の最小x・最小y・最大x・最大yを返す。
 * @param p1 一つ目の座標。
 * @param p2 二つ目の座標。
 * @return 矩形の最小x・最小y・最大x・最大y。
 */
export function MinMaxXY(p1 : Vec2, p2 : Vec2) : [number,number,number,number] {
    const min_x = Math.min(p1.x, p2.x);
    const min_y = Math.min(p1.y, p2.y);

    const max_x = Math.max(p1.x, p2.x);
    const max_y = Math.max(p1.y, p2.y);

    return [ min_x, min_y, max_x, max_y ];
}

/**
 * @brief 負の角度へ一周分を加える。繰り返しの剰余処理は行わない。
 * @param theta 判定または正規化する角度。単位はラジアン。
 * @return 負の角度に一周分を加えた値。単位はラジアン。
 */
function normalizeAngle(theta : number) : number {
    return 0 <= theta ? theta : theta + 2 * Math.PI;
}

/**
 * @brief 開始角からの相対角を使い、円弧の角度範囲内かを判定する。
 * @param start 対象区間の開始値。単位はラジアン。
 * @param theta 判定または正規化する角度。単位はラジアン。
 * @param end 対象区間の終了値。単位はラジアン。
 * @return 開始角からの相対角を使い、円弧の角度範囲内かを表す真偽値。
 */
export function isBetweenAngles(start : number, theta : number, end : number ){
    theta  = normalizeAngle(theta - start);
    end    = normalizeAngle(end - start);

    assert(0 <= theta && 0 <= end);
    return theta <= end;
}
