import type { Env } from "./env";
/** 操作の記録形式と、JSON読込・保存。 */
import { assert, msg, MyError, Vec2 } from "@i18n";
import type { Anchor } from "@layout";
import { saveBlob } from "@layout";
import type { Point, Shape } from "./shape";
import { isShape } from "./shape";
export function isToolSelection(obj : any) : obj is ToolSelection {
    return obj instanceof ToolSelection;
}

export function isEnumSelection(obj : any) : obj is EnumSelection {
    return obj instanceof EnumSelection;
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

    constructor(readonly env: Env){
        this.operationId = env.entity.Operation__maxId++;
    }

    dump() : string {
        return this.toString();
    }
}

export class ClickShape extends Operation {
    position : Vec2;
    shapeId : string | undefined;
    createdPoint? : Point;

    constructor(env: Env, position : Vec2, shapeId : string | undefined){
        super(env);
        this.position = position;
        this.shapeId    = shapeId;
    }

    toString() : string {
        let shape_str = "";

        if(this.shapeId != undefined){
            const shape = this.env.idMap.get(this.shapeId) as Shape;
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

export class ToolSelection extends Operation {
    toolName : string;

    constructor(env: Env, tool_name : string){
        super(env);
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

    constructor(env: Env, tool_name : string){
        super(env);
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

    constructor(env: Env, value : number){
        super(env);
        this.value = value;
    }

    toString() : string {
        return `enum  ${this.value}`;
    }

    toJson() : any {
        return { op: "enum", value: this.value };
    }
}

export class PropertySetting extends Operation {
    id    : string;
    name  : string;
    value : string | number;

    constructor(env: Env, id : string, name : string, value : string | number){
        super(env);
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

export async function loadOperationsJSON(env: Env, data: any): Promise<Operation[]> {
    if(data == null || !Array.isArray(data.operations)
        || (data.version !== undefined && (typeof data.version !== "number" || !Number.isFinite(data.version) || data.version < 3))
        || !data.operations.every((operation: any) => operation != null && typeof operation === "object" && !Array.isArray(operation) && typeof operation.op === "string")){
        throw new MyError("Expected operation objects (version 3 or later). Legacy operation strings and shape JSON are no longer supported.");
    }

    const view = env.view!;
    view.clearCanvas();

    let operations: Operation[] = [];

    for (const opData of data.operations) {
        let operation: Operation;

        switch (opData.op) {
            case "click": {
                const position = new Vec2(opData.x, opData.y);
                operation = new ClickShape(env, position, opData.shapeId);
                break;
            }

            case "tool": {
                operation = new ToolSelection(env, opData.name);
                break;
            }

            case "finish": {
                operation = new ToolFinish(env, opData.name);
                break;
            }

            case "enum": {
                operation = new EnumSelection(env, opData.value);
                break;
            }

            case "property": {
                operation = new PropertySetting(env, opData.id, opData.name, opData.value);
                break;
            }

            default:
                throw new MyError(`Unknown operation op: ${opData.op}`);
        }

        operations.push(operation);
    }

    return operations;
}

export function saveJson(env: Env, anchor : Anchor){
    const text = getOperationsText(env);

    const blob = new Blob([text], { type: 'application/json' });

    saveBlob(anchor, "movie", blob);
}

export function getOperationsText(env: Env){
    const data = {
        version : 3,
        operations : env.view!.operations.map(x => x.toJson())
    };

    const doc_text = JSON.stringify(data, null, 4);
    msg(`operations-text : \n${doc_text}\n`);

    return doc_text;
}
