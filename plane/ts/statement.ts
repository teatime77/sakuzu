/**
 * 図形の関係を述べる命題・入力した仮定と、その理由の表示・読み上げ。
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
 * 対象がStatementのインスタンスかを判定する。
 */
export function isStatement(obj : any) : obj is Statement {
    return obj instanceof Statement;
}

/**
 * 対象がAssumptionのインスタンスかを判定する。
 */
export function isAssumption(obj : any) : obj is Assumption {
    return obj instanceof Assumption;
}

/**
 * 理由や図形の種類を選択するメニューに使える列挙型。
 */
export type menuDialogType = typeof LengthEqualityReason | typeof AngleEqualityReason | typeof ShapeType |
typeof ParallelogramReason | typeof RhombusReason | typeof IsoscelesTriangleReason | typeof ParallelReason | typeof ShapeEquationReason | typeof ExprTransformReason | typeof PropositionReason;

/**
 * 証明の前提として入力した数式と、その文字表示。
 */
export class Assumption extends MathEntity implements EquationTextBlock {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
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
     * 対象の関係を表す数式。
     */
    equation  : App;
    /**
     * 説明や数式を表示する文字ブロック。
     */
    textBlock : TextBlock;

    /**
     * Assumptionの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 対象の関係を表す数式。
         */
        equation : App } ){
        super(env, obj);

        this.equation = obj.equation;
        this.textBlock = makeEquationTextBlock(env, this, this.equation);
    }

    /**
     * 自身と所有する数学的要素を指定配列へ追加する。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        if(this.textBlock != undefined){
            shapes.push(this.textBlock!);
        }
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
 * 理由・選択図形・補助図形で関係を述べる命題。
 */
export class Statement extends Shape {
    /**
     * 保存済み定理を適用した根拠。従来の理由番号による導出では未設定。
     */
    theorem?: TheoremEvidenceJSON;
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("Statement"),
            className: "Statement",
            reason: this.reason,
            shapes: this.selectedShapes.map(x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
        };
    }


    /**
     * 成立根拠を表す理由番号。
     */
    reason : number = 0;
    /**
     * 関係を説明する数式文字列。
     */
    mathText : string = "";
    /**
     * 命題の数式表示に使うUI部品。
     */
    latexBox? : LaTeXBox;
    /**
     * 理由や補助条件を示す図形の並び。
     */
    auxiliaryShapes : MathEntity[] = [];
    /**
     * 命題の対象として選んだ数学的要素。
     */
    selectedShapes : MathEntity[];

    /**
     * Statementの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[],
        /**
         * 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * 関係を説明する数式文字列。
         */
        mathText? : string,
        /**
         * 適用した定理の名前・主張・図形対応。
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
     * 再計算や順序設定で先に処理する依存先を返す。
     */
    dependencies() : MathEntity[] {
        return this.selectedShapes as Shape[];
    }

    /**
     * 属性画面で扱うプロパティ名を返す。
     */
    getProperties(){
        return super.getProperties().concat([
            "reason", "selectedShapes", "auxiliaryShapes", "mathText"
        ]);
    }

    /**
     * 読み上げに用いる構造を返す。
     */
    reading() : Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return new Reading(this, "", []);
    }


    /**
     * 命題のTeX表示と、命題ツールへ渡すクリック処理を持つ部品を生成する。
     */
    makeTexUI() : LaTeXBox {
        return new LaTeXBox({
            parent : this.env.plane!.text_block,
            text : "",
            click : async (ev : MouseEvent)=>{
                const position = this.env.view!.getPositionInCanvas(ev);
                await (this.env.tool.Builder__tool as StatementBuilder).clickWithMouseEvent(ev, this.env.view!, position, this);
            }
        });
    }

    /**
     * 自身と所有する数学的要素を指定配列へ追加する。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(... this.selectedShapes);
        shapes.push(... this.auxiliaryShapes);
    }

    /**
     * 選択・依存・対象などの表示モードを設定する。
     */
    setMode(mode : ShapeMode){
        super.setMode(mode);
        if(this.latexBox != undefined){
            const color = (mode == ShapeMode.none ? "transparent" : getModeColor(mode));

            this.latexBox.setBorderColor(color);
        }
    }

    /**
     * この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        const shapes = this.auxiliaryShapes.concat(this.selectedShapes).filter(x => x instanceof Shape) as Shape[];
        shapes.filter(x => x.mode != ShapeMode.none).forEach(x => x.draw());
    }

    /**
     * 対象を画面に表示する。
     */
    show(){
        if(this.latexBox != undefined){
            this.latexBox.show();
        }
    }

    /**
     * 対象を画面から非表示にする。
     */
    hide(){
        if(this.latexBox != undefined){
            this.latexBox.hide();
        }
    }

    /**
     * 二つの三角形を別々の対象モードで順に強調する。
     */
    async showSelectedShapes(){
        for(const shape of this.selectedShapes){
            shape.setMode(ShapeMode.target);
            await sleep(500);
        }
    }

    /**
     * 理由と補助図形を先に示し、その後に命題を読み上げる。
     */
    async showReasonAndStatement(speech : AbstractSpeech){
        if(this.reason != 0){

            await speakReason(speech, this.reason);

            if([LengthEqualityReason.congruent_triangles, AngleEqualityReason.congruent_triangles].includes(this.reason)){
                assert( this.auxiliaryShapes.every(x => x instanceof Triangle) );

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
     * この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        this.auxiliaryShapes.forEach(x => x.setRelations());
        this.selectedShapes.forEach(x => x.setRelations());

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
