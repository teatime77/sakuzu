/**
 * @file src/ts/ui/workspace_dom.ts
 * @brief 作図画面のメニュー・領域・表示設定・トースト通知とCanvasを生成する。
 */
import type { Env } from "../core/env";
import { LineKind } from "../core/enums";
import { onLanguageChange, PlayMode, setI18nText, setI18nTitle, setUrlOriginParams, t, urlParams } from "@i18n";
import { makeToolButtons } from "../interaction/tool_context";

/**
 * @brief メニュー内の視覚的な区切り要素を生成する。
 * @param className 区切り線へ付与するCSSクラス名。
 * @return 生成した区切り要素。
 */
function makeSeparator(className: string): HTMLDivElement {
    const sep = document.createElement("div");
    sep.className = className;
    sep.setAttribute("role", "separator");
    return sep;
}

/**
 * @brief トグル状態のアイコンボタンと内部チェックボックスの組を生成する。
 * @param labelKey ボタンのツールチップおよびアクセシブル名の翻訳キー。
 * @param iconUrl アイコン画像のパス。
 * @param onChange 状態変化時の処理。
 * @return アイコンボタン要素と内部チェックボックス要素の組。
 */
function makeToggleIconItem(
    labelKey: string,
    iconUrl: string,
    onChange?: () => void
): { readonly button: HTMLButtonElement; readonly input: HTMLInputElement } {
    const input = document.createElement("input");
    input.type = "checkbox";

    const button = makeButton({
        className: "plane-menu-item",
        iconUrl,
        labelKey,
        showLabelText: true,
    });
    button.setAttribute("aria-pressed", "false");

    /**
     * @brief 内部チェックボックスの状態をボタンの選択表示へ反映する。
     */
    const syncState = (): void => {
        button.setAttribute("aria-pressed", String(input.checked));
        button.classList.toggle("is-active", input.checked);
    };

    input.addEventListener("change", () => {
        syncState();
        if (onChange !== undefined) {
            onChange();
        }
    });

    button.addEventListener("click", () => {
        input.checked = !input.checked;
        syncState();
        if (onChange !== undefined) {
            onChange();
        }
    });

    return { button, input };
}

/**
 * @brief テキストまたは画像付きのボタン要素を生成する。
 * @param options ボタン設定。
 * @return 生成したボタン要素。
 */
function makeButton(options: {
    readonly id?: string;
    readonly text?: string;
    readonly iconUrl?: string;
    readonly labelKey?: string;
    readonly showLabelText?: boolean;
    readonly className?: string;
    readonly onClick?: () => void | Promise<void>;
}): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    if (options.id !== undefined) {
        button.id = options.id;
    }
    if (options.className !== undefined) {
        button.className = options.className;
    }
    if (options.labelKey !== undefined) {
        setI18nTitle(button, options.labelKey);
    }
    if (options.text !== undefined) {
        button.textContent = options.text;
    }
    if (options.iconUrl !== undefined) {
        const img = document.createElement("img");
        img.src = options.iconUrl;
        img.alt = "";
        button.append(img);
    }
    if (options.showLabelText && options.labelKey !== undefined) {
        const span = document.createElement("span");
        span.className = "plane-menu-item-label";
        setI18nText(span, options.labelKey);
        button.append(span);
    }
    if (options.onClick !== undefined) {
        button.addEventListener("click", () => {
            void options.onClick!();
        });
    }
    return button;
}

/**
 * @brief 作図画面を構成する領域と表示設定を表す。
 */
