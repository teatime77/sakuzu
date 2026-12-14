/** 現在の画面を使う座標変換と描画の補助。図形・ツールのクラスには依存しない。 */
import type { Vec2 } from "@i18n";
import type { Shape } from "./shape";
import { ViewState } from "./view_state";

export function fromXPixScale(pix : number) : number {
    return ViewState.View__current!.fromXPixScale(pix);
}

export function fromYPixScale(pix : number) : number {
    return ViewState.View__current!.fromYPixScale(pix);
}

export function toXPix(n : number) : number {
    return ViewState.View__current!.toXPix(n);
}

export function toYPix(n : number) : number {
    return ViewState.View__current!.toYPix(n);
}

export function toXPixScale(n : number) : number {
    return ViewState.View__current!.toXPixScale(n);
}

export function toYPixScale(n : number) : number {
    return ViewState.View__current!.toYPixScale(n);
}

export function drawLine(shape : Shape, p1 : Vec2, p2 : Vec2){
    ViewState.View__current!.drawLine(shape, p1, p2);
}
