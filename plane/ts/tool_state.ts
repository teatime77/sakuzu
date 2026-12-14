/** 選択中のツールと、作図途中の選択状態。 */
import type { Statement } from "./statement";
import type { Builder } from "./tool";

export const ToolState = {
    Builder__toolName : undefined as undefined | string,
    Builder__tool : undefined as undefined | Builder,
};

export interface IShapesSelector {
    clear() : void;
}

export let ilinesSelector_2 : IShapesSelector;

export function setLinesSelector_2(line_selector_2 : IShapesSelector){
    ilinesSelector_2 = line_selector_2;
}

/** 履歴の選択からツールを切り替える接続。 */
export let toolActions: { setToolByShape(shape: Statement): void };
export function setToolActions(actions: typeof toolActions): void {
    toolActions = actions;
}
