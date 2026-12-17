/**
 * @file plane/ts/theorem/theorem_preview.ts
 * @brief 専用Envによる定理の表示と、図形・ラベルをまとめた画面変換。
 */
import { Vec2 } from "@i18n";
import { $grid, setButtonIcon, runUIAction } from "@layout";
import type { Grid } from "@layout";
import { initPlane } from "../bootstrap";
import { composeDisplayTransforms, getCanvasDisplayTransform } from "../canvas_coordinates";
import type { CanvasDisplayTransform } from "../canvas_coordinates";
import { Env } from "../env";
import { Plane } from "../plane_ui";
import { loadShapesJSON } from "../shape_storage";
import type { TheoremDocumentJSON } from "./theorem_document";
import type { TheoremBrowserController } from "./theorem_browser";

/**
 * @brief 画面中央を原点とする直交変換。反転ボタンは現在の表示の上下・左右を反転する。
 */
export class TheoremPreviewTransform {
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
     * @brief 表示変換の線形成分を単位行列へ戻す。
     */
    reset(): void { this.a = this.d = 1; this.b = this.c = 0; }
    /**
     * @brief 表示変換を左右反転する。
     */
    flipHorizontal(): void { this.a *= -1; this.c *= -1; }
    /**
     * @brief 表示変換を上下反転する。
     */
    flipVertical(): void { this.b *= -1; this.d *= -1; }
    /**
     * @brief ラジアン指定の回転を現在の表示変換へ合成する。
     * @param angle 対象の角度。
     */
    rotate(angle: number): void {
        const cosine = Math.cos(angle), sine = Math.sin(angle);
        const { a, b, c, d } = this;
        this.a = cosine * a - sine * b; this.b = sine * a + cosine * b;
        this.c = cosine * c - sine * d; this.d = sine * c + cosine * d;
    }
    /**
     * @brief 回転後も画面の四隅が表示枠に収まる倍率。モデル座標は変更しない。
     * @param width 対象領域の横幅。
     * @param height 対象領域の高さ。
     * @return 計算または取得した数値。
     */
    private scale(width: number, height: number): number {
        return Math.min(1, width / (Math.abs(this.a) * width + Math.abs(this.c) * height), height / (Math.abs(this.b) * width + Math.abs(this.d) * height));
    }
    /**
     * @brief 中央基準の線形変換と縮尺を使い、canvas位置を表示位置へ変換する。
     * @param point 対象の点。
     * @param width 対象領域の横幅。
     * @param height 対象領域の高さ。
     * @return 計算または生成した二次元ベクトル。
     */
    toScreen(point: Vec2, width: number, height: number): Vec2 {
        const x = point.x - width / 2, y = point.y - height / 2, scale = this.scale(width, height);
        return new Vec2(width / 2 + scale * (this.a * x + this.c * y), height / 2 + scale * (this.b * x + this.d * y));
    }
    /**
     * @brief 表示変換の逆行列と縮尺からcanvas内の元の位置を求める。
     * @param point 対象の点。
     * @param width 対象領域の横幅。
     * @param height 対象領域の高さ。
     * @return 計算または生成した二次元ベクトル。
     */
    fromScreen(point: Vec2, width: number, height: number): Vec2 {
        const scale = this.scale(width, height), x = (point.x - width / 2) / scale, y = (point.y - height / 2) / scale;
        const determinant = this.a * this.d - this.b * this.c;
        return new Vec2(width / 2 + (this.d * x - this.c * y) / determinant, height / 2 + (-this.b * x + this.a * y) / determinant);
    }
    /**
     * @brief 中央を軸にした反転・回転・枠に収める倍率を、平行移動を含む行列として固定する。
     * @param width 対象領域の横幅。
     * @param height 対象領域の高さ。
     * @return モデル座標からcanvasのピクセル座標への変換。
     */
    snapshot(width: number, height: number): CanvasDisplayTransform {
        if (![width, height].every(Number.isFinite) || width <= 0 || height <= 0) throw new Error("表示枠には正の大きさが必要です。");
        const scale = this.scale(width, height);
        const a = scale * this.a, b = scale * this.b, c = scale * this.c, d = scale * this.d;
        const matrix: CanvasDisplayTransform = [a, b, c, d, (width - a * width - c * height) / 2, (height - b * width - d * height) / 2];
        if (!matrix.every(Number.isFinite) || a * d - b * c === 0) throw new Error("表示変換が退化しています。");
        return Object.freeze(matrix);
    }
    /**
     * @brief 現在の線形変換と縮尺をCSSのmatrix表現で返す。
     * @param width 対象領域の横幅。
     * @param height 対象領域の高さ。
     * @return 生成または取得した文字列。
     */
    css(width: number, height: number): string {
        const scale = this.scale(width, height);
        return `matrix(${scale * this.a},${scale * this.b},${scale * this.c},${scale * this.d},0,0)`;
    }
}

