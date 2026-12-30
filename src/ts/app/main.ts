/**
 * @file src/ts/app/main.ts
 * @brief 独立した作図画面を起動し、ローカル教材・JSONファイル・再生操作を接続する。
 */
import { disposeSpeech, initI18n, initSpeech, PlayMode } from "@i18n";
import { Env, EnvRegistry, initializePlaneServices, initPlane, initRelations, loadOperationsJSON, WorkspaceDom, playBack, setTheoremConclusionSelectionTool } from "@plane";
import { DrawingBrowser, saveDrawing } from "./drawings";
import { isPlaying, replay, runPlayback, stop } from "./playback_control";
import { initLanguageDialog, makeLanguageButtons, restoreLanguages } from "./language_settings";
import "../../plane.css";

/**
 * @brief 受け取った例外をログと通知ダイアログへ表示する。
 * @param error 通知する例外。
 * @details 作図本体の例外を変更せず、独立起動時の失敗を利用者へ通知する。
 */
function reportError(error: unknown): void {
    console.error(error);
    alert(error instanceof Error ? error.message || error.name : String(error));
}

/**
 * @brief 操作バー用のテキストボタン要素を生成する。
 * @param text ボタン表示文字列。
 * @param onClick クリック時の処理。
 * @return 生成したボタン要素。
 */
function makeControlButton(text: string, onClick: () => void | Promise<void>): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.addEventListener("click", () => {
        void onClick();
    });
    return button;
}

/**
 * @brief 作図画面・翻訳・音声・教材一覧を順に初期化する。
 * @details CSSグリッドで画面部品を配置し、初期化後に操作イベントを接続する。
 */
async function start(): Promise<void> {
    const url = new URL(location.href);
    if (!url.searchParams.has("mode")) {
        url.searchParams.set("mode", "edit");
        history.replaceState(null, "", url);
    }
    restoreLanguages(url);
    await initI18n();
    initLanguageDialog(reportError);

    initializePlaneServices();
    const env = new Env();
    const plane = new WorkspaceDom(env);
    const drawings = new DrawingBrowser(env, reportError);
    plane.theorem_start_button.addEventListener("click", () => {
        if (isPlaying()) {
            return;
        }
        env.theorem.startOperationIndex = env.view.operations.length;
        env.theorem.conclusionShapes.clear();
        env.showPrompt("定理開始を記録しました。");
    });
    plane.theorem_finish_button.addEventListener("click", () => {
        if (isPlaying()) {
            return;
        }
        setTheoremConclusionSelectionTool(env);
        env.showPrompt("定理の主張となる図形をクリックして選択してください。");
    });
    plane.drawing_list_button.addEventListener("click", async () => {
        await drawings.show();
    });
    plane.theorem_list_button.addEventListener("click", async () => {
        await drawings.showForPopup();
    });

    const openFile = document.getElementById("open-file") as HTMLInputElement;
    const controls = document.createElement("div");
    controls.className = "plane-controls";
    controls.append(
        makeControlButton("Open JSON", () => {
            if (!isPlaying()) {
                openFile.click();
            }
        }),
        makeControlButton("作図を保存", async () => {
            if (isPlaying()) {
                return;
            }
            try {
                await saveDrawing(env);
            }
            catch (error) {
                reportError(error);
            }
        }),
        makeControlButton("Play", async () => {
            try {
                await replay(env, PlayMode.normal);
            }
            catch (error) {
                reportError(error);
            }
        }),
        makeControlButton("Fast forward", async () => {
            if (EnvRegistry.playbackEnv === env) {
                env.setPlayMode(PlayMode.fastForward);
                return;
            }
            if (isPlaying()) {
                return;
            }
            try {
                await replay(env, PlayMode.fastForward);
            }
            catch (error) {
                reportError(error);
            }
        }),
        makeControlButton("Stop", () => {
            stop(env);
        }),
        ...makeLanguageButtons()
    );

    const workspace = document.createElement("div");
    workspace.className = "plane-workspace";
    workspace.append(plane.tool_block, plane.canvas_block, plane.shapes_block);

    const root = document.createElement("div");
    root.className = "plane-root";
    root.append(plane.menu_block, workspace, plane.narration_box, controls);
    document.body.append(root);

    await initPlane(env, plane, root);
    initSpeech();
    initRelations(env);

    openFile.addEventListener("change", async () => {
        const file = openFile.files?.[0];
        if (file === undefined || isPlaying() || env.getPlayMode() !== PlayMode.stop) {
            return;
        }
        try {
            await runPlayback(env, async shouldStop => {
                const data = JSON.parse(await file.text());
                if (shouldStop()) {
                    return;
                }
                const operations = await loadOperationsJSON(env, data);
                if (shouldStop()) {
                    return;
                }
                for (const operation of operations) {
                    env.view.addOperation(operation);
                }
                env.playback.startIndex = NaN;
                await playBack(env, PlayMode.fastForward);
            });
        }
        catch (error) {
            reportError(error);
        }
        finally {
            openFile.value = "";
        }
    });

    window.addEventListener("pagehide", () => {
        stop(env);
        for (const instance of [...EnvRegistry.envs]) {
            instance.dispose();
        }
        disposeSpeech();
    }, { once: true });

    document.documentElement.dataset.sakuzuReady = "true";
}

void start().catch(reportError);
