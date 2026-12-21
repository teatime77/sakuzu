/**
 * @file plane/ts/text_block_context.ts
 * @brief 文字表示の接続口、共通CSS、所属画面内の文字DOMの除去を担当する。
 */
import type { App } from "@parser";
import type { TextBlock } from "./json";
import type { Env } from "./env";

/**
 * @brief 文字表示から画面機能を呼ぶ接続契約を表す。
 * @details TextBlockから画面操作へ接続する。実装は起動時に登録する。
 */
export interface TextBlockServices {
    /**
     * @brief 文字の選択・編集・ドラッグ入力を接続する。
     * @param env 状態と表示を所有する作図環境。
     * @param caption 図形名などを表示する文字要素。
     */
    setCaptionEvent(env: Env, caption: TextBlock): void;
    /**
     * @brief 文字要素の親が持つ数式木を取得する。
     * @param self 数式表示を所有する要素。
     * @return 取得・生成した演算・関数適用の数式ノード。
     */
    getEquationOfTextBlock(self: TextBlock): App | undefined;
    /**
     * @brief 文字要素の明示文または親図形の名前を取得する。
     * @param self 数式表示を所有する要素。
     * @return 取得・生成した文字列。
     */
    getTextOfTextBlock(self: TextBlock): string;
}

/**
 * @brief bootstrap.tsが接続する文字表示からの画面操作。
 */
export let textBlockServices: TextBlockServices;

/**
 * @brief 文字表示から画面機能を呼ぶ接続口を登録する。
 * @param services 上位モジュールから接続する呼出先。
 */
export function setTextBlockServices(services: TextBlockServices): void {
    textBlockServices = services;
}

/**
 * @brief 文字・数式表示の共通CSSを一度だけ生成する。
 */
export function makeCssClass(){
    if (document.getElementById("plane-text-styles")) return;
    const styles = [
`.tex_div {
    position: absolute;
    display: inline-block;
    background-color: transparent;
    cursor: move;
    user-select: none;
}`
    ,
`.selectable_tex {
    position: absolute;
    display: inline-block;
    background-color: transparent;
    cursor: pointer;
    user-select: none;
}`
    ];

    const element = document.createElement("style");
    element.id = "plane-text-styles";
    element.textContent = styles.join("\n");
    document.head.append(element);
}

/**
 * @brief 所属画面内の文字・数式表示のDOMを取り除く。
 * @param env 状態と表示を所有する作図環境。
 */
export function removeDiv(env: Env){
    for(const class_name of [ "tex_div", "selectable_tex" ]){
        const tex_divs = Array.from(env.plane.canvas_block.div.getElementsByClassName(class_name)) as HTMLDivElement[];
        tex_divs.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.remove());
    }
}