export class WorkspaceDom {
    /**
     * @brief メニューを置く領域。
     */
    menu_block: HTMLDivElement;
    /**
     * @brief 作図ツールを置く領域。
     */
    tool_block: HTMLDivElement;
    /**
     * @brief Canvasを置く領域。
     */
    canvas_block: HTMLDivElement;
    /**
     * @brief 図形の履歴を置く領域。
     */
    shapes_block: HTMLDivElement;
    /**
     * @brief 字幕を表示する部品。
     */
    narration_box: HTMLDivElement;
    /**
     * @brief 画面下部に短時間の操作ヒントを表示するトースト要素。
     */
    toast_box: HTMLDivElement;
    /**
     * @brief 編集操作を許すモード。
     */
    editMode: boolean;
    /**
     * @brief 座標軸の表示指定。
     */
    show_axis!: HTMLInputElement;
    /**
     * @brief 格子の表示指定。
     */
    show_grid!: HTMLInputElement;
    /**
     * @brief 格子位置へ吸着させる指定。
     */
    snap_to_grid!: HTMLInputElement;
    /**
     * @brief ハンバーガーメニューを開閉するボタン。
     */
    hamburger_button: HTMLButtonElement;
    /**
     * @brief ハンバーガーボタン押下時に表示するアイコンメニュー領域。
     */
    hamburger_menu: HTMLDivElement;
    /**
     * @brief 定理の前提となる図形の状態を記録するボタン。
     */
    theorem_start_button: HTMLButtonElement;
    /**
     * @brief 定理の主張となる図形の指定を開始するボタン。
     */
    theorem_finish_button: HTMLButtonElement;
    /**
     * @brief 保存済みの作図一覧を表示するボタン。
     */
    drawing_list_button: HTMLButtonElement;
    /**
     * @brief 定理一覧を表示するボタン。
     */
    theorem_list_button: HTMLButtonElement;
    /**
     * @brief ローカルの作図JSONを開くボタン。
     */
    open_drawing_button: HTMLButtonElement;
    /**
     * @brief 現在の作図を名前付きで保存するボタン。
     */
    save_drawing_button: HTMLButtonElement;
    /**
     * @brief 操作履歴を通常再生するボタン。
     */
    play_button: HTMLButtonElement;
    /**
     * @brief 操作履歴の再生を停止するボタン。
     */
    stop_button: HTMLButtonElement;
    /**
     * @brief 操作履歴を早送り再生するボタン。
     */
    fast_forward_button: HTMLButtonElement;
    /**
     * @brief 表示言語と音声言語を一括切替するダイアログを開くボタン。
     */
    language_button: HTMLButtonElement;
    /**
     * @brief チュートリアルペインを開閉するボタン。
     */
    tutorial_button: HTMLButtonElement;
    /**
     * @brief 選択中の線の種別（線分・直線・半直線）を切り替える小型バー。
     */
    line_kind_bar: HTMLDivElement;
    /**
     * @brief 線種切替ボタンとLineKind値の組一覧。
     */
    private readonly lineKindButtons: { readonly kind: number; readonly button: HTMLButtonElement }[] = [];
    /**
     * @brief 線種変更時に呼び出す現在のハンドラー。
     */
    private onLineKindPick: ((kind: number) => void) | undefined;
    /**
     * @brief トースト自動消去タイマーの識別子。
     */
    private toastTimer: number | undefined;
    /**
     * @brief 現在表示中トーストの翻訳キー。
     */
    private activeToastKey: string | undefined;
    /**
     * @brief 現在表示中トーストの置換パラメーター。
     */
    private activeToastParams: Record<string, string | number> | undefined;

