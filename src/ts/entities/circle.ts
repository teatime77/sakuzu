/**
 * @file src/ts/entities/circle.ts
 * @brief 円と円弧の図形モデルおよび偏角計算を定義する。
 */
import type { Env } from "../core/env";
import { Reading, TT, Vec2 } from "@i18n";
import { isBetweenAngles } from "../core/geometry_math";
import type { MathEntity } from "../core/entity_base";
import { addCenterOfCircleArcs, addEqualCircleArcs, addPointOnCircleArcs } from "../relations/relations";
import type { LengthSymbol } from "./dimension_symbol";
import { createOriginPoint, isPoint, Point, Shape } from "./shape";

/**
 * @brief 対象が円と円弧の共通部分かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isCircleArc(obj : any) : obj is CircleArc {
    return obj instanceof CircleArc;
}

/**
 * @brief 対象が円周と半径を持つ円かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isCircle(obj : any) : obj is Circle {
    return obj instanceof Circle;
}

/**
 * @brief 中心から二点へ向かう方向の偏角を求める。
 * @param center 中心となる点。
 * @param pointA 基準となる点。
 * @param pointB もう一方の点。
 * @return 宣言した順に結果を並べた組。
 */
export function getArcAngles(center : Point | Vec2, pointA : Point | Vec2, pointB : Point | Vec2) : [number, number] {
    const center_pos = (isPoint(center) ? center.position : center);
    const pointA_pos = (isPoint(pointA) ? pointA.position : pointA);
    const pointB_pos = (isPoint(pointB) ? pointB.position : pointB);

    return [pointA_pos, pointB_pos].map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param p 処理対象の点または項。
         * @return 取得・生成した二次元ベクトル。
         */
        p => p.sub(center_pos)).map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param v 演算するベクトルまたはコレクションの要素。
         * @return 取得・生成した数値。
         */
        v => Math.atan2(v.y, v.x)) as [number, number];
}

/**
 * @brief 円と円弧の共通部分を表す。
 */
export abstract class CircleArc extends Shape {
    /**
     * @brief 中心点または中央の座標。
     */
    center : Point;

    /**
     * @brief 円と円弧の共通部分を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 中心点または中央の座標。
         */
        center : Point }){
        super(env, obj);
        this.center = obj.center;
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.center);
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return [ this.center ];
    }

    /**
     * @brief 現在の定義から半径を求める。
     * @return 取得・生成した数値。
     */
    abstract radius() : number;

    /**
     * @brief 位置を支持円へ補正する。
     * @param point 対象の点。
     * @param position 位置を表す二次元座標。
     */
    adjustPosition(point : Point, position : Vec2){
        const v = position.sub(this.center.position);
        const theta = Math.atan2(v.y, v.x);
        const x = this.radius() * Math.cos(theta);
        const y = this.radius() * Math.sin(theta);

        const new_pos = this.center.position.add(new Vec2(x, y));
        point.setPosition(new_pos);
    }

    /**
     * @brief 所属点ドラッグ時に支持円上へ点の座標を補正する。
     * @param point 対象の点。
     * @param position ドラッグ先の二次元座標。
     */
    moveBoundPoint(point : Point, position : Vec2) : void {
        this.adjustPosition(point, position);
    }

    /**
     * @brief この円または円弧への点の所属関係を所属Envへ登録する。
     * @param point 対象の点。
     */
    registerBoundPoint(point : Point) : void {
        addPointOnCircleArcs(this.env, point, this);
    }

    /**
     * @brief 点の所属がこの円・円弧に登録されているか調べる。
     * @param point 対象の点。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    includesPoint(point : Point) : boolean {
        let circle_arc_set = this.env.relations.pointOnCircleArcs.get(point);

        if(circle_arc_set != undefined){
            return circle_arc_set.has(this);
        }
        else{
            return false;
        }
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addCenterOfCircleArcs(this.env, this.center, this);
    }
}

/**
 * @brief 円周と半径を持つ円を表す。
 */
export abstract class Circle extends CircleArc {
    /**
     * @brief 円周と半径を持つ円を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 中心点または中央の座標。
         */
        center : Point }){
        super(env, obj);
    }

    /**
     * @brief 指定距離または位置が選択のしきい値内か調べる。
     * @param position 位置を表す二次元座標。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        const r = position.distance(this.center.position);
        return this.env.view!.isNear(Math.abs(r - this.radius()));
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw() : void {
        this.env.view!.drawCircle(this, this.center.position, this.radius());
    }

    /**
     * @brief この円に所属する点の読み上げ文を生成する。
     * @param point 対象の点。
     * @return 円上の点の読み上げ文。
     */
    boundPointReading(point : Point) : Reading {
        return point.textReading(TT("Draw a point on the circle."));
    }
}

/**
 * @brief 中心と円周点で定義する円を表す。
 */
export class CircleByPoint extends Circle {
    /**
     * @brief 指定された点。
     */
    point : Point;

