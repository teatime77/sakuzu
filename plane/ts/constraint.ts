/**
 * 図形の等長・等角・平行・垂直の拘束と、拘束を適用する処理。
 */
import type { MathEntityJSON } from "./shape_json";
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
 * 作図中の点や図形へ適用する拘束の基底。
 */
export abstract class Constraint extends Statement {
    /**
     * 説明や数式を表示する文字ブロック。
     */
    textBlock : TextBlock | undefined;

    /**
     * Constraintの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[]}){
        super(env, obj);
    }

    /**
     * 自身と所有する数学的要素を指定配列へ追加する。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        if(this.textBlock != undefined){
            shapes.push(this.textBlock);
        }
    }

    /**
     * 位置補正の拡張点。基底では処理しない。
     */
    applyConstraint(shape : Shape){
    }

    /**
     * 拘束自身のcanvas描画は行わない。
     */
    draw(): void {
    }
}

/**
 * 一つ目の寸法に二つ目の寸法の長さを合わせる拘束。
 */
export class LengthEqualityConstraint extends Constraint {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("LengthEqualityConstraint"),
            className: "LengthEqualityConstraint",
            lengthSymbolA: this.lengthSymbolA.id,
            lengthSymbolB: this.lengthSymbolB.id,
        };
    }

    /**
     * 定義または操作の対象となる点。
     */
    point : Point;
    /**
     * 一つ目の寸法記号。
     */
    lengthSymbolA : LengthSymbol;
    /**
     * 二つ目の寸法記号。
     */
    lengthSymbolB : LengthSymbol;

    /**
     * LengthEqualityConstraintの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 一つ目の寸法記号。
         */
        lengthSymbolA : LengthSymbol,
        /**
         * 二つ目の寸法記号。
         */
        lengthSymbolB : LengthSymbol }){
        const data = obj as any;
        data.shapes = [ obj.lengthSymbolA, obj.lengthSymbolB ];
        super(env, data);
        let points = [ obj.lengthSymbolA, obj.lengthSymbolB ].map(x => [x.pointA, x.pointB]).flat();
        this.point = lastShape(points);
        this.point.addConstraint(this);

        this.lengthSymbolA = obj.lengthSymbolA;
        this.lengthSymbolB = obj.lengthSymbolB;

        this.calc();

        LengthSymbol__setEqualLengthKinds(env, this.selectedShapes as LengthSymbol[]);
    }


    /**
     * 再計算や順序設定で先に処理する依存先を返す。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.lengthSymbolA ]);
    }

    /**
     * 定義元の現在値から図形の計算値を更新する。
     */
    calc(): void {
        this.point.calc();
    }

    /**
     * 対象の図形へ、この拘束が定める位置の補正を適用する。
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
     * 移動対象と反対側の寸法端点を固定点として返す。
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
     * 読み上げに用いる構造を返す。
     */
    reading(): Reading {
        return this.textReading(TT("Make the two line segments equal in length."));
    }

    /**
     * この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addEqualLengths(this.env, this.lengthSymbolA, this.lengthSymbolB);
    }
}

/**
 * 選択した二角を等しい角として扱う拘束。
 */
export class AngleEqualityConstraint extends Constraint {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        if (this.equation && (this.equation.args.length !== 2 || this.equation.args.some((x, i) => x.str() !== (this.selectedShapes[i] as Angle).name))) {
            throw new MyError(`生成後に角の名前を変更した等角拘束はJSON保存未対応です (id=${this.id})`);
        }
        return {
            ...this.jsonProperties("AngleEqualityConstraint"),
            className: "AngleEqualityConstraint",
            shapes: this.selectedShapes.map(x => x.id),
            ...(this.textBlock ? {textBlock: this.textBlock.id} : {}),
        };
    }

    /**
     * 対象の関係を表す数式。
     */
    equation : App | undefined;

    /**
     * AngleEqualityConstraintの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[]}){
        super(env, obj);

        const angles = this.selectedShapes as Angle[];
        if(angles.every(x => x.name != "")){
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
     * この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        assert(this.selectedShapes.length == 2 && this.selectedShapes.every(x => x instanceof Angle));
        const [angleA, angleB] = this.selectedShapes as Angle[];

        addEqualAngles(this.env, angleA, angleB);
    }

    /**
     * 読み上げに用いる構造を返す。
     */
    reading() : Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return new Reading(this, "", []);
    }
}

/**
 * 二直線間の拘束を表す基底。
 */
abstract class LineConstraint extends Constraint {
    /**
     * 定義に用いる一つ目の直線。
     */
    lineA : AbstractLine;
    /**
     * 定義に用いる二つ目の直線。
     */
    lineB : LineByPoints;

    /**
     * LineConstraintの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 定義に用いる一つ目の直線。
         */
        lineA : AbstractLine,
        /**
         * 定義に用いる二つ目の直線。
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
 * 二点で定まる直線の端点を動かす平行・垂直拘束の共通処理。
 */
export abstract class ParallelPerpendicularConstraint extends LineConstraint {
    /**
     * ParallelPerpendicularConstraintの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 定義に用いる一つ目の直線。
         */
        lineA : AbstractLine,
        /**
         * 定義に用いる二つ目の直線。
         */
        lineB : LineByPoints }){
        super(env, obj);

        this.lineB.pointB.addConstraint(this);
        this.calc();
    }


    /**
     * 再計算や順序設定で先に処理する依存先を返す。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.lineA, this.lineB.pointA ]);
    }

    /**
     * 定義元の現在値から図形の計算値を更新する。
     */
    calc(): void {
        this.lineB.pointB.calc();
    }

    /**
     * 対象の図形へ、この拘束が定める位置の補正を適用する。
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
 * 二つの直線を平行にする拘束。
 */
export class ParallelConstraint extends ParallelPerpendicularConstraint {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ParallelConstraint"),
            className: "ParallelConstraint",
            lineA: this.lineA.id,
            lineB: this.lineB.id,
        };
    }

    /**
     * この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(){
        super.setRelations();
        addParallelLines(this.env, this.lineA, this.lineB);
    }
}

/**
 * 二つの直線を垂直にする拘束。
 */
export class PerpendicularConstraint extends ParallelPerpendicularConstraint {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("PerpendicularConstraint"),
            className: "PerpendicularConstraint",
            lineA: this.lineA.id,
            lineB: this.lineB.id,
        };
    }

    /**
     * この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(){
        super.setRelations();
        addPerpendicularPairs(this.env, this.lineA, this.lineB);
    }
}

console.log(`Loaded: constraint`);

/**
 * 対象がAngleEqualityConstraintのインスタンスかを判定する。
 */
export function isAngleEqualityConstraint(obj : any) : obj is AngleEqualityConstraint {
    return obj instanceof AngleEqualityConstraint;
}
