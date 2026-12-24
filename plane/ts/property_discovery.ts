/**
 * @file plane/ts/property_discovery.ts
 * @brief 図形の性質候補（等角・等長・平行・垂直・直角）の探索、点の微小移動、および移動後の不変性検証をまとめて提供する。
 */
import { Vec2 } from "@i18n";
import { Angle, LengthSymbol } from "./dimension_symbol";
import { LineKind } from "./enums";
import type { Env } from "./env";
import { ArcArcIntersection, LineArcIntersection } from "./geometry";
import { distanceFromLine } from "./geometry_math";
import { AbstractLine, CircleArc, LineByPoints, Point } from "./shape";

/**
 * @brief 検出対象となる図形の性質の種別を表す。
 */
export type GeometricPropertyKind =
    | "equal_angle"
    | "right_angle"
    | "equal_length"
    | "parallel"
    | "perpendicular";

/**
 * @brief 等角の性質候補を表す。
 */
export interface EqualAngleCandidate {
    /**
     * @brief 性質の種別。
     */
    readonly kind: "equal_angle";
    /**
     * @brief 比較対象の一方の角記号。
     */
    readonly angleA: Angle;
    /**
     * @brief 比較対象の他方の角記号。
     */
    readonly angleB: Angle;
}

/**
 * @brief 直角の性質候補を表す。
 */
export interface RightAngleCandidate {
    /**
     * @brief 性質の種別。
     */
    readonly kind: "right_angle";
    /**
     * @brief 直角と判定された角記号。
     */
    readonly angle: Angle;
}

/**
 * @brief 等長の性質候補を表す。
 */
export interface EqualLengthCandidate {
    /**
     * @brief 性質の種別。
     */
    readonly kind: "equal_length";
    /**
     * @brief 一方の長さ要素（長さ記号または線分）。
     */
    readonly itemA: LengthSymbol | LineByPoints;
    /**
     * @brief 他方の長さ要素（長さ記号または線分）。
     */
    readonly itemB: LengthSymbol | LineByPoints;
}

/**
 * @brief 平行の性質候補を表す。
 */
export interface ParallelCandidate {
    /**
     * @brief 性質の種別。
     */
    readonly kind: "parallel";
    /**
     * @brief 一方の線。
     */
    readonly lineA: AbstractLine;
    /**
     * @brief 他方の線。
     */
    readonly lineB: AbstractLine;
}

/**
 * @brief 垂直の性質候補を表す。
 */
export interface PerpendicularCandidate {
    /**
     * @brief 性質の種別。
     */
    readonly kind: "perpendicular";
    /**
     * @brief 一方の線。
     */
    readonly lineA: AbstractLine;
    /**
     * @brief 他方の線。
     */
    readonly lineB: AbstractLine;
}

/**
 * @brief 図形の性質候補の共用型を表す。
 */
export type PropertyCandidate =
    | EqualAngleCandidate
    | RightAngleCandidate
    | EqualLengthCandidate
    | ParallelCandidate
    | PerpendicularCandidate;

/**
 * @brief 数値判定に使う許容誤差の設定を表す。
 */
export interface PropertyToleranceOptions {
    /**
     * @brief 角度の一致判定許容誤差（rad）。
     */
    readonly angleTolerance?: number;
    /**
     * @brief 長さの一致判定相対許容誤差。
     */
    readonly lengthRelativeTolerance?: number;
    /**
     * @brief 長さの一致判定絶対許容誤差。
     */
    readonly lengthAbsoluteTolerance?: number;
    /**
     * @brief 平行・垂直の方向ベクトル内積・外積の許容誤差。
     */
    readonly directionTolerance?: number;
    /**
     * @brief 同一線分以外の線分（LineByPoints）も等長候補に含めるかどうか。
     */
    readonly includeSegments?: boolean;
}

/**
 * @brief 点の微小移動に関する設定を表す。
 */
export interface PerturbPointsOptions {
    /**
     * @brief 図形サイズに対する微小移動の最大比率。
     */
    readonly ratio?: number;
    /**
     * @brief 乱数生成器。未指定時はMath.randomを使う。
     */
    readonly random?: () => number;
}

