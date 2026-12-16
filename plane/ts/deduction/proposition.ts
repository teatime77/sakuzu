/**
 * 図形・数式の主張を扱う。登録済みの幾何関係と選択された対象を使う。
 */
import type { Env } from "../env";
import { assert } from "@i18n";
import type { App } from "@parser";
import { parseMath } from "@parser";
import type { Angle, LengthSymbol } from "../dimension_symbol";
import type { PropositionReason } from "../enums";
import type { EquationTextBlock } from "../equation_text";
import type { MathEntity } from "../json";
import { TextBlock } from "../json";
import { Statement } from "../statement";
import type { MathEntityJSON } from "../shape_json";
import { makeEquationTextBlock } from "../equation_text";

/**
 * 図形や数式の主張を表す命題の基底。
 */
export abstract class Proposition extends Statement {
    /**
     * Propositionの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[] }){
        super(env, obj);

        env.relations.propositions.push(this);
    }
}

/**
 * 選択した図形に関する主張。
 */
export class ShapeProposition extends Statement {
    /**
     * 命題の種類・対象図形・補助図形を、基底のStatementに変換せず保存する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ShapeProposition"),
            className: "ShapeProposition",
            reason: this.reason,
            shapes: this.selectedShapes.map(shape => shape.id),
            auxiliaryShapes: this.auxiliaryShapes.map(shape => shape.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
        };
    }
    /**
     * ShapePropositionの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[] }){
        super(env, obj);
    }
}

/**
 * 入力した数式で表現する主張。
 */
export class EquationProposition extends Statement implements EquationTextBlock {
    /**
     * 数式と文字ブロックのIDを保存する。既存の文字表示を参照する場合も同じIDを維持する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("EquationProposition"),
            className: "EquationProposition",
            reason: this.reason,
            shapes: this.selectedShapes.map(shape => shape.id),
            auxiliaryShapes: this.auxiliaryShapes.map(shape => shape.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
            equation: this.equation.str(),
            textBlock: this.textBlock.id,
        };
    }
    /**
     * 対象の関係を表す数式。
     */
    equation  : App;
    /**
     * 説明や数式を表示する文字ブロック。
     */
    textBlock : TextBlock;

    /**
     * 選択済みの文字ブロックがあれば再利用し、対象が空なら命題専用の数式表示を作る。
     * 図形JSONの復元も同じ経路を使い、所有する表示と既存表示の参照を区別する。
     */
    constructor(env: Env, obj : {
        /**
         * 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[],
        /**
         * 対象の関係を表す数式。
         */
        equation : App }){
        super(env, obj);

        this.equation = obj.equation;

        if (this.selectedShapes.length === 0) {
            this.textBlock = makeEquationTextBlock(env, this, this.equation);
            this.selectedShapes = [this.textBlock];
        }
        else {
            assert(this.selectedShapes.length === 1 && this.selectedShapes[0] instanceof TextBlock);
            this.textBlock = this.selectedShapes[0] as TextBlock;
        }
    }
}

console.log(`Loaded: proposition`);

/**
 * 指定した理由と選択図形から主張を生成する。
 */
export function makeShapeProposition(env: Env, reason : PropositionReason, shapes: (Angle | LengthSymbol)[]) : ShapeProposition {
    return new ShapeProposition(env, {
        reason,
        auxiliaryShapes : [],
        shapes,
    });
}

/**
 * 入力を等式として解析し、数式による主張を生成する。
 */
export function makeEquationProposition(env: Env, reason : PropositionReason, mathText : string) : EquationProposition | undefined {
    const equation = parseMath(mathText) as App;
    assert(equation.isRootEq());

    return new EquationProposition(env, {
        reason,
        auxiliaryShapes : [],
        shapes : [],
        equation
    });
}
