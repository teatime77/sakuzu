import type { Env } from "./env";
/** 選択中のツール、登録済みツールの検索・ボタンと、履歴からの接続。 */
import { appMode, AppMode, MyError } from "@i18n";
import type { RadioButton } from "@layout";
import { $radio } from "@layout";
import type { MathEntity } from "./json";
import { urlBase } from "./plane_environment";
import type { Statement } from "./statement";
import type { Builder } from "./tool";

export interface IShapesSelector {
    clear() : void;
}

/** 履歴の選択からツールを切り替える接続。 */
export let toolActions: { setToolByShape(env: Env, shape: Statement): void };

export function setToolActions(actions: typeof toolActions): void {
    toolActions = actions;
}

export function makeToolButtons(env: Env) : RadioButton[] {

    const tool_buttons : RadioButton[] = [];

    for(const [ tool, img_name, title] of availableTools()){
        const id = env.domId(`${tool.name}-radio`);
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

export function makeToolByType(env: Env, tool_name: string): Builder {
    for(const [tool] of availableTools()){
        if(tool.name == tool_name){
            return new tool(env)
        }
    }

    throw new MyError();
}

export let toolList : [typeof Builder, string, string, (typeof MathEntity)[]][];

export let editToolList : [typeof Builder, string, string, (typeof MathEntity)[]][];

/** 画面を追加しても共有一覧を書き換えない。 */
export function availableTools(): typeof toolList {
    return appMode == AppMode.edit ? [...toolList, ...editToolList] : toolList;
}

export function setToolList(
    tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][],
    edit_tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][]) : void {

    toolList = tool_list;
    editToolList = edit_tool_list;
}
