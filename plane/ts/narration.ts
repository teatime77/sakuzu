/**
 * @file plane/ts/narration.ts
 * @brief 理由と補助図形の読み上げ・強調表示。
 */
import type { AbstractSpeech } from "@i18n";
import { assert, sleep } from "@i18n";
import { reasonMsg } from "./deduction/reasons";
import { ParallelogramReason, RhombusReason, ShapeMode } from "./enums";
import type { MathEntity } from "./json";

/**
 * @brief 説明文の読み上げと、依存元・対象の順の強調表示を進める。
 * @param shape 処理対象の図形。
 * @param speech 読み上げる内容と発話状態。
 * @param lines 処理対象の文字列の各行。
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
 * @brief 理由番号に対応する説明を音声へ渡す。
 * @param speech 読み上げる内容と発話状態。
 * @param reason 成立根拠を表す理由番号。
 */
export async function speakReason(speech : AbstractSpeech, reason : number) {
    const reason_msg = reasonMsg(reason);
    await speech.speak(reason_msg);
}

/**
 * @brief 理由に応じた補助図形を順に強調表示する。
 * @param reason 成立根拠を表す理由番号。
 * @param auxiliaryShapes 理由や補助条件を表す図形の並び。
 */
export async function showAuxiliaryShapes(reason : number, auxiliaryShapes : MathEntity[]){
    switch(reason){
    case ParallelogramReason.each_opposite_sides_are_equal:
    case ParallelogramReason.each_opposite_sides_are_parallel:
    case ParallelogramReason.each_opposite_angles_are_equal:
    case ParallelogramReason.each_diagonal_bisections:
        assert(auxiliaryShapes.length == 4);

        for(const shape of auxiliaryShapes.slice(0, 2)){
            shape.setMode(ShapeMode.depend1);
        }
        await sleep(500);

        for(const shape of auxiliaryShapes.slice(2)){
            shape.setMode(ShapeMode.depend2);
        }
        break;

    case ParallelogramReason.one_opposite_sides_are_parallel_and_equal:
    case RhombusReason.all_sides_are_equal:
        auxiliaryShapes.forEach(
            /**
             * @brief 選択・依存・対象などの表示モードを設定する。
             * @param x 図形要素の処理対象。
             */
            x => x.setMode(ShapeMode.depend));
        break;

    default:
        for(const shape of auxiliaryShapes){
            shape.setMode(ShapeMode.depend);
            await sleep(500);
        }
        break;
    }

    await sleep(500);
}
