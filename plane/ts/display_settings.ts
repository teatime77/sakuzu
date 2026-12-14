/** 図形・記号の表示設定と強調時の表示。 */
import { fgColor } from "@layout";
import { ShapeMode } from "./enums";
import { ViewState } from "./view_state";

export function getModeColor(mode : ShapeMode) : string {
    return modeColorMap.get(mode)!;
}

export function modePointRadius(mode : ShapeMode) : number {
    return (mode == ShapeMode.none ? 1 : 2) * ViewState.Point__radius!;
}

export function modeLineWidth(mode : ShapeMode) : number {
    return (mode == ShapeMode.none ? defaultLineWidth : OverLineWidth);
}

export const NotationState = {
    Angle__RightAngleMark : 0,
    Angle__DefaultAngleMark : 1,
    LengthSymbol__DefaultLengthKind : 0,
};

export const dependColor = "blue";

export const targetColor = "red";

export const defaultLineWidth = 3;

export const OverLineWidth = 5;

export const modeColorMap = new Map<ShapeMode,string>([
    [ ShapeMode.none   , fgColor ],
    [ ShapeMode.depend , dependColor ],
    [ ShapeMode.depend1, "Aqua" ],
    [ ShapeMode.depend2, "lime" ],
    [ ShapeMode.target , targetColor ],
    [ ShapeMode.target1, "orange" ],
    [ ShapeMode.target2, "magenta" ],
]);

export let Angle__radius1Pix = 20;

export let Angle__numMarks = 5;

export let Angle__outerAngleScale = 2;

export let Point__radiusPix = 4;