    /**
     * @brief 作図画面を構成する領域と表示設定を初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(readonly env: Env) {
        env.plane = this;

        setUrlOriginParams();
        this.editMode = (urlParams.get("mode") == "edit");

        const tool_buttons = makeToolButtons(env);

        const axisItem = makeToggleIconItem("toolbar.axis", "./plane/images/axis.png", () => {
            env.view!.dirty = true;
        });
        this.show_axis = axisItem.input;

        const gridItem = makeToggleIconItem("toolbar.grid", "./plane/images/grid.png", () => {
            env.view!.dirty = true;
        });
        this.show_grid = gridItem.input;

        const snapItem = makeToggleIconItem("toolbar.snapToGrid", "./plane/images/snap_to_grid.png");
        this.snap_to_grid = snapItem.input;

        this.hamburger_button = makeButton({
            id: env.domId("hamburger-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/hamburger.png",
            labelKey: "toolbar.menu",
        });
        this.hamburger_button.setAttribute("aria-haspopup", "menu");
        this.hamburger_button.setAttribute("aria-expanded", "false");

        this.theorem_start_button = makeButton({
            id: env.domId("theorem-start-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/theorem_start.png",
            labelKey: "toolbar.theoremStart",
        });

        this.theorem_finish_button = makeButton({
            id: env.domId("theorem-finish-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/theorem_finish.png",
            labelKey: "toolbar.theoremFinish",
        });

        this.theorem_list_button = makeButton({
            id: env.domId("theorem-list-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/theorem_list.png",
            labelKey: "toolbar.theoremList",
        });

        const undoBtn = makeButton({
            className: "plane-icon-button",
            iconUrl: "./plane/images/undo.png",
            labelKey: "toolbar.undo",
            onClick: async () => {
                await env.view!.undo();
            },
        });

        const redoBtn = makeButton({
            className: "plane-icon-button",
            iconUrl: "./plane/images/redo.png",
            labelKey: "toolbar.redo",
            onClick: async () => {
                await env.view!.redo();
            },
        });

        this.play_button = makeButton({
            id: env.domId("play-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/play.png",
            labelKey: "toolbar.play",
        });

        this.stop_button = makeButton({
            id: env.domId("stop-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/stop.png",
            labelKey: "toolbar.stop",
        });

        this.fast_forward_button = makeButton({
            id: env.domId("fast-forward-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/fast_forward.png",
            labelKey: "toolbar.fastForward",
        });

        this.drawing_list_button = makeButton({
            id: env.domId("drawing-list-button"),
            className: "plane-menu-item",
            iconUrl: "./plane/images/drawing_list.png",
            labelKey: "toolbar.drawingList",
            showLabelText: true,
        });

        this.open_drawing_button = makeButton({
            id: env.domId("open-drawing-button"),
            className: "plane-menu-item",
            iconUrl: "./plane/images/open_drawing.png",
            labelKey: "toolbar.openDrawing",
            showLabelText: true,
        });

        this.save_drawing_button = makeButton({
            id: env.domId("save-drawing-button"),
            className: "plane-menu-item",
            iconUrl: "./plane/images/save_drawing.png",
            labelKey: "toolbar.saveDrawing",
            showLabelText: true,
        });

        this.language_button = makeButton({
            id: env.domId("language-button"),
            className: "plane-menu-item",
            iconUrl: "./plane/images/language.png",
            labelKey: "toolbar.language",
            showLabelText: true,
        });
        this.language_button.setAttribute("aria-haspopup", "dialog");

        this.tutorial_button = makeButton({
            id: env.domId("tutorial-button"),
            className: "plane-menu-item",
            iconUrl: "./plane/images/tutorial.png",
            labelKey: "toolbar.tutorial",
            showLabelText: true,
        });
        this.tutorial_button.setAttribute("aria-pressed", "false");

        this.hamburger_menu = document.createElement("div");
        this.hamburger_menu.id = env.domId("hamburger-menu");
        this.hamburger_menu.className = "plane-hamburger-menu";
        this.hamburger_menu.setAttribute("role", "menu");
        this.hamburger_menu.hidden = true;
        this.hamburger_menu.append(
            this.drawing_list_button,
            this.open_drawing_button,
            this.save_drawing_button,
            makeSeparator("plane-hamburger-sep"),
            axisItem.button,
            gridItem.button,
            snapItem.button,
            makeSeparator("plane-hamburger-sep"),
            this.language_button,
            this.tutorial_button
        );

        this.line_kind_bar = document.createElement("div");
        this.line_kind_bar.className = "plane-line-kind-bar";
        this.line_kind_bar.hidden = true;
        const lineKindSpecs: readonly [number, string, string][] = [
            [LineKind.line_segment, "line_segment.png", "lineKind.line_segment"],
            [LineKind.line, "line.png", "lineKind.line"],
            [LineKind.ray, "half_line_1.png", "lineKind.ray"],
            [LineKind.ray_reverse, "half_line_2.png", "lineKind.ray_reverse"],
        ];
        this.line_kind_bar.append(makeSeparator("plane-menu-sep"));
        for (const [kind, iconFile, labelKey] of lineKindSpecs) {
            const btn = makeButton({
                className: "plane-icon-button",
                iconUrl: `./plane/images/${iconFile}`,
                labelKey,
                onClick: () => {
                    if (this.onLineKindPick !== undefined) {
                        this.onLineKindPick(kind);
                        this.updateLineKindButtons(kind);
                    }
                },
            });
            this.lineKindButtons.push({ kind, button: btn });
            this.line_kind_bar.append(btn);
        }

        const hamburgerAnchor = document.createElement("div");
        hamburgerAnchor.className = "plane-hamburger-anchor";
        hamburgerAnchor.append(this.hamburger_button, this.hamburger_menu);

        const signal = env.lifetime.signal;
        this.hamburger_button.addEventListener("click", (event) => {
            event.stopPropagation();
            this.setHamburgerMenuOpen(this.hamburger_menu.hidden);
        }, { signal });

        document.addEventListener("click", (event) => {
            if (this.hamburger_menu.hidden) {
                return;
            }
            const target = event.target as Node | null;
            if (typeof hamburgerAnchor.contains === "function" && target !== null && hamburgerAnchor.contains(target)) {
                return;
            }
            this.setHamburgerMenuOpen(false);
        }, { signal });

        document.addEventListener("keydown", (event) => {
            if (!this.hamburger_menu.hidden && event.key === "Escape") {
                this.setHamburgerMenuOpen(false);
            }
        }, { signal });

        this.menu_block = document.createElement("div");
        this.menu_block.className = "plane-menu-bar";
        this.menu_block.append(
            hamburgerAnchor,
            makeSeparator("plane-menu-sep"),
            this.theorem_start_button,
            this.theorem_finish_button,
            this.theorem_list_button,
            makeSeparator("plane-menu-sep"),
            undoBtn,
            redoBtn,
            makeSeparator("plane-menu-sep"),
            this.play_button,
            this.stop_button,
            this.fast_forward_button,
            this.line_kind_bar
        );

        this.tool_block = document.createElement("div");
        this.tool_block.id = env.domId("tool-block");
        this.tool_block.className = "plane-tool-grid";
        this.tool_block.append(...tool_buttons);

        this.canvas_block = document.createElement("div");
        this.canvas_block.className = "plane-canvas-box";

        this.shapes_block = document.createElement("div");
        this.shapes_block.id = env.domId("shapes-block");
        this.shapes_block.className = "plane-shapes-list";

        this.narration_box = document.createElement("div");
        this.narration_box.id = env.domId("narration-box");
        this.narration_box.className = "plane-narration";

        this.toast_box = document.createElement("div");
        this.toast_box.id = env.domId("toast-box");
        this.toast_box.className = "plane-toast";
        this.toast_box.setAttribute("role", "status");
        this.toast_box.setAttribute("aria-live", "polite");
        this.toast_box.hidden = true;

        onLanguageChange(() => {
            if (!this.toast_box.hidden && this.activeToastKey !== undefined) {
                this.toast_box.textContent = t(this.activeToastKey, this.activeToastParams);
            }
        }, signal);

        signal.addEventListener("abort", () => {
            if (this.toastTimer !== undefined) {
                clearTimeout(this.toastTimer);
                this.toastTimer = undefined;
            }
        }, { once: true });
    }

    /**
     * @brief 画面下部に翻訳キーで指定したトースト通知を表示する。
     * @param key 表示するメッセージの翻訳キー。
     * @param params テンプレート置換パラメーター。
     * @param durationMs 自動消去までの時間（ミリ秒）。
     */
    showToastKey(key: string, params?: Record<string, string | number>, durationMs: number = 3000): void {
        this.activeToastKey = key;
        this.activeToastParams = params;
        this.showToast(t(key, params), durationMs, true);
    }

