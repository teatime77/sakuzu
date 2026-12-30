/**
 * @file plane/ts/random_problem_generator.ts
 * @brief ランダム結合グラフ作図・逐次ランダム拘束・矛盾検出・不変性質探索によるテンプレート非依存の自律問題生成コアを提供する。
 */
import { PlayMode, Vec2 } from "@i18n";
import { Angle, LengthSymbol } from "./dimension_symbol";
import { LineKind, PseudoEquationKind } from "./enums";
import type { Env } from "./env";
import { ArcArcIntersection, LineArcIntersection } from "./geometry";
import { distanceFromLine } from "./geometry_math";
import { ClickShape, EnumSelection, loadOperationsJSON, Operation, PropertySetting, ToolSelection } from "./operation";
import { PlayBack } from "./playback";
import {
    findPropertyCandidates,
    GeometricPropertyKind,
    getMovablePoints,
    getRegisteredConstraints,
    holdsPropertyCandidate,
    LengthRatioCandidate,
    perturbMovablePoints,
    PropertyCandidate,
    PropertyVerificationResult,
    restorePointPositions,
    snapshotPointPositions,
    verifyAllConstraintsHold,
    verifyPropertyInvariance,
} from "./property_discovery";
import { getParallelLines, isEqualAngle, isEqualLength, isPerpendicular } from "./relations";
import { AbstractLine, CircleArc, LineByPoints, Point, Shape } from "./shape";
import { evaluateTheoremGoals, extractTheoremGoals } from "./theorem_goal";
import type { View } from "./view";

/**
 * @brief ランダム結合グラフ生成の難易度指定を表す。
 */
export type RandomGraphDifficulty = "small" | "medium" | "large" | "mixed";

/**
 * @brief 具体的な難易度段階を表す。
 */
export type ConcreteRandomGraphDifficulty = "small" | "medium" | "large";

/**
 * @brief ヘッドレスまたはUI上の作図環境ハンドルを表す。
 */
export interface RandomGraphEnvHandle {
    /**
     * @brief 作図環境本体。
     */
    readonly env: Env;
    /**
     * @brief 作図ビュー本体。
     */
    readonly view: View;
    /**
     * @brief 環境の破棄処理。
     */
    dispose(): void;
}

/**
 * @brief sakuzuの操作列JSONの1エントリを表す。
 */
export type RandomGraphOperationJson =
    | {
        /**
         * @brief 操作種別。
         */
        readonly op: "tool";
        /**
         * @brief ツール名。
         */
        readonly name: string;
    }
    | {
        /**
         * @brief 操作種別。
         */
        readonly op: "click";
        /**
         * @brief クリックX座標。
         */
        readonly x: number;
        /**
         * @brief クリックY座標。
         */
        readonly y: number;
        /**
         * @brief 対象図形ID。
         */
        readonly shapeId?: string;
    }
    | {
        /**
         * @brief 操作種別。
         */
        readonly op: "enum";
        /**
         * @brief 列挙選択値。
         */
        readonly value: number;
    }
    | {
        /**
         * @brief 操作種別。
         */
        readonly op: "property";
        /**
         * @brief 対象図形ID。
         */
        readonly id: string;
        /**
         * @brief プロパティ名。
         */
        readonly name: string;
        /**
         * @brief 設定値。
         */
        readonly value: string | number;
    };

/**
 * @brief 難易度ごとの生成サイズと拘束数の目安を表す。
 */
export interface RandomGraphDifficultyPreset {
    /**
     * @brief 初期自由点数の最小値。
     */
    readonly minInitPoints: number;
    /**
     * @brief 初期自由点数の最大値。
     */
    readonly maxInitPoints: number;
    /**
     * @brief 追加線分数の最小値。
     */
    readonly minSegments: number;
    /**
     * @brief 追加線分数の最大値。
     */
    readonly maxSegments: number;
    /**
     * @brief 追加円数の最小値。
     */
    readonly minCircles: number;
    /**
     * @brief 追加円数の最大値。
     */
    readonly maxCircles: number;
    /**
     * @brief 追加交点・線上点・円周上点ステップの最小値。
     */
    readonly minExtraPoints: number;
    /**
     * @brief 追加交点・線上点・円周上点ステップの最大値。
     */
    readonly maxExtraPoints: number;
    /**
     * @brief 目標拘束数の最小値。
     */
    readonly minConstraints: number;
    /**
     * @brief 目標拘束数の最大値。
     */
    readonly maxConstraints: number;
    /**
     * @brief 付与する角記号の上限数。
     */
    readonly maxAngles: number;
}

/**
 * @brief 難易度別の既定プリセット一覧。
 */
export const RANDOM_GRAPH_DIFFICULTY_PRESETS: Record<ConcreteRandomGraphDifficulty, RandomGraphDifficultyPreset> = {
    small: {
        minInitPoints: 2,
        maxInitPoints: 4,
        minSegments: 2,
        maxSegments: 5,
        minCircles: 0,
        maxCircles: 1,
        minExtraPoints: 0,
        maxExtraPoints: 2,
        minConstraints: 1,
        maxConstraints: 2,
        maxAngles: 10,
    },
    medium: {
        minInitPoints: 4,
        maxInitPoints: 5,
        minSegments: 5,
        maxSegments: 8,
        minCircles: 1,
        maxCircles: 2,
        minExtraPoints: 1,
        maxExtraPoints: 3,
        minConstraints: 2,
        maxConstraints: 3,
        maxAngles: 14,
    },
    large: {
        minInitPoints: 5,
        maxInitPoints: 6,
        minSegments: 7,
        maxSegments: 11,
        minCircles: 1,
        maxCircles: 2,
        minExtraPoints: 2,
        maxExtraPoints: 4,
        minConstraints: 2,
        maxConstraints: 4,
        maxAngles: 18,
    },
};

/**
 * @brief 1試行分のランダム結合グラフ問題生成オプションを表す。
 */
export interface RandomGraphAttemptOptions {
    /**
     * @brief 独立した作図環境を生成するファクトリ関数。
     */
    readonly createEnv: () => Promise<RandomGraphEnvHandle>;
    /**
     * @brief 試行ごとの決定論的乱数シード。
     */
    readonly attemptSeed: number;
    /**
     * @brief 難易度指定。
     */
    readonly difficulty: RandomGraphDifficulty;
    /**
     * @brief 抽出対象とする幾何性質の種別一覧。
     */
    readonly kinds: GeometricPropertyKind[];
    /**
     * @brief 恒常性検証の微小移動試行数。
     */
    readonly trials?: number;
    /**
     * @brief 恒常性検証の微小移動比率。
     */
    readonly ratio?: number;
    /**
     * @brief 1つの作図から採用する最大問題数。
     */
    readonly maxPerConstruction?: number;
}

/**
 * @brief 往復検証を通過した自動生成問題の1件を表す。
 */
export interface GeneratedRandomProblem {
    /**
     * @brief 生成方式と難易度を表す識別ラベル。
     */
    readonly template: string;
    /**
     * @brief 実際に選ばれた難易度。
     */
    readonly difficulty: ConcreteRandomGraphDifficulty;
    /**
     * @brief 主張となる幾何性質種別。
     */
    readonly propertyKind: GeometricPropertyKind;
    /**
     * @brief 候補優先度スコア。
     */
    readonly priority: number;
    /**
     * @brief 恒常性検証で成立した有効試行数。
     */
    readonly validTrials: number;
    /**
     * @brief 候補性質が維持された試行数。
     */
    readonly passedTrials: number;
    /**
     * @brief 仮定へ採用された拘束数。
     */
    readonly constraintCount: number;
    /**
     * @brief 仮定へ採用された拘束種別一覧。
     */
    readonly constraintKinds: string[];
    /**
     * @brief 重複排除用の署名キー。
     */
    readonly dedupKey: string;
    /**
     * @brief eval_visual_student.py互換の作図JSONオブジェクト。
     */
    readonly drawingJson: Record<string, unknown>;
}

