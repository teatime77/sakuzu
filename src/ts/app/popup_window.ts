/**
 * @file src/ts/app/popup_window.ts
 * @brief ドラッグ移動・左上リサイズ・閉じる操作を備えたポップアップウインドウを提供する。
 */
import { setI18nTitle } from "@i18n";

/**
 * @brief ポップアップウインドウの生成オプションを表す。
 */
export interface PopupWindowOptions {
    /**
     * @brief タイトルバーに表示する文字列。
     */
    title: string;
    /**
     * @brief 初期幅。単位はpx。
     */
    width?: number;
    /**
     * @brief 初期高さ。単位はpx。
     */
    height?: number;
    /**
     * @brief 最小幅。単位はpx。
     */
    minWidth?: number;
    /**
     * @brief 最小高さ。単位はpx。
     */
    minHeight?: number;
    /**
     * @brief 初期の左端位置。単位はpx。
     */
    left?: number;
    /**
     * @brief 初期の上端位置。単位はpx。
     */
    top?: number;
    /**
     * @brief リサイズ時に呼び出すコールバック。
     */
    onResize?: () => void;
    /**
     * @brief ウインドウを閉じたときに呼び出すコールバック。
     */
    onClose?: () => void;
}

/**
 * @brief ドラッグ移動・左上リサイズ・閉じるボタン・Escキー閉じを備えたポップアップウインドウを表す。
 */
export class PopupWindow {
    /**
     * @brief ウインドウ全体のルート要素。
     */
    readonly element: HTMLDivElement;
    /**
     * @brief コンテンツを配置する本体領域。
     */
    readonly content: HTMLDivElement;
    /**
     * @brief タイトルバー要素。
     */
    private readonly titleBar: HTMLDivElement;
    /**
     * @brief 左上のリサイズつまみ要素。
     */
    private readonly resizeHandle: HTMLDivElement;
    /**
     * @brief 最小幅。単位はpx。
     */
    private readonly minWidth: number;
    /**
     * @brief 最小高さ。単位はpx。
     */
    private readonly minHeight: number;
    /**
     * @brief リサイズ時の通知先。
     */
    private readonly onResize?: () => void;
    /**
     * @brief 閉じたときの通知先。
     */
    private readonly onClose?: () => void;
    /**
     * @brief イベントリスナーをまとめて解除する中止コントローラー。
     */
    private readonly lifetime = new AbortController();
    /**
     * @brief すでに閉じたかどうか。
     */
    private closed = false;
    /**
     * @brief 現在の左端位置。単位はpx。
     */
    private left: number;
    /**
     * @brief 現在の上端位置。単位はpx。
     */
    private top: number;
    /**
     * @brief 現在の幅。単位はpx。
     */
    private width: number;
    /**
     * @brief 現在の高さ。単位はpx。
     */
    private height: number;

    /**
     * @brief ポップアップウインドウを生成して画面へ表示する。
     * @param options タイトル・初期サイズ・位置・コールバックの指定。
     */
    constructor(options: PopupWindowOptions) {
        this.minWidth = options.minWidth ?? 240;
        this.minHeight = options.minHeight ?? 180;
        this.width = Math.max(this.minWidth, options.width ?? 640);
        this.height = Math.max(this.minHeight, options.height ?? 420);
        this.left = options.left ?? Math.max(24, Math.round((window.innerWidth - this.width) / 2));
        this.top = options.top ?? Math.max(24, Math.round((window.innerHeight - this.height) / 2));
        this.onResize = options.onResize;
        this.onClose = options.onClose;

        this.element = document.createElement("div");
        this.element.className = "popup-window";

        this.resizeHandle = document.createElement("div");
        this.resizeHandle.className = "popup-window-resize-handle";
        setI18nTitle(this.resizeHandle, "popup.resizeTooltip");

        this.titleBar = document.createElement("div");
        this.titleBar.className = "popup-window-title-bar";

        const titleSpan = document.createElement("span");
        titleSpan.className = "popup-window-title";
        titleSpan.textContent = options.title;

        const closeButton = document.createElement("button");
        closeButton.type = "button";
        closeButton.className = "popup-window-close";
        closeButton.textContent = "×";
        setI18nTitle(closeButton, "common.close");

        closeButton.addEventListener("pointerdown",
            /**
             * @brief 閉じるボタン押下時にタイトルバーのドラッグ開始を抑止する。
             * @param ev ブラウザーから届いたポインターイベント。
             */
            (ev: PointerEvent) => {
                ev.stopPropagation();
            }, { signal: this.lifetime.signal });

        closeButton.addEventListener("click",
            /**
             * @brief 閉じるボタンのクリックでウインドウを閉じる。
             */
            () => {
                this.close();
            }, { signal: this.lifetime.signal });

        this.titleBar.append(titleSpan, closeButton);

        this.content = document.createElement("div");
        this.content.className = "popup-window-content";

        this.element.append(this.resizeHandle, this.titleBar, this.content);
        this.applyBounds();
        this.attachDragMove();
        this.attachTopLeftResize();
        this.attachEscapeKey();

        document.body.append(this.element);
    }

    /**
     * @brief ウインドウを閉じてDOMとイベントリスナーを破棄する。
     */
    close(): void {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.lifetime.abort();
        this.element.remove();
        if (this.onClose !== undefined) {
            this.onClose();
        }
    }