    /**
     * @brief 中心と円周点で定義する円を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 中心点または中央の座標。
         */
        center : Point,
        /**
         * @brief 指定された点。
         */
        point : Point }){
        super(env, obj);
        this.point = obj.point;
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.point);
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.point ]);
    }

    /**
     * @brief 保持する入力から計算値を更新するための拡張点を提供する。既定では何もしない。
     */
    calc(){
    }

    /**
     * @brief 現在の定義から半径を求める。
     * @return 取得・生成した数値。
     */
    radius() : number {
        return this.center.position.distance(this.point.position);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        return new Reading(this, TT("Draw a circle."), []);
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        addPointOnCircleArcs(this.env, this.point, this);
    }
}

/**
 * @brief 長さ記号を半径にする円を表す。
 */
export class CircleByRadius extends Circle {
    /**
     * @brief 半径や距離の基準となる長さ記号。
     */
    lengthSymbol : LengthSymbol;

    /**
     * @brief 長さ記号を半径にする円を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 中心点または中央の座標。
         */
        center : Point,
        /**
         * @brief 半径や距離の基準となる長さ記号。
         */
        lengthSymbol : LengthSymbol }){
        super(env, obj);
        this.lengthSymbol = obj.lengthSymbol;
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        this.lengthSymbol.getAllShapes(shapes);
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.lengthSymbol ]);
    }

    /**
     * @brief 現在の定義から半径を求める。
     * @return 取得・生成した数値。
     */
    radius() : number {
        return this.lengthSymbol.length();
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        if(this.lengthSymbol.circle != undefined){
            addEqualCircleArcs(this.env, this, this.lengthSymbol.circle);
        }
    }
}

/**
 * @brief 円弧の型を表す。
 */
export abstract class Arc extends CircleArc {
    /**
     * @brief この円弧に所属する点の読み上げ文を生成する。
     * @param point 対象の点。
     * @return 円弧上の点の読み上げ文。
     */
    boundPointReading(point : Point) : Reading {
        return point.textReading(TT("Draw a point on the arc."));
    }
}

/**
 * @brief 中心と二端点で定義する円弧を表す。
 */
export class ArcByPoint extends Arc {
    /**
     * @brief 基準となる端点。
     */
    pointA : Point;
    /**
     * @brief もう一方の端点。
     */
    pointB : Point;

    /**
     * @brief 中心と二端点で定義する円弧を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 中心点または中央の座標。
         */
        center : Point,
        /**
         * @brief 基準となる端点。
         */
        pointA : Point,
        /**
         * @brief もう一方の端点。
         */
        pointB : Point }){
        super(env, obj);
        this.pointA = obj.pointA;
        this.pointB = obj.pointB;
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA, this.pointB);
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.pointA, this.pointB ]);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(){
        this.adjustPosition(this.pointB, this.pointB.position);
    }

    /**
     * @brief 指定距離または位置が選択のしきい値内か調べる。
     * @param position 位置を表す二次元座標。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        const r = position.distance(this.center.position);
        if(this.env.view!.isNear(Math.abs(r - this.radius()))){
            const v = position.sub(this.center.position);
            let theta = Math.atan2(v.y, v.x);

            const [startAngle, endAngle] = getArcAngles(this.center, this.pointA, this.pointB);

            return isBetweenAngles(startAngle, theta, endAngle);
        }

        return false;
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw(): void {
        const [startAngle, endAngle] = getArcAngles(this.center, this.pointA, this.pointB);
        this.env.view!.drawArc(this, this.center.position, this.radius(), startAngle, endAngle);
    }

    /**
     * @brief 現在の定義から半径を求める。
     * @return 取得・生成した数値。
     */
    radius() : number {
        return this.center.position.distance(this.pointA.position);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        return new Reading(this, TT("Draw an arc."), []);
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        addPointOnCircleArcs(this.env, this.pointA, this);
        addPointOnCircleArcs(this.env, this.pointB, this);
    }
}

/**
 * @brief 半径と始終角を持つ円弧を表す。
 */
export abstract class ArcByRadius extends Arc {
    /**
     * @brief 円弧の始角。単位はrad。
     */
    startAngle : number;
    /**
     * @brief 円弧の終角。単位はrad。
     */
    endAngle : number;
    /**
     * @brief 基準となる端点。
     */
    pointA : Point;
    /**
     * @brief もう一方の端点。
     */
    pointB : Point;

