/** 理由と補助図形の読み上げ・強調表示。 */
import type { AbstractSpeech } from "@i18n";
import { sleep } from "@i18n";
import { reasonMsg } from "./deduction/reasons";
import { ShapeMode } from "./enums";
import type { MathEntity } from "./json";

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

export async function speakReason(speech : AbstractSpeech, reason : number) {
    const reason_msg = reasonMsg(reason);
    await speech.speak(reason_msg);
}

export async function showAuxiliaryShapes(auxiliaryShapes : MathEntity[]){
    for(const shape of auxiliaryShapes){
        shape.setMode(ShapeMode.depend);
        await sleep(500);
    }

    await sleep(500);
}
