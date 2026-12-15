/** 文字表示の接続口・DOM・スタイル。TextBlockの基底クラスからも利用できる補助処理。 */
import type { App } from "@parser";
import type { TextBlock } from "./json";
import type { Env } from "./env";

/** TextBlockから画面操作へ接続する。実装は起動時に登録する。 */
export interface TextBlockServices {
    /**
     * 名前の文字ブロックへドラッグ操作のイベントを登録する。
     */
    setCaptionEvent(env: Env, caption: TextBlock): void;
    /**
     * 文字ブロックの親が対応する数式要素なら、その式を返す。
     */
    getEquationOfTextBlock(self: TextBlock): App | undefined;
    /**
     * クリックした数式項をツールへ渡し、必要な強調表示を反映する。
     */
    texClickOfTextBlock(env: Env, self: TextBlock, ev: MouseEvent): Promise<void>;
    /**
     * 表示文字列を返す。空なら親図形の名前を使う。
     */
    getTextOfTextBlock(self: TextBlock): string;
}

/**
 * 起動時に接続する文字表示・操作のサービス。
 */
export let textBlockServices: TextBlockServices;

/**
 * 文字表示と操作に使うサービスを起動時に接続する。
 */
export function setTextBlockServices(services: TextBlockServices): void {
    textBlockServices = services;
}

/**
 * 作図の文字表示と数式選択に使うCSSを一度だけ文書へ追加する。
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
 * この作図のcanvas領域内から文字・選択用の表示要素を除く。
 */
export function removeDiv(env: Env){
    for(const class_name of [ "tex_div", "selectable_tex" ]){
        const tex_divs = Array.from(env.plane.canvas_block.div.getElementsByClassName(class_name)) as HTMLDivElement[];
        tex_divs.forEach(x => x.remove());
    }
}