    /**
     * @brief 半径と始終角を持つ円弧を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 中心点または中央の座標。
         */
        center : Point,
        /**
         * @brief 円弧の始角。単位はrad。
         */
        startAngle : number,
        /**
         * @brief 円弧の終角。単位はrad。
         */
        endAngle : number }){
        super(env, obj);
        this.startAngle   = obj.startAngle;
        this.endAngle     = obj.endAngle;

        this.pointA = createOriginPoint(env);
        this.pointB = createOriginPoint(env);

        this.pointA.visible = false;
        this.pointB.visible = false;
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA, this.pointB);
    }

    /**
     * @brief 依存先より後になる再計算順序を割り当てる。
     */
    setOrder(){
        if(this.env.entity.orderSet.has(this)){
            return;
        }

        this.order = this.env.entity.orderSet.size;
        this.env.entity.orderSet.add(this);

        this.pointA.setOrder();
        this.pointB.setOrder();
    }

    /**
     * @brief 中心と半径から指定偏角の円周位置を求める。
     * @param theta 判定または変換する角度。
     * @return 取得・生成した二次元ベクトル。
     */
    positionFromAngle(theta : number) : Vec2 {
        const length = this.radius();

        const x = this.center.position.x + length * Math.cos(theta);
        const y = this.center.position.y + length * Math.sin(theta);

        return new Vec2(x, y);
    }

    /**
     * @brief 位置を支持円へ補正する。
     * @param point 対象の点。
     * @param position 位置を表す二次元座標。
     */
    adjustPosition(point : Point, position : Vec2){
        const v = position.sub(this.center.position);
        const theta = Math.atan2(v.y, v.x);

        if(point == this.pointA){
            this.startAngle = theta;
        }
        else{
            this.endAngle = theta;
        }

        const new_pos = this.positionFromAngle(theta);
        point.setPosition(new_pos);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(){
        this.pointA.setPosition(this.positionFromAngle(this.startAngle));
        this.pointB.setPosition(this.positionFromAngle(this.endAngle));
    }

    /**
     * @brief 指定距離または位置が選択のしきい値内か調べる。
     * @param position 位置を表す二次元座標。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        const r = position.distance(this.center.position);
        if(this.env.view!.isNear(Math.abs(r - this.radius()))){
            const v = position.sub(this.center.position);
            const th = Math.atan2(v.y, v.x);

            return this.startAngle <= th && th <= this.endAngle;
        }

        return false;
    }

    /**
     * @brief 円弧の始角と終角を取得する。
     * @return 宣言した順に結果を並べた組。
     */
    angles() : [number, number] {
        const v1 = this.pointA.sub(this.center);
        const th1 = Math.atan2(v1.y, v1.x);

        const v2 = this.pointB.sub(this.center);
        const th2 = Math.atan2(v2.y, v2.x);

        return [th1, th2];
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw(): void {
        this.env.view!.drawArc(this, this.center.position, this.radius(), this.startAngle, this.endAngle);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        return new Reading(this, TT("Draw an arc with the same radius."), []);
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        addPointOnCircleArcs(this.env, this.pointA, this);
        addPointOnCircleArcs(this.env, this.pointB, this);
    }
}

/**
 * @brief 長さ記号と同半径の円弧を表す。
 */
export class ArcByLengthSymbol extends ArcByRadius {
    /**
     * @brief 半径や距離の基準となる長さ記号。
     */
    lengthSymbol : LengthSymbol;

    /**
     * @brief 長さ記号と同半径の円弧を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 中心点または中央の座標。
         */
        center : Point,
        /**
         * @brief 半径や距離の基準となる長さ記号。
         */
        lengthSymbol : LengthSymbol,
        /**
         * @brief 円弧の始角。単位はrad。
         */
        startAngle : number,
        /**
         * @brief 円弧の終角。単位はrad。
         */
        endAngle : number }){
        super(env, obj);
        this.lengthSymbol = obj.lengthSymbol;

        this.calc();
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        this.lengthSymbol.getAllShapes(shapes);
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.lengthSymbol ]);
    }

    /**
     * @brief 現在の定義から半径を求める。
     * @return 取得・生成した数値。
     */
    radius() : number {
        return this.lengthSymbol.length();
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        if(this.lengthSymbol.circle != undefined){
            addEqualCircleArcs(this.env, this, this.lengthSymbol.circle);
        }
    }
}

/**
 * @brief 指定した円・円弧と同半径の円弧を表す。
 */
export class ArcByCircle extends ArcByRadius {
    /**
     * @brief 参照する円または円弧。
     */
    circle : CircleArc;

    /**
     * @brief 指定した円・円弧と同半径の円弧を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 中心点または中央の座標。
         */
        center : Point,
        /**
         * @brief 参照する円または円弧。
         */
        circle : CircleArc,
        /**
         * @brief 円弧の始角。単位はrad。
         */
        startAngle : number,
        /**
         * @brief 円弧の終角。単位はrad。
         */
        endAngle : number }){
        super(env, obj);
        this.circle = obj.circle;

        this.calc();
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        this.circle.getAllShapes(shapes);
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.circle ]);
    }

    /**
     * @brief 現在の定義から半径を求める。
     * @return 取得・生成した数値。
     */
    radius() : number {
        return this.circle.radius();
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addEqualCircleArcs(this.env, this, this.circle);
    }
}
