/**
 * @file plane/ts/plane_ui.ts
 * @brief 作図画面のメニュー・領域・表示設定とCanvasを生成する。
 */
import type { Env } from "./env";
import { setUrlOriginParams, urlBase, urlParams } from "@i18n";
import type { Block, Button, CheckBox, Grid, TextBox } from "@layout";
import { $anchor, $block, $button, $checkbox, $flex, $grid, $textbox, fgColor } from "@layout";
import { saveJson } from "./operation";
import { makeToolButtons } from "./tool_context";
/**
 * @brief 作図画面を構成する領域と表示設定を表す。
 */
export class Plane {
    /**
     * @brief メニューを置く領域。
     */
    menu_block : Block;
    /**
     * @brief 作図ツールを置く領域。
     */
    tool_block : Block;
    /**
     * @brief 数式などの文字入力を置く領域。
     */
    text_block : Block;
    /**
     * @brief Canvasを置く領域。
     */
    canvas_block : Block;
    /**
     * @brief 属性編集部品を置く領域。
     */
    property_block : Grid;
    /**
     * @brief 図形の履歴を置く領域。
     */
    shapes_block : Block;
    /**
     * @brief 字幕を表示する部品。
     */
    narration_box : TextBox;
    /**
     * @brief 編集操作を許すモード。
     */
    editMode : boolean;

    /**
     * @brief 座標軸の表示指定。
     */
    show_axis! : CheckBox;
    /**
     * @brief 格子の表示指定。
     */
    show_grid! : CheckBox;
    /**
     * @brief 格子位置へ吸着させる指定。
     */
    snap_to_grid! : CheckBox;
    /**
     * @brief 定理の前提となる図形の状態を記録するボタン。
     */
    theorem_start_button : Button;
    /**
     * @brief 定理の主張となる図形の指定を開始するボタン。
     */
    theorem_finish_button : Button;
    /**
     * @brief 保存済みの作図一覧を表示するボタン。
     */
    drawing_list_button : Button;
    /**
     * @brief 定理一覧を表示するボタン。
     */
    theorem_list_button : Button;

    /**
     * @brief 作図画面を構成する領域と表示設定を初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(readonly env: Env){
        env.plane = this;

        setUrlOriginParams();
        this.editMode = (urlParams.get("mode") == "edit");

        const tool_buttons = makeToolButtons(env);

        env.plane.show_axis = $checkbox({
            text : "Axis",
            /**
             * @brief 入力値の変更を表示設定または対象の属性へ反映する。
             * @param ev ブラウザーから届いたイベント。
             */
            change : async (ev : Event)=>{
                env.view!.dirty = true;
            }
        });

        env.plane.show_grid = $checkbox({
            text : "Grid",
            /**
             * @brief 入力値の変更を表示設定または対象の属性へ反映する。
             * @param ev ブラウザーから届いたイベント。
             */
            change : async (ev : Event)=>{
                env.view!.dirty = true;
            }
        });

        env.plane.snap_to_grid = $checkbox({
            text : "Snap to Grid",
        });

        const save_anchor = $anchor({
        });

        this.theorem_start_button = $button({
            id : env.domId("theorem-start-button"),
            text : "定理開始",
            /**
             * @brief 定理開始ボタンのクリックを処理する。
             * @param ev ブラウザーから届いたイベント。
             */
            click : async(ev : MouseEvent)=>{
            }
        });

        this.theorem_finish_button = $button({
            id : env.domId("theorem-finish-button"),
            text : "定理完了",
            /**
             * @brief 定理完了ボタンのクリックを処理する。
             * @param ev ブラウザーから届いたイベント。
             */
            click : async(ev : MouseEvent)=>{
            }
        });

        this.drawing_list_button = $button({
            id : env.domId("drawing-list-button"),
            text : "作図一覧",
            /**
             * @brief 作図一覧ボタンのクリックを処理する。
             * @param ev ブラウザーから届いたイベント。
             */
            click : async(ev : MouseEvent)=>{
            }
        });

        this.theorem_list_button = $button({
            id : env.domId("theorem-list-button"),
            text : "定理一覧",
            /**
             * @brief 定理一覧ボタンのクリックを処理する。
             * @param ev ブラウザーから届いたイベント。
             */
            click : async(ev : MouseEvent)=>{
            }
        });

        this.menu_block = $flex({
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
                    /**
                     * @brief クリックした図形と位置を入力途中の状態へ反映する。
                     * @param ev ブラウザーから届いたイベント。
                     */
                    click : async(ev : MouseEvent)=>{
                        await env.view!.undo();
                    }
                })
                ,
                $button({
                    width : "24px",
                    height : "24px",
                    url : `${urlBase}/../plane/images/redo.png`,
                    /**
                     * @brief クリックした図形と位置を入力途中の状態へ反映する。
                     * @param ev ブラウザーから届いたイベント。
                     */
                    click : async(ev : MouseEvent)=>{
                        await env.view!.redo();
                    }
                })
                ,
                $button({
                    text : "Save",
                    /**
                     * @brief クリックした図形と位置を入力途中の状態へ反映する。
                     * @param ev ブラウザーから届いたイベント。
                     */
                    click : async(ev : MouseEvent)=>{
                        saveJson(env, save_anchor);
                    }
                })
                ,
                save_anchor
                ,
                this.theorem_start_button
                ,
                this.theorem_finish_button
                ,
                this.drawing_list_button
                ,
                this.theorem_list_button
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

    /**
     * @brief 作図画面の属性・文字などの表示領域を空にする。
     */
    clearPlane(){
        this.text_block.div.innerHTML = "";
        this.narration_box.div.innerHTML = "";
    }
}

console.log(`Loaded: plane-ui`);

/**
 * @brief 指定領域へ作図用Canvasを生成して接続する。
 * @param env 状態と表示を所有する作図環境。
 * @param div 表示先のdiv要素。
 * @return 取得・生成したDOM要素。
 */
export function makeCanvas(env: Env, div : HTMLElement) : HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.id = env.domId("main-canvas");
    canvas.style.width  = "100%";
    canvas.style.height = "100%";

    div.append(canvas);

    return canvas;
}
