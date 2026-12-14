/** 操作の記録形式と、文字入力・JSON読込・保存。 */
import { assert, msg, MyError, Vec2 } from "@i18n";
import type { Anchor } from "@layout";
import { saveBlob } from "@layout";
import type { Term } from "@parser";
import { Path } from "@parser";
import { isShapeEquation } from "./deduction/shape_equation";
import { EntityState, idMap } from "./entity_state";
import type { TextBlock } from "./json";
import { isTextBlock } from "./json";
import { PlaybackState } from "./playback_context";
import type { Point, Shape } from "./shape";
import { isShape } from "./shape";
import { ViewState } from "./view_state";

export function isToolSelection(obj : any) : obj is ToolSelection {
    return obj instanceof ToolSelection;
}

export function isEnumSelection(obj : any) : obj is EnumSelection {
    return obj instanceof EnumSelection;
}

export function isTextPrompt(obj : any) : obj is TextPrompt {
    return obj instanceof TextPrompt;
}

export function isPropertySetting(obj : any) : obj is PropertySetting {
    return obj instanceof PropertySetting;
}

export function isClickShape(obj : any) : obj is ClickShape {
    return obj instanceof ClickShape;
}

export abstract class Operation {
    operationId : number;
    shapesLength = NaN;
    relationLogsLength = NaN;

    abstract toString() : string;
    abstract toJson() : any;

    constructor(){
        this.operationId = EntityState.Operation__maxId++;
    }

    dump() : string {
        return this.toString();
    }
}

export class ClickShape extends Operation {
    position : Vec2;
    shapeId : string | undefined;
    createdPoint? : Point;

    constructor(position : Vec2, shapeId : string | undefined){
        super();
        this.position = position;
        this.shapeId    = shapeId;
    }

    toString() : string {
        let shape_str = "";

        if(this.shapeId != undefined){
            const shape = idMap.get(this.shapeId) as Shape;
            assert( isShape(shape));
            shape_str = `${this.shapeId} ${shape.constructor.name}`;
        }

        const fnc = (n:number)=>(10 < Math.abs(n) ? n.toFixed(1) : n.toFixed(2));

        const x = fnc(this.position.x);
        const y = fnc(this.position.y);

        return `click ${x} ${y} ${shape_str}`;
    }

    toJson() : any {
        const result: any = {
            op: "click",
            x: Number(this.position.x.toFixed(2)),
            y: Number(this.position.y.toFixed(2)),
        };

        if(this.shapeId != undefined){
            result.shapeId = this.shapeId;
        }

        return result;
    }

    dump() : string {
        if(this.createdPoint == undefined){
            return this.toString();
        }
        else{
            return this.toString() + `point:${this.createdPoint.id} ${this.createdPoint.position}`;
        }
    }
}

export class ClickTerm extends Operation {
    textBlock_id : string;
    indexes : number[];

    constructor(textBlock_id : string, indexes : number[]){
        super();
        this.textBlock_id = textBlock_id;
        this.indexes = indexes.slice();
    }

    getTextBlockTerm() : [TextBlock, Term] {
        let textBlock = ViewState.View__current!.allShapes().find(x => x.id == this.textBlock_id) as TextBlock;
        if(!( isTextBlock(textBlock)) || textBlock.getEquation() == undefined){
            if( isShapeEquation(textBlock)){
                // !!!!!!!!!!!!!!!!!!!!!!!! ソース修正の副作用の経過措置 !!!!!!!!!!!!!!!!!!!!!!!!!!!!
                textBlock = textBlock.textBlock;
                assert(textBlock.getEquation() != undefined);
            }
            else{
                throw new MyError();
            }
        }

        const path = new Path(this.indexes);
        const term  = path.getTerm(textBlock.getEquation()!);

        return [textBlock, term];
    }

    toString() : string {
        if(this.indexes.length == 0){
            msg(`no indexes:term ${this.textBlock_id}`);
        }
        return `term ${this.textBlock_id}  ${this.indexes.join(":")}`;
    }

    toJson() : any {
        const result: any = {
            op: "term",
            textBlock_id: this.textBlock_id,
            indexes: this.indexes.slice()
        };

        return result;
    }
}

export function makeClickTerm(textBlock_id : string, indexes : number[]) : ClickTerm {
    return new ClickTerm(textBlock_id, indexes);
}