/**
 * @brief 1試行分のランダム結合グラフ問題生成結果を表す。
 */
export type RandomGraphAttemptResult =
    | {
        /**
         * @brief 成功フラグ。
         */
        readonly ok: true;
        /**
         * @brief 生成された検証済み問題一覧。
         */
        readonly problems: GeneratedRandomProblem[];
    }
    | {
        /**
         * @brief 失敗フラグ。
         */
        readonly ok: false;
        /**
         * @brief 棄却または失敗理由。
         */
        readonly error: string;
    };

/**
 * @brief 目標マーカー操作列の生成結果を表す。
 */
interface GoalMarkerPlan {
    /**
     * @brief 目標マーカーの操作列。
     */
    readonly ops: RandomGraphOperationJson[];
    /**
     * @brief 主張図形ID一覧。
     */
    readonly conclusionIds: string[];
    /**
     * @brief 重複判定用の署名。
     */
    readonly sig: string;
}

/**
 * @brief 逐次拘束の試行候補を表す。
 */
interface ConstraintTrialCandidate {
    /**
     * @brief 拘束の種別ラベル。
     */
    readonly kindLabel: string;
    /**
     * @brief 拘束を適用するための操作列。
     */
    readonly ops: RandomGraphOperationJson[];
}

/**
 * @brief 数値を小数第4位へ丸める。
 * @param n 対象数値。
 * @return 丸めた数値。
 */
function round4(n: number): number {
    return Number(Number(n).toFixed(4));
}

/**
 * @brief シード付きの決定論的乱数生成器を作成する。
 * @param seed 乱数シード。
 * @return 0以上1未満の乱数を返す関数。
 */
function createRng(seed: number): () => number {
    let state = (seed >>> 0) || 1;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * @brief 指定範囲の実数乱数を生成する。
 * @param rng 乱数生成器。
 * @param min 最小値。
 * @param max 最大値。
 * @return min以上max未満の実数。
 */
function randRange(rng: () => number, min: number, max: number): number {
    return min + (max - min) * rng();
}

/**
 * @brief 指定範囲の整数乱数を生成する。
 * @param rng 乱数生成器。
 * @param min 最小値（含む）。
 * @param max 最大値（含む）。
 * @return min以上max以下の整数。
 */
function randInt(rng: () => number, min: number, max: number): number {
    if (max <= min) {
        return min;
    }
    return min + Math.floor(rng() * (max - min + 1));
}

/**
 * @brief 配列をFisher-Yates法でシャッフルしたコピーを返す。
 * @param items 元の配列。
 * @param rng 乱数生成器。
 * @return シャッフルされた新しい配列。
 */
function shuffleCopy<T>(items: readonly T[], rng: () => number): T[] {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = out[i];
        out[i] = out[j];
        out[j] = tmp;
    }
    return out;
}

/**
 * @brief 操作JSON1件からOperationインスタンスを生成する。
 * @param env 対象の作図環境。
 * @param opData 操作JSON。
 * @return 生成したOperationインスタンス。
 */
function instantiateOp(env: Env, opData: RandomGraphOperationJson): Operation {
    switch (opData.op) {
        case "click": {
            return new ClickShape(env, new Vec2(opData.x, opData.y), opData.shapeId);
        }
        case "tool": {
            return new ToolSelection(env, opData.name);
        }
        case "enum": {
            return new EnumSelection(env, opData.value);
        }
        case "property": {
            return new PropertySetting(env, opData.id, opData.name, opData.value);
        }
    }
}

/**
 * @brief 操作列バッチを作図環境へサイレント実行し、記録配列へ追記する。
 * @param env 対象の作図環境。
 * @param view 対象の作図ビュー。
 * @param recordedOps 実行済み操作列の記録配列。
 * @param batchJson 追加実行する操作列。
 */
async function runOpsBatch(
    env: Env,
    view: View,
    recordedOps: RandomGraphOperationJson[],
    batchJson: readonly RandomGraphOperationJson[]
): Promise<void> {
    const ops = batchJson.map(
        /**
         * @brief 操作JSONを実体化する。
         * @param opData 操作JSON。
         * @return 実体化したOperation。
         */
        (opData) => {
            return instantiateOp(env, opData);
        }
    );
    env.playback.View__isPlayBack = true;
    env.setPlayMode(PlayMode.fastForward);
    const pb = new PlayBack(env, view, ops);
    env.playback.playBackOperations = pb;
    while (!pb.done()) {
        await pb.stepSilent();
    }
    env.playback.View__isPlayBack = false;
    env.setPlayMode(PlayMode.stop);
    env.playback.playBackOperations = undefined;
    for (const opJson of batchJson) {
        recordedOps.push(opJson);
    }
}

/**
 * @brief 新規環境へ指定操作列を先頭から再生して復元する。
 * @param createEnv 環境ファクトリ関数。
 * @param opsJson 再生する操作列。
 * @return 再生完了後の作図環境ハンドル。
 */
async function replayOpsInFreshEnv(
    createEnv: () => Promise<RandomGraphEnvHandle>,
    opsJson: readonly RandomGraphOperationJson[]
): Promise<RandomGraphEnvHandle> {
    const handle = await createEnv();
    try {
        const scratch: RandomGraphOperationJson[] = [];
        if (opsJson.length > 0) {
            await runOpsBatch(handle.env, handle.view, scratch, opsJson);
        }
        return handle;
    }
    catch (err) {
        handle.dispose();
        throw err;
    }
}

/**
 * @brief 任意図形をクリックするための代表座標を求める。
 * @param shape 対象図形。
 * @return クリック代表座標。
 */
function clickPosForShape(shape: Shape): Vec2 {
    if (shape instanceof Point) {
        return shape.position;
    }
    if (shape instanceof LengthSymbol) {
        return shape.pointA.position.add(shape.pointB.position).mul(0.5);
    }
    if (shape instanceof Angle) {
        const [start, end] = shape.startEndAngle();
        const twoPi = 2 * Math.PI;
        const span = (((end - start) % twoPi) + twoPi) % twoPi;
        const mid = start + span * 0.5;
        return shape.intersection.position.add(new Vec2(Math.cos(mid) * 0.35, Math.sin(mid) * 0.35));
    }
    if (shape instanceof LineByPoints) {
        return shape.pointA.position.add(shape.pointB.position).mul(0.5);
    }
    if (shape instanceof AbstractLine) {
        return shape.pointA.position.add(shape.e.mul(0.5));
    }
    if (shape instanceof CircleArc) {
        const r = shape.radius();
        return shape.center.position.add(new Vec2(r, 0));
    }
    return new Vec2(0, 0);
}

/**
 * @brief 2点を通る既存の直線または線分を検索する。
 * @param env 対象の作図環境。
 * @param p1 一方の点。
 * @param p2 他方の点。
 * @return 該当する線要素。存在しなければundefined。
 */
function findLineThroughPoints(env: Env, p1: Point, p2: Point): AbstractLine | undefined {
    if (env.view == undefined) {
        return undefined;
    }
    const shapes = env.view.allRealShapes();
    for (const sh of shapes) {
        if (!sh.visible || !(sh instanceof AbstractLine)) {
            continue;
        }
        if (sh.includesPoint(p1) && sh.includesPoint(p2)) {
            return sh;
        }
    }
    for (const sh of shapes) {
        if (!sh.visible || !(sh instanceof AbstractLine)) {
            continue;
        }
        const len = sh.e.len();
        if (len <= 1e-8) {
            continue;
        }
        const normal = sh.e.unit().rot90();
        const d1 = distanceFromLine(normal, sh.pointA.position, p1.position);
        const d2 = distanceFromLine(normal, sh.pointA.position, p2.position);
        if (d1 < 1e-3 && d2 < 1e-3) {
            return sh;
        }
    }
    return undefined;
}

/**
 * @brief 環境内のすべての実点について座標範囲と最小点間距離などの幾何品質を検査する。
 * @param env 対象の作図環境。
 * @param minPointDist 許容する最小点間距離。
 * @return すべての点・線・円が非縮退かつ画面内であればtrue。
 */
