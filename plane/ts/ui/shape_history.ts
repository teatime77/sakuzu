/**
 * @file plane/ts/ui/shape_history.ts
 * @brief 生成した図形・記述を履歴ボタンへ対応付け、選択と再生開始位置を接続する。
 */
import type { Env } from "../core/env";
import { MyError, assert, urlBase } from "@i18n";
import type { Button, UI } from "@layout";
import { $button, Layout } from "@layout";
import { ShapeMode } from "../core/enums";
import type { MathEntity } from "../core/json";
import { PlayBack__setStartIndex } from "../interaction/playback_context";
import { propertyServices } from "./property_context";
import { isPolygon } from "../entities/shape";
import { isStatement } from "../entities/statement";
import { TheoremApplication } from "../theorem/theorem_apply";
import { toolActions, availableTools } from "../interaction/tool_context";
/**
 * @brief 図形・記述に対応する履歴ボタンを生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param shape 操作する作図要素。
 * @param in_shape_history 図形履歴にも追加する場合はtrue。
 * @return 取得・生成したクリックボタン。
 */
export function makeShapeButton(env: Env, shape : MathEntity, in_shape_history : boolean) : Button {
    let shape_img_name : string | undefined;

    for(const [ , img_name, , shape_classes] of availableTools()){
        if(shape_classes.some(
            /**
             * @brief 条件を満たす要素があるか調べるための判定を行う。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.name == shape.constructor.name)){

            shape_img_name = img_name;
            break;
        }
    }

    if(shape_img_name == undefined){
        if(shape instanceof TheoremApplication){
            shape_img_name = "statement";
        }
        else if( isPolygon(shape)){
            shape_img_name = "polygon";
        }
        else{

            throw new MyError(`unknown shape class name:[${shape.constructor.name}]`);
        }
    }

    const button = $button({
        url    : `${urlBase}/../plane/images/${shape_img_name}.png`,
        width  : "20px",
        height : "20px",
    });

    button.click =
        /**
         * @brief 部品のクリックに対応する操作を実行する。
         * @param ev ブラウザーから届いたイベント。
         */
        async (ev : MouseEvent)=>{
        if(in_shape_history){
            PlayBack__setStartIndex(env, shape);

            if(button.parent == env.plane!.shapes_block && isStatement(shape)){
                toolActions.setToolByShape(env, shape);
            }

            propertyServices.showProperty(env, shape, 0);
        }

        env.view!.resetMode();
        shape.setMode(ShapeMode.target);
    };

    return button;
}

/**
 * @brief 所属画面の図形履歴へボタンを追加する。
 * @param env 状態と表示を所有する作図環境。
 * @param shape 操作する作図要素。
 */
export function addToShapeHistory(env: Env, shape : MathEntity){
    const button = makeShapeButton(env, shape, true);

    env.plane!.shapes_block.addChild(button);
    assert(env.plane!.shapes_block.children.length == env.view!.shapes.length);
    Layout.root.updateRootLayout();
}

/**
 * @brief 退避した履歴部品を一覧へ戻す。
 * @param env 状態と表示を所有する作図環境。
 * @param ui 対象のUI部品。
 */
export function pushShapeList(env: Env, ui : UI){
    env.plane!.shapes_block.addChild(ui);
    Layout.root.updateRootLayout();
}

/**
 * @brief 図形履歴の末尾の部品を取り外す。
 * @param env 状態と表示を所有する作図環境。
 * @return 取得・生成したDOM部品と配置の共通部分。
 */
export function popShapeList(env: Env) : UI | undefined {
    const child = env.plane!.shapes_block.popChild();
    Layout.root.updateRootLayout();
    return child;
}

/**
 * @brief 図形履歴の部品一覧を空にする。
 * @param env 状態と表示を所有する作図環境。
 */
export function clearShapeList(env: Env){
    env.plane!.shapes_block.clear();
    Layout.root.updateRootLayout();
}
