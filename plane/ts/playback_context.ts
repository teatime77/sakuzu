/**
 * 再生開始位置と、操作を示す画面上のポインター移動を扱う。
 */
import { getPlayMode } from "./play_mode";
import type { Env } from "./env";
/** 再生状態・ポインター・待機。モデルや属性画面からも利用するため、再生制御には依存しない。 */
import { assert, msg, PlayMode, range, sleep, Vec2 } from "@i18n";
import { linear } from "@layout";
import type { MathEntity } from "./json";
import type { ToolSelection } from "./operation";
/**
 * 図形に対応する操作位置を、通常速度へ戻る再生開始位置として記録する。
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
 * 所属環境の再生ポインター画像を生成して画面へ取り付ける。
 */
export function initPlay(env: Env){
    /**
     * 環境固有IDの再生ポインター画像を生成し、入力を妨げない表示要素として取り付ける。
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
 * 再生ポインターを画面上の指定ピクセル位置まで移動する。早送りでは補間を省く。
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
 * 作図座標を画面座標へ変換し、再生ポインターを移動する。
 */
export async function movePointer(env: Env, pos : Vec2){
    const pix = env.view!.toPixPosition(pos);
    const rect = env.view!.canvas.getBoundingClientRect();
    const new_pix = new Vec2(rect.x + pix.x, rect.y + pix.y);

    await movePointerPix(env, new_pix);
}

/**
 * 指定要素の表示矩形の中央へ再生ポインターを移動する。
 */
export async function movePointerToElement(env: Env, ele : HTMLElement){
    const rect = ele.getBoundingClientRect();
    const x = rect.x + 0.5 * rect.width;
    const y = rect.y + 0.5 * rect.height;

    await movePointerPix(env, new Vec2(x, y));
}

/**
 * 記録されたツールの選択ボタンへ再生ポインターを移動する。
 */
export async function moveToolSelectionPointer(env: Env, operation : ToolSelection){
    const id = env.domId(`${operation.toolName}-radio`);
    const radio = env.plane.tool_block.div.querySelector<HTMLElement>(`[id="${id}"]`)!;
    assert(radio != null);

    await movePointerToElement(env, radio);
}

/**
 * 文字を一文字ずつ指定の間隔で入力要素へ追記する。
 */
export async function typeIntoInput(element: HTMLInputElement, text: string, delay = 100) {
    for (let i = 0; i < text.length; i++) {
        element.value += text[i];
        await new Promise(resolve => setTimeout(resolve, delay));
    }
}

/**
 * 再生ポインターを対象要素へ移動し、枠線を一時的に強調する。
 */
export async function movePointerAndHighlight(env: Env, item : HTMLElement){
    const borderColor = item.style.borderColor;

    await movePointerToElement(env, item);
    item.style.borderColor = "DeepSkyBlue";
    await sleepInFastForward(100);
    item.style.borderColor = borderColor;
}

/**
 * 再生モードに関係なく、指定したミリ秒だけ待機する。
 */
export async function sleepInFastForward(milliseconds : number) : Promise<void> {
    return new Promise((resolve) => {
        setTimeout(()=>{
            resolve();
        }, milliseconds);
    });
}