function checkEnvGeometryQuality(env: Env, minPointDist = 0.28): boolean {
    if (env.view == undefined) {
        return false;
    }
    const shapes = env.view.allRealShapes();
    const pts: Point[] = [];
    for (const s of shapes) {
        if (s instanceof Point) {
            const { x, y } = s.position;
            if (!Number.isFinite(x) || !Number.isFinite(y)) {
                return false;
            }
            if (Math.abs(x) > 5.2 || Math.abs(y) > 2.65) {
                return false;
            }
            pts.push(s);
        }
        else if (s instanceof AbstractLine) {
            if (!Number.isFinite(s.e.x) || !Number.isFinite(s.e.y) || s.e.len() <= 1e-6) {
                return false;
            }
        }
        else if (s instanceof CircleArc) {
            const r = s.radius();
            if (!Number.isFinite(r) || r < 0.35 || r > 3.2) {
                return false;
            }
        }
    }
    for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
            if (pts[i].position.distance(pts[j].position) < minPointDist) {
                return false;
            }
        }
    }
    return true;
}

/**
 * @brief 2点に対する無順序の識別キーを作成する。
 * @param idA 一方のID。
 * @param idB 他方のID。
 * @return 正規化されたペアキー。
 */
function unorderedKey(idA: string, idB: string): string {
    if (idA <= idB) {
        return `${idA}:${idB}`;
    }
    else {
        return `${idB}:${idA}`;
    }
}

/**
 * @brief Stage 1: 接続性を保ちながらランダム結合グラフを作図し、操作列を返す。
 * @param createEnv 環境ファクトリ関数。
 * @param preset 難易度プリセット。
 * @param rng 乱数生成器。
 * @return 構築済み環境ハンドルと記録操作列。構築に失敗した場合はundefined。
 */
