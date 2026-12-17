/**
 * @file plane/ts/playback_context.ts
 * @brief 再生開始位置と、操作を示す画面上のポインター移動を扱う。
 */
import { getPlayMode } from "./play_mode";
import type { Env } from "./env";
/**
 * @brief 再生状態・ポインター・待機。モデルや属性画面からも利用するため、再生制御には依存しない。
 */
import { assert, msg, PlayMode, range, sleep, Vec2 } from "@i18n";
import { linear } from "@layout";
import type { MathEntity } from "./json";
import type { ToolSelection } from "./operation";
/**
 * @brief 図形に対応する操作位置を、通常速度へ戻る再生開始位置として記録する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param shape 処理対象の図形。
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
 * @brief 所属環境の再生ポインター画像を生成して画面へ取り付ける。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 */
export function initPlay(env: Env){
    /**
     * @brief 環境固有IDの再生ポインター画像を生成し、入力を妨げない表示要素として取り付ける。
     * @param name 対象を識別する名前。
     * @param image 表示する画像の名前。
     * @return 生成または取得したimg要素。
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
 * @brief 再生ポインターを画面上の指定ピクセル位置まで移動する。早送りでは補間を省く。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param pix ピクセルで表した距離または座標。
 */
export async function movePointerPix(env: Env, pix : Vec2){
    if(getPlayMode(env) != PlayMode.fastForward){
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
 * @brief 作図座標を画面座標へ変換し、再生ポインターを移動する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param pos 対象位置の二次元座標。
 */
export async function movePointer(env: Env, pos : Vec2){
    const pix = env.view!.toPixPosition(pos);
    const rect = env.view!.canvas.getBoundingClientRect();
    const new_pix = new Vec2(rect.x + pix.x, rect.y + pix.y);

    await movePointerPix(env, new_pix);
}

/**
 * @brief 指定要素の表示矩形の中央へ再生ポインターを移動する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param ele 操作対象のHTML要素。
 */
export async function movePointerToElement(env: Env, ele : HTMLElement){
    const rect = ele.getBoundingClientRect();
    const x = rect.x + 0.5 * rect.width;
    const y = rect.y + 0.5 * rect.height;

    await movePointerPix(env, new Vec2(x, y));
}

/**
 * @brief 記録されたツールの選択ボタンへ再生ポインターを移動する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param operation 実行または記録する操作。
 */
export async function moveToolSelectionPointer(env: Env, operation : ToolSelection){
    const id = env.domId(`${operation.toolName}-radio`);
    const radio = env.plane.tool_block.div.querySelector<HTMLElement>(`[id="${id}"]`)!;
    assert(radio != null);

    await movePointerToElement(env, radio);
}

/**
 * @brief 文字を一文字ずつ指定の間隔で入力要素へ追記する。
 * @param element 操作対象のHTML要素。
 * @param text 処理対象の文字列。
 * @param delay 表示後の待機時間。
 */
export async function typeIntoInput(element: HTMLInputElement, text: string, delay = 100) {
    for (let i = 0; i < text.length; i++) {
        element.value += text[i];
        await new Promise(
            /**
             * @brief 非同期処理を開始し、完了または失敗をPromiseへ通知する。
             * @param resolve コールバックに渡された対象の要素。
             * @return 非同期処理を開始し、完了または失敗をPromiseへ通知した結果。
             */
            resolve => setTimeout(resolve, delay));
    }
}

/**
 * @brief 再生ポインターを対象要素へ移動し、枠線を一時的に強調する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param item 一覧へ追加するHTML要素。
 */
export async function movePointerAndHighlight(env: Env, item : HTMLElement){
    const borderColor = item.style.borderColor;

    await movePointerToElement(env, item);
    item.style.borderColor = "DeepSkyBlue";
    await sleepInFastForward(100);
    item.style.borderColor = borderColor;
}

/**
 * @brief 再生モードに関係なく、指定したミリ秒だけ待機する。
 * @param milliseconds 待機時間。単位はミリ秒。
 */
export async function sleepInFastForward(milliseconds : number) : Promise<void> {
    return new Promise(
        /**
         * @brief 非同期処理を開始し、完了または失敗をPromiseへ通知する。
         * @param resolve コールバックに渡された対象の要素。
         */
        (resolve) => {
        setTimeout(
            /**
             * @brief 指定した待機時間の経過後に処理を実行する。
             */
            ()=>{
            resolve();
        }, milliseconds);
    });
}
