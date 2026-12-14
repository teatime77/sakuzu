/** 作図履歴と図形選択ボタンの表示。 */
import { MyError, assert } from "@i18n";
import type { Button, UI } from "@layout";
import { $button, Layout } from "@layout";
import { ShapeMode } from "./enums";
import type { MathEntity } from "./json";
import { urlBase } from "./plane_environment";
import { PlayBack__setStartIndex } from "./playback_state";
import { propertyServices } from "./property_services";
import { isPolygon } from "./shape";
import { isStatement } from "./statement";
import { toolList } from "./tool_registry";
import { toolActions } from "./tool_state";
import { ViewState } from "./view_state";

export function makeShapeButton(shape : MathEntity, in_shape_history : boolean) : Button {
    let shape_img_name : string | undefined;

    for(const [ tool, img_name, title, shape_classes] of toolList){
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
            PlayBack__setStartIndex(shape);

            if(button.parent == ViewState.Plane__one!.shapes_block && isStatement(shape)){
                toolActions.setToolByShape(shape);
            }

            propertyServices.showProperty(shape, 0);
        }

        ViewState.View__current!.resetMode();
        shape.setMode(ShapeMode.target);
    };

    return button;
}

export function addToShapeHistory(shape : MathEntity){
    const button = makeShapeButton(shape, true);

    ViewState.Plane__one!.shapes_block.addChild(button);
    assert(ViewState.Plane__one!.shapes_block.children.length == ViewState.View__current!.shapes.length);
    Layout.root.updateRootLayout();
}

export function pushShapeList(ui : UI){
    ViewState.Plane__one!.shapes_block.addChild(ui);
    Layout.root.updateRootLayout();
}

export function popShapeList() : UI | undefined {
    const child = ViewState.Plane__one!.shapes_block.popChild();
    Layout.root.updateRootLayout();
    return child;
}

export function clearShapeList(){
    ViewState.Plane__one!.shapes_block.clear();
    Layout.root.updateRootLayout();
}
