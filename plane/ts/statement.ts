/**
 * @file plane/ts/statement.ts
 * @brief 図形の関係を述べる命題・入力した仮定と、その理由の表示・読み上げ。
 */
import type { MathEntityJSON } from "./shape_json";
import type { Env } from "./env";
import type { TheoremEvidenceJSON } from "./theorem/theorem_application";
import type { AbstractSpeech } from "@i18n";
import { assert, Reading, sleep } from "@i18n";
import { LaTeXBox } from "@layout";
import type { App } from "@parser";
import { getModeColor } from "./display_settings";
import type { ExprTransformReason, IsoscelesTriangleReason, ParallelogramReason, ParallelReason, PropositionReason, RhombusReason, ShapeEquationReason, ShapeType } from "./enums";
import { AngleEqualityReason, LengthEqualityReason, ShapeMode } from "./enums";
import type { EquationTextBlock } from "./equation_text";
import { makeEquationTextBlock } from "./equation_text";
import type { TextBlock } from "./json";
import { MathEntity } from "./json";
import { showAuxiliaryShapes, speakReason } from "./narration";
import { Shape, Triangle } from "./shape";
import type { StatementBuilder } from "./tool";
/**
 * @brief 対象がStatementのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がStatementのインスタンスかを表す真偽値。
 */
export function isStatement(obj : any) : obj is Statement {
    return obj instanceof Statement;
}

/**
 * @brief 対象がAssumptionのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がAssumptionのインスタンスかを表す真偽値。
 */
export function isAssumption(obj : any) : obj is Assumption {
    return obj instanceof Assumption;
}

/**
 * @brief 理由や図形の種類を選択するメニューに使える列挙型。
 */
export type menuDialogType = typeof LengthEqualityReason | typeof AngleEqualityReason | typeof ShapeType |
typeof ParallelogramReason | typeof RhombusReason | typeof IsoscelesTriangleReason | typeof ParallelReason | typeof ShapeEquationReason | typeof ExprTransformReason | typeof PropositionReason;

/**
 * @brief 証明の前提として入力した数式と、その文字表示。
 */
export class Assumption extends MathEntity implements EquationTextBlock {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("Assumption"),
            className: "Assumption",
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
     * @brief Assumptionの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 対象の関係を表す数式。
         */
        equation : App } ){
        super(env, obj);

        this.equation = obj.equation;
        this.textBlock = makeEquationTextBlock(env, this, this.equation);
    }

    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        if(this.textBlock != undefined){
            shapes.push(this.textBlock!);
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
}

/**
 * @brief 理由・選択図形・補助図形で関係を述べる命題。
 */
