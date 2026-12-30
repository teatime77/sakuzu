/**
 * @file plane/ts/bootstrap.ts
 * @brief 作図機能間の接続口を初期化し、所属Envの画面と入力イベントを接続する。
 */
import type { Env } from "./core/env";
import { msg, PlayMode } from "@i18n";
import { Sys } from "./core/env";
import type { Grid, RadioButton, UI } from "@layout";
import { isAngle } from "./entities/dimension_symbol";
import { loadOperationsJSON, ToolFinish } from "./interaction/operation";
import type { Plane } from "./ui/plane_ui";
import { makeCanvas } from "./ui/plane_ui";
import { PlayBack, playBack } from "./interaction/playback";
import { initPlay } from "./interaction/playback_context";
import { showProperty, showPropertyDlg } from "./ui/property";
import { setPropertyServices } from "./ui/property_context";
import { setRelationTypes } from "./relations/relations";
import { makeSelectionDlg } from "./interaction/selection_dialog";
import { isTriangle } from "./entities/shape";
import { Builder__builderResetTool, Builder__setToolByName, Builder__setToolByShape, SelectionTool, initializeToolCatalog, isPseudoEquationBuilder } from "./interaction/tool";
import { setToolActions } from "./interaction/tool_context";
import { View } from "./ui/view";

/**
 * @brief ツール一覧・属性・文字表示・型判定の接続口を登録する。
 * @details 起動側が画面生成前に一度呼ぶ。tool.tsのカタログ、json.ts・property_context.tsの画面呼出先、relations.tsの型判定をここで接続する。モジュールの読込だけでは接続されない。
 * @details モデルと画面の接続を、画面生成前に明示的に初期化する。
 */
export function initializePlaneServices(): void {
    initializeToolCatalog();
    setPropertyServices({ showProperty });
    setToolActions({ setToolByShape: Builder__setToolByShape });
    setRelationTypes({ isTriangle, isAngle });
}

/**
 * @brief 所属Envの画面領域を接続し、入力と選択ダイアログを初期化する。
 * @param env 状態と表示を所有する作図環境。
 * @param plane 作図画面のUI領域。
 * @param root 操作する数式木の根。
 * @details EnvとPlaneの対応を検査し、Canvas・再生ポインター・入力イベントを生成する。既にViewがあるEnv、破棄済みEnv、別のEnvを持つPlaneは受け付けない。
 */
export async function initPlane(env: Env, plane : Plane, root : Grid){
    if (env.view || env.disposed || plane.env !== env) throw new Error("Invalid plane environment.");
    env.root = root;
    env.modalHost = document.createElement("div");
    env.modalHost.className = "modal";
    env.modalHost.style.display = "none";
    document.body.append(env.modalHost);
    initPlay(env);

    plane.tool_block.onChange =
        /**
         * @brief 選択変更を受け取り、選択先の状態へ反映する。
         * @param ui 対象のUI部品。
         */
        async (ui : UI)=>{
        const button = ui as RadioButton;

        const tool_name = button.button.value;
        await Builder__setToolByName(env, tool_name, true);
    }

    const canvas = makeCanvas(env, plane.canvas_block.div);

    const view = new View(env, canvas);
    root.div.addEventListener("pointerdown",
        /**
         * @brief pointerdownイベントを受け取り、対応する状態・表示を更新する。
         */
        () => env.activate(), {capture: true, signal: view.eventSignal});
    root.div.addEventListener("focusin",
        /**
         * @brief focusinイベントを受け取り、対応する状態・表示を更新する。
         */
        () => env.activate(), {signal: view.eventSignal});
    env.modalHost.addEventListener("pointerdown",
        /**
         * @brief pointerdownイベントを受け取り、対応する状態・表示を更新する。
         */
        () => env.activate(), {capture: true, signal: view.eventSignal});
    env.modalHost.addEventListener("focusin",
        /**
         * @brief focusinイベントを受け取り、対応する状態・表示を更新する。
         */
        () => env.activate(), {signal: view.eventSignal});

    viewEvent(env, view);

    env.switchCaseNode = async (nodeId : string) : Promise<void> => {
        if(env.caseTree.isSwitching){
            return;
        }
        const target = env.caseTree.findNode(nodeId);
        if(target == undefined){
            return;
        }

        // 切り替え前に現在ノードの操作列を保存する。
        if(env.caseTree.current != target){
            env.caseTree.saveCurrentOperations(view.operations.map(
                /**
                 * @brief 操作をJSON形式へ変換する。
                 * @param op 操作記録。
                 * @return JSONオブジェクト。
                 */
                op => op.toJson()));
        }

        env.caseTree.isSwitching = true;
        const wasPlayBack = env.playback.View__isPlayBack;
        const prevPlayBack = env.playback.playBackOperations;
        try {
            env.caseTree.current = target;
            const operations = await loadOperationsJSON(env, { version : 3, operations : target.operationsJson });
            if(wasPlayBack){
                view.restoreView();
                view.clearCanvas();
                const childPb = new PlayBack(env, view, operations);
                env.playback.playBackOperations = childPb;
                while(!childPb.done()){
                    await childPb.stepSilent();
                }
            }
            else{
                for(const op of operations){
                    view.addOperation(op);
                }
                await playBack(env, PlayMode.fastForward, true);
            }
            view.renderNow();
        }
        finally {
            env.playback.View__isPlayBack = wasPlayBack;
            env.playback.playBackOperations = prevPlayBack;
            env.caseTree.isSwitching = false;
        }
    };

    await Builder__setToolByName(env, SelectionTool.name, false);

    await makeSelectionDlg(env);
}

/**
 * @brief 作図画面のマウス・キー・リサイズイベントを接続する。
 * @param env 状態と表示を所有する作図環境。
 * @param view 描画・入力・履歴を管理する表示。
 */
export function viewEvent(env: Env, view : View){
    view.canvas.addEventListener("click"      ,
        /**
         * @brief clickイベントを受け取り、対応する状態・表示を更新する。
         * @param ev ブラウザーから届いたイベント。
         */
        async (ev : MouseEvent)=>{
        await view.click(ev);
    }, { signal: view.eventSignal });

    view.canvas.addEventListener("dblclick"   ,
        /**
         * @brief dblclickイベントを受け取り、対応する状態・表示を更新する。
         * @param ev ブラウザーから届いたイベント。
         */
        async (ev : MouseEvent)=>{
        await view.dblclick(ev);
    }, { signal: view.eventSignal });

    view.canvas.addEventListener("contextmenu",
        /**
         * @brief contextmenuイベントを受け取り、対応する状態・表示を更新する。
         * @param ev ブラウザーから届いたイベント。
         */
        async (ev : MouseEvent)=>{
        msg("contextmenu");
        ev.stopPropagation();
        ev.preventDefault();

        const position = view.getPositionInCanvas(ev);
        const shape = view.getShape(position);
        if(shape != undefined){
            await showPropertyDlg(env, shape, undefined);
        }
    }, { signal: view.eventSignal });

    document.addEventListener('keydown',
        /**
         * @brief keydownイベントを受け取り、対応する状態・表示を更新する。
         * @param ev ブラウザーから届いたイベント。
         */
        async (ev : KeyboardEvent) => {
        if(Sys.activeEnv !== env || env.playback.View__isPlayBack){
            return;
        }

        if (ev.key === "Escape") {
            msg("Escape key pressed!");
            const closed = env.closeDialog();
            if(closed){
                return;
            }

            await Builder__builderResetTool(env, view);
        }
        else if(ev.key == "Enter"){
            if(isPseudoEquationBuilder(env.tool.Builder__tool)){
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
