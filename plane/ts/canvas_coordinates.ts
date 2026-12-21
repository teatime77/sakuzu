/**
 * @file plane/ts/canvas_coordinates.ts
 * @brief 所属EnvのViewを通じて座標・長さの単位変換と線の描画を行う。
 */
import type { Env } from "./env";
import type { Vec2 } from "@i18n";
import type { Shape } from "./shape";
/**
 * @brief 横方向のピクセル長を作図座標の長さへ変換する。
 * @param env 状態と表示を所有する作図環境。
 * @param pix ピクセル単位の座標または距離。
 * @return 取得・生成した数値。
 */
export function fromXPixScale(env: Env, pix : number) : number {
    return env.view!.fromXPixScale(pix);
}

/**
 * @brief 縦方向のピクセル長を作図座標の長さへ変換する。
 * @param env 状態と表示を所有する作図環境。
 * @param pix ピクセル単位の座標または距離。
 * @return 取得・生成した数値。
 */
export function fromYPixScale(env: Env, pix : number) : number {
    return env.view!.fromYPixScale(pix);
}

/**
 * @brief 作図座標のX位置をCanvas内のピクセル位置へ変換する。
 * @param env 状態と表示を所有する作図環境。
 * @param n 要素数または演算の入力値。
 * @return 取得・生成した数値。
 */
export function toXPix(env: Env, n : number) : number {
    return env.view!.toXPix(n);
}

/**
 * @brief 作図座標のY位置を上下反転してCanvas内のピクセル位置へ変換する。
 * @param env 状態と表示を所有する作図環境。
 * @param n 要素数または演算の入力値。
 * @return 取得・生成した数値。
 */
export function toYPix(env: Env, n : number) : number {
    return env.view!.toYPix(n);
}

/**
 * @brief 作図座標の横方向の長さをピクセル長へ変換する。
 * @param env 状態と表示を所有する作図環境。
 * @param n 要素数または演算の入力値。
 * @return 取得・生成した数値。
 */
export function toXPixScale(env: Env, n : number) : number {
    return env.view!.toXPixScale(n);
}

/**
 * @brief 作図座標の縦方向の長さをピクセル長へ変換する。
 * @param env 状態と表示を所有する作図環境。
 * @param n 要素数または演算の入力値。
 * @return 取得・生成した数値。
 */
export function toYPixScale(env: Env, n : number) : number {
    return env.view!.toYPixScale(n);
}

/**
 * @brief 図形の表示属性を使って線分を描く。
 * @param env 状態と表示を所有する作図環境。
 * @param shape 操作する作図要素。
 * @param p1 一方の位置。
 * @param p2 他方の位置。
 */
export function drawLine(env: Env, shape : Shape, p1 : Vec2, p2 : Vec2){
    env.view!.drawLine(shape, p1, p2);
}
