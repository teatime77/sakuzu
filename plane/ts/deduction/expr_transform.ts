/**
 * 数式変形を扱う。登録済みの幾何関係と選択された対象を使う。
 */
import type { Env } from "../env";
import { addEquations, divideEquation, substitute, transpose } from "@algebra";
import type { AbstractSpeech, Speech } from "@i18n";
import { Reading, sleep } from "@i18n";
import type { App, Term } from "@parser";
import { parseMath, RefVar, renderKatexSub } from "@parser";
import { ExprTransformReason } from "../enums";
import type { EquationTextBlock } from "../equation_text";
import { makeEquationTextBlock } from "../equation_text";
import type { TextBlock } from "../json";
import { MathEntity } from "../json";
import { setEqualShapes } from "../relations";
import { reasonMsg } from "./reasons";
import type { MathEntityJSON } from "../shape_json";
import type { MathGraphWriter } from "../math_storage";
import type { Angle } from "../dimension_symbol";
import { addEqualAngles } from "../relations";

/**
 * 数式変形の理由・選択項・変形後の式と表示を持つ要素。
 */
export class ExprTransform extends MathEntity implements EquationTextBlock {
    /**
     * 結果と選択項を共通の数式参照表へ保存する。部分式が他の数式と共有されていても複製しない。
     * 文書全体の参照表を必要とするため、getShapeDocumentから保存器を渡して呼ぶ。
     */
    override toJson(math?: MathGraphWriter): MathEntityJSON {
        if (!math) {
            throw new Error("数式変形を含む図形JSONはgetShapeDocumentで保存してください。");
        }
        return {
            ...this.jsonProperties("ExprTransform"),
            className: "ExprTransform",
            reason: this.reason,
            equation: this.equation.str(),
            equationTerm: math.reference(this.equation),
            terms: this.terms.map(term => math.reference(term)),
            equalAngles: this.equalAngles.map(angle => angle.id),
            textBlock: this.textBlock.id,
        };
    }
    /**
     * 成立根拠を表す理由番号。
     */
    reason : ExprTransformReason;
    /**
     * 対象の関係を表す数式。
     */
    equation : App;
    /**
     * 選択または変形の対象となる数式の項。
     */
    terms : Term[];
    /**
     * 等式から登録した等角。後の名前変更に依存せず保存・復元するため参照を保持する。
     */
    equalAngles: Angle[];
    /**
     * 説明や数式を表示する文字ブロック。
     */
    textBlock : TextBlock;

    /**
     * ExprTransformの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 成立根拠を表す理由番号。
         */
        reason : ExprTransformReason,
        /**
         * 対象の関係を表す数式。
         */
        equation : App,
        /**
         * 選択または変形の対象となる数式の項。
         */
        terms : Term[],
        /**
         * 等式の導出時に同じ関係へ登録した角。
         */
        equalAngles?: Angle[] } ){
        super(env, obj);
        this.reason   = obj.reason;
        this.equation = obj.equation;
        this.terms    = obj.terms;
        this.equalAngles = obj.equalAngles?.slice() ?? [];
        this.textBlock = makeEquationTextBlock(env, this, this.equation);
    }

    /**
     * 属性画面で扱うプロパティ名を返す。
     */
    getProperties(){
        return super.getProperties().concat([
            "reason", "equation", "terms"
        ]);
    }

    /**
     * 自身と所有する数学的要素を指定配列へ追加する。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.textBlock);
        shapes.push(...this.equalAngles);
    }

    /**
     * 保存した結果に属する等角を登録する。式の再証明や、現在の名前からの推測は行わない。
     */
    override setRelations(): void {
        super.setRelations();
        for (let index = 1; index < this.equalAngles.length; index++) {
            addEqualAngles(this.env, this.equalAngles[0], this.equalAngles[index]);
        }
    }

    /**
     * 読み上げに用いる構造を返す。
     */
    reading() : Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return new Reading(this, "", []);
    }

    /**
     * 記録した変形理由を指定の音声へ渡す。
     */
    async speakExprTransform(speech : AbstractSpeech){
        const text = reasonMsg(this.reason);

        await speech.speak(text);
    }

    /**
     * 対象を画面に表示する。
     */
    show(){
        this.textBlock.show();
    }

    /**
     * 対象を画面から非表示にする。
     */
    hide(){
        this.textBlock.hide();
    }
}

