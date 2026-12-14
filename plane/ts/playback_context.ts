import { getPlayMode } from "./play_mode";
import type { Env } from "./env";
/** 再生状態・ポインター・待機。モデルや属性画面からも利用するため、再生制御には依存しない。 */
import { assert, msg, PlayMode, range, sleep, Vec2 } from "@i18n";
import { linear } from "@layout";
import type { MathEntity } from "./json";
import type { ToolSelection } from "./operation";
export function PlayBack__setStartIndex(env: Env, shape : MathEntity){
    if(env.playback.playBackOperations != undefined){
        const index = env.playback.playBackOperations.shapeToIndex.get(shape);
        if(index != undefined){
            env.playback.PlayBack__startIndex = index;
            msg(`play start:${env.playback.PlayBack__startIndex}`);
        }
    }
}

export function initPlay(env: Env){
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

export async function movePointer(env: Env, pos : Vec2){
    const pix = env.view!.toPixPosition(pos);
    const rect = env.view!.canvas.getBoundingClientRect();
    const new_pix = new Vec2(rect.x + pix.x, rect.y + pix.y);

    await movePointerPix(env, new_pix);
}

export async function movePointerToElement(env: Env, ele : HTMLElement){
    const rect = ele.getBoundingClientRect();
    const x = rect.x + 0.5 * rect.width;
    const y = rect.y + 0.5 * rect.height;

    await movePointerPix(env, new Vec2(x, y));
}

export async function moveToolSelectionPointer(env: Env, operation : ToolSelection){
    const id = env.domId(`${operation.toolName}-radio`);
    const radio = env.plane.tool_block.div.querySelector<HTMLElement>(`[id="${id}"]`)!;
    assert(radio != null);

    await movePointerToElement(env, radio);
}

export async function typeIntoInput(element: HTMLInputElement, text: string, delay = 100) {
    for (let i = 0; i < text.length; i++) {
        element.value += text[i];
        await new Promise(resolve => setTimeout(resolve, delay));
    }
}

export async function movePointerAndHighlight(env: Env, item : HTMLElement){
    const borderColor = item.style.borderColor;

    await movePointerToElement(env, item);
    item.style.borderColor = "DeepSkyBlue";
    await sleepInFastForward(100);
    item.style.borderColor = borderColor;
}

export async function sleepInFastForward(milliseconds : number) : Promise<void> {
    return new Promise((resolve) => {
        setTimeout(()=>{
            resolve();
        }, milliseconds);
    });
}
