/**
 * @file plane/ts/geometry.ts
 * @brief 中点・交点・垂線・接線などの構成図形と、属性変更のアニメーション。
 */
import type { MathEntityJSON } from "./shape_json";
import type { MathGraphWriter } from "./math_storage";
import { writeStoredValue } from "./value_storage";
import { getPlayMode } from "./play_mode";
import type { Env } from "./env";
import type { AbstractSpeech } from "@i18n";
import { MyError, PlayMode, Reading, TT, Vec2, msg, sleep } from "@i18n";
import type { ShapeMode } from "./enums";
import { calcCirclePointTangent, calcFootOfPerpendicular, calcLineLineIntersection } from "./geometry_math";
import type { Widget } from "./json";
import { MathEntity } from "./json";
import { setProperty } from "./property_context";
import { addPerpendicularPairs, addPointOnCircleArcs, addPointOnLines, getCommonLineOfPoints, getCommonPointOfLines } from "./relations";
import type { CircleArc, LineByPoints } from "./shape";
import { AbstractLine, Arc, Circle, Point, Point__zero, Shape, makeLineSegment } from "./shape";
/**
 * @brief 二点の中間位置から計算する中点。
 */
export class Midpoint extends Point {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("Midpoint"),
            className: "Midpoint",
            position: {x: this.position.x, y: this.position.y},
            ...(this.bound ? {bound: this.bound.id} : {}),
            pointA: this.pointA.id,
            pointB: this.pointB.id,
        };
    }

    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA   : Point;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB   : Point;

    /**
     * @brief Midpointの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 対象の位置。
         */
        position : Vec2,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA: Point,
        /**
         * @brief 定義に用いる二つ目の点。
         */
        pointB: Point }){
        super(env, obj);
        this.pointA = obj.pointA;
        this.pointB = obj.pointB;

        this.calc();
    }


    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.pointA, this.pointB ]);
    }

    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA, this.pointB);
    }

    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
     */
    calc(){
        const position = this.pointA.add(this.pointB).mul(0.5);
        this.setPosition(position);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading() : Reading {
        return new Reading(this, TT('Find the midpoint of two points.'), []);
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        const line = getCommonLineOfPoints(this.env, this.pointA, this.pointB);
        if(line != undefined){
            // msg(`add mid point On Lines point:${this.id} line:${line.id}`);
            addPointOnLines(this.env, this, line);
        }
    }
}

/**
 * @brief 参照直線に垂直な方向を持つ直線の基底。
 */
abstract class AbstractPerpendicularLine extends AbstractLine {
    /**
     * @brief 定義の参照元となる直線。
     */
    line: AbstractLine;

    /**
     * @brief AbstractPerpendicularLineの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 直線・半直線・線分を区別する種類。
         */
        lineKind : number,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA : Point,
        /**
         * @brief 定義の参照元となる直線。
         */
        line : AbstractLine }){
        super(env, obj);

        this.line = obj.line;
    }


    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addPerpendicularPairs(this.env, this, this.line);
    }
}

/**
 * @brief 指定点から参照直線へ下ろした垂線とその足。
 */
export class FootOfPerpendicular extends AbstractPerpendicularLine {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("FootOfPerpendicular"),
            className: "FootOfPerpendicular",
            lineKind: this.lineKind,
            pointA: this.pointA.id,
            line: this.line.id,
            foot: this.foot.id,
        };
    }

    /**
     * @brief 直線へ下ろした垂線の足。
     */
    foot : Point;

    /**
     * @brief FootOfPerpendicularの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 直線・半直線・線分を区別する種類。
         */
        lineKind : number,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA : Point,
        /**
         * @brief 定義の参照元となる直線。
         */
        line : AbstractLine,
        /**
         * @brief 直線へ下ろした垂線の足。
         */
        foot : Point }){
        super(env, obj);
        this.foot = obj.foot;

        this.calc();
    }


    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.line, this.foot);
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.line ]);
    }

    /**
     * @brief 選択・依存・対象などの表示モードを設定する。
     * @param mode 図形の選択・強調表示の状態。
     */
    setMode(mode : ShapeMode){
        super.setMode(mode);
        this.foot.setMode(mode);
    }

    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
     */
    calc(){
        const foot_pos = calcFootOfPerpendicular(this.pointA.position, this.line);
        this.foot.setPosition(foot_pos);

        this.e = this.line.e.rot90().unit();
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        this.env.view!.drawLineWith2Points(this, this.foot);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading() : Reading {
        return new Reading(this, TT('Draw a perpendicular line from the point to the line.'), []);
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addPointOnLines(this.env, this.foot, this);
        addPointOnLines(this.env, this.foot, this.line);
    }
}

