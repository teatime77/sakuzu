/**
 * @file plane/ts/deduction/expr_transform.ts
 * @brief 数式変形を扱う。登録済みの幾何関係と選択された対象を使う。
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
 * @brief 数式変形の理由・選択項・変形後の式と表示を持つ要素。
 */
export class ExprTransform extends MathEntity implements EquationTextBlock {
    /**
     * @brief 結果と選択項を共通の数式参照表へ保存する。部分式が他の数式と共有されていても複製しない。
     * 文書全体の参照表を必要とするため、getShapeDocumentから保存器を渡して呼ぶ。
     * @param math 数式と共有参照を保存する書込器。
     * @return 図形の属性と参照を保存するJSONデータ。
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
            terms: this.terms.map(
                /**
                 * @brief 参照番号を先に割り当ててから辺を保存し、親参照や複製元の循環にも対応する。
                 * @param term 処理対象の数式の項。
                 * @return 計算または取得した数値。
                 */
                term => math.reference(term)),
            equalAngles: this.equalAngles.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param angle 処理対象の角。
                 * @return 生成または取得した文字列。
                 */
                angle => angle.id),
            textBlock: this.textBlock.id,
        };
    }
    /**
     * @brief 成立根拠を表す理由番号。
     */
    reason : ExprTransformReason;
    /**
     * @brief 対象の関係を表す数式。
     */
    equation : App;
    /**
     * @brief 選択または変形の対象となる数式の項。
     */
    terms : Term[];
    /**
     * @brief 等式から登録した等角。後の名前変更に依存せず保存・復元するため参照を保持する。
     */
    equalAngles: Angle[];
    /**
     * @brief 説明や数式を表示する文字ブロック。
     */
    textBlock : TextBlock;

    /**
     * @brief ExprTransformの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 成立根拠を表す理由番号。
         */
        reason : ExprTransformReason,
        /**
         * @brief 対象の関係を表す数式。
         */
        equation : App,
        /**
         * @brief 選択または変形の対象となる数式の項。
         */
        terms : Term[],
        /**
         * @brief 等式の導出時に同じ関係へ登録した角。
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
     * @brief 属性画面で扱うプロパティ名を返す。
     * @return 生成または取得した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "reason", "equation", "terms"
        ]);
    }

    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.textBlock);
        shapes.push(...this.equalAngles);
    }

    /**
     * @brief 保存した結果に属する等角を登録する。式の再証明や、現在の名前からの推測は行わない。
     */
    override setRelations(): void {
        super.setRelations();
        for (let index = 1; index < this.equalAngles.length; index++) {
            addEqualAngles(this.env, this.equalAngles[0], this.equalAngles[index]);
        }
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading() : Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return new Reading(this, "", []);
    }

    /**
     * @brief 記録した変形理由を指定の音声へ渡す。
     * @param speech 読み上げる内容と発話状態。
     */
    async speakExprTransform(speech : AbstractSpeech){
        const text = reasonMsg(this.reason);

        await speech.speak(text);
    }

    /**
     * @brief 対象を画面に表示する。
     */
    show(){
        this.textBlock.show();
    }

    /**
     * @brief 対象を画面から非表示にする。
     */
    hide(){
        this.textBlock.hide();
    }
}

console.log(`Loaded: expr-transform`);

/**
 * @brief 対象がExprTransformのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がExprTransformのインスタンスかを表す真偽値。
 */
export function isExprTransform(obj : any) : obj is ExprTransform {
    return obj instanceof ExprTransform;
}

/**
 * @brief 選択項を複製した式で移項し、結果と理由を持つ変形要素を返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param term 処理対象の数式の項。
 * @param textBlock 処理対象の文字・数式表示。
 * @param speech 読み上げる内容と発話状態。
 * @return 非同期処理の完了時に得られる、結果と理由を持つ変形要素。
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
 * @brief 同じ式に等しい変数の等式を集め、変数どうしの等式を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param terms 処理対象の数式の項の並び。
 * @param textBlocks 処理対象の文字・数式表示の並び。
 * @param speech 読み上げる内容と発話状態。
 * @return 非同期処理の完了時に得られる、数式変形を示す導出結果。取得・生成できない場合はundefined。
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
    refvars.forEach(
        /**
         * @brief 列挙した各要素に処理を適用する。
         * @param x 1番目の比較・演算対象。
         */
        x => x.colorName = undefined);

    const text = refvars.map(
        /**
         * @brief 対象を識別・表示する名前を取り出す。
         * @param x 1番目の比較・演算対象。
         * @return 生成または取得した文字列。
         */
        x => x.name).join(" = ");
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
 * @brief 選択した等式を辺ごとに加算し、変形結果を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param terms 処理対象の数式の項の並び。
 * @param textBlocks 処理対象の文字・数式表示の並び。
 * @param speech 読み上げる内容と発話状態。
 * @return 非同期処理の完了時に得られる、数式変形を示す導出結果。取得・生成できない場合はundefined。
 */
export async function makeExprTransformByAddEquation(env: Env, terms : Term[], textBlocks : TextBlock[], speech : Speech) : Promise<ExprTransform | undefined> {
    const divs = textBlocks.map(
        /**
         * @brief 表示に用いるdiv要素を取り出す。
         * @param x 1番目の比較・演算対象。
         * @return 生成または取得したdiv要素。
         */
        x => x.div);
    const equation = await addEquations(terms, divs, speech);

    const exprTransform = new ExprTransform(env, {
        reason   : ExprTransformReason.add_equation,
        equation : equation,
        terms
    });

    return exprTransform;
}

/**
 * @brief 選択した等式を使って項を代入し、変形結果を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param terms 処理対象の数式の項の並び。
 * @param textBlocks 処理対象の文字・数式表示の並び。
 * @param speech 読み上げる内容と発話状態。
 * @return 非同期処理の完了時に得られる、数式変形を示す導出結果。取得・生成できない場合はundefined。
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
 * @brief 入力した式で等式の両辺を割り、変形結果を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param root 探索または変形を開始する数式のルート。
 * @param mathText 関係を説明する数式文字列。
 * @param textBlock 処理対象の文字・数式表示。
 * @param speech 読み上げる内容と発話状態。
 * @return 非同期処理の完了時に得られる、数式変形を示す導出結果。取得・生成できない場合はundefined。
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
