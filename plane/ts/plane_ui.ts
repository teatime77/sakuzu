/**
 * @file plane/ts/plane_ui.ts
 * @brief 作図のツール・canvas・属性・字幕を配置する画面部品を構成する。
 */
import type { Env } from "./env";
import type { Block, CheckBox, Grid, TextBox } from "@layout";
import { $anchor, $block, $button, $checkbox, $flex, $grid, $textbox, fgColor } from "@layout";
import { saveJson } from "./operation";
import { setUrlOriginParams, urlBase, urlParams } from "./plane_environment";
import { makeToolButtons } from "./tool_context";
import { createTheoremStartButton, TheoremStartController } from "./theorem/theorem_start";
/**
 * @brief 一つの作図環境のcanvas・ツール・字幕・属性画面をまとめる。
 */
export class Plane {
    /**
     * @brief 保存・再生などのメニュー部品を置く領域。
     */
    menu_block : Block;
    /**
     * @brief 作図ツールの選択ボタンを置く領域。
     */
    tool_block : Block;
    /**
     * @brief 数式などの本文表示を置く領域。
     */
    text_block : Block;
    /**
     * @brief canvasと作図上の文字を置く領域。
     */
    canvas_block : Block;
    /**
     * @brief 選択した図形の属性を編集するグリッド。
     */
    property_block : Grid;
    /**
     * @brief 図形の生成履歴を置く領域。
     */
    shapes_block : Block;
    /**
     * @brief 読み上げ中の字幕を表示する部品。
     */
    narration_box : TextBox;
    /**
     * @brief 編集向けの機能を有効にするかどうか。
     */
    editMode : boolean;

    /**
     * @brief 座標軸表示を切り替えるチェック部品。
     */
    show_axis! : CheckBox;
    /**
     * @brief 格子表示を切り替えるチェック部品。
     */
    show_grid! : CheckBox;
    /**
     * @brief 格子点へのスナップを切り替えるチェック部品。
     */
    snap_to_grid! : CheckBox;

    /**
     * @brief Planeの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env){
        env.plane = this;

        setUrlOriginParams();
        this.editMode = (urlParams.get("mode") == "edit");

        const tool_buttons = makeToolButtons(env);

        env.plane.show_axis = $checkbox({
            text : "Axis",
            icon : 1,
            title : "Axis：方眼の表示を切り替える",
            /**
             * @brief 入力値の変更を対応する属性または表示状態へ反映する。
             * @param ev この処理を起動したイベント。
             */
            change : async (ev : Event)=>{
                env.view!.dirty = true;
            }
        });

        env.plane.show_grid = $checkbox({
            text : "Grid",
            icon : 2,
            title : "Grid：座標軸の表示を切り替える",
            /**
             * @brief 入力値の変更を対応する属性または表示状態へ反映する。
             * @param ev この処理を起動したイベント。
             */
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
                    /**
                     * @brief クリックに応じて所属画面の操作を実行する。
                     * @param ev この処理を起動したイベント。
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
                     * @brief クリックに応じて所属画面の操作を実行する。
                     * @param ev この処理を起動したイベント。
                     */
                    click : async(ev : MouseEvent)=>{
                        await env.view!.redo();
                    }
                })
                ,
                $button({
                    text : "Save",
                    icon : 4,
                    title : "作図操作の履歴をJSONファイルとして保存する",
                    /**
                     * @brief 作図操作の履歴をJSONファイルとして保存する操作を処理する。
                     * @param ev この処理を起動したイベント。
                     */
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
            color : fgColor,
        });
        this.property_block.div.style.overflow = "auto";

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
     * @brief 本文と字幕の表示内容を空にする。
     */
    clearPlane(){
        this.text_block.div.innerHTML = "";
        this.narration_box.div.innerHTML = "";
    }
}

console.log(`Loaded: plane-ui`);

/**
 * @brief 所属環境で重複しないIDのcanvasを生成し、指定した親へ取り付ける。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param div 表示先となるHTML要素。
 * @return 生成または取得したcanvas要素。
 */
export function makeCanvas(env: Env, div : HTMLElement) : HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.id = env.domId("main-canvas");
    canvas.style.width  = "100%";
    canvas.style.height = "100%";

    div.append(canvas);

    return canvas;
}