    /**
     * @brief 画面下部に任意の文字列でトースト通知を表示する。
     * @param message 表示するテキスト。
     * @param durationMs 自動消去までの時間（ミリ秒）。
     * @param keepKey 翻訳キー情報を維持する場合はtrue。
     */
    showToast(message: string, durationMs: number = 3000, keepKey: boolean = false): void {
        if (!keepKey) {
            this.activeToastKey = undefined;
            this.activeToastParams = undefined;
        }
        this.toast_box.textContent = message;
        this.toast_box.hidden = false;
        this.toast_box.classList.add("is-visible");
        if (this.toastTimer !== undefined) {
            clearTimeout(this.toastTimer);
        }
        this.toastTimer = window.setTimeout(() => {
            this.toast_box.classList.remove("is-visible");
            this.toast_box.hidden = true;
            this.toastTimer = undefined;
        }, durationMs);
    }

    /**
     * @brief 線種切替ボタン群の選択表示を更新する。
     * @param activeKind 選択中のLineKind値。
     */
    private updateLineKindButtons(activeKind: number): void {
        for (const item of this.lineKindButtons) {
            const active = item.kind === activeKind;
            item.button.classList.toggle("is-active", active);
            item.button.setAttribute("aria-pressed", String(active));
        }
    }

    /**
     * @brief 選択中の線に対する線種切替バーの表示とコールバックを更新する。
     * @param currentKind 現在のLineKind値。未選択時はundefinedでバーを隠す。
     * @param onPick 線種ボタン押下時のコールバック。
     */
    setSelectedLineKind(currentKind: number | undefined, onPick?: (kind: number) => void): void {
        if (currentKind === undefined || onPick === undefined) {
            this.onLineKindPick = undefined;
            this.line_kind_bar.hidden = true;
            return;
        }
        this.onLineKindPick = onPick;
        this.updateLineKindButtons(currentKind);
        this.line_kind_bar.hidden = false;
    }