/**
 * @brief 不変性検証の設定を表す。
 */
export interface VerifyInvarianceOptions extends PropertyToleranceOptions {
    /**
     * @brief 微小移動の試行回数。
     */
    readonly trials?: number;
    /**
     * @brief 図形サイズに対する微小移動の最大比率。
     */
    readonly ratio?: number;
    /**
     * @brief 決定的な検証を行うための乱数シード。
     */
    readonly seed?: number;
}

/**
 * @brief 各性質候補の不変性検証結果を表す。
 */
export interface PropertyVerificationResult {
    /**
     * @brief 検証対象の性質候補。
     */
    readonly candidate: PropertyCandidate;
    /**
     * @brief すべての有効な微小移動試行で性質が維持された場合はtrue。
     */
    readonly invariant: boolean;
    /**
     * @brief 性質が成立した有効試行数。
     */
    readonly passedTrials: number;
    /**
     * @brief 図形が破綻せず評価できた有効試行数。
     */
    readonly validTrials: number;
}

/**
 * @brief 正規化済みの数値許容誤差を表す。
 */
interface ResolvedTolerances {
    /**
     * @brief 角度の許容誤差（rad）。
     */
    readonly angleTolerance: number;
    /**
     * @brief 長さの相対許容誤差。
     */
    readonly lengthRelativeTolerance: number;
    /**
     * @brief 長さの絶対許容誤差。
     */
    readonly lengthAbsoluteTolerance: number;
    /**
     * @brief 方向ベクトルの許容誤差。
     */
    readonly directionTolerance: number;
    /**
     * @brief 線分を等長候補に含めるかどうか。
     */
    readonly includeSegments: boolean;
}

/**
 * @brief 省略された許容誤差設定を既定値で補完する。
 * @param options 利用者から渡された許容誤差設定。
 * @return 既定値を補完した許容誤差設定。
 */
function resolveTolerances(options?: PropertyToleranceOptions): ResolvedTolerances {
    return {
        angleTolerance: options?.angleTolerance ?? 1e-3,
        lengthRelativeTolerance: options?.lengthRelativeTolerance ?? 1e-3,
        lengthAbsoluteTolerance: options?.lengthAbsoluteTolerance ?? 1e-4,
        directionTolerance: options?.directionTolerance ?? 1e-3,
        includeSegments: options?.includeSegments ?? true,
    };
}

/**
 * @brief シード付きの決定的な擬似乱数生成器を作成する。
 * @param seed 初期シード値。
 * @return 0以上1未満の乱数を返す関数。
 */
function createSeededRandom(seed: number): () => number {
    let state = (seed >>> 0) || 1;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * @brief ベクトル成分が有限値かどうかを判定する。
 * @param v 判定対象の二次元ベクトル。
 * @return x・yともに有限値ならtrue。
 */
function isFiniteVec2(v: Vec2 | undefined): boolean {
    if (v == undefined) {
        return false;
    }
    return Number.isFinite(v.x) && Number.isFinite(v.y);
}

/**
 * @brief 角記号の反時計回りの角度（0以上2π未満のrad）を計算する。
 * @param angle 計測対象の角記号。
 * @return 角度（rad）。退化または非有限の場合はNaN。
 */
function measureAngleRad(angle: Angle): number {
    if (!isFiniteVec2(angle.lineA.e) || !isFiniteVec2(angle.lineB.e)) {
        return NaN;
    }
    const [start, end] = angle.startEndAngle();
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
        return NaN;
    }
    const twoPi = 2 * Math.PI;
    return (((end - start) % twoPi) + twoPi) % twoPi;
}

/**
 * @brief 長さ記号または線分の長さを取得する。
 * @param item 計測対象の長さ記号または線分。
 * @return 二端点間の距離。非有限の場合はNaN。
 */
function measureLength(item: LengthSymbol | LineByPoints): number {
    if (!isFiniteVec2(item.pointA.position) || !isFiniteVec2(item.pointB.position)) {
        return NaN;
    }
    if (item instanceof LengthSymbol) {
        return item.length();
    }
    return item.pointA.distance(item.pointB);
}

