/** 文字表示の接続口・DOM・スタイル。TextBlockの基底クラスからも利用できる補助処理。 */
import type { App } from "@parser";
import type { TextBlock } from "./json";

/** TextBlockから画面操作へ接続する。実装は起動時に登録する。 */
export interface TextBlockServices {
    setCaptionEvent(caption: TextBlock): void;
    getEquationOfTextBlock(self: TextBlock): App | undefined;
    texClickOfTextBlock(self: TextBlock, ev: MouseEvent): Promise<void>;
    getTextOfTextBlock(self: TextBlock): string;
}

export let textBlockServices: TextBlockServices;

export function setTextBlockServices(services: TextBlockServices): void {
    textBlockServices = services;
}

export function makeCssClass(){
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

    for(const style of styles){
        const tex_style = document.createElement('style');
        tex_style.innerHTML = style;

        document.getElementsByTagName('head')[0].appendChild(tex_style);
    }
}

export function removeDiv(){
    for(const class_name of [ "tex_div", "selectable_tex" ]){
        const tex_divs = Array.from(document.body.getElementsByClassName(class_name)) as HTMLDivElement[];
        tex_divs.forEach(x => x.remove());
    }
}