/**
 * @brief 作図を操作できる、画面右下に固定したプレビューポップアップ。
 */
export class TheoremPreviewPane {
    /**
     * @brief この対象が属する作図環境。
     */
    readonly env = new Env();
    /**
     * @brief この環境の画面部品。
     */
    readonly plane: Plane;
    /**
     * @brief 処理の起点となるルート。
     */
    readonly root: Grid;
    /**
     * @brief プレビューの回転・反転を保持する表示変換。
     */
    readonly transform = new TheoremPreviewTransform();
    /**
     * @brief 定理の説明と主張を表示する領域。
     */
    private readonly description = document.createElement("div");
    /**
     * @brief 操作の進行や状態を知らせる表示要素。
     */
    private readonly status = document.createElement("p");
    /**
     * @brief 定理と作図の対応の組を表示するリスト。
     */
    private readonly pairs = document.createElement("ol");
    /**
     * @brief ダイアログの内容として表示するUI部品。
     */
    private readonly content = document.createElement("div");
    /**
     * @brief プレビューのサイズ変更を開始する操作部品。
     */
    private readonly resizeHandle = document.createElement("button");
    /**
     * @brief この対象に登録したイベントをまとめて解除する制御器。
     */
    private readonly events = new AbortController();
    /**
     * @brief 画面とモデルの操作をまとめる制御器。
     */
    private controller?: TheoremBrowserController;
    /**
     * @brief 一意な対応を使って前提確認・結論登録へ進むボタン。
     */
    private readonly applyButton = this.button("定理を適用",
        /**
         * @brief 一意な対応で前提を確認し、適用を一回の取り消し可能な操作として確定する。
         * @return 一意な対応で前提を確認し、適用を一回の取り消し可能な操作として確定した結果。
         */
        () => this.controller?.applySelectedTheorem(), 28, "前提を確認して保存済み定理を作図に適用する");
    /**
     * @brief プレビューEnvと画面の初期化完了を待つPromise。
     */
    private ready?: Promise<void>;
    /**
     * @brief プレビューへの図形読込を順に実行する待機列。
     */
    private loadQueue = Promise.resolve();
    /**
     * @brief 古い非同期の表示更新を無効にする世代番号。
     */
    private generation = 0;
    /**
     * @brief 終了処理が済んでいるかどうか。
     */
    private disposed = false;
    /**
     * @brief 回転ドラッグのポインターID・開始位置・直前位置・移動状態。
     */
    private drag?: {
        /**
         * @brief 参照や識別に用いるID。
         */
        id: number;
        /**
         * @brief 横方向の座標成分。
         */
        x: number;
        /**
         * @brief 縦方向の座標成分。
         */
        y: number;
        /**
         * @brief 直前のポインターの横位置。
         */
        lastX: number;
        /**
         * @brief 直前のポインターの縦位置。
         */
        lastY: number;
        /**
         * @brief クリックを超えるドラッグ移動が始まったかどうか。
         */
        moved: boolean };
    /**
     * @brief ドラッグ直後のクリックを選択へ渡さないための状態。
     */
    private suppressClick = false;
    /**
     * @brief 利用者が指定したプレビューの幅と高さ。
     */
    private popupSize?: {
        /**
         * @brief 表示領域の横幅。
         */
        width: number;
        /**
         * @brief 表示領域の高さ。
         */
        height: number };
    /**
     * @brief サイズ変更のポインターIDと開始時の位置・寸法。
     */
    private resizing?: {
        /**
         * @brief 参照や識別に用いるID。
         */
        id: number;
        /**
         * @brief 横方向の座標成分。
         */
        x: number;
        /**
         * @brief 縦方向の座標成分。
         */
        y: number;
        /**
         * @brief 表示領域の横幅。
         */
        width: number;
        /**
         * @brief 表示領域の高さ。
         */
        height: number };

