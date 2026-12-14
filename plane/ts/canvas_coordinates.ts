import type { Env } from "./env";
/** 指定Envの画面を使う座標変換と描画の補助。図形・ツールには実行時依存しない。 */
import type { Vec2 } from "@i18n";
import type { Shape } from "./shape";
export function fromXPixScale(env: Env, pix : number) : number {
    return env.view!.fromXPixScale(pix);
}

export function fromYPixScale(env: Env, pix : number) : number {
    return env.view!.fromYPixScale(pix);
}

export function toXPix(env: Env, n : number) : number {
    return env.view!.toXPix(n);
}

export function toYPix(env: Env, n : number) : number {
    return env.view!.toYPix(n);
}

export function toXPixScale(env: Env, n : number) : number {
    return env.view!.toXPixScale(n);
}

export function toYPixScale(env: Env, n : number) : number {
    return env.view!.toYPixScale(n);
}

export function drawLine(env: Env, shape : Shape, p1 : Vec2, p2 : Vec2){
    env.view!.drawLine(shape, p1, p2);
}
