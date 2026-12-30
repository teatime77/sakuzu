/**
 * @file plane/ts/theorem/entity_mapping.ts
 * @brief 作図環境の事前索引、座標フォールバック付き参照（Goal*Ref）の生成・解決、および定理側(GA)から作図側(GB)への図形写像を提供する。
 */
import type { Vec2 } from "@i18n";
import { Angle, LengthSymbol } from "../entities/dimension_symbol";
import type { Env } from "../core/env";
import type {
    EnvEntityIndex,
    GoalAngleRef,
    GoalLengthSymbolRef,
    GoalLineRef,
    GoalPointRef,
    GoalPolygonRef,
    MappedAngleWithEquality,
    TheoremEntityMapperLike,
} from "./predicate_types";
import { getPointsFromLine, isEqualAngle, isEqualArea, isEqualLength, isPerpendicular } from "../relations/relations";
import { CircleArc } from "../entities/circle";
import { AbstractLine } from "../entities/line";
import { Polygon, Triangle } from "../entities/polygon";
import { Point, Shape } from "../entities/shape";
import type { MatchCircle, MatchGraph, MatchPolygon, TheoremMatchSolution } from "./theorem_matching";

/**
 * @brief 座標近傍照合の許容誤差。
 */
const POINT_TOL = 1e-3;
/**
 * @brief 単位方向ベクトル一致判定の内積しきい値。
 */
const DIR_DOT_TOL = 0.999;

/**
 * @brief 2要素の順不同キー文字列を生成する。
 * @param a 一方のキー。
 * @param b 他方のキー。
 * @return 正規化されたペアキー。
 */