/**
 * @brief 指定点を通り、参照直線と垂直な直線。
 */
export class PerpendicularLine extends AbstractPerpendicularLine {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("PerpendicularLine"),
            className: "PerpendicularLine",
            lineKind: this.lineKind,
            pointA: this.pointA.id,
            line: this.line.id,
        };
    }


    /**
     * @brief PerpendicularLineの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 直線・半直線・線分を区別する種類。
         */
        lineKind : number,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA : Point,
        /**
         * @brief 定義の参照元となる直線。
         */
        line : AbstractLine }){
        super(env, obj);

        this.calc();
    }


    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
     */
    calc(){
        this.e = this.line.e.rot90().unit();
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading() : Reading {
        return new Reading(this, TT('Draw a perpendicular line.'), []);
    }
}

/**
 * @brief 二直線の交点として定まる点。
 */
export class LineLineIntersection extends Point {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("LineLineIntersection"),
            className: "LineLineIntersection",
            position: {x: this.position.x, y: this.position.y},
            ...(this.bound ? {bound: this.bound.id} : {}),
            lineA: this.lineA.id,
            lineB: this.lineB.id,
        };
    }

    /**
     * @brief 定義に用いる一つ目の直線。
     */
    lineA : AbstractLine;
    /**
     * @brief 定義に用いる二つ目の直線。
     */
    lineB : AbstractLine;

    /**
     * @brief LineLineIntersectionの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 対象の位置。
         */
        position : Vec2,
        /**
         * @brief 定義に用いる一つ目の直線。
         */
        lineA:AbstractLine,
        /**
         * @brief 定義に用いる二つ目の直線。
         */
        lineB:AbstractLine }) {
        super(env, obj)
        this.lineA = obj.lineA;
        this.lineB = obj.lineB;

        this.calc();
    }


    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return [ this.lineA, this.lineB ];
    }

    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
     */
    calc(){
        const position = calcLineLineIntersection(this.lineA, this.lineB);

        this.setPosition(position);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        return new Reading(this, TT('There is one intersection between the two lines.'), []);
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addPointOnLines(this.env, this, this.lineA);
        addPointOnLines(this.env, this, this.lineB);
    }
}

/**
 * @brief 直線と円弧の交点を保持する構成要素。
 */
