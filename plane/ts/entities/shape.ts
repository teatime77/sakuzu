/**
 * @file plane/ts/entities/shape.ts
 * @brief 点・線・円弧・多角形のモデル、依存関係、所属、描画と移動を定義する。
 */
import type { Env } from "../core/env";
import { areSetsEqual, lastItem, MyError, range, Reading, token, TT, Vec2 } from "@i18n";
import { fgColor } from "@layout";
import type { Constraint } from "./constraint";
import type { LengthSymbol } from "./dimension_symbol";
import { defaultLineWidth, getModeColor, modePointRadius, OverLineWidth } from "../core/display_settings";
import { LineKind, ShapeMode } from "../core/enums";
import { calcFootOfPerpendicular, distanceFromLine, isBetweenAngles } from "../core/geometry_math";
import type { Widget } from "../core/json";
import { MathEntity } from "../core/json";
import { addCenterOfCircleArcs, addEqualCircleArcs, addParallelLines, addPointOnCircleArcs, addPointOnLines, getCircleArcsByPoint, getCommonLineOfPoints, getLinesByPoint } from "../relations/relations";
/**
 * @brief 対象が三角形かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isTriangle(obj : any) : obj is Triangle {
    return obj instanceof Triangle;
}

/**
 * @brief 対象が座標と所属先を持つ点かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isPoint(obj : any) : obj is Point {
    return obj instanceof Point;
}

/**
 * @brief 対象が頂点と辺を持つ多角形かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isPolygon(obj : any) : obj is Polygon {
    return obj instanceof Polygon;
}

/**
 * @brief 対象が描画・所属・制約を持つ図形かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isShape(obj : any) : obj is Shape {
    return obj instanceof Shape;
}

/**
 * @brief 対象が基準点と方向を持つ線かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isAbstractLine(obj : any) : obj is AbstractLine {
    return obj instanceof AbstractLine;
}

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
 * @brief 二要素の識別子を順序に依存しない組のキーへ変換する。
 * @param a 一方の値。
 * @param b 他方の値。
 * @return 取得・生成した文字列。
 */
export function pairKey(a : Widget, b : Widget) : string {
    return a.id <= b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
}

/**
 * @brief 原点に新しい点を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @return 取得・生成した座標と所属先を持つ点。
 */
export function Point__zero(env: Env) : Point {
    return Point__fromArgs(env, Vec2.zero());
}

/**
 * @brief 中心から二点へ向かう方向の偏角を求める。
 * @param center 中心となる点。
 * @param pointA 基準となる点。
 * @param pointB もう一方の点。
 * @return 宣言した順に結果を並べた組。
 */
