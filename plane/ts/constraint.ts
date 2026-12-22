/**
 * @file plane/ts/constraint.ts
 * @brief 登録済みの制約を点へ適用し、等長・等角・平行・垂直の関係を登録する。
 */
import type { Env } from "./env";
import type { Vec2 } from "@i18n";
import { MyError, Reading, TT, assert } from "@i18n";
import type { App } from "@parser";
import { parseMath } from "@parser";
import type { LengthSymbol } from "./dimension_symbol";
import { Angle, Angle__setEqualAngleMarks, LengthSymbol__setEqualLengthKinds } from "./dimension_symbol";
import type { MathEntity, TextBlock } from "./json";
import { makeEquationTextBlock } from "./json";
import { addEqualAngles, addEqualLengths, addParallelLines, addPerpendicularPairs } from "./relations";
import type { AbstractLine, Point, Shape } from "./shape";
import { lastShape, LineByPoints } from "./shape";
import { Statement } from "./statement";

/**
 * @brief 作図要素への制約を表す。
 */
export abstract class Constraint extends Statement {
    /**
     * @brief 数式または文章を表示する文字要素。
     */
    textBlock : TextBlock | undefined;

    /**
     * @brief 作図要素への制約を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 操作・制約・履歴の対象とする作図要素。
         */
        shapes : MathEntity[]}){
        super(env, obj);
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        if(this.textBlock != undefined){
            shapes.push(this.textBlock);
        }
    }

    /**
     * @brief 対象図形へこの制約の座標補正を適用するための拡張点を提供する。既定では何もしない。
     * @param shape 操作する作図要素。
     */
    applyConstraint(shape : Shape){
    }

    /**
     * @brief 現在の形状と表示属性に従って描画するための拡張点を提供する。既定では何もしない。
     */
    draw(): void {
    }
}

/**
 * @brief 二つの長さをそろえる制約を表す。
 * @details 基準の長さに合わせ、対象側で後から定義された端点の座標を変更する。複数の制約を同時に解く処理は含まない。
 */
export class LengthEqualityConstraint extends Constraint {
    /**
     * @brief 指定された点。
     */
    point : Point;
    /**
     * @brief 比較または制約の基準となる長さ記号。
     */
    lengthSymbolA : LengthSymbol;
    /**
     * @brief 比較または制約の相手となる長さ記号。
     */
    lengthSymbolB : LengthSymbol;

    /**
     * @brief 二つの長さをそろえる制約を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 比較または制約の基準となる長さ記号。
         */
        lengthSymbolA : LengthSymbol,
        /**
         * @brief 比較または制約の相手となる長さ記号。
         */
        lengthSymbolB : LengthSymbol }){
        const data = obj as any;
        data.shapes = [ obj.lengthSymbolA, obj.lengthSymbolB ];
        super(env, data);
        let points = [ obj.lengthSymbolA, obj.lengthSymbolB ].map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した座標と所属先を持つ点の配列。
             */
            x => [x.pointA, x.pointB]).flat();
        this.point = lastShape(points);
        this.point.addConstraint(this);

        this.lengthSymbolA = obj.lengthSymbolA;
        this.lengthSymbolB = obj.lengthSymbolB;

        this.calc();

        LengthSymbol__setEqualLengthKinds(env, this.selectedShapes as LengthSymbol[]);
    }


    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.lengthSymbolA ]);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(): void {
        this.point.calc();
    }

    /**
     * @brief 対象図形へこの制約の座標補正を適用する。
     * @param shape 操作する作図要素。
     */
    applyConstraint(shape : Shape){
        if(shape != this.point){
            throw new MyError();
        }

        const otherA = this.getOtherPoint(this.lengthSymbolA);
        const otherB = this.getOtherPoint(this.lengthSymbolB);
        if(otherA != undefined && otherB != undefined){
            // 両方の寸法記号がthis.pointを共有する場合（中点・二等辺三角形など）は垂直二等分線上へ射影する。
            const mid = otherA.position.add(otherB.position).mul(0.5);
            const ab = otherB.position.sub(otherA.position);
            if(ab.len() > 1e-8){
                const normal = ab.unit().rot90();
                const offset = this.point.position.sub(mid);
                const adjusted = mid.add(normal.mul(offset.dot(normal)));
                this.point.setPosition(adjusted);
            }
            return;
        }

        let length : number;
        let anchor : Point | undefined;
        if(otherB != undefined){
            length = this.lengthSymbolA.length();
            anchor = otherB;
        }
        else if(otherA != undefined){
            length = this.lengthSymbolB.length();
            anchor = otherA;
        }
        else{
            return;
        }

        const vec = this.point.position.sub(anchor.position);
        if(vec.len() <= 1e-8){
            return;
        }
        const dir = vec.unit();
        const adjusted_position = anchor.position.add(dir.mul(length));
        this.point.setPosition(adjusted_position);
    }

    /**
     * @brief 指定した寸法記号におけるthis.pointの反対側の端点を取得する。
     * @param symbol 対象の長さ記号。
     * @return 反対側の端点。this.pointを含まない場合はundefined。
     */
    private getOtherPoint(symbol : LengthSymbol) : Point | undefined {
        if(symbol.pointA == this.point){
            return symbol.pointB;
        }
        else if(symbol.pointB == this.point){
            return symbol.pointA;
        }
        else{
            return undefined;
        }
    }

    /**
     * @brief 長さを合わせる線分の固定側の端点を取得する。
     * @return 取得・生成した座標と所属先を持つ点。
     */
    getAnchor() : Point | undefined {
        if(this.lengthSymbolB.pointA == this.point){
            return this.lengthSymbolB.pointB;
        }
        else if(this.lengthSymbolB.pointB == this.point){
            return this.lengthSymbolB.pointA;
        }
        else{
            return undefined;
        }
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        return this.textReading(TT("Make the two line segments equal in length."));
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addEqualLengths(this.env, this.lengthSymbolA, this.lengthSymbolB);
    }
}

