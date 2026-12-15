/**
 * 作図の共通サービスと各Envの画面を初期化する。下位モデルとUIの接続をここへ集約する。
 */
import type { Env } from "./env";
/** 作図画面の起動と、モデル・画面操作の接続。 */
import { msg } from "@i18n";
import { Sys } from "./env";
import type { Grid, RadioButton, UI } from "@layout";
import { isAngle } from "./dimension_symbol";
import { ToolFinish } from "./operation";
import type { Plane } from "./plane_ui";
import { makeCanvas } from "./plane_ui";
import { initPlay } from "./playback_context";
import { showProperty, showPropertyDlg } from "./property";
import { setPropertyServices } from "./property_context";
import { setRelationTypes } from "./relations";
import { makeSelectionDlg } from "./selection_dialog";
import { isTriangle } from "./shape";
import { getEquationOfTextBlock, getTextOfTextBlock, setCaptionEvent, texClickOfTextBlock } from "./text_block";
import { makeCssClass, setTextBlockServices } from "./text_block_context";
import { Builder__builderResetTool, Builder__setToolByName, Builder__setToolByShape, CircleArcsSelector, LinesSelector, QuadrilateralSelector, SelectionTool, initializeToolCatalog, isExprTransformBuilder, isShapeEquationBuilder } from "./tool";
import { setToolActions } from "./tool_context";
import { View } from "./view";

/** モデルと画面の接続を、画面生成前に明示的に初期化する。 */
export function initializePlaneServices(): void {
    initializeToolCatalog();
    setTextBlockServices({ setCaptionEvent, getEquationOfTextBlock, texClickOfTextBlock, getTextOfTextBlock });
    setPropertyServices({ showProperty });
    setToolActions({ setToolByShape: Builder__setToolByShape });
    setRelationTypes({ isTriangle, isAngle });
    makeCssClass();
}

/**
 * 未初期化のEnvと対応するPlaneを接続し、作図ビュー・補助画面・イベントを準備する。
 */
export async function initPlane(env: Env, plane : Plane, root : Grid){
    if (env.view || env.disposed || plane.env !== env) throw new Error("Invalid plane environment.");
    env.root = root;
    env.modalHost = document.createElement("div");
    env.modalHost.className = "modal";
    env.modalHost.style.display = "none";
    document.body.append(env.modalHost);
    env.linesSelector_2 = new LinesSelector(env, 2);
    env.ilinesSelector_2 = env.linesSelector_2;
    env.circleArcsSelector = new CircleArcsSelector(env, 2);
    env.quadrilateralSelector = new QuadrilateralSelector(env);
    initPlay(env);

    plane.tool_block.onChange = async (ui : UI)=>{
        const button = ui as RadioButton;

        const tool_name = button.button.value;
        await Builder__setToolByName(env, tool_name, true);
    }

    const canvas = makeCanvas(env, plane.canvas_block.div);

    const view = new View(env, canvas);
    root.div.addEventListener("pointerdown", () => env.activate(), {capture: true, signal: view.eventSignal});
    root.div.addEventListener("focusin", () => env.activate(), {signal: view.eventSignal});
    env.modalHost.addEventListener("pointerdown", () => env.activate(), {capture: true, signal: view.eventSignal});
    env.modalHost.addEventListener("focusin", () => env.activate(), {signal: view.eventSignal});

    viewEvent(env, view);

    await Builder__setToolByName(env, SelectionTool.name, false);

    await makeSelectionDlg(env);
}

/**
 * canvasのクリック・ポインター・ホイール入力をViewへ接続し、ビューの寿命で解除する。
 */
export function viewEvent(env: Env, view : View){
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
        if (env.theoremStart?.isEditing || env.readOnly || env.theoremCorrespondence) return;

        const position = view.getPositionInCanvas(ev);
        const shape = view.getShape(position);
        if(shape != undefined){
            await showPropertyDlg(env, shape, undefined);
        }
    }, { signal: view.eventSignal });

    document.addEventListener('keydown', async (ev : KeyboardEvent) => {
        if(Sys.activeEnv !== env || env.playback.View__isPlayBack){
            return;
        }

        if (env.theoremBrowser?.listDialog.isOpen) {
            if (ev.key === "Escape") { ev.preventDefault(); env.theoremBrowser.closeList(); }
            return;
        }
        if (env.theoremCorrespondence) {
            if (ev.key === "Escape") { ev.preventDefault(); env.theoremCorrespondence.controller.closePreview(); }
            return;
        }
        if (env.readOnly) return;

        // 保存画面の文字入力を、作図側の数式編集・ツール完了処理へ渡さない。
        if (env.theoremSave?.isOpen) {
            if (ev.key === "Escape") { ev.preventDefault(); env.theoremSave.cancel(); }
            return;
        }

        // 定理の数式入力を通常の数式編集・ツール完了処理へ渡さない。
        if (env.theoremStart?.isEditing) {
            if (ev.key === "Escape") {
                ev.preventDefault();
                env.theoremStart.cancel();
            }
            return;
        }

        await env.textBlockEvent.keyDown(ev);

        if (ev.key === "Escape") {
            msg("Escape key pressed!");
            const closed = env.closeDialog();
            if(closed){
                return;
            }

            await Builder__builderResetTool(env, view);
        }
        else if(ev.key == "Enter"){
            if( isShapeEquationBuilder(env.tool.Builder__tool) ||  isExprTransformBuilder(env.tool.Builder__tool)){

                view.addOperation(new ToolFinish(env, env.tool.Builder__toolName!));
                await env.tool.Builder__tool.finish(view);
            }
        }
    }, { signal: view.eventSignal });

    window.addEventListener("resize", view.resizeCanvas.bind(view), { signal: view.eventSignal });

    // Passive event listeners
    // https://github.com/WICG/EventListenerOptions/blob/gh-pages/explainer.md
    view.canvas.addEventListener("wheel", view.wheel.bind(view), { passive: false, signal: view.eventSignal });


    window.requestAnimationFrame(view.drawShapes.bind(view));
}