console.log(`Loaded: expr-transform`);

/**
 * 対象がExprTransformのインスタンスかを判定する。
 */
export function isExprTransform(obj : any) : obj is ExprTransform {
    return obj instanceof ExprTransform;
}

/**
 * 選択項を複製した式で移項し、結果と理由を持つ変形要素を返す。
 */
export async function makeExprTransformByTransposition(env: Env, term : Term, textBlock : TextBlock, speech : Speech) : Promise<ExprTransform>{
    const [equation, term_cp] = term.cloneRoot();
    await transpose(equation, term_cp, textBlock.div, speech);

    const exprTransform = new ExprTransform(env, {
        reason   : ExprTransformReason.transposition,
        equation : equation,
        terms : [term_cp]
    });

    return exprTransform;
}

/*
    a = e , b = e ⇒ a = b
*/
/**
 * 同じ式に等しい変数の等式を集め、変数どうしの等式を生成する。
 */
export async function makeExprTransformByEquality(env: Env, terms : Term[], textBlocks : TextBlock[], speech : Speech) : Promise<ExprTransform | undefined> {
    const refvars : RefVar[] = [];
    let   eq_expr : Term | undefined;
    let   roots : App[] = [];

    for(const term of terms){
        const [equation, term_cp] = term.cloneRoot();
        if(!(term_cp instanceof RefVar)){
            return undefined;
        }

        if(!equation.isEq() || equation.args.length != 2){
            return undefined;
        }

        const term_idx = equation.args.indexOf(term_cp);
        if(term_idx == -1){
            return undefined;
        }

        const expr = equation.args[1 - term_idx];
        if(eq_expr == undefined){
            eq_expr = expr;
        }
        else{
            if(!eq_expr.equal(expr)){
                return undefined;
            }
        }

        refvars.push(term_cp);
        roots.push(term.getRoot());
    }

    for(const [idx, term] of terms.entries()){
        term.colorName = "blue";
        renderKatexSub(textBlocks[idx].div, roots[idx].tex());
    }
    await sleep(1000);
    refvars.forEach(x => x.colorName = undefined);

    const text = refvars.map(x => x.name).join(" = ");
    const equation = parseMath(text) as App;

    const equalAngles = setEqualShapes(env, refvars);

    const exprTransform = new ExprTransform(env, {
        reason   : ExprTransformReason.equality,
        equation : equation,
        terms : refvars,
        equalAngles,
    });

    return exprTransform;
}

/**
 * 選択した等式を辺ごとに加算し、変形結果を生成する。
 */
export async function makeExprTransformByAddEquation(env: Env, terms : Term[], textBlocks : TextBlock[], speech : Speech) : Promise<ExprTransform | undefined> {
    const divs = textBlocks.map(x => x.div);
    const equation = await addEquations(terms, divs, speech);

    const exprTransform = new ExprTransform(env, {
        reason   : ExprTransformReason.add_equation,
        equation : equation,
        terms
    });

    return exprTransform;
}

/**
 * 選択した等式を使って項を代入し、変形結果を生成する。
 */
export async function makeExprTransformBySubstitution(env: Env, terms : Term[], textBlocks : TextBlock[], speech : Speech) : Promise<ExprTransform | undefined> {
    const equation = await substitute(terms[0], terms[1], textBlocks[0].div, textBlocks[1].div, speech);

    const exprTransform = new ExprTransform(env, {
        reason   : ExprTransformReason.substitution,
        equation : equation,
        terms
    });

    return exprTransform;
}

/**
 * 入力した式で等式の両辺を割り、変形結果を生成する。
 */
export async function makeExprTransformByDividingEquation(env: Env, root : App, mathText : string, textBlock : TextBlock, speech : Speech) : Promise<ExprTransform | undefined> {
    const term = parseMath(mathText);
    const equation = await divideEquation(root, term, textBlock.div, speech);

    const exprTransform = new ExprTransform(env, {
        reason   : ExprTransformReason.dividing_equation,
        equation,
        terms    : [root, term]
    });

    return exprTransform;
}
