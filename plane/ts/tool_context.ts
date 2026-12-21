/**
 * @file plane/ts/tool_context.ts
 * @brief 登録されたツールを名前で検索し、ツールボタンと履歴からの選択を接続する。
 */
import type { Env } from "./env";
import { appMode, AppMode, MyError } from "@i18n";
import type { RadioButton } from "@layout";
import { $radio } from "@layout";
import type { MathEntity } from "./json";
import { urlBase } from "./plane_environment";
import type { Statement } from "./statement";
import type { Builder } from "./tool";

/**
 * @brief bootstrap.tsから接続するツール操作の呼出先。
 * @details 履歴の選択からツールを切り替える接続。
 */
export let toolActions: {
    /**
     * @brief 選択対象に対応するツールを有効にする。
     * @param env 状態と表示を所有する作図環境。
     * @param shape 操作する作図要素。
     */
    setToolByShape(env: Env, shape: Statement): void };

/**
 * @brief 履歴からツールを切り替える接続口を登録する。
 * @param actions 上位ツールの操作接続。
 */
export function setToolActions(actions: typeof toolActions): void {
    toolActions = actions;
}

/**
 * @brief 利用できるツール一覧から選択ボタンを生成する。
 * @param env 状態と表示を所有する作図環境。
 * @return 取得・生成した選択状態を持つボタンの配列。
 */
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

/**
 * @brief 利用できるツールをクラス名で検索して生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param tool_name 選択するツールの登録名。
 * @return 取得・生成した作図ツールの入力と完了通知の共通部分。
 */
export function makeToolByType(env: Env, tool_name: string): Builder {
    for(const [tool] of availableTools()){
        if(tool.name == tool_name){
            return new tool(env)
        }
    }

    throw new MyError();
}

/**
 * @brief 下位モジュールが参照する作図ツール一覧。
 */
export let toolList : [typeof Builder, string, string, (typeof MathEntity)[]][];

/**
 * @brief 下位モジュールが参照する編集ツール一覧。
 */
export let editToolList : [typeof Builder, string, string, (typeof MathEntity)[]][];

/**
 * @brief アプリのモードに対応するツール一覧を取得する。
 * @return 取得・生成したの配列。
 * @details 画面を追加しても共有一覧を書き換えない。
 */
export function availableTools(): typeof toolList {
    return appMode == AppMode.edit ? [...toolList, ...editToolList] : toolList;
}

/**
 * @brief 通常用・編集用のツール一覧を接続口へ登録する。
 * @param tool_list 通常の作図ツールの登録一覧。
 * @param edit_tool_list 編集用ツールの登録一覧。
 */
export function setToolList(
    tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][],
    edit_tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][]) : void {

    toolList = tool_list;
    editToolList = edit_tool_list;
}
