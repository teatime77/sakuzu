/**
 * @file src/ts/ui/shape_history.ts
 * @brief 生成した図形・記述を履歴ボタンへ対応付け、選択と再生開始位置を接続する。
 */
import type { Env } from "../core/env";
import { onLanguageChange, SakuzuError, assert, t } from "@i18n";
import { ShapeMode } from "../core/enums";
import type { MathEntity } from "../core/entity_base";
import { setPlaybackStartIndex } from "../interaction/playback_context";
import { isPolygon } from "../entities/polygon";
import { TheoremApplication } from "../theorem/theorem_apply";
import { availableTools } from "../interaction/tool_context";

/**
 * @brief 図形・記述に対応する履歴ボタンを生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param shape 操作する作図要素。
 * @param in_shape_history 図形履歴にも追加する場合はtrue。
 * @return 取得・生成したクリックボタン。
 */
export function makeShapeButton(env: Env, shape: MathEntity, in_shape_history: boolean): HTMLButtonElement {
    let shape_img_name: string | undefined;
    let labelKey: string | undefined;

    for (const [, img_name, titleKey, shape_classes] of availableTools()) {
        if (shape_classes.some(
            /**
             * @brief 条件を満たす要素があるか調べるための判定を行う。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.name == shape.constructor.name)) {
            shape_img_name = img_name;
            labelKey = titleKey;
            break;
        }
    }

    if (shape_img_name == undefined) {
        if (shape instanceof TheoremApplication) {
            shape_img_name = "statement";
            labelKey = "history.theoremApplication";
        }
        else if (isPolygon(shape)) {
            shape_img_name = "polygon";
            labelKey = "history.polygon";
        }
        else {
            throw new SakuzuError(`unknown shape class name:[${shape.constructor.name}]`);
        }
    }

    const button = document.createElement("button");
    button.type = "button";
    button.className = "plane-shape-button";

    const indexNumber = env.view !== undefined ? env.view.shapes.indexOf(shape) + 1 : 0;
    const resolvedKey = labelKey ?? "";
    /**
     * @brief 履歴ボタンのツールチップを現在の言語で更新する。
     */
    const updateTooltip = (): void => {
        const name = resolvedKey !== "" ? t(resolvedKey) : shape.constructor.name;
        const label = indexNumber > 0 ? `#${indexNumber} ${name}` : name;
        button.title = label;
        button.setAttribute("aria-label", label);
    };
    updateTooltip();
    onLanguageChange(updateTooltip, env.lifetime.signal);

    const img = document.createElement("img");
    img.src = `./plane/images/${shape_img_name}.png`;
    img.alt = "";
    button.append(img);

    button.addEventListener("click", () => {
        if (in_shape_history) {
            setPlaybackStartIndex(env, shape);
        }
        env.view!.resetMode();
        shape.setMode(ShapeMode.target);
    });

    return button;
}

/**
 * @brief 所属画面の図形履歴へボタンを追加する。
 * @param env 状態と表示を所有する作図環境。
 * @param shape 操作する作図要素。
 */
export function addToShapeHistory(env: Env, shape: MathEntity): void {
    const button = makeShapeButton(env, shape, true);
    env.plane!.shapes_block.append(button);
    assert(env.plane!.shapes_block.children.length == env.view!.shapes.length);
}

/**
 * @brief 退避した履歴部品を一覧へ戻す。
 * @param env 状態と表示を所有する作図環境。
 * @param ui 対象のUI部品。
 */
export function pushShapeList(env: Env, ui: HTMLElement): void {
    env.plane!.shapes_block.append(ui);
}

/**
 * @brief 図形履歴の末尾の部品を取り外す。
 * @param env 状態と表示を所有する作図環境。
 * @return 取り外したDOM要素。
 */
export function popShapeList(env: Env): HTMLElement | undefined {
    const block = env.plane!.shapes_block;
    const last = block.children[block.children.length - 1] as HTMLElement | undefined;
    if (last !== undefined) {
        block.removeChild(last);
    }
    return last;
}

/**
 * @brief 図形履歴の部品一覧を空にする。
 * @param env 状態と表示を所有する作図環境。
 */
export function clearShapeList(env: Env): void {
    const block = env.plane!.shapes_block;
    while (block.children.length > 0) {
        block.removeChild(block.children[block.children.length - 1]);
    }
}
