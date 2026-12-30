/**
 * @file plane/ts/core/display_settings.ts
 * @brief 図形・記号の既定寸法、線幅、強調状態に対応する表示色を定義する。
 */
import type { Env } from "./env";
import { ShapeMode } from "./enums";

/**
 * @brief 作図キャンバスの既定前景色。
 */
export const fgColor = "white";

/**
 * @brief 作図キャンバスの既定背景色。
 */
export const bgColor = "#003000";
/**
 * @brief 強調状態に対応する表示色を取得する。
 * @param mode 設定または実行するモード。
 * @return 取得・生成した文字列。
 */
export function getModeColor(mode : ShapeMode) : string {
    return modeColorMap.get(mode)!;
}

/**
 * @brief 通常・強調状態に対応する点の半径を取得する。
 * @param env 状態と表示を所有する作図環境。
 * @param mode 設定または実行するモード。
 * @return 取得・生成した数値。
 */
export function modePointRadius(env: Env, mode : ShapeMode) : number {
    return (mode == ShapeMode.none ? 1 : 2) * env.pointRadius!;
}

/**
 * @brief 近傍選択の状態または固有の線幅を取得する。
 * @param mode 設定または実行するモード。
 * @return 取得・生成した数値。
 */
export function modeLineWidth(mode : ShapeMode) : number {
    return (mode == ShapeMode.none ? defaultLineWidth : OverLineWidth);
}

/**
 * @brief 直角印と長さ記号の既定値を共有する状態。
 */
export const NotationState = {
    Angle__RightAngleMark : 0,
    Angle__DefaultAngleMark : 1,
    LengthSymbol__DefaultLengthKind : 0,
};

/**
 * @brief 依存先・補助対象の強調色。
 */
export const dependColor = "blue";

/**
 * @brief 操作対象の強調色。
 */
export const targetColor = "red";

/**
 * @brief 定理の仮定（制約）を表す表示色。
 */
export const assumptionColor = "#3399ff";

/**
 * @brief 証明された要素を表す表示色。
 */
export const provedColor = "#ff4444";

/**
 * @brief 図形の既定線幅。単位はpx。
 */
export const defaultLineWidth = 3;

/**
 * @brief ポインターが近い図形の線幅。単位はpx。
 */
export const OverLineWidth = 5;

/**
 * @brief 強調モードと描画色との対応。
 */
export const modeColorMap = new Map<ShapeMode,string>([
    [ ShapeMode.none   , fgColor ],
    [ ShapeMode.depend , dependColor ],
    [ ShapeMode.target , targetColor ],
    [ ShapeMode.target1, "orange" ],
    [ ShapeMode.target2, "magenta" ],
]);

/**
 * @brief 角印の基準半径。単位はpx。
 */
export let Angle__radius1Pix = 20;

/**
 * @brief 複数弧として描ける角印の種類数。
 */
export let Angle__numMarks = 7;

/**
 * @brief 外側の角印へ適用する半径倍率。
 */
export let Angle__outerAngleScale = 2;

/**
 * @brief 点の基準半径。単位はpx。
 */
export let Point__radiusPix = 4;
