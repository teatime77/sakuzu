import type { Env } from "./env";
/** 指定Envの画面を使う座標変換と描画の補助。図形・ツールには実行時依存しない。 */
import type { Vec2 } from "@i18n";
import type { Shape } from "./shape";

/** モデル座標(x,y)を(ax+cy+e,bx+dy+f)へ移す、取得時点の表示変換。 */
export type CanvasDisplayTransform = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

/** カメラの範囲、canvasの大きさ、Y軸反転を含める。CSSの表示変換は呼出側で合成する。 */
export function getCanvasDisplayTransform(env: Env): CanvasDisplayTransform {
    const view = env.view;
    if (env.disposed || !view) throw new Error("表示中の作図が必要です。");
    const width = view.canvas.clientWidth, height = view.canvas.clientHeight;
    const spanX = view.max.x - view.min.x, spanY = view.max.y - view.min.y;
    if (![width, height, spanX, spanY, view.min.x, view.max.y].every(Number.isFinite)
        || width <= 0 || height <= 0 || spanX <= 0 || spanY <= 0) {
        throw new Error("表示範囲と画面サイズは有限の正の大きさにしてください。");
    }
    const a = width / spanX, d = -height / spanY;
    return Object.freeze([a, 0, 0, d, -a * view.min.x, -d * view.max.y]);
}

/** innerの後にouterを適用する。元の行列を変更せず、不変のコピーを返す。 */
export function composeDisplayTransforms(outer: CanvasDisplayTransform, inner: CanvasDisplayTransform): CanvasDisplayTransform {
    const [a, b, c, d, e, f] = outer, [g, h, i, j, k, l] = inner;
    return Object.freeze([a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j,
        a * k + c * l + e, b * k + d * l + f]);
}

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