export class LineArcIntersection extends Shape {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("LineArcIntersection"),
            className: "LineArcIntersection",
            line: this.line.id,
            arc: this.arc.id,
            pointA: this.pointA.id,
            pointB: this.pointB.id,
        };
    }

    /**
     * @brief 定義の参照元となる直線。
     */
    line : AbstractLine;
    /**
     * @brief 交点計算に用いる円または円弧。
     */
    arc  : CircleArc;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA : Point;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB : Point;

    /**
     * @brief LineArcIntersectionの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 定義の参照元となる直線。
         */
        line:AbstractLine,
        /**
         * @brief 交点計算に用いる円または円弧。
         */
        arc:CircleArc,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA : Point,
        /**
         * @brief 定義に用いる二つ目の点。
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
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA, this.pointB);
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return [ this.line, this.arc ];
    }

    /**
     * @brief 選択・依存・対象などの表示モードを設定する。
     * @param mode 図形の選択・強調表示の状態。
     */
    setMode(mode : ShapeMode){
        this.pointA.setMode(mode);
        this.pointB.setMode(mode);
    }

    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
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
     * @brief 交点の集合自体のcanvas描画は行わない。
     */
    draw() : void {
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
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
     * @brief この図形が定める幾何関係を所属環境へ登録する。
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
 * @brief 二つの円弧の交点を保持する構成要素。
 */
export class ArcArcIntersection extends Shape {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ArcArcIntersection"),
            className: "ArcArcIntersection",
            arc1: this.arc1.id,
            arc2: this.arc2.id,
            pointA: this.pointA.id,
            pointB: this.pointB.id,
        };
    }

    /**
     * @brief 交点計算に用いる一つ目の円弧。
     */
    arc1 : CircleArc;
    /**
     * @brief 交点計算に用いる二つ目の円弧。
     */
    arc2 : CircleArc;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA : Point;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB : Point;

    /**
     * @brief ArcArcIntersectionの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 交点計算に用いる一つ目の円弧。
         */
        arc1:CircleArc,
        /**
         * @brief 交点計算に用いる二つ目の円弧。
         */
        arc2:CircleArc,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA : Point,
        /**
         * @brief 定義に用いる二つ目の点。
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
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA, this.pointB);
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return [ this.arc1, this.arc2 ];
    }

    /**
     * @brief 選択・依存・対象などの表示モードを設定する。
     * @param mode 図形の選択・強調表示の状態。
     */
    setMode(mode : ShapeMode){
        this.pointA.setMode(mode);
        this.pointB.setMode(mode);
    }

    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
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
     * @brief 交点の集合自体のcanvas描画は行わない。
     */
    draw() : void {
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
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
     * @brief この図形が定める幾何関係を所属環境へ登録する。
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
 * @brief 接点と接線を構成する要素の基底。
 */
export abstract class Tangent extends Shape {

}

/**
 * @brief 二円の共通接線と対応する接点。
 */
export class CircleCircleTangent extends Tangent {
    /**
     * @brief 円・相似中心・線を保存IDで参照する。線の端点と点のラベルは各要素が保存する。
     * @return 図形の属性と参照を保存するJSONデータ。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("CircleCircleTangent"),
            className: "CircleCircleTangent",
            circle1: this.circle1.id,
            circle2: this.circle2.id,
            point: this.point.id,
            lines: this.lines.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param line 処理対象の直線。
                 * @return 生成または取得した文字列。
                 */
                line => line.id),
        };
    }
    /**
     * @brief 接線を求める一つ目の円。
     */
    circle1 : Circle;
    /**
     * @brief 接線を求める二つ目の円。
     */
    circle2 : Circle;

    /**
     * @brief 定義または操作の対象となる点。
     */
    point   : Point;
    /**
     * @brief 図形を構成する直線の並び。
     */
    lines   : LineByPoints[] = [];

    /**
     * @brief 通常作図では相似中心と二本の線を生成し、図形JSONの復元では渡された要素を再利用する。
     * shape_storage.tsが円・点・線・端点・ラベルを保存IDで一度だけ復元して渡す。
     * 相似中心の既定名は新規生成時だけ設定し、復元した名前とラベルを上書きしない。
     * 復元では保存された円と線の対応順を保ち、半径の大小が後で変わっていても並べ替えない。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 接線を求める一つ目の円。
         */
        circle1 : Circle,
        /**
         * @brief 接線を求める二つ目の円。
         */
        circle2 : Circle,
        /**
         * @brief 復元済みの相似中心。省略時だけ新しい点を作る。
         */
        point?: Point,
        /**
         * @brief 復元済みの二本の接線。端点も各線の参照をそのまま使う。
         */
        lines?: LineByPoints[] }){
        super(env, obj);
        if(obj.lines !== undefined || obj.circle1.radius() <= obj.circle2.radius()){

            this.circle1 = obj.circle1;
            this.circle2 = obj.circle2;
        }
        else{

            this.circle1 = obj.circle2;
            this.circle2 = obj.circle1;
        }

        if(obj.point != undefined){
            this.point = obj.point;
        }
        else{
            this.point = Point__zero(env);
        }

        if(obj.lines != undefined){
            this.lines = obj.lines;
        }
        else{
            const line_a = makeLineSegment(env,  Point__zero(env), Point__zero(env));
            const line_b = makeLineSegment(env,  Point__zero(env), Point__zero(env));
            this.lines = [ line_a, line_b ];
        }

        this.calc();
        if (obj.point === undefined) {
            // 従来の操作再生とIDの生成順を合わせ、線の生成・計算の後でラベルを作る。
            this.point.setName("点");
        }
    }


    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.point);
        this.lines.forEach(
            /**
             * @brief 自身と所有する数学的要素を指定配列へ追加する。
             * @param line 処理対象の直線。
             */
            line => line.getAllShapes(shapes));
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.circle1, this.circle2 ]);
    }

    /**
     * @brief 選択・依存・対象などの表示モードを設定する。
     * @param mode 図形の選択・強調表示の状態。
     */
    setMode(mode : ShapeMode){
        this.lines.forEach(
            /**
             * @brief 選択・依存・対象などの表示モードを設定する。
             * @param x 1番目の比較・演算対象。
             */
            x => x.setMode(mode));
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        this.point.draw();
        this.lines.forEach(
            /**
             * @brief この図形の表示内容を作図ビューへ描画する。
             * @param x 1番目の比較・演算対象。
             */
            x => x.draw());
    }

    /**
     * @brief 円から相似中心と線の端点を更新し、各線の向きも再計算する。点名と参照先は維持する。
     */
    calc(): void {
        const c1to2 = this.circle1.center.sub(this.circle2.center);
        const dist  = c1to2.len();
        const radius1 = this.circle1.radius();
        const radius2 = this.circle2.radius();

        if(radius2 < dist + radius1){
            const d = (radius1 / (radius2 - radius1)) * dist;

            const position = this.circle1.center.position.add( c1to2.unit().mul(d) );
            this.point.setPosition(position);

            const tangent_positions_list : Vec2[] = [];
            for(const circle of [this.circle1, this.circle2]){

                const tangent_positions = calcCirclePointTangent(circle.center.position, circle.radius(), position);
                tangent_positions_list.push(...tangent_positions);
            }

            this.lines[0].pointA.setPosition( tangent_positions_list[0] );
            this.lines[0].pointB.setPosition( tangent_positions_list[2] );

            this.lines[1].pointA.setPosition( tangent_positions_list[1] );
            this.lines[1].pointB.setPosition( tangent_positions_list[3] );
            for (const line of this.lines) {
                line.calc();
            }
        }
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        return new Reading(this, TT('Draw tangents to the two circles.'), []);
    }
}

