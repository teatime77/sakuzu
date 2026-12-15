import type { Env } from "./env";
import type { Block, CheckBox, Grid, TextBox } from "@layout";
import { $anchor, $block, $button, $checkbox, $flex, $grid, $textbox, fgColor } from "@layout";
import { saveJson } from "./operation";
import { setUrlOriginParams, urlBase, urlParams } from "./plane_environment";
import { makeToolButtons } from "./tool_context";
import { createTheoremStartButton, TheoremStartController } from "./theorem/theorem_start";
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

    constructor(readonly env: Env){
        env.plane = this;

        setUrlOriginParams();
        this.editMode = (urlParams.get("mode") == "edit");

        const tool_buttons = makeToolButtons(env);

        env.plane.show_axis = $checkbox({
            text : "Axis",
            icon : 1,
            title : "Axis：方眼の表示を切り替える",
            change : async (ev : Event)=>{
                env.view!.dirty = true;
            }
        });

        env.plane.show_grid = $checkbox({
            text : "Grid",
            icon : 2,
            title : "Grid：座標軸の表示を切り替える",
            change : async (ev : Event)=>{
                env.view!.dirty = true;
            }
        });

        env.plane.snap_to_grid = $checkbox({
            text : "Snap to Grid",
            icon : 3,
            title : "作図位置を格子点に合わせる",
        });

        const save_anchor = $anchor({
        });
        const theoremStart = new TheoremStartController(env);
        env.theoremStart = theoremStart;

        this.menu_block = $flex({
            className : "icon-toolbar icon-toolbar-layout",
            children : [
                env.plane.show_axis
                ,
                env.plane.show_grid
                ,
                env.plane.snap_to_grid
                ,
                $button({
                    width : "24px",
                    height : "24px",
                    url : `${urlBase}/../plane/images/undo.png`,
                    click : async(ev : MouseEvent)=>{
                        await env.view!.undo();
                    }
                })
                ,
                $button({
                    width : "24px",
                    height : "24px",
                    url : `${urlBase}/../plane/images/redo.png`,
                    click : async(ev : MouseEvent)=>{
                        await env.view!.redo();
                    }
                })
                ,
                $button({
                    text : "Save",
                    icon : 4,
                    title : "作図操作の履歴をJSONファイルとして保存する",
                    click : async(ev : MouseEvent)=>{
                        saveJson(env, save_anchor);
                    }
                })
                ,
                save_anchor,
                createTheoremStartButton(theoremStart)
            ],
        });

        this.tool_block = $grid({
            id : env.domId("tool-block"),
            columns  : "36px 36px",
            children : tool_buttons,
        });

        this.text_block = $flex({
            id : env.domId("text-block"),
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
            id : env.domId("property-div"),
            columns  : "50% 50%",
            children : [],
        });

        this.shapes_block = $flex({
            id : env.domId("shapes-block"),
            direction : "column",
            children : [],
        });

        this.narration_box = $textbox({
            id : env.domId("narration-box"),
            text : "",
            color : fgColor,
            padding : 20,
            textAlign : "center",
            fontSize : "48px",
        });

    }

    clearPlane(){
        this.text_block.div.innerHTML = "";
        this.narration_box.div.innerHTML = "";
    }
}

console.log(`Loaded: plane-ui`);

export function makeCanvas(env: Env, div : HTMLElement) : HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.id = env.domId("main-canvas");
    canvas.style.width  = "100%";
    canvas.style.height = "100%";

    div.append(canvas);

    return canvas;
}