export function Arc__getAngles(center : Point | Vec2, pointA : Point | Vec2, pointB : Point | Vec2) : [number, number] {
    const center_pos = ( isPoint(center) ? center.position : center);
    const pointA_pos = ( isPoint(pointA) ? pointA.position : pointA);
    const pointB_pos = ( isPoint(pointB) ? pointB.position : pointB);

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
 * @brief 描画・所属・制約を持つ図形を表す。
 */
export abstract class Shape extends MathEntity {
    /**
     * @brief 描画または文字の色。
     */
    color     : string = fgColor;
    /**
     * @brief 図形の線幅。単位はpx。
     */
    lineWidth : number = defaultLineWidth;
    /**
     * @brief 再計算時に適用する制約の列。
     */
    constraints : Constraint[] = [];

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    abstract draw() : void;

    /**
     * @brief 描画・所属・制約を持つ図形を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : any){
        super(env, obj);

        if(obj.color != undefined){
            this.color = obj.color;
        }

        if(obj.lineWidth != undefined){
            this.lineWidth = obj.lineWidth;
        }
    }

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "color", "lineWidth"
        ]);
    }

    /**
     * @brief 指定距離または位置が選択のしきい値内か調べる。
     * @param position 位置を表す二次元座標。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        return false;
    }

    /**
     * @brief 強調状態または固有の表示色を取得する。
     * @return 取得・生成した文字列。
     */
    modeColor() : string {
        if(this.mode == ShapeMode.none){
            return this.color;
        }
        else{
            return getModeColor(this.mode);
        }
    }

    /**
     * @brief 近傍選択の状態または固有の線幅を取得する。
     * @return 取得・生成した数値。
     */
    modeLineWidth() : number {
        return (this.isOver ? OverLineWidth : this.lineWidth);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(){
        this.constraints.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.applyConstraint(this));
    }

    /**
     * @brief 図形のドラッグ開始時の状態を保持するための拡張点を提供する。既定では何もしない。
     * @param position 位置を表す二次元座標。
     */
    shapePointerdown(position : Vec2){
    }

    /**
     * @brief ドラッグの変位を図形へ反映するための拡張点を提供する。既定では何もしない。
     * @param position 位置を表す二次元座標。
     * @param diff 変化量。
     */
    shapePointermove(position : Vec2, diff : Vec2){
    }

    /**
     * @brief 図形のドラッグ終端を処理するための拡張点を提供する。既定では何もしない。
     * @param position 位置を表す二次元座標。
     */
    shapePointerup(position : Vec2){
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading() : Reading {
        return new Reading(this, token(this.constructor.name), []);
    }

    /**
     * @brief 既に処理した識別子の集合を使い、要素と関連表示を除去する。
     * @param deleted 消去した要素を記録する集合。
     */
    delete(deleted : Set<string>){
        if(deleted.has(this.id)){
            return;
        }

        super.delete(deleted);
    }

    /**
     * @brief 重複を避けて図形へ制約を追加する。
     * @param constraint 追加する制約。
     */
    addConstraint(constraint : Constraint){
        if(! this.constraints.includes(constraint)){
            this.constraints.push(constraint);
        }
    }
}

/**
 * @brief 座標と所属先を持つ点を表す。
 */
export class Point extends Shape {

    /**
     * @brief 位置を表す二次元座標。
     */
    position! : Vec2;
    /**
     * @brief 移動開始時などに控えた座標。
     */
    positionSave : Vec2 | undefined;
    /**
     * @brief この点が属する線・円などの一覧。
     */
    bound : AbstractLine | CircleArc | undefined;

    /**
     * @brief この点を生成した作図要素。
     */
    origin : Point | undefined;

    /**
     * @brief 座標と所属先を持つ点を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 位置を表す二次元座標。
         */
        position : Vec2,
        /**
         * @brief この点が属する線・円などの一覧。
         */
        bound? : AbstractLine | CircleArc }){
        super(env, obj);

        this.position = obj.position;

        if(obj.bound != undefined){
            this.setBound(obj.bound);
        }
        else{
            this.setPosition(obj.position);
        }

        env.tempPoints.push(this);
    }


    /**
     * @brief 指定された位置を対象の座標へ設定する。
     * @param position 位置を表す二次元座標。
     */
    setPosition(position : Vec2){
        this.position = position;

        this.env.view!.changed.add(this);
        this.env.view!.dirty = true;
    }

    /**
     * @brief 点の所属先として扱う線と円・円弧を列挙する。
     * @return 取得・生成したの配列。
     */
    getBounds() : (AbstractLine | CircleArc)[] {
        const lines   = getLinesByPoint(this.env, this) as (AbstractLine | CircleArc)[];
        const circles = getCircleArcsByPoint(this.env, this);

        return lines.concat(circles).filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.order < this.order);
    }

    /**
     * @brief 点を指定した線または円・円弧へ所属させる。
     * @param bound 点を所属させる線・円などの対象。
     */
    setBound(bound : AbstractLine | CircleArc){
        this.bound = bound;

        this.bound.adjustPosition(this, this.position);

        this.setRelations();
    }

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "position"
        ]);
    }

    /**
     * @brief 指定距離または位置が選択のしきい値内か調べる。
     * @param position 位置を表す二次元座標。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        return this.env.view!.isNear(position.distance(this.position));
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw() : void {
        const color = this.modeColor();

        const radius = modePointRadius(this.env, this.mode);
        if(this.visible){

            this.env.view!.drawCircleRaw(this.position, radius, color);
        }
        else{

            this.env.view!.drawCircleRaw(this.position, radius, color, defaultLineWidth);
        }

        if(this.isOver){

            this.env.view!.drawCircleRaw(this.position, 3 * this.env.pointRadius!, "gray", defaultLineWidth);
        }
    }

    /**
     * @brief 二点の座標を加算する。
     * @param point 対象の点。
     * @return 取得・生成した二次元ベクトル。
     */
    add(point : Point) : Vec2 {
        return this.position.add(point.position);
    }

    /**
     * @brief 二点の座標の差を求める。
     * @param point 対象の点。
     * @return 取得・生成した二次元ベクトル。
     */
    sub(point : Point) : Vec2 {
        return this.position.sub(point.position);
    }

    /**
     * @brief 二点の座標ベクトルの内積を求める。
     * @param point 対象の点。
     * @return 取得・生成した数値。
     */
    dot(point : Point) : number {
        return this.position.dot(point.position);
    }

    /**
     * @brief 二つの位置の距離を求める。
     * @param p 処理対象の点または項。
     * @return 取得・生成した数値。
     */
    distance(p : Point | Vec2) : number {
        if(p instanceof Point){
            return this.position.distance(p.position);
        }
        else{
            return this.position.distance(p);
        }
    }

    /**
     * @brief 図形のドラッグ開始時の状態を保持する。
     * @param position 位置を表す二次元座標。
     */
    shapePointerdown(position : Vec2){
        this.positionSave = this.position.copy();
    }

    /**
     * @brief ドラッグの変位を図形へ反映する。
     * @param position 位置を表す二次元座標。
     * @param diff 変化量。
     * @details 所属先が一つなら支持直線・曲線へ位置を合わせる。二つ以上の所属先を持つ点は移動しない。自由点は開始位置とドラッグ変位から移動する。
     */
    shapePointermove(position : Vec2, diff : Vec2){
        const bounds = this.getBounds();

        if(2 <= bounds.length){
            return;
        }
        else if(bounds.length == 1){

            const bound = bounds[0];
            if(bound instanceof AbstractLine){

                this.setPosition(calcFootOfPerpendicular(position, bound));
            }
            else if(bound instanceof CircleArc){
                bound.adjustPosition(this, position);
            }
            else{
                throw new MyError();
            }
        }
        else{

            if(this.positionSave != undefined){

                this.setPosition(this.positionSave.add(diff));
            }
            else{
                this.setPosition(position);
            }
        }

        this.calc();
    }

    /**
     * @brief 図形のドラッグ終端を処理する。
     * @param position 位置を表す二次元座標。
     */
    shapePointerup(position : Vec2){
        this.positionSave = undefined;
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        if(this.bound instanceof AbstractLine){
            return this.textReading(TT("Draw a point on the line."));

        }
        else if(this.bound instanceof Circle){
            return this.textReading(TT("Draw a point on the circle."));
        }
        else if(this.bound instanceof Arc){
            return this.textReading(TT("Draw a point on the arc."));
        }
        else{
            return this.textReading(TT("Draw a point."));
        }
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        if(this.bound instanceof AbstractLine){
            addPointOnLines(this.env, this, this.bound);
        }
        else if(this.bound instanceof CircleArc){
            addPointOnCircleArcs(this.env, this, this.bound);
        }
        else if(this.bound != undefined){
            throw new MyError();
        }
    }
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
            throw new MyError("line kind is undefined.")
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
     * @brief 位置を支持直線または支持円へ補正する。
     * @param point 対象の点。
     * @param position 位置を表す二次元座標。
     */
    adjustPosition(point : Point, position : Vec2){
        const foot = calcFootOfPerpendicular(point.position, this);
        point.setPosition(foot);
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
     * @brief 点の所属がこの線または円・円弧に登録されているか調べる。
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
    pointB   : Point;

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
            throw new MyError();
        }

        switch(this.lineKind){
        case LineKind.ray:
        case LineKind.ray_reverse:
            return 0 <= n;

        case LineKind.line_segment:{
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
        return this.textReading(TT('Draw a line.'));
/*
        switch(this.lineKind){
        case LineKind.line:
            return new Reading(this, TT('Draw a line through two points.'), []);
        case LineKind.ray:
        case LineKind.ray_reverse:
            return new Reading(this, TT('Draw a half-line through two points.'), []);
        case LineKind.line_segment:
            return new Reading(this, TT('Draw a line segment through two points.'), []);
        default:
            throw new MyError();
        }
*/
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
        return new Reading(this, TT('Draw a line through a point that is parallel to another line.'), []);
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
 * @brief 中心点を持つ曲線の共通部分を表す。
 */
export abstract class CircleArcEllipse extends Shape {
    /**
     * @brief 中心点または中央の座標。
     */
    center : Point;

    /**
     * @brief 中心点を持つ曲線の共通部分を初期化する。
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
}

/**
 * @brief 円と円弧の共通部分を表す。
 */
export abstract class CircleArc extends CircleArcEllipse {
    /**
     * @brief 現在の定義から半径を求める。
     * @return 取得・生成した数値。
     */
    abstract radius() : number;

    /**
     * @brief 位置を支持直線または支持円へ補正する。
     * @param point 対象の点。
     * @param position 位置を表す二次元座標。
     */
    adjustPosition(point : Point, position : Vec2){
        const v = position.sub(this.center.position);
        const theta = Math.atan2(v.y, v.x);
        const x = this.radius() * Math.cos(theta);
        const y = this.radius() * Math.sin(theta);

        const new_pos = this.center.position.add( new Vec2(x, y) );
        point.setPosition(new_pos);
    }

    /**
     * @brief 点の所属がこの線または円・円弧に登録されているか調べる。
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
        return this.env.view!.isNear( Math.abs(r - this.radius()) );
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw() : void {
        this.env.view!.drawCircle(this, this.center.position, this.radius());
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
        return new Reading(this, TT('Draw a circle.'), []);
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
 * @brief 中心・軸上点・第二半径で定義する楕円を表す。
 */
export class Ellipse extends CircleArcEllipse {
    /**
     * @brief 楕円の第一軸を指定する点。
     */
    xPoint  : Point;
    /**
     * @brief 楕円の第二半径。
     */
    radiusY : number;

    /**
     * @brief 中心・軸上点・第二半径で定義する楕円を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 中心点または中央の座標。
         */
        center : Point,
        /**
         * @brief 楕円の第一軸を指定する点。
         */
        xPoint : Point,
        /**
         * @brief 楕円の第二半径。
         */
        radiusY : number }){
        super(env, obj);
        this.xPoint  = obj.xPoint;
        this.radiusY = obj.radiusY;
    }


    /**
     * @brief 楕円の第二半径を変更する。
     * @param radiusY 楕円の第二半径。
     */
    setRadiusY(radiusY : number){
        this.radiusY = radiusY;
        this.env.view!.dirty = true;
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.xPoint);
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.center, this.xPoint ]);
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw() : void {
        const radius_x = this.xPoint.position.distance(this.center.position);

        const center_to_x = this.xPoint.sub(this.center)
        const rotation = Math.atan2(- center_to_x.y, center_to_x.x);

        const color = this.modeColor();
        const line_width = (this.isOver || this.mode != ShapeMode.none ? 3 : 1);

        this.env.view!.drawEllipse(this.center.position, radius_x, this.radiusY, rotation, color, line_width);
    }
}