/**
 * @brief 円外の点から円へ引く接線と接点。
 */
export class CirclePointTangent extends Tangent {
    /**
     * @brief 円・入力点・接点表示・線をIDで保存する。同じ座標の点も別の参照なら統合しない。
     * @return 図形の属性と参照を保存するJSONデータ。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("CirclePointTangent"),
            className: "CirclePointTangent",
            circle: this.circle.id,
            point: this.point.id,
            tangentPoints: this.tangentPoints.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param point 対象の点。
                 * @return 生成または取得した文字列。
                 */
                point => point.id),
            lines: this.lines.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param line 処理対象の直線。
                 * @return 生成または取得した文字列。
                 */
                line => line.id),
        };
    }
    /**
     * @brief 定義の参照元となる円。
     */
    circle : Circle;
    /**
     * @brief 定義または操作の対象となる点。
     */
    point  : Point;
    /**
     * @brief 計算・生成した接点。
     */
    tangentPoints : Point[] = [];
    /**
     * @brief 図形を構成する直線の並び。
     */
    lines   : LineByPoints[] = [];

    /**
     * @brief 接点表示用の二点と二本の線を生成する。図形JSONの復元時は渡された要素を再利用する。
     * 接点表示用の点と線の終点は同じ座標でも別の点になり得るため、両方のIDを維持する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env,  obj : {
        /**
         * @brief 定義の参照元となる円。
         */
        circle : Circle,
        /**
         * @brief 定義または操作の対象となる点。
         */
        point : Point,
        /**
         * @brief 復元済みの二つの接点表示用の点。
         */
        tangentPoints?: Point[],
        /**
         * @brief 復元済みの二本の線。入力点と線の端点の共有関係を維持する。
         */
        lines?: LineByPoints[] }){
        super(env, obj);
        this.circle = obj.circle;
        this.point  = obj.point;

        if(obj.tangentPoints != undefined){
            this.tangentPoints = obj.tangentPoints;
        }
        else{
            this.tangentPoints = [ Point__zero(env), Point__zero(env) ];
        }

        if(obj.lines != undefined){
            this.lines = obj.lines;
        }
        else{
            const line_a = makeLineSegment(env, this.point, Point__zero(env));
            const line_b = makeLineSegment(env, this.point, Point__zero(env));
            this.lines = [ line_a, line_b ];
        }

        this.calc();
    }


    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.circle, this.point, ...this.tangentPoints);
        for (const line of this.lines) {
            line.getAllShapes(shapes);
        }
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.circle, this.point ]);
    }

    /**
     * @brief 選択・依存・対象などの表示モードを設定する。
     * @param mode 図形の選択・強調表示の状態。
     */
    setMode(mode : ShapeMode){
        this.tangentPoints.forEach(
            /**
             * @brief 選択・依存・対象などの表示モードを設定する。
             * @param x 点の処理対象。
             */
            x => x.setMode(mode));
        this.lines.forEach(
            /**
             * @brief 選択・依存・対象などの表示モードを設定する。
             * @param x 1番目の比較・演算対象。
             */
            x => x.setMode(mode));
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        this.tangentPoints.forEach(
            /**
             * @brief この図形の表示内容を作図ビューへ描画する。
             * @param x 点の処理対象。
             */
            x => x.draw());
        this.lines.forEach(
            /**
             * @brief この図形の表示内容を作図ビューへ描画する。
             * @param x 1番目の比較・演算対象。
             */
            x => x.draw());
    }

    /**
     * @brief 接点表示と各線の終点を同じ位置へ更新し、線の向きも再計算する。点の共有関係は変更しない。
     */
    calc(): void {
        const tangent_positions = calcCirclePointTangent(this.circle.center.position, this.circle.radius(), this.point.position);

        for(const [i, position] of tangent_positions.entries()){
            this.tangentPoints[i].setPosition(position);
            this.lines[i].pointB.setPosition(position);
            this.lines[i].calc();
        }
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        return new Reading(this, TT('Draw a tangent line from the point to the circle.'),
            [this.point].concat(this.tangentPoints));
    }
}

