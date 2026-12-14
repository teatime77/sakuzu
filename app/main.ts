/**
 * sakuzuの独立起動とブラウザーの操作部品を接続する。
 * 作図・制約・推論・保存・再生の本体はplane/tsの公開APIを使う。
 * JSONファイルとローカル教材を既存の読込・再生へ渡す。
 * lessons.tsが起動時の教材グラフを作り、playback-control.tsが再生と停止を共有する。
 * 相対画像・翻訳URLのため画面はplane/index.htmlで開く。mode未指定は編集とする。
 */
import { disposeSpeech, getPlayMode, initI18n, initSpeech, PlayMode, setPlayMode } from "@i18n";
import { $button, $flex, $grid, Layout } from "@layout";
import { ViewState, PlaybackState, initializePlaneServices, initPlane, initRelations, loadOperationsJSON, Plane, playBack } from "@plane";
import { LessonBrowser } from "./lessons";
import { isPlaying, replay, runPlayback, stop } from "./playback-control";
import { initLanguageDialog, makeLanguageButtons, restoreLanguages } from "./language-settings";
import "katex/dist/katex.min.css";
import "./plane.css";

/** 作図本体の例外を変更せず、独立起動時の失敗を利用者へ通知する。 */
function reportError(error: unknown): void {
    console.error(error);
    alert(error instanceof Error ? error.message || error.name : String(error));
}

/** 既存の画面部品を並べ、初期化後にローカル教材のグラフを表示する。 */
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
    const plane = new Plane();
    const lessons = new LessonBrowser(reportError);
    const openFile = document.getElementById("open-file") as HTMLInputElement;
    const controls = $flex({
        children: [
            $button({
                text: "教材グラフ",
                click: async () => {
                    lessons.show();
                }
            }),
            $button({
                text: "Open JSON",
                click: async () => {
                    if (!isPlaying()) {
                        openFile.click();
                    }
                }
            }),
            $button({
                text: "Play",
                click: async () => {
                    try {
                        await replay(PlayMode.normal);
                    }
                    catch (error) {
                        reportError(error);
                    }
                }
            }),
            $button({
                text: "Fast forward",
                click: async () => {
                    if (isPlaying()) {
                        setPlayMode(PlayMode.fastForward);
                        return;
                    }
                    try {
                        await replay(PlayMode.fastForward);
                    }
                    catch (error) {
                        reportError(error);
                    }
                }
            }),
            $button({
                text: "Stop",
                click: async () => {
                    stop();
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
    await initPlane(plane, root);
    initSpeech();
    initRelations();

    openFile.addEventListener("change", async () => {
        const file = openFile.files?.[0];
        if (file === undefined || isPlaying() || getPlayMode() !== PlayMode.stop) {
            return;
        }
        try {
            await runPlayback(async shouldStop => {
                const data = JSON.parse(await file.text());
                if (shouldStop()) {
                    return;
                }
                const operations = await loadOperationsJSON(data);
                if (shouldStop()) {
                    return;
                }
                for (const operation of operations) {
                    ViewState.View__current!.addOperation(operation);
                }
                PlaybackState.PlayBack__startIndex = NaN;
                await playBack(PlayMode.fastForward);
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
        stop();
        ViewState.View__current?.dispose();
        disposeSpeech();
        Layout.dispose();
    }, { once: true });
    document.documentElement.dataset.sakuzuReady = "true";
    await lessons.load();
}

void start().catch(reportError);
