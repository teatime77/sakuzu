/**
 * @file app/drawings.ts
 * @brief 名前付き作図（操作履歴JSON）の保存と、一覧からの読込・復元を管理する。
 */
import { PlayMode } from "@i18n";
import { loadOperationsJSON, playBack, type Env } from "@plane";
import { listFiles, readTextFile, writeTextFile } from "./local-files";
import { isPlaying, runPlayback } from "./playback-control";

/**
 * @brief 作図JSONを保存・一覧表示するフォルダー。
 */
const DRAWINGS_FOLDER = "public/drawings";

/**
 * @brief 現在の操作履歴を名前付きJSONファイルとしてpublic/drawingsへ保存する。
 * @param env 状態と表示を所有する作図環境。
 */
export async function saveDrawing(env: Env): Promise<void> {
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
    await writeTextFile(`${DRAWINGS_FOLDER}/${trimmed}.json`, text);
}

/**
 * @brief 保存済み作図の一覧表示と、選択した作図の読込・復元を管理する。
 */
export class DrawingBrowser {
    /**
     * @brief 保存済み作図の一覧を表示するダイアログ。
     */
    private readonly dialog = document.createElement("dialog");
    /**
     * @brief 状態メッセージの表示先。
     */
    private readonly status = document.createElement("p");
    /**
     * @brief ファイル名ボタンを並べる一覧領域。
     */
    private readonly list = document.createElement("div");
    /**
     * @brief ダイアログを閉じるボタン。
     */
    private readonly closeButton = document.createElement("button");
    /**
     * @brief 一覧取得または読込の実行中かどうか。
     */
    private busy = false;

    /**
     * @brief 作図一覧ダイアログを構築して画面へ接続する。
     * @param env 状態と表示を所有する作図環境。
     * @param onError 失敗時に通知するエラーハンドラー。
     */
    constructor(
        /**
         * @brief 状態と表示を所有する作図環境。
         */
        private readonly env: Env,
        /**
         * @brief 失敗時に通知するエラーハンドラー。
         */
        private readonly onError: (error: unknown) => void
    ) {
        const signal = env.lifetime.signal;
        const title = document.createElement("h2");
        title.id = env.domId("drawing-list-title");
        title.textContent = "作図一覧";
        title.style.marginTop = "0";

        this.dialog.setAttribute("aria-labelledby", title.id);
        Object.assign(this.dialog.style, {
            width: "420px",
            maxWidth: "calc(100vw - 64px)",
            maxHeight: "80vh",
            overflow: "auto",
            padding: "20px",
        });

        this.list.style.display = "flex";
        this.list.style.flexDirection = "column";
        this.list.style.gap = "8px";
        this.list.style.margin = "12px 0";

        this.closeButton.type = "button";
        this.closeButton.textContent = "閉じる";
        this.closeButton.addEventListener("click", () => {
            if (!this.busy && this.dialog.open) {
                this.dialog.close();
            }
        }, { signal });

        const footer = document.createElement("div");
        footer.style.display = "flex";
        footer.style.justifyContent = "flex-end";
        footer.append(this.closeButton);

        this.dialog.append(title, this.status, this.list, footer);
        this.dialog.addEventListener("focusin", () => {
            env.activate();
        }, { signal });
        signal.addEventListener("abort", () => {
            if (this.dialog.open) {
                this.dialog.close();
            }
            this.dialog.remove();
        });
        document.body.append(this.dialog);
    }

    /**
     * @brief 保存済みの作図ファイル一覧を取得してダイアログに表示する。
     */
    async show(): Promise<void> {
        if (this.env.disposed || this.busy || isPlaying() || this.env.getPlayMode() !== PlayMode.stop) {
            return;
        }
        this.busy = true;
        this.closeButton.disabled = true;
        this.list.replaceChildren();
        this.status.textContent = "一覧を読み込んでいます…";
        if (!this.dialog.open) {
            this.dialog.showModal();
        }
        try {
            const files = (await listFiles(DRAWINGS_FOLDER))
                .filter(name => /\.json$/i.test(name));
            if (this.env.disposed) {
                return;
            }

            if (files.length === 0) {
                this.status.textContent = "保存済みの作図はありません。";
                return;
            }
            this.status.textContent = "読み込む作図を選んでください。";
            for (const fileName of files) {
                const displayName = fileName.replace(/\.json$/i, "");
                const button = document.createElement("button");
                button.type = "button";
                button.textContent = displayName;
                button.style.textAlign = "left";
                button.style.padding = "6px 10px";
                button.addEventListener("click", () => {
                    void this.loadDrawing(fileName);
                });
                this.list.append(button);
            }
        }
        catch (error) {
            if (!this.env.disposed) {
                this.status.textContent = error instanceof Error ? error.message : String(error);
            }
        }
        finally {
            this.busy = false;
            this.closeButton.disabled = false;
        }
    }

    /**
     * @brief 選択した作図JSONを読み込み、操作履歴から作図を復元する。
     * @param fileName 読み込むJSONファイル名。
     */
    private async loadDrawing(fileName: string): Promise<void> {
        if (this.env.disposed || this.busy || isPlaying() || this.env.getPlayMode() !== PlayMode.stop) {
            return;
        }
        const hasDrawing = this.env.view.shapes.length > 0 || this.env.view.operations.length > 0;
        if (hasDrawing && !window.confirm("現在の作図を消して読み込みますか？")) {
            return;
        }
        this.busy = true;
        this.closeButton.disabled = true;
        for (const btn of this.list.querySelectorAll("button")) {
            btn.disabled = true;
        }
        this.status.textContent = "読み込んでいます…";
        try {
            const loaded = await runPlayback(this.env, async shouldStop => {
                // 等長・等角などの関係を含めて現在の作図データをクリアする。
                this.env.view.clearCanvas();
                const text = await readTextFile(`${DRAWINGS_FOLDER}/${fileName}`);
                if (shouldStop()) {
                    return;
                }
                const data = JSON.parse(text);
                if (shouldStop()) {
                    return;
                }
                const operations = await loadOperationsJSON(this.env, data);
                if (shouldStop()) {
                    return;
                }
                for (const operation of operations) {
                    this.env.view.addOperation(operation);
                }
                this.env.playback.PlayBack__startIndex = NaN;
                await playBack(this.env, PlayMode.fastForward);
            });
            if (loaded && this.dialog.open) {
                this.dialog.close();
            }
        }
        catch (error) {
            this.onError(error);
        }
        finally {
            this.busy = false;
            this.closeButton.disabled = false;
            for (const btn of this.list.querySelectorAll("button")) {
                btn.disabled = false;
            }
        }
    }
}
