/**
 * @file app/drawings.ts
 * @brief 名前付き作図（操作履歴JSON）の保存、一覧からの読込・復元、および定理一覧からのポップアップ表示を管理する。
 */
import { PlayMode, Vec2 } from "@i18n";
import { $grid } from "@layout";
import { Env, initPlane, initRelations, loadOperationsJSON, MathEntity, Plane, playBack, setPreviewSelectionTool } from "@plane";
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
            for (const fileName of files) {
                const displayName = fileName.replace(/\.json$/i, "");
                const button = document.createElement("button");
                button.type = "button";
                button.textContent = displayName;
                button.style.textAlign = "left";
                button.style.padding = "6px 10px";
                button.addEventListener("click",
                    /**
                     * @brief ファイル名ボタン押下時に選択処理を実行する。
                     */
                    () => {
                        onSelect(fileName);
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
        this.closeButton.disabled = true;
        for (const btn of this.list.querySelectorAll("button")) {
            btn.disabled = true;
        }
        this.status.textContent = "読み込んでいます…";
        try {
            const loaded = await runPlayback(this.env,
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

    /**
     * @brief 選択した作図JSONを新しいポップアップウインドウ内に表示する。
     * @param fileName 読み込むJSONファイル名。
     */
    private async openInPopup(fileName: string): Promise<void> {
        if (this.env.disposed || this.busy || isPlaying() || this.env.getPlayMode() !== PlayMode.stop) {
            return;
        }
        this.busy = true;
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

            const displayName = fileName.replace(/\.json$/i, "");
            previewEnv = new Env();
            const targetEnv = previewEnv;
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

            toolbar.append(flipVerticalButton, flipHorizontalButton, moveModeButton, rotateModeButton);

            const viewport = document.createElement("div");
            viewport.className = "popup-preview-viewport";

            const stage = document.createElement("div");
            stage.className = "popup-preview-stage";
            viewport.append(stage);

            layout.append(toolbar, viewport);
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
                    for (const operation of operations) {
                        targetEnv.view.addOperation(operation);
                    }
                    targetEnv.playback.PlayBack__startIndex = NaN;
                    await playBack(targetEnv, PlayMode.fastForward, true);
                });
            if (!targetEnv.disposed) {
                if (typeof data.theoremStartIndex === "number") {
                    const startIndex: number = data.theoremStartIndex;
                    const conclusionIds = new Set<string>(
                        Array.isArray(data.theoremConclusionShapeIds)
                            ? data.theoremConclusionShapeIds.filter(
                                /**
                                 * @brief 文字列のIDのみを残す。
                                 * @param id 検査対象の値。
                                 * @return 文字列であればtrue。
                                 */
                                (id: unknown): id is string => typeof id === "string")
                            : []
                    );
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

                const previewTool = setPreviewSelectionTool(targetEnv);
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
