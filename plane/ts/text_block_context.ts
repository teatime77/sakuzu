/** 文字表示の接続口・DOM・スタイル。TextBlockの基底クラスからも利用できる補助処理。 */
import type { App } from "@parser";
import type { TextBlock } from "./json";
import type { Env } from "./env";

/** TextBlockから画面操作へ接続する。実装は起動時に登録する。 */
export interface TextBlockServices {
    setCaptionEvent(env: Env, caption: TextBlock): void;
    getEquationOfTextBlock(self: TextBlock): App | undefined;
    texClickOfTextBlock(env: Env, self: TextBlock, ev: MouseEvent): Promise<void>;
    getTextOfTextBlock(self: TextBlock): string;
}

export let textBlockServices: TextBlockServices;

export function setTextBlockServices(services: TextBlockServices): void {
    textBlockServices = services;
}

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

export function removeDiv(env: Env){
    for(const class_name of [ "tex_div", "selectable_tex" ]){
        const tex_divs = Array.from(env.plane.canvas_block.div.getElementsByClassName(class_name)) as HTMLDivElement[];
        tex_divs.forEach(x => x.remove());
    }
}
