/**
 * @file plane/ts/interaction/playback_context.ts
 * @brief 再生位置とポインターを管理し、再生中の移動・文字入力表示を補助する。
 */
import type { Env } from "../core/env";
import { assert, msg, PlayMode, range, sleep, Vec2 } from "@i18n";

/**
 * @brief 元の区間での比率を保って別の区間へ線形変換する。
 * @param src_min 変換元範囲の下限。
 * @param src_val 変換する値。
 * @param src_max 変換元範囲の上限。
 * @param dst_min 変換先範囲の下限。
 * @param dst_max 変換先範囲の上限。
 * @return 指定した変換先範囲へ線形に写した値。
 */
function linear(src_min: number, src_val: number, src_max: number, dst_min: number, dst_max: number): number {
    const ratio = (src_val - src_min) / (src_max - src_min);
    return dst_min + ratio * (dst_max - dst_min);
}
import type { MathEntity } from "../core/json";
import type { ToolSelection } from "./operation";
/**
 * @brief 履歴の要素に対応する再生開始位置を設定する。
 * @param env 状態と表示を所有する作図環境。
 * @param shape 操作する作図要素。
 */
export function PlayBack__setStartIndex(env: Env, shape : MathEntity){
    if(env.playback.playBackOperations != undefined){
        const index = env.playback.playBackOperations.shapeToIndex.get(shape);
        if(index != undefined){
            env.playback.PlayBack__startIndex = index;
            msg(`play start:${env.playback.PlayBack__startIndex}`);
        }
    }
}

/**
 * @brief 所属画面へ再生ポインターのDOMを準備する。
 * @param env 状態と表示を所有する作図環境。
 */
export function initPlay(env: Env){
    /**
     * @brief 所属画面の接頭辞を持つ再生ポインター画像を生成する。
     * @param name 対象の名前。
     * @param image 表示する画像。
     * @return 取得・生成したDOM要素。
     */
    const makePointer = (name: string, image: string) => {
        const element = document.createElement("img");
        element.id = env.domId(name);
        element.className = "pointer";
        element.src = `../plane/images/${image}.png`;
        element.alt = "";
        element.style.pointerEvents = "none";
        document.body.append(element);
        return element;
    };
    env.pointerMove = makePointer("pointer-move", "pointer_move");
    env.pointer = makePointer("pointer", "pointer");
}

/**
 * @brief 再生ポインターをピクセル座標へ移動する。
 * @param env 状態と表示を所有する作図環境。
 * @param pix ピクセル単位の座標または距離。
 */
export async function movePointerPix(env: Env, pix : Vec2){
    if(env.getPlayMode() != PlayMode.fastForward){
        env.pointerMove.style.visibility = "visible";

        const step = 20;
        for(const i of range(step)){
            const x = linear(0, i, step - 1, env.pointerPix.x, pix.x);
            const y = linear(0, i, step - 1, env.pointerPix.y, pix.y);

            env.pointerMove.style.left = `${x}px`;
            env.pointerMove.style.top  = `${y}px`;
            await sleep(10);
        }

        env.pointerMove.style.visibility = "hidden";
    }

    env.pointer.style.left = `${pix.x}px`;
    env.pointer.style.top  = `${pix.y}px`;
    env.pointer.style.visibility     = "visible";
    await sleep(500);
    env.pointer.style.visibility     = "hidden";

    env.pointerPix = pix;
}

/**
 * @brief 再生速度に応じてポインターを作図座標の位置へ移動する。
 * @param env 状態と表示を所有する作図環境。
 * @param pos 判定または変換する位置。
 */
export async function movePointer(env: Env, pos : Vec2){
    const pix = env.view!.toPixPosition(pos);
    const rect = env.view!.canvas.getBoundingClientRect();
    const new_pix = new Vec2(rect.x + pix.x, rect.y + pix.y);

    await movePointerPix(env, new_pix);
}

/**
 * @brief DOM要素の位置へ再生ポインターを移動する。
 * @param env 状態と表示を所有する作図環境。
 * @param ele 操作するDOM要素。
 */
export async function movePointerToElement(env: Env, ele : HTMLElement){
    const rect = ele.getBoundingClientRect();
    const x = rect.x + 0.5 * rect.width;
    const y = rect.y + 0.5 * rect.height;

    await movePointerPix(env, new Vec2(x, y));
}

/**
 * @brief 指定ツールの選択ボタンへ再生ポインターを移動する。
 * @param env 状態と表示を所有する作図環境。
 * @param operation 読み込むか適用する操作。
 */
export async function moveToolSelectionPointer(env: Env, operation : ToolSelection){
    const id = env.domId(`${operation.toolName}-radio`);
    const radio = env.plane.tool_block.querySelector<HTMLElement>(`[id="${id}"]`)!;
    assert(radio != null);

    await movePointerToElement(env, radio);
}

/**
 * @brief 文字列を入力要素へ順に表示する。
 * @param element 操作対象のDOM要素。
 * @param text 表示・解析・読み上げに使う文字列。
 * @param delay 入力間隔。単位はms。
 */
export async function typeIntoInput(element: HTMLInputElement, text: string, delay = 100) {
    for (let i = 0; i < text.length; i++) {
        element.value += text[i];
        await new Promise(
            /**
             * @brief 非同期処理の完了通知を接続する。
             * @param resolve 待機を完了させる処理。
             * @return 取得・生成したタイマーの識別子。
             */
            resolve => setTimeout(resolve, delay));
    }
}

/**
 * @brief DOM要素へポインターを移動し、一時的に強調する。
 * @param env 状態と表示を所有する作図環境。
 * @param item 現在扱う要素。
 */
export async function movePointerAndHighlight(env: Env, item : HTMLElement){
    const borderColor = item.style.borderColor;

    await movePointerToElement(env, item);
    item.style.borderColor = "DeepSkyBlue";
    await sleepInFastForward(100);
    item.style.borderColor = borderColor;
}

/**
 * @brief 早送りに対応した共通の待機を行う。
 * @param milliseconds 待機時間。単位はms。
 */
export async function sleepInFastForward(milliseconds : number) : Promise<void> {
    return new Promise(
        /**
         * @brief 非同期処理の完了通知を接続する。
         * @param resolve 待機を完了させる処理。
         */
        (resolve) => {
        setTimeout(
            /**
             * @brief 待機時間後の処理を実行する。
             */
            ()=>{
            resolve();
        }, milliseconds);
    });
}
