/**
 * @file plane/ts/ui/plane_ui.ts
 * @brief 作図画面のメニュー・領域・表示設定とCanvasを生成する。
 */
import type { Env } from "../core/env";
import { setUrlOriginParams, urlBase, urlParams } from "@i18n";
import { saveJson } from "../interaction/operation";
import { makeToolButtons } from "../interaction/tool_context";

/**
 * @brief チェックボックスとラベルを束ねたDOM要素を生成する。
 * @param text 表示テキスト。
 * @param onChange 変更時の処理。
 * @return ラベル要素とチェックボックス要素の組。
 */
function makeCheckboxItem(
    text: string,
    onChange?: () => void
): { readonly label: HTMLLabelElement; readonly input: HTMLInputElement } {
    const label = document.createElement("label");
    label.className = "plane-checkbox";
    const input = document.createElement("input");
    input.type = "checkbox";
    if (onChange !== undefined) {
        input.addEventListener("change", onChange);
    }
    const span = document.createElement("span");
    span.textContent = text;
    label.append(input, span);
    return { label, input };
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
export class Plane {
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
     * @brief 作図画面を構成する領域と表示設定を初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(readonly env: Env) {
        env.plane = this;

        setUrlOriginParams();
        this.editMode = (urlParams.get("mode") == "edit");

        const tool_buttons = makeToolButtons(env);

        const axisItem = makeCheckboxItem("Axis", () => {
            env.view!.dirty = true;
        });
        this.show_axis = axisItem.input;

        const gridItem = makeCheckboxItem("Grid", () => {
            env.view!.dirty = true;
        });
        this.show_grid = gridItem.input;

        const snapItem = makeCheckboxItem("Snap to Grid");
        this.snap_to_grid = snapItem.input;

        const save_anchor = document.createElement("a");
        save_anchor.style.display = "none";

        this.theorem_start_button = makeButton({
            id: env.domId("theorem-start-button"),
            text: "定理開始",
        });

        this.theorem_finish_button = makeButton({
            id: env.domId("theorem-finish-button"),
            text: "定理完了",
        });

        this.drawing_list_button = makeButton({
            id: env.domId("drawing-list-button"),
            text: "作図一覧",
        });

        this.theorem_list_button = makeButton({
            id: env.domId("theorem-list-button"),
            text: "定理一覧",
        });

        const undoBtn = makeButton({
            className: "plane-icon-button",
            iconUrl: `${urlBase}/../plane/images/undo.png`,
            onClick: async () => {
                await env.view!.undo();
            },
        });

        const redoBtn = makeButton({
            className: "plane-icon-button",
            iconUrl: `${urlBase}/../plane/images/redo.png`,
            onClick: async () => {
                await env.view!.redo();
            },
        });

        const saveBtn = makeButton({
            text: "Save",
            onClick: () => {
                saveJson(env, save_anchor);
            },
        });

        this.menu_block = document.createElement("div");
        this.menu_block.className = "plane-menu-bar";
        this.menu_block.append(
            axisItem.label,
            gridItem.label,
            snapItem.label,
            undoBtn,
            redoBtn,
            saveBtn,
            save_anchor,
            this.theorem_start_button,
            this.theorem_finish_button,
            this.drawing_list_button,
            this.theorem_list_button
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