    /**
     * @brief 現在の位置とサイズをDOMスタイルへ反映する。
     */
    private applyBounds(): void {
        this.element.style.left = `${this.left}px`;
        this.element.style.top = `${this.top}px`;
        this.element.style.width = `${this.width}px`;
        this.element.style.height = `${this.height}px`;
    }

    /**
     * @brief タイトルバーのドラッグによる位置移動イベントを接続する。
     */
    private attachDragMove(): void {
        let dragging = false;
        let startX = 0;
        let startY = 0;
        let startLeft = 0;
        let startTop = 0;

        this.titleBar.addEventListener("pointerdown",
            /**
             * @brief タイトルバーのドラッグ移動を開始する。
             * @param ev ブラウザーから届いたポインターイベント。
             */
            (ev: PointerEvent) => {
                if (ev.button !== 0) {
                    return;
                }
                dragging = true;
                startX = ev.clientX;
                startY = ev.clientY;
                startLeft = this.left;
                startTop = this.top;
                this.titleBar.setPointerCapture(ev.pointerId);
                ev.preventDefault();
            }, { signal: this.lifetime.signal });

        this.titleBar.addEventListener("pointermove",
            /**
             * @brief ドラッグ中のポインター移動に応じてウインドウ位置を更新する。
             * @param ev ブラウザーから届いたポインターイベント。
             */
            (ev: PointerEvent) => {
                if (!dragging) {
                    return;
                }
                const dx = ev.clientX - startX;
                const dy = ev.clientY - startY;
                this.left = startLeft + dx;
                this.top = Math.max(0, startTop + dy);
                this.applyBounds();
            }, { signal: this.lifetime.signal });

        /**
         * @brief タイトルバーのドラッグ移動を終了する。
         * @param ev ブラウザーから届いたポインターイベント。
         */
        const endDrag = (ev: PointerEvent): void => {
            if (!dragging) {
                return;
            }
            dragging = false;
            if (this.titleBar.hasPointerCapture(ev.pointerId)) {
                this.titleBar.releasePointerCapture(ev.pointerId);
            }
        };

        this.titleBar.addEventListener("pointerup", endDrag, { signal: this.lifetime.signal });
        this.titleBar.addEventListener("pointercancel", endDrag, { signal: this.lifetime.signal });
    }

    /**
     * @brief 左上リサイズつまみのドラッグによるサイズ変更イベントを接続する。
     */
    private attachTopLeftResize(): void {
        let resizing = false;
        let startX = 0;
        let startY = 0;
        let startLeft = 0;
        let startTop = 0;
        let startWidth = 0;
        let startHeight = 0;

        this.resizeHandle.addEventListener("pointerdown",
            /**
             * @brief 左上つまみからのリサイズを開始する。
             * @param ev ブラウザーから届いたポインターイベント。
             */
            (ev: PointerEvent) => {
                if (ev.button !== 0) {
                    return;
                }
                resizing = true;
                startX = ev.clientX;
                startY = ev.clientY;
                startLeft = this.left;
                startTop = this.top;
                startWidth = this.width;
                startHeight = this.height;
                this.resizeHandle.setPointerCapture(ev.pointerId);
                ev.stopPropagation();
                ev.preventDefault();
            }, { signal: this.lifetime.signal });

        this.resizeHandle.addEventListener("pointermove",
            /**
             * @brief ドラッグ中のポインター移動に応じて右下を固定したまま左上からリサイズする。
             * @param ev ブラウザーから届いたポインターイベント。
             */
            (ev: PointerEvent) => {
                if (!resizing) {
                    return;
                }
                const dx = ev.clientX - startX;
                const dy = ev.clientY - startY;
                const nextWidth = Math.max(this.minWidth, startWidth - dx);
                const nextHeight = Math.max(this.minHeight, startHeight - dy);
                this.left = startLeft + (startWidth - nextWidth);
                this.top = startTop + (startHeight - nextHeight);
                this.width = nextWidth;
                this.height = nextHeight;
                this.applyBounds();
                if (this.onResize !== undefined) {
                    this.onResize();
                }
            }, { signal: this.lifetime.signal });

        /**
         * @brief リサイズ操作を終了する。
         * @param ev ブラウザーから届いたポインターイベント。
         */
        const endResize = (ev: PointerEvent): void => {
            if (!resizing) {
                return;
            }
            resizing = false;
            if (this.resizeHandle.hasPointerCapture(ev.pointerId)) {
                this.resizeHandle.releasePointerCapture(ev.pointerId);
            }
        };

        this.resizeHandle.addEventListener("pointerup", endResize, { signal: this.lifetime.signal });
        this.resizeHandle.addEventListener("pointercancel", endResize, { signal: this.lifetime.signal });
    }

    /**
     * @brief Escキーでウインドウを閉じるイベントを接続する。
     */
    private attachEscapeKey(): void {
        document.addEventListener("keydown",
            /**
             * @brief Escキー押下時にこのポップアップウインドウを閉じる。
             * @param ev ブラウザーから届いたキーボードイベント。
             */
            (ev: KeyboardEvent) => {
                if (ev.key === "Escape") {
                    ev.preventDefault();
                    ev.stopPropagation();
                    this.close();
                }
            }, { capture: true, signal: this.lifetime.signal });
    }
}
