/**
 * @file plane/ts/deduction/proposition.ts
 * @brief 図形・数式の主張を扱う。登録済みの幾何関係と選択された対象を使う。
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
 * @brief 図形や数式の主張を表す命題の基底。
 */
export abstract class Proposition extends Statement {
    /**
     * @brief Propositionの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * @brief 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * @brief 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[] }){
        super(env, obj);

        env.relations.propositions.push(this);
    }
}

/**
 * @brief 選択した図形に関する主張。
 */
export class ShapeProposition extends Statement {
    /**
     * @brief 命題の種類・対象図形・補助図形を、基底のStatementに変換せず保存する。
     * @return 図形の属性と参照を保存するJSONデータ。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ShapeProposition"),
            className: "ShapeProposition",
            reason: this.reason,
            shapes: this.selectedShapes.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param shape 処理対象の図形。
                 * @return 生成または取得した文字列。
                 */
                shape => shape.id),
            auxiliaryShapes: this.auxiliaryShapes.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param shape 処理対象の図形。
                 * @return 生成または取得した文字列。
                 */
                shape => shape.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
        };
    }
    /**
     * @brief ShapePropositionの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * @brief 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * @brief 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[] }){
        super(env, obj);
    }
}

/**
 * @brief 入力した数式で表現する主張。
 */
export class EquationProposition extends Statement implements EquationTextBlock {
    /**
     * @brief 数式と文字ブロックのIDを保存する。既存の文字表示を参照する場合も同じIDを維持する。
     * @return 図形の属性と参照を保存するJSONデータ。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("EquationProposition"),
            className: "EquationProposition",
            reason: this.reason,
            shapes: this.selectedShapes.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param shape 処理対象の図形。
                 * @return 生成または取得した文字列。
                 */
                shape => shape.id),
            auxiliaryShapes: this.auxiliaryShapes.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param shape 処理対象の図形。
                 * @return 生成または取得した文字列。
                 */
                shape => shape.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
            equation: this.equation.str(),
            textBlock: this.textBlock.id,
        };
    }
    /**
     * @brief 対象の関係を表す数式。
     */
    equation  : App;
    /**
     * @brief 説明や数式を表示する文字ブロック。
     */
    textBlock : TextBlock;

    /**
     * @brief 選択済みの文字ブロックがあれば再利用し、対象が空なら命題専用の数式表示を作る。
     * 図形JSONの復元も同じ経路を使い、所有する表示と既存表示の参照を区別する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * @brief 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * @brief 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[],
        /**
         * @brief 対象の関係を表す数式。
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
 * @brief 指定した理由と選択図形から主張を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param reason 成立根拠を表す理由番号。
 * @param shapes 処理対象の図形の並び。
 * @return 図形に関する命題。
 */
export function makeShapeProposition(env: Env, reason : PropositionReason, shapes: (Angle | LengthSymbol)[]) : ShapeProposition {
    return new ShapeProposition(env, {
        reason,
        auxiliaryShapes : [],
        shapes,
    });
}

/**
 * @brief 入力を等式として解析し、数式による主張を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param reason 成立根拠を表す理由番号。
 * @param mathText 関係を説明する数式文字列。
 * @return 数式に関する命題。取得・生成できない場合はundefined。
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
