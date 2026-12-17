/**
 * @file plane/ts/theorem/theorem_correspondence.ts
 * @brief 定理側と作図側のID空間を分けた、クリックによる一対一の対応管理。
 */
import type { Vec2 } from "@i18n";
import { Angle, LengthSymbol } from "../dimension_symbol";
import type { Env } from "../env";
import { Point } from "../shape";
import type { Shape } from "../shape";
import { Builder } from "../tool";
import type { View } from "../view";
import type { TheoremBrowserController } from "./theorem_browser";

/**
 * @brief 定理と作図で対応付けできる寸法記号・角・点。
 */
export type TheoremCorrespondenceTarget = LengthSymbol | Angle | Point;
/**
 * @brief 対応する要素を選択する定理側・作図側の区別。
 */
export type TheoremCorrespondenceSide = "theorem" | "drawing";
/**
 * @brief 定理側と作図側の同種の要素IDの組。
 */
export type TheoremCorrespondence =
    | {
    /**
     * @brief 対象や処理の種類を区別する文字列。
     */
    readonly kind: "length_symbol";
    /**
     * @brief 対応元となる定理側の要素ID。
     */
    readonly theoremId: string;
    /**
     * @brief 対応先となる通常作図側の要素ID。
     */
    readonly drawingId: string }
    | {
    /**
     * @brief 対象や処理の種類を区別する文字列。
     */
    readonly kind: "angle";
    /**
     * @brief 対応元となる定理側の要素ID。
     */
    readonly theoremId: string;
    /**
     * @brief 対応先となる通常作図側の要素ID。
     */
    readonly drawingId: string }
    | {
    /**
     * @brief 対象や処理の種類を区別する文字列。
     */
    readonly kind: "point";
    /**
     * @brief 対応元となる定理側の要素ID。
     */
    readonly theoremId: string;
    /**
     * @brief 対応先となる通常作図側の要素ID。
     */
    readonly drawingId: string };

/**
 * @brief 対応指定に使える寸法記号・角・点かを判定する。
 * @param shape 処理対象の図形。
 * @return 対応指定に使える寸法記号・角・点かを表す真偽値。
 */
export function isTheoremCorrespondenceTarget(shape: Shape | undefined): shape is TheoremCorrespondenceTarget {
    return shape instanceof LengthSymbol || shape instanceof Angle || shape instanceof Point;
}

/**
 * @brief 対応対象を寸法記号・角・点の種類へ分類する。
 * @param target 対応指定の対象となる図形と種別。
 * @return 対応対象を寸法記号・角・点の種類へ分類した結果。
 */
function kind(target: TheoremCorrespondenceTarget): TheoremCorrespondence["kind"] {
    return target instanceof LengthSymbol ? "length_symbol" : target instanceof Angle ? "angle" : "point";
}

/**
 * @brief 図形や関係を変更せず、所属・種類・単射だけを確認する。
 */
