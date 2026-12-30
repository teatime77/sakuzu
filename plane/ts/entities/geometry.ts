/**
 * @file plane/ts/entities/geometry.ts
 * @brief 垂線・交点の構成図形と、属性変更を補間するアニメーションを定義する。
 */
import type { Env } from "../core/env";
import type { AbstractSpeech } from "@i18n";
import { MyError, PlayMode, Reading, TT, Vec2, msg, sleep } from "@i18n";
import type { ShapeMode } from "../core/enums";
import { calcFootOfPerpendicular, calcLineLineIntersection } from "../core/geometry_math";
import type { Widget } from "../core/json";
import { MathEntity } from "../core/json";
import { setProperty } from "../ui/property_context";
import { addPerpendicularPairs, addPointOnCircleArcs, addPointOnLines } from "../relations/relations";
import type { CircleArc } from "./shape";
import { AbstractLine, Arc, Circle, Point, Shape } from "./shape";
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
        return new Reading(this, TT('Draw a perpendicular line.'), []);
    }
}

/**
 * @brief 二線の交点を表す。
 */
export class LineLineIntersection extends Point {
    /**
     * @brief 一方の線。
     */
    lineA : AbstractLine;
    /**
     * @brief 他方の線。
     */
    lineB : AbstractLine;

    /**
     * @brief 二線の交点を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 位置を表す二次元座標。
         */
        position : Vec2,
        /**
         * @brief 一方の線。
         */
        lineA:AbstractLine,
        /**
         * @brief 他方の線。
         */
        lineB:AbstractLine }) {
        super(env, obj)
        this.lineA = obj.lineA;
        this.lineB = obj.lineB;

        this.calc();
    }


    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return [ this.lineA, this.lineB ];
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(){
        const position = calcLineLineIntersection(this.lineA, this.lineB);

        this.setPosition(position);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        return new Reading(this, TT('There is one intersection between the two lines.'), []);
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addPointOnLines(this.env, this, this.lineA);
        addPointOnLines(this.env, this, this.lineB);
    }
}

/**
 * @brief 線と支持円の二交点を表す。
 * @details 有限の線分や円弧の角度範囲ではなく、支持する直線と円の交点を計算する。接すると二点は同位置になる。交点がない入力では例外を送出する。
 */
export class LineArcIntersection extends Shape {
    /**
     * @brief 参照する線。
     */
    line : AbstractLine;
    /**
     * @brief 交点計算などで参照する円または円弧。
     */
    arc  : CircleArc;
    /**
     * @brief 基準となる端点。
     */
    pointA : Point;
    /**
     * @brief もう一方の端点。
     */
    pointB : Point;

    /**
     * @brief 線と支持円の二交点を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 参照する線。
         */
        line:AbstractLine,
        /**
         * @brief 交点計算などで参照する円または円弧。
         */
        arc:CircleArc,
        /**
         * @brief 基準となる端点。
         */
        pointA : Point,
        /**
         * @brief もう一方の端点。
         */
        pointB : Point }){
        super(env, obj);

        this.line   = obj.line;
        this.arc    = obj.arc;
        this.pointA = obj.pointA;
        this.pointB = obj.pointB;

        this.calc();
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
        return [ this.line, this.arc ];
    }

    /**
     * @brief 表示上の強調状態を変更する。
     * @param mode 設定または実行するモード。
     */
    setMode(mode : ShapeMode){
        this.pointA.setMode(mode);
        this.pointB.setMode(mode);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(){

        // 円/弧の中心
        const center = this.arc.center;

        // 円/弧の中心から線分に垂線をおろして、その足をfootとする。
        const foot = calcFootOfPerpendicular(center.position, this.line);

        // 円/弧の中心から垂線の足までの距離。
        const h = foot.sub(center.position).len();

        // 円/弧の半径
        let r = this.arc.radius();

        if(r < h ){
            // 半径が垂線の足までの距離より小さい場合

            throw new MyError();
        }

        // 垂線の足から交点までの距離
        let t = Math.sqrt(r*r - h * h);

        // 線分の単位方向ベクトル
        this.line.calc();
        let e = this.line.e;

        // 交点の座標
        let positionA = foot.add(e.mul(t));
        let positionB = foot.add(e.mul(-t));

        this.pointA.setPosition(positionA);
        this.pointB.setPosition(positionB);
    }

    /**
     * @brief 現在の形状と表示属性に従って描画するための拡張点を提供する。既定では何もしない。
     */
    draw() : void {
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        if(this.arc instanceof Circle){

            return new Reading(this, TT('Find the intersection of the circle and the line.'), []);
        }
        else if(this.arc instanceof Arc){

            return new Reading(this, TT('Find the intersection of the arc and the line.'), []);
        }
        else{
            throw new MyError();
        }
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        addPointOnLines(this.env, this.pointA, this.line);
        addPointOnLines(this.env, this.pointB, this.line);

        addPointOnCircleArcs(this.env, this.pointA, this.arc);
        addPointOnCircleArcs(this.env, this.pointB, this.arc);
    }
}