async function buildRandomConnectedGraph(
    createEnv: () => Promise<RandomGraphEnvHandle>,
    preset: RandomGraphDifficultyPreset,
    rng: () => number
): Promise<{ readonly handle: RandomGraphEnvHandle; readonly ops: RandomGraphOperationJson[] } | undefined> {
    let handle = await createEnv();
    let ops: RandomGraphOperationJson[] = [];

    const tryApplyStep = async (
        stepOps: readonly RandomGraphOperationJson[],
        validate?: (env: Env, beforeCount: number) => boolean
    ): Promise<boolean> => {
        const candidateOps = ops.concat(stepOps);
        let nextHandle: RandomGraphEnvHandle | undefined;
        try {
            const beforeCount = handle.view.shapes.length;
            nextHandle = await replayOpsInFreshEnv(createEnv, candidateOps);
            if (!checkEnvGeometryQuality(nextHandle.env, 0.28)) {
                nextHandle.dispose();
                return false;
            }
            if (validate !== undefined && !validate(nextHandle.env, beforeCount)) {
                nextHandle.dispose();
                return false;
            }
            handle.dispose();
            handle = nextHandle;
            ops = candidateOps;
            return true;
        }
        catch {
            if (nextHandle !== undefined) {
                nextHandle.dispose();
            }
            return false;
        }
    };

    try {
        // 1. 初期自由点の配置（2〜N個、適度な間隔を保つ）
        const initPointCount = randInt(rng, preset.minInitPoints, preset.maxInitPoints);
        const initCoords: Vec2[] = [];
        for (let k = 0; k < initPointCount; k++) {
            let placed = false;
            for (let tries = 0; tries < 25; tries++) {
                const x = round4(randRange(rng, -3.6, 3.6));
                const y = round4(randRange(rng, -1.9, 1.9));
                const cand = new Vec2(x, y);
                let farEnough = true;
                for (const prev of initCoords) {
                    if (prev.distance(cand) < 0.95) {
                        farEnough = false;
                        break;
                    }
                }
                if (!farEnough) {
                    continue;
                }
                const ok = await tryApplyStep(
                    [
                        { op: "tool", name: "PointBuilder" },
                        { op: "click", x, y },
                    ],
                    (env, beforeCount) => {
                        return env.view != undefined && env.view.shapes.length > beforeCount;
                    }
                );
                if (ok) {
                    initCoords.push(cand);
                    placed = true;
                    break;
                }
            }
            if (!placed && initCoords.length < 2) {
                handle.dispose();
                return undefined;
            }
        }

        // 2. 全初期点が連結になるように全域木（スパニングパス）の線分を張る（閉路は必須にしない）
        const getPoints = (): Point[] => {
            return handle.view.allRealShapes().filter(
                /**
                 * @brief 点要素のみ抽出する。
                 * @param s 対象図形。
                 * @return 点ならtrue。
                 */
                (s): s is Point => {
                    return s instanceof Point;
                }
            );
        };

        const getLines = (): AbstractLine[] => {
            return handle.view.allRealShapes().filter(
                /**
                 * @brief 線要素のみ抽出する。
                 * @param s 対象図形。
                 * @return 線ならtrue。
                 */
                (s): s is AbstractLine => {
                    return s instanceof AbstractLine;
                }
            );
        };

        const getCircles = (): CircleArc[] => {
            return handle.view.allRealShapes().filter(
                /**
                 * @brief 円要素のみ抽出する。
                 * @param s 対象図形。
                 * @return 円ならtrue。
                 */
                (s): s is CircleArc => {
                    return s instanceof CircleArc;
                }
            );
        };

        const initPts = getPoints();
        if (initPts.length < 2) {
            handle.dispose();
            return undefined;
        }

        let segmentsAdded = 0;
        const targetSegments = randInt(rng, preset.minSegments, preset.maxSegments);
        for (let i = 1; i < initPts.length; i++) {
            const targetPt = initPts[i];
            const prevCandidates = initPts.slice(0, i);
            const anchorPt = prevCandidates[Math.floor(rng() * prevCandidates.length)];
            const ok = await tryApplyStep(
                [
                    { op: "tool", name: "LineSegmentBuilder" },
                    { op: "click", x: round4(anchorPt.position.x), y: round4(anchorPt.position.y), shapeId: anchorPt.id },
                    { op: "click", x: round4(targetPt.position.x), y: round4(targetPt.position.y), shapeId: targetPt.id },
                ],
                (env, beforeCount) => {
                    return env.view != undefined && env.view.shapes.slice(beforeCount).some(
                        /**
                         * @brief 線分が追加されたか調べる。
                         * @param s 追加図形。
                         * @return 線要素ならtrue。
                         */
                        (s) => {
                            return s instanceof AbstractLine;
                        }
                    );
                }
            );
            if (ok) {
                segmentsAdded++;
            }
        }
        if (segmentsAdded === 0) {
            handle.dispose();
            return undefined;
        }

        // 3. 円の追加（既存点を中心・通過点とする）
        const targetCircles = randInt(rng, preset.minCircles, preset.maxCircles);
        let circlesAdded = 0;
        const seenCircleKeys = new Set<string>();
        for (let attempt = 0; attempt < targetCircles * 6 && circlesAdded < targetCircles; attempt++) {
            const pts = getPoints();
            if (pts.length < 2) {
                break;
            }
            const center = pts[Math.floor(rng() * pts.length)];
            const edge = pts[Math.floor(rng() * pts.length)];
            if (center === edge) {
                continue;
            }
            const radius = center.position.distance(edge.position);
            if (radius < 0.45 || radius > 2.6) {
                continue;
            }
            const cKey = `${center.id}:${Math.round(radius * 100)}`;
            if (seenCircleKeys.has(cKey)) {
                continue;
            }
            const ok = await tryApplyStep(
                [
                    { op: "tool", name: "CircleByPointBuilder" },
                    { op: "click", x: round4(center.position.x), y: round4(center.position.y), shapeId: center.id },
                    { op: "click", x: round4(edge.position.x), y: round4(edge.position.y), shapeId: edge.id },
                ],
                (env, beforeCount) => {
                    return env.view != undefined && env.view.shapes.slice(beforeCount).some(
                        /**
                         * @brief 円が追加されたか調べる。
                         * @param s 追加図形。
                         * @return 円要素ならtrue。
                         */
                        (s) => {
                            return s instanceof CircleArc;
                        }
                    );
                }
            );
            if (ok) {
                seenCircleKeys.add(cKey);
                circlesAdded++;
            }
        }

        // 4. 追加点（線上点・円周上点・交点）の追加で結合密度を高める
        const targetExtraPoints = randInt(rng, preset.minExtraPoints, preset.maxExtraPoints);
        let extraPointsAdded = 0;
        for (let attempt = 0; attempt < targetExtraPoints * 6 && extraPointsAdded < targetExtraPoints; attempt++) {
            const lines = getLines();
            const circles = getCircles();
            const roll = rng();

            if (roll < 0.45 && (lines.length + circles.length >= 2)) {
                // 交点の追加（線分・円の組から選択）
                const carriers: (AbstractLine | CircleArc)[] = [...lines, ...circles];
                const s1 = carriers[Math.floor(rng() * carriers.length)];
                const s2 = carriers[Math.floor(rng() * carriers.length)];
                if (s1 === s2) {
                    continue;
                }
                const p1 = clickPosForShape(s1);
                const p2 = clickPosForShape(s2);
                const ok = await tryApplyStep(
                    [
                        { op: "tool", name: "IntersectionBuilder" },
                        { op: "click", x: round4(p1.x), y: round4(p1.y), shapeId: s1.id },
                        { op: "click", x: round4(p2.x), y: round4(p2.y), shapeId: s2.id },
                    ],
                    (env, beforeCount) => {
                        if (env.view == undefined) {
                            return false;
                        }
                        return env.view.shapes.slice(beforeCount).some(
                            /**
                             * @brief 交点図形が追加されたか調べる。
                             * @param s 追加図形。
                             * @return 点または交点要素ならtrue。
                             */
                            (s) => {
                                return s instanceof Point || s instanceof LineArcIntersection || s instanceof ArcArcIntersection;
                            }
                        );
                    }
                );
                if (ok) {
                    extraPointsAdded++;
                }
            }
            else if (roll < 0.75 && circles.length > 0) {
                // 円周上の点を追加
                const c = circles[Math.floor(rng() * circles.length)];
                const r = c.radius();
                const theta = randRange(rng, 0, Math.PI * 2);
                const pos = c.center.position.add(new Vec2(Math.cos(theta) * r, Math.sin(theta) * r));
                const ok = await tryApplyStep(
                    [
                        { op: "tool", name: "PointBuilder" },
                        { op: "click", x: round4(pos.x), y: round4(pos.y), shapeId: c.id },
                    ],
                    (env, beforeCount) => {
                        return env.view != undefined && env.view.shapes.slice(beforeCount).some(
                            /**
                             * @brief 点が追加されたか調べる。
                             * @param s 追加図形。
                             * @return 点ならtrue。
                             */
                            (s) => {
                                return s instanceof Point;
                            }
                        );
                    }
                );
                if (ok) {
                    extraPointsAdded++;
                }
            }
            else if (lines.length > 0) {
                // 線上点を追加
                const ln = lines[Math.floor(rng() * lines.length)];
                let pos: Vec2;
                if (ln instanceof LineByPoints) {
                    const t = randRange(rng, 0.22, 0.78);
                    pos = ln.pointA.position.add(ln.pointB.position.sub(ln.pointA.position).mul(t));
                }
                else {
                    const t = randRange(rng, -1.2, 1.2);
                    pos = ln.pointA.position.add(ln.e.mul(t));
                }
                const ok = await tryApplyStep(
                    [
                        { op: "tool", name: "PointBuilder" },
                        { op: "click", x: round4(pos.x), y: round4(pos.y), shapeId: ln.id },
                    ],
                    (env, beforeCount) => {
                        return env.view != undefined && env.view.shapes.slice(beforeCount).some(
                            /**
                             * @brief 点が追加されたか調べる。
                             * @param s 追加図形。
                             * @return 点ならtrue。
                             */
                            (s) => {
                                return s instanceof Point;
                            }
                        );
                    }
                );
                if (ok) {
                    extraPointsAdded++;
                }
            }
        }

        // 5. 追加の線分を既存頂点ペアから結ぶ（交差や閉路も自然に生成される）
        for (let attempt = 0; attempt < targetSegments * 6 && segmentsAdded < targetSegments; attempt++) {
            const pts = getPoints();
            if (pts.length < 2) {
                break;
            }
            const p1 = pts[Math.floor(rng() * pts.length)];
            const p2 = pts[Math.floor(rng() * pts.length)];
            if (p1 === p2) {
                continue;
            }
            if (p1.position.distance(p2.position) < 0.35) {
                continue;
            }
            if (findLineThroughPoints(handle.env, p1, p2) !== undefined) {
                continue;
            }
            const ok = await tryApplyStep(
                [
                    { op: "tool", name: "LineSegmentBuilder" },
                    { op: "click", x: round4(p1.position.x), y: round4(p1.position.y), shapeId: p1.id },
                    { op: "click", x: round4(p2.position.x), y: round4(p2.position.y), shapeId: p2.id },
                ],
                (env, beforeCount) => {
                    return env.view != undefined && env.view.shapes.slice(beforeCount).some(
                        /**
                         * @brief 線分が追加されたか調べる。
                         * @param s 追加図形。
                         * @return 線要素ならtrue。
                         */
                        (s) => {
                            return s instanceof AbstractLine;
                        }
                    );
                }
            );
            if (ok) {
                segmentsAdded++;
            }
        }

        // 6. 線分に対応する長さ記号（LengthSymbol）を付与する
        const lineSegs = getLines().filter(
            /**
             * @brief 2点線分のみ抽出する。
             * @param ln 対象線要素。
             * @return LineByPointsかつ線分ならtrue。
             */
            (ln): ln is LineByPoints => {
                return ln instanceof LineByPoints && ln.lineKind === LineKind.line_segment;
            }
        );
        const existingLenPairs = new Set<string>();
        for (const s of handle.view.allRealShapes()) {
            if (s instanceof LengthSymbol) {
                existingLenPairs.add(unorderedKey(s.pointA.id, s.pointB.id));
            }
        }
        const shuffledSegs = shuffleCopy(lineSegs, rng);
        for (const seg of shuffledSegs) {
            const pairKey = unorderedKey(seg.pointA.id, seg.pointB.id);
            if (existingLenPairs.has(pairKey)) {
                continue;
            }
            if (seg.pointA.position.distance(seg.pointB.position) < 0.3) {
                continue;
            }
            const ok = await tryApplyStep(
                [
                    { op: "tool", name: "LengthSymbolBuilder" },
                    { op: "click", x: round4(seg.pointA.position.x), y: round4(seg.pointA.position.y), shapeId: seg.pointA.id },
                    { op: "click", x: round4(seg.pointB.position.x), y: round4(seg.pointB.position.y), shapeId: seg.pointB.id },
                ],
                (env, beforeCount) => {
                    return env.view != undefined && env.view.shapes.slice(beforeCount).some(
                        /**
                         * @brief 長さ記号が追加されたか調べる。
                         * @param s 追加図形。
                         * @return LengthSymbolならtrue。
                         */
                        (s) => {
                            return s instanceof LengthSymbol;
                        }
                    );
                }
            );
            if (ok) {
                existingLenPairs.add(pairKey);
            }
        }

        // 7. 共通頂点を持つ2線分から角記号（Angle）を上限まで付与する
        const ptsAll = getPoints();
        const linesAll = getLines();
        interface AngleSpec {
            readonly line1: AbstractLine;
            readonly line2: AbstractLine;
            readonly pos1: Vec2;
            readonly pos2: Vec2;
        }
        const angleSpecs: AngleSpec[] = [];
        for (const v of ptsAll) {
            const incident: { readonly line: AbstractLine; readonly dirPoint: Vec2 }[] = [];
            for (const ln of linesAll) {
                if (!ln.includesPoint(v)) {
                    continue;
                }
                if (ln instanceof LineByPoints) {
                    const other = ln.pointA === v ? ln.pointB : (ln.pointB === v ? ln.pointA : undefined);
                    if (other !== undefined && other.position.distance(v.position) >= 0.25) {
                        incident.push({
                            line: ln,
                            dirPoint: v.position.add(other.position.sub(v.position).mul(0.5)),
                        });
                    }
                    else if (other === undefined) {
                        const dir = ln.e.unit();
                        incident.push({ line: ln, dirPoint: v.position.add(dir.mul(0.5)) });
                        incident.push({ line: ln, dirPoint: v.position.sub(dir.mul(0.5)) });
                    }
                }
                else {
                    const dir = ln.e.unit();
                    incident.push({ line: ln, dirPoint: v.position.add(dir.mul(0.5)) });
                    incident.push({ line: ln, dirPoint: v.position.sub(dir.mul(0.5)) });
                }
            }
            for (let i = 0; i < incident.length; i++) {
                for (let j = i + 1; j < incident.length; j++) {
                    if (incident[i].line === incident[j].line) {
                        continue;
                    }
                    const v1 = incident[i].dirPoint.sub(v.position);
                    const v2 = incident[j].dirPoint.sub(v.position);
                    const len1 = v1.len();
                    const len2 = v2.len();
                    if (len1 < 0.1 || len2 < 0.1) {
                        continue;
                    }
                    const cross = v1.x * v2.y - v1.y * v2.x;
                    const sinAbs = Math.abs(cross) / (len1 * len2);
                    if (sinAbs < 0.14) {
                        continue;
                    }
                    if (cross >= 0) {
                        angleSpecs.push({
                            line1: incident[i].line,
                            line2: incident[j].line,
                            pos1: incident[i].dirPoint,
                            pos2: incident[j].dirPoint,
                        });
                    }
                    else {
                        angleSpecs.push({
                            line1: incident[j].line,
                            line2: incident[i].line,
                            pos1: incident[j].dirPoint,
                            pos2: incident[i].dirPoint,
                        });
                    }
                }
            }
        }

        const shuffledAngles = shuffleCopy(angleSpecs, rng);
        let anglesAdded = 0;
        for (const spec of shuffledAngles) {
            if (anglesAdded >= preset.maxAngles) {
                break;
            }
            const ok = await tryApplyStep(
                [
                    { op: "tool", name: "AngleBuilder" },
                    { op: "click", x: round4(spec.pos1.x), y: round4(spec.pos1.y), shapeId: spec.line1.id },
                    { op: "click", x: round4(spec.pos2.x), y: round4(spec.pos2.y), shapeId: spec.line2.id },
                ],
                (env, beforeCount) => {
                    return env.view != undefined && env.view.shapes.slice(beforeCount).some(
                        /**
                         * @brief 角記号が追加されたか調べる。
                         * @param s 追加図形。
                         * @return Angleならtrue。
                         */
                        (s) => {
                            return s instanceof Angle;
                        }
                    );
                }
            );
            if (ok) {
                anglesAdded++;
            }
        }

        return { handle, ops };
    }
    catch {
        handle.dispose();
        return undefined;
    }
}