/**
 * @brief 二直線の指定方向が作る角を二等分する直線。
 */
export class AngleBisector extends AbstractLine {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("AngleBisector"),
            className: "AngleBisector",
            lineKind: this.lineKind,
            pointA: this.pointA.id,
            lineA: this.lineA.id,
            directionA: this.directionA,
            lineB: this.lineB.id,
            directionB: this.directionB,
        };
    }

    /**
     * @brief 定義に用いる一つ目の直線。
     */
    lineA       : AbstractLine;
    /**
     * @brief 一つ目の直線について選択した向き。
     */
    directionA  : number;

    /**
     * @brief 定義に用いる二つ目の直線。
     */
    lineB       : AbstractLine;
    /**
     * @brief 二つ目の直線について選択した向き。
     */
    directionB  : number;

    /**
     * @brief AngleBisectorの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 直線・半直線・線分を区別する種類。
         */
        lineKind : number,
        /**
         * @brief 定義に用いる一つ目の直線。
         */
        lineA : AbstractLine,
        /**
         * @brief 一つ目の直線について選択した向き。
         */
        directionA : number,
        /**
         * @brief 定義に用いる二つ目の直線。
         */
        lineB : AbstractLine,
        /**
         * @brief 二つ目の直線について選択した向き。
         */
        directionB : number }){
        (obj as any).pointA = getCommonPointOfLines(env, obj.lineA, obj.lineB);
        super(env, obj as any);
        this.lineA       = obj.lineA;
        this.directionA  = obj.directionA;

        this.lineB       = obj.lineB;
        this.directionB  = obj.directionB;

        this.calc();
    }


    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return [ this.lineA, this.lineB ];
    }

    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
     */
    calc(): void {
        this.e = this.lineA.e.mul(this.directionA).add(this.lineB.e.mul(this.directionB)).mul(0.5);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading() : Reading {
        return this.textReading(TT("Draw the angle bisector."));
    }

}

/**
 * @brief 一つの対象の属性名と、変更前・変更後の値。
 */
