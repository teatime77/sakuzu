/**
 * sakuzuの独立起動とブラウザーの操作部品を接続する。
 * 作図・制約・推論・保存・再生の本体はコピーしたplane/tsを使い、変更しない。
 * 旧movieのクラウド管理には接続せず、JSONファイルを既存の読込と早送りへ渡す。
 * 相対画像・翻訳URLのため画面はplane/index.htmlで開く。mode未指定は編集とする。
 */
import { cancelSpeech, disposeSpeech, getPlayMode, initI18n, initSpeech, PlayMode, setPlayMode, setTextLanguageCode, setVoiceLanguageCode } from "@i18n";
import { $button, $flex, $grid, Layout } from "@layout";
import { GlobalState, initPlane, initRelations, loadOperationsJSON, Plane, playBack } from "@plane";
import "katex/dist/katex.min.css";
import "./plane.css";

/** 既存の停止状態と音声取消を、独立画面の停止ボタンへ接続する。 */
function stop(): void {
    cancelSpeech();
    setPlayMode(PlayMode.stop);
}

/** 作図本体の例外を変更せず、独立起動時の失敗を利用者へ通知する。 */
function reportError(error: unknown): void {
    console.error(error);
    alert(error instanceof Error ? error.message || error.name : String(error));
}

/** 二重の再生・ファイル復元を避け、既存再生APIをそのまま呼ぶ。 */
let playing = false;
async function replay(mode: PlayMode): Promise<void> {
    if (playing) {
        return;
    }
    playing = true;
    try {
        await playBack(mode);
    }
    finally {
        playing = false;
    }
}

/** 既存の画面部品を並べ、起動・ファイル選択・再生だけを追加する。 */
async function start(): Promise<void> {
    const url = new URL(location.href);
    if (!url.searchParams.has("mode")) {
        url.searchParams.set("mode", "edit");
        history.replaceState(null, "", url);
    }
    setTextLanguageCode(url.searchParams.get("text_lang") ?? "jpn");
    setVoiceLanguageCode(url.searchParams.get("voice_lang") ?? "jpn");
    await initI18n();

    const plane = new Plane();
    const openFile = document.getElementById("open-file") as HTMLInputElement;
    const controls = $flex({
        children: [
            $button({
                text: "Open JSON",
                click: async () => {
                    if (!playing) {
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
                    if (playing) {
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
            })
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
        if (file === undefined || playing || getPlayMode() !== PlayMode.stop) {
            return;
        }
        try {
            const operations = await loadOperationsJSON(JSON.parse(await file.text()));
            for (const operation of operations) {
                GlobalState.View__current!.addOperation(operation);
            }
            await replay(PlayMode.fastForward);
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
        GlobalState.View__current?.dispose();
        disposeSpeech();
        Layout.dispose();
    }, { once: true });
    document.documentElement.dataset.sakuzuReady = "true";
}

void start().catch(reportError);