/**
 * @brief 仮定拘束構成が頂点の微小摂動に対しても安定維持されるか予備検査する。
 * @param env 対象の作図環境。
 * @param seed 乱数シード。
 * @return 自由点があり、複数回の摂動で全仮定拘束が維持されればtrue。
 */
function checkAssumptionStability(env: Env, seed: number): boolean {
    if (getMovablePoints(env).length === 0) {
        return false;
    }
    if (!verifyAllConstraintsHold(env)) {
        return false;
    }
    const snapshot = snapshotPointPositions(env);
    const rng = createRng(seed);
    let passed = 0;
    try {
        for (let i = 0; i < 4 && passed < 2; i++) {
            restorePointPositions(env, snapshot);
            const ok = perturbMovablePoints(env, { ratio: 0.05, random: rng });
            if (!ok) {
                continue;
            }
            if (!checkEnvGeometryQuality(env, 0.16)) {
                continue;
            }
            if (!verifyAllConstraintsHold(env)) {
                continue;
            }
            passed++;
        }
    }
    finally {
        restorePointPositions(env, snapshot);
    }
    return passed >= 2;
}

/**
 * @brief 現在の環境から逐次適用可能な拘束候補一覧を収集する。
 * @param env 対象の作図環境。
 * @param rng 乱数生成器。
 * @return シャッフルされた拘束候補配列。
 */
