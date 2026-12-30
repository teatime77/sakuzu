/**
 * @file plane/ts/interaction/tool_context.ts
 * @brief 登録されたツールを名前で検索し、ツールボタンを生成する。
 */
import type { Env } from "../core/env";
import { MyError, urlBase } from "@i18n";
import type { MathEntity } from "../core/json";
import type { Builder } from "./tool";

/**
 * @brief 利用できるツール一覧から選択ボタンを生成する。
 * @param env 状態と表示を所有する作図環境。
 * @return 生成したツールボタン要素の配列。
 */
export function makeToolButtons(env: Env): HTMLButtonElement[] {
    const tool_buttons: HTMLButtonElement[] = [];

    for (const [tool, img_name, title] of availableTools()) {
        const button = document.createElement("button");
        button.type = "button";
        button.id = env.domId(`${tool.name}-radio`);
        button.className = "plane-tool-button";
        button.value = tool.name;
        button.title = title;
        button.dataset.toolName = tool.name;
        button.setAttribute("aria-pressed", "false");

        const img = document.createElement("img");
        img.src = `${urlBase}/../plane/images/${img_name}.png`;
        img.alt = title;
        button.append(img);

        tool_buttons.push(button);
    }

    return tool_buttons;
}

/**
 * @brief 利用できるツールをクラス名で検索して生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param tool_name 選択するツールの登録名。
 * @return 取得・生成した作図ツールの入力と完了通知の共通部分。
 */
export function makeToolByType(env: Env, tool_name: string): Builder {
    for (const [tool] of availableTools()) {
        if (tool.name == tool_name) {
            return new tool(env);
        }
    }

    throw new MyError();
}

/**
 * @brief 下位モジュールが参照する作図ツール一覧。
 */
export let toolList: [typeof Builder, string, string, (typeof MathEntity)[]][];

/**
 * @brief 利用できるツール一覧を取得する。
 * @return 登録されたツール一覧の配列。
 */
export function availableTools(): typeof toolList {
    return toolList;
}

/**
 * @brief 作図ツール一覧を接続口へ登録する。
 * @param tool_list 作図ツールの登録一覧。
 */
export function setToolList(
    tool_list: [typeof Builder, string, string, (typeof MathEntity)[]][]
): void {
    toolList = tool_list;
}