export class PropertyChange {
    /**
     * @brief 属性変更の対象となる要素。
     */
    widget : Widget;
    /**
     * @brief 変更する属性の名前。
     */
    propertyName : string;
    /**
     * @brief 変更前の属性値。
     */
    oldValue : any;
    /**
     * @brief 変更後の属性値。
     */
    newValue : any;

    /**
     * @brief PropertyChangeの初期状態を、定義に必要な引数と参照から設定する。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(obj : {
        /**
         * @brief 属性変更の対象となる要素。
         */
        widget : Widget,
        /**
         * @brief 変更する属性の名前。
         */
        propertyName : string,
        /**
         * @brief 変更前の属性値。
         */
        oldValue : any,
        /**
         * @brief 変更後の属性値。
         */
        newValue : any }){
        this.widget = obj.widget;
        this.propertyName = obj.propertyName;
        this.oldValue = obj.oldValue;
        this.newValue = obj.newValue;
    }


    /**
     * @brief 記録した対象の属性を変更前の値へ戻す。
     */
    restore(){
        setProperty(this.widget, this.propertyName, this.oldValue);
    }
}

/**
 * @brief 記録した属性変更を時間に沿って補間する数学的要素。
 */
export class Motion extends MathEntity {
    /**
     * @brief アニメーションの定義を保存する。対象はID、座標はVec2として復元可能な値へ変換する。
     * 実行中の時計・音声・待機処理は保存せず、読込時にもアニメーションを開始しない。
     * @param math 数式と共有参照を保存する書込器。
     * @return 図形の属性と参照を保存するJSONデータ。
     */
    override toJson(math?: MathGraphWriter): MathEntityJSON {
        return {
            ...this.jsonProperties("Motion"),
            className: "Motion",
            propertyChanges: this.propertyChanges.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param change コールバックに渡された対象の要素。
                 * @return 各要素を対応する値へ変換した結果。
                 */
                change => {
                if (!(change.widget instanceof MathEntity) || change.widget.env !== this.env) {
                    throw new MyError("図形JSON: Motionの対象は同じEnvの数学的要素である必要があります。");
                }
                return {
                    widget: change.widget.id,
                    propertyName: change.propertyName,
                    oldValue: writeStoredValue(change.oldValue, math, this.env),
                    newValue: writeStoredValue(change.newValue, math, this.env),
                };
            }),
        };
    }
    /**
     * @brief アニメーションで適用する属性変更の並び。
     */
    propertyChanges : PropertyChange[] = [];

    /**
     * @brief Motionの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief アニメーションで適用する属性変更の並び。
         */
        propertyChanges : PropertyChange[] }){
        super(env, obj);
        this.propertyChanges = obj.propertyChanges;
    }


    /**
     * @brief 対象・属性名・変更前後の値をアニメーションへ追加する。
     * @param widget 処理対象の表示要素。
     * @param propertyName 操作する属性名。
     * @param oldValue 変更前の属性値。
     * @param newValue 変更後の属性値。
     */
    addPropertyChange(widget : Widget, propertyName : string, oldValue : any, newValue : any){
        msg(`add Property Change ${propertyName} ${oldValue}=>${newValue}`);
        this.propertyChanges.push( new PropertyChange({ widget, propertyName, oldValue, newValue }) );
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     */
    reading(): Reading {
        throw new MyError();
    }

    /**
     * @brief 経過時間と再生モードに応じて属性値を補間し、描画を更新する。
     * @param speech 読み上げる内容と発話状態。
     */
    async animate(speech : AbstractSpeech){
        const startTime = Date.now();
        while(true){
            const endTime = Date.now();
            let rate = (endTime - startTime) / 3000;
            if(getPlayMode(this.env) == PlayMode.fastForward){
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
     * @brief 記録した属性変更を逆順で元へ戻す。
     */
    restorePropertyChanges(){
        this.propertyChanges.reverse().forEach(
            /**
             * @brief 記録した対象の属性を変更前の値へ戻す。
             * @param x 1番目の比較・演算対象。
             */
            x => x.restore());
    }
}

console.log(`Loaded: geometry`);

/**
 * @brief 対象がMotionのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がMotionのインスタンスかを表す真偽値。
 */
export function isMotion(obj : any) : obj is Motion {
    return obj instanceof Motion;
}