function collectConstraintCandidates(env: Env, rng: () => number): ConstraintTrialCandidate[] {
    if (env.view == undefined) {
        return [];
    }
    const shapes = env.view.allRealShapes();
    const lengths = shapes.filter(
        /**
         * @brief 長さ記号のみ抽出する。
         * @param s 対象図形。
         * @return LengthSymbolならtrue。
         */
        (s): s is LengthSymbol => {
            return s instanceof LengthSymbol;
        }
    );
    const lines = shapes.filter(
        /**
         * @brief 線要素のみ抽出する。
         * @param s 対象図形。
         * @return AbstractLineならtrue。
         */
        (s): s is AbstractLine => {
            return s instanceof AbstractLine;
        }
    );
    const angles = shapes.filter(
        /**
         * @brief 角記号のみ抽出する。
         * @param s 対象図形。
         * @return Angleならtrue。
         */
        (s): s is Angle => {
            return s instanceof Angle;
        }
    );

    const candidates: ConstraintTrialCandidate[] = [];

    // 1. 等長拘束候補（既知等長および既に数値一致のペアは除外）
    for (let i = 0; i < lengths.length; i++) {
        for (let j = i + 1; j < lengths.length; j++) {
            const a = lengths[i];
            const b = lengths[j];
            if (isEqualLength(env, a, b)) {
                continue;
            }
            if (holdsPropertyCandidate({ kind: "equal_length", itemA: a, itemB: b })) {
                continue;
            }
            const pa = clickPosForShape(a);
            const pb = clickPosForShape(b);
            candidates.push({
                kindLabel: "length_equality",
                ops: [
                    { op: "tool", name: "EqualityConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: a.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: b.id },
                ],
            });
        }
    }

    // 2. 平行・垂直拘束候補（lineA.order < lineB.order かつ lineB は LineByPoints）
    for (let i = 0; i < lines.length; i++) {
        for (let j = i + 1; j < lines.length; j++) {
            const rawA = lines[i];
            const rawB = lines[j];
            const lineA = rawA.order < rawB.order ? rawA : rawB;
            const lineB = rawA.order < rawB.order ? rawB : rawA;
            if (!(lineB instanceof LineByPoints)) {
                continue;
            }
            const pa = clickPosForShape(lineA);
            const pb = clickPosForShape(lineB);

            const alreadyPar = getParallelLines(env, lineA)?.has(lineB) === true;
            if (!alreadyPar && !holdsPropertyCandidate({ kind: "parallel", lineA, lineB })) {
                candidates.push({
                    kindLabel: "parallel",
                    ops: [
                        { op: "tool", name: "ParallelConstraintBuilder" },
                        { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: lineA.id },
                        { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: lineB.id },
                    ],
                });
            }

            const alreadyPerp = isPerpendicular(env, lineA, lineB);
            if (!alreadyPerp && !holdsPropertyCandidate({ kind: "perpendicular", lineA, lineB })) {
                candidates.push({
                    kindLabel: "perpendicular",
                    ops: [
                        { op: "tool", name: "PerpendicularConstraintBuilder" },
                        { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: lineA.id },
                        { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: lineB.id },
                    ],
                });
            }
        }
    }

    // 3. 等角拘束候補（共通頂点・共通辺を持つ角の二等分線ペアを優先的に追加）
    for (let i = 0; i < angles.length; i++) {
        for (let j = i + 1; j < angles.length; j++) {
            const a = angles[i];
            const b = angles[j];
            if (isEqualAngle(env, a, b)) {
                continue;
            }
            if (holdsPropertyCandidate({ kind: "equal_angle", angleA: a, angleB: b })) {
                continue;
            }
            const sharesVertex = a.intersection === b.intersection;
            const sharesLine = (a.lineA === b.lineA && a.directionA === b.directionA)
                || (a.lineA === b.lineB && a.directionA === b.directionB)
                || (a.lineB === b.lineA && a.directionB === b.directionA)
                || (a.lineB === b.lineB && a.directionB === b.directionB);
            if (!sharesVertex || !sharesLine) {
                continue;
            }
            const pa = clickPosForShape(a);
            const pb = clickPosForShape(b);
            candidates.push({
                kindLabel: "angle_equality",
                ops: [
                    { op: "tool", name: "EqualityConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: a.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: b.id },
                ],
            });
        }
    }

    return shuffleCopy(candidates, rng);
}

/**
 * @brief Stage 2: 逐次ランダム拘束を適用し、矛盾・干渉が起きた拘束をロールバックで排除する。
 * @param createEnv 環境ファクトリ関数。
 * @param initialHandle Stage 1で構築した環境ハンドル。
 * @param initialOps Stage 1の操作列。
 * @param preset 難易度プリセット。
 * @param rng 乱数生成器。
 * @param seed 予備摂動チェック用シード。
 * @return 拘束適用済みの環境ハンドル・確定操作列・採用拘束種別一覧。
 */
async function applySequentialRandomConstraints(
    createEnv: () => Promise<RandomGraphEnvHandle>,
    initialHandle: RandomGraphEnvHandle,
    initialOps: RandomGraphOperationJson[],
    preset: RandomGraphDifficultyPreset,
    rng: () => number,
    seed: number
): Promise<{
    readonly handle: RandomGraphEnvHandle;
    readonly ops: RandomGraphOperationJson[];
    readonly constraintKinds: string[];
}> {
    let handle = initialHandle;
    let ops = initialOps.slice();
    const constraintKinds: string[] = [];
    const targetConstraints = randInt(rng, preset.minConstraints, preset.maxConstraints);

    for (let step = 0; step < targetConstraints; step++) {
        const candidates = collectConstraintCandidates(handle.env, rng);
        const maxTry = Math.min(candidates.length, 16);
        let accepted = false;
        const prevConstraintCount = getRegisteredConstraints(handle.env).length;

        for (let idx = 0; idx < maxTry; idx++) {
            const cand = candidates[idx];
            const trialOps = ops.concat(cand.ops);
            let trialHandle: RandomGraphEnvHandle | undefined;
            try {
                trialHandle = await replayOpsInFreshEnv(createEnv, trialOps);
                const newCount = getRegisteredConstraints(trialHandle.env).length;
                if (newCount <= prevConstraintCount) {
                    trialHandle.dispose();
                    continue;
                }
                if (!checkEnvGeometryQuality(trialHandle.env, 0.24)) {
                    trialHandle.dispose();
                    continue;
                }
                if (!checkAssumptionStability(trialHandle.env, (seed + step * 97 + idx * 31) >>> 0)) {
                    trialHandle.dispose();
                    continue;
                }

                handle.dispose();
                handle = trialHandle;
                ops = trialOps;
                constraintKinds.push(cand.kindLabel);
                accepted = true;
                break;
            }
            catch {
                if (trialHandle !== undefined) {
                    trialHandle.dispose();
                }
            }
        }

        if (!accepted) {
            break;
        }
    }

    return { handle, ops, constraintKinds };
}

/**
 * @brief 2つの長さ配列のマルチセットが自動推論の等長同値類のもとで一致するか調べる。
 * @param env 対象の作図環境。
 * @param a 一方の長さ記号配列。
 * @param b 他方の長さ記号配列。
 * @return 一致していればtrue。
 */
function lengthMultisetEquivalent(env: Env, a: readonly LengthSymbol[], b: readonly LengthSymbol[]): boolean {
    if (a.length !== b.length) {
        return false;
    }
    const used = new Array<boolean>(b.length).fill(false);
    for (const itemA of a) {
        let matched = false;
        for (let j = 0; j < b.length; j++) {
            if (!used[j] && (itemA === b[j] || isEqualLength(env, itemA, b[j]))) {
                used[j] = true;
                matched = true;
                break;
            }
        }
        if (!matched) {
            return false;
        }
    }
    return true;
}

/**
 * @brief 比例・積候補が既に自動推論で自明に導出済みかを判定する。
 * @param env 対象の作図環境。
 * @param candidate 比例・積候補。
 * @return 既知または等長由来の自明積ならtrue。
 */
function isLengthRatioAlreadyEstablished(env: Env, candidate: LengthRatioCandidate): boolean {
    const { leftNum, leftDen, rightNum, rightDen } = candidate;
    if (!(leftNum instanceof LengthSymbol) || !(leftDen instanceof LengthSymbol)
        || !(rightNum instanceof LengthSymbol) || !(rightDen instanceof LengthSymbol)) {
        return true;
    }
    // 既知の等長関係から自明に導ける積は除外する
    const eqLN_RN = leftNum === rightNum || isEqualLength(env, leftNum, rightNum);
    const eqRD_LD = rightDen === leftDen || isEqualLength(env, rightDen, leftDen);
    if (eqLN_RN && eqRD_LD) {
        return true;
    }
    const eqLN_LD = leftNum === leftDen || isEqualLength(env, leftNum, leftDen);
    const eqRD_RN = rightDen === rightNum || isEqualLength(env, rightDen, rightNum);
    if (eqLN_LD && eqRD_RN) {
        return true;
    }

    // すでにenv.relations.proportionalLengthsへ登録済みの関係は除外する
    const crossA = [leftNum, rightDen];
    const crossB = [rightNum, leftDen];
    for (const rel of env.relations.proportionalLengths) {
        const relA = [...rel.leftNum, ...rel.rightDen];
        const relB = [...rel.rightNum, ...rel.leftDen];
        const same = lengthMultisetEquivalent(env, crossA, relA) && lengthMultisetEquivalent(env, crossB, relB);
        const swap = lengthMultisetEquivalent(env, crossA, relB) && lengthMultisetEquivalent(env, crossB, relA);
        if (same || swap) {
            return true;
        }
    }
    return false;
}

/**
 * @brief 性質候補が仮定・自動推論時点で既に成立している自明な性質かを判定する。
 * @param env 対象の作図環境。
 * @param candidate 性質候補。
 * @return 既に成立済みまたは対象外ならtrue。
 */
function isAlreadyEstablished(env: Env, candidate: PropertyCandidate): boolean {
    switch (candidate.kind) {
        case "equal_angle": {
            const { angleA, angleB } = candidate;
            return angleA === angleB || isEqualAngle(env, angleA, angleB);
        }
        case "right_angle": {
            const { angle } = candidate;
            return angle.isRightAngle()
                || env.relations.rightAngles.has(angle)
                || isPerpendicular(env, angle.lineA, angle.lineB);
        }
        case "equal_length": {
            const { itemA, itemB } = candidate;
            if (!(itemA instanceof LengthSymbol) || !(itemB instanceof LengthSymbol)) {
                return true;
            }
            return itemA === itemB || isEqualLength(env, itemA, itemB);
        }
        case "parallel": {
            const { lineA, lineB } = candidate;
            return lineA === lineB || getParallelLines(env, lineA)?.has(lineB) === true;
        }
        case "perpendicular": {
            const { lineA, lineB } = candidate;
            return lineA === lineB || isPerpendicular(env, lineA, lineB);
        }
        case "length_ratio": {
            return isLengthRatioAlreadyEstablished(env, candidate);
        }
    }
}

/**
 * @brief 候補性質の優先度スコアを算出する。
 * @param candidate 性質候補。
 * @return 優先度スコア（大きいほど優先）。
 */
function scoreCandidate(candidate: PropertyCandidate): number {
    switch (candidate.kind) {
        case "length_ratio": {
            return 32;
        }
        case "right_angle": {
            return 30;
        }
        case "parallel": {
            return 28;
        }
        case "perpendicular": {
            return 26;
        }
        case "equal_length": {
            return 24;
        }
        case "equal_angle": {
            const sameVertex = candidate.angleA.intersection === candidate.angleB.intersection;
            return sameVertex ? 10 : 22;
        }
    }
}

/**
 * @brief 採用候補に対する目標マーカー操作列と主張図形IDを生成する。
 * @param candidate 性質候補。
 * @return 目標マーカー計画。生成不能な場合はundefined。
 */
function buildGoalMarkerOps(candidate: PropertyCandidate): GoalMarkerPlan | undefined {
    switch (candidate.kind) {
        case "equal_angle": {
            const pa = clickPosForShape(candidate.angleA);
            const pb = clickPosForShape(candidate.angleB);
            return {
                ops: [
                    { op: "tool", name: "EqualityConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: candidate.angleA.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: candidate.angleB.id },
                ],
                conclusionIds: [candidate.angleA.id, candidate.angleB.id],
                sig: `ea:${unorderedKey(candidate.angleA.id, candidate.angleB.id)}`,
            };
        }
        case "equal_length": {
            if (!(candidate.itemA instanceof LengthSymbol) || !(candidate.itemB instanceof LengthSymbol)) {
                return undefined;
            }
            const pa = clickPosForShape(candidate.itemA);
            const pb = clickPosForShape(candidate.itemB);
            return {
                ops: [
                    { op: "tool", name: "EqualityConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: candidate.itemA.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: candidate.itemB.id },
                ],
                conclusionIds: [candidate.itemA.id, candidate.itemB.id],
                sig: `el:${unorderedKey(candidate.itemA.id, candidate.itemB.id)}`,
            };
        }
        case "parallel": {
            const lineA = candidate.lineA.order < candidate.lineB.order ? candidate.lineA : candidate.lineB;
            const lineB = candidate.lineA.order < candidate.lineB.order ? candidate.lineB : candidate.lineA;
            if (!(lineB instanceof LineByPoints)) {
                return undefined;
            }
            const pa = clickPosForShape(lineA);
            const pb = clickPosForShape(lineB);
            return {
                ops: [
                    { op: "tool", name: "ParallelConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: lineA.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: lineB.id },
                ],
                conclusionIds: [lineA.id, lineB.id],
                sig: `par:${unorderedKey(lineA.id, lineB.id)}`,
            };
        }
        case "perpendicular": {
            const lineA = candidate.lineA.order < candidate.lineB.order ? candidate.lineA : candidate.lineB;
            const lineB = candidate.lineA.order < candidate.lineB.order ? candidate.lineB : candidate.lineA;
            if (!(lineB instanceof LineByPoints)) {
                return undefined;
            }
            const pa = clickPosForShape(lineA);
            const pb = clickPosForShape(lineB);
            return {
                ops: [
                    { op: "tool", name: "PerpendicularConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: lineA.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: lineB.id },
                ],
                conclusionIds: [lineA.id, lineB.id],
                sig: `perp:${unorderedKey(lineA.id, lineB.id)}`,
            };
        }
        case "right_angle": {
            const { angle } = candidate;
            const lineA = angle.lineA.order < angle.lineB.order ? angle.lineA : angle.lineB;
            const lineB = angle.lineA.order < angle.lineB.order ? angle.lineB : angle.lineA;
            if (!(lineB instanceof LineByPoints)) {
                return undefined;
            }
            const pa = clickPosForShape(lineA);
            const pb = clickPosForShape(lineB);
            return {
                ops: [
                    { op: "tool", name: "PerpendicularConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: lineA.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: lineB.id },
                ],
                conclusionIds: [angle.id],
                sig: `ra:${angle.id}`,
            };
        }
        case "length_ratio": {
            const { leftNum, leftDen, rightNum, rightDen } = candidate;
            if (!(leftNum instanceof LengthSymbol) || !(leftDen instanceof LengthSymbol)
                || !(rightNum instanceof LengthSymbol) || !(rightDen instanceof LengthSymbol)) {
                return undefined;
            }
            const p1 = clickPosForShape(leftNum);
            const p2 = clickPosForShape(leftDen);
            const p3 = clickPosForShape(rightNum);
            const p4 = clickPosForShape(rightDen);
            const crossA = [leftNum.id, rightDen.id].sort().join(",");
            const crossB = [rightNum.id, leftDen.id].sort().join(",");
            const sig = `lr:${unorderedKey(crossA, crossB)}`;
            const conclusionIds = Array.from(new Set([leftNum.id, leftDen.id, rightNum.id, rightDen.id]));
            return {
                ops: [
                    { op: "tool", name: "PseudoEquationBuilder" },
                    { op: "enum", value: PseudoEquationKind.length_ratio },
                    { op: "click", x: round4(p1.x), y: round4(p1.y), shapeId: leftNum.id },
                    { op: "click", x: round4(p2.x), y: round4(p2.y), shapeId: leftDen.id },
                    { op: "click", x: round4(p3.x), y: round4(p3.y), shapeId: rightNum.id },
                    { op: "click", x: round4(p4.x), y: round4(p4.y), shapeId: rightDen.id },
                ],
                conclusionIds,
                sig,
            };
        }
    }
}

/**
 * @brief 生成した未解決問題JSONを独立2環境で再生し、目標抽出・仮定未完了・完了判定・仮定拘束維持を往復検証する。
 * @param createEnv 環境ファクトリ関数。
 * @param drawingJson 検証対象の問題JSON。
 * @param expectedKind 期待する目標種別。
 * @return すべての検証条件を通過すればtrue。
 */
async function verifyRandomProblemJson(
    createEnv: () => Promise<RandomGraphEnvHandle>,
    drawingJson: {
        readonly operations: RandomGraphOperationJson[];
        readonly theoremStartIndex: number;
        readonly theoremConclusionShapeIds: string[];
    },
    expectedKind: GeometricPropertyKind
): Promise<boolean> {
    const startHandle = await createEnv();
    const endHandle = await createEnv();
    try {
        const startIdx = drawingJson.theoremStartIndex;
        const concIds = drawingJson.theoremConclusionShapeIds;

        const opsStart = await loadOperationsJSON(startHandle.env, drawingJson);
        startHandle.env.playback.View__isPlayBack = true;
        startHandle.env.setPlayMode(PlayMode.fastForward);
        const pbStart = new PlayBack(startHandle.env, startHandle.view, opsStart);
        startHandle.env.playback.playBackOperations = pbStart;
        let idx = 0;
        while (!pbStart.done() && idx < startIdx) {
            await pbStart.stepSilent();
            idx++;
        }
        startHandle.env.playback.View__isPlayBack = false;
        startHandle.env.setPlayMode(PlayMode.stop);

        if (!verifyAllConstraintsHold(startHandle.env)) {
            return false;
        }

        const opsEnd = await loadOperationsJSON(endHandle.env, drawingJson);
        endHandle.env.playback.View__isPlayBack = true;
        endHandle.env.setPlayMode(PlayMode.fastForward);
        const pbEnd = new PlayBack(endHandle.env, endHandle.view, opsEnd);
        endHandle.env.playback.playBackOperations = pbEnd;
        while (!pbEnd.done()) {
            await pbEnd.stepSilent();
        }
        endHandle.env.playback.View__isPlayBack = false;
        endHandle.env.setPlayMode(PlayMode.stop);

        const goalSet = extractTheoremGoals(startHandle.env, endHandle.env, concIds);
        if (goalSet.goals.length === 0) {
            return false;
        }
        if (!goalSet.goals.some(
            /**
             * @brief 期待する種別の目標が含まれるか調べる。
             * @param g 抽出された目標。
             * @return 種別が一致すればtrue。
             */
            (g) => {
                return g.kind === expectedKind;
            }
        )) {
            return false;
        }
        const startEval = evaluateTheoremGoals(startHandle.env, goalSet);
        if (startEval.completed) {
            return false;
        }
        const endEval = evaluateTheoremGoals(endHandle.env, goalSet);
        return endEval.completed;
    }
    finally {
        startHandle.dispose();
        endHandle.dispose();
    }
}

/**
 * @brief 難易度指定（mixedを含む）から具体的な難易度段階を決定する。
 * @param difficulty 難易度指定。
 * @param rng 乱数生成器。
 * @return 具体的な難易度段階。
 */
function resolveConcreteDifficulty(
    difficulty: RandomGraphDifficulty,
    rng: () => number
): ConcreteRandomGraphDifficulty {
    if (difficulty !== "mixed") {
        return difficulty;
    }
    const choices: readonly ConcreteRandomGraphDifficulty[] = ["small", "medium", "large"];
    return choices[Math.floor(rng() * choices.length)];
}

/**
 * @brief ランダム結合グラフ作図・逐次拘束・矛盾検出・不変性質探索を1試行分実行し、検証済み問題群を返す。
 * @param options 1試行分の生成オプション。
 * @return 生成結果（成功時は検証済み問題一覧、失敗時は棄却理由）。
 */
export async function generateRandomGraphProblemsAttempt(
    options: RandomGraphAttemptOptions
): Promise<RandomGraphAttemptResult> {
    const trials = options.trials ?? 6;
    const ratio = options.ratio ?? 0.08;
    const maxPerConstruction = options.maxPerConstruction ?? 2;
    const allowedKinds = new Set<GeometricPropertyKind>(options.kinds);
    const allowRatio = allowedKinds.has("length_ratio");
    const rng = createRng(options.attemptSeed);
    const concreteDifficulty = resolveConcreteDifficulty(options.difficulty, rng);
    const preset = RANDOM_GRAPH_DIFFICULTY_PRESETS[concreteDifficulty];

    // Stage 1: ランダム結合グラフ作図
    const built = await buildRandomConnectedGraph(options.createEnv, preset, rng);
    if (built === undefined) {
        return { ok: false, error: "failed to construct valid random connected graph" };
    }

    let finalHandle = built.handle;
    try {
        // Stage 2: 逐次ランダム拘束＋矛盾検出・ロールバック
        const constrained = await applySequentialRandomConstraints(
            options.createEnv,
            built.handle,
            built.ops,
            preset,
            rng,
            (options.attemptSeed ^ 0x517cc1b7) >>> 0
        );
        finalHandle = constrained.handle;
        const assumptionOps = constrained.ops;
        const theoremStartIndex = assumptionOps.length;

        if (!verifyAllConstraintsHold(finalHandle.env)) {
            return { ok: false, error: "assumptions failed constraint numerical check" };
        }

        // Stage 3: 拘束以外の候補性質を数値探索し、自明な性質を除外
        const rawCandidates = findPropertyCandidates(finalHandle.env, {
            includeSegments: false,
            includeLengthRatio: allowRatio,
        });
        const nonTrivialCandidates = rawCandidates.filter(
            /**
             * @brief 対象種別かつ仮定・自動推論で未成立の候補だけ残す。
             * @param cand 性質候補。
             * @return 非自明かつ対象種別ならtrue。
             */
            (cand) => {
                if (!allowedKinds.has(cand.kind)) {
                    return false;
                }
                return !isAlreadyEstablished(finalHandle.env, cand);
            }
        );

        if (nonTrivialCandidates.length === 0) {
            return { ok: false, error: "no non-trivial candidate property found" };
        }

        // Stage 4: 頂点移動による恒常性検証（全仮定拘束維持を必須化）
        const invarianceResults: PropertyVerificationResult[] = verifyPropertyInvariance(
            finalHandle.env,
            nonTrivialCandidates,
            {
                trials,
                ratio,
                seed: (options.attemptSeed ^ 0x9e3779b9) >>> 0,
                requireConstraintsHold: true,
                minPointDistance: 0.16,
                includeSegments: false,
                includeLengthRatio: allowRatio,
            }
        );

        const minValidTrials = Math.min(trials, Math.max(3, Math.ceil(trials * 0.6)));
        const invariantEntries = invarianceResults.filter(
            /**
             * @brief 仮定安定性と恒常性を満たした候補のみ残す。
             * @param res 不変性検証結果。
             * @return 恒常的に成立していればtrue。
             */
            (res) => {
                return res.invariant && res.validTrials >= minValidTrials;
            }
        );

        if (invariantEntries.length === 0) {
            return { ok: false, error: "no candidate survived invariance and assumption stability check" };
        }

        // 優先度順＋同順位内シャッフルで並べ替え、異なる性質種別を優先検証する
        const ranked = invariantEntries
            .map(
                /**
                 * @brief 優先度付きエントリへ変換する。
                 * @param res 検証結果。
                 * @return 優先度付きエントリ。
                 */
                (res) => {
                    return {
                        res,
                        priority: scoreCandidate(res.candidate) + rng() * 0.5,
                    };
                }
            )
            .sort(
                /**
                 * @brief 優先度降順へ並べる。
                 * @param a 一方。
                 * @param b 他方。
                 * @return 比較結果。
                 */
                (a, b) => {
                    return b.priority - a.priority;
                }
            );

        const chosenByKind: typeof ranked = [];
        const pickedKinds = new Set<GeometricPropertyKind>();
        for (const entry of ranked) {
            if (!pickedKinds.has(entry.res.candidate.kind)) {
                pickedKinds.add(entry.res.candidate.kind);
                chosenByKind.push(entry);
            }
        }
        for (const entry of ranked) {
            if (!chosenByKind.includes(entry)) {
                chosenByKind.push(entry);
            }
        }

        // Stage 5: 証明問題JSON化と往復検証
        const problems: GeneratedRandomProblem[] = [];
        const targetVerify = Math.max(maxPerConstruction, pickedKinds.size);
        const maxVerify = Math.min(chosenByKind.length, Math.max(targetVerify * 2, 6));
        const verifiedKinds = new Set<GeometricPropertyKind>();
        let verifiedAttempts = 0;
        const templateLabel = `random_${concreteDifficulty}`;

        for (const entry of chosenByKind) {
            if (problems.length >= targetVerify || verifiedAttempts >= maxVerify) {
                break;
            }
            if (verifiedKinds.has(entry.res.candidate.kind) && problems.length >= maxPerConstruction) {
                continue;
            }
            const marker = buildGoalMarkerOps(entry.res.candidate);
            if (marker === undefined) {
                continue;
            }
            verifiedAttempts++;

            const drawingJson = {
                version: 3,
                operations: assumptionOps.concat(marker.ops),
                theoremStartIndex,
                theoremConclusionShapeIds: marker.conclusionIds,
                autoGenerated: {
                    mode: "random_graph",
                    template: templateLabel,
                    difficulty: concreteDifficulty,
                    propertyKind: entry.res.candidate.kind,
                    seed: options.attemptSeed,
                    constraintCount: constrained.constraintKinds.length,
                    constraintKinds: constrained.constraintKinds,
                    validTrials: entry.res.validTrials,
                    passedTrials: entry.res.passedTrials,
                },
            };

            const valid = await verifyRandomProblemJson(
                options.createEnv,
                drawingJson,
                entry.res.candidate.kind
            );
            if (!valid) {
                continue;
            }
            verifiedKinds.add(entry.res.candidate.kind);
            problems.push({
                template: templateLabel,
                difficulty: concreteDifficulty,
                propertyKind: entry.res.candidate.kind,
                priority: entry.priority,
                validTrials: entry.res.validTrials,
                passedTrials: entry.res.passedTrials,
                constraintCount: constrained.constraintKinds.length,
                constraintKinds: constrained.constraintKinds,
                dedupKey: `${options.attemptSeed}:${marker.sig}`,
                drawingJson,
            });
        }

        if (problems.length === 0) {
            return { ok: false, error: "candidates failed round-trip goal verification" };
        }
        return { ok: true, problems };
    }
    catch (err) {
        return {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
        };
    }
    finally {
        finalHandle.dispose();
    }
}
