/**
 * @file plane/ts/narration.ts
 * @brief 図形・理由・補助対象の読み上げと表示の強調を進める。
 */
import type { AbstractSpeech } from "@i18n";
import { sleep } from "@i18n";
import { reasonMsg } from "./deduction/reasons";
import { ShapeMode } from "./enums";
import type { MathEntity } from "./json";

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