/**
 * @brief 二端点の順序に依存しない識別キーを作成する。
 * @param pointA 一方の端点。
 * @param pointB 他方の端点。
 * @return 端点の組を一意に表すキー文字列。
 */
function endpointPairKey(pointA: Point, pointB: Point): string {
    if (pointA.id <= pointB.id) {
        return `${pointA.id}:${pointB.id}`;
    }
    else {
        return `${pointB.id}:${pointA.id}`;
    }
}

/**
 * @brief 二つの長さが許容誤差内で等しいか判定する。
 * @param lenA 一方の長さ。
 * @param lenB 他方の長さ。
 * @param tol 許容誤差設定。
 * @return 許容誤差内で等しく、かつ退化していなければtrue。
 */
function areLengthsEqual(lenA: number, lenB: number, tol: ResolvedTolerances): boolean {
    if (!Number.isFinite(lenA) || !Number.isFinite(lenB)) {
        return false;
    }
    if (lenA <= tol.lengthAbsoluteTolerance || lenB <= tol.lengthAbsoluteTolerance) {
        return false;
    }
    const diff = Math.abs(lenA - lenB);
    const scale = Math.max(lenA, lenB);
    return diff <= Math.max(tol.lengthAbsoluteTolerance, scale * tol.lengthRelativeTolerance);
}

/**
 * @brief 二つの線が平行（かつ同一直線ではない）かどうかを数値判定する。
 * @param lineA 一方の線。
 * @param lineB 他方の線。
 * @param tol 許容誤差設定。
 * @return 平行とみなせる場合はtrue。
 */
function areLinesParallel(lineA: AbstractLine, lineB: AbstractLine, tol: ResolvedTolerances): boolean {
    if (!isFiniteVec2(lineA.e) || !isFiniteVec2(lineB.e)) {
        return false;
    }
    if (!isFiniteVec2(lineA.pointA.position) || !isFiniteVec2(lineB.pointA.position)) {
        return false;
    }
    const lenA = lineA.e.len();
    const lenB = lineB.e.len();
    if (lenA <= 1e-8 || lenB <= 1e-8) {
        return false;
    }
    const cross = Math.abs(lineA.e.cross(lineB.e)) / (lenA * lenB);
    if (cross > tol.directionTolerance) {
        return false;
    }
    const normalA = lineA.e.unit().rot90();
    const dist = distanceFromLine(normalA, lineA.pointA.position, lineB.pointA.position);
    return dist > tol.lengthAbsoluteTolerance;
}

/**
 * @brief 二つの線が垂直かどうかを数値判定する。
 * @param lineA 一方の線。
 * @param lineB 他方の線。
 * @param tol 許容誤差設定。
 * @return 垂直とみなせる場合はtrue。
 */
function areLinesPerpendicular(lineA: AbstractLine, lineB: AbstractLine, tol: ResolvedTolerances): boolean {
    if (!isFiniteVec2(lineA.e) || !isFiniteVec2(lineB.e)) {
        return false;
    }
    const lenA = lineA.e.len();
    const lenB = lineB.e.len();
    if (lenA <= 1e-8 || lenB <= 1e-8) {
        return false;
    }
    const dot = Math.abs(lineA.e.dot(lineB.e)) / (lenA * lenB);
    return dot <= tol.directionTolerance;
}

/**
 * @brief 単一の性質候補が現在の座標配置で数値的に成り立つか判定する。
 * @param candidate 判定対象の性質候補。
 * @param options 許容誤差設定。
 * @return 現在の配置で成り立てばtrue。
 */