/**
 * @brief 二つの支持円の交点を表す。
 * @details 円弧の角度範囲による絞込みは行わず、二つの支持円の交点を生成する。
 */
export class ArcArcIntersection extends Shape {
    /**
     * @brief 交点を求める一方の円または円弧。
     */
    arc1 : CircleArc;
    /**
     * @brief 交点を求める他方の円または円弧。
     */
    arc2 : CircleArc;
    /**
     * @brief 基準となる端点。
     */
    pointA : Point;
    /**
     * @brief もう一方の端点。
     */
    pointB : Point;

    /**
     * @brief 二つの支持円の交点を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 交点を求める一方の円または円弧。
         */
        arc1:CircleArc,
        /**
         * @brief 交点を求める他方の円または円弧。
         */
        arc2:CircleArc,
        /**
         * @brief 基準となる端点。
         */
        pointA : Point,
        /**
         * @brief もう一方の端点。
         */
        pointB : Point }){
        super(env, obj);

        this.arc1   = obj.arc1;
        this.arc2   = obj.arc2;
        this.pointA = obj.pointA;
        this.pointB = obj.pointB;

        this.calc();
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
        return [ this.arc1, this.arc2 ];
    }

    /**
     * @brief 表示上の強調状態を変更する。
     * @param mode 設定または実行するモード。
     */
    setMode(mode : ShapeMode){
        this.pointA.setMode(mode);
        this.pointB.setMode(mode);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(){
        // 円/弧の中心
        const c1 = this.arc1.center;
        const c2 = this.arc2.center;

        // 円/弧の半径
        const r1 = this.arc1.radius();
        const r2 = this.arc2.radius();

        // 円/弧の中心の距離
        const L = c1.position.distance(c2.position);

        // r1*r1 - t*t = r2*r2 - (L - t)*(L - t)
        //             = r2*r2 - L*L + 2Lt - t*t
        // r1*r1 = r2*r2 - L*L + 2Lt
        const t = (r1*r1 - r2*r2 + L*L)/ (2 * L);

        // 円/弧の交点から、円/弧の中心を結ぶ直線におろした垂線の長さの二乗
        const h2 = r1*r1 - t*t;
        if(h2 < 0){
            throw new MyError();
        }

        const h = Math.sqrt(h2);

        // c1→c2の単位ベクトル
        const e1 = c2.sub(c1).unit();

        // e1の法線ベクトル
        const e2 = new Vec2(- e1.y, e1.x);

        // 円/弧の交点から、円/弧の中心を結ぶ直線におろした垂線の足
        const foot = c1.position.add(e1.mul(t));

        // 交点の座標
        let positionA = foot.add(e2.mul(h));
        let positionB = foot.add(e2.mul(-h));

        this.pointA.setPosition(positionA);
        this.pointB.setPosition(positionB);
    }

    /**
     * @brief 現在の形状と表示属性に従って描画するための拡張点を提供する。既定では何もしない。
     */
    draw() : void {
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        if(this.arc1 instanceof Circle && this.arc2 instanceof Circle){
            return new Reading(this, TT('Find the intersection of two circles.'), []);
        }
        else if(this.arc1 instanceof Arc && this.arc2 instanceof Arc){
            return new Reading(this, TT('Find the intersection of two arcs.'), []);
        }
        else{
            return new Reading(this, TT('Find the intersection of the circle and the arc.'), []);
        }
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        addPointOnCircleArcs(this.env, this.pointA, this.arc1);
        addPointOnCircleArcs(this.env, this.pointB, this.arc1);

        addPointOnCircleArcs(this.env, this.pointA, this.arc2);
        addPointOnCircleArcs(this.env, this.pointB, this.arc2);
    }
}

