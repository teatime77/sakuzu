/**
 * @file plane/ts/text_block_context.ts
 * @brief 文字表示の接続口・DOM・スタイル。TextBlockの基底クラスからも利用できる補助処理。
 */
import type { App } from "@parser";
import type { TextBlock } from "./json";
import type { Env } from "./env";

/**
 * @brief TextBlockから画面操作へ接続する。実装は起動時に登録する。
 */
export interface TextBlockServices {
    /**
     * @brief 名前の文字ブロックへドラッグ操作のイベントを登録する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param caption 名前や説明を表示する文字ブロック。
     */
    setCaptionEvent(env: Env, caption: TextBlock): void;
    /**
     * @brief 文字ブロックの親が対応する数式要素なら、その式を返す。
     * @param self 処理対象の文字ブロック。
     * @return 関数または演算子の適用を表す数式。取得・生成できない場合はundefined。
     */
    getEquationOfTextBlock(self: TextBlock): App | undefined;
    /**
     * @brief クリックした数式項をツールへ渡し、必要な強調表示を反映する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param self 処理対象の文字ブロック。
     * @param ev この処理を起動したイベント。
     */
    texClickOfTextBlock(env: Env, self: TextBlock, ev: MouseEvent): Promise<void>;
    /**
     * @brief 表示文字列を返す。空なら親図形の名前を使う。
     * @param self 処理対象の文字ブロック。
     * @return 表示文字列。
     */
    getTextOfTextBlock(self: TextBlock): string;
}

/**
 * @brief 起動時に接続する文字表示・操作のサービス。
 */
export let textBlockServices: TextBlockServices;

/**
 * @brief 文字表示と操作に使うサービスを起動時に接続する。
 * @param services 画面本体と下位クラスを接続するサービス。
 */
export function setTextBlockServices(services: TextBlockServices): void {
    textBlockServices = services;
}

/**
 * @brief 作図の文字表示と数式選択に使うCSSを一度だけ文書へ追加する。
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
 * @brief この作図のcanvas領域内から文字・選択用の表示要素を除く。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 */
export function removeDiv(env: Env){
    for(const class_name of [ "tex_div", "selectable_tex" ]){
        const tex_divs = Array.from(env.plane.canvas_block.div.getElementsByClassName(class_name)) as HTMLDivElement[];
        tex_divs.forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 1番目の比較・演算対象。
             */
            x => x.remove());
    }
}