export function holdsPropertyCandidate(
    candidate: PropertyCandidate,
    options?: PropertyToleranceOptions
): boolean {
    const tol = resolveTolerances(options);

    switch (candidate.kind) {
        case "equal_angle": {
            const radA = measureAngleRad(candidate.angleA);
            const radB = measureAngleRad(candidate.angleB);
            if (!Number.isFinite(radA) || !Number.isFinite(radB)) {
                return false;
            }
            if (radA <= tol.angleTolerance || radB <= tol.angleTolerance) {
                return false;
            }
            if (radA >= 2 * Math.PI - tol.angleTolerance || radB >= 2 * Math.PI - tol.angleTolerance) {
                return false;
            }
            return Math.abs(radA - radB) <= tol.angleTolerance;
        }
        case "right_angle": {
            const rad = measureAngleRad(candidate.angle);
            if (!Number.isFinite(rad)) {
                return false;
            }
            return Math.abs(rad - Math.PI / 2) <= tol.angleTolerance;
        }
        case "equal_length": {
            const lenA = measureLength(candidate.itemA);
            const lenB = measureLength(candidate.itemB);
            return areLengthsEqual(lenA, lenB, tol);
        }
        case "parallel": {
            return areLinesParallel(candidate.lineA, candidate.lineB, tol);
        }
        case "perpendicular": {
            return areLinesPerpendicular(candidate.lineA, candidate.lineB, tol);
        }
    }
}

/**
 * @brief 現在の作図状態から等角・直角・等長・平行・垂直の性質候補をすべて探索する。
 * @param env 探索対象の作図環境。
 * @param options 許容誤差と対象要素の設定。
 * @return 現在の配置で数値的に成り立つ性質候補の一覧。
 */
export function findPropertyCandidates(
    env: Env,
    options?: PropertyToleranceOptions
): PropertyCandidate[] {
    if (env.view == undefined) {
        return [];
    }

    const tol = resolveTolerances(options);
    const shapes = env.view.allRealShapes();
    const candidates: PropertyCandidate[] = [];

    const angles = shapes.filter(
        /**
         * @brief 角記号のみを抽出する。
         * @param s 判定対象の図形。
         * @return 角記号ならtrue。
         */
        (s): s is Angle => {
            return s instanceof Angle;
        }
    );

    for (let i = 0; i < angles.length; i++) {
        const rightCandidate: RightAngleCandidate = {
            kind: "right_angle",
            angle: angles[i],
        };
        if (holdsPropertyCandidate(rightCandidate, tol)) {
            candidates.push(rightCandidate);
        }
        for (let j = i + 1; j < angles.length; j++) {
            const equalAngleCandidate: EqualAngleCandidate = {
                kind: "equal_angle",
                angleA: angles[i],
                angleB: angles[j],
            };
            if (holdsPropertyCandidate(equalAngleCandidate, tol)) {
                candidates.push(equalAngleCandidate);
            }
        }
    }

    const lengthItems: (LengthSymbol | LineByPoints)[] = [];
    const seenEndpointPairs = new Set<string>();

    for (const s of shapes) {
        if (s instanceof LengthSymbol) {
            lengthItems.push(s);
            seenEndpointPairs.add(endpointPairKey(s.pointA, s.pointB));
        }
    }

    if (tol.includeSegments) {
        for (const s of shapes) {
            if (s instanceof LineByPoints && s.lineKind === LineKind.line_segment) {
                const key = endpointPairKey(s.pointA, s.pointB);
                if (!seenEndpointPairs.has(key)) {
                    seenEndpointPairs.add(key);
                    lengthItems.push(s);
                }
            }
        }
    }

    for (let i = 0; i < lengthItems.length; i++) {
        for (let j = i + 1; j < lengthItems.length; j++) {
            const equalLengthCandidate: EqualLengthCandidate = {
                kind: "equal_length",
                itemA: lengthItems[i],
                itemB: lengthItems[j],
            };
            if (holdsPropertyCandidate(equalLengthCandidate, tol)) {
                candidates.push(equalLengthCandidate);
            }
        }
    }

    const lines = shapes.filter(
        /**
         * @brief 線要素のみを抽出する。
         * @param s 判定対象の図形。
         * @return 線要素ならtrue。
         */
        (s): s is AbstractLine => {
            return s instanceof AbstractLine;
        }
    );

    for (let i = 0; i < lines.length; i++) {
        for (let j = i + 1; j < lines.length; j++) {
            const parallelCandidate: ParallelCandidate = {
                kind: "parallel",
                lineA: lines[i],
                lineB: lines[j],
            };
            if (holdsPropertyCandidate(parallelCandidate, tol)) {
                candidates.push(parallelCandidate);
            }

            const perpendicularCandidate: PerpendicularCandidate = {
                kind: "perpendicular",
                lineA: lines[i],
                lineB: lines[j],
            };
            if (holdsPropertyCandidate(perpendicularCandidate, tol)) {
                candidates.push(perpendicularCandidate);
            }
        }
    }

    return candidates;
}

