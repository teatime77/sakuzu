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