/**
 * @brief 属性の変更前後の値を表す。
 */
export class PropertyChange {
    /**
     * @brief 属性を変更する対象要素。
     */
    widget : Widget;
    /**
     * @brief 変更する属性の名前。
     */
    propertyName : string;
    /**
     * @brief 変更前の値。
     */
    oldValue : any;
    /**
     * @brief 変更後の値。
     */
    newValue : any;

    /**
     * @brief 属性の変更前後の値を初期化する。
     * @param obj 変換・探索・復元する値。
     */
    constructor(obj : {
        /**
         * @brief 属性を変更する対象要素。
         */
        widget : Widget,
        /**
         * @brief 変更する属性の名前。
         */
        propertyName : string,
        /**
         * @brief 変更前の値。
         */
        oldValue : any,
        /**
         * @brief 変更後の値。
         */
        newValue : any }){
        this.widget = obj.widget;
        this.propertyName = obj.propertyName;
        this.oldValue = obj.oldValue;
        this.newValue = obj.newValue;
    }


    /**
     * @brief 記録した変更前の値を対象属性へ戻す。
     */
    restore(){
        setProperty(this.widget, this.propertyName, this.oldValue);
    }
}

/**
 * @brief 点の属性変更を補間するアニメーションを表す。
 */
export class Motion extends MathEntity {
    /**
     * @brief アニメーションで補間する属性変更の列。
     */
    propertyChanges : PropertyChange[] = [];

    /**
     * @brief 点の属性変更を補間するアニメーションを初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief アニメーションで補間する属性変更の列。
         */
        propertyChanges : PropertyChange[] }){
        super(env, obj);
        this.propertyChanges = obj.propertyChanges;
    }


    /**
     * @brief 対象属性の変更前後の値をアニメーションへ追加する。
     * @param widget 属性を変更する要素。
     * @param propertyName 変更する属性の名前。
     * @param oldValue 変更前の値。
     * @param newValue 変更後の値。
     */
    addPropertyChange(widget : Widget, propertyName : string, oldValue : any, newValue : any){
        msg(`add Property Change ${propertyName} ${oldValue}=>${newValue}`);
        this.propertyChanges.push( new PropertyChange({ widget, propertyName, oldValue, newValue }) );
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     */
    reading(): Reading {
        throw new MyError();
    }

    /**
     * @brief 点の位置の変更を経過時間に応じて補間する。
     * @param speech 説明の読み上げに使う音声。
     * @details 経過時間を3000msで割った比率で補間し、早送りでは比率を3倍にする。終了時の値を別途newValueへ確定する処理はない。
     */
    async animate(speech : AbstractSpeech){
        const startTime = Date.now();
        while(true){
            const endTime = Date.now();
            let rate = (endTime - startTime) / 3000;
            if(this.env.getPlayMode() == PlayMode.fastForward){
                rate *= 3;
            }
            if(1 < rate){
                break;
            }

            for(const property_change of this.propertyChanges){

                if(property_change.widget instanceof Point && property_change.propertyName == "position"){
                    const point = property_change.widget;

                    const midway_position = Vec2.interpolate(property_change.oldValue, property_change.newValue, rate);
                    point.setPosition(midway_position);
                }
            }

            this.env.view!.dirty = true;
            this.env.view!.updateShapes();
            await sleep(10);
        }
    }

    /**
     * @brief 変更一覧を逆順にして変更前の属性値へ戻す。
     */
    restorePropertyChanges(){
        this.propertyChanges.reverse().forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.restore());
    }
}

console.log(`Loaded: geometry`);

/**
 * @brief 対象が点の属性変更を補間するアニメーションかどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isMotion(obj : any) : obj is Motion {
    return obj instanceof Motion;
}