/**
 * @brief 環境内のすべての点の現在座標を保存する。
 * @param env 対象の作図環境。
 * @return 点と座標の対応表。
 */
export function snapshotPointPositions(env: Env): Map<Point, Vec2> {
    const snapshot = new Map<Point, Vec2>();
    if (env.view == undefined) {
        return snapshot;
    }
    const shapes = env.view.allRealShapes();
    for (const s of shapes) {
        if (s instanceof Point) {
            snapshot.set(s, s.position.copy());
        }
    }
    return snapshot;
}

/**
 * @brief 保存した座標へすべての点を復元し、依存図形を再計算する。
 * @param env 対象の作図環境。
 * @param snapshot 復元する点と座標の対応表。
 */
export function restorePointPositions(env: Env, snapshot: Map<Point, Vec2>): void {
    if (env.view == undefined) {
        return;
    }
    env.view.changed.clear();
    for (const [point, pos] of snapshot.entries()) {
        point.setPosition(pos.copy());
    }
    try {
        env.view.updateShapes();
    }
    finally {
        env.view.changed.clear();
    }
}

/**
 * @brief 微小移動の対象となる自由点・半自由点を収集する。
 * @param env 対象の作図環境。
 * @return 移動可能な点の配列。
 */
export function getMovablePoints(env: Env): Point[] {
    if (env.view == undefined) {
        return [];
    }

    const shapes = env.view.allRealShapes();
    const dependentIntersectionPoints = new Set<Point>();

    for (const s of shapes) {
        if (s instanceof LineArcIntersection || s instanceof ArcArcIntersection) {
            dependentIntersectionPoints.add(s.pointA);
            dependentIntersectionPoints.add(s.pointB);
        }
    }

    const movable: Point[] = [];
    for (const s of shapes) {
        if (!(s instanceof Point)) {
            continue;
        }
        if (dependentIntersectionPoints.has(s)) {
            continue;
        }
        if (s.dependencies().length > 0) {
            continue;
        }
        if (s.getBounds().length >= 2) {
            continue;
        }
        movable.push(s);
    }

    return movable;
}

/**
 * @brief 点群の広がりから微小移動の基準スケールを求める。
 * @param points 対象となる点の配列。
 * @return 基準スケール。点が1個以下または重なっている場合は1。
 */
function computeFigureScale(points: Point[]): number {
    if (points.length <= 1) {
        return 1;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const p of points) {
        if (!isFiniteVec2(p.position)) {
            continue;
        }
        minX = Math.min(minX, p.position.x);
        maxX = Math.max(maxX, p.position.x);
        minY = Math.min(minY, p.position.y);
        maxY = Math.max(maxY, p.position.y);
    }

    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
        return 1;
    }
    const diag = Math.hypot(maxX - minX, maxY - minY);
    if (diag <= 1e-6) {
        return 1;
    }
    return diag;
}

/**
 * @brief 再計算後のすべての点・線が有限かつ非退化な状態か検査する。
 * @param env 対象の作図環境。
 * @return 状態が健全ならtrue。
 */
function isGeometryStateValid(env: Env): boolean {
    if (env.view == undefined) {
        return false;
    }
    const shapes = env.view.allRealShapes();
    for (const s of shapes) {
        if (s instanceof Point) {
            if (!isFiniteVec2(s.position)) {
                return false;
            }
        }
        else if (s instanceof AbstractLine) {
            if (!isFiniteVec2(s.e) || s.e.len() <= 1e-8) {
                return false;
            }
        }
    }
    return true;
}

/**
 * @brief 環境内の移動可能な点（自由点・半自由点）を微小移動し、依存図形を再計算する。
 * @param env 対象の作図環境。
 * @param options 微小移動の比率および乱数生成器の設定。
 * @return 破綻なく再計算が完了した場合はtrue、交点消滅や非有限値が発生した場合はfalse。
 */
