/**
 * @file app/drawings.ts
 * @brief 名前付き作図（操作履歴JSON）の保存、一覧からの読込・復元、および定理一覧からのポップアップ表示を管理する。
 */
import type { AbstractSpeech } from "@i18n";
import { PlayMode, sleep, Vec2 } from "@i18n";
import { $grid } from "@layout";
import { AbstractLine, Angle, applyTheorem, Env, getPointsFromLine, initPlane, initRelations, LengthSymbol, loadOperationsJSON, matchTheoremShapes, MathEntity, Plane, PlayBack, playBack, Point, setPreviewSelectionTool, Shape, ShapeMode, snapshotTheoremHypotheses, TheoremApply, verifyTheoremHypotheses } from "@plane";
import type { MatchAngle, MatchGraph, MatchLengthSymbol, TheoremHypothesisSnapshot, TheoremMatchSolution } from "@plane";
import { listFiles, readTextFile, writeTextFile } from "./local-files";
import { isPlaying, runPlayback } from "./playback-control";
import { PopupWindow } from "./popup_window";

/**
 * @brief ポップアップ内の図形表示に適用する中央基準の反転・回転変換を表す。
 */
class PreviewTransform {
    /**
     * @brief 表示変換の横方向成分のx係数。
     */
    private a = 1;
    /**
     * @brief 表示変換の縦方向成分のx係数。
     */
    private b = 0;
    /**
     * @brief 表示変換の横方向成分のy係数。
     */
    private c = 0;
    /**
     * @brief 表示変換の縦方向成分のy係数。
     */
    private d = 1;

    /**
     * @brief 現在の表示を上下反転する。
     */
    flipVertical(): void {
        this.b *= -1;
        this.d *= -1;
    }

    /**
     * @brief 現在の表示を左右反転する。
     */
    flipHorizontal(): void {
        this.a *= -1;
        this.c *= -1;
    }

    /**
     * @brief 現在の表示へ指定角度の回転を合成する。
     * @param angle 回転角。単位はラジアン。
     */
    rotate(angle: number): void {
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const { a, b, c, d } = this;
        this.a = cos * a - sin * b;
        this.b = sin * a + cos * b;
        this.c = cos * c - sin * d;
        this.d = sin * c + cos * d;
    }

    /**
     * @brief 現在の変換を表すCSSのmatrix文字列を返す。
     * @return CSSのtransformプロパティへ設定する文字列。
     */
    css(): string {
        return `matrix(${this.a}, ${this.b}, ${this.c}, ${this.d}, 0, 0)`;
    }

    /**
     * @brief 数学座標系(Y上向き)のベクトルや位置へ反転・回転の表示変換を適用する。
     * @param v 変換対象の数学座標ベクトル。
     * @return 表示変換後の数学座標系ベクトル。
     */
    transformMathVector(v: Vec2): Vec2 {
        const px = v.x;
        const py = -v.y;
        const sx = this.a * px + this.c * py;
        const sy = this.b * px + this.d * py;
        return new Vec2(sx, -sy);
    }

    /**
     * @brief 画面上のマウス座標を、逆変換によってCanvas内のピクセル座標へ戻す。
     * @param event ブラウザーから届いたマウスイベント。
     * @param viewport 変換前の表示枠要素。
     * @return Canvas内のピクセル座標。
     */
    fromEvent(event: MouseEvent, viewport: HTMLElement): Vec2 {
        const rect = viewport.getBoundingClientRect();
        const sx = event.clientX - (rect.left + rect.width / 2);
        const sy = event.clientY - (rect.top + rect.height / 2);
        const det = this.a * this.d - this.b * this.c;
        const x = rect.width / 2 + (this.d * sx - this.c * sy) / det;
        const y = rect.height / 2 + (-this.b * sx + this.a * sy) / det;
        return new Vec2(x, y);
    }
}

/**
 * @brief 作図JSONを保存・一覧表示するフォルダー。
 */
const DRAWINGS_FOLDER = "public/drawings";

/**
 * @brief 現在の操作履歴を名前付きJSONファイルとしてpublic/drawingsへ保存する。
 * @param env 状態と表示を所有する作図環境。
 */
