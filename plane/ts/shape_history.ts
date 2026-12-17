/**
 * @file plane/ts/shape_history.ts
 * @brief 生成済みの図形を履歴リストへ表示し、選択・再生開始位置と対応付ける。
 */
import type { Env } from "./env";
/**
 * @brief 作図履歴と図形選択ボタンの表示。
 */
import { MyError, assert } from "@i18n";
import type { Button, UI } from "@layout";
import { $button, Layout } from "@layout";
import { ShapeMode } from "./enums";
import type { MathEntity } from "./json";
import { urlBase } from "./plane_environment";
import { PlayBack__setStartIndex } from "./playback_context";
import { propertyServices } from "./property_context";
import { isPolygon } from "./shape";
import { isStatement } from "./statement";
import { EquationProposition, ShapeProposition } from "./deduction/proposition";
import { toolActions, availableTools } from "./tool_context";
/**
 * @brief 図形に対応する画像と、選択・属性表示・再生開始を接続した履歴ボタンを作る。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param shape 処理対象の図形。
 * @param in_shape_history 図形履歴への表示として処理するかどうか。
 * @return 生成または取得したボタン部品。
 */
export function makeShapeButton(env: Env, shape : MathEntity, in_shape_history : boolean) : Button {
    let shape_img_name : string | undefined;

    for(const [ , img_name, , shape_classes] of availableTools()){
        if(shape_classes.some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param x 1番目の比較・演算対象。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            x => x.name == shape.constructor.name)){

            shape_img_name = img_name;
            break;
        }
    }

    if(shape_img_name == undefined){
        // 命題の具体クラスは同じ命題ツールの履歴画像を使う。
        if (shape instanceof ShapeProposition || shape instanceof EquationProposition) {
            shape_img_name = "proposition";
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
         * @brief clickイベントに応じた処理を実行する。
         * @param ev この処理を起動したイベント。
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
 * @brief 図形の履歴ボタンを追加し、画面を再配置する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param shape 処理対象の図形。
 */
export function addToShapeHistory(env: Env, shape : MathEntity){
    const button = makeShapeButton(env, shape, true);

    env.plane!.shapes_block.addChild(button);
    assert(env.plane!.shapes_block.children.length == env.view!.shapes.length);
    Layout.root.updateRootLayout();
}

/**
 * @brief 履歴へ既存のUI部品を戻し、画面を再配置する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param ui 操作対象の画面部品。
 */
export function pushShapeList(env: Env, ui : UI){
    env.plane!.shapes_block.addChild(ui);
    Layout.root.updateRootLayout();
}

/**
 * @brief 末尾の履歴部品を取り除いて返し、画面を再配置する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @return 対象の画面部品。取得・生成できない場合はundefined。
 */
export function popShapeList(env: Env) : UI | undefined {
    const child = env.plane!.shapes_block.popChild();
    Layout.root.updateRootLayout();
    return child;
}

/**
 * @brief 履歴の表示を空にして画面を再配置する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 */
export function clearShapeList(env: Env){
    env.plane!.shapes_block.clear();
    Layout.root.updateRootLayout();
}