export class TheoremCorrespondenceState {
    /**
     * @brief 作図側の選択を待つ定理側の対象。
     */
    private pending?: TheoremCorrespondenceTarget;
    /**
     * @brief 明示的に指定した定理側と作図側の対応の組。
     */
    private pairs: TheoremCorrespondence[] = [];
    /**
     * @brief 入力または処理を受け付けられない理由の文字列。
     */
    error?: string;
    /**
     * @brief TheoremCorrespondenceStateの初期状態を、定義に必要な引数と参照から設定する。
     * @param drawingEnv 対応先となる通常作図側の環境。
     * @param theoremEnv 対応元となる定理側の環境。
     */
    constructor(
        /**
         * @brief 対応先となる通常作図側の環境。
         */
         readonly drawingEnv: Env,
        /**
         * @brief 対応元となる定理側の環境。
         */
         readonly theoremEnv: Env) {
        if (drawingEnv === theoremEnv) throw new Error("定理と作図には別のEnvが必要です。");
    }
    /**
     * @brief 作図側の選択を待っている定理側の要素を返す。
     * @return 対応指定する図形とその種別。取得・生成できない場合はundefined。
     */
    get pendingTarget(): TheoremCorrespondenceTarget | undefined { return this.pending; }
    /**
     * @brief 外部から内部の組を書き換えないよう、対応列をコピーして返す。
     * @return 処理対象の要素を並べた配列。
     */
    get correspondences(): readonly TheoremCorrespondence[] { return this.pairs.map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param pair 定理側と作図側の図形の対応。
         * @return 各要素を対応する値へ変換した結果。
         */
        pair => ({ ...pair })); }
    /**
     * @brief 対象が指定EnvのID対応表と現在の作図に属するかを確認する。
     * @param target 対応指定の対象となる図形と種別。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @return 対象が指定EnvのID対応表と現在の作図に属するかを表す真偽値。
     */
    private belongs(target: TheoremCorrespondenceTarget, env: Env): boolean {
        return !env.disposed && target.env === env && env.idMap.get(target.id) === target && env.view.allShapes().includes(target);
    }
    /**
     * @brief 対応可能な定理側要素を保留し、入力エラーを解除する。
     * @param target 対応指定の対象となる図形と種別。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    selectTheorem(target: TheoremCorrespondenceTarget): boolean {
        if (!isTheoremCorrespondenceTarget(target) || !this.belongs(target, this.theoremEnv)) { this.error = "定理の画面の寸法記号・角度・点を選んでください。"; return false; }
        this.pending = target;
        this.error = undefined;
        return true;
    }
    /**
     * @brief 作図側の所属・種類・重複を確認し、保留中の定理要素との対応を登録する。
     * @param target 対応指定の対象となる図形と種別。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    selectDrawing(target: TheoremCorrespondenceTarget): boolean {
        if (!isTheoremCorrespondenceTarget(target) || !this.belongs(target, this.drawingEnv)) { this.error = "作図画面の寸法記号・角度・点を選んでください。"; return false; }
        if (!this.pending || !this.belongs(this.pending, this.theoremEnv)) { this.error = "先に定理側の対象をクリックしてください。"; return false; }
        if (kind(this.pending) !== kind(target)) { this.error = "定理側と同じ種類の対象を選んでください。"; return false; }
        if (this.pairs.some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param pair 定理側と作図側の図形の対応。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            pair => pair.drawingId === target.id && pair.theoremId !== this.pending!.id)) { this.error = "この作図側の対象は別の対応で使用中です。"; return false; }
        const pair: TheoremCorrespondence = { kind: kind(target), theoremId: this.pending.id, drawingId: target.id };
        this.pairs = this.pairs.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param previous コールバックに渡された対象の要素。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            previous => previous.theoremId !== pair.theoremId);
        this.pairs.push(pair);
        this.pending = undefined;
        this.error = undefined;
        return true;
    }
    /**
     * @brief 配列から指定要素を一つ除く。存在確認が有効なら未登録時に例外を送出する。
     * @param theoremId 定理側の図形ID。
     */
    remove(theoremId: string): void {
        this.pairs = this.pairs.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param pair 定理側と作図側の図形の対応。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            pair => pair.theoremId !== theoremId);
        if (this.pending?.id === theoremId) this.pending = undefined;
        this.error = undefined;
    }
    /**
     * @brief 選択待ち・対応の組・入力エラーをすべて初期化する。
     */
    clear(): void { this.pending = undefined; this.pairs = []; this.error = undefined; }
    /**
     * @brief 対応済みの組を残し、選択待ちと入力エラーを解除する。
     */
    clearPending(): void { this.pending = undefined; this.error = undefined; }
}

/**
 * @brief クリック選択だけを行い、ドラッグで図形を移動しない。
 */
export class TheoremCorrespondenceBuilder extends Builder {
    /**
     * @brief TheoremCorrespondenceBuilderの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param side このツールが担当する定理側・作図側の区分。
     * @param controller 画面とモデルの操作をまとめる制御器。
     */
    constructor(env: Env,
        /**
         * @brief このツールが担当する定理側・作図側の区分。
         */
         readonly side: TheoremCorrespondenceSide,
        /**
         * @brief 画面とモデルの操作をまとめる制御器。
         */
         readonly controller: TheoremBrowserController) {
        super(env);
        if (env !== (side === "theorem" ? controller.preview.env : controller.drawingEnv)) throw new Error("対応指定ツールのEnvが違います。");
    }
    /**
     * @brief 対応可能な図形のクリックを、定理側または作図側の選択として制御器へ渡す。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param _position 操作位置。この実装では使用しない。
     * @param shape 処理対象の図形。
     */
    override async click(view: View, _position: Vec2, shape: Shape | undefined): Promise<void> {
        if (view.env !== this.env || !isTheoremCorrespondenceTarget(shape)) return;
        if (this.side === "theorem") this.controller.selectTheoremTarget(shape);
        else this.controller.selectDrawingTarget(shape);
    }
}