/**
 * @brief 等角関係を登録する制約を表す。
 * @details 登録上の等角関係と角印をそろえる。座標を連立して角度を数値的に一致させる制約ではない。両角に名前がある場合だけ対応する等式表示も作る。
 */
export class AngleEqualityConstraint extends Constraint {
    /**
     * @brief 図形に対応する等式の数式木。
     */
    equation : App | undefined;
    /**
     * @brief 共通辺の二等分位置へ自動調整する対象の点。
     */
    private bisectorPoint? : Point;
    /**
     * @brief 共通頂点。
     */
    private bisectorVertex? : Point;
    /**
     * @brief 外側の一方の直線。
     */
    private outerLineA? : AbstractLine;
    /**
     * @brief 外側の一方の直線の向き（1または-1）。
     */
    private outerDirA : number = 1;
    /**
     * @brief 外側の他方の直線。
     */
    private outerLineB? : AbstractLine;
    /**
     * @brief 外側の他方の直線の向き（1または-1）。
     */
    private outerDirB : number = 1;

    /**
     * @brief 等角関係を登録する制約を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 操作・制約・履歴の対象とする作図要素。
         */
        shapes : MathEntity[]}){
        super(env, obj);

        const angles = this.selectedShapes as Angle[];
        if(angles.length == 2){
            this.initBisectorConstraint(angles[0], angles[1]);
        }

        if(angles.every(
            /**
             * @brief すべての要素に要求する条件を判定する。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.name != "")){
            assert(angles.length == 2);
            const text = `${angles[0].name} == ${angles[1].name}`;
            this.equation = parseMath(text) as App;

            this.textBlock = makeEquationTextBlock(env, this, this.equation);
        }
        else{

            Angle__setEqualAngleMarks(env, angles);
        }

        this.calc();
    }

    /**
     * @brief 2つの角が頂点と1辺を共有している場合、その共通辺の端点を角の二等分線上へ調整する制約を設定する。
     * @param angleA 一方の角。
     * @param angleB 他方の角。
     */
    private initBisectorConstraint(angleA : Angle, angleB : Angle) : void {
        if(angleA.intersection != angleB.intersection){
            return;
        }
        const vertex = angleA.intersection;
        let sharedLine : AbstractLine | undefined;
        let outerLineA : AbstractLine | undefined;
        let outerDirA = 1;
        let outerLineB : AbstractLine | undefined;
        let outerDirB = 1;

        if(angleA.lineA == angleB.lineA && angleA.directionA == angleB.directionA){
            sharedLine = angleA.lineA;
            outerLineA = angleA.lineB;
            outerDirA = angleA.directionB;
            outerLineB = angleB.lineB;
            outerDirB = angleB.directionB;
        }
        else if(angleA.lineA == angleB.lineB && angleA.directionA == angleB.directionB){
            sharedLine = angleA.lineA;
            outerLineA = angleA.lineB;
            outerDirA = angleA.directionB;
            outerLineB = angleB.lineA;
            outerDirB = angleB.directionA;
        }
        else if(angleA.lineB == angleB.lineA && angleA.directionB == angleB.directionA){
            sharedLine = angleA.lineB;
            outerLineA = angleA.lineA;
            outerDirA = angleA.directionA;
            outerLineB = angleB.lineB;
            outerDirB = angleB.directionB;
        }
        else if(angleA.lineB == angleB.lineB && angleA.directionB == angleB.directionB){
            sharedLine = angleA.lineB;
            outerLineA = angleA.lineA;
            outerDirA = angleA.directionA;
            outerLineB = angleB.lineA;
            outerDirB = angleB.directionA;
        }

        if(!(sharedLine instanceof LineByPoints) || outerLineA == undefined || outerLineB == undefined){
            return;
        }
        if(outerLineA == outerLineB){
            return;
        }

        let movablePoint : Point | undefined;
        if(sharedLine.pointA == vertex){
            movablePoint = sharedLine.pointB;
        }
        else if(sharedLine.pointB == vertex){
            movablePoint = sharedLine.pointA;
        }
        if(movablePoint == undefined){
            return;
        }

        this.bisectorPoint = movablePoint;
        this.bisectorVertex = vertex;
        this.outerLineA = outerLineA;
        this.outerDirA = outerDirA;
        this.outerLineB = outerLineB;
        this.outerDirB = outerDirB;
        movablePoint.addConstraint(this);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(): void {
        if(this.bisectorPoint != undefined){
            this.bisectorPoint.calc();
        }
    }

    /**
     * @brief 共通辺の端点を外側2辺の角の二等分線上へ調整する。
     * @param shape 操作する作図要素。
     */
    applyConstraint(shape : Shape){
        if(this.bisectorPoint == undefined || shape != this.bisectorPoint || this.bisectorVertex == undefined || this.outerLineA == undefined || this.outerLineB == undefined){
            return;
        }
        const e1 = this.outerLineA.e.mul(this.outerDirA).unit();
        const e2 = this.outerLineB.e.mul(this.outerDirB).unit();
        const currentVec = this.bisectorPoint.position.sub(this.bisectorVertex.position);
        const dist = currentVec.len();
        if(dist <= 1e-8){
            return;
        }

        let bisectorDir = e1.add(e2);
        if(bisectorDir.len() <= 1e-8){
            const normal = e1.rot90();
            bisectorDir = normal.dot(currentVec) >= 0 ? normal : normal.mul(-1);
        }
        else{
            bisectorDir = bisectorDir.unit();
        }

        this.bisectorPoint.setPosition(this.bisectorVertex.position.add(bisectorDir.mul(dist)));
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        assert(this.selectedShapes.length == 2 && this.selectedShapes.every(
            /**
             * @brief すべての要素に要求する条件を判定する。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Angle));
        const [angleA, angleB] = this.selectedShapes as Angle[];

        addEqualAngles(this.env, angleA, angleB);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading() : Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return new Reading(this, "", []);
    }
}

/**
 * @brief 向きの制約で使う二線を表す。
 */
abstract class LineConstraint extends Constraint {
    /**
     * @brief 一方の線。
     */
    lineA : AbstractLine;
    /**
     * @brief 他方の線。
     */
    lineB : LineByPoints;

    /**
     * @brief 向きの制約で使う二線を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 一方の線。
         */
        lineA : AbstractLine,
        /**
         * @brief 他方の線。
         */
        lineB : LineByPoints }){
        const data = obj as any;
        data.shapes = [ obj.lineA, obj.lineB ];
        super(env, data);
        assert(obj.lineA.order < obj.lineB.order);
        this.lineA = obj.lineA;
        this.lineB = obj.lineB;
    }
}

/**
 * @brief 線分の端点を射影する方向制約を表す。
 */
export abstract class ParallelPerpendicularConstraint extends LineConstraint {
    /**
     * @brief 線分の端点を射影する方向制約を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 一方の線。
         */
        lineA : AbstractLine,
        /**
         * @brief 他方の線。
         */
        lineB : LineByPoints }){
        super(env, obj);

        this.lineB.pointB.addConstraint(this);
        this.calc();
    }


    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.lineA, this.lineB.pointA ]);
    }

    /**
     * @brief 保持する入力から計算値を更新する。
     */
    calc(): void {
        this.lineB.pointB.calc();
    }

    /**
     * @brief 対象図形へこの制約の座標補正を適用する。
     * @param shape 操作する作図要素。
     */
    applyConstraint(shape : Shape){
        assert(shape == this.lineB.pointB);
        const AB = this.lineB.pointB.sub(this.lineB.pointA);
        let newAB : Vec2;
        if(this instanceof ParallelConstraint){
            newAB = this.lineA.e.project(AB);
        }
        else{
            newAB = this.lineA.e.rot90().project(AB);
        }

        const positionB = this.lineB.pointA.position.add( newAB );
        this.lineB.pointB.setPosition(positionB);
    }
}

/**
 * @brief 二線を平行にする制約を表す。
 */
export class ParallelConstraint extends ParallelPerpendicularConstraint {
    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(){
        super.setRelations();
        addParallelLines(this.env, this.lineA, this.lineB);
    }
}

/**
 * @brief 二線を垂直にする制約を表す。
 */
export class PerpendicularConstraint extends ParallelPerpendicularConstraint {
    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(){
        super.setRelations();
        addPerpendicularPairs(this.env, this.lineA, this.lineB);
    }
}

console.log(`Loaded: constraint`);

/**
 * @brief 対象が等角関係を登録する制約かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isAngleEqualityConstraint(obj : any) : obj is AngleEqualityConstraint {
    return obj instanceof AngleEqualityConstraint;
}
