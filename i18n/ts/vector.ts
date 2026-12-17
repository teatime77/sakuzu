/**
 * @file i18n/ts/vector.ts
 * @brief 作図と画面配置で共有する二次元ベクトルの値と演算。
 */

import { assert } from "./util";


/**
 * @brief 二次元の座標とベクトル演算。演算結果は原則として新しい値を返す。
 */
export class Vec2 {
    /**
     * @brief 両成分がNaNの未確定ベクトルを生成する。
     * @return 計算または生成した二次元ベクトル。
     */
    static nan() : Vec2 {
        return new Vec2(NaN, NaN);
    }

    /**
     * @brief 両成分が0のベクトルを生成する。
     * @return 計算または生成した二次元ベクトル。
     */
    static zero() : Vec2 {
        return new Vec2(0, 0);
    }

    /**
     * @brief 指定した横・縦の値からベクトルを生成する。
     * @param x 横方向の座標成分。
     * @param y 縦方向の座標成分。
     * @return 計算または生成した二次元ベクトル。
     */
    static fromXY(x : number, y : number) : Vec2 {
        return new Vec2(x, y);
    }

    /**
     * @brief 属性表示などで識別するための型名。
     */
    typeName: string = "Vec2";
    /**
     * @brief 横方向の座標成分。
     */
    x: number;
    /**
     * @brief 縦方向の座標成分。
     */
    y: number;

    /**
     * @brief Vec2の初期状態を、定義に必要な引数と参照から設定する。
     * @param x 横方向の座標成分。
     * @param y 縦方向の座標成分。
     */
    constructor(x:number, y: number){
        this.x = x;
        this.y = y;
    }

    /**
     * @brief 属性画面で扱うプロパティ名を返す。
     * @return 生成または取得した文字列の配列。
     */
    getProperties(){
        return [ "x", "y" ];
    }

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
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
     * @brief 現在値を持つ独立したコピーを作る。
     * @return 計算または生成した二次元ベクトル。
     */
    copy(){
        return new Vec2(this.x, this.y);
    }

    /**
     * @brief 指定した対象の値をこのインスタンスへコピーする。
     * @param pt 演算またはコピーの相手となる座標。
     */
    copyFrom(pt : Vec2) : void {
        this.x = pt.x;
        this.y = pt.y;
    }

    /**
     * @brief このベクトルの両成分を指定値へ置き換える。
     * @param x 横方向の座標成分。
     * @param y 縦方向の座標成分。
     */
    setXY(x : number, y : number){
        this.x = x;
        this.y = y;
    }

    /**
     * @brief どちらかの成分がNaNかを返す。
     * @return どちらかの成分がNaNかを表す真偽値。
     */
    isNaN() : boolean {
        return isNaN(this.x) || isNaN(this.y);
    }

    /**
     * @brief 指定した対象と値が等しいかを返す。
     * @param pt 演算またはコピーの相手となる座標。
     * @return 指定した対象と値が等しいかを表す真偽値。
     */
    equals(pt: Vec2): boolean {
        return this.x == pt.x && this.y == pt.y;
    }

    /**
     * @brief 成分ごとの和を新しいベクトルで返す。
     * @param pt 演算またはコピーの相手となる座標。
     * @return 計算または生成した二次元ベクトル。
     */
    add(pt: Vec2) : Vec2{
        return new Vec2(this.x + pt.x, this.y + pt.y);
    }

    /**
     * @brief 成分ごとの差を新しいベクトルで返す。
     * @param pt 演算またはコピーの相手となる座標。
     * @return 計算または生成した二次元ベクトル。
     */
    sub(pt: Vec2) : Vec2{
        return new Vec2(this.x - pt.x, this.y - pt.y);
    }

    /**
     * @brief 各成分に倍率を掛けた値を返す。縦倍率を省略すると横倍率を共用する。
     * @param cx 横方向の倍率。
     * @param cy 縦方向の倍率。省略時は横方向と同じ倍率。
     * @return 各成分に倍率を掛けた値。
     */
    mul(cx: number, cy : number | undefined = undefined) : Vec2 {
        if(cy == undefined){
            cy = cx;
        }

        return new Vec2(cx * this.x, cy * this.y);
    }

