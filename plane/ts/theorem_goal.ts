/**
 * @file plane/ts/theorem_goal.ts
 * @brief 定理の主張（証明目標）を仮定状態と完了状態の差分から抽出し、任意の作図環境で目標がすべて達成されたかを自動判定する。
 */
import type { Angle, LengthSymbol } from "./dimension_symbol";
import { Angle as AngleClass, LengthSymbol as LengthSymbolClass } from "./dimension_symbol";
import type { Env } from "./env";
import type { AngleSumRelation, AreaSumRelation, LengthRatioRelation, LengthSumRelation } from "./relations";
import { getParallelLines, getPointsFromLine, isEqualAngle, isEqualArea, isEqualLength, isPerpendicular } from "./relations";
import { AbstractLine, Point, Polygon, Triangle } from "./shape";

/**
 * @brief 幾何的フォールバック照合に用いる点の参照情報を表す。
 */
export interface GoalPointRef {
    /**
     * @brief 正解環境での点ID。
     */
    readonly id: string;
    /**
     * @brief 正解環境でのX座標。
     */
    readonly x: number;
    /**
     * @brief 正解環境でのY座標。
     */
    readonly y: number;
}

/**
 * @brief 幾何的フォールバック照合に用いる直線の参照情報を表す。
 */
export interface GoalLineRef {
    /**
     * @brief 正解環境での直線ID。
     */
    readonly id: string;
    /**
     * @brief 直線上に属する点の参照情報一覧。
     */
    readonly points: GoalPointRef[];
    /**
     * @brief 直線の単位方向ベクトルX成分。
     */
    readonly ex: number;
    /**
     * @brief 直線の単位方向ベクトルY成分。
     */
    readonly ey: number;
}

/**
 * @brief 幾何的フォールバック照合に用いる角度の参照情報を表す。
 */
export interface GoalAngleRef {
    /**
     * @brief 正解環境での角記号ID。
     */
    readonly id: string;
    /**
     * @brief 頂点の参照情報。
     */
    readonly vertex: GoalPointRef;
    /**
     * @brief 始辺方向の単位ベクトルX成分。
     */
    readonly eAx: number;
    /**
     * @brief 始辺方向の単位ベクトルY成分。
     */
    readonly eAy: number;
    /**
     * @brief 終辺方向の単位ベクトルX成分。
     */
    readonly eBx: number;
    /**
     * @brief 終辺方向の単位ベクトルY成分。
     */
    readonly eBy: number;
}

/**
 * @brief 幾何的フォールバック照合に用いる寸法記号の参照情報を表す。
 */
export interface GoalLengthSymbolRef {
    /**
     * @brief 正解環境での寸法記号ID。
     */
    readonly id: string;
    /**
     * @brief 一方の端点の参照情報。
     */
    readonly pointA: GoalPointRef;
    /**
     * @brief 他方の端点の参照情報。
     */
    readonly pointB: GoalPointRef;
}

/**
 * @brief 幾何的フォールバック照合に用いる多角形の参照情報を表す。
 */
export interface GoalPolygonRef {
    /**
     * @brief 正解環境での多角形ID。
     */
    readonly id: string;
    /**
     * @brief 頂点群の参照情報一覧。
     */
    readonly points: GoalPointRef[];
}

/**
 * @brief 定理の主張を構成する単一の証明目標を表す。
 */
export type TheoremGoal =
    | {
        /**
         * @brief 等角目標。
         */
        readonly kind: "equal_angle";
        /**
         * @brief 一方の角。
         */
        readonly angleA: GoalAngleRef;
        /**
         * @brief 他方の角。
         */
        readonly angleB: GoalAngleRef;
    }
    | {
        /**
         * @brief 直角目標。
         */
        readonly kind: "right_angle";
        /**
         * @brief 対象の角。
         */
        readonly angle: GoalAngleRef;
        /**
         * @brief 角をなす一方の直線。
         */
        readonly lineA: GoalLineRef;
        /**
         * @brief 角をなす他方の直線。
         */
        readonly lineB: GoalLineRef;
    }
    | {
        /**
         * @brief 等長目標。
         */
        readonly kind: "equal_length";
        /**
         * @brief 一方の寸法記号。
         */
        readonly lengthA: GoalLengthSymbolRef;
        /**
         * @brief 他方の寸法記号。
         */
        readonly lengthB: GoalLengthSymbolRef;
    }
    | {
        /**
         * @brief 平行目標。
         */
        readonly kind: "parallel";
        /**
         * @brief 一方の直線。
         */
        readonly lineA: GoalLineRef;
        /**
         * @brief 他方の直線。
         */
        readonly lineB: GoalLineRef;
    }
    | {
        /**
         * @brief 垂直目標。
         */
        readonly kind: "perpendicular";
        /**
         * @brief 一方の直線。
         */
        readonly lineA: GoalLineRef;
        /**
         * @brief 他方の直線。
         */
        readonly lineB: GoalLineRef;
    }
    | {
        /**
         * @brief 等積目標。
         */
        readonly kind: "equal_area";
        /**
         * @brief 一方の多角形。
         */
        readonly polyA: GoalPolygonRef;
        /**
         * @brief 他方の多角形。
         */
        readonly polyB: GoalPolygonRef;
    }
    | {
        /**
         * @brief 比例式目標。
         */
        readonly kind: "length_ratio";
        /**
         * @brief 左辺分子の寸法記号一覧。
         */
        readonly leftNum: GoalLengthSymbolRef[];
        /**
         * @brief 左辺分母の寸法記号一覧。
         */
        readonly leftDen: GoalLengthSymbolRef[];
        /**
         * @brief 右辺分子の寸法記号一覧。
         */
        readonly rightNum: GoalLengthSymbolRef[];
        /**
         * @brief 右辺分母の寸法記号一覧。
         */
        readonly rightDen: GoalLengthSymbolRef[];
    }
    | {
        /**
         * @brief 角の和目標。
         */
        readonly kind: "angle_sum";
        /**
         * @brief 和の種別（right / pi / two_pi / equal）。
         */
        readonly sumKind: "right" | "pi" | "two_pi" | "equal";
        /**
         * @brief 左辺の角一覧。
         */
        readonly terms: GoalAngleRef[];
        /**
         * @brief 右辺全体の角（equal時）。
         */
        readonly total?: GoalAngleRef;
    }
    | {
        /**
         * @brief 長さの和目標。
         */
        readonly kind: "length_sum";
        /**
         * @brief 左辺の部分寸法記号一覧。
         */
        readonly terms: GoalLengthSymbolRef[];
        /**
         * @brief 右辺全体の寸法記号。
         */
        readonly total: GoalLengthSymbolRef;
    }
    | {
        /**
         * @brief 面積の和目標。
         */
        readonly kind: "area_sum";
        /**
         * @brief 左辺の部分多角形一覧。
         */
        readonly terms: GoalPolygonRef[];
        /**
         * @brief 右辺全体の多角形。
         */
        readonly total: GoalPolygonRef;
    }
    | {
        /**
         * @brief 三角形の合同目標。
         */
        readonly kind: "congruent_triangles";
        /**
         * @brief 1つ目の三角形の3頂点。
         */
        readonly triA: GoalPointRef[];
        /**
         * @brief 2つ目の三角形の対応する3頂点。
         */
        readonly triB: GoalPointRef[];
    }
    | {
        /**
         * @brief 三角形の相似目標。
         */
        readonly kind: "similar_triangles";
        /**
         * @brief 1つ目の三角形の3頂点。
         */
        readonly triA: GoalPointRef[];
        /**
         * @brief 2つ目の三角形の対応する3頂点。
         */
        readonly triB: GoalPointRef[];
    }
    | {
        /**
         * @brief 場合分け証明完了目標。
         */
        readonly kind: "case_split_proved";
        /**
         * @brief ルートノードに要求される最小分岐子ノード数。
         */
        readonly minChildren: number;
        /**
         * @brief ルートノードのproved確定まで要求する場合はtrue。
         */
        readonly requireProved: boolean;
    };

