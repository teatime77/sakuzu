import type { Env } from "./env";
/** 作図履歴と図形選択ボタンの表示。 */
import { MyError, assert } from "@i18n";
import type { Button, UI } from "@layout";
import { $button, Layout } from "@layout";
import { ShapeMode } from "./enums";
import type { MathEntity } from "./json";
import { urlBase } from "./plane_environment";
import { PlayBack__setStartIndex } from "./playback_context";
import { propertyServices } from "./property_context";
import { isPolygon } from "./shape";
import { isStatement } from "./statement";
import { toolActions, availableTools } from "./tool_context";
export function makeShapeButton(env: Env, shape : MathEntity, in_shape_history : boolean) : Button {
    let shape_img_name : string | undefined;

    for(const [ , img_name, , shape_classes] of availableTools()){
        if(shape_classes.some(x => x.name == shape.constructor.name)){

            shape_img_name = img_name;
            break;
        }
    }

    if(shape_img_name == undefined){
        if( isPolygon(shape)){
            shape_img_name = "polygon";
        }
        else{

            throw new MyError(`unknown shape class name:[${shape.constructor.name}]`);
        }
    }

    const button = $button({
        url    : `${urlBase}/../plane/images/${shape_img_name}.png`,
        width  : "20px",
        height : "20px",
    });

    button.click = async (ev : MouseEvent)=>{
        if(in_shape_history){
            PlayBack__setStartIndex(env, shape);

            if(button.parent == env.plane!.shapes_block && isStatement(shape)){
                toolActions.setToolByShape(env, shape);
            }

            propertyServices.showProperty(env, shape, 0);
        }

        env.view!.resetMode();
        shape.setMode(ShapeMode.target);
    };

    return button;
}

export function addToShapeHistory(env: Env, shape : MathEntity){
    const button = makeShapeButton(env, shape, true);

    env.plane!.shapes_block.addChild(button);
    assert(env.plane!.shapes_block.children.length == env.view!.shapes.length);
    Layout.root.updateRootLayout();
}

export function pushShapeList(env: Env, ui : UI){
    env.plane!.shapes_block.addChild(ui);
    Layout.root.updateRootLayout();
}

export function popShapeList(env: Env) : UI | undefined {
    const child = env.plane!.shapes_block.popChild();
    Layout.root.updateRootLayout();
    return child;
}

export function clearShapeList(env: Env){
    env.plane!.shapes_block.clear();
    Layout.root.updateRootLayout();
}