export class Statement extends Shape {
    /**
     * @brief 保存済み定理を適用した根拠。従来の理由番号による導出では未設定。
     */
    theorem?: TheoremEvidenceJSON;
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("Statement"),
            className: "Statement",
            reason: this.reason,
            shapes: this.selectedShapes.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 図形要素の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 図形要素の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
        };
    }


    /**
     * @brief 成立根拠を表す理由番号。
     */
    reason : number = 0;
    /**
     * @brief 関係を説明する数式文字列。
     */
    mathText : string = "";
    /**
     * @brief 命題の数式表示に使うUI部品。
     */
    latexBox? : LaTeXBox;
    /**
     * @brief 理由や補助条件を示す図形の並び。
     */
    auxiliaryShapes : MathEntity[] = [];
    /**
     * @brief 命題の対象として選んだ数学的要素。
     */
    selectedShapes : MathEntity[];

    /**
     * @brief Statementの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * @brief 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[],
        /**
         * @brief 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * @brief 関係を説明する数式文字列。
         */
        mathText? : string,
        /**
         * @brief 適用した定理の名前・主張・図形対応。
         */
        theorem?: TheoremEvidenceJSON }){
        super(env, obj);
        this.selectedShapes = obj.shapes;
        this.theorem = obj.theorem;

        if(obj.reason != undefined){
            this.reason = obj.reason;
        }

        if(obj.auxiliaryShapes != undefined){
            this.auxiliaryShapes = obj.auxiliaryShapes;
        }

        if(obj.mathText != undefined){
            this.mathText = obj.mathText;
        }
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return this.selectedShapes as Shape[];
    }

    /**
     * @brief 属性画面で扱うプロパティ名を返す。
     * @return 生成または取得した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "reason", "selectedShapes", "auxiliaryShapes", "mathText"
        ]);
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
     * @brief 命題のTeX表示と、命題ツールへ渡すクリック処理を持つ部品を生成する。
     * @return 数式表示部品。
     */
    makeTexUI() : LaTeXBox {
        return new LaTeXBox({
            parent : this.env.plane!.text_block,
            text : "",
            /**
             * @brief クリックに応じて所属画面の操作を実行する。
             * @param ev この処理を起動したイベント。
             */
            click : async (ev : MouseEvent)=>{
                const position = this.env.view!.getPositionInCanvas(ev);
                await (this.env.tool.Builder__tool as StatementBuilder).clickWithMouseEvent(ev, this.env.view!, position, this);
            }
        });
    }

    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(... this.selectedShapes);
        shapes.push(... this.auxiliaryShapes);
    }

    /**
     * @brief 選択・依存・対象などの表示モードを設定する。
     * @param mode 図形の選択・強調表示の状態。
     */
    setMode(mode : ShapeMode){
        super.setMode(mode);
        if(this.latexBox != undefined){
            const color = (mode == ShapeMode.none ? "transparent" : getModeColor(mode));

            this.latexBox.setBorderColor(color);
        }
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        const shapes = this.auxiliaryShapes.concat(this.selectedShapes).filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形要素の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Shape) as Shape[];
        shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.mode != ShapeMode.none).forEach(
            /**
             * @brief この図形の表示内容を作図ビューへ描画する。
             * @param x 図形の処理対象。
             */
            x => x.draw());
    }

    /**
     * @brief 対象を画面に表示する。
     */
    show(){
        if(this.latexBox != undefined){
            this.latexBox.show();
        }
    }

    /**
     * @brief 対象を画面から非表示にする。
     */
    hide(){
        if(this.latexBox != undefined){
            this.latexBox.hide();
        }
    }

    /**
     * @brief 二つの三角形を別々の対象モードで順に強調する。
     */
    async showSelectedShapes(){
        for(const shape of this.selectedShapes){
            shape.setMode(ShapeMode.target);
            await sleep(500);
        }
    }

    /**
     * @brief 理由と補助図形を先に示し、その後に命題を読み上げる。
     * @param speech 読み上げる内容と発話状態。
     */
    async showReasonAndStatement(speech : AbstractSpeech){
        if(this.reason != 0){

            await speakReason(speech, this.reason);

            if([LengthEqualityReason.congruent_triangles, AngleEqualityReason.congruent_triangles].includes(this.reason)){
                assert( this.auxiliaryShapes.every(
                    /**
                     * @brief 各要素が共通条件を満たすかを判定する。
                     * @param x 図形要素の処理対象。
                     * @return 各要素が共通条件を満たすかを表す真偽値。
                     */
                    x => x instanceof Triangle) );

                for(const [i, shape] of this.auxiliaryShapes.entries()){
                    shape.setMode(i == 0 ? ShapeMode.target1 : ShapeMode.target2);
                    await sleep(500);
                }
            }
            else{

                await showAuxiliaryShapes(this.reason, this.auxiliaryShapes);
            }

            await speech.waitEnd();
        }

        const reading = this.reading();
        await speech.speak(reading.text);

        await this.showSelectedShapes();

        await speech.waitEnd();
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        this.auxiliaryShapes.forEach(
            /**
             * @brief この図形が定める幾何関係を所属環境へ登録する。
             * @param x 図形要素の処理対象。
             */
            x => x.setRelations());
        this.selectedShapes.forEach(
            /**
             * @brief この図形が定める幾何関係を所属環境へ登録する。
             * @param x 図形要素の処理対象。
             */
            x => x.setRelations());

        this.env.usedReasons.add(this.reason);
        // if(this.reason == 0){

        //     msg(`used 0 [${this.constructor.name}]`);
        // }
        // else{

        //     msg(`used [${reasonMsg(this.reason)}]`);
        // }
    }
}

console.log(`Loaded: statement`);
