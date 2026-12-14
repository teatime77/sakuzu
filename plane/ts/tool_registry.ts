/** 登録済みツールの検索と選択ボタン。クラス一覧はtool_catalog.tsで定義する。 */
import { appMode, AppMode, MyError } from "@i18n";
import type { RadioButton } from "@layout";
import { $radio } from "@layout";
import type { MathEntity } from "./json";
import { urlBase } from "./plane_environment";
import type { Builder } from "./tool";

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