export function unorderedPairKey(a: string, b: string): string {
    return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/**
 * @brief 指定した同値判定のもとで2つの配列が順不同マルチセットとして一致するか調べる。
 * @param a 一方の配列。
 * @param b 他方の配列。
 * @param equals 要素同士の同値判定関数。
 * @return マルチセットとして一致すればtrue、それ以外はfalse。
 */
export function multisetEquals<T>(
    a: readonly T[],
    b: readonly T[],
    equals: (x: T, y: T) => boolean
): boolean {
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
 * @brief 角度が指定環境内で論理的に直角として成立しているか判定する。
 * @param env 判定対象の作図環境。
 * @param angle 判定対象の角記号。
 * @return 直角であればtrue、それ以外はfalse。
 */
export function isAngleRightLogical(env: Env, angle: Angle): boolean {
    if (angle.isRightAngle() || env.relations.rightAngles.has(angle)) {
        return true;
    }
    return isPerpendicular(env, angle.lineA, angle.lineB);
}

/**
 * @brief 2つの角度が環境内で論理的に等しいか（同一・等角・直角同士）を判定する。
 * @param env 作図環境。
 * @param a 一方の角。
 * @param b 他方の角。
 * @return 等しければtrue、それ以外はfalse。
 */
export function anglesEquivalentLogical(env: Env, a: Angle, b: Angle): boolean {
    if (a === b || isEqualAngle(env, a, b)) {
        return true;
    }
    return isAngleRightLogical(env, a) && isAngleRightLogical(env, b);
}

/**
 * @brief 2つの寸法記号が環境内で論理的に等しいか（同一または等長）を判定する。
 * @param env 作図環境。
 * @param a 一方の寸法記号。
 * @param b 他方の寸法記号。
 * @return 等しければtrue、それ以外はfalse。
 */
export function lengthsEquivalentLogical(env: Env, a: LengthSymbol, b: LengthSymbol): boolean {
    return a === b || isEqualLength(env, a, b);
}

/**
 * @brief 2つの多角形が環境内で論理的に等積か（同一または等積）を判定する。
 * @param env 作図環境。
 * @param a 一方の多角形。
 * @param b 他方の多角形。
 * @return 等積であればtrue、それ以外はfalse。
 */
export function areasEquivalentLogical(env: Env, a: Polygon, b: Polygon): boolean {
    return a === b || isEqualArea(env, a, b);
}

/**
 * @brief 環境内の実図形を種別ごとに事前索引化する。
 * @param env 対象の作図環境。
 * @return 種別ごとの実図形一覧を含む索引オブジェクト。
 */
export function buildEnvEntityIndex(env: Env): EnvEntityIndex {
    const shapes = env.view !== undefined ? env.view.allRealShapes() : [];
    const points: Point[] = [];
    const lines: AbstractLine[] = [];
    const angles: Angle[] = [];
    const lengthSymbols: LengthSymbol[] = [];
    const polygons: Polygon[] = [];
    const circles: CircleArc[] = [];

    for (const s of shapes) {
        if (s instanceof Point) {
            points.push(s);
        }
        else if (s instanceof AbstractLine) {
            lines.push(s);
        }
        else if (s instanceof Angle) {
            angles.push(s);
        }
        else if (s instanceof LengthSymbol) {
            lengthSymbols.push(s);
        }
        else if (s instanceof Polygon) {
            polygons.push(s);
        }
        else if (s instanceof CircleArc) {
            circles.push(s);
        }
    }

    return {
        env,
        points,
        lines,
        angles,
        lengthSymbols,
        polygons,
        circles,
    };
}

/**
 * @brief 点から座標フォールバック付き参照情報を作成する。
 * @param pt 対象の点。
 * @return 点の参照情報。
 */
export function makePointRef(pt: Point): GoalPointRef {
    return {
        id: pt.id,
        x: pt.position.x,
        y: pt.position.y,
    };
}

/**
 * @brief 直線から座標フォールバック付き参照情報を作成する。
 * @param env 作図環境。
 * @param line 対象の直線。
 * @return 直線の参照情報。
 */
export function makeLineRef(env: Env, line: AbstractLine): GoalLineRef {
    const pts = Array.from(getPointsFromLine(env, line)).map(
        /**
         * @brief 点を参照情報へ変換する。
         * @param p 対象の点。
         * @return 点の参照情報。
         */
        p => {
            return makePointRef(p);
        }
    );
    return {
        id: line.id,
        points: pts,
        ex: line.e.x,
        ey: line.e.y,
    };
}

/**
 * @brief 角記号から座標フォールバック付き参照情報を作成する。
 * @param angle 対象の角記号。
 * @return 角記号の参照情報。
 */
export function makeAngleRef(angle: Angle): GoalAngleRef {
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
 * @brief 寸法記号から座標フォールバック付き参照情報を作成する。
 * @param sym 対象の寸法記号。
 * @return 寸法記号の参照情報。
 */
export function makeLengthRef(sym: LengthSymbol): GoalLengthSymbolRef {
    return {
        id: sym.id,
        pointA: makePointRef(sym.pointA),
        pointB: makePointRef(sym.pointB),
    };
}

/**
 * @brief 多角形から座標フォールバック付き参照情報を作成する。
 * @param poly 対象の多角形。
 * @return 多角形の参照情報。
 */
export function makePolygonRef(poly: Polygon): GoalPolygonRef {
    return {
        id: poly.id,
        points: poly.points.map(
            /**
             * @brief 頂点を参照情報へ変換する。
             * @param p 頂点。
             * @return 点の参照情報。
             */
            p => {
                return makePointRef(p);
            }
        ),
    };
}

/**
 * @brief 指定環境内で参照情報に対応する点をID優先・座標フォールバックで解決する。
 * @param index 環境の事前索引。
 * @param ref 点の参照情報。
 * @return 対応する点。見つからなければundefined。
 */
export function resolvePointRef(index: EnvEntityIndex, ref: GoalPointRef): Point | undefined {
    const byId = index.env.idMap.get(ref.id);
    if (byId instanceof Point) {
        return byId;
    }
    let best: Point | undefined;
    let bestDist = POINT_TOL;
    for (const pt of index.points) {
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
 * @param index 環境の事前索引。
 * @param ref 直線の参照情報。
 * @return 対応する直線。見つからなければundefined。
 */
export function resolveLineRef(index: EnvEntityIndex, ref: GoalLineRef): AbstractLine | undefined {
    const byId = index.env.idMap.get(ref.id);
    if (byId instanceof AbstractLine) {
        return byId;
    }
    const resolvedPointIds = new Set<string>();
    for (const pr of ref.points) {
        const pt = resolvePointRef(index, pr);
        if (pt !== undefined) {
            resolvedPointIds.add(pt.id);
        }
    }
    for (const line of index.lines) {
        const dot = Math.abs(line.e.x * ref.ex + line.e.y * ref.ey);
        if (dot < DIR_DOT_TOL) {
            continue;
        }
        const ptsOnLine = getPointsFromLine(index.env, line);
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
 * @param index 環境の事前索引。
 * @param ref 角記号の参照情報。
 * @return 対応する角記号。見つからなければundefined。
 */
export function resolveAngleRef(index: EnvEntityIndex, ref: GoalAngleRef): Angle | undefined {
    const byId = index.env.idMap.get(ref.id);
    if (byId instanceof Angle) {
        return byId;
    }
    const vertex = resolvePointRef(index, ref.vertex);
    if (vertex === undefined) {
        return undefined;
    }
    for (const angle of index.angles) {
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
 * @param index 環境の事前索引。
 * @param ref 寸法記号の参照情報。
 * @return 対応する寸法記号。見つからなければundefined。
 */
export function resolveLengthRef(index: EnvEntityIndex, ref: GoalLengthSymbolRef): LengthSymbol | undefined {
    const byId = index.env.idMap.get(ref.id);
    if (byId instanceof LengthSymbol) {
        return byId;
    }
    const pA = resolvePointRef(index, ref.pointA);
    const pB = resolvePointRef(index, ref.pointB);
    if (pA === undefined || pB === undefined) {
        return undefined;
    }
    return index.lengthSymbols.find(
        /**
         * @brief 2端点が一致する寸法記号かを判定する。
         * @param sym 寸法記号候補。
         * @return 一致すればtrue。
         */
        sym => {
            return (sym.pointA.id === pA.id && sym.pointB.id === pB.id)
                || (sym.pointA.id === pB.id && sym.pointB.id === pA.id);
        }
    );
}

/**
 * @brief 指定環境内で参照情報に対応する多角形をID優先・頂点集合フォールバックで解決する。
 * @param index 環境の事前索引。
 * @param ref 多角形の参照情報。
 * @return 対応する多角形。見つからなければundefined。
 */
export function resolvePolygonRef(index: EnvEntityIndex, ref: GoalPolygonRef): Polygon | undefined {
    const byId = index.env.idMap.get(ref.id);
    if (byId instanceof Polygon) {
        return byId;
    }
    const targetIds = new Set<string>();
    for (const pr of ref.points) {
        const pt = resolvePointRef(index, pr);
        if (pt === undefined) {
            return undefined;
        }
        targetIds.add(pt.id);
    }
    return index.polygons.find(
        /**
         * @brief 頂点集合が一致する多角形かを判定する。
         * @param poly 多角形候補。
         * @return 一致すればtrue。
         */
        poly => {
            return poly.points.length === targetIds.size && poly.points.every(
                /**
                 * @brief 頂点が含まれるか判定する。
                 * @param pt 頂点。
                 * @return 含まれればtrue。
                 */
                pt => {
                    return targetIds.has(pt.id);
                }
            );
        }
    );
}

/**
 * @brief 定理側(GA)の図形を作図側(GB)の対応図形へ写像するコンテキストを表す。
 */
export class TheoremEntityMapper implements TheoremEntityMapperLike {
    /**
     * @brief 定理側(GA)の作図環境。
     */
    readonly envA: Env;
    /**
     * @brief 作図側(GB)の作図環境。
     */
    readonly envB: Env;
    /**
     * @brief GA側の事前索引。
     */
    readonly indexA: EnvEntityIndex;
    /**
     * @brief GB側の事前索引。
     */
    readonly indexB: EnvEntityIndex;
    /**
     * @brief 確定した点・直線の1:1対応解。
     */
    readonly solution: TheoremMatchSolution;
    /**
     * @brief ユーザー指定の角度対応表。
     */
    readonly userAngleMap: Map<Angle, Angle>;
    /**
     * @brief ユーザー指定の寸法記号対応表。
     */
    readonly userLengthMap: Map<LengthSymbol, LengthSymbol>;

    /**
     * @brief 定理図形写像コンテキストを初期化する。
     * @param envA 定理側(GA)の作図環境。
     * @param envB 作図側(GB)の作図環境。
     * @param solution 確定した点・直線の1:1対応解。
     * @param anglePairs ユーザーが対応付けた角度のペア一覧。
     * @param lengthSymbolPairs ユーザーが対応付けた寸法記号のペア一覧。
     */
    constructor(
        envA: Env,
        envB: Env,
        solution: TheoremMatchSolution,
        anglePairs: [Angle, Angle][],
        lengthSymbolPairs: [LengthSymbol, LengthSymbol][]
    ) {
        this.envA = envA;
        this.envB = envB;
        this.indexA = buildEnvEntityIndex(envA);
        this.indexB = buildEnvEntityIndex(envB);
        this.solution = solution;
        this.userAngleMap = new Map<Angle, Angle>(anglePairs);
        this.userLengthMap = new Map<LengthSymbol, LengthSymbol>(lengthSymbolPairs);
    }

    /**
     * @brief GAの点に対応するGBの点を返す。
     * @param pointA GA側の点。
     * @return 対応するGB側の点。見つからなければundefined。
     */
    mapPoint(pointA: Point): Point | undefined {
        const idB = this.solution.pointMap.get(pointA.id);
        if (idB === undefined) {
            return undefined;
        }
        const ent = this.envB.idMap.get(idB);
        return ent instanceof Point ? ent : undefined;
    }

    /**
     * @brief GAの直線に対応するGBの直線を返す。
     * @param lineA GA側の直線。
     * @return 対応するGB側の直線。見つからなければundefined。
     */
    mapLine(lineA: AbstractLine): AbstractLine | undefined {
        const idB = this.solution.lineMap.get(lineA.id);
        if (idB === undefined) {
            return undefined;
        }
        const ent = this.envB.idMap.get(idB);
        return ent instanceof AbstractLine ? ent : undefined;
    }

    /**
     * @brief GAの角度に対応するGB側の角度を、ユーザー対応表または頂点・2直線・半直線向きから検索する。
     * @param angleA GA側の角度。
     * @return 対応するGB側の角度。見つからなければundefined。
     */
    mapAngle(angleA: Angle): Angle | undefined {
        const direct = this.userAngleMap.get(angleA);
        if (direct !== undefined) {
            return direct;
        }
        const vertexBId = this.solution.pointMap.get(angleA.intersection.id);
        const lineAIdB = this.solution.lineMap.get(angleA.lineA.id);
        const lineBIdB = this.solution.lineMap.get(angleA.lineB.id);
        if (vertexBId === undefined || lineAIdB === undefined || lineBIdB === undefined) {
            return undefined;
        }

        const candidates = this.indexB.angles.filter(
            /**
             * @brief 頂点と2直線が一致する角度かを判定する。
             * @param b GB側の角度候補。
             * @return 一致すればtrue。
             */
            b => {
                if (b.intersection.id !== vertexBId) {
                    return false;
                }
                const sameOrder = b.lineA.id === lineAIdB && b.lineB.id === lineBIdB;
                const swapOrder = b.lineA.id === lineBIdB && b.lineB.id === lineAIdB;
                return sameOrder || swapOrder;
            }
        );

        if (candidates.length === 1) {
            return candidates[0];
        }
        if (candidates.length <= 1) {
            return undefined;
        }

        const getMappedRayPointIds = (lineA: AbstractLine, dirA: number): string[] => {
            const result: string[] = [];
            const ptsA = getPointsFromLine(this.envA, lineA);
            for (const pA of ptsA) {
                if (pA.id === angleA.intersection.id) {
                    continue;
                }
                const delta = pA.position.sub(angleA.intersection.position);
                const proj = delta.dot(lineA.e) * dirA;
                if (proj > 1e-6) {
                    const pBId = this.solution.pointMap.get(pA.id);
                    if (pBId !== undefined) {
                        result.push(pBId);
                    }
                }
            }
            return result;
        };

        const rayAPointIds = getMappedRayPointIds(angleA.lineA, angleA.directionA);
        const rayBPointIds = getMappedRayPointIds(angleA.lineB, angleA.directionB);

        const rayMatches = (
            vertexB: Point,
            lineB: AbstractLine,
            dirB: number,
            expectedPointIds: string[]
        ): boolean => {
            for (const pid of expectedPointIds) {
                const ent = this.envB.idMap.get(pid);
                if (!(ent instanceof Point)) {
                    continue;
                }
                const delta = ent.position.sub(vertexB.position);
                const proj = delta.dot(lineB.e) * dirB;
                if (proj <= 1e-6) {
                    return false;
                }
            }
            return true;
        };

        const narrowed = candidates.filter(
            /**
             * @brief 半直線上の対応点の位置関係から候補を絞り込む。
             * @param b GB側の角度候補。
             * @return 半直線の向きが整合すればtrue。
             */
            b => {
                if (b.lineA.id === lineAIdB && b.lineB.id === lineBIdB) {
                    return rayMatches(b.intersection, b.lineA, b.directionA, rayAPointIds)
                        && rayMatches(b.intersection, b.lineB, b.directionB, rayBPointIds);
                }
                if (b.lineA.id === lineBIdB && b.lineB.id === lineAIdB) {
                    return rayMatches(b.intersection, b.lineB, b.directionB, rayAPointIds)
                        && rayMatches(b.intersection, b.lineA, b.directionA, rayBPointIds);
                }
                return false;
            }
        );

        if (narrowed.length === 1) {
            return narrowed[0];
        }

        // 同じ頂点・同じ2直線を持つ既知の対応角（userAngleMap）から対頂角の相対向きを用いて絞り込む。
        const usedAnglesB = new Set<Angle>(this.userAngleMap.values());
        const unusedCandidates = (narrowed.length > 0 ? narrowed : candidates).filter(
            /**
             * @brief 他の定理角に未割り当ての候補のみ残す。
             * @param b GB側の角度候補。
             * @return 未割り当てならtrue。
             */
            b => {
                return !usedAnglesB.has(b);
            }
        );

        for (const [refA, refB] of this.userAngleMap.entries()) {
            if (refA.intersection.id !== angleA.intersection.id) {
                continue;
            }
            const refSameLines = (refA.lineA.id === angleA.lineA.id && refA.lineB.id === angleA.lineB.id)
                || (refA.lineA.id === angleA.lineB.id && refA.lineB.id === angleA.lineA.id);
            if (!refSameLines) {
                continue;
            }
            const isOppositeInA = (refA.eA.dot(angleA.eA) < -0.9 && refA.eB.dot(angleA.eB) < -0.9)
                || (refA.eA.dot(angleA.eB) < -0.9 && refA.eB.dot(angleA.eA) < -0.9);
            if (isOppositeInA) {
                const oppCandidates = unusedCandidates.filter(
                    /**
                     * @brief refBの対頂角に該当する候補かを判定する。
                     * @param b GB側の角度候補。
                     * @return 対頂角ならtrue。
                     */
                    b => {
                        return (refB.eA.dot(b.eA) < -0.9 && refB.eB.dot(b.eB) < -0.9)
                            || (refB.eA.dot(b.eB) < -0.9 && refB.eB.dot(b.eA) < -0.9);
                    }
                );
                if (oppCandidates.length === 1) {
                    return oppCandidates[0];
                }
            }
        }

        if (unusedCandidates.length === 1) {
            return unusedCandidates[0];
        }
        return undefined;
    }

    /**
     * @brief GA側の角を直接または等角経由でGB側の角へ写像し、結論角由来かを併せて返す。
     * @param angleA GA側の角。
     * @param conclusionSet 主張図形ID集合（省略時はフィルタなし）。
     * @return 写像先の角と結論角由来フラグ。写像できなければundefined。
     */
    mapAngleViaEquality(
        angleA: Angle,
        conclusionSet?: ReadonlySet<string>
    ): MappedAngleWithEquality | undefined {
        const filterByConclusion = conclusionSet !== undefined && conclusionSet.size > 0;
        const direct = this.mapAngle(angleA);
        if (direct !== undefined) {
            let touchesConclusion = conclusionSet !== undefined && conclusionSet.has(angleA.id);
            if (!touchesConclusion && filterByConclusion) {
                for (const cand of this.indexA.angles) {
                    if (conclusionSet!.has(cand.id) && isEqualAngle(this.envA, angleA, cand)) {
                        touchesConclusion = true;
                        break;
                    }
                }
            }
            return { mapped: direct, touchesConclusion };
        }

        // 補助線上の角は、envA内で等角な結論・仮定角を経由してGB側へ写像する。
        for (const cand of this.indexA.angles) {
            if (cand === angleA) {
                continue;
            }
            if (filterByConclusion && !conclusionSet!.has(cand.id)) {
                continue;
            }
            if (isEqualAngle(this.envA, angleA, cand)) {
                const mapped = this.mapAngle(cand);
                if (mapped !== undefined) {
                    return {
                        mapped,
                        touchesConclusion: conclusionSet !== undefined && conclusionSet.has(cand.id),
                    };
                }
            }
        }
        for (const cand of this.indexA.angles) {
            if (cand === angleA || !isEqualAngle(this.envA, angleA, cand)) {
                continue;
            }
            const mapped = this.mapAngle(cand);
            if (mapped !== undefined) {
                return {
                    mapped,
                    touchesConclusion: conclusionSet !== undefined && conclusionSet.has(cand.id),
                };
            }
        }
        return undefined;
    }

    /**
     * @brief GAの寸法記号に対応するGB側の寸法記号を、ユーザー対応表または2端点の対応から検索する。
     * @param symA GA側の寸法記号。
     * @return 対応するGB側の寸法記号。見つからなければundefined。
     */
    mapLengthSymbol(symA: LengthSymbol): LengthSymbol | undefined {
        const direct = this.userLengthMap.get(symA);
        if (direct !== undefined) {
            return direct;
        }
        const pAIdB = this.solution.pointMap.get(symA.pointA.id);
        const pBIdB = this.solution.pointMap.get(symA.pointB.id);
        if (pAIdB === undefined || pBIdB === undefined) {
            return undefined;
        }
        return this.indexB.lengthSymbols.find(
            /**
             * @brief 2端点が一致する寸法記号かを判定する。
             * @param b GB側の寸法記号候補。
             * @return 一致すればtrue。
             */
            b => {
                return (b.pointA.id === pAIdB && b.pointB.id === pBIdB)
                    || (b.pointA.id === pBIdB && b.pointB.id === pAIdB);
            }
        );
    }

    /**
     * @brief GAの寸法記号を直接または等長経由でGB側の寸法記号へ写像する。
     * @param symA GA側の寸法記号。
     * @param conclusionSet 主張図形ID集合（省略時はフィルタなし）。
     * @return 写像先の寸法記号。見つからなければundefined。
     */
    mapLengthSymbolViaEquality(
        symA: LengthSymbol,
        conclusionSet?: ReadonlySet<string>
    ): LengthSymbol | undefined {
        const filterByConclusion = conclusionSet !== undefined && conclusionSet.size > 0;
        const direct = this.mapLengthSymbol(symA);
        if (direct !== undefined) {
            return direct;
        }
        for (const cand of this.indexA.lengthSymbols) {
            if (cand === symA) {
                continue;
            }
            if (filterByConclusion && !conclusionSet!.has(cand.id)) {
                continue;
            }
            if (isEqualLength(this.envA, symA, cand)) {
                const mapped = this.mapLengthSymbol(cand);
                if (mapped !== undefined) {
                    return mapped;
                }
            }
        }
        for (const cand of this.indexA.lengthSymbols) {
            if (cand === symA || !isEqualLength(this.envA, symA, cand)) {
                continue;
            }
            const mapped = this.mapLengthSymbol(cand);
            if (mapped !== undefined) {
                return mapped;
            }
        }
        return undefined;
    }

    /**
     * @brief GAの多角形に対応するGB側の多角形を頂点IDの対応から検索する。
     * @param polyA GA側の多角形。
     * @return 対応するGB側の多角形。見つからなければundefined。
     */
    mapPolygon(polyA: Polygon): Polygon | undefined {
        const mappedIds: string[] = [];
        for (const pt of polyA.points) {
            const idB = this.solution.pointMap.get(pt.id);
            if (idB === undefined) {
                return undefined;
            }
            mappedIds.push(idB);
        }
        const targetSet = new Set(mappedIds);
        return this.indexB.polygons.find(
            /**
             * @brief 頂点集合が一致する多角形かを判定する。
             * @param b GB側の多角形候補。
             * @return 一致すればtrue。
             */
            b => {
                return b.points.length === targetSet.size && b.points.every(
                    /**
                     * @brief 各頂点が対応集合に含まれるか調べる。
                     * @param pt 頂点。
                     * @return 含まれればtrue。
                     */
                    pt => {
                        return targetSet.has(pt.id);
                    }
                );
            }
        );
    }

    /**
     * @brief GA側の円・円弧に対応するGB側の円・円弧をcircleMap優先、次いで中心点と円周上点の対応から検索する。
     * @param circleA GA側の円・円弧。
     * @return 対応するGB側の円・円弧。見つからなければundefined。
     */
    mapCircleArc(circleA: CircleArc): CircleArc | undefined {
        const directIdB = this.solution.circleMap?.get(circleA.id);
        if (directIdB !== undefined) {
            const directEnt = this.envB.idMap.get(directIdB);
            if (directEnt instanceof CircleArc) {
                return directEnt;
            }
        }
        let searchCircles = this.indexB.circles;
        const centerBId = this.solution.pointMap.get(circleA.center.id);
        if (centerBId !== undefined) {
            const candidates = this.indexB.circles.filter(
                /**
                 * @brief 中心点IDが一致するか判定する。
                 * @param c GB側の円・円弧候補。
                 * @return 一致すればtrue。
                 */
                c => {
                    return c.center.id === centerBId;
                }
            );
            if (candidates.length === 1) {
                return candidates[0];
            }
            if (candidates.length === 0) {
                return undefined;
            }
            searchCircles = candidates;
        }

        // 中心点が結合グラフ外の定理、または同心円が複数ある場合は、円周上の対応点が最も多く所属する円を選択する。
        const mappedCircumIds: string[] = [];
        for (const s of this.indexA.points) {
            if (s !== circleA.center && circleA.includesPoint(s)) {
                const bId = this.solution.pointMap.get(s.id);
                if (bId !== undefined) {
                    mappedCircumIds.push(bId);
                }
            }
        }
        if (mappedCircumIds.length >= 2) {
            let best: CircleArc | undefined;
            let bestHits = 1;
            let tie = false;
            for (const cB of searchCircles) {
                let hits = 0;
                for (const bId of mappedCircumIds) {
                    const ptB = this.envB.idMap.get(bId);
                    if (ptB instanceof Point && cB.includesPoint(ptB)) {
                        hits++;
                    }
                }
                if (hits > bestHits) {
                    bestHits = hits;
                    best = cB;
                    tie = false;
                }
                else if (hits === bestHits && best !== undefined) {
                    tie = true;
                }
            }
            if (best !== undefined && !tie) {
                return best;
            }
        }
        if (centerBId === undefined && searchCircles.length === 1) {
            return searchCircles[0];
        }
        return undefined;
    }

    /**
     * @brief GAの三角形を頂点・辺の対応を保ってGBの三角形へ写像する。
     * @param triA GA側の三角形。
     * @return 対応するGB側の三角形。写像できなければundefined。
     */
    mapTriangle(triA: Triangle): Triangle | undefined {
        const ptsB: Point[] = [];
        for (const pA of triA.points) {
            const ptB = this.mapPoint(pA);
            if (ptB === undefined) {
                return undefined;
            }
            ptsB.push(ptB);
        }
        const linesB: AbstractLine[] = [];
        for (const lA of triA.lines) {
            const lnB = this.mapLine(lA);
            if (lnB === undefined) {
                return undefined;
            }
            linesB.push(lnB);
        }
        return ptsB.length === 3 ? new Triangle(this.envB, { points: ptsB, lines: linesB }) : undefined;
    }
}

/**
 * @brief buildMatchGraphFromEnvの生成オプションを表す。
 */
export interface BuildMatchGraphOptions {
    /**
     * @brief 円・円弧ノードを含める場合はtrue（既定: false）。
     */
    readonly includeCircles?: boolean;
    /**
     * @brief 多角形ノードを含める場合はtrue（既定: false）。
     */
    readonly includePolygons?: boolean;
}

/**
 * @brief 作図環境と対象図形集合から定理マッチング用の結合グラフ（点・直線・円・多角形）を構築する。
 * @param env 対象の作図環境。
 * @param shapes グラフに含める図形一覧。省略時は表示中の全実図形を使用する。
 * @param mapVec 座標・方向ベクトルの変換関数。省略時は恒等変換を使用する。
 * @param options 円・多角形ノードを含めるかどうかの設定。
 * @return マッチング用グラフ。
 */
export function buildMatchGraphFromEnv(
    env: Env,
    shapes?: readonly Shape[],
    mapVec?: (v: Vec2) => Vec2,
    options?: BuildMatchGraphOptions
): MatchGraph {
    const includeCircles = options?.includeCircles === true;
    const includePolygons = options?.includePolygons === true;
    const transform = mapVec ?? ((v: Vec2): Vec2 => {
        return v;
    });
    const sourceShapes = shapes ?? (env.view !== undefined
        ? env.view.allRealShapes().filter(
            /**
             * @brief 表示中の図形のみを残す。
             * @param s 判定対象の図形。
             * @return 表示中ならtrue。
             */
            s => {
                return s.visible;
            }
        )
        : []);

    const points: Point[] = [];
    const lines: AbstractLine[] = [];
    const circleEntities: CircleArc[] = [];
    const polygonEntities: Polygon[] = [];
    const pointIdSet = new Set<string>();

    for (const s of sourceShapes) {
        if (s instanceof Point) {
            points.push(s);
            pointIdSet.add(s.id);
        }
        else if (s instanceof AbstractLine) {
            lines.push(s);
        }
        else if (includeCircles && s instanceof CircleArc) {
            circleEntities.push(s);
        }
        else if (includePolygons && s instanceof Polygon) {
            polygonEntities.push(s);
        }
    }

    const matchCircles: MatchCircle[] = [];
    if (includeCircles) {
        for (const c of circleEntities) {
            const cPointIds: string[] = [];
            for (const p of points) {
                if (p !== c.center && c.includesPoint(p)) {
                    cPointIds.push(p.id);
                }
            }
            matchCircles.push({
                id: c.id,
                centerId: c.center.id,
                pointIds: cPointIds,
            });
        }
    }

    const matchPolygons: MatchPolygon[] = [];
    if (includePolygons) {
        for (const poly of polygonEntities) {
            if (poly.points.every(p => pointIdSet.has(p.id))) {
                matchPolygons.push({
                    id: poly.id,
                    vertexIds: poly.points.map(p => p.id),
                });
            }
        }
    }

    return {
        points: points.map(
            /**
             * @brief 点データを変換済み座標で生成する。
             * @param p 対象の点。
             * @return 変換済み点データ。
             */
            p => {
                return { id: p.id, position: transform(p.position) };
            }
        ),
        lines: lines.map(
            /**
             * @brief 直線データを変換済み方向ベクトルと所属点IDで生成する。
             * @param l 対象の直線。
             * @return 変換済み直線データ。
             */
            l => {
                return {
                    id: l.id,
                    e: transform(l.e),
                    pointIds: Array.from(getPointsFromLine(env, l))
                        .filter(p => pointIdSet.has(p.id))
                        .map(p => p.id),
                };
            }
        ),
        circles: matchCircles.length > 0 ? matchCircles : undefined,
        polygons: matchPolygons.length > 0 ? matchPolygons : undefined,
    };
}
