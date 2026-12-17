/**
 * @file plane/ts/canvas_coordinates.ts
 * @brief 作図座標とcanvasのピクセル座標の変換、および表示変換の合成を扱う。
 */
import type { Env } from "./env";
/**
 * @brief 指定Envの画面を使う座標変換と描画の補助。図形・ツールには実行時依存しない。
 */
import type { Vec2 } from "@i18n";
import type { Shape } from "./shape";

/**
 * @brief モデル座標(x,y)を(ax+cy+e,bx+dy+f)へ移す、取得時点の表示変換。
 */
export type CanvasDisplayTransform = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

/**
 * @brief カメラの範囲、canvasの大きさ、Y軸反転を含める。CSSの表示変換は呼出側で合成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @return モデル座標からcanvasのピクセル座標への変換。
 */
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

/**
 * @brief innerの後にouterを適用する。元の行列を変更せず、不変のコピーを返す。
 * @param outer 外側から適用する表示変換。
 * @param inner 内側から適用する表示変換。
 * @return 元の行列を変更せず、不変のコピー。
 */
export function composeDisplayTransforms(outer: CanvasDisplayTransform, inner: CanvasDisplayTransform): CanvasDisplayTransform {
    const [a, b, c, d, e, f] = outer, [g, h, i, j, k, l] = inner;
    return Object.freeze([a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j,
        a * k + c * l + e, b * k + d * l + f]);
}

/**
 * @brief 横方向のピクセル距離を作図座標の距離へ変換する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param pix ピクセルで表した距離または座標。
 * @return 計算または取得した数値。
 */
export function fromXPixScale(env: Env, pix : number) : number {
    return env.view!.fromXPixScale(pix);
}

/**
 * @brief 縦方向のピクセル距離を作図座標の距離へ変換する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param pix ピクセルで表した距離または座標。
 * @return 計算または取得した数値。
 */
export function fromYPixScale(env: Env, pix : number) : number {
    return env.view!.fromYPixScale(pix);
}

/**
 * @brief 作図の横座標をcanvas内のピクセル座標へ変換する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param n 個数または範囲の大きさ。
 * @return canvas内のx座標。単位はピクセル。
 */
export function toXPix(env: Env, n : number) : number {
    return env.view!.toXPix(n);
}

/**
 * @brief 作図の縦座標を、上下の向きを反転したcanvas内のピクセル座標へ変換する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param n 個数または範囲の大きさ。
 * @return canvas内のy座標。単位はピクセル。
 */
export function toYPix(env: Env, n : number) : number {
    return env.view!.toYPix(n);
}

/**
 * @brief 横方向の作図座標の距離をピクセル距離へ変換する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param n 個数または範囲の大きさ。
 * @return ピクセルに換算した横方向の距離。
 */
export function toXPixScale(env: Env, n : number) : number {
    return env.view!.toXPixScale(n);
}

/**
 * @brief 縦方向の作図座標の距離をピクセル距離へ変換する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param n 個数または範囲の大きさ。
 * @return ピクセルに換算した縦方向の距離。
 */
export function toYPixScale(env: Env, n : number) : number {
    return env.view!.toYPixScale(n);
}

/**
 * @brief 所属環境のビューへ図形属性と二点を渡して線を描く。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param shape 処理対象の図形。
 * @param p1 一つ目の座標。
 * @param p2 二つ目の座標。
 */
export function drawLine(env: Env, shape : Shape, p1 : Vec2, p2 : Vec2){
    env.view!.drawLine(shape, p1, p2);
}
