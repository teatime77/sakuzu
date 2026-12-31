/**
 * @file src/ts/ui/workspace_dom.ts
 * @brief 作図画面のメニュー・領域・表示設定とCanvasを生成する。
 */
import type { Env } from "../core/env";
import { setUrlOriginParams, urlParams } from "@i18n";
import { makeToolButtons } from "../interaction/tool_context";

/**
 * @brief トグル状態のアイコンボタンと内部チェックボックスの組を生成する。
 * @param label ボタンのツールチップおよびアクセシブル名。
 * @param iconUrl アイコン画像のパス。
 * @param onChange 状態変化時の処理。
 * @return アイコンボタン要素と内部チェックボックス要素の組。
 */
function makeToggleIconItem(
    label: string,
    iconUrl: string,
    onChange?: () => void
): { readonly button: HTMLButtonElement; readonly input: HTMLInputElement } {
    const input = document.createElement("input");
    input.type = "checkbox";

    const button = makeButton({
        className: "plane-icon-button",
        iconUrl,
        label,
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
    readonly label?: string;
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
    if (options.label !== undefined) {
        button.title = options.label;
        button.setAttribute("aria-label", options.label);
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
     * @brief 字幕の言語設定ダイアログを開くボタン。
     */
    subtitle_language_button: HTMLButtonElement;
    /**
     * @brief 音声の言語設定ダイアログを開くボタン。
     */
    voice_language_button: HTMLButtonElement;

    /**
     * @brief 作図画面を構成する領域と表示設定を初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(readonly env: Env) {
        env.plane = this;

        setUrlOriginParams();
        this.editMode = (urlParams.get("mode") == "edit");

        const tool_buttons = makeToolButtons(env);

        const axisItem = makeToggleIconItem("Axis", "./plane/images/axis.png", () => {
            env.view!.dirty = true;
        });
        this.show_axis = axisItem.input;

        const gridItem = makeToggleIconItem("Grid", "./plane/images/grid.png", () => {
            env.view!.dirty = true;
        });
        this.show_grid = gridItem.input;

        const snapItem = makeToggleIconItem("Snap to Grid", "./plane/images/snap_to_grid.png");
        this.snap_to_grid = snapItem.input;

        this.hamburger_button = makeButton({
            id: env.domId("hamburger-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/hamburger.png",
            label: "メニュー",
        });
        this.hamburger_button.setAttribute("aria-haspopup", "menu");
        this.hamburger_button.setAttribute("aria-expanded", "false");

        this.theorem_start_button = makeButton({
            id: env.domId("theorem-start-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/theorem_start.png",
            label: "定理開始",
        });

        this.theorem_finish_button = makeButton({
            id: env.domId("theorem-finish-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/theorem_finish.png",
            label: "定理完了",
        });

        this.theorem_list_button = makeButton({
            id: env.domId("theorem-list-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/theorem_list.png",
            label: "定理一覧",
        });

        const undoBtn = makeButton({
            className: "plane-icon-button",
            iconUrl: "./plane/images/undo.png",
            label: "Undo",
            onClick: async () => {
                await env.view!.undo();
            },
        });

        const redoBtn = makeButton({
            className: "plane-icon-button",
            iconUrl: "./plane/images/redo.png",
            label: "Redo",
            onClick: async () => {
                await env.view!.redo();
            },
        });

        this.play_button = makeButton({
            id: env.domId("play-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/play.png",
            label: "Play",
        });

        this.stop_button = makeButton({
            id: env.domId("stop-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/stop.png",
            label: "Stop",
        });

        this.fast_forward_button = makeButton({
            id: env.domId("fast-forward-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/fast_forward.png",
            label: "Fast Forward",
        });

        this.drawing_list_button = makeButton({
            id: env.domId("drawing-list-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/drawing_list.png",
            label: "作図一覧",
        });

        this.open_drawing_button = makeButton({
            id: env.domId("open-drawing-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/open_drawing.png",
            label: "作図を開く",
        });

        this.save_drawing_button = makeButton({
            id: env.domId("save-drawing-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/save_drawing.png",
            label: "作図を保存",
        });

        this.subtitle_language_button = makeButton({
            id: env.domId("subtitle-language-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/subtitle.png",
            label: "字幕の言語",
        });
        this.subtitle_language_button.setAttribute("aria-haspopup", "dialog");

        this.voice_language_button = makeButton({
            id: env.domId("voice-language-button"),
            className: "plane-icon-button",
            iconUrl: "./plane/images/volume.png",
            label: "音声の言語",
        });
        this.voice_language_button.setAttribute("aria-haspopup", "dialog");

        this.hamburger_menu = document.createElement("div");
        this.hamburger_menu.id = env.domId("hamburger-menu");
        this.hamburger_menu.className = "plane-hamburger-menu";
        this.hamburger_menu.setAttribute("role", "menu");
        this.hamburger_menu.hidden = true;
        this.hamburger_menu.append(
            this.drawing_list_button,
            this.open_drawing_button,
            this.save_drawing_button,
            axisItem.button,
            gridItem.button,
            snapItem.button,
            this.subtitle_language_button,
            this.voice_language_button
        );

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
            this.theorem_start_button,
            this.theorem_finish_button,
            this.theorem_list_button,
            undoBtn,
            redoBtn,
            this.play_button,
            this.stop_button,
            this.fast_forward_button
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
