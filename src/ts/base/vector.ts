/**
 * @file i18n/ts/vector.ts
 * @brief 二次元の座標・方向を表し、幾何計算に使うベクトル演算を提供する。
 */

import { assert } from "./util";


/**
 * @brief 二次元ベクトルを表す。
 */
export class Vec2 {
    /**
     * @brief 両成分がNaNのベクトルを生成する。
     * @return 取得・生成した二次元ベクトル。
     */
    static nan() : Vec2 {
        return new Vec2(NaN, NaN);
    }

    /**
     * @brief 原点を表すゼロベクトルを生成する。
     * @return 取得・生成した二次元ベクトル。
     */
    static zero() : Vec2 {
        return new Vec2(0, 0);
    }

    /**
     * @brief 指定成分から二次元ベクトルを生成する。
     * @param x X成分。
     * @param y Y成分。
     * @return 取得・生成した二次元ベクトル。
     */
    static fromXY(x : number, y : number) : Vec2 {
        return new Vec2(x, y);
    }

    /**
     * @brief 診断に使う型名。
     */
    typeName: string = "Vec2";
    /**
     * @brief X成分。
     */
    x: number;
    /**
     * @brief Y成分。
     */
    y: number;

    /**
     * @brief 二次元ベクトルを初期化する。
     * @param x X成分。
     * @param y Y成分。
     */
    constructor(x:number, y: number){
        this.x = x;
        this.y = y;
    }

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return [ "x", "y" ];
    }

    /**
     * @brief 対象をログ表示用の文字列へ変換する。
     * @return function toString() { [native code] }
     */
    toString() : string {
        return `(${this.x.toFixed(1)}, ${this.y.toFixed(1)})`;
    }

/*+++
    app() : App {
        return new App(operator("vec"), [new ConstNum(this.x), new ConstNum(this.y)]);
    }
*/

    /**
     * @brief このベクトルと同じ成分の新しい値を作る。
     * @return 取得・生成した二次元ベクトル。
     */
    copy(){
        return new Vec2(this.x, this.y);
    }

    /**
     * @brief 指定値の成分をこの値へコピーする。
     * @param pt 比較・演算の相手となるベクトル。
     */
    copyFrom(pt : Vec2) : void {
        this.x = pt.x;
        this.y = pt.y;
    }

    /**
     * @brief 部品の左上位置を指定する。
     * @param x X成分。
     * @param y Y成分。
     */
    setXY(x : number, y : number){
        this.x = x;
        this.y = y;
    }

    /**
     * @brief 成分にNaNが含まれるか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNaN() : boolean {
        return isNaN(this.x) || isNaN(this.y);
    }

    /**
     * @brief 二つのベクトルの成分が一致するか調べる。
     * @param pt 比較・演算の相手となるベクトル。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    equals(pt: Vec2): boolean {
        return this.x == pt.x && this.y == pt.y;
    }

    /**
     * @brief 対応するベクトル成分を加算する。
     * @param pt 比較・演算の相手となるベクトル。
     * @return 取得・生成した二次元ベクトル。
     */
    add(pt: Vec2) : Vec2{
        return new Vec2(this.x + pt.x, this.y + pt.y);
    }

    /**
     * @brief 対応するベクトル成分を減算する。
     * @param pt 比較・演算の相手となるベクトル。
     * @return 取得・生成した二次元ベクトル。
     */
    sub(pt: Vec2) : Vec2{
        return new Vec2(this.x - pt.x, this.y - pt.y);
    }

    /**
     * @brief ベクトルの成分を指定倍率で拡大する。
     * @param cx X成分の倍率。
     * @param cy Y成分の倍率。省略時はX成分と同じ倍率。
     * @return 取得・生成した二次元ベクトル。
     */
    mul(cx: number, cy : number | undefined = undefined) : Vec2 {
        if(cy == undefined){
            cy = cx;
        }

        return new Vec2(cx * this.x, cy * this.y);
    }

    /**
     * @brief ベクトルの長さの二乗を求める。
     * @return 取得・生成した数値。
     */
    len2(): number {
        return this.x * this.x + this.y * this.y;
    }

    /**
     * @brief ベクトルの長さを求める。
     * @return 取得・生成した数値。
     */
    len(): number {
        return Math.hypot(this.x, this.y);
    }

    /**
     * @brief 二つの位置の距離を求める。
     * @param pt 比較・演算の相手となるベクトル。
     * @return 取得・生成した数値。
     */
    distance(pt:Vec2) : number {
        return Math.hypot( pt.x - this.x, pt.y - this.y );
    }

    /**
     * @brief 二つのベクトルの内積を求める。
     * @param pt 比較・演算の相手となるベクトル。
     * @return 取得・生成した数値。
     */
    dot(pt:Vec2) : number{
        return this.x * pt.x + this.y * pt.y;
    }

    /**
     * @brief ゼロを保ち、それ以外のベクトルを単位化する。
     * @return 取得・生成した二次元ベクトル。
     */
    unit() : Vec2{
        const d = this.len();

        if(d == 0){

            return new Vec2(0, 0);
        }

        return new Vec2(this.x / d, this.y / d);
    }

    /**
     * @brief 二点間を指定比率で補間する。
     * @param t 補間率または対象の項。
     * @param pt 比較・演算の相手となるベクトル。
     * @return 取得・生成した二次元ベクトル。
     */
    divide(t: number, pt: Vec2) : Vec2 {
        const x = (1 - t) * this.x + t * pt.x;
        const y = (1 - t) * this.y + t * pt.y;

        return new Vec2(x, y);
    }

    /**
     * @brief 二次元の外積に相当する符号付きスカラーを求める。
     * @param a 演算の相手となるベクトル。
     * @return 取得・生成した数値。
     */
    cross(a : Vec2) : number {
        return this.x * a.y - this.y * a.x;
    }

    /**
     * @brief 指定ベクトルをこの方向へ射影する。
     * @param a 演算の相手となるベクトル。
     * @return 取得・生成した二次元ベクトル。
     */
    project(a : Vec2) : Vec2 {
        return this.mul(this.dot(a));
    }

    /**
     * @brief 指定角度だけベクトルを回転する。
     * @param th 回転角。単位はrad。
     * @return 取得・生成した二次元ベクトル。
     */
    rot(th : number) : Vec2 {
        const cs = Math.cos(th);
        const sn = Math.sin(th);

        return new Vec2(this.x * cs - this.y * sn, this.x * sn + this.y * cs);
    }

    /**
     * @brief ベクトルを90度回転する。
     * @return 取得・生成した二次元ベクトル。
     */
    rot90() : Vec2 {
        return new Vec2(- this.y, this.x);
    }

    /**
     * @brief ベクトルを45度回転する。
     * @return 取得・生成した二次元ベクトル。
     */
    rot45() : Vec2 {
        const cs = Math.cos(Math.PI / 4);

        return new Vec2(cs * (this.x - this.y), cs * (this.x + this.y));
    }

    /**
     * @brief 二つの値の間を指定比率で補間する。
     * @param p1 一方の位置。
     * @param p2 他方の位置。
     * @param rate 補間・拡大に使う比率。
     * @return 取得・生成した二次元ベクトル。
     */
    static interpolate(p1 : Vec2, p2 : Vec2, rate : number){
        assert(0 <= rate && rate <= 1);
        const x = (1 - rate) * p1.x + rate * p2.x;
        const y = (1 - rate) * p1.y + rate * p2.y;

        return new Vec2(x, y);
    }
}