/**
 * @brief 1つの定理が持つすべての証明目標の集合を表す。
 */
export interface TheoremGoalSet {
    /**
     * @brief 主張対象として指定された図形ID一覧。
     */
    readonly conclusionShapeIds: string[];
    /**
     * @brief 達成すべき証明目標一覧。
     */
    readonly goals: TheoremGoal[];
}

/**
 * @brief 現在の作図環境に対する目標達成判定の結果を表す。
 */
export interface TheoremGoalEvaluation {
    /**
     * @brief すべての目標が達成されていればtrue。
     */
    readonly completed: boolean;
    /**
     * @brief 目標の総数。
     */
    readonly totalCount: number;
    /**
     * @brief 達成済みの目標件数。
     */
    readonly satisfiedCount: number;
    /**
     * @brief 各目標ごとの達成フラグ。
     */
    readonly satisfiedFlags: boolean[];
}

/**
 * @brief 座標近傍照合の許容誤差。
 */
const POINT_TOL = 1e-3;
/**
 * @brief 単位方向ベクトル一致判定の内積しきい値。
 */
const DIR_DOT_TOL = 0.999;

/**
 * @brief 点から参照情報を作成する。
 * @param pt 対象の点。
 * @return 点の参照情報。
 */
function makePointRef(pt: Point): GoalPointRef {
    return {
        id: pt.id,
        x: pt.position.x,
        y: pt.position.y,
    };
}

/**
 * @brief 直線から参照情報を作成する。
 * @param env 作図環境。
 * @param line 対象の直線。
 * @return 直線の参照情報。
 */
function makeLineRef(env: Env, line: AbstractLine): GoalLineRef {
    const pts = Array.from(getPointsFromLine(env, line)).map(
        /**
         * @brief 点を参照情報へ変換する。
         * @param p 対象の点。
         * @return 点の参照情報。
         */
        p => makePointRef(p));
    return {
        id: line.id,
        points: pts,
        ex: line.e.x,
        ey: line.e.y,
    };
}

/**
 * @brief 角記号から参照情報を作成する。
 * @param angle 対象の角記号。
 * @return 角記号の参照情報。
 */
function makeAngleRef(angle: Angle): GoalAngleRef {
    return {
        id: angle.id,
        vertex: makePointRef(angle.intersection),
        eAx: angle.eA.x,
        eAy: angle.eA.y,
        eBx: angle.eB.x,
        eBy: angle.eB.y,
    };
}

/**
 * @brief 寸法記号から参照情報を作成する。
 * @param sym 対象の寸法記号。
 * @return 寸法記号の参照情報。
 */
function makeLengthRef(sym: LengthSymbol): GoalLengthSymbolRef {
    return {
        id: sym.id,
        pointA: makePointRef(sym.pointA),
        pointB: makePointRef(sym.pointB),
    };
}

/**
 * @brief 多角形から参照情報を作成する。
 * @param poly 対象の多角形。
 * @return 多角形の参照情報。
 */
function makePolygonRef(poly: Polygon): GoalPolygonRef {
    return {
        id: poly.id,
        points: poly.points.map(
            /**
             * @brief 頂点を参照情報へ変換する。
             * @param p 頂点。
             * @return 点の参照情報。
             */
            p => makePointRef(p)),
    };
}

/**
 * @brief 順不同のペアキーを生成する。
 * @param a 一方のキー。
 * @param b 他方のキー。
 * @return 正規化されたペアキー。
 */
