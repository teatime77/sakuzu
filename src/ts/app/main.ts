/**
 * @file src/ts/app/main.ts
 * @brief 独立した作図画面を起動し、ローカル教材・JSONファイル・再生操作を接続する。
 */
import { applyI18n, disposeSpeech, initI18n, initSpeech, PlayMode, t } from "@i18n";
import { Env, EnvRegistry, initializePlaneServices, initPlane, initRelations, loadOperationsJSON, WorkspaceDom, playBack, setTheoremConclusionSelectionTool } from "@plane";
import { DrawingBrowser, saveDrawing } from "./drawings";
import { isPlaying, replay, runPlayback, stop } from "./playback_control";
import { initLanguageDialog, restoreLanguages, showLangDlg } from "./language_settings";
import { TutorialController } from "./tutorial";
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
 * @brief 作図画面・翻訳・音声・教材一覧を順に初期化する。
 * @details CSSグリッドで画面部品を配置し、初期化後に操作イベントを接続する。
 */
async function start(): Promise<void> {
    const url = new URL(location.href);
    const startWithTutorial = url.searchParams.get("mode") === "tutorial";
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
    const tutorial = new TutorialController(env, plane, reportError);
    const openFile = document.getElementById("open-file") as HTMLInputElement;

    plane.theorem_start_button.addEventListener("click", () => {
        if (isPlaying()) {
            return;
        }
        env.theorem.startOperationIndex = env.view.operations.length;
        env.theorem.conclusionShapes.clear();
        plane.setTheoremStartActive(true);
        plane.setTheoremFinishActive(false);
        env.showPrompt(t("prompt.theoremStartRecorded"));
    });

    plane.theorem_finish_button.addEventListener("click", () => {
        if (isPlaying()) {
            return;
        }
        setTheoremConclusionSelectionTool(env);
        plane.setTheoremFinishActive(true);
        env.showPrompt(t("prompt.selectConclusionShapes"));
    });

    plane.theorem_list_button.addEventListener("click", async () => {
        await drawings.showForPopup();
    });

    plane.play_button.addEventListener("click", async () => {
        try {
            await replay(env, PlayMode.normal);
        }
        catch (error) {
            reportError(error);
        }
    });

    plane.stop_button.addEventListener("click", () => {
        stop(env);
    });

    plane.fast_forward_button.addEventListener("click", async () => {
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
    });

    plane.drawing_list_button.addEventListener("click", async () => {
        plane.setHamburgerMenuOpen(false);
        await drawings.show();
    });

    plane.open_drawing_button.addEventListener("click", () => {
        plane.setHamburgerMenuOpen(false);
        if (!isPlaying()) {
            openFile.click();
        }
    });

    plane.save_drawing_button.addEventListener("click", async () => {
        plane.setHamburgerMenuOpen(false);
        if (isPlaying()) {
            return;
        }
        try {
            await saveDrawing(env);
        }
        catch (error) {
            reportError(error);
        }
    });

    plane.language_button.addEventListener("click", () => {
        plane.setHamburgerMenuOpen(false);
        showLangDlg();
    });

    plane.tutorial_button.addEventListener("click", () => {
        plane.setHamburgerMenuOpen(false);
        void tutorial.setOpen(!tutorial.isOpen());
    });

    const workspace = document.createElement("div");
    workspace.className = "plane-workspace";
    workspace.append(plane.tool_block, plane.canvas_block, plane.shapes_block);

    const root = document.createElement("div");
    root.className = "plane-root";
    root.append(plane.menu_block, workspace, plane.narration_box, plane.toast_box);

    const shell = document.createElement("div");
    shell.className = "plane-shell";
    shell.append(tutorial.pane, root);
    document.body.append(shell);

    await initPlane(env, plane, root);
    applyI18n(document);
    initSpeech();
    initRelations(env);
    if (startWithTutorial) {
        await tutorial.setOpen(true);
    }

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
