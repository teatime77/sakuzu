/**
 * @file plane/ts/theorem_apply.ts
 * @brief 確定した1:1対応（仮定＋主張）に基づき、定理の拘束（等角・等長・平行・垂直）を作図側(GB)へ付与して位置を自動調整する。
 */
import type { Reading } from "@i18n";
import { AngleEqualityConstraint, LengthEqualityConstraint, ParallelConstraint, PerpendicularConstraint } from "./constraint";
import { Polygon__setEqualAreaMarks } from "./deduction/area_equality";
import { PseudoEquation } from "./deduction/pseudo_equation";
import { hasEquivalentPseudoEquation } from "./deduction/pseudo_equation_deduction";
import { Angle, LengthSymbol } from "./dimension_symbol";
import { provedColor } from "./display_settings";
import { PseudoEquationKind } from "./enums";
import type { Env } from "./env";
import type { MathEntity } from "./json";
import { addCongruentTriangles, addEqualAngles, addEqualAreas, addEqualLengths, addParallelLines, addPerpendicularPairs, addPointOnCircleArcs, addSimilarTriangles, areEqualCircleArcs, getParallelLines, getPointsFromLine, isEqualAngle, isEqualArea, isEqualLength, isPerpendicular } from "./relations";
import { AbstractLine, CircleArc, LineByPoints, Point, Polygon, Shape, Triangle } from "./shape";
import { Statement } from "./statement";
import type { TheoremMatchSolution } from "./theorem_matching";

/**
 * @brief 操作履歴へ記録する定理適用の記述を表す。
 */
export class TheoremApplication extends Statement {
    /**
     * @brief 適用した定理ファイル名。
     */
    theoremFile : string;

    /**
     * @brief 定理適用の記述を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 定理ファイル名と適用対象図形。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 適用した定理ファイル名。
         */
        theoremFile : string,
        /**
         * @brief 定理の主張が適用された図形一覧。
         */
        shapes : MathEntity[],
        /**
         * @brief 生成された拘束要素一覧。
         */
        auxiliaryShapes? : MathEntity[] }){
        super(env, {
            shapes : obj.shapes,
            auxiliaryShapes : obj.auxiliaryShapes,
        });
        this.theoremFile = obj.theoremFile;
    }

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return プロパティ名の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "theoremFile"
        ]);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 読み上げ文。
     */
    reading() : Reading {
        return this.textReading(this.theoremFile.replace(/^.*[/\\]/, "").replace(/\.json$/i, "").replace(/^公理_/, ""));
    }
}

/**
 * @brief B方針の定理適用処理への入力を表す。
 */
export interface ApplyTheoremInput {
    /**
     * @brief 適用する定理ファイル名。
     */
    readonly theoremFile?: string;
    /**
     * @brief 定理側(GA)の作図環境。
     */
    readonly envA: Env;
    /**
     * @brief 適用先となる作図側(GB)の作図環境。
     */
    readonly envB: Env;
    /**
     * @brief 確定した点・直線の1:1対応解（仮定＋主張）。
     */
    readonly solution: TheoremMatchSolution;
    /**
     * @brief ユーザーが対応付けた角度のペア。
     */
    readonly anglePairs: [Angle, Angle][];
    /**
     * @brief ユーザーが対応付けた寸法記号のペア。
     */
    readonly lengthSymbolPairs: [LengthSymbol, LengthSymbol][];
    /**
     * @brief 「定理完了」後に選択された主張図形のGA側ID一覧。
     */
    readonly theoremConclusionShapeIds: string[];
}

/**
 * @brief 定理適用で付与された拘束の件数を表す。
 */
export interface ApplyTheoremResult {
    /**
     * @brief 追加された拘束・関係の総数。
     */
    readonly appliedCount: number;
}

/**
 * @brief 定理の仮定時点で成立している幾何関係のスナップショットを表す。
 */
export interface TheoremHypothesisSnapshot {
    /**
     * @brief 仮定として成立している等角のAngle IDペア一覧。
     */
    readonly equalAnglePairs: [string, string][];
    /**
     * @brief 仮定として成立している直角のAngle ID一覧。
     */
    readonly rightAngleIds: string[];
    /**
     * @brief 仮定として成立している等長のLengthSymbol IDペア一覧。
     */
    readonly equalLengthPairs: [string, string][];
    /**
     * @brief 仮定として成立している平行なAbstractLine IDペア一覧。
     */
    readonly parallelLinePairs: [string, string][];
    /**
     * @brief 仮定として成立している垂直なAbstractLine IDペア一覧。
     */
    readonly perpendicularLinePairs: [string, string][];
    /**
     * @brief 仮定として成立している等積のPolygon IDペア一覧。
     */
    readonly equalAreaPairs: [string, string][];
    /**
     * @brief 仮定として成立している等半径なCircleArc IDペア一覧。
     */
    readonly equalCircleArcPairs: [string, string][];
    /**
     * @brief 仮定として成立している円周上点（[circleId, pointId]）ペア一覧。
     */
    readonly circlePointPairs?: [string, string][];
}

/**
 * @brief 定理適用前の仮定成立チェックへの入力を表す。
 */
export interface VerifyTheoremHypothesesInput {
    /**
     * @brief 定理側(GA)の作図環境。
     */
    readonly envA: Env;
    /**
     * @brief 適用先となる作図側(GB)の作図環境。
     */
    readonly envB: Env;
    /**
     * @brief 確定した点・直線の1:1対応解。
     */
    readonly solution: TheoremMatchSolution;
    /**
     * @brief 対応付けられた角度のペア。
     */
    readonly anglePairs: [Angle, Angle][];
    /**
     * @brief 対応付けられた寸法記号のペア。
     */
    readonly lengthSymbolPairs: [LengthSymbol, LengthSymbol][];
    /**
     * @brief 主張図形のGA側ID一覧。
     */
    readonly theoremConclusionShapeIds: string[];
    /**
     * @brief theoremStartIndex時点で取得した仮定関係スナップショット。省略時はenvAから推定する。
     */
    readonly hypothesisSnapshot?: TheoremHypothesisSnapshot;
}

/**
 * @brief 定理適用前の仮定成立チェック結果を表す。
 */
export interface VerifyTheoremHypothesesResult {
    /**
     * @brief すべての仮定条件がGB側で成立していればtrue。
     */
    readonly satisfied: boolean;
    /**
     * @brief 検査した仮定関係の総数。
     */
    readonly checkedCount: number;
    /**
     * @brief 不成立だった仮定の理由一覧。
     */
    readonly failedReasons: string[];
}

/**
 * @brief GAの角度に対応するGB側の角度を、ユーザー対応表または頂点・2直線の対応から検索する。
 * @param angleA GA側の角度。
 * @param envA GA側の作図環境。
 * @param envB GB側の作図環境。
 * @param solution 点・直線の1:1対応解。
 * @param userAngleMap ユーザー指定の角度対応表。
 * @param anglesB GB側のすべての角度。
 * @return 対応するGB側の角度。見つからなければundefined。
 */
