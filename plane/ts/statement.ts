/**
 * @file plane/ts/statement.ts
 * @brief 理由・対象・補助対象を持つ記述と、その表示・強調・読み上げを定義する。
 */
import type { Env } from "./env";
import type { AbstractSpeech } from "@i18n";
import { assert, Reading, sleep } from "@i18n";
import { LaTeXBox } from "@layout";
import { reasonMsg } from "./deduction/reasons";
import { getModeColor } from "./display_settings";
import type { ShapeEquationReason } from "./enums";
import { AngleEqualityReason, LengthEqualityReason, ShapeMode } from "./enums";
import type { MathEntity } from "./json";
import { Shape, Triangle } from "./shape";
import type { StatementBuilder } from "./tool";
/**
 * @brief 対象が理由・対象・補助対象を持つ記述かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isStatement(obj : any) : obj is Statement {
    return obj instanceof Statement;
}

/**
 * @brief 選択ダイアログを識別する理由列挙型を表す。
 */
export type menuDialogType = typeof LengthEqualityReason | typeof AngleEqualityReason | typeof ShapeEquationReason;

/**
 * @brief 理由・対象・補助対象を持つ記述を表す。
 */
export class Statement extends Shape {

    /**
     * @brief 成立の理由を表す列挙値。
     */
    reason : number = 0;
    /**
     * @brief 数式として表示する文字列。
     */
    mathText : string = "";
    /**
     * @brief 数式を描画する部品。
     */
    latexBox? : LaTeXBox;
    /**
     * @brief 理由の説明で参照する補助対象。
     */
    auxiliaryShapes : MathEntity[] = [];
    /**
     * @brief 記述が直接対象とする作図要素。
     */
    selectedShapes : MathEntity[];

    /**
     * @brief 理由・対象・補助対象を持つ記述を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 成立の理由を表す列挙値。
         */
        reason? : number,
        /**
         * @brief 操作・制約・履歴の対象とする作図要素。
         */
        shapes : MathEntity[],
        /**
         * @brief 理由の説明で参照する補助対象。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * @brief 数式として表示する文字列。
         */
        mathText? : string }){
        super(env, obj);
        this.selectedShapes = obj.shapes;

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
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return this.selectedShapes as Shape[];
    }

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "reason", "selectedShapes", "auxiliaryShapes", "mathText"
        ]);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading() : Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return new Reading(this, "", []);
    }


    /**
     * @brief 記述の数式テキストを表示する部品を生成する。
     * @return 取得・生成したTeXを描画する文字部品。
     */
    makeTexUI() : LaTeXBox {
        return new LaTeXBox({
            parent : this.env.plane!.text_block,
            text : "",
            /**
             * @brief クリックした図形と位置を入力途中の状態へ反映する。
             * @param ev ブラウザーから届いたイベント。
             */
            click : async (ev : MouseEvent)=>{
                const position = this.env.view!.getPositionInCanvas(ev);
                await (this.env.tool.Builder__tool as StatementBuilder).clickWithMouseEvent(ev, this.env.view!, position, this);
            }
        });
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(... this.selectedShapes);
        shapes.push(... this.auxiliaryShapes);
    }

    /**
     * @brief 表示上の強調状態を変更する。
     * @param mode 設定または実行するモード。
     */
    setMode(mode : ShapeMode){
        super.setMode(mode);
        if(this.latexBox != undefined){
            const color = (mode == ShapeMode.none ? "transparent" : getModeColor(mode));

            this.latexBox.setBorderColor(color);
        }
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw() : void {
        const shapes = this.auxiliaryShapes.concat(this.selectedShapes).filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Shape) as Shape[];
        shapes.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.mode != ShapeMode.none).forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.draw());
    }

    /**
     * @brief この要素に対応する表示を見える状態にする。
     */
    show(){
        if(this.latexBox != undefined){
            this.latexBox.show();
        }
    }

    /**
     * @brief この要素に対応する表示を隠す。
     */
    hide(){
        if(this.latexBox != undefined){
            this.latexBox.hide();
        }
    }

    /**
     * @brief 結論の対象を順に強調する。
     */
    async showSelectedShapes(){
        for(const shape of this.selectedShapes){
            shape.setMode(ShapeMode.target);
            await sleep(500);
        }
    }

    /**
     * @brief 理由・補助対象・結論の順で説明と強調を進める。
     * @param speech 説明の読み上げに使う音声。
     */
    async showReasonAndStatement(speech : AbstractSpeech){
        if(this.reason != 0){

            await speakReason(speech, this.reason);

            if([LengthEqualityReason.congruent_triangles, AngleEqualityReason.congruent_triangles].includes(this.reason)){
                assert( this.auxiliaryShapes.every(
                    /**
                     * @brief すべての要素に要求する条件を判定する。
                     * @param x X成分または演算の入力値。
                     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    x => x instanceof Triangle) );

                for(const [i, shape] of this.auxiliaryShapes.entries()){
                    shape.setMode(i == 0 ? ShapeMode.target1 : ShapeMode.target2);
                    await sleep(500);
                }
            }
            else{

                await showAuxiliaryShapes(this.auxiliaryShapes);
            }

            await speech.waitEnd();
        }

        const reading = this.reading();
        await speech.speak(reading.text);

        await this.showSelectedShapes();

        await speech.waitEnd();
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        this.auxiliaryShapes.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.setRelations());
        this.selectedShapes.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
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

/**
 * @brief 依存先と対象を強調しながら説明文を発話する。
 * @param shape 操作する作図要素。
 * @param speech 説明の読み上げに使う音声。
 * @param lines 対象の線の配列。
 */
export async function speakAndHighlight(shape : MathEntity, speech : AbstractSpeech, lines : string[]){
    await speech.speak(lines.shift()!.trim());

    for(const dep of shape.dependencies()){

        dep.setMode(ShapeMode.depend);

        await sleep(0.5 * 1000 * shape.interval);
    }


    shape.setMode(ShapeMode.target);

    while(lines.length != 0){
        const line = lines.shift()!.trim();
        if(line != ""){
            await speech.waitEnd();
            await speech.speak(line);
        }
    }

    await sleep(1000 * shape.interval);
}

/**
 * @brief 理由に対応する説明文を発話する。
 * @param speech 説明の読み上げに使う音声。
 * @param reason 選択した成立理由。
 */
export async function speakReason(speech : AbstractSpeech, reason : number) {
    const reason_msg = reasonMsg(reason);
    await speech.speak(reason_msg);
}

/**
 * @brief 補助対象を順に依存色で強調する。
 * @param auxiliaryShapes 理由で参照する補助対象。
 */
export async function showAuxiliaryShapes(auxiliaryShapes : MathEntity[]){
    for(const shape of auxiliaryShapes){
        shape.setMode(ShapeMode.depend);
        await sleep(500);
    }

    await sleep(500);
}

console.log(`Loaded: statement`);
