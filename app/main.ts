/**
 * @file app/main.ts
 * @brief 独立した作図画面を起動し、ローカル教材・JSONファイル・再生操作を接続する。
 */
import { disposeSpeech, initI18n, initSpeech, PlayMode } from "@i18n";
import { $button, $flex, $grid, Layout } from "@layout";
import { Env, Sys, initializePlaneServices, initPlane, initRelations, loadOperationsJSON, Plane, playBack } from "@plane";
import { LessonBrowser } from "./lessons";
import { writeTextFile } from "./local-files";
import { isPlaying, replay, runPlayback, stop } from "./playback-control";
import { initLanguageDialog, makeLanguageButtons, restoreLanguages } from "./language-settings";
import "katex/dist/katex.min.css";
import "./plane.css";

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
 * @brief 現在の操作履歴を名前付きJSONファイルとしてpublic/drawingsへ保存する。
 * @param env 状態と表示を所有する作図環境。
 */
async function saveDrawing(env: Env): Promise<void> {
    const input = window.prompt("作図の名前を入力してください");
    if (input === null) {
        return;
    }
    const trimmed = input.trim().replace(/\.json$/i, "");
    if (trimmed === "") {
        throw new Error("作図の名前を入力してください。");
    }
    if (trimmed === "." || trimmed === ".." || /[\\/:*?"<>|\x00-\x1f]/.test(trimmed)) {
        throw new Error("ファイル名に使えない文字が含まれています。");
    }
    const text = JSON.stringify({
        operations: env.view.operations.map(
            /**
             * @brief 各操作をJSONオブジェクトへ変換する。
             * @param op 変換対象の操作。
             * @return JSON化可能な操作オブジェクト。
             */
            op => op.toJson())
    }, null, 4);
    await writeTextFile(`public/drawings/${trimmed}.json`, text);
}

/**
 * @brief 作図画面・翻訳・音声・教材一覧を順に初期化する。
 * @details 既存の画面部品を並べ、初期化後にローカル教材のグラフを表示する。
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
    const plane = new Plane(env);
    const lessons = new LessonBrowser(env, reportError);
    const openFile = document.getElementById("open-file") as HTMLInputElement;
    const controls = $flex({
        children: [
            $button({
                text: "教材グラフ",
                /**
                 * @brief クリックした図形と位置を入力途中の状態へ反映する。
                 */
                click: async () => {
                    lessons.show();
                }
            }),
            $button({
                text: "Open JSON",
                /**
                 * @brief クリックした図形と位置を入力途中の状態へ反映する。
                 */
                click: async () => {
                    if (!isPlaying()) {
                        openFile.click();
                    }
                }
            }),
            $button({
                text: "作図を保存",
                /**
                 * @brief 現在の操作履歴に名前を付けてJSONファイルとして保存する。
                 */
                click: async () => {
                    if (isPlaying()) return;
                    try {
                        await saveDrawing(env);
                    }
                    catch (error) {
                        reportError(error);
                    }
                }
            }),
            $button({
                text: "Play",
                /**
                 * @brief クリックした図形と位置を入力途中の状態へ反映する。
                 */
                click: async () => {
                    try {
                        await replay(env, PlayMode.normal);
                    }
                    catch (error) {
                        reportError(error);
                    }
                }
            }),
            $button({
                text: "Fast forward",
                /**
                 * @brief クリックした図形と位置を入力途中の状態へ反映する。
                 */
                click: async () => {
                    if (Sys.playbackEnv === env) {
                        env.setPlayMode(PlayMode.fastForward);
                        return;
                    }
                    if (isPlaying()) return;
                    try {
                        await replay(env, PlayMode.fastForward);
                    }
                    catch (error) {
                        reportError(error);
                    }
                }
            }),
            $button({
                text: "Stop",
                /**
                 * @brief クリックした図形と位置を入力途中の状態へ反映する。
                 */
                click: async () => {
                    stop(env);
                }
            }),
            ...makeLanguageButtons()
        ]
    });
    const root = $grid({
        rows: "36px 720px 96px 40px",
        children: [
            plane.menu_block,
            $grid({
                columns: "80px 960px 44px 300px",
                children: [
                    plane.tool_block,
                    $grid({
                        rows: "480px 240px",
                        children: [plane.canvas_block, plane.text_block]
                    }),
                    plane.shapes_block,
                    plane.property_block
                ]
            }),
            plane.narration_box,
            controls
        ]
    });
    Layout.initLayout(root);
    await initPlane(env, plane, root);
    initSpeech();
    initRelations(env);

    openFile.addEventListener("change",
        /**
         * @brief changeイベントを受け取り、対応する状態・表示を更新する。
         */
        async () => {
        const file = openFile.files?.[0];
        if (file === undefined || isPlaying() || env.getPlayMode() !== PlayMode.stop) {
            return;
        }
        try {
            await runPlayback(env,
                /**
                 * @brief runPlaybackからの呼出しに応じて対象の状態を更新する。
                 * @param shouldStop 停止要求の有無を調べる処理。
                 */
                async shouldStop => {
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
                env.playback.PlayBack__startIndex = NaN;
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
    window.addEventListener("pagehide",
        /**
         * @brief pagehideイベントを受け取り、対応する状態・表示を更新する。
         */
        () => {
        stop(env);
        for (const instance of [...Sys.envs]) instance.dispose();
        disposeSpeech();
        Layout.dispose();
    }, { once: true });
    document.documentElement.dataset.sakuzuReady = "true";
    await lessons.load();
}

void start().catch(reportError);
