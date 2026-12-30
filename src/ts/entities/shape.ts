/**
 * @file src/ts/entities/shape.ts
 * @brief 図形基底クラスShapeと点クラスPointおよび基本ユーティリティを定義する。
 */
import type { Env } from "../core/env";
import { lastItem, Reading, SakuzuError, token, TT, Vec2 } from "@i18n";
import { defaultLineWidth, fgColor, getModeColor, modePointRadius, OverLineWidth } from "../core/display_settings";
import { ShapeMode } from "../core/enums";
import { MathEntity } from "../core/entity_base";
import { getCircleArcsByPoint, getLinesByPoint } from "../relations/relations";
import type { CircleArc } from "./circle";
import type { Constraint } from "./constraint";
import type { AbstractLine } from "./line";

/**
 * @brief 対象が座標と所属先を持つ点かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isPoint(obj : any) : obj is Point {
    return obj instanceof Point;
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
 * @brief 二要素の識別子を順序に依存しない組のキーへ変換する。
 * @param a 一方の値。
 * @param b 他方の値。
 * @return 取得・生成した文字列。
 */
export function pairKey(a : MathEntity, b : MathEntity) : string {
    return a.id <= b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
}

/**
 * @brief 原点に新しい点を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @return 取得・生成した座標と所属先を持つ点。
 */
export function createOriginPoint(env: Env) : Point {
    return createPointAt(env, Vec2.zero());
}

/**
 * @brief 指定座標に新しい点を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param position 位置を表す二次元座標。
 * @return 取得・生成した座標と所属先を持つ点。
 */
export function createPointAt(env: Env, position : Vec2) : Point {
    return new Point(env, { position });
}

/**
 * @brief 作図要素を依存順序で並べた配列を得る。
 * @param shapes 対象となる作図要素の配列。
 * @return 取得・生成した配列。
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

    /**
     * @brief 所属点ドラッグ時にこの図形上へ点の座標を補正する。
     * @param point 対象の点。
     * @param position ドラッグ先の二次元座標。
     */
    moveBoundPoint(point : Point, position : Vec2) : void {
        throw new SakuzuError();
    }

    /**
     * @brief この図形に所属する点の読み上げ文を生成する。
     * @param point 対象の点。
     * @return 所属先に応じた読み上げ文。未対応ならundefined。
     */
    boundPointReading(point : Point) : Reading | undefined {
        return undefined;
    }

    /**
     * @brief この図形への点の所属関係を所属Envへ登録する。
     * @param point 対象の点。
     */
    registerBoundPoint(point : Point) : void {
        throw new SakuzuError();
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
     * @return 取得・生成した配列。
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
            bounds[0].moveBoundPoint(this, position);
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
        if(this.bound != undefined){
            const reading = this.bound.boundPointReading(this);
            if(reading != undefined){
                return reading;
            }
        }
        return this.textReading(TT("Draw a point."));
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        if(this.bound != undefined){
            this.bound.registerBoundPoint(this);
        }
    }
}

console.log(`Loaded: shape`);
