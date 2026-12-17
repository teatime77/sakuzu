/**
 * @file plane/ts/display_settings.ts
 * @brief 線幅・点・角の描画寸法と、選択モードごとの表示設定。
 */
import type { Env } from "./env";
/**
 * @brief 図形・記号の表示設定と強調時の表示。
 */
import { fgColor } from "@layout";
import { ShapeMode } from "./enums";
/**
 * @brief 強調モードに対応する描画色を返す。
 * @param mode 図形の選択・強調表示の状態。
 * @return 強調モードに対応する描画色。
 */
export function getModeColor(mode : ShapeMode) : string {
    return modeColorMap.get(mode)!;
}

/**
 * @brief 通常・強調モードに応じた点の半径を作図座標の距離で返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param mode 図形の選択・強調表示の状態。
 * @return 計算または取得した数値。
 */
export function modePointRadius(env: Env, mode : ShapeMode) : number {
    return (mode == ShapeMode.none ? 1 : 2) * env.pointRadius!;
}

/**
 * @brief 通常・強調モードに応じた描画線幅を返す。
 * @param mode 図形の選択・強調表示の状態。
 * @return 通常・強調モードに応じた描画線幅。
 */
export function modeLineWidth(mode : ShapeMode) : number {
    return (mode == ShapeMode.none ? defaultLineWidth : OverLineWidth);
}

/**
 * @brief 直角・角記号・寸法記号の既定の表示番号。
 */
export const NotationState = {
    /**
     * @brief 直角を示す角記号の番号。値は0。
     */
    Angle__RightAngleMark : 0,
    /**
     * @brief 通常の角記号の初期番号。値は1。
     */
    Angle__DefaultAngleMark : 1,
    /**
     * @brief 通常の寸法記号の初期種類。値は0。
     */
    LengthSymbol__DefaultLengthKind : 0,
};

/**
 * @brief 依存元の強調に使う色。
 */
export const dependColor = "blue";

/**
 * @brief 操作対象の強調に使う色。
 */
export const targetColor = "red";

/**
 * @brief 通常の線の太さ。単位はピクセル。
 */
export const defaultLineWidth = 3;

/**
 * @brief ポインターの重なりや強調表示に使う線幅。単位はピクセル。
 */
export const OverLineWidth = 5;

/**
 * @brief 強調モードから描画色への対応。
 */
export const modeColorMap = new Map<ShapeMode,string>([
    [ ShapeMode.none   , fgColor ],
    [ ShapeMode.depend , dependColor ],
    [ ShapeMode.depend1, "Aqua" ],
    [ ShapeMode.depend2, "lime" ],
    [ ShapeMode.target , targetColor ],
    [ ShapeMode.target1, "orange" ],
    [ ShapeMode.target2, "magenta" ],
]);

/**
 * @brief 角記号の基準半径。単位はピクセル。
 */
export let Angle__radius1Pix = 20;

/**
 * @brief 角記号の表示種類数。
 */
export let Angle__numMarks = 5;

/**
 * @brief 外角の表示半径に加える基準半径の倍率。
 */
export let Angle__outerAngleScale = 2;

/**
 * @brief 通常の点の表示半径。単位はピクセル。
 */
export let Point__radiusPix = 4;
