import { setOnSpeak } from "@i18n";
import type { Block, CheckBox, Grid, TextBox } from "@layout";
import { $anchor, $block, $button, $checkbox, $flex, $grid, $textbox, fgColor } from "@layout";
import { saveJson } from "./operation_storage";
import { setUrlOriginParams, urlBase, urlParams } from "./plane_environment";
import { makeToolButtons } from "./tool_registry";
import { ViewState } from "./view_state";

export class Plane {
    menu_block : Block;
    tool_block : Block;
    text_block : Block;
    canvas_block : Block;
    property_block : Grid;
    shapes_block : Block;
    narration_box : TextBox;
    editMode : boolean;

    show_axis! : CheckBox;
    show_grid! : CheckBox;
    snap_to_grid! : CheckBox;

    constructor(){
        ViewState.Plane__one = this;

        setUrlOriginParams();
        this.editMode = (urlParams.get("mode") == "edit");

        const tool_buttons = makeToolButtons();

        ViewState.Plane__one.show_axis = $checkbox({
            text : "Axis",
            change : async (ev : Event)=>{
                ViewState.View__current!.dirty = true;
            }
        });

        ViewState.Plane__one.show_grid = $checkbox({
            text : "Grid",
            change : async (ev : Event)=>{
                ViewState.View__current!.dirty = true;
            }
        });

        ViewState.Plane__one.snap_to_grid = $checkbox({
            text : "Snap to Grid",
        });

        const save_anchor = $anchor({
        });

        this.menu_block = $flex({
            children : [
                ViewState.Plane__one.show_axis
                ,
                ViewState.Plane__one.show_grid
                ,
                ViewState.Plane__one.snap_to_grid
                ,
                $button({
                    width : "24px",
                    height : "24px",
                    url : `${urlBase}/../plane/images/undo.png`,
                    click : async(ev : MouseEvent)=>{
                        await ViewState.View__current!.undo();
                    }
                })
                ,
                $button({
                    width : "24px",
                    height : "24px",
                    url : `${urlBase}/../plane/images/redo.png`,
                    click : async(ev : MouseEvent)=>{
                        await ViewState.View__current!.redo();
                    }
                })
                ,
                $button({
                    text : "Save",
                    click : async(ev : MouseEvent)=>{
                        saveJson(save_anchor);
                    }
                })
                ,
                save_anchor
            ],
        });

        this.tool_block = $grid({
            id : "tool-block",
            columns  : "36px 36px",
            children : tool_buttons,
        });

        this.text_block = $flex({
            id : "text-block",
            children : [],
        });

        this.canvas_block = $block({
            width:"960px",
            height:"480px",
            children : [],
            color : fgColor,
            // backgroundColor : "cornsilk"
        });

        this.property_block = $grid({
            id : "property-div",
            columns  : "50% 50%",
            children : [],
        });

        this.shapes_block = $flex({
            id : "shapes-block",
            direction : "column",
            children : [],
        });

        this.narration_box = $textbox({
            id : "narration-box",
            text : "",
            color : fgColor,
            padding : 20,
            textAlign : "center",
            fontSize : "48px",
        });

        setOnSpeak( (text : string)=>{
            this.narration_box.setText(text);
        });
    }

    clearPlane(){
        this.text_block.div.innerHTML = "";
        this.narration_box.div.innerHTML = "";
    }
}

console.log(`Loaded: plane-ui`);

export function makeCanvas(div : HTMLElement) : HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.id = "main-canvas";
    canvas.style.width  = "100%";
    canvas.style.height = "100%";

    div.append(canvas);

    return canvas;
}

export function makeGrid(plane : Plane){
    const root = $grid({
        rows     : "25px 100% 25px 80px",
        children:[
            $grid({
                children: [
                    plane.menu_block
                ]
            })
            ,
            $grid({
                columns  : "50px 50% 50% 300px",

                children : [
                    plane.tool_block
                    ,
                    plane.text_block
                    ,
                    plane.canvas_block
                    ,
                    plane.property_block
                ]
            })
            ,
            plane.shapes_block
            ,
            plane.narration_box
        ]
    });

    return root;
}
