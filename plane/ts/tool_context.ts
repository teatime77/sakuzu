/**
 * ツール一覧と共通操作の接続を提供する。個々の作図手順はtool.tsに置く。
 */
import type { Env } from "./env";
/** 選択中のツール、登録済みツールの検索・ボタンと、履歴からの接続。 */
import { appMode, AppMode, MyError } from "@i18n";
import type { RadioButton } from "@layout";
import { $radio } from "@layout";
import type { MathEntity } from "./json";
import { urlBase } from "./plane_environment";
import type { Statement } from "./statement";
import type { Builder } from "./tool";

/**
 * 一時的に選択した図形を解除できる選択器。
 */
export interface IShapesSelector {
    /**
     * 選択器が保持する一時的な図形選択を解除する。
     */
    clear() : void;
}

/** 履歴の選択からツールを切り替える接続。 */
export let toolActions: {
    /**
     * 選択した命題に対応する編集ツールへ切り替える。
     */
    setToolByShape(env: Env, shape: Statement): void };

/**
 * ツール本体の切替操作を共通の呼出し口へ接続する。
 */
export function setToolActions(actions: typeof toolActions): void {
    toolActions = actions;
}

/**
 * 現在モードで使えるツール一覧から、所属環境の選択ボタンを生成する。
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
 * 登録されたツール名を照合し、所属環境のツールを生成する。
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
 * 通常モードで提供するツールの登録一覧。
 */
export let toolList : [typeof Builder, string, string, (typeof MathEntity)[]][];

/**
 * 編集モードに追加するツールの登録一覧。
 */
export let editToolList : [typeof Builder, string, string, (typeof MathEntity)[]][];

/** 画面を追加しても共有一覧を書き換えない。 */
export function availableTools(): typeof toolList {
    return appMode == AppMode.edit ? [...toolList, ...editToolList] : toolList;
}

/**
 * 通常ツールと編集専用ツールの一覧を起動時に登録する。
 */
export function setToolList(
    tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][],
    edit_tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][]) : void {

    toolList = tool_list;
    editToolList = edit_tool_list;
}
