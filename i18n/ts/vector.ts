/**
 * 作図と画面配置で共有する二次元ベクトルの値と演算。
 */

import { assert } from "./util";


/**
 * 二次元の座標とベクトル演算。演算結果は原則として新しい値を返す。
 */
export class Vec2 {
    /**
     * 両成分がNaNの未確定ベクトルを生成する。
     */
    static nan() : Vec2 {
        return new Vec2(NaN, NaN);
    }

    /**
     * 両成分が0のベクトルを生成する。
     */
    static zero() : Vec2 {
        return new Vec2(0, 0);
    }

    /**
     * 指定した横・縦の値からベクトルを生成する。
     */
    static fromXY(x : number, y : number) : Vec2 {
        return new Vec2(x, y);
    }

    /**
     * 属性表示などで識別するための型名。
     */
    typeName: string = "Vec2";
    /**
     * 横方向の座標成分。
     */
    x: number;
    /**
     * 縦方向の座標成分。
     */
    y: number;

    /**
     * Vec2の初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(x:number, y: number){
        this.x = x;
        this.y = y;
    }

    /**
     * 属性画面で扱うプロパティ名を返す。
     */
    getProperties(){
        return [ "x", "y" ];
    }

    /**
     * 対象を文字列で表現する。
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
     * 現在値を持つ独立したコピーを作る。
     */
    copy(){
        return new Vec2(this.x, this.y);
    }

    /**
     * 指定した対象の値をこのインスタンスへコピーする。
     */
    copyFrom(pt : Vec2) : void {
        this.x = pt.x;
        this.y = pt.y;
    }

    /**
     * このベクトルの両成分を指定値へ置き換える。
     */
    setXY(x : number, y : number){
        this.x = x;
        this.y = y;
    }

    /**
     * どちらかの成分がNaNかを返す。
     */
    isNaN() : boolean {
        return isNaN(this.x) || isNaN(this.y);
    }

    /**
     * 指定した対象と値が等しいかを返す。
     */
    equals(pt: Vec2): boolean {
        return this.x == pt.x && this.y == pt.y;
    }

    /**
     * 成分ごとの和を新しいベクトルで返す。
     */
    add(pt: Vec2) : Vec2{
        return new Vec2(this.x + pt.x, this.y + pt.y);
    }

    /**
     * 成分ごとの差を新しいベクトルで返す。
     */
    sub(pt: Vec2) : Vec2{
        return new Vec2(this.x - pt.x, this.y - pt.y);
    }

    /**
     * 各成分に倍率を掛けた値を返す。縦倍率を省略すると横倍率を共用する。
     */
    mul(cx: number, cy : number | undefined = undefined) : Vec2 {
        if(cy == undefined){
            cy = cx;
        }

        return new Vec2(cx * this.x, cy * this.y);
    }

    /**
     * ベクトルの長さの二乗を返す。
     */
    len2(): number {
        return this.x * this.x + this.y * this.y;
    }

    /**
     * ベクトルの長さを返す。
     */
    len(): number {
        return Math.hypot(this.x, this.y);
    }

    /**
     * 指定した点までのユークリッド距離を返す。
     */
    distance(pt:Vec2) : number {
        return Math.hypot( pt.x - this.x, pt.y - this.y );
    }

    /**
     * 二つのベクトルの内積を返す。
     */
    dot(pt:Vec2) : number{
        return this.x * pt.x + this.y * pt.y;
    }

    /**
     * 単位ベクトルを返す。長さ0なら零ベクトルを返す。
     */
    unit() : Vec2{
        const d = this.len();

        if(d == 0){

            return new Vec2(0, 0);
        }

        return new Vec2(this.x / d, this.y / d);
    }

    /**
     * 自身から指定点へ比率tで内分・外分した位置を返す。
     */
    divide(t: number, pt: Vec2) : Vec2 {
        const x = (1 - t) * this.x + t * pt.x;
        const y = (1 - t) * this.y + t * pt.y;

        return new Vec2(x, y);
    }

    /**
     * 二次元の外積に相当する符号付きスカラーを返す。
     */
    cross(a : Vec2) : number {
        return this.x * a.y - this.y * a.x;
    }

    /**
     * 自身に指定ベクトルとの内積を掛けて返す。単位化は行わない。
     */
    project(a : Vec2) : Vec2 {
        return this.mul(this.dot(a));
    }

    /**
     * ラジアン指定の角度だけ回転したベクトルを返す。
     */
    rot(th : number) : Vec2 {
        const cs = Math.cos(th);
        const sn = Math.sin(th);

        return new Vec2(this.x * cs - this.y * sn, this.x * sn + this.y * cs);
    }

    /**
     * 反時計回りに90度回転したベクトルを返す。
     */
    rot90() : Vec2 {
        return new Vec2(- this.y, this.x);
    }

    /**
     * 反時計回りに45度回転したベクトルを返す。
     */
    rot45() : Vec2 {
        const cs = Math.cos(Math.PI / 4);

        return new Vec2(cs * (this.x - this.y), cs * (this.x + this.y));
    }

    /**
     * 0〜1の比率で二点を線形補間した位置を返す。
     */
    static interpolate(p1 : Vec2, p2 : Vec2, rate : number){
        assert(0 <= rate && rate <= 1);
        const x = (1 - rate) * p1.x + rate * p2.x;
        const y = (1 - rate) * p1.y + rate * p2.y;

        return new Vec2(x, y);
    }
}
