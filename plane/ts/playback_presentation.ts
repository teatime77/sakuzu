/** 再生する作図要素の種類に応じた読み上げと強調表示。 */
import type { AbstractSpeech, Reading } from "@i18n";
import { isEdge, msg, TT } from "@i18n";
import { makeNodeTextByApp, parseMath, showFlow } from "@parser";
import { isExprTransform } from "./deduction/expr_transform";
import { isShapeEquation } from "./deduction/shape_equation";
import { ShapeMode } from "./enums";
import { isMotion } from "./geometry";
import type { MathEntity } from "./json";
import { isTextBlock } from "./json";
import { speakAndHighlight } from "./narration";
import { showProperty } from "./property_panel";
import type { Shape } from "./shape";
import { isStatement } from "./statement";

export async function playShape(speech : AbstractSpeech, all_shapes : MathEntity[], named_all_shape_map : Map<string, Shape>, shape : MathEntity){
    showProperty(shape, 0);

    let highlighted = new Set<Reading>();

    if( isExprTransform(shape)){
        await shape.speakExprTransform(speech);
    }
    else if( isShapeEquation(shape)){
    }
    else if( isStatement(shape)){
        await shape.showReasonAndStatement(speech);
    }
    else if( isMotion(shape)){
        await shape.animate(speech);
    }
    else{

        const root_reading = shape.reading();
        if(root_reading.text == ""){

        }
        else if(root_reading.args.length == 0){

            await speakAndHighlight(shape, speech, [root_reading.text]);
        }
        else{

            const text = root_reading.prepareReading();

            const readings = root_reading.getAllReadings();

            msg(`reading:${shape.constructor.name} ${text}`);
            msg("    " + readings.map(x => `[${x.start}->${x.end}:${x.text}]`).join(" "));

            speech.callback = (idx : number)=>{
                for(const reading of readings){
                    if(reading.start <= idx){

                        if(!highlighted.has(reading)){
                            msg(`hilight: start:${reading.start} ${reading.text}`);
                            reading.readable.highlight(true);
                            highlighted.add(reading);
                        }
                    }
                }
            }

            if(text != ""){
                await speech.speak(TT(text));
            }
        }
    }

    await speech.waitEnd();

    Array.from(highlighted.values()).forEach(x => x.readable.highlight(false));
    speech.callback = undefined;

    if( isShapeEquation(shape) ||  isExprTransform(shape)){
        const [node, text] = makeNodeTextByApp(shape.equation);

        const div_child = shape.textBlock.div.children[0] as HTMLElement;

        /*
            const id = setInterval(()=>{
                speech.prevCharIndex++;
                if(text.length < speech.prevCharIndex){
                    clearInterval(id);
                }
            }, 100);
        */
        if(isEdge){

            await showFlow(speech, shape.equation, shape.textBlock.div, named_all_shape_map);
        }
        else{

            div_child.style.backgroundColor = "blue";
            await speech.speak(text);
        }

        await speech.waitEnd();
        div_child.style.backgroundColor = "";
    }
    else if( isTextBlock(shape) && shape.isTex){
        const term = parseMath(shape.text);

        await showFlow(speech, term, shape.div, named_all_shape_map);
    }
    else if( isStatement(shape) && shape.mathText != ""){
        const term = parseMath(shape.mathText);

        if(shape.latexBox == undefined){
            shape.latexBox = shape.makeTexUI();
        }

        await showFlow(speech, term, shape.latexBox.div, named_all_shape_map);
    }

    all_shapes.forEach(x => {x.setMode(ShapeMode.none); });
}
