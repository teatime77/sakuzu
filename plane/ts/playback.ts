/** 操作記録の再生と、要素ごとの読み上げ・強調表示。 */
import type { AbstractSpeech, Reading } from "@i18n";
import { assert, getPlayMode, isEdge, msg, MyError, PlayMode, setPlayMode, sleep, Speech, TT, unique } from "@i18n";
import { makeNodeTextByApp, parseMath, showFlow } from "@parser";
import { isExprTransform } from "./deduction/expr_transform";
import { isShapeEquation } from "./deduction/shape_equation";
import { idMap } from "./entity_state";
import { ShapeMode } from "./enums";
import { isMotion } from "./geometry";
import type { MathEntity } from "./json";
import { isTextBlock } from "./json";
import { speakAndHighlight } from "./narration";
import type { Operation } from "./operation";
import { ClickShape, ClickTerm, EnumSelection, PropertySetting, ToolFinish, ToolSelection } from "./operation";
import { movePointer, moveToolSelectionPointer, PlaybackState } from "./playback_context";
import { showProperty, showPropertyDlg } from "./property";
import { setProperty } from "./property_context";
import type { Shape } from "./shape";
import { isShape } from "./shape";
import { isStatement } from "./statement";
import { Builder__setToolByName, isExprTransformBuilder } from "./tool";
import { ToolState } from "./tool_context";
import type { View } from "./view";
import { ViewState } from "./view_state";

export async function playBack(play_mode : PlayMode){
    const view : View = ViewState.View__current!;

    const operations_copy = view.operations.slice();
    view.restoreView();
    view.clearCanvas();

    if(!isNaN(PlaybackState.PlayBack__startIndex)){
        play_mode = PlayMode.fastForward;
    }

    setPlayMode(play_mode);

    PlaybackState.playBackOperations = new PlayBack(view, operations_copy);

    assert(view.shapes.length == 0);

    await PlaybackState.playBackOperations.play();

    view.restoreView();

    view.dirty = true;
    view.updateShapes();
}

export class PlayBack {


    private view : View;
    private operations : Operation[];
    private index : number;
    shapeToIndex = new Map<MathEntity,number>();
    private viewShapesLength : number;

    constructor(view : View, operations : Operation[]){
        this.view = view;
        this.operations = operations.slice();
        this.index = 0;
        this.viewShapesLength = view.shapes.length;
    }

    done() : boolean {
        return this.operations.length == this.index;
    }

    next() : Operation {
        if(this.index == PlaybackState.PlayBack__startIndex && getPlayMode() == PlayMode.fastForward){
            PlaybackState.PlayBack__startIndex = NaN;
            setPlayMode(PlayMode.normal);
        }

        const shapes = this.view.shapes.slice(this.viewShapesLength);
        for(const shape of shapes){
            this.shapeToIndex.set(shape, this.index);
        }

        this.viewShapesLength = this.view.shapes.length;

        return this.operations[this.index++];
    }

    peek() : Operation {
        return this.operations[this.index];
    }

    async play(){
        PlaybackState.View__isPlayBack = true;

        const view : View = ViewState.View__current!;
        let start_shape_idx = view.shapes.length;

        const speech = new Speech();

        let new_shapes : MathEntity[] = view.shapes.slice();
        const named_all_shape_map = new Map<string, Shape>();

        while(!this.done()){
            if(getPlayMode() == PlayMode.stop){

                // view.operations = operations_copy;
                break;
            }

            while(this.peek() instanceof EnumSelection){
                msg(`wait for show menu`);
                await sleep(100);
            }

            const operation = this.next();
            view.addOperation(operation);
            if(operation instanceof ClickShape){
                await movePointer(operation.position);
                let shape : Shape | undefined;
                if(operation.shapeId != undefined){
                    shape = idMap.get(operation.shapeId) as Shape;
                    if( isTextBlock(shape)){
                        shape = undefined;
                    }
                    else if( isShape(shape)){
                    }
                    else{
                        msg(`no shape: ${operation.shapeId}`)
                        const ids = Array.from(idMap.keys()).sort();
                        for(const id of ids){
                            msg(`  ${id} ${idMap.get(id)!.constructor.name}`);
                        }

                        throw new MyError();
                    }
                }
                await ToolState.Builder__tool!.click(view, operation.position, shape);
            }
            else if(operation instanceof ClickTerm){
                if( isExprTransformBuilder(ToolState.Builder__tool)){
                    const [textBlock, term] = operation.getTextBlockTerm();
                    await ToolState.Builder__tool.termClick(term, textBlock);
                }
                else{
                    throw new MyError();
                }
            }
            else if(operation instanceof ToolSelection){
                await moveToolSelectionPointer(operation);
                await Builder__setToolByName(operation.toolName, false);
            }
            else if(operation instanceof ToolFinish){
                assert(ToolState.Builder__toolName == operation.toolName);
                await ToolState.Builder__tool!.finish(view);
            }
            else if(operation instanceof PropertySetting){
                const shape = view.allShapes().find(x => x.id == operation.id)!;
                if(shape == undefined){
                    msg(`no shape for Property-Setting:${operation.id}`);
                    throw new MyError();
                }

                if([ "name", "lineKind", "angleMark" ].includes(operation.name)){
                    await showPropertyDlg(shape, operation);
                }
                else{
                    setProperty(shape, operation.name, operation.value);
                }
            }
            else{
                throw new MyError();
            }

            if(ToolState.Builder__tool!.done){
                ToolState.Builder__tool!.done = false;

                const shapes = view.shapes.slice(start_shape_idx);
                for(const shape of shapes){
                    let sub_shapes : Shape[] = [];
                    shape.getAllShapes(sub_shapes);
                    sub_shapes = unique(sub_shapes);

                    sub_shapes.forEach(x => x.show());
                    new_shapes = unique(new_shapes.concat(sub_shapes));

                    const named_sub_shapes = sub_shapes.filter(x => isShape(x) && x.name != "") as Shape[];
                    named_sub_shapes.forEach(x => named_all_shape_map.set(x.name, x));

                    // shape.allShapes().forEach(x => x.show());

                    shape.setRelations();

                    if(shape.mute){
                        continue;
                    }

                    await playShape(speech, new_shapes, named_all_shape_map, shape);
                }

                start_shape_idx = view.shapes.length;
                await speech.waitEnd();
            }

            view.dirty = true;
        }

        new_shapes.forEach(x => {x.show(); x.setMode(ShapeMode.none); });

        PlaybackState.View__isPlayBack = false;

        setPlayMode(PlayMode.stop);
        PlaybackState.PlayBack__startIndex = NaN;
    }
}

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