export async function saveDrawing(env: Env): Promise<void> {
    const input = window.prompt("作図の名前を入力してください（フォルダー階層は / 区切りで指定可能）");
    if (input === null) {
        return;
    }
    const trimmed = input.trim().replace(/\.json$/i, "").replace(/\\/g, "/");
    if (trimmed === "") {
        throw new Error("作図の名前を入力してください。");
    }
    const segments = trimmed.split("/");
    for (const seg of segments) {
        if (seg === "" || seg === "." || seg === ".." || /[:*?"<>|\x00-\x1f]/.test(seg)) {
            throw new Error("ファイル名またはフォルダー名に使えない文字が含まれています。");
        }
    }
    const payload: Record<string, unknown> = {
        operations: env.view.operations.map(
            /**
             * @brief 各操作をJSONオブジェクトへ変換する。
             * @param op 変換対象の操作。
             * @return JSON化可能な操作オブジェクト。
             */
            op => op.toJson())
    };
    if (env.theorem.startOperationIndex !== undefined) {
        payload.theoremStartIndex = env.theorem.startOperationIndex;
    }
    if (env.theorem.conclusionShapes.size > 0) {
        payload.theoremConclusionShapeIds = Array.from(env.theorem.conclusionShapes,
            /**
             * @brief 選択された主張図形のIDを取得する。
             * @param shape 選択された図形。
             * @return 図形のID文字列。
             */
            shape => shape.id);
    }
    const text = JSON.stringify(payload, null, 4);
    await writeTextFile(`${DRAWINGS_FOLDER}/${trimmed}.json`, text);
}

/**
 * @brief 保存済み作図の一覧表示と、選択時の読込またはポップアップ表示を管理する。
 */
export class DrawingBrowser {
    /**
     * @brief 保存済み作図の一覧を表示するダイアログ。
     */
    private readonly dialog = document.createElement("dialog");
    /**
     * @brief ダイアログの見出し要素。
     */
    private readonly title = document.createElement("h2");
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
     * @brief 開いているプレビュー用ポップアップウインドウの集合。
     */
    private readonly popups = new Set<PopupWindow>();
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
        this.title.id = env.domId("drawing-list-title");
        this.title.textContent = "作図一覧";
        this.title.style.marginTop = "0";

        this.dialog.setAttribute("aria-labelledby", this.title.id);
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
        this.closeButton.addEventListener("click",
            /**
             * @brief 閉じるボタン押下時に一覧ダイアログを閉じる。
             */
            () => {
                if (!this.busy && this.dialog.open) {
                    this.dialog.close();
                }
            }, { signal });

        const footer = document.createElement("div");
        footer.style.display = "flex";
        footer.style.justifyContent = "flex-end";
        footer.append(this.closeButton);

        this.dialog.append(this.title, this.status, this.list, footer);
        this.dialog.addEventListener("focusin",
            /**
             * @brief フォーカス取得時に所属Envを有効化する。
             */
            () => {
                env.activate();
            }, { signal });
        signal.addEventListener("abort",
            /**
             * @brief 所属Env破棄時にダイアログと開いているポップアップを閉じる。
             */
            () => {
                if (this.dialog.open) {
                    this.dialog.close();
                }
                this.dialog.remove();
                for (const popup of [...this.popups]) {
                    popup.close();
                }
            });
        document.body.append(this.dialog);
        this.env.applyTheoremOperation = async (operation: TheoremApply, silent: boolean, speech?: AbstractSpeech): Promise<void> => {
            await this.replayTheoremApply(operation, silent, speech, operation.env);
        };
    }

    /**
     * @brief 操作履歴に記録された定理適用を再生する。非サイレント時はポップアップ表示→閉じる→拘束表示→音声合成の順で実行する。
     * @param operation 再生する定理適用操作。
     * @param silent ポップアップ表示・待機・音声合成を省略する場合はtrue。
     * @param speech 読み上げに使う音声オブジェクト。
     */
    private async replayTheoremApply(operation: TheoremApply, silent: boolean, speech?: AbstractSpeech, destEnv: Env = this.env): Promise<void> {
        const text = await readTextFile(`public/drawings/${operation.theoremFile}`);
        const data = JSON.parse(text);
        const theoremTitle = operation.theoremFile.replace(/^.*[/\\]/, "").replace(/\.json$/i, "").replace(/^公理_/, "");

        const targetEnv = new Env();
        targetEnv.applyTheoremOperation = async (subOp: TheoremApply): Promise<void> => {
            await this.replayTheoremApply(subOp, true, undefined, targetEnv);
        };
        let popup: PopupWindow | undefined;
        let hiddenHost: HTMLDivElement | undefined;

        try {
            const previewPlane = new Plane(targetEnv);
            previewPlane.editMode = false;
            previewPlane.canvas_block.div.style.width = "100%";
            previewPlane.canvas_block.div.style.height = "100%";
            previewPlane.canvas_block.div.style.position = "relative";

            const previewRoot = $grid({
                rows: "100%",
                columns: "100%",
                children: [previewPlane.canvas_block],
            });
            previewRoot.div.style.width = "100%";
            previewRoot.div.style.height = "100%";

            if (!silent) {
                popup = new PopupWindow({
                    title: `定理適用: ${theoremTitle}`,
                    width: 640,
                    height: 380,
                });
                const stage = document.createElement("div");
                stage.style.width = "100%";
                stage.style.height = "100%";
                stage.style.position = "relative";
                stage.append(previewRoot.div);
                popup.content.append(stage);
            }
            else {
                hiddenHost = document.createElement("div");
                hiddenHost.style.position = "fixed";
                hiddenHost.style.left = "-9999px";
                hiddenHost.style.top = "-9999px";
                hiddenHost.style.width = "960px";
                hiddenHost.style.height = "480px";
                hiddenHost.append(previewRoot.div);
                document.body.append(hiddenHost);
            }

            await initPlane(targetEnv, previewPlane, previewRoot);
            initRelations(targetEnv);

            const operations = await loadOperationsJSON(targetEnv, data);
            targetEnv.playback.View__isPlayBack = true;
            targetEnv.setPlayMode(PlayMode.fastForward);
            const pb = new PlayBack(targetEnv, targetEnv.view, operations);
            targetEnv.playback.playBackOperations = pb;
            while (!pb.done()) {
                await pb.stepSilent();
            }
            targetEnv.playback.View__isPlayBack = false;
            targetEnv.setPlayMode(PlayMode.stop);
            targetEnv.view.resetMode();
            targetEnv.view.renderNow();

            const theoremConclusionShapeIds: string[] = Array.isArray(data.theoremConclusionShapeIds)
                ? data.theoremConclusionShapeIds.filter(
                    /**
                     * @brief 文字列のIDのみを残す。
                     * @param id 検査対象の値。
                     * @return 文字列であればtrue。
                     */
                    (id: unknown): id is string => typeof id === "string")
                : [];

            const anglePairs: [Angle, Angle][] = [];
            for (const [idA, idB] of operation.anglePairs) {
                const a = targetEnv.idMap.get(idA);
                const b = destEnv.idMap.get(idB);
                if (a instanceof Angle && b instanceof Angle) {
                    anglePairs.push([a, b]);
                }
            }

            const lengthSymbolPairs: [LengthSymbol, LengthSymbol][] = [];
            for (const [idA, idB] of operation.lengthSymbolPairs) {
                const a = targetEnv.idMap.get(idA);
                const b = destEnv.idMap.get(idB);
                if (a instanceof LengthSymbol && b instanceof LengthSymbol) {
                    lengthSymbolPairs.push([a, b]);
                }
            }

            if (!silent) {
                // 1. 適用画面で対応図形をハイライトして表示し、閉じてから本図へ適用する。
                for (const [a, b] of anglePairs) {
                    a.setMode(ShapeMode.target);
                    b.setMode(ShapeMode.target);
                }
                for (const [a, b] of lengthSymbolPairs) {
                    a.setMode(ShapeMode.target);
                    b.setMode(ShapeMode.target);
                }
                targetEnv.view.renderNow();
                destEnv.view.renderNow();
                const waitMs = destEnv.getPlayMode() === PlayMode.fastForward ? 400 : 1200;
                await sleep(waitMs);

                if (popup !== undefined) {
                    popup.close();
                    popup = undefined;
                }
            }

            // 2. ポップアップを閉じた後に拘束を適用・表示する。
            applyTheorem({
                theoremFile: operation.theoremFile,
                envA: targetEnv,
                envB: destEnv,
                solution: {
                    pointMap: new Map<string, string>(Object.entries(operation.pointMap)),
                    lineMap: new Map<string, string>(Object.entries(operation.lineMap)),
                },
                anglePairs,
                lengthSymbolPairs,
                theoremConclusionShapeIds,
            });
            destEnv.view.renderNow();

            // 3. 拘束を表示した状態で定理名を音声合成し、完了まで待機する。
            if (!silent && speech !== undefined) {
                await speech.speak(theoremTitle);
                await speech.waitEnd();
            }
        }
        finally {
            if (popup !== undefined) {
                popup.close();
            }
            if (hiddenHost !== undefined) {
                hiddenHost.remove();
            }
            if (!targetEnv.disposed) {
                targetEnv.dispose();
            }
        }
    }

    /**
     * @brief 保存済みの作図ファイル一覧を取得して、現在の作図へ読み込むダイアログを表示する。
     */
    async show(): Promise<void> {
        await this.showList("作図一覧",
            /**
             * @brief 選択した作図を現在の画面へ読み込む。
             * @param fileName 選択されたJSONファイル名。
             */
            fileName => {
                void this.loadDrawing(fileName);
            });
    }

    /**
     * @brief 保存済みの作図ファイル一覧を取得して、ポップアップウインドウへ表示するダイアログを開く。
     */
    async showForPopup(): Promise<void> {
        await this.showList("定理一覧",
            /**
             * @brief 選択した作図をポップアップウインドウに表示する。
             * @param fileName 選択されたJSONファイル名。
             */
            fileName => {
                void this.openInPopup(fileName);
            });
    }

    /**
     * @brief 指定した見出しと選択時処理で作図ファイル一覧ダイアログを表示する。
     * @param heading ダイアログの見出し文字列。
     * @param onSelect ファイル名ボタン選択時の処理。
     */
    private async showList(heading: string, onSelect: (fileName: string) => void): Promise<void> {
        if (this.env.disposed || this.busy || isPlaying() || this.env.getPlayMode() !== PlayMode.stop) {
            return;
        }
        this.busy = true;
        if (this.dialog.open) {
            this.dialog.close();
        }
        this.closeButton.disabled = true;
        this.title.textContent = heading;
        this.list.replaceChildren();
        this.status.textContent = "一覧を読み込んでいます…";
        if (!this.dialog.open) {
            this.dialog.showModal();
        }
        try {
            const files = (await listFiles(DRAWINGS_FOLDER))
                .filter(
                    /**
                     * @brief JSONファイルのみを抽出する。
                     * @param name ファイル名。
                     * @return JSONファイルであればtrue。
                     */
                    name => /\.json$/i.test(name));
            if (this.env.disposed) {
                return;
            }

            if (files.length === 0) {
                this.status.textContent = "保存済みの作図はありません。";
                return;
            }
            this.status.textContent = "表示する作図を選んでください。";
            this.renderFileTree(files, onSelect);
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
     * @brief 相対パス一覧からフォルダー階層のツリー構造を構築し、折りたたみ可能なUIとして一覧領域へ描画する。
     * @param files POSIX区切りの相対パス一覧。
     * @param onSelect ファイル名ボタン選択時の処理。
     */
    private renderFileTree(files: string[], onSelect: (fileName: string) => void): void {
        interface TreeFolder {
            /**
             * @brief 子フォルダー名から子ノードへの写像。
             */
            folders: Map<string, TreeFolder>;
            /**
             * @brief このフォルダー直下に属するファイル情報一覧。
             */
            files: { name: string; fullPath: string }[];
        }

        const root: TreeFolder = { folders: new Map(), files: [] };
        for (const fullPath of files) {
            const parts = fullPath.split("/");
            let node = root;
            for (let i = 0; i < parts.length - 1; i++) {
                const folderName = parts[i];
                let child = node.folders.get(folderName);
                if (child === undefined) {
                    child = { folders: new Map(), files: [] };
                    node.folders.set(folderName, child);
                }
                node = child;
            }
            node.files.push({
                name: parts[parts.length - 1].replace(/\.json$/i, ""),
                fullPath,
            });
        }

        /**
         * @brief ツリーノードをDOM要素へ再帰的に描画する。
         * @param folder 描画対象のフォルダーノード。
         * @param container 追加先の親DOM要素。
         * @param depth 現在の階層深さ。
         */
        const appendNode = (folder: TreeFolder, container: HTMLElement, depth: number): void => {
            const sortedFolderNames = Array.from(folder.folders.keys()).sort();
            for (const folderName of sortedFolderNames) {
                const subFolder = folder.folders.get(folderName)!;
                const details = document.createElement("details");
                details.open = true;
                details.style.marginLeft = depth > 0 ? "14px" : "0";

                const summary = document.createElement("summary");
                summary.textContent = folderName;
                summary.style.cursor = "pointer";
                summary.style.fontWeight = "bold";
                summary.style.padding = "4px 2px";
                summary.style.userSelect = "none";

                const body = document.createElement("div");
                body.style.display = "flex";
                body.style.flexDirection = "column";
                body.style.gap = "6px";
                body.style.marginTop = "4px";
                body.style.marginLeft = "14px";

                appendNode(subFolder, body, depth + 1);
                details.append(summary, body);
                container.append(details);
            }

            for (const file of folder.files) {
                const button = document.createElement("button");
                button.type = "button";
                button.textContent = file.name;
                button.style.textAlign = "left";
                button.style.padding = "6px 10px";
                button.addEventListener("click",
                    /**
                     * @brief ファイル名ボタン押下時に選択処理を実行する。
                     */
                    () => {
                        onSelect(file.fullPath);
                    });
                container.append(button);
            }
        };

        appendNode(root, this.list, 0);
    }

    /**
     * @brief 選択した作図JSONを読み込み、現在の画面へ操作履歴から作図を復元する。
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
        if (this.dialog.open) {
            this.dialog.close();
        }
        this.closeButton.disabled = true;
        for (const btn of this.list.querySelectorAll("button")) {
            btn.disabled = true;
        }
        this.status.textContent = "読み込んでいます…";
        try {
            await runPlayback(this.env,
                /**
                 * @brief 現在の作図をクリアしてから操作履歴を復元する。
                 * @param shouldStop 停止要求の有無を調べる処理。
                 */
                async shouldStop => {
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

    /**
     * @brief 選択した作図JSONを新しいポップアップウインドウ内に表示する。
     * @param fileName 読み込むJSONファイル名。
     */
    private async openInPopup(fileName: string): Promise<void> {
        if (this.env.disposed || this.busy || isPlaying() || this.env.getPlayMode() !== PlayMode.stop) {
            return;
        }
        this.busy = true;
        if (this.dialog.open) {
            this.dialog.close();
        }
        this.closeButton.disabled = true;
        for (const btn of this.list.querySelectorAll("button")) {
            btn.disabled = true;
        }
        this.status.textContent = "読み込んでいます…";
        let popup: PopupWindow | undefined;
        let previewEnv: Env | undefined;
        try {
            const text = await readTextFile(`${DRAWINGS_FOLDER}/${fileName}`);
            const data = JSON.parse(text);
            if (this.env.disposed) {
                return;
            }
            if (this.dialog.open) {
                this.dialog.close();
            }

            const displayName = fileName.replace(/^.*[/\\]/, "").replace(/\.json$/i, "");
            previewEnv = new Env();
            const targetEnv = previewEnv;
            targetEnv.applyTheoremOperation = async (subOp: TheoremApply): Promise<void> => {
                await this.replayTheoremApply(subOp, true, undefined, targetEnv);
            };
            const transform = new PreviewTransform();
            popup = new PopupWindow({
                title: displayName,
                width: 640,
                height: 460,
                onResize: () => {
                    if (!targetEnv.disposed && targetEnv.view !== undefined) {
                        targetEnv.view.resizeCanvas();
                    }
                },
                onClose: () => {
                    if (popup !== undefined) {
                        this.popups.delete(popup);
                    }
                    targetEnv.dispose();
                    if (!this.env.disposed && this.env.view !== undefined) {
                        this.env.view.resetMode();
                    }
                    this.env.activate();
                },
            });
            this.popups.add(popup);
            // 途中の作図過程が見えないよう、復元と表示フィルタ完了までウインドウを隠す。
            popup.element.style.visibility = "hidden";

            const layout = document.createElement("div");
            layout.className = "popup-preview-layout";

            const toolbar = document.createElement("div");
            toolbar.className = "popup-preview-toolbar";

            const flipVerticalButton = document.createElement("button");
            flipVerticalButton.type = "button";
            flipVerticalButton.textContent = "上下反転";

            const flipHorizontalButton = document.createElement("button");
            flipHorizontalButton.type = "button";
            flipHorizontalButton.textContent = "左右反転";

            const moveModeButton = document.createElement("button");
            moveModeButton.type = "button";
            moveModeButton.textContent = "移動";
            moveModeButton.className = "active";

            const rotateModeButton = document.createElement("button");
            rotateModeButton.type = "button";
            rotateModeButton.textContent = "回転";

            const matchButton = document.createElement("button");
            matchButton.type = "button";
            matchButton.textContent = "対応を探索";

            const applyButton = document.createElement("button");
            applyButton.type = "button";
            applyButton.textContent = "定理を適用";
            applyButton.disabled = true;

            const clearMatchButton = document.createElement("button");
            clearMatchButton.type = "button";
            clearMatchButton.textContent = "対応クリア";

            toolbar.append(
                flipVerticalButton,
                flipHorizontalButton,
                moveModeButton,
                rotateModeButton,
                matchButton,
                applyButton,
                clearMatchButton
            );

            const viewport = document.createElement("div");
            viewport.className = "popup-preview-viewport";

            const stage = document.createElement("div");
            stage.className = "popup-preview-stage";
            viewport.append(stage);

            const statusBar = document.createElement("div");
            statusBar.className = "popup-preview-status";
            statusBar.textContent = "定理側の角・寸法記号・点・直線をクリックしてから、作図側の同じ種類をクリックして対応付けできます。";

            layout.append(toolbar, viewport, statusBar);
            popup.content.append(layout);

            /**
             * @brief 反転・回転の変換行列をステージへ反映する。
             */
            const applyTransform = (): void => {
                stage.style.transform = transform.css();
            };

            targetEnv.canvasPixelFromEvent =
                /**
                 * @brief 反転・回転後のマウス座標をCanvas内のピクセル座標へ逆変換する。
                 * @param event ブラウザーから届いたマウスイベント。
                 * @return Canvas内のピクセル座標。
                 */
                (event: MouseEvent): Vec2 => {
                    return transform.fromEvent(event, viewport);
                };

            flipVerticalButton.addEventListener("click",
                /**
                 * @brief 表示を上下反転する。
                 */
                () => {
                    transform.flipVertical();
                    applyTransform();
                });

            flipHorizontalButton.addEventListener("click",
                /**
                 * @brief 表示を左右反転する。
                 */
                () => {
                    transform.flipHorizontal();
                    applyTransform();
                });

            const previewPlane = new Plane(targetEnv);
            previewPlane.editMode = false;
            previewPlane.canvas_block.div.style.width = "100%";
            previewPlane.canvas_block.div.style.height = "100%";
            previewPlane.canvas_block.div.style.position = "relative";

            const previewRoot = $grid({
                rows: "100%",
                columns: "100%",
                children: [previewPlane.canvas_block],
            });
            previewRoot.div.style.width = "100%";
            previewRoot.div.style.height = "100%";
            stage.append(previewRoot.div);

            await initPlane(targetEnv, previewPlane, previewRoot);
            initRelations(targetEnv);

            const hasTheoremRange = typeof data.theoremStartIndex === "number";
            const theoremStartIndex = hasTheoremRange ? (data.theoremStartIndex as number) : 0;
            let hypothesisSnapshot: TheoremHypothesisSnapshot | undefined;

            await runPlayback(targetEnv,
                /**
                 * @brief ポップアップ内のEnvへ操作履歴を読み込んで作図を復元する。
                 * @param shouldStop 停止要求の有無を調べる処理。
                 */
                async shouldStop => {
                    const operations = await loadOperationsJSON(targetEnv, data);
                    if (shouldStop()) {
                        return;
                    }
                    if (hasTheoremRange) {
                        targetEnv.playback.View__isPlayBack = true;
                        targetEnv.setPlayMode(PlayMode.fastForward);
                        const pb = new PlayBack(targetEnv, targetEnv.view, operations);
                        targetEnv.playback.playBackOperations = pb;
                        let stepIndex = 0;
                        while (!pb.done()) {
                            if (shouldStop()) {
                                return;
                            }
                            if (stepIndex === theoremStartIndex) {
                                hypothesisSnapshot = snapshotTheoremHypotheses(targetEnv);
                            }
                            await pb.stepSilent();
                            stepIndex++;
                        }
                        if (hypothesisSnapshot === undefined) {
                            hypothesisSnapshot = snapshotTheoremHypotheses(targetEnv);
                        }
                        targetEnv.playback.View__isPlayBack = false;
                        targetEnv.setPlayMode(PlayMode.stop);
                        targetEnv.view.resetMode();
                        targetEnv.view.renderNow();
                    }
                    else {
                        for (const operation of operations) {
                            targetEnv.view.addOperation(operation);
                        }
                        targetEnv.playback.PlayBack__startIndex = NaN;
                        await playBack(targetEnv, PlayMode.fastForward, true);
                    }
                });
            if (!targetEnv.disposed) {
                const theoremConclusionShapeIds: string[] = Array.isArray(data.theoremConclusionShapeIds)
                    ? data.theoremConclusionShapeIds.filter(
                        /**
                         * @brief 文字列のIDのみを残す。
                         * @param id 検査対象の値。
                         * @return 文字列であればtrue。
                         */
                        (id: unknown): id is string => typeof id === "string")
                    : [];
                if (hasTheoremRange) {
                    const startIndex: number = theoremStartIndex;
                    const conclusionIds = new Set<string>(theoremConclusionShapeIds);
                    const playBackOps = targetEnv.playback.playBackOperations;
                    const visibleEntities = new Set<MathEntity>();

                    if (playBackOps !== undefined) {
                        for (const shape of targetEnv.view.shapes) {
                            const createdAt = playBackOps.shapeToIndex.get(shape);
                            if (createdAt !== undefined && createdAt <= startIndex) {
                                visibleEntities.add(shape);
                                const subShapes: MathEntity[] = [];
                                shape.getAllShapes(subShapes);
                                for (const sub of subShapes) {
                                    visibleEntities.add(sub);
                                }
                            }
                        }
                    }

                    for (const id of conclusionIds) {
                        const widget = targetEnv.idMap.get(id);
                        if (widget instanceof MathEntity) {
                            visibleEntities.add(widget);
                        }
                    }

                    for (const entity of targetEnv.view.allShapes()) {
                        if (visibleEntities.has(entity)) {
                            entity.visible = true;
                            entity.show();
                        }
                        else {
                            entity.visible = false;
                            entity.hide();
                        }
                    }
                    targetEnv.view.dirty = true;
                }

                targetEnv.view.dirty = true;
                const targetPopup = popup;
                window.requestAnimationFrame(
                    /**
                     * @brief フィルタ後の初回描画完了に合わせてポップアップウインドウを表示する。
                     */
                    () => {
                        if (!targetEnv.disposed) {
                            targetPopup.element.style.visibility = "visible";
                        }
                    });

                const anglePairs: [Angle, Angle][] = [];
                const lengthSymbolPairs: [LengthSymbol, LengthSymbol][] = [];
                const pointPairs: [Point, Point][] = [];
                const linePairs: [AbstractLine, AbstractLine][] = [];
                let pendingPopupShape: Angle | LengthSymbol | Point | AbstractLine | undefined;
                let matchedSolution: TheoremMatchSolution | undefined;

                /**
                 * @brief 確定済みのマッチング結果を無効化し、「定理を適用」ボタンを無効化する。
                 */
                const invalidateMatch = (): void => {
                    matchedSolution = undefined;
                    applyButton.disabled = true;
                };

                /**
                 * @brief 現在の対応付け件数をステータス欄へ表示する。
                 * @param detail 追加で表示するメッセージ。
                 */
                const updateMatchStatus = (detail?: string): void => {
                    const summary = `対応: 角 ${anglePairs.length}, 寸法 ${lengthSymbolPairs.length}, 点 ${pointPairs.length}, 直線 ${linePairs.length}`;
                    if (detail !== undefined) {
                        statusBar.textContent = `${summary} — ${detail}`;
                    }
                    else {
                        statusBar.textContent = summary;
                    }
                };

                /**
                 * @brief 現在のユーザー指定ペアを両画面で強調表示する。
                 */
                const highlightUserPairs = (): void => {
                    targetEnv.view.resetMode();
                    this.env.view.resetMode();
                    for (const [a, b] of anglePairs) {
                        a.setMode(ShapeMode.depend);
                        b.setMode(ShapeMode.depend);
                    }
                    for (const [a, b] of lengthSymbolPairs) {
                        a.setMode(ShapeMode.depend);
                        b.setMode(ShapeMode.depend);
                    }
                    for (const [a, b] of pointPairs) {
                        a.setMode(ShapeMode.depend);
                        b.setMode(ShapeMode.depend);
                    }
                    for (const [a, b] of linePairs) {
                        a.setMode(ShapeMode.depend);
                        b.setMode(ShapeMode.depend);
                    }
                    if (pendingPopupShape !== undefined) {
                        pendingPopupShape.setMode(ShapeMode.target);
                    }
                    targetEnv.view.dirty = true;
                    this.env.view.dirty = true;
                };

                /**
                 * @brief 既存の1:1重複を除いて対応ペアを登録する。
                 * @param list 登録先ペア配列。
                 * @param a 定理側の要素。
                 * @param b 作図側の要素。
                 */
                const upsertPair = <T,>(list: [T, T][], a: T, b: T): void => {
                    for (let i = list.length - 1; i >= 0; i--) {
                        if (list[i][0] === a || list[i][1] === b) {
                            list.splice(i, 1);
                        }
                    }
                    list.push([a, b]);
                };

                const previewTool = setPreviewSelectionTool(targetEnv);
                previewTool.dragMode = "move";
                previewTool.onSelect =
                    /**
                     * @brief 定理側で選択した図形を対応付けの待機対象にする。
                     * @param shape 選択された図形。
                     */
                    (shape: Shape | undefined): void => {
                        if (shape instanceof Angle) {
                            pendingPopupShape = shape;
                            highlightUserPairs();
                            updateMatchStatus("作図側の「角」をクリックして対応付けてください。");
                        }
                        else if (shape instanceof LengthSymbol) {
                            pendingPopupShape = shape;
                            highlightUserPairs();
                            updateMatchStatus("作図側の「寸法記号」をクリックして対応付けてください。");
                        }
                        else if (shape instanceof Point) {
                            pendingPopupShape = shape;
                            highlightUserPairs();
                            updateMatchStatus("作図側の「点」をクリックして対応付けてください。");
                        }
                        else if (shape instanceof AbstractLine) {
                            pendingPopupShape = shape;
                            highlightUserPairs();
                            updateMatchStatus("作図側の「直線」をクリックして対応付けてください。");
                        }
                        else {
                            pendingPopupShape = undefined;
                            highlightUserPairs();
                            updateMatchStatus();
                        }
                    };

                this.env.view.canvas.addEventListener("click",
                    /**
                     * @brief 定理側の図形が選択待機中のとき、作図側の同種図形クリックで対応ペアを追加する。
                     * @param ev ブラウザーから届いたマウスイベント。
                     */
                    (ev: MouseEvent) => {
                        if (pendingPopupShape === undefined || targetEnv.disposed) {
                            return;
                        }
                        const position = this.env.view.getPositionInCanvas(ev);
                        const clicked = this.env.view.getShape(position);
                        if (clicked === undefined) {
                            return;
                        }
                        if (pendingPopupShape instanceof Angle && clicked instanceof Angle) {
                            upsertPair(anglePairs, pendingPopupShape, clicked);
                        }
                        else if (pendingPopupShape instanceof LengthSymbol && clicked instanceof LengthSymbol) {
                            upsertPair(lengthSymbolPairs, pendingPopupShape, clicked);
                        }
                        else if (pendingPopupShape instanceof Point && clicked instanceof Point) {
                            upsertPair(pointPairs, pendingPopupShape, clicked);
                        }
                        else if (pendingPopupShape instanceof AbstractLine && clicked instanceof AbstractLine) {
                            upsertPair(linePairs, pendingPopupShape, clicked);
                        }
                        else {
                            return;
                        }
                        ev.stopPropagation();
                        ev.preventDefault();
                        pendingPopupShape = undefined;
                        invalidateMatch();
                        highlightUserPairs();
                        updateMatchStatus("対応を追加しました。");
                    }, { capture: true, signal: targetEnv.lifetime.signal });

                matchButton.addEventListener("click",
                    /**
                     * @brief GAとGBの点・直線の1:1対応をバックトラック探索する。
                     */
                    () => {
                        if (targetEnv.disposed) {
                            return;
                        }
                        const gaPointSet = new Set<Point>();
                        const gaLineSet = new Set<AbstractLine>();
                        // B方針: ポップアップに表示されている仮定＋主張の図形全体をマッチング対象にする。
                        const sourceEntities = targetEnv.view.allRealShapes().filter(
                            /**
                             * @brief 表示中の図形のみを残す。
                             * @param s 判定対象の図形。
                             * @return 表示中であればtrue。
                             */
                            s => s.visible);
                        for (const entity of sourceEntities) {
                            if (entity instanceof Point) {
                                gaPointSet.add(entity);
                            }
                            else if (entity instanceof AbstractLine) {
                                gaLineSet.add(entity);
                            }
                        }
                        for (const [angleA] of anglePairs) {
                            gaPointSet.add(angleA.intersection);
                            gaLineSet.add(angleA.lineA);
                            gaLineSet.add(angleA.lineB);
                        }
                        for (const [symA] of lengthSymbolPairs) {
                            gaPointSet.add(symA.pointA);
                            gaPointSet.add(symA.pointB);
                        }
                        for (const [pointA] of pointPairs) {
                            gaPointSet.add(pointA);
                        }
                        for (const [lineA] of linePairs) {
                            gaLineSet.add(lineA);
                        }

                        const pointsB: Point[] = [];
                        const linesB: AbstractLine[] = [];
                        for (const shape of this.env.view.allRealShapes()) {
                            if (!shape.visible) {
                                continue;
                            }
                            if (shape instanceof Point) {
                                pointsB.push(shape);
                            }
                            else if (shape instanceof AbstractLine) {
                                linesB.push(shape);
                            }
                        }

                        /**
                         * @brief 指定した点・直線からマッチング用の変換済み図形グラフを作成する。
                         * @param env 対象の作図環境。
                         * @param points グラフに含める点の配列。
                         * @param lines グラフに含める直線の配列。
                         * @param mapVec 座標・方向ベクトルに適用する変換関数。
                         * @return マッチング用の図形グラフ。
                         */
                        const buildGraph = (
                            env: Env,
                            points: Point[],
                            lines: AbstractLine[],
                            mapVec: (v: Vec2) => Vec2
                        ): MatchGraph => {
                            const pointIdSet = new Set(points.map(
                                /**
                                 * @brief 点のIDを取得する。
                                 * @param p 対象の点。
                                 * @return 点ID。
                                 */
                                p => p.id));
                            return {
                                points: points.map(
                                    /**
                                     * @brief 点データを変換済み座標で生成する。
                                     * @param p 対象の点。
                                     * @return 変換済みの点データ。
                                     */
                                    p => ({ id: p.id, position: mapVec(p.position) })),
                                lines: lines.map(
                                    /**
                                     * @brief 直線データを変換済み方向ベクトルと所属点IDで生成する。
                                     * @param l 対象の直線。
                                     * @return 変換済みの直線データ。
                                     */
                                    l => ({
                                        id: l.id,
                                        e: mapVec(l.e),
                                        pointIds: Array.from(getPointsFromLine(env, l))
                                            .filter(
                                                /**
                                                 * @brief グラフ対象の点のみ残す。
                                                 * @param p 判定対象の点。
                                                 * @return 対象に含まれればtrue。
                                                 */
                                                p => pointIdSet.has(p.id))
                                            .map(
                                                /**
                                                 * @brief 点のIDを取得する。
                                                 * @param p 対象の点。
                                                 * @return 点ID。
                                                 */
                                                p => p.id),
                                    })),
                            };
                        };

                        /**
                         * @brief 角度からマッチング用の変換済み角度データを作成する。
                         * @param angle 対象の角度。
                         * @param mapVec 方向ベクトルに適用する変換関数。
                         * @return 変換済みの角度データ。
                         */
                        const toMatchAngle = (angle: Angle, mapVec: (v: Vec2) => Vec2): MatchAngle => {
                            return {
                                intersectionId: angle.intersection.id,
                                lineAId: angle.lineA.id,
                                directionA: angle.directionA,
                                eA: mapVec(angle.eA),
                                lineBId: angle.lineB.id,
                                directionB: angle.directionB,
                                eB: mapVec(angle.eB),
                            };
                        };

                        /**
                         * @brief 寸法記号からマッチング用の寸法記号データを作成する。
                         * @param sym 対象の寸法記号。
                         * @return 寸法記号データ。
                         */
                        const toMatchLengthSymbol = (sym: LengthSymbol): MatchLengthSymbol => {
                            return {
                                pointAId: sym.pointA.id,
                                pointBId: sym.pointB.id,
                            };
                        };

                        /**
                         * @brief GA側のベクトルへ反転・回転を適用する。
                         * @param v 変換対象のベクトル。
                         * @return 変換後のベクトル。
                         */
                        const mapVecA = (v: Vec2): Vec2 => {
                            return transform.transformMathVector(v);
                        };
                        /**
                         * @brief GB側のベクトルをそのまま返す。
                         * @param v 対象のベクトル。
                         * @return 元のベクトル。
                         */
                        const mapVecB = (v: Vec2): Vec2 => {
                            return v;
                        };

                        const result = matchTheoremShapes({
                            graphA: buildGraph(targetEnv, Array.from(gaPointSet), Array.from(gaLineSet), mapVecA),
                            graphB: buildGraph(this.env, pointsB, linesB, mapVecB),
                            anglePairs: anglePairs.map(
                                /**
                                 * @brief 角度ペアを変換済みデータへ変換する。
                                 * @param pair 角度のペア。
                                 * @return 変換済みの角度ペア。
                                 */
                                ([a, b]): [MatchAngle, MatchAngle] => [toMatchAngle(a, mapVecA), toMatchAngle(b, mapVecB)]),
                            lengthSymbolPairs: lengthSymbolPairs.map(
                                /**
                                 * @brief 寸法記号ペアをIDデータへ変換する。
                                 * @param pair 寸法記号のペア。
                                 * @return 変換済みの寸法記号ペア。
                                 */
                                ([a, b]): [MatchLengthSymbol, MatchLengthSymbol] => [toMatchLengthSymbol(a), toMatchLengthSymbol(b)]),
                            pointPairs: pointPairs.map(
                                /**
                                 * @brief 点ペアをIDペアへ変換する。
                                 * @param pair 点のペア。
                                 * @return 点IDペア。
                                 */
                                ([a, b]): [string, string] => [a.id, b.id]),
                            linePairs: linePairs.map(
                                /**
                                 * @brief 直線ペアをIDペアへ変換する。
                                 * @param pair 直線のペア。
                                 * @return 直線IDペア。
                                 */
                                ([a, b]): [string, string] => [a.id, b.id]),
                        });

                        pendingPopupShape = undefined;
                        targetEnv.view.resetMode();
                        this.env.view.resetMode();

                        /**
                         * @brief IDペアに対応する両画面の図形へ指定した表示モードを設定する。
                         * @param pairs 点または直線のIDペア配列。
                         * @param mode 設定する表示モード。
                         */
                        const highlightPairs = (pairs: [string, string][], mode: ShapeMode): void => {
                            for (const [idA, idB] of pairs) {
                                const shapeA = targetEnv.idMap.get(idA);
                                const shapeB = this.env.idMap.get(idB);
                                if (shapeA instanceof Shape) {
                                    shapeA.setMode(mode);
                                }
                                if (shapeB instanceof Shape) {
                                    shapeB.setMode(mode);
                                }
                            }
                        };

                        if (result.status === "unique") {
                            const candidateSolution = result.solutions[0];
                            const verification = verifyTheoremHypotheses({
                                envA: targetEnv,
                                envB: this.env,
                                solution: candidateSolution,
                                anglePairs,
                                lengthSymbolPairs,
                                theoremConclusionShapeIds,
                                hypothesisSnapshot,
                            });
                            if (!verification.satisfied) {
                                invalidateMatch();
                                highlightPairs(result.commonPointPairs, ShapeMode.depend);
                                highlightPairs(result.commonLinePairs, ShapeMode.depend);
                                targetEnv.view.dirty = true;
                                this.env.view.dirty = true;
                                updateMatchStatus(`1:1対応は確定しましたが、定理の仮定条件が満たされていません（${verification.failedReasons[0]}）。`);
                            }
                            else {
                                matchedSolution = candidateSolution;
                                applyButton.disabled = false;
                                highlightPairs(result.commonPointPairs, ShapeMode.target);
                                highlightPairs(result.commonLinePairs, ShapeMode.target);
                                targetEnv.view.dirty = true;
                                this.env.view.dirty = true;
                                updateMatchStatus(`1:1対応が確定しました（点 ${result.commonPointPairs.length}組, 直線 ${result.commonLinePairs.length}組, 仮定検証 ${verification.checkedCount}件通過）。`);
                            }
                        }
                        else if (result.status === "multiple") {
                            invalidateMatch();
                            highlightPairs(result.commonPointPairs, ShapeMode.depend);
                            highlightPairs(result.commonLinePairs, ShapeMode.depend);
                            targetEnv.view.dirty = true;
                            this.env.view.dirty = true;
                            updateMatchStatus(`候補が複数（${result.solutions.length}件）あります。対応済みの点・直線に色を付けました。追加の点を対応付けて再探索してください。`);
                        }
                        else {
                            invalidateMatch();
                            highlightUserPairs();
                            updateMatchStatus("マッチングに失敗しました。反転・回転や対応指定を確認してください。");
                        }
                    });

                applyButton.addEventListener("click",
                    /**
                     * @brief 確定した1:1対応を使って定理の拘束を作図中の画面へ適用する。
                     */
                    () => {
                        if (targetEnv.disposed || matchedSolution === undefined || isPlaying()) {
                            return;
                        }
                        applyButton.disabled = true;
                        try {
                            const verification = verifyTheoremHypotheses({
                                envA: targetEnv,
                                envB: this.env,
                                solution: matchedSolution,
                                anglePairs,
                                lengthSymbolPairs,
                                theoremConclusionShapeIds,
                                hypothesisSnapshot,
                            });
                            if (!verification.satisfied) {
                                applyButton.disabled = false;
                                updateMatchStatus(`定理の仮定条件が満たされていません（${verification.failedReasons[0]}）。`);
                                return;
                            }
                            const applied = applyTheorem({
                                theoremFile: fileName,
                                envA: targetEnv,
                                envB: this.env,
                                solution: matchedSolution,
                                anglePairs,
                                lengthSymbolPairs,
                                theoremConclusionShapeIds,
                            });
                            if (applied.appliedCount === 0) {
                                applyButton.disabled = false;
                                updateMatchStatus("適用できる拘束（等角・等長・平行・垂直）が見つかりませんでした。");
                                return;
                            }
                            const theoremOp = new TheoremApply(this.env, {
                                theoremFile: fileName,
                                pointMap: Object.fromEntries(matchedSolution.pointMap),
                                lineMap: Object.fromEntries(matchedSolution.lineMap),
                                anglePairs: anglePairs.map(
                                    /**
                                     * @brief 角度ペアをIDペアへ変換する。
                                     * @param pair 角度ペア。
                                     * @return IDペア。
                                     */
                                    pair => [pair[0].id, pair[1].id] as [string, string]),
                                lengthSymbolPairs: lengthSymbolPairs.map(
                                    /**
                                     * @brief 長さ記号ペアをIDペアへ変換する。
                                     * @param pair 長さ記号ペア。
                                     * @return IDペア。
                                     */
                                    pair => [pair[0].id, pair[1].id] as [string, string]),
                            });
                            theoremOp.shapesLength = this.env.view.shapes.length;
                            theoremOp.relationLogsLength = this.env.view.relationLogs.length;
                            this.env.view.addOperation(theoremOp);
                            this.env.showPrompt(`定理を適用しました（拘束 ${applied.appliedCount}件）。`);
                            targetPopup.close();
                        }
                        catch (error) {
                            applyButton.disabled = false;
                            this.onError(error);
                        }
                    });

                clearMatchButton.addEventListener("click",
                    /**
                     * @brief 指定済みの対応付けと色付けをすべてクリアする。
                     */
                    () => {
                        anglePairs.length = 0;
                        lengthSymbolPairs.length = 0;
                        pointPairs.length = 0;
                        linePairs.length = 0;
                        pendingPopupShape = undefined;
                        invalidateMatch();
                        targetEnv.view.resetMode();
                        this.env.view.resetMode();
                        updateMatchStatus("対応付けをクリアしました。");
                    });
                previewTool.dragMode = "move";
                previewTool.getRotateCenter =
                    /**
                     * @brief 表示枠の中央座標を返す。
                     * @return 表示枠中央のクライアント座標。
                     */
                    (): Vec2 => {
                        const rect = viewport.getBoundingClientRect();
                        return new Vec2(rect.left + rect.width / 2, rect.top + rect.height / 2);
                    };
                previewTool.onRotate =
                    /**
                     * @brief 回転ドラッグによる角度増分を表示変換へ反映する。
                     * @param deltaAngle 回転角の増分。単位はラジアン。
                     */
                    (deltaAngle: number): void => {
                        transform.rotate(deltaAngle);
                        applyTransform();
                    };

                /**
                 * @brief 移動モードと回転モードの選択状態を切り替える。
                 * @param mode 設定するドラッグモード。
                 */
                const setDragMode = (mode: "move" | "rotate"): void => {
                    previewTool.dragMode = mode;
                    moveModeButton.classList.toggle("active", mode === "move");
                    rotateModeButton.classList.toggle("active", mode === "rotate");
                };

                moveModeButton.addEventListener("click",
                    /**
                     * @brief ドラッグ操作をスクロール移動モードへ切り替える。
                     */
                    () => {
                        setDragMode("move");
                    });

                rotateModeButton.addEventListener("click",
                    /**
                     * @brief ドラッグ操作を回転モードへ切り替える。
                     */
                    () => {
                        setDragMode("rotate");
                    });
            }
        }
        catch (error) {
            if (popup !== undefined) {
                popup.close();
            }
            else if (previewEnv !== undefined) {
                previewEnv.dispose();
            }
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
