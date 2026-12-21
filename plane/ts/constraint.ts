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
import { makeEquationTextBlock } from "./equation_text";
import type { MathEntity, TextBlock } from "./json";
import { addEqualAngles, addEqualLengths, addParallelLines, addPerpendicularPairs } from "./relations";
import type { AbstractLine, LineByPoints, Point, Shape } from "./shape";
import { lastShape } from "./shape_order";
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

        const length = this.lengthSymbolA.length();
        const anchor = this.getAnchor();
        if(anchor == undefined){
            // msg(`no anchor for length-Symbol-B:${this.lengthSymbolB.id}`)
            return;
        }

        const dir = this.point.position.sub(anchor.position).unit();
        const adjusted_position = anchor.position.add(dir.mul(length));
        this.point.setPosition(adjusted_position);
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
