/**
 * @file src/ts/entities/line.ts
 * @brief 直線・半直線・線分・平行線・垂線の図形モデルを定義する。
 */
import type { Env } from "../core/env";
import { Reading, SakuzuError, TT, Vec2 } from "@i18n";
import { LineKind } from "../core/enums";
import { calcFootOfPerpendicular, distanceFromLine } from "../core/geometry_math";
import type { MathEntity } from "../core/entity_base";
import { addParallelLines, addPerpendicularPairs, addPointOnLines } from "../relations/relations";
import type { Point } from "./shape";
import { Shape } from "./shape";

/**
 * @brief 対象が基準点と方向を持つ線かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isAbstractLine(obj : any) : obj is AbstractLine {
    return obj instanceof AbstractLine;
}

/**
 * @brief 基準点と方向を持つ線を表す。
 */
export abstract class AbstractLine extends Shape {
    /**
     * @brief 直線・半直線・線分を区別する値。
     */
    lineKind : number;
    /**
     * @brief 基準となる端点。
     */
    pointA : Point;
    /**
     * @brief 線の方向。通常は単位ベクトルとして計算する。
     */
    e!     : Vec2;

    /**
     * @brief 基準点と方向を持つ線を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 直線・半直線・線分を区別する値。
         */
        lineKind : number,
        /**
         * @brief 基準となる端点。
         */
        pointA: Point }){
        super(env, obj);
        if(obj.lineKind == undefined){
            throw new SakuzuError("line kind is undefined.");
        }
        this.lineKind = obj.lineKind;
        this.pointA = obj.pointA;
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.pointA ]);
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA);
    }

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "lineKind"
        ]);
    }

    /**
     * @brief 線の方向を90度回転した法線を取得する。
     * @return 取得・生成した二次元ベクトル。
     */
    normal() : Vec2 {
        return this.e.rot90();
    }

    /**
     * @brief 指定距離または位置が選択のしきい値内か調べる。
     * @param position 位置を表す二次元座標。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        const distance = distanceFromLine(this.normal(), this.pointA.position, position);
        return this.env.view!.isNear(distance);
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw() : void {
        const l = this.env.view!.max.distance(this.env.view!.min);
        const p_minus = this.pointA.position.add(this.e.mul(-l));
        const p_plus  = this.pointA.position.add(this.e.mul( l));

        switch(this.lineKind){
            case LineKind.line_segment:
            case LineKind.line:
                this.env.view!.drawLine(this, p_minus, p_plus);
                break;

            case LineKind.ray:
                this.env.view!.drawLine(this, this.pointA.position, p_plus);
                break;

            case LineKind.ray_reverse:
                this.env.view!.drawLine(this, this.pointA.position, p_minus);
                break;
        }
    }

    /**
     * @brief 位置を支持直線へ補正する。
     * @param point 対象の点。
     * @param position 位置を表す二次元座標。
     */
    adjustPosition(point : Point, position : Vec2){
        const foot = calcFootOfPerpendicular(point.position, this);
        point.setPosition(foot);
    }

    /**
     * @brief 所属点ドラッグ時に支持直線上へ点の座標を補正する。
     * @param point 対象の点。
     * @param position ドラッグ先の二次元座標。
     */
    moveBoundPoint(point : Point, position : Vec2) : void {
        point.setPosition(calcFootOfPerpendicular(position, this));
    }

    /**
     * @brief この線に所属する点の読み上げ文を生成する。
     * @param point 対象の点。
     * @return 線上の点の読み上げ文。
     */
    boundPointReading(point : Point) : Reading {
        return point.textReading(TT("Draw a point on the line."));
    }

    /**
     * @brief この線への点の所属関係を所属Envへ登録する。
     * @param point 対象の点。
     */
    registerBoundPoint(point : Point) : void {
        addPointOnLines(this.env, point, this);
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        this.pointA.setRelations();
        addPointOnLines(this.env, this.pointA, this);
    }

    /**
     * @brief 点の所属がこの線に登録されているか調べる。
     * @param point 対象の点。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    includesPoint(point : Point) : boolean {
        let line_set = this.env.relations.pointOnLines.get(point);

        if(line_set != undefined){
            return line_set.has(this);
        }
        else{
            return false;
        }
    }
}

/**
 * @brief 二点で定義する線を表す。
 */
