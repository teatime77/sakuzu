/**
 * @file plane/ts/bootstrap.ts
 * @brief 作図機能間の接続口を初期化し、所属Envの画面と入力イベントを接続する。
 */
import type { Env } from "./env";
import { msg, PlayMode } from "@i18n";
import { Sys } from "./env";
import { isAngle } from "../entities/dimension_symbol";
import { loadOperationsJSON, ToolFinish } from "../interaction/operation";
import type { Plane } from "../ui/plane_ui";
import { makeCanvas } from "../ui/plane_ui";
import { PlayBack, playBack } from "../interaction/playback";
import { initPlay } from "../interaction/playback_context";
import { setRelationTypes } from "../relations/relations";
import { makeSelectionDlg } from "../interaction/selection_dialog";
import { isTriangle } from "../entities/shape";
import { Builder__builderResetTool, Builder__setToolByName, SelectionTool, initializeToolCatalog, isPseudoEquationBuilder } from "../interaction/tool";
import { View } from "../ui/view";

/**
 * @brief ツール一覧・型判定の接続口を登録する。
 * @details 起動側が画面生成前に一度呼ぶ。tool.tsのカタログとrelations.tsの型判定をここで接続する。
 */
export function initializePlaneServices(): void {
    initializeToolCatalog();
    setRelationTypes({ isTriangle, isAngle });
}

/**
 * @brief 所属Envの画面領域を接続し、入力と選択ダイアログを初期化する。
 * @param env 状態と表示を所有する作図環境。
 * @param plane 作図画面のUI領域。
 * @param root 作図画面全体を包むルートDOM要素。
 */
export async function initPlane(env: Env, plane: Plane, root: HTMLElement): Promise<void> {
    if (env.view || env.disposed || plane.env !== env) {
        throw new Error("Invalid plane environment.");
    }
    env.root = root;
    env.modalHost = document.createElement("div");
    env.modalHost.className = "modal";
    env.modalHost.style.display = "none";
    document.body.append(env.modalHost);
    initPlay(env);

    const canvas = makeCanvas(env, plane.canvas_block);
    const view = new View(env, canvas);

    for (const child of Array.from(plane.tool_block.children)) {
        if (child.tagName === "BUTTON") {
            const btn = child as HTMLButtonElement;
            btn.addEventListener("click", async () => {
                const toolName = btn.dataset.toolName ?? btn.value;
                if (toolName) {
                    plane.setActiveTool(toolName);
                    await Builder__setToolByName(env, toolName, true);
                }
            }, { signal: view.eventSignal });
        }
    }

    root.addEventListener("pointerdown", () => env.activate(), { capture: true, signal: view.eventSignal });
    root.addEventListener("focusin", () => env.activate(), { signal: view.eventSignal });
    env.modalHost.addEventListener("pointerdown", () => env.activate(), { capture: true, signal: view.eventSignal });
    env.modalHost.addEventListener("focusin", () => env.activate(), { signal: view.eventSignal });

    viewEvent(env, view);

    env.switchCaseNode = async (nodeId: string): Promise<void> => {
        if (env.caseTree.isSwitching) {
            return;
        }
        const target = env.caseTree.findNode(nodeId);
        if (target == undefined) {
            return;
        }

        if (env.caseTree.current != target) {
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
            const operations = await loadOperationsJSON(env, { version: 3, operations: target.operationsJson });
            if (wasPlayBack) {
                view.clearCanvas();
                const childPb = new PlayBack(env, view, operations);
                env.playback.playBackOperations = childPb;
                while (!childPb.done()) {
                    await childPb.stepSilent();
                }
            }
            else {
                for (const op of operations) {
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

    plane.setActiveTool(SelectionTool.name);
    await Builder__setToolByName(env, SelectionTool.name, false);

    await makeSelectionDlg(env);
}

/**
 * @brief 作図画面のマウス・キー・リサイズイベントを接続する。
 * @param env 状態と表示を所有する作図環境。
 * @param view 描画・入力・履歴を管理する表示。
 */
export function viewEvent(env: Env, view: View): void {
    view.canvas.addEventListener("click", async (ev: MouseEvent) => {
        await view.click(ev);
    }, { signal: view.eventSignal });

    view.canvas.addEventListener("dblclick", async (ev: MouseEvent) => {
        await view.dblclick(ev);
    }, { signal: view.eventSignal });

    view.canvas.addEventListener("contextmenu", (ev: MouseEvent) => {
        ev.stopPropagation();
        ev.preventDefault();
    }, { signal: view.eventSignal });

    document.addEventListener("keydown", async (ev: KeyboardEvent) => {
        if (Sys.activeEnv !== env || env.playback.View__isPlayBack) {
            return;
        }

        if (ev.key === "Escape") {
            msg("Escape key pressed!");
            const closed = env.closeDialog();
            if (closed) {
                return;
            }
            await Builder__builderResetTool(env, view);
        }
        else if (ev.key == "Enter") {
            if (isPseudoEquationBuilder(env.tool.Builder__tool)) {
                view.addOperation(new ToolFinish(env, env.tool.Builder__toolName!));
                await env.tool.Builder__tool.finish(view);
            }
        }
    }, { signal: view.eventSignal });

    window.addEventListener("resize", view.resizeCanvas.bind(view), { signal: view.eventSignal });
    view.canvas.addEventListener("wheel", view.wheel.bind(view), { passive: false, signal: view.eventSignal });
    window.requestAnimationFrame(view.drawShapes.bind(view));
}