/**
 * @brief 円弧の型を表す。
 */
export abstract class Arc extends CircleArc {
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
        if(this.env.view!.isNear( Math.abs(r - this.radius()) )){

            const v = position.sub(this.center.position);
            let theta = Math.atan2(v.y, v.x);

            const [startAngle, endAngle] = Arc__getAngles(this.center, this.pointA, this.pointB);

            return isBetweenAngles(startAngle, theta, endAngle);
        }

        return false;
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw(): void {
        const [startAngle, endAngle] = Arc__getAngles(this.center, this.pointA, this.pointB);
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
        return new Reading(this, TT('Draw an arc.'), [ ]);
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
        endAngle : number  }){
        super(env, obj);
        this.startAngle   = obj.startAngle;
        this.endAngle     = obj.endAngle;

        this.pointA = Point__zero(env);
        this.pointB = Point__zero(env);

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
        if(this.env.entity.MathEntity__orderSet.has(this)){
            return;
        }

        this.order = this.env.entity.MathEntity__orderSet.size;
        this.env.entity.MathEntity__orderSet.add(this);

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
     * @brief 位置を支持直線または支持円へ補正する。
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
            this.endAngle   = theta;
        }

        const new_pos = this.positionFromAngle(theta);
        point.setPosition(new_pos);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(){
        this.pointA.setPosition( this.positionFromAngle(this.startAngle) )
        this.pointB.setPosition( this.positionFromAngle(this.endAngle) )
    }

    /**
     * @brief 指定距離または位置が選択のしきい値内か調べる。
     * @param position 位置を表す二次元座標。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        const r = position.distance(this.center.position);
        if(this.env.view!.isNear( Math.abs(r - this.radius()) )){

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
        return new Reading(this, TT("Draw an arc with the same radius."), [ ]);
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
        endAngle : number  }){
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
        endAngle : number  }){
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

/**
 * @brief 頂点と辺を持つ多角形を表す。
 */
