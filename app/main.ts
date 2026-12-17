/**
 * @file app/main.ts
 * @brief sakuzuの独立起動とブラウザーの操作部品を接続する。
 * 作図・制約・推論・保存・再生の本体はplane/tsの公開APIを使う。
 * 教材グラフはlessons.ts、再生の排他と停止はplayback-control.tsが担当する。
 */
import { disposeSpeech, initI18n, initSpeech, PlayMode } from "@i18n";
import { $anchor, $button, $flex, $grid, Layout, saveBlob } from "@layout";
import { Env, Sys, getPlayMode, setPlayMode, initializePlaneServices, initPlane, initRelations, loadOperationsJSON, Plane, playBack, getShapesText, loadShapesJSON, TheoremSaveController, TheoremBrowserController, TheoremRepository, createTheoremListButton } from "@plane";
import { writeTextFile, listFiles, readTextFile } from "./local-files";
import { LessonBrowser } from "./lessons";
import { isPlaying, replay, runPlayback, stop } from "./playback-control";
import { initLanguageDialog, makeLanguageButtons, restoreLanguages } from "./language-settings";
import { DrawingLibrary } from "./drawings";
import { AutoRunBridge } from "./auto-run";
import { uiActions, runUIAction } from "@layout";
import "katex/dist/katex.min.css";
import "./plane.css";

/**
 * @brief 作図本体の例外を変更せず、独立起動時の失敗を利用者へ通知する。
 * @param error 通知する例外またはエラー値。
 */
function reportError(error: unknown): void {
    console.error(error);
    alert(error instanceof Error ? error.message || error.name : String(error));
}

/**
 * @brief 既存の画面部品を並べ、初期化後にローカル教材のグラフを表示する。
 * @details 相対画像・翻訳URLを使うためplane/index.htmlで起動する。URLのmodeが未指定なら編集モードを設定する。
 */
async function start(): Promise<void> {
    const url = new URL(location.href);
    uiActions.enabled = url.searchParams.get("autorun") === "1";
    // 自動実行では保存と一覧を同じ実行専用フォルダーへ向ける。パスはローカルAPIでも検査する。
    const theoremFolder = uiActions.enabled
        ? url.searchParams.get("autorun_theorems") ?? "public/theorems" : "public/theorems";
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
    const drawings = new DrawingLibrary(env);
    const lessons = new LessonBrowser(env, reportError);
    const previewHost = document.createElement("section");
    document.body.append(previewHost);
    const theoremBrowser = new TheoremBrowserController(env, new TheoremRepository(theoremFolder, { listFiles, readTextFile }), previewHost);
    env.theoremBrowser = theoremBrowser;
    const openFile = document.getElementById("open-file") as HTMLInputElement;
    const shapesAnchor = $anchor({});
    const controls = $flex({
        className: "icon-toolbar icon-toolbar-layout",
        children: [
            $button({
                text: "教材グラフ",
                icon: 6,
                title: "教材の関連図を開く",
                /**
                 * @brief 教材の関連図を開く操作を処理する。
                 */
                click: async () => {
                    lessons.show();
                }
            }),
            $button({
                text: "Open JSON",
                icon: 7,
                title: "図形または作図操作のJSONファイルを読み込む",
                /**
                 * @brief 図形または作図操作のJSONファイルを読み込む操作を処理する。
                 */
                click: async () => {
                    if (!isPlaying()) {
                        openFile.click();
                    }
                }
            }),
            createTheoremListButton(theoremBrowser),
            $button({
                text: "作図を保存",
                icon: 9,
                title: "現在の作図に名前を付けて保存する",
                /**
                 * @brief 現在の作図に名前を付けて保存する操作を処理する。
                 */
                click: async () => {
                    try { drawings.openSave(); }
                    catch (error) { reportError(error); }
                }
            }),
            $button({
                text: "作図一覧",
                icon: 10,
                title: "保存済みの作図を一覧から選んで読み込む",
                /**
                 * @brief 保存済みの作図を一覧から選んで読み込む操作を処理する。
                 */
                click: async () => { await drawings.openList(); }
            }),
            $button({
                text: "図形JSON保存",
                icon: 11,
                title: "現在の図形の状態をJSONファイルとして保存する",
                /**
                 * @brief 現在の図形の状態をJSONファイルとして保存する操作を処理する。
                 */
                click: async () => {
                    if (isPlaying()) return;
                    try {
                        saveBlob(shapesAnchor, "shapes", new Blob([getShapesText(env)], {type: "application/json"}));
                    }
                    catch (error) { reportError(error); }
                }
            }),
            shapesAnchor,
            $button({
                text: "Play",
                icon: 12,
                title: "作図操作を通常モードで再生する",
                /**
                 * @brief 作図操作を通常モードで再生する操作を処理する。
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
                icon: 13,
                title: "作図操作を早送りで再生する",
                /**
                 * @brief 作図操作を早送りで再生する操作を処理する。
                 */
                click: async () => {
                    if (Sys.playbackEnv === env) {
                        setPlayMode(env, PlayMode.fastForward);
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
                icon: 14,
                title: "作図操作の再生と読み上げを停止する",
                /**
                 * @brief 作図操作の再生と読み上げを停止する操作を処理する。
                 */
                click: async () => {
                    stop(env);
                }
            }),
            ...makeLanguageButtons()
        ]
    });
    const root = $grid({
        rows: "auto 720px 96px auto",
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
    env.theoremSave = new TheoremSaveController(env, theoremFolder, writeTextFile);

    openFile.addEventListener("change",
        /**
         * @brief 通知されたイベントに応じて画面または状態を更新する。
         */
        () => runUIAction(async () => {
        const file = openFile.files?.[0];
        if (file === undefined || isPlaying() || getPlayMode(env) !== PlayMode.stop) {
            return;
        }
        try {
            await runPlayback(env,
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 * @param shouldStop 対象環境の破棄や停止要求を判定する処理。
                 */
                async shouldStop => {
                const data = JSON.parse(await file.text());
                if (shouldStop()) {
                    return;
                }
                if (data?.type === "sakuzu-shapes") {
                    if (data.name !== undefined) await drawings.loadDocument(data);
                    else await loadShapesJSON(env, data);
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
    }));
    window.addEventListener("pagehide",
        /**
         * @brief 通知されたイベントに応じて画面または状態を更新する。
         */
        () => {
        stop(env);
        for (const instance of [...Sys.envs]) instance.dispose();
        disposeSpeech();
        Layout.dispose();
    }, { once: true });
    if (uiActions.enabled) window.sakuzuAutoRun = new AutoRunBridge(env);
    document.documentElement.dataset.sakuzuReady = "true";
    await runUIAction(() => lessons.load());
}

void start().catch(reportError);