function unorderedPairKey(a: string, b: string): string {
    return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/**
 * @brief 指定環境内で参照情報に対応する点をID優先・座標フォールバックで解決する。
 * @param env 検索対象の作図環境。
 * @param ref 点の参照情報。
 * @param allPoints 環境内の全点配列。
 * @return 対応する点。見つからなければundefined。
 */
function resolvePoint(env: Env, ref: GoalPointRef, allPoints: Point[]): Point | undefined {
    const byId = env.idMap.get(ref.id);
    if (byId instanceof Point) {
        return byId;
    }
    let best: Point | undefined;
    let bestDist = POINT_TOL;
    for (const pt of allPoints) {
        const dx = pt.position.x - ref.x;
        const dy = pt.position.y - ref.y;
        const d = Math.hypot(dx, dy);
        if (d < bestDist) {
            bestDist = d;
            best = pt;
        }
    }
    return best;
}

/**
 * @brief 指定環境内で参照情報に対応する直線をID優先・所属点と方向フォールバックで解決する。
 * @param env 検索対象の作図環境。
 * @param ref 直線の参照情報。
 * @param allPoints 環境内の全点配列。
 * @param allLines 環境内の全直線配列。
 * @return 対応する直線。見つからなければundefined。
 */
function resolveLine(
    env: Env,
    ref: GoalLineRef,
    allPoints: Point[],
    allLines: AbstractLine[]
): AbstractLine | undefined {
    const byId = env.idMap.get(ref.id);
    if (byId instanceof AbstractLine) {
        return byId;
    }
    const resolvedPointIds = new Set<string>();
    for (const pr of ref.points) {
        const pt = resolvePoint(env, pr, allPoints);
        if (pt !== undefined) {
            resolvedPointIds.add(pt.id);
        }
    }
    for (const line of allLines) {
        const dot = Math.abs(line.e.x * ref.ex + line.e.y * ref.ey);
        if (dot < DIR_DOT_TOL) {
            continue;
        }
        const ptsOnLine = getPointsFromLine(env, line);
        let matchCount = 0;
        for (const p of ptsOnLine) {
            if (resolvedPointIds.has(p.id)) {
                matchCount++;
            }
        }
        if (matchCount >= 2) {
            return line;
        }
        if (matchCount >= 1 && resolvedPointIds.size === 1) {
            return line;
        }
    }
    return undefined;
}

/**
 * @brief 指定環境内で参照情報に対応する角記号をID優先・頂点と2半直線方向フォールバックで解決する。
 * @param env 検索対象の作図環境。
 * @param ref 角記号の参照情報。
 * @param allPoints 環境内の全点配列。
 * @param allAngles 環境内の全角記号配列。
 * @return 対応する角記号。見つからなければundefined。
 */
function resolveAngle(
    env: Env,
    ref: GoalAngleRef,
    allPoints: Point[],
    allAngles: Angle[]
): Angle | undefined {
    const byId = env.idMap.get(ref.id);
    if (byId instanceof AngleClass) {
        return byId;
    }
    const vertex = resolvePoint(env, ref.vertex, allPoints);
    if (vertex === undefined) {
        return undefined;
    }
    for (const angle of allAngles) {
        if (angle.intersection.id !== vertex.id) {
            continue;
        }
        const same = (angle.eA.x * ref.eAx + angle.eA.y * ref.eAy) >= DIR_DOT_TOL
            && (angle.eB.x * ref.eBx + angle.eB.y * ref.eBy) >= DIR_DOT_TOL;
        if (same) {
            return angle;
        }
    }
    return undefined;
}

/**
 * @brief 指定環境内で参照情報に対応する寸法記号をID優先・2端点フォールバックで解決する。
 * @param env 検索対象の作図環境。
 * @param ref 寸法記号の参照情報。
 * @param allPoints 環境内の全点配列。
 * @param allSymbols 環境内の全寸法記号配列。
 * @return 対応する寸法記号。見つからなければundefined。
 */
function resolveLengthSymbol(
    env: Env,
    ref: GoalLengthSymbolRef,
    allPoints: Point[],
    allSymbols: LengthSymbol[]
): LengthSymbol | undefined {
    const byId = env.idMap.get(ref.id);
    if (byId instanceof LengthSymbolClass) {
        return byId;
    }
    const pA = resolvePoint(env, ref.pointA, allPoints);
    const pB = resolvePoint(env, ref.pointB, allPoints);
    if (pA === undefined || pB === undefined) {
        return undefined;
    }
    return allSymbols.find(
        /**
         * @brief 2端点が一致する寸法記号かを判定する。
         * @param sym 寸法記号候補。
         * @return 一致すればtrue。
         */
        sym => (sym.pointA.id === pA.id && sym.pointB.id === pB.id)
            || (sym.pointA.id === pB.id && sym.pointB.id === pA.id));
}

/**
 * @brief 指定環境内で参照情報に対応する多角形をID優先・頂点集合フォールバックで解決する。
 * @param env 検索対象の作図環境。
 * @param ref 多角形の参照情報。
 * @param allPoints 環境内の全点配列。
 * @param allPolygons 環境内の全多角形配列。
 * @return 対応する多角形。見つからなければundefined。
 */
function resolvePolygon(
    env: Env,
    ref: GoalPolygonRef,
    allPoints: Point[],
    allPolygons: Polygon[]
): Polygon | undefined {
    const byId = env.idMap.get(ref.id);
    if (byId instanceof Polygon) {
        return byId;
    }
    const targetIds = new Set<string>();
    for (const pr of ref.points) {
        const pt = resolvePoint(env, pr, allPoints);
        if (pt === undefined) {
            return undefined;
        }
        targetIds.add(pt.id);
    }
    return allPolygons.find(
        /**
         * @brief 頂点集合が一致する多角形かを判定する。
         * @param poly 多角形候補。
         * @return 一致すればtrue。
         */
        poly => poly.points.length === targetIds.size && poly.points.every(
            /**
             * @brief 頂点が含まれるか判定する。
             * @param pt 頂点。
             * @return 含まれればtrue。
             */
            pt => targetIds.has(pt.id)));
}

/**
 * @brief 指定した同値判定のもとで2つの配列が順不同マルチセットとして一致するか調べる。
 * @param a 一方の配列。
 * @param b 他方の配列。
 * @param equals 要素同士の同値判定関数。
 * @return マルチセットとして一致すればtrue。
 */
function multisetEquals<T>(a: T[], b: T[], equals: (x: T, y: T) => boolean): boolean {
    if (a.length !== b.length) {
        return false;
    }
    const used = new Array<boolean>(b.length).fill(false);
    for (const itemA of a) {
        let matched = false;
        for (let j = 0; j < b.length; j++) {
            if (!used[j] && equals(itemA, b[j])) {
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
 * @brief 2つの角度が環境内で等しいか（同一・等角・直角同士）を判定する。
 * @param env 作図環境。
 * @param a 一方の角。
 * @param b 他方の角。
 * @return 等しければtrue。
 */
function anglesEquivalent(env: Env, a: Angle, b: Angle): boolean {
    if (a === b || isEqualAngle(env, a, b)) {
        return true;
    }
    const rightA = a.isRightAngle() || env.relations.rightAngles.has(a) || isPerpendicular(env, a.lineA, a.lineB);
    const rightB = b.isRightAngle() || env.relations.rightAngles.has(b) || isPerpendicular(env, b.lineA, b.lineB);
    return rightA && rightB;
}

/**
 * @brief 2つの寸法記号が環境内で等しいか（同一または等長）を判定する。
 * @param env 作図環境。
 * @param a 一方の寸法記号。
 * @param b 他方の寸法記号。
 * @return 等しければtrue。
 */
function lengthsEquivalent(env: Env, a: LengthSymbol, b: LengthSymbol): boolean {
    return a === b || isEqualLength(env, a, b);
}

/**
 * @brief 2つの多角形が環境内で等積か（同一または等積）を判定する。
 * @param env 作図環境。
 * @param a 一方の多角形。
 * @param b 他方の多角形。
 * @return 等積であればtrue。
 */
function areasEquivalent(env: Env, a: Polygon, b: Polygon): boolean {
    return a === b || isEqualArea(env, a, b);
}

/**
 * @brief 2つの比例式（leftNum/leftDen = rightNum/rightDen）が左右反転・上下反転・乗算同値を含め一致するか判定する。
 * @param env 作図環境。
 * @param targetLeftNum 目標の左辺分子。
 * @param targetLeftDen 目標の左辺分母。
 * @param targetRightNum 目標の右辺分子。
 * @param targetRightDen 目標の右辺分母。
 * @param rel 環境に登録されている比例関係。
 * @return 同値な比例式であればtrue。
 */
function matchesLengthRatio(
    env: Env,
    targetLeftNum: LengthSymbol[],
    targetLeftDen: LengthSymbol[],
    targetRightNum: LengthSymbol[],
    targetRightDen: LengthSymbol[],
    rel: LengthRatioRelation
): boolean {
    const eq = (x: LengthSymbol, y: LengthSymbol): boolean => lengthsEquivalent(env, x, y);
    // leftNum * rightDen = rightNum * leftDen の積の等式として比較する（左右入替も許容）。
    const targetCrossA = [...targetLeftNum, ...targetRightDen];
    const targetCrossB = [...targetRightNum, ...targetLeftDen];
    const relCrossA = [...rel.leftNum, ...rel.rightDen];
    const relCrossB = [...rel.rightNum, ...rel.leftDen];
    const sameOrder = multisetEquals(targetCrossA, relCrossA, eq) && multisetEquals(targetCrossB, relCrossB, eq);
    const swapOrder = multisetEquals(targetCrossA, relCrossB, eq) && multisetEquals(targetCrossB, relCrossA, eq);
    return sameOrder || swapOrder;
}

/**
 * @brief 指定した2組の三角形頂点列が、対応を保って環境内の合同・相似リストに含まれるか判定する。
 * @param triA 1つ目の三角形の3頂点。
 * @param triB 2つ目の三角形の対応する3頂点。
 * @param groups 合同または相似三角形グループの配列。
 * @return 対応する合同・相似関係が存在すればtrue。
 */
function matchesTrianglePair(
    triA: Point[],
    triB: Point[],
    groups: Iterable<Iterable<Triangle>>
): boolean {
    if (triA.length !== 3 || triB.length !== 3) {
        return false;
    }

    /**
     * @brief 2つの三角形が頂点対応を保って一致するか調べる。
     * @param t1 グループ内の三角形1。
     * @param t2 グループ内の三角形2。
     * @param expected1 期待する三角形1の頂点列。
     * @param expected2 期待する三角形2の頂点列。
     * @return 対応を保って一致すればtrue。
     */
    const pairMatches = (t1: Triangle, t2: Triangle, expected1: Point[], expected2: Point[]): boolean => {
        const perm: number[] = [];
        for (let i = 0; i < 3; i++) {
            const idx = t1.points.findIndex(
                /**
                 * @brief 頂点IDの一致を調べる。
                 * @param p 候補頂点。
                 * @return 一致すればtrue。
                 */
                p => p.id === expected1[i].id);
            if (idx < 0) {
                return false;
            }
            perm.push(idx);
        }
        for (let i = 0; i < 3; i++) {
            if (t2.points[perm[i]].id !== expected2[i].id) {
                return false;
            }
        }
        return true;
    };

    for (const group of groups) {
        const tris = Array.from(group);
        for (let i = 0; i < tris.length; i++) {
            for (let j = i + 1; j < tris.length; j++) {
                if (pairMatches(tris[i], tris[j], triA, triB) || pairMatches(tris[j], tris[i], triA, triB)) {
                    return true;
                }
            }
        }
    }
    return false;
}

/**
 * @brief 単一の角の和関係が環境内で成立しているか調べる。
 * @param env 作図環境。
 * @param sumKind 和の種別。
 * @param terms 左辺の角配列。
 * @param total 右辺の角（equal時）。
 * @return 成立していればtrue。
 */
function matchesAngleSum(
    env: Env,
    sumKind: "right" | "pi" | "two_pi" | "equal",
    terms: Angle[],
    total: Angle | undefined
): boolean {
    const eq = (x: Angle, y: Angle): boolean => anglesEquivalent(env, x, y);
    for (const rel of env.relations.angleSums) {
        if (rel.kind !== sumKind) {
            continue;
        }
        if (!multisetEquals(terms, rel.terms, eq)) {
            continue;
        }
        if (sumKind === "equal") {
            if (total !== undefined && rel.total !== undefined && eq(total, rel.total)) {
                return true;
            }
        }
        else {
            return true;
        }
    }
    return false;
}

/**
 * @brief 単一の長さの和関係が環境内で成立しているか調べる。
 * @param env 作図環境。
 * @param terms 左辺の部分長さ記号配列。
 * @param total 右辺全体の長さ記号。
 * @return 成立していればtrue。
 */
function matchesLengthSum(env: Env, terms: LengthSymbol[], total: LengthSymbol): boolean {
    const eq = (x: LengthSymbol, y: LengthSymbol): boolean => lengthsEquivalent(env, x, y);
    for (const rel of env.relations.lengthSums) {
        if (eq(total, rel.total) && multisetEquals(terms, rel.terms, eq)) {
            return true;
        }
    }
    return false;
}

/**
 * @brief 単一の面積の和関係が環境内で成立しているか調べる。
 * @param env 作図環境。
 * @param terms 左辺の部分多角形配列。
 * @param total 右辺全体の多角形。
 * @return 成立していればtrue。
 */
function matchesAreaSum(env: Env, terms: Polygon[], total: Polygon): boolean {
    const eq = (x: Polygon, y: Polygon): boolean => areasEquivalent(env, x, y);
    for (const rel of env.relations.areaSums) {
        if (eq(total, rel.total) && multisetEquals(terms, rel.terms, eq)) {
            return true;
        }
    }
    return false;
}

/**
 * @brief 仮定状態(startEnv)と証明完了状態(endEnv)の差分から、主張図形IDに基づく証明目標集合を抽出する。
 * @param startEnv theoremStartIndex時点（仮定のみ）の作図環境。
 * @param endEnv 全操作完了時点の作図環境。
 * @param theoremConclusionShapeIds 主張対象として指定された図形ID一覧。
 * @return 抽出された証明目標集合。
 */
export function extractTheoremGoals(
    startEnv: Env,
    endEnv: Env,
    theoremConclusionShapeIds: string[]
): TheoremGoalSet {
    const conclusionSet = new Set<string>(theoremConclusionShapeIds);
    const hasFilter = conclusionSet.size > 0;
    const goals: TheoremGoal[] = [];

    const startShapes = startEnv.view.allRealShapes();
    const startPoints = startShapes.filter(
        /**
         * @brief Pointのみ残す。
         * @param s 対象図形。
         * @return Pointならtrue。
         */
        (s): s is Point => s instanceof Point);
    const startLines = startShapes.filter(
        /**
         * @brief AbstractLineのみ残す。
         * @param s 対象図形。
         * @return AbstractLineならtrue。
         */
        (s): s is AbstractLine => s instanceof AbstractLine);
    const startAngles = startShapes.filter(
        /**
         * @brief Angleのみ残す。
         * @param s 対象図形。
         * @return Angleならtrue。
         */
        (s): s is Angle => s instanceof AngleClass);
    const startSymbols = startShapes.filter(
        /**
         * @brief LengthSymbolのみ残す。
         * @param s 対象図形。
         * @return LengthSymbolならtrue。
         */
        (s): s is LengthSymbol => s instanceof LengthSymbolClass);
    const startPolygons = startShapes.filter(
        /**
         * @brief Polygonのみ残す。
         * @param s 対象図形。
         * @return Polygonならtrue。
         */
        (s): s is Polygon => s instanceof Polygon);

    /**
     * @brief ID一覧が主張フィルタを満たすか判定する。
     * @param ids 検査対象のID一覧。
     * @return すべて主張集合に含まれる（またはフィルタなし）ならtrue。
     */
    const allInConclusion = (ids: string[]): boolean => {
        if (!hasFilter) {
            return true;
        }
        return ids.length > 0 && ids.every(
            /**
             * @brief IDが主張集合に含まれるか調べる。
             * @param id 対象ID。
             * @return 含まれればtrue。
             */
            id => conclusionSet.has(id));
    };

    // 1. 新規の等角目標。
    const seenEqualAngles = new Set<string>();
    for (const [side0, side1] of endEnv.relations.supplementaryAngles) {
        for (const eqSet of [side0, side1]) {
            const group = Array.from(eqSet);
            for (let i = 0; i < group.length; i++) {
                for (let j = i + 1; j < group.length; j++) {
                    const a1 = group[i];
                    const a2 = group[j];
                    if (!allInConclusion([a1.id, a2.id])) {
                        continue;
                    }
                    const key = unorderedPairKey(a1.id, a2.id);
                    if (seenEqualAngles.has(key)) {
                        continue;
                    }
                    const ref1 = makeAngleRef(a1);
                    const ref2 = makeAngleRef(a2);
                    const s1 = resolveAngle(startEnv, ref1, startPoints, startAngles);
                    const s2 = resolveAngle(startEnv, ref2, startPoints, startAngles);
                    if (s1 !== undefined && s2 !== undefined && anglesEquivalent(startEnv, s1, s2)) {
                        continue;
                    }
                    seenEqualAngles.add(key);
                    goals.push({ kind: "equal_angle", angleA: ref1, angleB: ref2 });
                }
            }
        }
    }

    // 2. 新規の直角目標。
    const seenRightAngles = new Set<string>();
    for (const shape of endEnv.view.allRealShapes()) {
        if (!(shape instanceof AngleClass)) {
            continue;
        }
        if (!allInConclusion([shape.id])) {
            continue;
        }
        const isRightEnd = shape.isRightAngle()
            || endEnv.relations.rightAngles.has(shape)
            || isPerpendicular(endEnv, shape.lineA, shape.lineB);
        if (!isRightEnd || seenRightAngles.has(shape.id)) {
            continue;
        }
        const ref = makeAngleRef(shape);
        const startAngle = resolveAngle(startEnv, ref, startPoints, startAngles);
        if (startAngle !== undefined) {
            const isRightStart = startAngle.isRightAngle()
                || startEnv.relations.rightAngles.has(startAngle)
                || isPerpendicular(startEnv, startAngle.lineA, startAngle.lineB);
            if (isRightStart) {
                continue;
            }
        }
        seenRightAngles.add(shape.id);
        goals.push({
            kind: "right_angle",
            angle: ref,
            lineA: makeLineRef(endEnv, shape.lineA),
            lineB: makeLineRef(endEnv, shape.lineB),
        });
    }

    // 3. 新規の等長目標。
    const seenEqualLengths = new Set<string>();
    for (const eqSet of endEnv.relations.equalLengths) {
        const group = Array.from(eqSet);
        for (let i = 0; i < group.length; i++) {
            for (let j = i + 1; j < group.length; j++) {
                const l1 = group[i];
                const l2 = group[j];
                if (!allInConclusion([l1.id, l2.id])) {
                    continue;
                }
                const key = unorderedPairKey(l1.id, l2.id);
                if (seenEqualLengths.has(key)) {
                    continue;
                }
                const ref1 = makeLengthRef(l1);
                const ref2 = makeLengthRef(l2);
                const s1 = resolveLengthSymbol(startEnv, ref1, startPoints, startSymbols);
                const s2 = resolveLengthSymbol(startEnv, ref2, startPoints, startSymbols);
                if (s1 !== undefined && s2 !== undefined && isEqualLength(startEnv, s1, s2)) {
                    continue;
                }
                seenEqualLengths.add(key);
                goals.push({ kind: "equal_length", lengthA: ref1, lengthB: ref2 });
            }
        }
    }

    // 4. 新規の平行・垂直目標。
    const seenParallel = new Set<string>();
    const seenPerp = new Set<string>();
    for (const [side0, side1] of endEnv.relations.perpendicularPairs) {
        for (const parSet of [side0, side1]) {
            const group = Array.from(parSet);
            for (let i = 0; i < group.length; i++) {
                for (let j = i + 1; j < group.length; j++) {
                    const l1 = group[i];
                    const l2 = group[j];
                    if (!allInConclusion([l1.id, l2.id])) {
                        continue;
                    }
                    const key = unorderedPairKey(l1.id, l2.id);
                    if (seenParallel.has(key)) {
                        continue;
                    }
                    const ref1 = makeLineRef(endEnv, l1);
                    const ref2 = makeLineRef(endEnv, l2);
                    const s1 = resolveLine(startEnv, ref1, startPoints, startLines);
                    const s2 = resolveLine(startEnv, ref2, startPoints, startLines);
                    if (s1 !== undefined && s2 !== undefined && getParallelLines(startEnv, s1)?.has(s2) === true) {
                        continue;
                    }
                    seenParallel.add(key);
                    goals.push({ kind: "parallel", lineA: ref1, lineB: ref2 });
                }
            }
        }
        for (const l1 of side0) {
            for (const l2 of side1) {
                if (!allInConclusion([l1.id, l2.id])) {
                    continue;
                }
                const key = unorderedPairKey(l1.id, l2.id);
                if (seenPerp.has(key)) {
                    continue;
                }
                const ref1 = makeLineRef(endEnv, l1);
                const ref2 = makeLineRef(endEnv, l2);
                const s1 = resolveLine(startEnv, ref1, startPoints, startLines);
                const s2 = resolveLine(startEnv, ref2, startPoints, startLines);
                if (s1 !== undefined && s2 !== undefined && isPerpendicular(startEnv, s1, s2)) {
                    continue;
                }
                seenPerp.add(key);
                goals.push({ kind: "perpendicular", lineA: ref1, lineB: ref2 });
            }
        }
    }

    // 5. 新規の等積目標。
    const seenEqualAreas = new Set<string>();
    for (const areaSet of endEnv.relations.equalAreas) {
        const group = Array.from(areaSet);
        for (let i = 0; i < group.length; i++) {
            for (let j = i + 1; j < group.length; j++) {
                const p1 = group[i];
                const p2 = group[j];
                if (!allInConclusion([p1.id, p2.id])) {
                    continue;
                }
                const key = unorderedPairKey(p1.id, p2.id);
                if (seenEqualAreas.has(key)) {
                    continue;
                }
                const ref1 = makePolygonRef(p1);
                const ref2 = makePolygonRef(p2);
                const s1 = resolvePolygon(startEnv, ref1, startPoints, startPolygons);
                const s2 = resolvePolygon(startEnv, ref2, startPoints, startPolygons);
                if (s1 !== undefined && s2 !== undefined && isEqualArea(startEnv, s1, s2)) {
                    continue;
                }
                seenEqualAreas.add(key);
                goals.push({ kind: "equal_area", polyA: ref1, polyB: ref2 });
            }
        }
    }

    // 6. 新規の比例式目標（補助線上の長さ記号は等長な主張記号へ置換して抽出する）。
    const endSymbolsList = endEnv.view.allRealShapes().filter(
        /**
         * @brief LengthSymbolのみを残す。
         * @param s 検査対象の図形。
         * @return LengthSymbolならtrue。
         */
        (s): s is LengthSymbol => s instanceof LengthSymbolClass);
    const mapLengthToConclusion = (sym: LengthSymbol): LengthSymbol | undefined => {
        if (!hasFilter || conclusionSet.has(sym.id)) {
            return sym;
        }
        for (const cand of endSymbolsList) {
            if (conclusionSet.has(cand.id) && lengthsEquivalent(endEnv, sym, cand)) {
                return cand;
            }
        }
        return undefined;
    };

    const seenLengthRatios = new Set<string>();
    for (const rel of endEnv.relations.proportionalLengths) {
        const mapSymList = (list: LengthSymbol[]): LengthSymbol[] | undefined => {
            const out: LengthSymbol[] = [];
            for (const s of list) {
                const ms = mapLengthToConclusion(s);
                if (ms === undefined) {
                    return undefined;
                }
                out.push(ms);
            }
            return out;
        };
        const mLN = mapSymList(rel.leftNum);
        const mLD = mapSymList(rel.leftDen);
        const mRN = mapSymList(rel.rightNum);
        const mRD = mapSymList(rel.rightDen);
        if (mLN === undefined || mLD === undefined || mRN === undefined || mRD === undefined) {
            continue;
        }
        const crossA = [...mLN, ...mRD].map(s => s.id).sort().join(",");
        const crossB = [...mRN, ...mLD].map(s => s.id).sort().join(",");
        const ratioKey = unorderedPairKey(crossA, crossB);
        if (seenLengthRatios.has(ratioKey)) {
            continue;
        }
        const leftNum = mLN.map(makeLengthRef);
        const leftDen = mLD.map(makeLengthRef);
        const rightNum = mRN.map(makeLengthRef);
        const rightDen = mRD.map(makeLengthRef);
        // 既にstartEnvで成立していれば除外する。
        const sLN = leftNum.map(r => resolveLengthSymbol(startEnv, r, startPoints, startSymbols));
        const sLD = leftDen.map(r => resolveLengthSymbol(startEnv, r, startPoints, startSymbols));
        const sRN = rightNum.map(r => resolveLengthSymbol(startEnv, r, startPoints, startSymbols));
        const sRD = rightDen.map(r => resolveLengthSymbol(startEnv, r, startPoints, startSymbols));
        if (sLN.every(x => x !== undefined) && sLD.every(x => x !== undefined)
            && sRN.every(x => x !== undefined) && sRD.every(x => x !== undefined)) {
            const already = startEnv.relations.proportionalLengths.some(
                /**
                 * @brief 仮定側で既に同じ比例式が成立しているか判定する。
                 * @param sr 仮定側の比例関係。
                 * @return 成立していればtrue。
                 */
                sr => matchesLengthRatio(
                    startEnv,
                    sLN as LengthSymbol[],
                    sLD as LengthSymbol[],
                    sRN as LengthSymbol[],
                    sRD as LengthSymbol[],
                    sr
                ));
            if (already) {
                continue;
            }
        }
        seenLengthRatios.add(ratioKey);
        goals.push({ kind: "length_ratio", leftNum, leftDen, rightNum, rightDen });
    }

    // 7. 新規の角の和目標（補助線上の角は等角な主張角へ置換して抽出する）。
    const endAnglesList = endEnv.view.allRealShapes().filter(
        /**
         * @brief Angleのみを残す。
         * @param s 検査対象の図形。
         * @return Angleならtrue。
         */
        (s): s is Angle => s instanceof AngleClass);
    const mapAngleToConclusion = (ang: Angle): Angle | undefined => {
        if (!hasFilter || conclusionSet.has(ang.id)) {
            return ang;
        }
        for (const cand of endAnglesList) {
            if (conclusionSet.has(cand.id) && anglesEquivalent(endEnv, ang, cand)) {
                return cand;
            }
        }
        return undefined;
    };

    const seenAngleSums = new Set<string>();
    for (const rel of endEnv.relations.angleSums) {
        const mappedTermAngles: Angle[] = [];
        let allMapped = true;
        for (const a of rel.terms) {
            const ma = mapAngleToConclusion(a);
            if (ma === undefined) {
                allMapped = false;
                break;
            }
            mappedTermAngles.push(ma);
        }
        if (!allMapped) {
            continue;
        }
        let mappedTotalAngle: Angle | undefined;
        if (rel.total !== undefined) {
            mappedTotalAngle = mapAngleToConclusion(rel.total);
            if (mappedTotalAngle === undefined) {
                continue;
            }
        }
        const sumKey = `${rel.kind}:${mappedTermAngles.map(a => a.id).sort().join(",")}=${mappedTotalAngle?.id ?? ""}`;
        if (seenAngleSums.has(sumKey)) {
            continue;
        }
        const terms = mappedTermAngles.map(makeAngleRef);
        const total = mappedTotalAngle !== undefined ? makeAngleRef(mappedTotalAngle) : undefined;
        const sTerms = terms.map(r => resolveAngle(startEnv, r, startPoints, startAngles));
        const sTotal = total !== undefined ? resolveAngle(startEnv, total, startPoints, startAngles) : undefined;
        if (sTerms.every(x => x !== undefined) && (total === undefined || sTotal !== undefined)) {
            if (matchesAngleSum(startEnv, rel.kind, sTerms as Angle[], sTotal)) {
                continue;
            }
        }
        seenAngleSums.add(sumKey);
        if (total !== undefined) {
            goals.push({ kind: "angle_sum", sumKind: rel.kind, terms, total });
        }
        else {
            goals.push({ kind: "angle_sum", sumKind: rel.kind, terms });
        }
    }

    // 8. 新規の長さの和目標。
    const seenLengthSums = new Set<string>();
    for (const rel of endEnv.relations.lengthSums) {
        const ids = [...rel.terms.map(s => s.id), rel.total.id];
        if (!allInConclusion(ids)) {
            continue;
        }
        const sumKey = `${rel.terms.map(s => s.id).sort().join(",")}=${rel.total.id}`;
        if (seenLengthSums.has(sumKey)) {
            continue;
        }
        const terms = rel.terms.map(makeLengthRef);
        const total = makeLengthRef(rel.total);
        const sTerms = terms.map(r => resolveLengthSymbol(startEnv, r, startPoints, startSymbols));
        const sTotal = resolveLengthSymbol(startEnv, total, startPoints, startSymbols);
        if (sTerms.every(x => x !== undefined) && sTotal !== undefined) {
            if (matchesLengthSum(startEnv, sTerms as LengthSymbol[], sTotal)) {
                continue;
            }
        }
        seenLengthSums.add(sumKey);
        goals.push({ kind: "length_sum", terms, total });
    }

    // 9. 新規の面積の和目標。
    const seenAreaSums = new Set<string>();
    for (const rel of endEnv.relations.areaSums) {
        const ids = [...rel.terms.map(p => p.id), rel.total.id];
        if (!allInConclusion(ids)) {
            continue;
        }
        const sumKey = `${rel.terms.map(p => p.id).sort().join(",")}=${rel.total.id}`;
        if (seenAreaSums.has(sumKey)) {
            continue;
        }
        const terms = rel.terms.map(makePolygonRef);
        const total = makePolygonRef(rel.total);
        const sTerms = terms.map(r => resolvePolygon(startEnv, r, startPoints, startPolygons));
        const sTotal = resolvePolygon(startEnv, total, startPoints, startPolygons);
        if (sTerms.every(x => x !== undefined) && sTotal !== undefined) {
            if (matchesAreaSum(startEnv, sTerms as Polygon[], sTotal)) {
                continue;
            }
        }
        seenAreaSums.add(sumKey);
        goals.push({ kind: "area_sum", terms, total });
    }

    // 10. 新規の三角形合同目標。
    for (const group of endEnv.relations.congruentTriangles) {
        const tris = Array.from(group);
        for (let i = 0; i < tris.length; i++) {
            for (let j = i + 1; j < tris.length; j++) {
                const t1 = tris[i];
                const t2 = tris[j];
                const ids = [...t1.points.map(p => p.id), ...t2.points.map(p => p.id)];
                if (!allInConclusion(ids)) {
                    continue;
                }
                const triA = t1.points.map(makePointRef);
                const triB = t2.points.map(makePointRef);
                const sA = triA.map(r => resolvePoint(startEnv, r, startPoints));
                const sB = triB.map(r => resolvePoint(startEnv, r, startPoints));
                if (sA.every(x => x !== undefined) && sB.every(x => x !== undefined)) {
                    if (matchesTrianglePair(sA as Point[], sB as Point[], startEnv.relations.congruentTriangles)) {
                        continue;
                    }
                }
                goals.push({ kind: "congruent_triangles", triA, triB });
            }
        }
    }

    // 11. 新規の三角形相似目標。
    for (const group of endEnv.relations.similarTriangles) {
        const tris = Array.from(group);
        for (let i = 0; i < tris.length; i++) {
            for (let j = i + 1; j < tris.length; j++) {
                const t1 = tris[i];
                const t2 = tris[j];
                const ids = [...t1.points.map(p => p.id), ...t2.points.map(p => p.id)];
                if (!allInConclusion(ids)) {
                    continue;
                }
                const triA = t1.points.map(makePointRef);
                const triB = t2.points.map(makePointRef);
                const sA = triA.map(r => resolvePoint(startEnv, r, startPoints));
                const sB = triB.map(r => resolvePoint(startEnv, r, startPoints));
                if (sA.every(x => x !== undefined) && sB.every(x => x !== undefined)) {
                    if (matchesTrianglePair(sA as Point[], sB as Point[], startEnv.relations.similarTriangles)) {
                        continue;
                    }
                }
                goals.push({ kind: "similar_triangles", triA, triB });
            }
        }
    }

    // 12. 場合分け証明目標（場合分け分岐が新しく生成または証明完了された場合）。
    if (endEnv.caseTree.root.children.length > startEnv.caseTree.root.children.length && goals.length === 0) {
        goals.push({
            kind: "case_split_proved",
            minChildren: endEnv.caseTree.root.children.length,
            requireProved: endEnv.caseTree.root.status === "proved",
        });
    }

    // もし厳密な全ID一致で1件も抽出できず、主張IDが指定されている場合は、主張IDが1つでも絡む比例式（例：重心2:1の内分で定数比の参照辺が主張ID外にある場合）をフォールバック抽出する。
    if (goals.length === 0 && hasFilter) {
        const seenFallbackRatios = new Set<string>();
        for (const rel of endEnv.relations.proportionalLengths) {
            const allSyms = [...rel.leftNum, ...rel.leftDen, ...rel.rightNum, ...rel.rightDen];
            const hitCount = allSyms.filter(s => conclusionSet.has(s.id)).length;
            if (hitCount >= 2) {
                const crossA = [...rel.leftNum, ...rel.rightDen].map(s => s.id).sort().join(",");
                const crossB = [...rel.rightNum, ...rel.leftDen].map(s => s.id).sort().join(",");
                const ratioKey = unorderedPairKey(crossA, crossB);
                if (seenFallbackRatios.has(ratioKey)) {
                    continue;
                }
                seenFallbackRatios.add(ratioKey);
                goals.push({
                    kind: "length_ratio",
                    leftNum: rel.leftNum.map(makeLengthRef),
                    leftDen: rel.leftDen.map(makeLengthRef),
                    rightNum: rel.rightNum.map(makeLengthRef),
                    rightDen: rel.rightDen.map(makeLengthRef),
                });
            }
        }
    }

    return {
        conclusionShapeIds: theoremConclusionShapeIds.slice(),
        goals,
    };
}

/**
 * @brief 現在の作図環境で証明目標集合がどれだけ達成されているかを評価する。
 * @param env 評価対象の作図環境。
 * @param goalSet 証明目標集合。
 * @return 各目標の達成状況と完了判定。
 */
export function evaluateTheoremGoals(env: Env, goalSet: TheoremGoalSet): TheoremGoalEvaluation {
    const shapes = env.view.allRealShapes();
    const allPoints = shapes.filter(
        /**
         * @brief Pointのみ残す。
         * @param s 対象図形。
         * @return Pointならtrue。
         */
        (s): s is Point => s instanceof Point);
    const allLines = shapes.filter(
        /**
         * @brief AbstractLineのみ残す。
         * @param s 対象図形。
         * @return AbstractLineならtrue。
         */
        (s): s is AbstractLine => s instanceof AbstractLine);
    const allAngles = shapes.filter(
        /**
         * @brief Angleのみ残す。
         * @param s 対象図形。
         * @return Angleならtrue。
         */
        (s): s is Angle => s instanceof AngleClass);
    const allSymbols = shapes.filter(
        /**
         * @brief LengthSymbolのみ残す。
         * @param s 対象図形。
         * @return LengthSymbolならtrue。
         */
        (s): s is LengthSymbol => s instanceof LengthSymbolClass);
    const allPolygons = shapes.filter(
        /**
         * @brief Polygonのみ残す。
         * @param s 対象図形。
         * @return Polygonならtrue。
         */
        (s): s is Polygon => s instanceof Polygon);

    const satisfiedFlags: boolean[] = [];
    let satisfiedCount = 0;

    for (const goal of goalSet.goals) {
        let ok = false;

        switch (goal.kind) {
            case "equal_angle": {
                const a1 = resolveAngle(env, goal.angleA, allPoints, allAngles);
                const a2 = resolveAngle(env, goal.angleB, allPoints, allAngles);
                if (a1 !== undefined && a2 !== undefined) {
                    ok = anglesEquivalent(env, a1, a2);
                }
                break;
            }
            case "right_angle": {
                const a = resolveAngle(env, goal.angle, allPoints, allAngles);
                if (a !== undefined) {
                    ok = a.isRightAngle() || env.relations.rightAngles.has(a) || isPerpendicular(env, a.lineA, a.lineB);
                }
                else {
                    const l1 = resolveLine(env, goal.lineA, allPoints, allLines);
                    const l2 = resolveLine(env, goal.lineB, allPoints, allLines);
                    if (l1 !== undefined && l2 !== undefined) {
                        ok = isPerpendicular(env, l1, l2);
                    }
                }
                break;
            }
            case "equal_length": {
                const s1 = resolveLengthSymbol(env, goal.lengthA, allPoints, allSymbols);
                const s2 = resolveLengthSymbol(env, goal.lengthB, allPoints, allSymbols);
                if (s1 !== undefined && s2 !== undefined) {
                    ok = isEqualLength(env, s1, s2);
                }
                break;
            }
            case "parallel": {
                const l1 = resolveLine(env, goal.lineA, allPoints, allLines);
                const l2 = resolveLine(env, goal.lineB, allPoints, allLines);
                if (l1 !== undefined && l2 !== undefined) {
                    const parSet = getParallelLines(env, l1);
                    ok = parSet !== undefined && parSet.has(l2);
                }
                break;
            }
            case "perpendicular": {
                const l1 = resolveLine(env, goal.lineA, allPoints, allLines);
                const l2 = resolveLine(env, goal.lineB, allPoints, allLines);
                if (l1 !== undefined && l2 !== undefined) {
                    ok = isPerpendicular(env, l1, l2);
                }
                break;
            }
            case "equal_area": {
                const p1 = resolvePolygon(env, goal.polyA, allPoints, allPolygons);
                const p2 = resolvePolygon(env, goal.polyB, allPoints, allPolygons);
                if (p1 !== undefined && p2 !== undefined) {
                    ok = isEqualArea(env, p1, p2);
                }
                break;
            }
            case "length_ratio": {
                const ln = goal.leftNum.map(r => resolveLengthSymbol(env, r, allPoints, allSymbols));
                const ld = goal.leftDen.map(r => resolveLengthSymbol(env, r, allPoints, allSymbols));
                const rn = goal.rightNum.map(r => resolveLengthSymbol(env, r, allPoints, allSymbols));
                const rd = goal.rightDen.map(r => resolveLengthSymbol(env, r, allPoints, allSymbols));
                if (ln.every(x => x !== undefined) && ld.every(x => x !== undefined)
                    && rn.every(x => x !== undefined) && rd.every(x => x !== undefined)) {
                    ok = env.relations.proportionalLengths.some(
                        /**
                         * @brief 比例式が一致するか判定する。
                         * @param rel 登録済みの比例関係。
                         * @return 一致すればtrue。
                         */
                        rel => matchesLengthRatio(
                            env,
                            ln as LengthSymbol[],
                            ld as LengthSymbol[],
                            rn as LengthSymbol[],
                            rd as LengthSymbol[],
                            rel
                        ));
                }
                break;
            }
            case "angle_sum": {
                const terms = goal.terms.map(r => resolveAngle(env, r, allPoints, allAngles));
                const hasTotal = goal.total !== undefined && goal.total !== null;
                const total = hasTotal ? resolveAngle(env, goal.total, allPoints, allAngles) : undefined;
                if (terms.every(x => x !== undefined) && (!hasTotal || total !== undefined)) {
                    ok = matchesAngleSum(env, goal.sumKind, terms as Angle[], total);
                }
                break;
            }
            case "length_sum": {
                const terms = goal.terms.map(r => resolveLengthSymbol(env, r, allPoints, allSymbols));
                const total = resolveLengthSymbol(env, goal.total, allPoints, allSymbols);
                if (terms.every(x => x !== undefined) && total !== undefined) {
                    ok = matchesLengthSum(env, terms as LengthSymbol[], total);
                }
                break;
            }
            case "area_sum": {
                const terms = goal.terms.map(r => resolvePolygon(env, r, allPoints, allPolygons));
                const total = resolvePolygon(env, goal.total, allPoints, allPolygons);
                if (terms.every(x => x !== undefined) && total !== undefined) {
                    ok = matchesAreaSum(env, terms as Polygon[], total);
                }
                break;
            }
            case "congruent_triangles": {
                const triA = goal.triA.map(r => resolvePoint(env, r, allPoints));
                const triB = goal.triB.map(r => resolvePoint(env, r, allPoints));
                if (triA.every(x => x !== undefined) && triB.every(x => x !== undefined)) {
                    ok = matchesTrianglePair(triA as Point[], triB as Point[], env.relations.congruentTriangles);
                }
                break;
            }
            case "similar_triangles": {
                const triA = goal.triA.map(r => resolvePoint(env, r, allPoints));
                const triB = goal.triB.map(r => resolvePoint(env, r, allPoints));
                if (triA.every(x => x !== undefined) && triB.every(x => x !== undefined)) {
                    ok = matchesTrianglePair(triA as Point[], triB as Point[], env.relations.similarTriangles);
                }
                break;
            }
            case "case_split_proved": {
                const hasBranches = env.caseTree.root.children.length >= goal.minChildren;
                if (goal.requireProved) {
                    ok = hasBranches && env.caseTree.root.status === "proved";
                }
                else {
                    ok = hasBranches;
                }
                break;
            }
            default: {
                break;
            }
        }

        satisfiedFlags.push(ok);
        if (ok) {
            satisfiedCount++;
        }
    }

    return {
        completed: goalSet.goals.length > 0 && satisfiedCount === goalSet.goals.length,
        totalCount: goalSet.goals.length,
        satisfiedCount,
        satisfiedFlags,
    };
}