export class Polygon extends Shape {
    /**
     * @brief 入力または定義に使う頂点列。
     */
    points : Point[];
    /**
     * @brief 辺または選択された線の列。
     */
    lines  : AbstractLine[];
    /**
     * @brief 等積を示す塗り・ハッチングのマーク番号。0はマークなし。
     */
    areaMark : number = 0;

    /**
     * @brief 頂点と辺を持つ多角形を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 入力または定義に使う頂点列。
         */
        points : Point[],
        /**
         * @brief 辺または選択された線の列。
         */
        lines : AbstractLine[] }){
        super(env, obj);
        this.points = obj.points;
        this.lines  = obj.lines;
    }


    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat(this.lines).concat(this.points);
    }

    /**
     * @brief 塗り表示用に多角形の頂点を内側へ移動した座標を求める。
     * @return 取得・生成した二次元ベクトルの配列。
     */
    shrinkPoints() : Vec2[] {
        const positions = this.points.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した二次元ベクトル。
             */
            x => x.position);

        let center = positions[0];
        positions.slice(1).forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した二次元ベクトル。
             */
            x => center = center.add(x));

        center = center.mul(1 / positions.length);

        const shrinked_positions : Vec2[] = [];
        for(const position of positions){
            const v = position.sub(center);
            const len = v.len();
            const diff = this.env.view!.fromXPixScale(1 * OverLineWidth);
            const shrinked_v = v.unit().mul(len - diff);
            const new_position = center.add(shrinked_v);
            shrinked_positions.push(new_position);
        }

        return shrinked_positions;
    }

    /**
     * @brief 多角形の面積を靴紐公式で計算する。
     * @return 符号なしの面積。
     */
    area() : number {
        const n = this.points.length;
        if(n < 3){
            return 0;
        }

        let sum = 0;
        for(let i = 0; i < n; i++){
            const p1 = this.points[i].position;
            const p2 = this.points[(i + 1) % n].position;
            sum += p1.x * p2.y - p2.x * p1.y;
        }

        return Math.abs(sum) * 0.5;
    }

    /**
     * @brief 多角形の重心を計算する。
     * @return 頂点の算術平均座標。
     */
    centroid() : Vec2 {
        let sum = Vec2.zero();
        for(const p of this.points){
            sum = sum.add(p.position);
        }
        return sum.mul(1 / Math.max(1, this.points.length));
    }

    /**
     * @brief 指定座標が多角形の内部にあるか調べる。
     * @param position 判定する二次元座標。
     * @return 内部にあればtrue、それ以外はfalse。
     */
    containsPoint(position : Vec2) : boolean {
        const n = this.points.length;
        if(n < 3){
            return false;
        }

        let inside = false;
        for(let i = 0, j = n - 1; i < n; j = i++){
            const pi = this.points[i].position;
            const pj = this.points[j].position;
            const intersect = ((pi.y > position.y) != (pj.y > position.y))
                && (position.x < (pj.x - pi.x) * (position.y - pi.y) / (pj.y - pi.y) + pi.x);
            if(intersect){
                inside = !inside;
            }
        }

        return inside;
    }

    /**
     * @brief 指定位置が多角形の内部にあるか調べる。
     * @param position 位置を表す二次元座標。
     * @return 内部にある場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        return this.containsPoint(position);
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw(): void {
        const color = this.modeColor();
        const rawPositions = this.points.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した二次元ベクトル。
             */
            x => x.position);

        if([ShapeMode.target1, ShapeMode.target2].includes(this.mode)){
            this.env.view!.drawPolygonRaw(rawPositions, color, NaN, true);

            return;
        }

        if(this.areaMark > 0){
            this.env.view!.drawPolygonHatch(rawPositions, color, this.areaMark);
        }

        const radius = (this.mode == ShapeMode.none ? 1 : 2) * this.env.pointRadius!;

        let positions : Vec2[];
        if(this.mode == ShapeMode.none){
            positions = rawPositions;
        }
        else{
            positions = this.shrinkPoints();
        }

        for(const position of positions){
            this.env.view!.drawCircleRaw(position, radius, color);
        }

        const line_width = (this.mode == ShapeMode.none ? defaultLineWidth : OverLineWidth);
        this.env.view!.drawPolygonRaw(positions, color, line_width, false);
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(... this.points, ... this.lines);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        switch(this.points.length){
        case 3:
            return new Reading(this, TT('Draw a triangle.'), []);
        case 4:
            return new Reading(this, TT('Draw a quadrilateral.'), []);
        }

        throw new MyError();
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        this.points.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.setRelations());
        this.lines.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.setRelations());

        const num_points = this.points.length;
        const lines = range(num_points).map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param i 対象の添字。
             * @return 取得・生成した基準点と方向を持つ線。
             */
            i => getCommonLineOfPoints(this.env, this.points[i], this.points[(i + 1) % num_points])) as AbstractLine[];
        if(lines.some(
            /**
             * @brief 条件を満たす要素があるか調べるための判定を行う。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x == undefined)){
            this.lines.forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 */
                x => x.setRelations());

            throw new MyError();
        }

        if(range(this.points.length).some(
            /**
             * @brief 条件を満たす要素があるか調べるための判定を行う。
             * @param i 対象の添字。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            i => lines[i] != this.lines[i])){
            // msg(`modify lines of ${this.id}:${this.constructor.name}`);
            this.lines = lines;
        }
    }

    /**
     * @brief 頂点集合または対象が等しいか調べる。
     * @param polygon 対象の多角形。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isEqual(polygon : Polygon) : boolean {
        return areSetsEqual(this.points, polygon.points);
    }
}

/**
 * @brief 三角形を表す。
 */
export class Triangle extends Polygon {

    /**
     * @brief 三角形の頂点IDを順序付きのキーへ変換する。
     * @return 取得・生成した文字列。
     */
    key() : string {
        return this.points.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した文字列。
             */
            x => `${x.id}`).join(":");
    }

}

/**
 * @brief 四角形を表す。
 */
export class Quadrilateral extends Polygon {
}

console.log(`Loaded: shape`);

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
export function makeRay(env: Env, pointA: Point, pointB: Point) : LineByPoints{
    return new LineByPoints(env, { lineKind : LineKind.ray, pointA, pointB });
}

/**
 * @brief 指定座標に新しい点を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param position 位置を表す二次元座標。
 * @return 取得・生成した座標と所属先を持つ点。
 */
export function Point__fromArgs(env: Env, position : Vec2) : Point {
    return new Point(env,  { position } );
}

/**
 * @brief 作図要素を依存順序で並べた配列を得る。
 * @param shapes 対象となる作図要素の配列。
 * @return 取得・生成したの配列。
 */
export function sortShape<T>(shapes : T[]) : T[] {
    return shapes.slice().sort(
        /**
         * @brief 二要素を比較し、並べる順序を決める。
         * @param a 一方の値。
         * @param b 他方の値。
         * @return 取得・生成した数値。
         */
        (a:T, b:T) => (a as Shape).order - (b as Shape).order);
}

/**
 * @brief 依存順序で最後の作図要素を選ぶ。
 * @param shapes 対象となる作図要素の配列。
 * @return 所属Viewにある最後の要素。
 */
export function lastShape<T>(shapes : T[]) : T {
    const sorted_shapes = sortShape<T>(shapes);

    return lastItem(sorted_shapes);
}

/**
 * @brief 等積の多角形ペアに共通のハッチングマーク番号を割り当てる。
 * @param env 状態と表示を所有する作図環境。
 * @param polygons 対象の多角形配列。
 */
export function Polygon__setEqualAreaMarks(env: Env, polygons : Polygon[]) : void {
    const existingMark = Math.max(...polygons.map(
        /**
         * @brief 多角形の現在の面積マーク番号を取得する。
         * @param p 対象の多角形。
         * @return 面積マーク番号。
         */
        p => p.areaMark));
    let mark = existingMark;
    if(mark == 0){
        const allPolys = env.view!.allRealShapes().filter(
            /**
             * @brief Polygonインスタンスのみを残す。
             * @param x 判定対象の図形。
             * @return areaMarkを持つ多角形ならtrue。
             */
            x => "areaMark" in x) as Polygon[];
        const maxMark = allPolys.reduce(
            /**
             * @brief 最大の面積マーク番号を求める。
             * @param acc 現在の最大値。
             * @param p 対象の多角形。
             * @return 更新後の最大値。
             */
            (acc, p) => Math.max(acc, p.areaMark), 0);
        mark = maxMark + 1;
    }

    for(const poly of polygons){
        poly.areaMark = mark;
    }
}
