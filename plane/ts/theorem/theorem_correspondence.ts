/** 定理側と作図側のID空間を分けた、クリックによる一対一の対応管理。 */
import type { Vec2 } from "@i18n";
import { Angle, LengthSymbol } from "../dimension_symbol";
import type { Env } from "../env";
import { Point } from "../shape";
import type { Shape } from "../shape";
import { Builder } from "../tool";
import type { View } from "../view";
import type { TheoremBrowserController } from "./theorem_browser";

export type TheoremCorrespondenceTarget = LengthSymbol | Angle | Point;
export type TheoremCorrespondenceSide = "theorem" | "drawing";
export type TheoremCorrespondence =
    | { readonly kind: "length_symbol"; readonly theoremId: string; readonly drawingId: string }
    | { readonly kind: "angle"; readonly theoremId: string; readonly drawingId: string }
    | { readonly kind: "point"; readonly theoremId: string; readonly drawingId: string };

export function isTheoremCorrespondenceTarget(shape: Shape | undefined): shape is TheoremCorrespondenceTarget {
    return shape instanceof LengthSymbol || shape instanceof Angle || shape instanceof Point;
}

function kind(target: TheoremCorrespondenceTarget): TheoremCorrespondence["kind"] {
    return target instanceof LengthSymbol ? "length_symbol" : target instanceof Angle ? "angle" : "point";
}

/** 図形や関係を変更せず、所属・種類・単射だけを確認する。 */
export class TheoremCorrespondenceState {
    private pending?: TheoremCorrespondenceTarget;
    private pairs: TheoremCorrespondence[] = [];
    error?: string;
    constructor(readonly drawingEnv: Env, readonly theoremEnv: Env) {
        if (drawingEnv === theoremEnv) throw new Error("定理と作図には別のEnvが必要です。");
    }
    get pendingTarget(): TheoremCorrespondenceTarget | undefined { return this.pending; }
    get correspondences(): readonly TheoremCorrespondence[] { return this.pairs.map(pair => ({ ...pair })); }
    private belongs(target: TheoremCorrespondenceTarget, env: Env): boolean {
        return !env.disposed && target.env === env && env.idMap.get(target.id) === target && env.view.allShapes().includes(target);
    }
    selectTheorem(target: TheoremCorrespondenceTarget): boolean {
        if (!isTheoremCorrespondenceTarget(target) || !this.belongs(target, this.theoremEnv)) { this.error = "定理の画面の寸法記号・角度・点を選んでください。"; return false; }
        this.pending = target;
        this.error = undefined;
        return true;
    }
    selectDrawing(target: TheoremCorrespondenceTarget): boolean {
        if (!isTheoremCorrespondenceTarget(target) || !this.belongs(target, this.drawingEnv)) { this.error = "作図画面の寸法記号・角度・点を選んでください。"; return false; }
        if (!this.pending || !this.belongs(this.pending, this.theoremEnv)) { this.error = "先に定理側の対象をクリックしてください。"; return false; }
        if (kind(this.pending) !== kind(target)) { this.error = "定理側と同じ種類の対象を選んでください。"; return false; }
        if (this.pairs.some(pair => pair.drawingId === target.id && pair.theoremId !== this.pending!.id)) { this.error = "この作図側の対象は別の対応で使用中です。"; return false; }
        const pair: TheoremCorrespondence = { kind: kind(target), theoremId: this.pending.id, drawingId: target.id };
        this.pairs = this.pairs.filter(previous => previous.theoremId !== pair.theoremId);
        this.pairs.push(pair);
        this.pending = undefined;
        this.error = undefined;
        return true;
    }
    remove(theoremId: string): void {
        this.pairs = this.pairs.filter(pair => pair.theoremId !== theoremId);
        if (this.pending?.id === theoremId) this.pending = undefined;
        this.error = undefined;
    }
    clear(): void { this.pending = undefined; this.pairs = []; this.error = undefined; }
    clearPending(): void { this.pending = undefined; this.error = undefined; }
}

/** クリック選択だけを行い、ドラッグで図形を移動しない。 */
export class TheoremCorrespondenceBuilder extends Builder {
    constructor(env: Env, readonly side: TheoremCorrespondenceSide, readonly controller: TheoremBrowserController) {
        super(env);
        if (env !== (side === "theorem" ? controller.preview.env : controller.drawingEnv)) throw new Error("対応指定ツールのEnvが違います。");
    }
    override async click(view: View, _position: Vec2, shape: Shape | undefined): Promise<void> {
        if (view.env !== this.env || !isTheoremCorrespondenceTarget(shape)) return;
        if (this.side === "theorem") this.controller.selectTheoremTarget(shape);
        else this.controller.selectDrawingTarget(shape);
    }
}