export class LineByPoints extends AbstractLine {
    /**
     * @brief もう一方の端点。
     */
    pointB : Point;

    /**
     * @brief 二点で定義する線を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 直線・半直線・線分を区別する値。
         */
        lineKind : number,
        /**
         * @brief 基準となる端点。
         */
        pointA: Point,
        /**
         * @brief もう一方の端点。
         */
        pointB: Point }){
        super(env, obj);
        this.pointB = obj.pointB;

        this.calc();
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.pointB ]);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(){
        this.e = this.pointB.sub(this.pointA).unit();
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointB);
    }

    /**
     * @brief 二端点間の距離を求める。
     * @return 取得・生成した数値。
     */
    length() : number {
        return this.pointA.distance(this.pointB);
    }

    /**
     * @brief 指定距離または位置が選択のしきい値内か調べる。
     * @param position 位置を表す二次元座標。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        if(!super.isNear(position)){
            return false;
        }

        if(this.lineKind == LineKind.line){
            return true;
        }

        let n : number;

        if(this.lineKind == LineKind.ray || this.lineKind == LineKind.line_segment){
            n = this.e.dot(position.sub(this.pointA.position));
        }
        else if(this.lineKind == LineKind.ray_reverse){
            n = - this.e.dot(position.sub(this.pointB.position));
        }
        else{
            throw new SakuzuError();
        }

        switch(this.lineKind){
            case LineKind.ray:
            case LineKind.ray_reverse:
                return 0 <= n;

            case LineKind.line_segment: {
                const AB = this.pointA.distance(this.pointB);

                return 0 <= n && n <= AB;
            }
        }
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw() : void {
        this.env.view!.drawLineWith2Points(this, this.pointB);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        return this.textReading(TT("Draw a line."));
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        this.pointB.setRelations();
        addPointOnLines(this.env, this.pointB, this);
    }
}

/**
 * @brief 指定線と方向を共有する平行線を表す。
 */
export class ParallelLine extends AbstractLine {
    /**
     * @brief 参照する線。
     */
    line : AbstractLine;

    /**
     * @brief 指定線と方向を共有する平行線を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 直線・半直線・線分を区別する値。
         */
        lineKind : number,
        /**
         * @brief 基準となる端点。
         */
        pointA: Point,
        /**
         * @brief 参照する線。
         */
        line: AbstractLine }){
        super(env, obj);

        this.line = obj.line;

        this.calc();
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.line ]);
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.line);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(){
        this.e = this.line.e.copy();
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        return new Reading(this, TT("Draw a line through a point that is parallel to another line."), []);
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addParallelLines(this.env, this, this.line);
    }
}

/**
 * @brief 線上の指定点を通る垂線を表す。
 */
export class PerpendicularLine extends AbstractLine {
    /**
     * @brief 参照する線。
     */
    line: AbstractLine;

    /**
     * @brief 線上の指定点を通る垂線を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 直線・半直線・線分を区別する値。
         */
        lineKind : number,
        /**
         * @brief 基準となる端点。
         */
        pointA : Point,
        /**
         * @brief 参照する線。
         */
        line : AbstractLine }){
        super(env, obj);

        this.line = obj.line;
        this.calc();
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addPerpendicularPairs(this.env, this, this.line);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(){
        this.e = this.line.e.rot90().unit();
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading() : Reading {
        return new Reading(this, TT("Draw a perpendicular line."), []);
    }
}

/**
 * @brief 二点を結ぶ線分を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param pointA 基準となる点。
 * @param pointB もう一方の点。
 * @return 取得・生成した二点で定義する線。
 */
export function makeLineSegment(env: Env, pointA: Point, pointB: Point) : LineByPoints {
    return new LineByPoints(env, { lineKind : LineKind.line_segment, pointA, pointB });
}

/**
 * @brief 二点で方向を指定した半直線を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param pointA 基準となる点。
 * @param pointB もう一方の点。
 * @return 取得・生成した二点で定義する線。
 */
export function makeRay(env: Env, pointA: Point, pointB: Point) : LineByPoints {
    return new LineByPoints(env, { lineKind : LineKind.ray, pointA, pointB });
}