export function perturbMovablePoints(
    env: Env,
    options?: PerturbPointsOptions
): boolean {
    if (env.view == undefined) {
        return false;
    }

    const ratio = options?.ratio ?? 0.05;
    const random = options?.random ?? Math.random;
    const allPoints = env.view.allRealShapes().filter(
        /**
         * @brief 点要素のみを抽出する。
         * @param s 判定対象の図形。
         * @return 点要素ならtrue。
         */
        (s): s is Point => {
            return s instanceof Point;
        }
    );
    const movablePoints = getMovablePoints(env);
    if (movablePoints.length === 0) {
        return false;
    }

    const step = computeFigureScale(allPoints) * ratio;
    env.view.changed.clear();

    try {
        for (const point of movablePoints) {
            const dx = (random() * 2 - 1) * step;
            const dy = (random() * 2 - 1) * step;
            const target = point.position.add(new Vec2(dx, dy));
            const bounds = point.getBounds();

            if (bounds.length === 0) {
                point.setPosition(target);
            }
            else if (bounds.length === 1) {
                const bound = bounds[0];
                if (bound instanceof AbstractLine || bound instanceof CircleArc) {
                    bound.adjustPosition(point, target);
                    env.view.changed.add(point);
                }
            }
            point.calc();
        }

        env.view.updateShapes();
    }
    catch {
        return false;
    }

    return isGeometryStateValid(env);
}

/**
 * @brief 指定した性質候補が点の微小移動後も変わらないかを複数試行で検証する。
 * @param env 対象の作図環境。検証終了後は元の座標へ必ず復元する。
 * @param candidates 検証対象の性質候補一覧。
 * @param options 試行回数・移動比率・許容誤差・乱数シードの設定。
 * @return 各性質候補の不変性検証結果の配列。
 */
export function verifyPropertyInvariance(
    env: Env,
    candidates: PropertyCandidate[],
    options?: VerifyInvarianceOptions
): PropertyVerificationResult[] {
    if (env.view == undefined || candidates.length === 0) {
        return [];
    }

    const trials = options?.trials ?? 5;
    const ratio = options?.ratio ?? 0.05;
    const tol = resolveTolerances(options);
    const random = options?.seed !== undefined ? createSeededRandom(options.seed) : Math.random;

    const snapshot = snapshotPointPositions(env);
    const passedCounts = new Array<number>(candidates.length).fill(0);
    let validTrials = 0;

    try {
        const maxAttempts = trials * 3;
        for (let attempt = 0; attempt < maxAttempts && validTrials < trials; attempt++) {
            restorePointPositions(env, snapshot);
            const ok = perturbMovablePoints(env, { ratio, random });
            if (!ok) {
                continue;
            }

            validTrials++;
            for (let i = 0; i < candidates.length; i++) {
                if (holdsPropertyCandidate(candidates[i], tol)) {
                    passedCounts[i]++;
                }
            }
        }
    }
    finally {
        restorePointPositions(env, snapshot);
    }

    return candidates.map(
        /**
         * @brief 候補ごとの集計結果を検証結果オブジェクトへまとめる。
         * @param candidate 性質候補。
         * @param index 候補の添字。
         * @return 不変性検証結果。
         */
        (candidate, index) => {
            const passedTrials = passedCounts[index];
            return {
                candidate,
                invariant: validTrials > 0 && passedTrials === validTrials,
                passedTrials,
                validTrials,
            };
        }
    );
}

/**
 * @brief 図形の性質候補を探索し、点の微小移動後も変わらない性質だけをまとめて調べる。
 * @param env 対象の作図環境。検証終了後は元の座標へ必ず復元する。
 * @param options 試行回数・移動比率・許容誤差・乱数シードの設定。
 * @return 各性質候補の不変性検証結果の配列。
 */
export function discoverInvariantProperties(
    env: Env,
    options?: VerifyInvarianceOptions
): PropertyVerificationResult[] {
    const candidates = findPropertyCandidates(env, options);
    return verifyPropertyInvariance(env, candidates, options);
}