    /**
     * @brief ベクトルの長さの二乗を返す。
     * @return ベクトルの長さの二乗。
     */
    len2(): number {
        return this.x * this.x + this.y * this.y;
    }

    /**
     * @brief ベクトルの長さを返す。
     * @return ベクトルの長さ。
     */
    len(): number {
        return Math.hypot(this.x, this.y);
    }

    /**
     * @brief 指定した点までのユークリッド距離を返す。
     * @param pt 距離または内分点を求める相手の座標。
     * @return 指定した点までのユークリッド距離。
     */
    distance(pt:Vec2) : number {
        return Math.hypot( pt.x - this.x, pt.y - this.y );
    }

    /**
     * @brief 二つのベクトルの内積を返す。
     * @param pt 演算またはコピーの相手となる座標。
     * @return 二つのベクトルの内積。
     */
    dot(pt:Vec2) : number{
        return this.x * pt.x + this.y * pt.y;
    }

    /**
     * @brief 単位ベクトルを返す。長さ0なら零ベクトルを返す。
     * @return 単位ベクトル。
     */
    unit() : Vec2{
        const d = this.len();

        if(d == 0){

            return new Vec2(0, 0);
        }

        return new Vec2(this.x / d, this.y / d);
    }

    /**
     * @brief 自身から指定点へ比率tで内分・外分した位置を返す。
     * @param t 内分・外分の比率。0は自身、1は相手の位置。
     * @param pt 距離または内分点を求める相手の座標。
     * @return 自身から指定点へ比率tで内分・外分した位置。
     */
    divide(t: number, pt: Vec2) : Vec2 {
        const x = (1 - t) * this.x + t * pt.x;
        const y = (1 - t) * this.y + t * pt.y;

        return new Vec2(x, y);
    }

    /**
     * @brief 二次元の外積に相当する符号付きスカラーを返す。
     * @param a 演算対象の二次元座標またはベクトル。
     * @return 二次元の外積に相当する符号付きスカラー。
     */
    cross(a : Vec2) : number {
        return this.x * a.y - this.y * a.x;
    }

    /**
     * @brief 自身に指定ベクトルとの内積を掛けて返す。単位化は行わない。
     * @param a 演算対象の二次元座標またはベクトル。
     * @return 計算または生成した二次元ベクトル。
     */
    project(a : Vec2) : Vec2 {
        return this.mul(this.dot(a));
    }

    /**
     * @brief ラジアン指定の角度だけ回転したベクトルを返す。
     * @param th 回転角。単位はラジアン。
     * @return ラジアン指定の角度だけ回転したベクトル。
     */
    rot(th : number) : Vec2 {
        const cs = Math.cos(th);
        const sn = Math.sin(th);

        return new Vec2(this.x * cs - this.y * sn, this.x * sn + this.y * cs);
    }

    /**
     * @brief 反時計回りに90度回転したベクトルを返す。
     * @return 反時計回りに90度回転したベクトル。
     */
    rot90() : Vec2 {
        return new Vec2(- this.y, this.x);
    }

    /**
     * @brief 反時計回りに45度回転したベクトルを返す。
     * @return 反時計回りに45度回転したベクトル。
     */
    rot45() : Vec2 {
        const cs = Math.cos(Math.PI / 4);

        return new Vec2(cs * (this.x - this.y), cs * (this.x + this.y));
    }

    /**
     * @brief 0〜1の比率で二点を線形補間した位置を返す。
     * @param p1 一つ目の座標。
     * @param p2 二つ目の座標。
     * @param rate 拡大・縮小の比率。
     * @return 0〜1の比率で二点を線形補間した位置。
     */
    static interpolate(p1 : Vec2, p2 : Vec2, rate : number){
        assert(0 <= rate && rate <= 1);
        const x = (1 - rate) * p1.x + rate * p2.x;
        const y = (1 - rate) * p1.y + rate * p2.y;

        return new Vec2(x, y);
    }
}
