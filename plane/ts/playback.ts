import { assert, getPlayMode, msg, MyError, PlayMode, setPlayMode, sleep, Speech, unique } from "@i18n";
import { idMap } from "./entity_state";
import { ShapeMode } from "./enums";
import type { MathEntity } from "./json";
import { isTextBlock } from "./json";
import type { Operation } from "./operation";
import { ClickShape, ClickTerm, EnumSelection, PropertySetting, ToolFinish, ToolSelection } from "./operation";
import { movePointer, moveToolSelectionPointer } from "./playback_pointer";
import { playShape } from "./playback_presentation";
import { PlaybackState } from "./playback_state";
import { setProperty } from "./property_access";
import { showPropertyDlg } from "./property_panel";
import type { Shape } from "./shape";
import { isShape } from "./shape";
import { Builder__setToolByName, isExprTransformBuilder } from "./tool";
import { ToolState } from "./tool_state";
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
