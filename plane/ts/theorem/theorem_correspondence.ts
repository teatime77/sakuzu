/** 定理側と作図側のID空間を分けた、クリックによる一対一の対応管理。 */
import type { Vec2 } from "@i18n";
import { Angle, LengthSymbol } from "../dimension_symbol";
import type { Env } from "../env";
import { Point } from "../shape";
import type { Shape } from "../shape";
import { Builder } from "../tool";
import type { View } from "../view";
import type { TheoremBrowserController } from "./theorem_browser";

/**
 * 定理と作図で対応付けできる寸法記号・角・点。
 */
export type TheoremCorrespondenceTarget = LengthSymbol | Angle | Point;
/**
 * 対応する要素を選択する定理側・作図側の区別。
 */
export type TheoremCorrespondenceSide = "theorem" | "drawing";
/**
 * 定理側と作図側の同種の要素IDの組。
 */
export type TheoremCorrespondence =
    | {
    /**
     * 対象や処理の種類を区別する文字列。
     */
    readonly kind: "length_symbol";
    /**
     * 対応元となる定理側の要素ID。
     */
    readonly theoremId: string;
    /**
     * 対応先となる通常作図側の要素ID。
     */
    readonly drawingId: string }
    | {
    /**
     * 対象や処理の種類を区別する文字列。
     */
    readonly kind: "angle";
    /**
     * 対応元となる定理側の要素ID。
     */
    readonly theoremId: string;
    /**
     * 対応先となる通常作図側の要素ID。
     */
    readonly drawingId: string }
    | {
    /**
     * 対象や処理の種類を区別する文字列。
     */
    readonly kind: "point";
    /**
     * 対応元となる定理側の要素ID。
     */
    readonly theoremId: string;
    /**
     * 対応先となる通常作図側の要素ID。
     */
    readonly drawingId: string };

/**
 * 対応指定に使える寸法記号・角・点かを判定する。
 */
export function isTheoremCorrespondenceTarget(shape: Shape | undefined): shape is TheoremCorrespondenceTarget {
    return shape instanceof LengthSymbol || shape instanceof Angle || shape instanceof Point;
}

/**
 * 対応対象を寸法記号・角・点の種類へ分類する。
 */
function kind(target: TheoremCorrespondenceTarget): TheoremCorrespondence["kind"] {
    return target instanceof LengthSymbol ? "length_symbol" : target instanceof Angle ? "angle" : "point";
}

/** 図形や関係を変更せず、所属・種類・単射だけを確認する。 */
export class TheoremCorrespondenceState {
    /**
     * 作図側の選択を待つ定理側の対象。
     */
    private pending?: TheoremCorrespondenceTarget;
    /**
     * 明示的に指定した定理側と作図側の対応の組。
     */
    private pairs: TheoremCorrespondence[] = [];
    /**
     * 入力または処理を受け付けられない理由の文字列。
     */
    error?: string;
    /**
     * TheoremCorrespondenceStateの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** 対応先となる通常作図側の環境。 */ readonly drawingEnv: Env, /** 対応元となる定理側の環境。 */ readonly theoremEnv: Env) {
        if (drawingEnv === theoremEnv) throw new Error("定理と作図には別のEnvが必要です。");
    }
    /**
     * 作図側の選択を待っている定理側の要素を返す。
     */
    get pendingTarget(): TheoremCorrespondenceTarget | undefined { return this.pending; }
    /**
     * 外部から内部の組を書き換えないよう、対応列をコピーして返す。
     */
    get correspondences(): readonly TheoremCorrespondence[] { return this.pairs.map(pair => ({ ...pair })); }
    /**
     * 対象が指定EnvのID対応表と現在の作図に属するかを確認する。
     */
    private belongs(target: TheoremCorrespondenceTarget, env: Env): boolean {
        return !env.disposed && target.env === env && env.idMap.get(target.id) === target && env.view.allShapes().includes(target);
    }
    /**
     * 対応可能な定理側要素を保留し、入力エラーを解除する。
     */
    selectTheorem(target: TheoremCorrespondenceTarget): boolean {
        if (!isTheoremCorrespondenceTarget(target) || !this.belongs(target, this.theoremEnv)) { this.error = "定理の画面の寸法記号・角度・点を選んでください。"; return false; }
        this.pending = target;
        this.error = undefined;
        return true;
    }
    /**
     * 作図側の所属・種類・重複を確認し、保留中の定理要素との対応を登録する。
     */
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
    /**
     * 配列から指定要素を一つ除く。存在確認が有効なら未登録時に例外を送出する。
     */
    remove(theoremId: string): void {
        this.pairs = this.pairs.filter(pair => pair.theoremId !== theoremId);
        if (this.pending?.id === theoremId) this.pending = undefined;
        this.error = undefined;
    }
    /**
     * 選択待ち・対応の組・入力エラーをすべて初期化する。
     */
    clear(): void { this.pending = undefined; this.pairs = []; this.error = undefined; }
    /**
     * 対応済みの組を残し、選択待ちと入力エラーを解除する。
     */
    clearPending(): void { this.pending = undefined; this.error = undefined; }
}

/** クリック選択だけを行い、ドラッグで図形を移動しない。 */
export class TheoremCorrespondenceBuilder extends Builder {
    /**
     * TheoremCorrespondenceBuilderの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, /** このツールが担当する定理側・作図側の区分。 */ readonly side: TheoremCorrespondenceSide, /** 画面とモデルの操作をまとめる制御器。 */ readonly controller: TheoremBrowserController) {
        super(env);
        if (env !== (side === "theorem" ? controller.preview.env : controller.drawingEnv)) throw new Error("対応指定ツールのEnvが違います。");
    }
    /**
     * 対応可能な図形のクリックを、定理側または作図側の選択として制御器へ渡す。
     */
    override async click(view: View, _position: Vec2, shape: Shape | undefined): Promise<void> {
        if (view.env !== this.env || !isTheoremCorrespondenceTarget(shape)) return;
        if (this.side === "theorem") this.controller.selectTheoremTarget(shape);
        else this.controller.selectDrawingTarget(shape);
    }
}