    /**
     * @brief TheoremPreviewPaneの初期状態を、定義に必要な引数と参照から設定する。
     * @param host プレビュー画面を取り付ける親要素。
     */
    constructor(
        /**
         * @brief プレビュー画面を取り付ける親要素。
         */
         readonly host: HTMLElement) {
        this.env.readOnly = true;
        this.plane = new Plane(this.env);
        this.root = $grid({ columns: "720px", rows: "360px", children: [this.plane.canvas_block] });
        this.host.hidden = true;
        this.host.classList.add("theorem-preview");
        Object.assign(this.host.style, {
            position: "fixed", right: "12px", bottom: "12px", zIndex: "50",
            maxHeight: "calc(100vh - 50px)", overflow: "hidden",
            background: "#003000", color: "white", padding: "12px",
            border: "1px solid #9db59d", boxSizing: "content-box",
        });
        Object.assign(this.content.style, { overflow: "auto", maxHeight: "inherit", scrollbarGutter: "stable", paddingTop: "48px", boxSizing: "border-box" });
        this.resizeHandle.type = "button";
        setButtonIcon(this.resizeHandle, 42, "左上をドラッグしてサイズを変更");
        Object.assign(this.resizeHandle.style, {
            position: "absolute", top: "0", left: "0",
            cursor: "nwse-resize", touchAction: "none", zIndex: "2",
        });
        const controls = document.createElement("div");
        controls.className = "icon-toolbar";
        controls.append(this.button("上下反転",
            /**
             * @brief 呼出先から渡された値に応じて処理を実行する。
             */
            () => { this.transform.flipVertical(); this.updateTransform(); }, 34, "定理の図を上下に反転する"),
            this.button("左右反転",
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 */
                () => { this.transform.flipHorizontal(); this.updateTransform(); }, 35, "定理の図を左右に反転する"),
            this.button("表示をリセット",
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 */
                () => { this.transform.reset(); this.updateTransform(); }, 36, "定理の図の回転・反転を元に戻す"),
            this.button("対応を探索",
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 */
                () => this.controller?.searchGraph(), 37, "定理と作図の図形の対応を探索する"),
            this.applyButton,
            this.button("探索結果を解除",
                /**
                 * @brief 表示や事前対応の変更時に、結果と追加指定の待機を取り消す。
                 * @return 表示や事前対応の変更時に、結果と追加指定の待機を取り消す結果。
                 */
                () => this.controller?.invalidateMatching(), 38, "探索結果の表示と追加指定の待機を取り消す"),
            this.button("作図画面へ",
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 * @return 呼出先から渡された値に応じて処理を実行した結果。
                 */
                () => this.controller?.drawingEnv.root?.div.scrollIntoView({ block: "start", inline: "nearest" }), 39, "作図画面の位置へ移動する"),
            this.button("対応指定を終了",
                /**
                 * @brief 照合・非同期読込・選択を無効化し、プレビューを隠して通常作図へ戻る。
                 * @return 照合・非同期読込・選択を無効化し、プレビューを隠して通常作図へ戻る結果。
                 */
                () => this.controller?.closePreview(), 40, "プレビューを閉じて対応指定を終了する"));
        const help = document.createElement("p");
        help.textContent = "定理側の寸法記号・角度・点をクリックし、作図側の同じ種類をクリックしてください。画面のドラッグで中央を軸に回転します。";
        this.status.setAttribute("role", "status");
        this.content.append(this.description, controls, help, this.root.div, this.status, this.pairs);
        this.host.append(this.content, this.resizeHandle);
        Object.assign(this.root.div.style, { position: "relative", overflow: "hidden", border: "0", padding: "0", touchAction: "none" });
        Object.assign(this.plane.canvas_block.div.style, { position: "absolute", left: "0", top: "0", border: "0", padding: "0", transformOrigin: "50% 50%" });
        this.env.canvasPixelFromEvent =
            /**
             * @brief canvasPixelFromEventイベントに応じた処理を実行する。
             * @param event 操作位置や入力内容を持つイベント。
             * @return 計算または生成した二次元ベクトル。
             */
            event => {
            const rect = this.root.div.getBoundingClientRect();
            return this.transform.fromScreen(new Vec2(event.clientX - rect.left, event.clientY - rect.top), this.root.div.clientWidth, this.root.div.clientHeight);
        };
        const signal = this.events.signal;
        this.resizeHandle.addEventListener("pointerdown",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             * @param event 操作位置や入力内容を持つイベント。
             */
            event => {
            if (event.button !== 0 || !event.isPrimary) return;
            this.cancelDrag();
            const style = getComputedStyle(this.host);
            this.resizing = { id: event.pointerId, x: event.clientX, y: event.clientY, width: parseFloat(style.width), height: parseFloat(style.height) };
            this.resizeHandle.setPointerCapture(event.pointerId);
            event.preventDefault(); event.stopPropagation();
        }, { signal });
        this.resizeHandle.addEventListener("pointermove",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             * @param event 操作位置や入力内容を持つイベント。
             */
            event => {
            const resizing = this.resizing;
            if (!resizing || resizing.id !== event.pointerId) return;
            this.popupSize = {
                width: Math.max(240, resizing.width + resizing.x - event.clientX),
                height: Math.max(160, resizing.height + resizing.y - event.clientY),
            };
            this.layout();
            event.preventDefault(); event.stopPropagation();
        }, { signal });
        /**
         * @brief 同じポインターの操作終了なら、サイズ変更の捕捉と状態を解除する。
         * @param event 操作位置や入力内容を持つイベント。
         */
        const endResize = (event: PointerEvent): void => {
            if (this.resizing?.id === event.pointerId) this.cancelResize();
        };
        window.addEventListener("pointerup", endResize, { capture: true, signal });
        window.addEventListener("pointercancel", endResize, { capture: true, signal });
        this.resizeHandle.addEventListener("lostpointercapture",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             */
            () => { this.resizing = undefined; }, { signal });
        this.root.div.addEventListener("pointerdown",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             * @param event 操作位置や入力内容を持つイベント。
             */
            event => {
            if (event.button !== 0 || !event.isPrimary) return;
            this.suppressClick = false;
            this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false };
        }, { capture: true, signal });
        this.root.div.addEventListener("pointermove",
            /**
             * @brief 移動しきい値を超えたドラッグを画面中央基準の回転へ反映する。
             * @param event 操作位置や入力内容を持つイベント。
             */
            event => this.rotateDrag(event), { capture: true, signal });
        /**
         * @brief 回転ドラッグを終了し、移動があれば直後のクリックを抑止する。
         * @param event 操作位置や入力内容を持つイベント。
         */
        const endDrag = (event: PointerEvent): void => {
            if (this.drag?.id !== event.pointerId) return;
            this.suppressClick = this.drag.moved;
            this.drag = undefined;
            if (this.root.div.hasPointerCapture(event.pointerId)) this.root.div.releasePointerCapture(event.pointerId);
        };
        window.addEventListener("pointerup", endDrag, { capture: true, signal });
        window.addEventListener("pointercancel", endDrag, { capture: true, signal });
        window.addEventListener("blur",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             */
            () => { this.cancelDrag(); this.cancelResize(); }, { signal });
        this.root.div.addEventListener("click",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             * @param event 操作位置や入力内容を持つイベント。
             */
            event => {
            if (!this.suppressClick) return;
            this.suppressClick = false;
            event.preventDefault(); event.stopImmediatePropagation();
        }, { capture: true, signal });
        window.addEventListener("resize",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             */
            () => { requestAnimationFrame(
            /**
             * @brief 次の描画タイミングで表示を更新する。
             */
            () => { if (!this.disposed && !this.host.hidden) this.layout(); }); }, { signal });
    }

    /**
     * @brief 対応指定と判定を操作する制御器を接続する。
     * @param controller 操作対象の定理画面を管理する制御器。
     */
    connect(controller: TheoremBrowserController): void { this.controller = controller; }

    /**
     * @brief モデルから表示枠内への変換。探索はこのコピーを使い、CSSの文字列を解釈しない。
     * @return モデル座標からcanvasのピクセル座標への変換。
     */
    captureDisplayTransform(): CanvasDisplayTransform {
        if (this.disposed || this.host.hidden) throw new Error("定理の図形を表示してください。");
        return composeDisplayTransforms(this.transform.snapshot(this.root.div.clientWidth, this.root.div.clientHeight),
            getCanvasDisplayTransform(this.env));
    }

    /**
     * @brief 反転・回転・リサイズ・表示範囲の変更後に、古い探索結果を使わないための照合。
     * @param snapshot 復元するcanvasの表示変換。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    isDisplayTransformCurrent(snapshot: CanvasDisplayTransform): boolean {
        if (this.disposed || this.host.hidden || !this.env.view) return false;
        try {
            const current = this.captureDisplayTransform();
            return current.every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param value 判定・変換・設定の対象となる値。
                 * @param index 対象要素の添字。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                (value, index) => value === snapshot[index]);
        }
        catch { return false; }
    }

    /**
     * @brief 指定した画像・説明・操作を持つプレビューのボタンを生成する。
     * @param text 処理対象の文字列。
     * @param action 実行する処理。
     * @param icon ツール画像を指定するアイコン番号。
     * @param description 対象を説明する文字列。
     * @return 生成または取得したbutton要素。
     */
    private button(text: string, action:
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         */
        () => void | Promise<void>, icon: number, description: string): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button";
        setButtonIcon(button, icon, `${text}：${description}`);
        button.addEventListener("click", () => { void runUIAction(action); }, { signal: this.events.signal });
        return button;
    }

    /**
     * @brief 移動しきい値を超えたドラッグを画面中央基準の回転へ反映する。
     * @param event 操作位置や入力内容を持つイベント。
     */
    private rotateDrag(event: PointerEvent): void {
        const drag = this.drag;
        if (!drag || drag.id !== event.pointerId) return;
        if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
        if (!drag.moved) this.root.div.setPointerCapture(event.pointerId);
        drag.moved = true;
        const rect = this.root.div.getBoundingClientRect(), cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
        const before = new Vec2(drag.lastX - cx, drag.lastY - cy), after = new Vec2(event.clientX - cx, event.clientY - cy);
        const angle = Math.min(before.len2(), after.len2()) < 64
            ? (event.clientX - drag.lastX) * Math.PI / 360
            : Math.atan2(before.x * after.y - before.y * after.x, before.x * after.x + before.y * after.y);
        this.transform.rotate(angle);
        drag.lastX = event.clientX; drag.lastY = event.clientY;
        this.updateTransform();
        event.preventDefault(); event.stopPropagation();
    }

    /**
     * @brief 既存の照合を無効化し、canvas領域へCSSの表示変換を適用する。
     */
    private updateTransform(): void {
        this.controller?.invalidateMatching();
        this.plane.canvas_block.div.style.transform = this.transform.css(this.root.div.clientWidth, this.root.div.clientHeight);
    }

    /**
     * @brief ウィンドウとポップアップの寸法に合わせてプレビューの配置を更新する。
     */
    private layout(): void {
        const width = Math.max(1, Math.min(this.popupSize?.width ?? 720, window.innerWidth - 50));
        this.host.style.width = `${width}px`;
        this.host.style.height = this.popupSize ? `${Math.max(1, Math.min(this.popupSize.height, window.innerHeight - 50))}px` : "auto";
        this.content.style.height = this.popupSize ? "100%" : "auto";
        const canvasWidth = Math.max(1, this.content.clientWidth), height = canvasWidth / 2;
        for (const element of [this.root.div, this.plane.canvas_block.div]) { element.style.width = `${canvasWidth}px`; element.style.height = `${height}px`; }
        this.env.view?.resizeCanvas();
        this.updateTransform();
    }

    /**
     * @brief 専用Envだけへ開始図形を復元する。非同期表示は順に実行し、古い要求は表示しない。
     * @param theorem 適用または検査する定理文書。
     */
    show(theorem: TheoremDocumentJSON): Promise<void> {
        const generation = ++this.generation;
        const action = this.loadQueue.catch(
            /**
             * @brief 非同期処理の失敗を受け取って処理する。
             */
            () => {}).then(
            /**
             * @brief 非同期処理の結果を受け取り、後続処理を実行する。
             */
            async () => {
            if (this.disposed || generation !== this.generation) return;
            this.transform.reset();
            this.host.hidden = false;
            this.layout();
            this.ready ??= initPlane(this.env, this.plane, this.root);
            await this.ready;
            if (this.disposed || generation !== this.generation) return;
            await loadShapesJSON(this.env, theorem.start.drawing);
            if (this.disposed || generation !== this.generation) return;
            const title = document.createElement("h2"), explanation = document.createElement("p"), formula = document.createElement("pre");
            title.textContent = theorem.name; explanation.textContent = theorem.description ?? ""; formula.textContent = theorem.start.claim.formula;
            formula.style.whiteSpace = "pre-wrap";
            this.description.replaceChildren(title, ...(theorem.description ? [explanation] : []), formula);
            // ラベル自体の編集イベントを通さず、下のcanvasで図形を選択する。
            for (const label of this.plane.canvas_block.div.querySelectorAll<HTMLElement>(".tex_div, .selectable_tex")) label.style.pointerEvents = "none";
            this.layout();
        });
        this.loadQueue = action;
        return action;
    }

    /**
     * @brief 選択・対応・照合結果・エラーを説明とボタンへ反映する。
     */
    update(): void {
        if (!this.controller) return;
        this.applyButton.disabled = !this.controller.canApply;
        const pending = this.controller.pendingTheoremTarget;
        this.status.textContent = this.controller.errorMessage ?? this.controller.matchingMessage ?? (pending ? `定理側 [${pending.id}] を選択中です。作図側をクリックしてください。` : "定理側の対象を選んでください。対応の指定後、「対応を探索」を押してください。");
        this.pairs.replaceChildren(...this.controller.correspondences.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param pair 定理側と作図側の図形の対応。
             * @return 各要素を対応する値へ変換した結果。
             */
            pair => {
            const item = document.createElement("li");
            item.className = "icon-correspondence";
            item.append(`${pair.kind === "point" ? "点" : pair.kind === "angle" ? "角度" : "寸法記号"}: 定理 [${pair.theoremId}] → 作図 [${pair.drawingId}] `,
                this.button("解除",
                    /**
                     * @brief 指定した定理要素の対応を外し、照合結果と表示を更新する。
                     * @return 指定した定理要素の対応を外し、照合結果と表示を更新した結果。
                     */
                    () => this.controller?.removeCorrespondence(pair.theoremId), 41, "この一組の対応を削除する"));
            return item;
        }));
    }

    /**
     * @brief 回転ドラッグの状態とポインター捕捉を解除する。
     */
    private cancelDrag(): void {
        const drag = this.drag;
        this.drag = undefined;
        if (drag && this.root.div.hasPointerCapture(drag.id)) this.root.div.releasePointerCapture(drag.id);
    }
    /**
     * @brief サイズ変更の状態とポインター捕捉を解除する。
     */
    private cancelResize(): void {
        const resizing = this.resizing;
        this.resizing = undefined;
        if (resizing && this.resizeHandle.hasPointerCapture(resizing.id)) this.resizeHandle.releasePointerCapture(resizing.id);
    }
    /**
     * @brief 対象を画面から非表示にする。
     */
    hide(): void { this.generation++; this.cancelDrag(); this.cancelResize(); this.host.hidden = true; }
    /**
     * @brief 入力イベントと画面を取り除き、初期化完了後も含めてプレビューEnvを終了する。
     */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true; this.hide(); this.events.abort();
        if (this.ready) void this.ready.then(
            /**
             * @brief 再生・音声・イベント・補助画面を終了し、DOMと共有環境一覧からこの作図を外す。
             */
            () => this.env.dispose(),
            /**
             * @brief 再生・音声・イベント・補助画面を終了し、DOMと共有環境一覧からこの作図を外す。
             */
            () => this.env.dispose());
        else this.env.dispose();
        this.host.remove();
    }
}