export class ToolSelection extends Operation {
    toolName : string;

    constructor(tool_name : string){
        super();
        this.toolName = tool_name;
    }

    toString() : string {
        return `tool  ${this.toolName}`;
    }

    toJson() : any {
        return { op: "tool", name: this.toolName };
    }
}

export class ToolFinish extends Operation {
    toolName : string;

    constructor(tool_name : string){
        super();
        this.toolName = tool_name;
    }

    toString() : string {
        return `finish  ${this.toolName}`;
    }

    toJson() : any {
        return { op: "finish", name: this.toolName };
    }
}

export class EnumSelection extends Operation {
    value     : number;

    constructor(value : number){
        super();
        this.value = value;
    }

    toString() : string {
        return `enum  ${this.value}`;
    }

    toJson() : any {
        return { op: "enum", value: this.value };
    }
}

export class TextPrompt extends Operation {
    text : string;

    constructor(text : string){
        super();
        this.text = text;
    }

    toString() : string {
        return `text  '${this.text}'`;
    }

    toJson() : any {
        return { op: "text", text: this.text };
    }
}

export class PropertySetting extends Operation {
    id    : string;
    name  : string;
    value : string | number;

    constructor(id : string, name : string, value : string | number){
        super();
        this.id    = id;
        this.name  = name;
        this.value = value;
        // msg(`========== Property-Setting:${name} [${value}] ==================================================`)
    }

    toString() : string {
        if(typeof this.value == "string"){

            return `property ${this.id} ${this.name} '${this.value}'`;
        }
        else{

            return `property ${this.id} ${this.name} ${this.value}`;
        }
    }

    toJson() : any {
        const result: any = {
            op: "property",
            id: this.id,
            name: this.name,
            value: this.value
        };

        return result;
    }
}

console.log(`Loaded: operation`);

export function inputTextPrompt(message : string) : string | null {
    let text : string | null;

    if(PlaybackState.View__isPlayBack){

        const operation = PlaybackState.playBackOperations!.next();
        ViewState.View__current!.addOperation(operation);
        if( isTextPrompt(operation)){
            text = operation.text;
        }
        else{
            throw new MyError();
        }
    }
    else{

        text = prompt(message);
        if(text != null){
            ViewState.View__current!.addOperation(new TextPrompt(text.trim()));
        }
    }

    return text;
}

export async function loadOperationsJSON(data: any): Promise<Operation[]> {
    if(data == null || !Array.isArray(data.operations)
        || (data.version !== undefined && (typeof data.version !== "number" || !Number.isFinite(data.version) || data.version < 3))
        || !data.operations.every((operation: any) => operation != null && typeof operation === "object" && !Array.isArray(operation) && typeof operation.op === "string")){
        throw new MyError("Expected operation objects (version 3 or later). Legacy operation strings and shape JSON are no longer supported.");
    }

    const view = ViewState.View__current!;
    view.clearCanvas();

    let operations: Operation[] = [];

    for (const opData of data.operations) {
        let operation: Operation;

        switch (opData.op) {
            case "click": {
                const position = new Vec2(opData.x, opData.y);
                operation = new ClickShape(position, opData.shapeId);
                break;
            }

            case "term": {
                operation = makeClickTerm(opData.textBlock_id, opData.indexes);
                break;
            }

            case "tool": {
                operation = new ToolSelection(opData.name);
                break;
            }

            case "finish": {
                operation = new ToolFinish(opData.name);
                break;
            }

            case "enum": {
                operation = new EnumSelection(opData.value);
                break;
            }

            case "text": {
                operation = new TextPrompt(opData.text);
                break;
            }

            case "property": {
                operation = new PropertySetting(opData.id, opData.name, opData.value);
                break;
            }

            default:
                throw new MyError(`Unknown operation op: ${opData.op}`);
        }

        operations.push(operation);
    }

    return operations;
}

export function saveJson(anchor : Anchor){
    const text = getOperationsText();

    const blob = new Blob([text], { type: 'application/json' });

    saveBlob(anchor, "movie", blob);
}

export function getOperationsText(){
    const data = {
        version : 3,
        operations : ViewState.View__current!.operations.map(x => x.toJson())
    };

    const doc_text = JSON.stringify(data, null, 4);
    msg(`operations-text : \n${doc_text}\n`);

    return doc_text;
}
