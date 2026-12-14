/** 作図画面の起動と、モデル・画面操作の接続。 */
import { msg } from "@i18n";
import type { Grid, RadioButton, UI } from "@layout";
import { closeDlg } from "@layout";
import { isShapeProposition } from "./deduction/proposition";
import { isAngle } from "./dimension_symbol";
import { textBlockEvent } from "./json";
import { ToolFinish } from "./operation";
import type { Plane } from "./plane_ui";
import { makeCanvas } from "./plane_ui";
import { initPlay } from "./playback_pointer";
import { PlaybackState } from "./playback_state";
import { showProperty, showPropertyDlg } from "./property_panel";
import { setPropertyServices } from "./property_services";
import { setRelationTypes } from "./relations";
import { makeSelectionDlg } from "./selection_dialog";
import { isTriangle } from "./shape";
import { getEquationOfTextBlock, getTextOfTextBlock, setCaptionEvent, texClickOfTextBlock } from "./text_block_controller";
import { makeCssClass } from "./text_block_dom";
import { setTextBlockServices } from "./text_block_services";
import { Builder__builderResetTool, Builder__setToolByName, Builder__setToolByShape, SelectionTool, isExprTransformBuilder, isShapeEquationBuilder } from "./tool";
import { initializeToolCatalog } from "./tool_catalog";
import { ToolState, setToolActions } from "./tool_state";
import { View } from "./view";

/** モデルと画面の接続を、画面生成前に明示的に初期化する。 */
export function initializePlaneServices(): void {
    initializeToolCatalog();
    setTextBlockServices({ setCaptionEvent, getEquationOfTextBlock, texClickOfTextBlock, getTextOfTextBlock });
    setPropertyServices({ showProperty });
    setToolActions({ setToolByShape: Builder__setToolByShape });
    setRelationTypes({ isTriangle, isShapeProposition, isAngle });
}

export async function initPlane(plane : Plane, root : Grid){
    initPlay();
    makeCssClass();

    plane.tool_block.onChange = async (ui : UI)=>{
        const button = ui as RadioButton;

        const tool_name = button.button.value;
        await Builder__setToolByName(tool_name, true);
    }

    const canvas = makeCanvas(plane.canvas_block.div);

    const view = new View(canvas);

    viewEvent(view);

    await Builder__setToolByName(SelectionTool.name, false);

    await makeSelectionDlg();
}

export function viewEvent(view : View){
    view.canvas.addEventListener("click"      , async (ev : MouseEvent)=>{
        await view.click(ev);
    }, { signal: view.eventSignal });

    view.canvas.addEventListener("dblclick"   , async (ev : MouseEvent)=>{
        await view.dblclick(ev);
    }, { signal: view.eventSignal });

    view.canvas.addEventListener("contextmenu", async (ev : MouseEvent)=>{
        msg("contextmenu");
        ev.stopPropagation();
        ev.preventDefault();

        const position = view.getPositionInCanvas(ev);
        const shape = view.getShape(position);
        if(shape != undefined){
            await showPropertyDlg(shape, undefined);
        }
    })

    document.addEventListener('keydown', async (ev : KeyboardEvent) => {
        if(PlaybackState.View__isPlayBack){
            return;
        }

        await textBlockEvent.keyDown(ev);

        if (ev.key === "Escape") {
            msg("Escape key pressed!");
            const closed = closeDlg();
            if(closed){
                return;
            }

            await Builder__builderResetTool(view);
        }
        else if(ev.key == "Enter"){
            if( isShapeEquationBuilder(ToolState.Builder__tool) ||  isExprTransformBuilder(ToolState.Builder__tool)){

                view.addOperation(new ToolFinish(ToolState.Builder__toolName!));
                await ToolState.Builder__tool.finish(view);
            }
        }
    }, { signal: view.eventSignal });

    window.addEventListener("resize", view.resizeCanvas.bind(view), { signal: view.eventSignal });

    // Passive event listeners
    // https://github.com/WICG/EventListenerOptions/blob/gh-pages/explainer.md
    view.canvas.addEventListener("wheel", view.wheel.bind(view), { passive: false, signal: view.eventSignal });


    window.requestAnimationFrame(view.drawShapes.bind(view));
}
