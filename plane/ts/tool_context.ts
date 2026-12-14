/** 選択中のツール、登録済みツールの検索・ボタンと、履歴からの接続。 */
import { appMode, AppMode, MyError } from "@i18n";
import type { RadioButton } from "@layout";
import { $radio } from "@layout";
import type { MathEntity } from "./json";
import { urlBase } from "./plane_environment";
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

function initToolList(){
    if(appMode == AppMode.edit){
        toolList.push(... editToolList);
    }
}

export function makeToolButtons() : RadioButton[] {
    initToolList();

    const tool_buttons : RadioButton[] = [];

    for(const [ tool, img_name, title, shapes] of toolList){
        const id = `${tool.name}-radio`;
        const radio = $radio({
            id,
            value : tool.name,
            title : title,
            url   : `${urlBase}/../plane/images/${img_name}.png`,
            width : "36px",
            height : "36px",
        });

        tool_buttons.push(radio);
    }

    return tool_buttons;
}

export function makeToolByType(tool_name: string): Builder {
    for(const [ tool, img_name, title, shapes] of toolList){
        if(tool.name == tool_name){
            return new tool()
        }
    }

    throw new MyError();
}

export let toolList : [typeof Builder, string, string, (typeof MathEntity)[]][];

export let editToolList : [typeof Builder, string, string, (typeof MathEntity)[]][];

export function setToolList(
    tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][],
    edit_tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][]) : void {

    toolList = tool_list;
    editToolList = edit_tool_list;
}