function findMappedAngle(
    angleA: Angle,
    envA: Env,
    envB: Env,
    solution: TheoremMatchSolution,
    userAngleMap: Map<Angle, Angle>,
    anglesB: Angle[]
): Angle | undefined {
    const direct = userAngleMap.get(angleA);
    if (direct !== undefined) {
        return direct;
    }
    const vertexBId = solution.pointMap.get(angleA.intersection.id);
    const lineAIdB = solution.lineMap.get(angleA.lineA.id);
    const lineBIdB = solution.lineMap.get(angleA.lineB.id);
    if (vertexBId === undefined || lineAIdB === undefined || lineBIdB === undefined) {
        return undefined;
    }

    const candidates = anglesB.filter(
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
        });

    if (candidates.length === 1) {
        return candidates[0];
    }
    if (candidates.length <= 1) {
        return undefined;
    }

    /**
     * @brief 直線上の対応済み点を用いて、指定半直線と同じ側にある対応点ID集合を返す。
     * @param lineA GA側の直線。
     * @param dirA GA側の半直線向き（1または-1）。
     * @return GB側で同じ半直線側にある点ID配列。
     */
    const getMappedRayPointIds = (lineA: AbstractLine, dirA: number): string[] => {
        const result: string[] = [];
        const ptsA = getPointsFromLine(envA, lineA);
        for (const pA of ptsA) {
            if (pA.id === angleA.intersection.id) {
                continue;
            }
            const delta = pA.position.sub(angleA.intersection.position);
            const proj = delta.dot(lineA.e) * dirA;
            if (proj > 1e-6) {
                const pBId = solution.pointMap.get(pA.id);
                if (pBId !== undefined) {
                    result.push(pBId);
                }
            }
        }
        return result;
    };

    const rayAPointIds = getMappedRayPointIds(angleA.lineA, angleA.directionA);
    const rayBPointIds = getMappedRayPointIds(angleA.lineB, angleA.directionB);

    /**
     * @brief GB側の半直線が指定の点ID群と矛盾しないか判定する。
     * @param vertexB GB側の頂点。
     * @param lineB GB側の直線。
     * @param dirB GB側の半直線向き。
     * @param expectedPointIds 期待される半直線上の点ID一覧。
     * @return 矛盾がなければtrue。
     */
    const rayMatches = (
        vertexB: Point,
        lineB: AbstractLine,
        dirB: number,
        expectedPointIds: string[]
    ): boolean => {
        for (const pid of expectedPointIds) {
            const ent = envB.idMap.get(pid);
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
        });

    if (narrowed.length === 1) {
        return narrowed[0];
    }

    // 同じ頂点・同じ2直線を持つ既知の対応角（userAngleMap）から、対頂角・補角の相対向きを用いて絞り込む。
    const usedAnglesB = new Set<Angle>(userAngleMap.values());
    const unusedCandidates = (narrowed.length > 0 ? narrowed : candidates).filter(
        /**
         * @brief 他の定理角に未割り当ての候補のみ残す。
         * @param b GB側の角度候補。
         * @return 未割り当てならtrue。
         */
        b => !usedAnglesB.has(b));

    for (const [refA, refB] of userAngleMap.entries()) {
        if (refA.intersection.id !== angleA.intersection.id) {
            continue;
        }
        const refSameLines = (refA.lineA.id === angleA.lineA.id && refA.lineB.id === angleA.lineB.id)
            || (refA.lineA.id === angleA.lineB.id && refA.lineB.id === angleA.lineA.id);
        if (!refSameLines) {
            continue;
        }
        // 対頂角関係（両辺の向きがともに逆）なら、GB側でも両辺の半直線ベクトル内積がともに負の候補を選ぶ。
        const isOppositeInA = (refA.eA.dot(angleA.eA) < -0.9 && refA.eB.dot(angleA.eB) < -0.9)
            || (refA.eA.dot(angleA.eB) < -0.9 && refA.eB.dot(angleA.eA) < -0.9);
        if (isOppositeInA) {
            const oppCandidates = unusedCandidates.filter(
                /**
                 * @brief refBの対頂角に該当する候補かを判定する。
                 * @param b GB側の角度候補。
                 * @return 対頂角ならtrue。
                 */
                b => (refB.eA.dot(b.eA) < -0.9 && refB.eB.dot(b.eB) < -0.9)
                    || (refB.eA.dot(b.eB) < -0.9 && refB.eB.dot(b.eA) < -0.9));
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
 * @brief GAの寸法記号に対応するGB側の寸法記号を、ユーザー対応表または2端点の対応から検索する。
 * @param symA GA側の寸法記号。
 * @param solution 点・直線の1:1対応解。
 * @param userLengthMap ユーザー指定の寸法記号対応表。
 * @param symbolsB GB側のすべての寸法記号。
 * @return 対応するGB側の寸法記号。見つからなければundefined。
 */
function findMappedLengthSymbol(
    symA: LengthSymbol,
    solution: TheoremMatchSolution,
    userLengthMap: Map<LengthSymbol, LengthSymbol>,
    symbolsB: LengthSymbol[]
): LengthSymbol | undefined {
    const direct = userLengthMap.get(symA);
    if (direct !== undefined) {
        return direct;
    }
    const pAIdB = solution.pointMap.get(symA.pointA.id);
    const pBIdB = solution.pointMap.get(symA.pointB.id);
    if (pAIdB === undefined || pBIdB === undefined) {
        return undefined;
    }
    return symbolsB.find(
        /**
         * @brief 2端点が一致する寸法記号かを判定する。
         * @param b GB側の寸法記号候補。
         * @return 一致すればtrue。
         */
        b => (b.pointA.id === pAIdB && b.pointB.id === pBIdB)
            || (b.pointA.id === pBIdB && b.pointB.id === pAIdB));
}

/**
 * @brief GAの多角形に対応するGB側の多角形を頂点IDの対応から検索する。
 * @param polyA GA側の多角形。
 * @param solution 点・直線の1:1対応解。
 * @param polygonsB GB側のすべての多角形。
 * @return 対応するGB側の多角形。見つからなければundefined。
 */
function findMappedPolygon(
    polyA : Polygon,
    solution : TheoremMatchSolution,
    polygonsB : Polygon[]
) : Polygon | undefined {
    const mappedIds : string[] = [];
    for(const pt of polyA.points){
        const idB = solution.pointMap.get(pt.id);
        if(idB == undefined){
            return undefined;
        }
        mappedIds.push(idB);
    }
    const targetSet = new Set(mappedIds);
    return polygonsB.find(
        /**
         * @brief 頂点集合が一致する多角形かを判定する。
         * @param b GB側の多角形候補。
         * @return 一致すればtrue。
         */
        b => b.points.length == targetSet.size && b.points.every(
            /**
             * @brief 各頂点が対応集合に含まれるか調べる。
             * @param pt 頂点。
             * @return 含まれればtrue。
             */
            pt => targetSet.has(pt.id)));
}

/**
 * @brief 2要素の順不同キー文字列を生成する。
 * @param id1 一方のID。
 * @param id2 他方のID。
 * @return 正規化されたペアキー。
 */
function unorderedPairKey(id1: string, id2: string): string {
    return id1 < id2 ? `${id1}:${id2}` : `${id2}:${id1}`;
}

/**
 * @brief 角度が指定環境内で直角として成立しているか判定する。
 * @param env 判定対象の作図環境。
 * @param angle 判定対象の角度。
 * @return 直角であればtrue。
 */
function isRightAngleInEnv(env: Env, angle: Angle): boolean {
    if (angle.isRightAngle() || env.relations.rightAngles.has(angle)) {
        return true;
    }
    return isPerpendicular(env, angle.lineA, angle.lineB);
}

/**
 * @brief GA側の円・円弧に対応するGB側の円・円弧を中心点と円周上点の対応から検索する。
 * @param circleA GA側の円・円弧。
 * @param solution 点・直線の1:1対応解。
 * @param circlesB GB側のすべての円・円弧。
 * @return 対応するGB側の円・円弧。見つからなければundefined。
 */
function findMappedCircleArc(
    circleA: CircleArc,
    envA: Env,
    solution: TheoremMatchSolution,
    circlesB: CircleArc[]
): CircleArc | undefined {
    let searchCircles = circlesB;
    const centerBId = solution.pointMap.get(circleA.center.id);
    if (centerBId !== undefined) {
        const candidates = circlesB.filter(
            /**
             * @brief 中心点IDが一致するか判定する。
             * @param c GB側の円・円弧候補。
             * @return 一致すればtrue。
             */
            c => c.center.id === centerBId);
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
    if (envA.view !== undefined) {
        for (const s of envA.view.allRealShapes()) {
            if (s instanceof Point && s !== circleA.center && circleA.includesPoint(s)) {
                const bId = solution.pointMap.get(s.id);
                if (bId !== undefined) {
                    mappedCircumIds.push(bId);
                }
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
                const ptB = cB.env.idMap.get(bId);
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
 * @brief 指定時点の作図環境から仮定として成立している幾何関係のスナップショットを作成する。
 * @param envA 定理側の作図環境。
 * @param excludeShapeIds 除外する主張図形IDの一覧。
 * @param visibleOnly trueの場合は表示中の図形同士の関係のみを抽出する。
 * @return 抽出された仮定関係スナップショット。
 */
export function snapshotTheoremHypotheses(
    envA: Env,
    excludeShapeIds?: Iterable<string>,
    visibleOnly = false
): TheoremHypothesisSnapshot {
    const excluded = new Set<string>(excludeShapeIds ?? []);

    /**
     * @brief 図形が仮定関係の対象に含められるか判定する。
     * @param s 判定対象の図形。
     * @return 対象に含めるならtrue。
     */
    const isEligible = (s: Shape): boolean => {
        if (visibleOnly && !s.visible) {
            return false;
        }
        return !excluded.has(s.id);
    };

    const equalAnglePairs: [string, string][] = [];
    const seenEqualAngles = new Set<string>();
    for (const [side0, side1] of envA.relations.supplementaryAngles) {
        for (const eqSet of [side0, side1]) {
            const group = Array.from(eqSet);
            for (let i = 0; i < group.length; i++) {
                for (let j = i + 1; j < group.length; j++) {
                    const a1 = group[i];
                    const a2 = group[j];
                    if (!isEligible(a1) || !isEligible(a2)) {
                        continue;
                    }
                    const key = unorderedPairKey(a1.id, a2.id);
                    if (seenEqualAngles.has(key)) {
                        continue;
                    }
                    seenEqualAngles.add(key);
                    equalAnglePairs.push([a1.id, a2.id]);
                }
            }
        }
    }

    const rightAngleIds: string[] = [];
    const seenRightAngles = new Set<string>();
    for (const shape of envA.view.allRealShapes()) {
        if (!(shape instanceof Angle)) {
            continue;
        }
        if (!isEligible(shape)) {
            continue;
        }
        if (shape.isRightAngle() || envA.relations.rightAngles.has(shape)) {
            if (!seenRightAngles.has(shape.id)) {
                seenRightAngles.add(shape.id);
                rightAngleIds.push(shape.id);
            }
        }
    }

    const equalLengthPairs: [string, string][] = [];
    const seenEqualLengths = new Set<string>();
    for (const eqSet of envA.relations.equalLengths) {
        const group = Array.from(eqSet);
        for (let i = 0; i < group.length; i++) {
            for (let j = i + 1; j < group.length; j++) {
                const s1 = group[i];
                const s2 = group[j];
                if (!isEligible(s1) || !isEligible(s2)) {
                    continue;
                }
                const key = unorderedPairKey(s1.id, s2.id);
                if (seenEqualLengths.has(key)) {
                    continue;
                }
                seenEqualLengths.add(key);
                equalLengthPairs.push([s1.id, s2.id]);
            }
        }
    }

    const parallelLinePairs: [string, string][] = [];
    const seenParallel = new Set<string>();
    const perpendicularLinePairs: [string, string][] = [];
    const seenPerp = new Set<string>();
    for (const [side0, side1] of envA.relations.perpendicularPairs) {
        for (const parSet of [side0, side1]) {
            const group = Array.from(parSet);
            for (let i = 0; i < group.length; i++) {
                for (let j = i + 1; j < group.length; j++) {
                    const l1 = group[i];
                    const l2 = group[j];
                    if (!isEligible(l1) || !isEligible(l2)) {
                        continue;
                    }
                    const key = unorderedPairKey(l1.id, l2.id);
                    if (seenParallel.has(key)) {
                        continue;
                    }
                    seenParallel.add(key);
                    parallelLinePairs.push([l1.id, l2.id]);
                }
            }
        }
        for (const l1 of side0) {
            for (const l2 of side1) {
                if (!isEligible(l1) || !isEligible(l2)) {
                    continue;
                }
                const key = unorderedPairKey(l1.id, l2.id);
                if (seenPerp.has(key)) {
                    continue;
                }
                seenPerp.add(key);
                perpendicularLinePairs.push([l1.id, l2.id]);
            }
        }
    }

    const equalAreaPairs: [string, string][] = [];
    const seenEqualAreas = new Set<string>();
    for (const areaSet of envA.relations.equalAreas) {
        const group = Array.from(areaSet);
        for (let i = 0; i < group.length; i++) {
            for (let j = i + 1; j < group.length; j++) {
                const p1 = group[i];
                const p2 = group[j];
                if (!isEligible(p1) || !isEligible(p2)) {
                    continue;
                }
                const key = unorderedPairKey(p1.id, p2.id);
                if (seenEqualAreas.has(key)) {
                    continue;
                }
                seenEqualAreas.add(key);
                equalAreaPairs.push([p1.id, p2.id]);
            }
        }
    }

    const equalCircleArcPairs: [string, string][] = [];
    const seenCircleArcs = new Set<string>();
    for (const circleSet of envA.relations.equalCircleArcs) {
        const group = Array.from(circleSet);
        for (let i = 0; i < group.length; i++) {
            for (let j = i + 1; j < group.length; j++) {
                const c1 = group[i];
                const c2 = group[j];
                if (!isEligible(c1) || !isEligible(c2)) {
                    continue;
                }
                const key = unorderedPairKey(c1.id, c2.id);
                if (seenCircleArcs.has(key)) {
                    continue;
                }
                seenCircleArcs.add(key);
                equalCircleArcPairs.push([c1.id, c2.id]);
            }
        }
    }

    const circlesA = envA.view.allRealShapes().filter(
        /**
         * @brief CircleArcインスタンスのみを残す。
         * @param s 検査対象の図形。
         * @return CircleArcならtrue。
         */
        (s): s is CircleArc => s instanceof CircleArc);
    const circlePointPairs: [string, string][] = [];
    for (const cA of circlesA) {
        if (!isEligible(cA)) {
            continue;
        }
        for (const s of envA.view.allRealShapes()) {
            if (!(s instanceof Point) || s === cA.center || !isEligible(s)) {
                continue;
            }
            if (cA.includesPoint(s)) {
                circlePointPairs.push([cA.id, s.id]);
            }
        }
    }

    return {
        equalAnglePairs,
        rightAngleIds,
        equalLengthPairs,
        parallelLinePairs,
        perpendicularLinePairs,
        equalAreaPairs,
        equalCircleArcPairs,
        circlePointPairs,
    };
}

/**
 * @brief 確定した1:1対応に対して、定理の仮定条件（等角・直角・等長・平行・垂直・等積・等半径）がGB側で成立しているか検証する。
 * @param input 検証に必要な環境・対応解・仮定スナップショット。
 * @return 仮定成立チェックの結果。
 */
export function verifyTheoremHypotheses(input: VerifyTheoremHypothesesInput): VerifyTheoremHypothesesResult {
    const { envA, envB, solution, anglePairs, lengthSymbolPairs, theoremConclusionShapeIds } = input;
    const snapshot = input.hypothesisSnapshot ?? snapshotTheoremHypotheses(envA, theoremConclusionShapeIds, true);

    const userAngleMap = new Map<Angle, Angle>(anglePairs);
    const userLengthMap = new Map<LengthSymbol, LengthSymbol>(lengthSymbolPairs);

    const shapesB = envB.view.allRealShapes();
    const anglesB = shapesB.filter(
        /**
         * @brief Angleインスタンスのみを残す。
         * @param s 判定対象の図形。
         * @return Angleであればtrue。
         */
        (s): s is Angle => s instanceof Angle);
    const symbolsB = shapesB.filter(
        /**
         * @brief LengthSymbolインスタンスのみを残す。
         * @param s 判定対象の図形。
         * @return LengthSymbolであればtrue。
         */
        (s): s is LengthSymbol => s instanceof LengthSymbol);
    const polygonsB = shapesB.filter(
        /**
         * @brief Polygonインスタンスのみを残す。
         * @param s 判定対象の図形。
         * @return Polygonであればtrue。
         */
        (s): s is Polygon => s instanceof Polygon);
    const circlesB = shapesB.filter(
        /**
         * @brief CircleArcインスタンスのみを残す。
         * @param s 判定対象の図形。
         * @return CircleArcであればtrue。
         */
        (s): s is CircleArc => s instanceof CircleArc);

    const failedReasons: string[] = [];
    let checkedCount = 0;

    // 1. 等角仮定の検証。
    for (const [idA1, idA2] of snapshot.equalAnglePairs) {
        const a1 = envA.idMap.get(idA1);
        const a2 = envA.idMap.get(idA2);
        if (!(a1 instanceof Angle) || !(a2 instanceof Angle)) {
            continue;
        }
        checkedCount++;
        const b1 = findMappedAngle(a1, envA, envB, solution, userAngleMap, anglesB);
        const b2 = findMappedAngle(a2, envA, envB, solution, userAngleMap, anglesB);
        if (b1 === undefined || b2 === undefined) {
            failedReasons.push(`等角仮定(${idA1}, ${idA2})に対応する角が作図側にありません。`);
            continue;
        }
        const eq = isEqualAngle(envB, b1, b2) || (isRightAngleInEnv(envB, b1) && isRightAngleInEnv(envB, b2));
        if (!eq) {
            failedReasons.push(`等角仮定(${idA1}=${idA2})が作図側(${b1.id}, ${b2.id})で未成立です。`);
        }
    }

    // 2. 直角仮定の検証。
    for (const idA of snapshot.rightAngleIds) {
        const a = envA.idMap.get(idA);
        if (!(a instanceof Angle)) {
            continue;
        }
        checkedCount++;
        const b = findMappedAngle(a, envA, envB, solution, userAngleMap, anglesB);
        if (b !== undefined) {
            if (!isRightAngleInEnv(envB, b)) {
                failedReasons.push(`直角仮定(${idA})が作図側(${b.id})で未成立です。`);
            }
            continue;
        }
        // 対応する角記号自体がない場合でも、対応する2直線が垂直であれば直角仮定の成立を認める。
        const lineAIdB = solution.lineMap.get(a.lineA.id);
        const lineBIdB = solution.lineMap.get(a.lineB.id);
        const lineB1 = lineAIdB !== undefined ? envB.idMap.get(lineAIdB) : undefined;
        const lineB2 = lineBIdB !== undefined ? envB.idMap.get(lineBIdB) : undefined;
        if (!(lineB1 instanceof AbstractLine) || !(lineB2 instanceof AbstractLine) || !isPerpendicular(envB, lineB1, lineB2)) {
            failedReasons.push(`直角仮定(${idA})が作図側で未成立です。`);
        }
    }

    // 3. 等長仮定の検証。
    for (const [idA1, idA2] of snapshot.equalLengthPairs) {
        const s1 = envA.idMap.get(idA1);
        const s2 = envA.idMap.get(idA2);
        if (!(s1 instanceof LengthSymbol) || !(s2 instanceof LengthSymbol)) {
            continue;
        }
        checkedCount++;
        const t1 = findMappedLengthSymbol(s1, solution, userLengthMap, symbolsB);
        const t2 = findMappedLengthSymbol(s2, solution, userLengthMap, symbolsB);
        if (t1 === undefined || t2 === undefined) {
            failedReasons.push(`等長仮定(${idA1}, ${idA2})に対応する寸法記号が作図側にありません。`);
            continue;
        }
        if (!isEqualLength(envB, t1, t2)) {
            failedReasons.push(`等長仮定(${idA1}=${idA2})が作図側(${t1.id}, ${t2.id})で未成立です。`);
        }
    }

    // 4. 平行仮定の検証。
    for (const [idA1, idA2] of snapshot.parallelLinePairs) {
        const lA1 = envA.idMap.get(idA1);
        const lA2 = envA.idMap.get(idA2);
        if (!(lA1 instanceof AbstractLine) || !(lA2 instanceof AbstractLine)) {
            continue;
        }
        checkedCount++;
        const idB1 = solution.lineMap.get(lA1.id);
        const idB2 = solution.lineMap.get(lA2.id);
        const wB1 = idB1 !== undefined ? envB.idMap.get(idB1) : undefined;
        const wB2 = idB2 !== undefined ? envB.idMap.get(idB2) : undefined;
        if (!(wB1 instanceof AbstractLine) || !(wB2 instanceof AbstractLine)) {
            failedReasons.push(`平行仮定(${idA1}//${idA2})に対応する直線が作図側にありません。`);
            continue;
        }
        const parallelSet = getParallelLines(envB, wB1);
        if (parallelSet === undefined || !parallelSet.has(wB2)) {
            failedReasons.push(`平行仮定(${idA1}//${idA2})が作図側(${wB1.id}, ${wB2.id})で未成立です。`);
        }
    }

    // 5. 垂直仮定の検証。
    for (const [idA1, idA2] of snapshot.perpendicularLinePairs) {
        const lA1 = envA.idMap.get(idA1);
        const lA2 = envA.idMap.get(idA2);
        if (!(lA1 instanceof AbstractLine) || !(lA2 instanceof AbstractLine)) {
            continue;
        }
        checkedCount++;
        const idB1 = solution.lineMap.get(lA1.id);
        const idB2 = solution.lineMap.get(lA2.id);
        const wB1 = idB1 !== undefined ? envB.idMap.get(idB1) : undefined;
        const wB2 = idB2 !== undefined ? envB.idMap.get(idB2) : undefined;
        if (!(wB1 instanceof AbstractLine) || !(wB2 instanceof AbstractLine)) {
            failedReasons.push(`垂直仮定(${idA1}⊥${idA2})に対応する直線が作図側にありません。`);
            continue;
        }
        if (!isPerpendicular(envB, wB1, wB2)) {
            failedReasons.push(`垂直仮定(${idA1}⊥${idA2})が作図側(${wB1.id}, ${wB2.id})で未成立です。`);
        }
    }

    // 6. 等積仮定の検証。
    for (const [idA1, idA2] of snapshot.equalAreaPairs) {
        const pA1 = envA.idMap.get(idA1);
        const pA2 = envA.idMap.get(idA2);
        if (!(pA1 instanceof Polygon) || !(pA2 instanceof Polygon)) {
            continue;
        }
        checkedCount++;
        const pB1 = findMappedPolygon(pA1, solution, polygonsB);
        const pB2 = findMappedPolygon(pA2, solution, polygonsB);
        if (pB1 === undefined || pB2 === undefined) {
            failedReasons.push(`等積仮定(${idA1}, ${idA2})に対応する多角形が作図側にありません。`);
            continue;
        }
        if (!isEqualArea(envB, pB1, pB2)) {
            failedReasons.push(`等積仮定(${idA1}=${idA2})が作図側(${pB1.id}, ${pB2.id})で未成立です。`);
        }
    }

    // 7. 等半径円・円弧仮定の検証。
    for (const [idA1, idA2] of snapshot.equalCircleArcPairs) {
        const cA1 = envA.idMap.get(idA1);
        const cA2 = envA.idMap.get(idA2);
        if (!(cA1 instanceof CircleArc) || !(cA2 instanceof CircleArc)) {
            continue;
        }
        checkedCount++;
        const cB1 = findMappedCircleArc(cA1, envA, solution, circlesB);
        const cB2 = findMappedCircleArc(cA2, envA, solution, circlesB);
        if (cB1 === undefined || cB2 === undefined) {
            failedReasons.push(`等半径仮定(${idA1}, ${idA2})に対応する円・円弧が作図側にありません。`);
            continue;
        }
        if (!areEqualCircleArcs(envB, cB1, cB2)) {
            failedReasons.push(`等半径仮定(${idA1}=${idA2})が作図側(${cB1.id}, ${cB2.id})で未成立です。`);
        }
    }

    // 8. 円周上点（共円）仮定の検証。
    for (const [cAId, pAId] of snapshot.circlePointPairs ?? []) {
        const cA = envA.idMap.get(cAId);
        const pA = envA.idMap.get(pAId);
        if (!(cA instanceof CircleArc) || !(pA instanceof Point)) {
            continue;
        }
        const pBId = solution.pointMap.get(pA.id);
        if (pBId === undefined) {
            continue;
        }
        checkedCount++;
        const cB = findMappedCircleArc(cA, envA, solution, circlesB);
        const pB = envB.idMap.get(pBId);
        if (cB === undefined || !(pB instanceof Point)) {
            failedReasons.push(`共円仮定(${cAId}, ${pAId})に対応する円または点が作図側にありません。`);
            continue;
        }
        if (!cB.includesPoint(pB)) {
            failedReasons.push(`共円仮定(点${pB.id}が円${cB.id}上)が作図側で未成立です。`);
        }
    }

    return {
        satisfied: failedReasons.length === 0,
        checkedCount,
        failedReasons,
    };
}

/**
 * @brief 定理の主張に関わる拘束（等角・等長・平行・垂直）をGB側の対応図形へ付与し、座標を自動調整する。
 * @param input 定理適用に必要な環境・対応解・主張ID一覧。
 * @return 付与された拘束の件数。
 */
export function applyTheorem(input: ApplyTheoremInput): ApplyTheoremResult {
    const { theoremFile, envA, envB, solution, anglePairs, lengthSymbolPairs, theoremConclusionShapeIds } = input;
    const conclusionSet = new Set(theoremConclusionShapeIds);
    const filterByConclusion = conclusionSet.size > 0;

    const userAngleMap = new Map<Angle, Angle>(anglePairs);
    const userLengthMap = new Map<LengthSymbol, LengthSymbol>(lengthSymbolPairs);

    const shapesB = envB.view.allRealShapes();
    const anglesB = shapesB.filter(
        /**
         * @brief Angleインスタンスのみを残す。
         * @param s 判定対象の図形。
         * @return Angleであればtrue。
         */
        (s): s is Angle => s instanceof Angle);
    const symbolsB = shapesB.filter(
        /**
         * @brief LengthSymbolインスタンスのみを残す。
         * @param s 判定対象の図形。
         * @return LengthSymbolであればtrue。
         */
        (s): s is LengthSymbol => s instanceof LengthSymbol);
    const polygonsB = shapesB.filter(
        /**
         * @brief Polygonインスタンスのみを残す。
         * @param s 判定対象の図形。
         * @return Polygonであればtrue。
         */
        (s): s is Polygon => s instanceof Polygon);

    const appliedAnglePairs = new Set<string>();
    const appliedLengthPairs = new Set<string>();
    const appliedAreaPairs = new Set<string>();
    const appliedParallelPairs = new Set<string>();
    const appliedPerpPairs = new Set<string>();
    const createdConstraints : Shape[] = [];
    const affectedShapes : MathEntity[] = [];
    let appliedCount = 0;

    // 1. 等角関係（envA.relations.supplementaryAnglesの各側集合）から主張の等角をGBへ拘束する。
    for (const [side0, side1] of envA.relations.supplementaryAngles) {
        for (const eqSet of [side0, side1]) {
            const group = Array.from(eqSet);
            for (let i = 0; i < group.length; i++) {
                for (let j = i + 1; j < group.length; j++) {
                    const a1 = group[i];
                    const a2 = group[j];
                    if (filterByConclusion && !conclusionSet.has(a1.id) && !conclusionSet.has(a2.id)) {
                        continue;
                    }
                    const b1 = findMappedAngle(a1, envA, envB, solution, userAngleMap, anglesB);
                    const b2 = findMappedAngle(a2, envA, envB, solution, userAngleMap, anglesB);
                    if (b1 === undefined || b2 === undefined || b1 === b2) {
                        continue;
                    }
                    const key = unorderedPairKey(b1.id, b2.id);
                    if (appliedAnglePairs.has(key)) {
                        continue;
                    }
                    appliedAnglePairs.add(key);

                    const constraint = new AngleEqualityConstraint(envB, { shapes: [b1, b2] });
                    b1.color = provedColor;
                    b2.color = provedColor;
                    constraint.setRelations();
                    addEqualAngles(envB, b1, b2);
                    createdConstraints.push(constraint);
                    affectedShapes.push(b1, b2);
                    appliedCount++;
                }
            }
        }
    }

    // 2. 等長関係（envA.relations.equalLengths）から主張の等長をGBへ拘束する。
    for (const eqSet of envA.relations.equalLengths) {
        const group = Array.from(eqSet);
        for (let i = 0; i < group.length; i++) {
            for (let j = i + 1; j < group.length; j++) {
                const s1 = group[i];
                const s2 = group[j];
                if (filterByConclusion && !conclusionSet.has(s1.id) && !conclusionSet.has(s2.id)) {
                    continue;
                }
                const t1 = findMappedLengthSymbol(s1, solution, userLengthMap, symbolsB);
                const t2 = findMappedLengthSymbol(s2, solution, userLengthMap, symbolsB);
                if (t1 === undefined || t2 === undefined || t1 === t2) {
                    continue;
                }
                const key = unorderedPairKey(t1.id, t2.id);
                if (appliedLengthPairs.has(key)) {
                    continue;
                }
                appliedLengthPairs.add(key);

                const constraint = new LengthEqualityConstraint(envB, { lengthSymbolA: t1, lengthSymbolB: t2 });
                t1.color = provedColor;
                t2.color = provedColor;
                constraint.setRelations();
                addEqualLengths(envB, t1, t2);
                createdConstraints.push(constraint);
                affectedShapes.push(t1, t2);
                appliedCount++;
            }
        }
    }

    // 3. 平行・垂直関係（envA.relations.perpendicularPairs）から主張の平行・垂直をGBへ拘束する。
    for (const [side0, side1] of envA.relations.perpendicularPairs) {
        // 同じ側の集合内は平行。
        for (const parSet of [side0, side1]) {
            const group = Array.from(parSet);
            for (let i = 0; i < group.length; i++) {
                for (let j = i + 1; j < group.length; j++) {
                    const lA1 = group[i];
                    const lA2 = group[j];
                    if (filterByConclusion && !conclusionSet.has(lA1.id) && !conclusionSet.has(lA2.id)) {
                        continue;
                    }
                    const idB1 = solution.lineMap.get(lA1.id);
                    const idB2 = solution.lineMap.get(lA2.id);
                    if (idB1 === undefined || idB2 === undefined || idB1 === idB2) {
                        continue;
                    }
                    const wB1 = envB.idMap.get(idB1);
                    const wB2 = envB.idMap.get(idB2);
                    if (!(wB1 instanceof AbstractLine) || !(wB2 instanceof AbstractLine)) {
                        continue;
                    }
                    const key = unorderedPairKey(wB1.id, wB2.id);
                    if (appliedParallelPairs.has(key)) {
                        continue;
                    }
                    appliedParallelPairs.add(key);

                    const [first, second] = wB1.order < wB2.order ? [wB1, wB2] : [wB2, wB1];
                    if (second instanceof LineByPoints) {
                        const constraint = new ParallelConstraint(envB, { lineA: first, lineB: second });
                        constraint.setRelations();
                        createdConstraints.push(constraint);
                    }
                    else {
                        addParallelLines(envB, first, second);
                    }
                    first.color = provedColor;
                    second.color = provedColor;
                    affectedShapes.push(first, second);
                    appliedCount++;
                }
            }
        }

        // 反対側の集合同士は垂直。
        for (const lA1 of side0) {
            for (const lA2 of side1) {
                if (filterByConclusion && !conclusionSet.has(lA1.id) && !conclusionSet.has(lA2.id)) {
                    continue;
                }
                const idB1 = solution.lineMap.get(lA1.id);
                const idB2 = solution.lineMap.get(lA2.id);
                if (idB1 === undefined || idB2 === undefined || idB1 === idB2) {
                    continue;
                }
                const wB1 = envB.idMap.get(idB1);
                const wB2 = envB.idMap.get(idB2);
                if (!(wB1 instanceof AbstractLine) || !(wB2 instanceof AbstractLine)) {
                    continue;
                }
                const key = unorderedPairKey(wB1.id, wB2.id);
                if (appliedPerpPairs.has(key)) {
                    continue;
                }
                appliedPerpPairs.add(key);

                const [first, second] = wB1.order < wB2.order ? [wB1, wB2] : [wB2, wB1];
                if (second instanceof LineByPoints) {
                    const constraint = new PerpendicularConstraint(envB, { lineA: first, lineB: second });
                    constraint.setRelations();
                    createdConstraints.push(constraint);
                }
                else {
                    addPerpendicularPairs(envB, first, second);
                }
                first.color = provedColor;
                second.color = provedColor;
                affectedShapes.push(first, second);
                appliedCount++;
            }
        }
    }

    // 4. 等積関係（envA.relations.equalAreas）から主張の等積をGBへ付与する。
    for (const areaSet of envA.relations.equalAreas) {
        const group = Array.from(areaSet);
        for (let i = 0; i < group.length; i++) {
            for (let j = i + 1; j < group.length; j++) {
                const pA1 = group[i];
                const pA2 = group[j];
                if (filterByConclusion && !conclusionSet.has(pA1.id) && !conclusionSet.has(pA2.id)) {
                    continue;
                }
                const pB1 = findMappedPolygon(pA1, solution, polygonsB);
                const pB2 = findMappedPolygon(pA2, solution, polygonsB);
                if (pB1 === undefined || pB2 === undefined || pB1 === pB2) {
                    continue;
                }
                const key = unorderedPairKey(pB1.id, pB2.id);
                if (appliedAreaPairs.has(key)) {
                    continue;
                }
                appliedAreaPairs.add(key);

                addEqualAreas(envB, pB1, pB2);
                Polygon__setEqualAreaMarks(envB, [pB1, pB2]);
                pB1.color = provedColor;
                pB2.color = provedColor;
                affectedShapes.push(pB1, pB2);
                appliedCount++;
            }
        }
    }

    // 5. 角の和関係（envA.relations.angleSums）から主張に関わる角の和をGBへ付与する。
    const anglesA = envA.view.allRealShapes().filter(
        /**
         * @brief Angleのみを残す。
         * @param s 検査対象の図形。
         * @return Angleならtrue。
         */
        (s): s is Angle => s instanceof Angle);
    /**
     * @brief GA側の角を直接または等角経由でGB側の角へ写像し、結論角由来かを併せて返す。
     * @param angA GA側の角。
     * @return 写像先の角と結論角由来フラグ。写像できなければundefined。
     */
    const resolveMappedAngleWithEquality = (angA: Angle): { readonly mapped: Angle; readonly touchesConclusion: boolean } | undefined => {
        const direct = findMappedAngle(angA, envA, envB, solution, userAngleMap, anglesB);
        if (direct !== undefined) {
            let touchesConclusion = conclusionSet.has(angA.id);
            if (!touchesConclusion && filterByConclusion) {
                for (const cand of anglesA) {
                    if (conclusionSet.has(cand.id) && isEqualAngle(envA, angA, cand)) {
                        touchesConclusion = true;
                        break;
                    }
                }
            }
            return { mapped: direct, touchesConclusion };
        }
        // 補助線上の角は、envA内で等角な結論・仮定角を経由してGB側へ写像する。
        for (const cand of anglesA) {
            if (cand === angA) {
                continue;
            }
            if (filterByConclusion && !conclusionSet.has(cand.id)) {
                continue;
            }
            if (isEqualAngle(envA, angA, cand)) {
                const mapped = findMappedAngle(cand, envA, envB, solution, userAngleMap, anglesB);
                if (mapped !== undefined) {
                    return { mapped, touchesConclusion: conclusionSet.has(cand.id) };
                }
            }
        }
        for (const cand of anglesA) {
            if (cand === angA || !isEqualAngle(envA, angA, cand)) {
                continue;
            }
            const mapped = findMappedAngle(cand, envA, envB, solution, userAngleMap, anglesB);
            if (mapped !== undefined) {
                return { mapped, touchesConclusion: conclusionSet.has(cand.id) };
            }
        }
        return undefined;
    };

    const appliedAngleSumKeys = new Set<string>();
    for (const rel of envA.relations.angleSums) {
        const mappedTerms: Angle[] = [];
        let ok = true;
        let allConclusion = true;
        for (const t of rel.terms) {
            const resolved = resolveMappedAngleWithEquality(t);
            if (resolved === undefined) {
                ok = false;
                break;
            }
            if (!resolved.touchesConclusion) {
                allConclusion = false;
            }
            mappedTerms.push(resolved.mapped);
        }
        if (!ok || mappedTerms.length === 0) {
            continue;
        }
        let mappedTotal: Angle | undefined;
        if (rel.total !== undefined) {
            const resolvedTotal = resolveMappedAngleWithEquality(rel.total);
            if (resolvedTotal === undefined) {
                continue;
            }
            if (!resolvedTotal.touchesConclusion) {
                allConclusion = false;
            }
            mappedTotal = resolvedTotal.mapped;
        }
        if (filterByConclusion && !allConclusion) {
            continue;
        }
        const termKey = mappedTerms.map(
            /**
             * @brief 角IDを抽出する。
             * @param a 対象の角。
             * @return 角ID。
             */
            a => a.id).sort().join(",");
        const sumKey = `${rel.kind}:${termKey}:${mappedTotal?.id ?? ""}`;
        if (appliedAngleSumKeys.has(sumKey)) {
            continue;
        }
        appliedAngleSumKeys.add(sumKey);

        const eqKind = rel.kind === "pi"
            ? PseudoEquationKind.angle_sum_pi
            : (rel.kind === "right"
                ? PseudoEquationKind.angle_sum_right
                : (rel.kind === "two_pi"
                    ? PseudoEquationKind.angle_sum_2pi
                    : PseudoEquationKind.angle_sum_equal));
        const eqShapes: MathEntity[] = mappedTotal !== undefined
            ? [...mappedTerms, mappedTotal]
            : mappedTerms.slice();
        const pseudoEq = new PseudoEquation(envB, {
            kind: eqKind,
            terms: mappedTerms,
            total: mappedTotal,
            shapes: eqShapes,
        });
        if (hasEquivalentPseudoEquation(envB, pseudoEq)) {
            continue;
        }
        pseudoEq.setRelations();
        for (const mt of mappedTerms) {
            mt.color = provedColor;
            affectedShapes.push(mt);
        }
        if (mappedTotal !== undefined) {
            mappedTotal.color = provedColor;
            affectedShapes.push(mappedTotal);
        }
        createdConstraints.push(pseudoEq);
        appliedCount++;
    }

    // 6. 比例式関係（envA.relations.proportionalLengths）から主張に関わる比例式をGBへ付与する。
    const symbolsA = envA.view.allRealShapes().filter(
        /**
         * @brief LengthSymbolのみを残す。
         * @param s 検査対象の図形。
         * @return LengthSymbolならtrue。
         */
        (s): s is LengthSymbol => s instanceof LengthSymbol);
    const resolveMappedLengthWithEquality = (symA: LengthSymbol): LengthSymbol | undefined => {
        const direct = findMappedLengthSymbol(symA, solution, userLengthMap, symbolsB);
        if (direct !== undefined) {
            return direct;
        }
        // 補助線上の長さ記号は、envA内で等長な結論・仮定記号を経由してGB側へ写像する。
        for (const cand of symbolsA) {
            if (cand === symA) {
                continue;
            }
            if (filterByConclusion && !conclusionSet.has(cand.id)) {
                continue;
            }
            if (isEqualLength(envA, symA, cand)) {
                const mapped = findMappedLengthSymbol(cand, solution, userLengthMap, symbolsB);
                if (mapped !== undefined) {
                    return mapped;
                }
            }
        }
        for (const cand of symbolsA) {
            if (cand === symA || !isEqualLength(envA, symA, cand)) {
                continue;
            }
            const mapped = findMappedLengthSymbol(cand, solution, userLengthMap, symbolsB);
            if (mapped !== undefined) {
                return mapped;
            }
        }
        return undefined;
    };

    const appliedRatioKeys = new Set<string>();
    for (const rel of envA.relations.proportionalLengths) {
        const mapList = (list: LengthSymbol[]): LengthSymbol[] | undefined => {
            const out: LengthSymbol[] = [];
            for (const s of list) {
                const ms = resolveMappedLengthWithEquality(s);
                if (ms === undefined) {
                    return undefined;
                }
                out.push(ms);
            }
            return out;
        };
        const mLN = mapList(rel.leftNum);
        const mLD = mapList(rel.leftDen);
        const mRN = mapList(rel.rightNum);
        const mRD = mapList(rel.rightDen);
        if (mLN === undefined || mLD === undefined || mRN === undefined || mRD === undefined) {
            continue;
        }
        const allMapped = [...mLN, ...mLD, ...mRN, ...mRD];
        if (allMapped.length === 0) {
            continue;
        }
        const crossA = [...mLN, ...mRD].map(
            /**
             * @brief 長さ記号IDを抽出する。
             * @param s 対象の記号。
             * @return ID文字列。
             */
            s => s.id).sort().join(",");
        const crossB = [...mRN, ...mLD].map(
            /**
             * @brief 長さ記号IDを抽出する。
             * @param s 対象の記号。
             * @return ID文字列。
             */
            s => s.id).sort().join(",");
        const ratioKey = unorderedPairKey(crossA, crossB);
        if (appliedRatioKeys.has(ratioKey)) {
            continue;
        }
        appliedRatioKeys.add(ratioKey);

        const pseudoEq = new PseudoEquation(envB, {
            kind: PseudoEquationKind.length_ratio,
            ratioLeftNum: mLN,
            ratioLeftDen: mLD,
            ratioRightNum: mRN,
            ratioRightDen: mRD,
            shapes: allMapped,
        });
        if (hasEquivalentPseudoEquation(envB, pseudoEq)) {
            continue;
        }
        pseudoEq.setRelations();
        for (const ms of allMapped) {
            ms.color = provedColor;
            affectedShapes.push(ms);
        }
        createdConstraints.push(pseudoEq);
        appliedCount++;
    }

    // 7. 三角形合同・相似関係（envA.relations.congruentTriangles / similarTriangles）をGBへ付与する。
    const mapTriangleToB = (triA: Triangle): Triangle | undefined => {
        const ptsB: Point[] = [];
        for (const pA of triA.points) {
            const idB = solution.pointMap.get(pA.id);
            if (idB === undefined) {
                return undefined;
            }
            const wB = envB.idMap.get(idB);
            if (!(wB instanceof Point)) {
                return undefined;
            }
            ptsB.push(wB);
        }
        const linesB: AbstractLine[] = [];
        for (const lA of triA.lines) {
            const idB = solution.lineMap.get(lA.id);
            if (idB === undefined) {
                return undefined;
            }
            const wB = envB.idMap.get(idB);
            if (!(wB instanceof AbstractLine)) {
                return undefined;
            }
            linesB.push(wB);
        }
        return ptsB.length === 3 ? new Triangle(envB, { points: ptsB, lines: linesB }) : undefined;
    };

    const transferTriangleGroups = (isCongruent: boolean): void => {
        const groups = isCongruent ? envA.relations.congruentTriangles : envA.relations.similarTriangles;
        const appliedKeys = new Set<string>();
        for (const group of groups) {
            const tris = Array.from(group);
            for (let i = 0; i < tris.length; i++) {
                for (let j = i + 1; j < tris.length; j++) {
                    const tA1 = tris[i];
                    const tA2 = tris[j];
                    if (filterByConclusion) {
                        const touchesConc = tA1.points.some(p => conclusionSet.has(p.id))
                            || tA2.points.some(p => conclusionSet.has(p.id));
                        if (!touchesConc) {
                            continue;
                        }
                    }
                    const tB1 = mapTriangleToB(tA1);
                    const tB2 = mapTriangleToB(tA2);
                    if (tB1 === undefined || tB2 === undefined) {
                        continue;
                    }
                    const sameExact = tB1.points.every((p, idx) => p === tB2.points[idx]);
                    if (sameExact) {
                        continue;
                    }
                    const k1 = tB1.points.map(p => p.id).join("-");
                    const k2 = tB2.points.map(p => p.id).join("-");
                    const key = unorderedPairKey(k1, k2);
                    if (appliedKeys.has(key)) {
                        continue;
                    }
                    appliedKeys.add(key);

                    if (isCongruent) {
                        addCongruentTriangles(envB, tB1, tB2);
                    }
                    else {
                        addSimilarTriangles(envB, tB1, tB2);
                    }
                    for (const pt of [...tB1.points, ...tB2.points]) {
                        affectedShapes.push(pt);
                    }
                    appliedCount++;
                }
            }
        }
    };
    transferTriangleGroups(true);
    transferTriangleGroups(false);

    // 8. 背理法による共円結論（例：円周角の定理の逆・方べきの定理の逆）の転記。
    if (envA.caseTree.root !== undefined) {
        const circlesB = shapesB.filter(
            /**
             * @brief CircleArcインスタンスのみを残す。
             * @param s 判定対象の図形。
             * @return CircleArcであればtrue。
             */
            (s): s is CircleArc => s instanceof CircleArc);
        const pointsB = shapesB.filter(
            /**
             * @brief Pointインスタンスのみを残す。
             * @param s 判定対象の図形。
             * @return Pointであればtrue。
             */
            (s): s is Point => s instanceof Point);

        for (const entA of envA.view.allRealShapes()) {
            if (!(entA instanceof CircleArc)) {
                continue;
            }
            if (filterByConclusion && !conclusionSet.has(entA.id)) {
                continue;
            }
            const cB = findMappedCircleArc(entA, envA, solution, circlesB);
            if (cB === undefined) {
                continue;
            }
            const radius = cB.radius();
            const tol = Math.max(1e-2, radius * 1e-2);
            for (const ptB of pointsB) {
                if (ptB === cB.center || cB.includesPoint(ptB)) {
                    continue;
                }
                const dist = ptB.position.distance(cB.center.position);
                if (Math.abs(dist - radius) <= tol) {
                    addPointOnCircleArcs(envB, ptB, cB);
                    ptB.color = provedColor;
                    cB.color = provedColor;
                    affectedShapes.push(ptB, cB);
                    appliedCount++;
                }
            }
        }
    }

    // 履歴の並びを「定理適用 → 定理の主張による拘束」にする。
    if (appliedCount > 0) {
        const uniqueAffected = Array.from(new Set(affectedShapes));
        const theoremApp = new TheoremApplication(envB, {
            theoremFile: theoremFile ?? "",
            shapes: uniqueAffected,
            auxiliaryShapes: createdConstraints,
        });
        envB.view.addShape(theoremApp);
        for (const constraint of createdConstraints) {
            envB.view.addShape(constraint);
        }
    }

    envB.view.resetMode();
    envB.view.updateShapes();
    envB.view.dirty = true;

    return { appliedCount };
}