    /**
     * @brief 定理開始の記録中表示を切り替える。
     * @param active 定理開始が記録済みの場合はtrue。
     */
    setTheoremStartActive(active: boolean): void {
        this.theorem_start_button.classList.toggle("is-active", active);
        this.theorem_start_button.setAttribute("aria-pressed", String(active));
    }

    /**
     * @brief 定理完了（主張選択中）のハイライト表示を切り替える。
     * @param active 主張選択モード中の場合はtrue。
     */
    setTheoremFinishActive(active: boolean): void {
        this.theorem_finish_button.classList.toggle("is-active", active);
        this.theorem_finish_button.setAttribute("aria-pressed", String(active));
    }

    /**
     * @brief 再生モードに応じて再生系ボタンの有効状態と強調表示を同期する。
     * @param mode 現在の再生モード。
     */
    syncPlaybackState(mode: PlayMode): void {
        const playing = mode !== PlayMode.stop;
        this.play_button.disabled = playing;
        this.play_button.classList.toggle("is-active", mode === PlayMode.normal);
        this.fast_forward_button.classList.toggle("is-active", mode === PlayMode.fastForward);
        this.stop_button.classList.toggle("is-active", playing);
    }

    /**
     * @brief ハンバーガーメニューの開閉状態を切り替える。
     * @param open メニューを開く場合はtrue、閉じる場合はfalse。
     */
    setHamburgerMenuOpen(open: boolean): void {
        this.hamburger_menu.hidden = !open;
        this.hamburger_button.setAttribute("aria-expanded", String(open));
        this.hamburger_button.classList.toggle("is-active", open);
    }

    /**
     * @brief ツールバー上の選択状態表示を更新する。
     * @param toolName 選択中のツール名。
     */
    setActiveTool(toolName: string): void {
        for (const child of Array.from(this.tool_block.children)) {
            const el = child as HTMLElement;
            const active = el.dataset?.toolName === toolName;
            el.setAttribute("aria-pressed", String(active));
            el.classList.toggle("is-active", active);
        }
    }

    /**
     * @brief 作図画面の文字表示領域を空にする。
     */
    clearPlane(): void {
        this.narration_box.textContent = "";
    }
}

console.log("Loaded: plane-ui");

/**
 * @brief 指定領域へ作図用Canvasを生成して接続する。
 * @param env 状態と表示を所有する作図環境。
 * @param div 表示先のdiv要素。
 * @return 取得・生成したDOM要素。
 */
export function makeCanvas(env: Env, div: HTMLElement): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.id = env.domId("main-canvas");
    canvas.style.width = "100%";
    canvas.style.height = "100%";

    div.append(canvas);

    return canvas;
}
