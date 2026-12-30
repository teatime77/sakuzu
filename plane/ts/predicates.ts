/**
 * @file plane/ts/predicates.ts
 * @brief 全幾何述語の抽出・写像・論理検証・適用・目標評価を一元化する述語レジストリを提供する。
 */
import { AngleEqualityConstraint, LengthEqualityConstraint, ParallelConstraint, PerpendicularConstraint } from "./constraint";
import { Polygon__setEqualAreaMarks } from "./deduction/area_equality";
import { PseudoEquation } from "./deduction/pseudo_equation";
import { hasEquivalentPseudoEquation } from "./deduction/pseudo_equation_deduction";
import { Angle, LengthSymbol } from "./dimension_symbol";
import { provedColor } from "./display_settings";
import {
    anglesEquivalentLogical,
    areasEquivalentLogical,
    isAngleRightLogical,
    lengthsEquivalentLogical,
    makeAngleRef,
    makeLengthRef,
    makeLineRef,
    makePointRef,
    makePolygonRef,
    multisetEquals,
    resolveAngleRef,
    resolveLengthRef,
    resolveLineRef,
    resolvePointRef,
    resolvePolygonRef,
    unorderedPairKey,
} from "./entity_mapping";
import { PseudoEquationKind } from "./enums";
import type { Env } from "./env";
import type { MathEntity } from "./json";
import type {
    AngleSumFact,
    AreaSumFact,
    CaseSplitProvedFact,
    CongruentTrianglesFact,
    EnvEntityIndex,
    EqualAngleFact,
    EqualAreaFact,
    EqualCircleArcFact,
    EqualLengthFact,
    GeometricPredicateCodec,
    LengthRatioFact,
    LengthSumFact,
    ParallelFact,
    PerpendicularFact,
    PointOnCircleFact,
    PredicateApplyResult,
    PredicateExtractOptions,
    PredicateFact,
    PredicateKind,
    PropertyCandidate,
    RightAngleFact,
    SimilarTrianglesFact,
    TheoremEntityMapperLike,
    TheoremGoal,
} from "./predicate_types";
import type { LengthRatioRelation } from "./relations";
import {
    addCongruentTriangles,
    addEqualAngles,
    addEqualAreas,
    addEqualLengths,
    addParallelLines,
    addPerpendicularPairs,
    addSimilarTriangles,
    areEqualCircleArcs,
    isEqualArea,
    isEqualLength,
    isParallel,
    isPerpendicular,
} from "./relations";
import { AbstractLine, LineByPoints, Point, Polygon, Shape, Triangle } from "./shape";

/**
 * @brief 図形が抽出オプションの可視性・除外ID条件を満たすか判定する。
 * @param shape 判定対象の図形。
 * @param options 抽出オプション。
 * @return 対象に含める場合はtrue。
 */
function isShapeEligible(shape: Shape, options?: PredicateExtractOptions): boolean {
    if (options?.visibleOnly === true && !shape.visible) {
        return false;
    }
    if (options?.excludeShapeIds !== undefined && options.excludeShapeIds.has(shape.id)) {
        return false;
    }
    return true;
}

/**
 * @brief 図形ID一覧が主張フィルタ条件（anyまたはall）を満たすか判定する。
 * @param ids 判定対象の図形ID一覧。
 * @param options 抽出オプション。
 * @return 条件を満たせばtrue。
 */
function matchesConclusionFilter(ids: string[], options?: PredicateExtractOptions): boolean {
    const conclusionSet = options?.conclusionShapeIds;
    if (conclusionSet === undefined || conclusionSet.size === 0) {
        return true;
    }
    if (ids.length === 0) {
        return false;
    }
    if (options?.conclusionMatchMode === "any") {
        return ids.some(
            /**
             * @brief IDが主張集合に含まれるか調べる。
             * @param id 対象ID。
             * @return 含まれればtrue。
             */
            id => {
                return conclusionSet.has(id);
            }
        );
    }
    return ids.every(
        /**
         * @brief IDが主張集合に含まれるか調べる。
         * @param id 対象ID。
         * @return 含まれればtrue。
         */
        id => {
            return conclusionSet.has(id);
        }
    );
}

/**
 * @brief 適用を行わなかった場合の空の適用結果を返す。
 * @return 未適用を表す結果オブジェクト。
 */
function emptyApplyResult(): PredicateApplyResult {
    return {
        applied: false,
        createdShapes: [],
        affectedShapes: [],
    };
}

/**
 * @brief 2つの比例式が左右入替・乗算同値を含めて一致するか判定する。
 * @param env 作図環境。
 * @param targetLeftNum 目標の左辺分子。
 * @param targetLeftDen 目標の左辺分母。
 * @param targetRightNum 目標の右辺分子。
 * @param targetRightDen 目標の右辺分母。
 * @param rel 環境に登録されている比例関係。
 * @return 同値な比例式であればtrue。
 */
export function matchesLengthRatioLogical(
    env: Env,
    targetLeftNum: readonly LengthSymbol[],
    targetLeftDen: readonly LengthSymbol[],
    targetRightNum: readonly LengthSymbol[],
    targetRightDen: readonly LengthSymbol[],
    rel: LengthRatioRelation
): boolean {
    const eq = (x: LengthSymbol, y: LengthSymbol): boolean => {
        return lengthsEquivalentLogical(env, x, y);
    };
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
 * @return 対応する関係が存在すればtrue。
 */
function matchesTrianglePairLogical(
    triA: readonly Point[],
    triB: readonly Point[],
    groups: Iterable<Iterable<Triangle>>
): boolean {
    if (triA.length !== 3 || triB.length !== 3) {
        return false;
    }

    const pairMatches = (
        t1: Triangle,
        t2: Triangle,
        expected1: readonly Point[],
        expected2: readonly Point[]
    ): boolean => {
        const perm: number[] = [];
        for (let i = 0; i < 3; i++) {
            const idx = t1.points.findIndex(
                /**
                 * @brief 頂点IDの一致を調べる。
                 * @param p 候補頂点。
                 * @return 一致すればtrue。
                 */
                p => {
                    return p.id === expected1[i].id;
                }
            );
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
 * @brief 1. 等角述語コーデック。
 */
export const equalAngleCodec: GeometricPredicateCodec<
    EqualAngleFact,
    Extract<TheoremGoal, { readonly kind: "equal_angle" }>
> = {
    kind: "equal_angle",
    capabilities: { hypothesis: true, apply: true, goal: true, discovery: true },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): EqualAngleFact[] {
        const result: EqualAngleFact[] = [];
        const seen = new Set<string>();
        const pairs = index.env.relations.angleEquivStore.enumerateSameSidePairs(
            /**
             * @brief 角が抽出対象かを判定する。
             * @param a 対象の角。
             * @return 対象ならtrue。
             */
            a => {
                return isShapeEligible(a, options);
            }
        );
        for (const [angleA, angleB] of pairs) {
            if (!matchesConclusionFilter([angleA.id, angleB.id], options)) {
                continue;
            }
            const key = unorderedPairKey(angleA.id, angleB.id);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            result.push({ kind: "equal_angle", angleA, angleB });
        }
        return result;
    },

    factKey(fact: EqualAngleFact): string {
        return unorderedPairKey(fact.angleA.id, fact.angleB.id);
    },

    mapFact(factA: EqualAngleFact, mapper: TheoremEntityMapperLike): EqualAngleFact | undefined {
        const angleA = mapper.mapAngle(factA.angleA);
        const angleB = mapper.mapAngle(factA.angleB);
        if (angleA === undefined || angleB === undefined) {
            return undefined;
        }
        return { kind: "equal_angle", angleA, angleB };
    },

    verifyLogical(env: Env, fact: EqualAngleFact): boolean {
        return anglesEquivalentLogical(env, fact.angleA, fact.angleB);
    },

    applyToEnv(envB: Env, factB: EqualAngleFact): PredicateApplyResult {
        if (factB.angleA === factB.angleB) {
            return emptyApplyResult();
        }
        const constraint = new AngleEqualityConstraint(envB, { shapes: [factB.angleA, factB.angleB] });
        factB.angleA.color = provedColor;
        factB.angleB.color = provedColor;
        constraint.setRelations();
        addEqualAngles(envB, factB.angleA, factB.angleB);
        return {
            applied: true,
            createdShapes: [constraint],
            affectedShapes: [factB.angleA, factB.angleB],
        };
    },

    toGoal(_index: EnvEntityIndex, fact: EqualAngleFact): Extract<TheoremGoal, { readonly kind: "equal_angle" }> {
        return {
            kind: "equal_angle",
            angleA: makeAngleRef(fact.angleA),
            angleB: makeAngleRef(fact.angleB),
        };
    },

    evaluateGoal(index: EnvEntityIndex, goal: Extract<TheoremGoal, { readonly kind: "equal_angle" }>): boolean {
        const a1 = resolveAngleRef(index, goal.angleA);
        const a2 = resolveAngleRef(index, goal.angleB);
        if (a1 === undefined || a2 === undefined) {
            return false;
        }
        return anglesEquivalentLogical(index.env, a1, a2);
    },
};

/**
 * @brief 2. 直角述語コーデック。
 */
export const rightAngleCodec: GeometricPredicateCodec<
    RightAngleFact,
    Extract<TheoremGoal, { readonly kind: "right_angle" }>
> = {
    kind: "right_angle",
    capabilities: { hypothesis: true, apply: false, goal: true, discovery: true },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): RightAngleFact[] {
        const result: RightAngleFact[] = [];
        const seen = new Set<string>();
        const isHypothesisSnapshot = options?.excludeShapeIds !== undefined || options?.visibleOnly === true;
        for (const angle of index.angles) {
            if (!isShapeEligible(angle, options)) {
                continue;
            }
            if (!matchesConclusionFilter([angle.id], options)) {
                continue;
            }
            const isRight = isHypothesisSnapshot
                ? (angle.isRightAngle() || index.env.relations.rightAngles.has(angle))
                : isAngleRightLogical(index.env, angle);
            if (!isRight || seen.has(angle.id)) {
                continue;
            }
            seen.add(angle.id);
            result.push({
                kind: "right_angle",
                angle,
                lineA: angle.lineA,
                lineB: angle.lineB,
            });
        }
        return result;
    },

    factKey(fact: RightAngleFact): string {
        if (fact.angle !== undefined) {
            return fact.angle.id;
        }
        return unorderedPairKey(fact.lineA.id, fact.lineB.id);
    },

    mapFact(factA: RightAngleFact, mapper: TheoremEntityMapperLike): RightAngleFact | undefined {
        const mappedAngle = factA.angle !== undefined ? mapper.mapAngle(factA.angle) : undefined;
        if (mappedAngle !== undefined) {
            return {
                kind: "right_angle",
                angle: mappedAngle,
                lineA: mappedAngle.lineA,
                lineB: mappedAngle.lineB,
            };
        }
        const lineA = mapper.mapLine(factA.lineA);
        const lineB = mapper.mapLine(factA.lineB);
        if (lineA === undefined || lineB === undefined) {
            return undefined;
        }
        return {
            kind: "right_angle",
            lineA,
            lineB,
        };
    },

    verifyLogical(env: Env, fact: RightAngleFact): boolean {
        if (fact.angle !== undefined) {
            return isAngleRightLogical(env, fact.angle);
        }
        return isPerpendicular(env, fact.lineA, fact.lineB);
    },

    toGoal(index: EnvEntityIndex, fact: RightAngleFact): Extract<TheoremGoal, { readonly kind: "right_angle" }> {
        const angle = fact.angle!;
        return {
            kind: "right_angle",
            angle: makeAngleRef(angle),
            lineA: makeLineRef(index.env, fact.lineA),
            lineB: makeLineRef(index.env, fact.lineB),
        };
    },

    evaluateGoal(index: EnvEntityIndex, goal: Extract<TheoremGoal, { readonly kind: "right_angle" }>): boolean {
        const angle = resolveAngleRef(index, goal.angle);
        if (angle !== undefined) {
            return isAngleRightLogical(index.env, angle);
        }
        const l1 = resolveLineRef(index, goal.lineA);
        const l2 = resolveLineRef(index, goal.lineB);
        if (l1 === undefined || l2 === undefined) {
            return false;
        }
        return isPerpendicular(index.env, l1, l2);
    },
};

/**
 * @brief 3. 等長述語コーデック。
 */
export const equalLengthCodec: GeometricPredicateCodec<
    EqualLengthFact,
    Extract<TheoremGoal, { readonly kind: "equal_length" }>
> = {
    kind: "equal_length",
    capabilities: { hypothesis: true, apply: true, goal: true, discovery: true },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): EqualLengthFact[] {
        const result: EqualLengthFact[] = [];
        const seen = new Set<string>();
        const pairs = index.env.relations.equalLengthStore.enumeratePairs(
            /**
             * @brief 寸法記号が抽出対象かを判定する。
             * @param sym 対象の寸法記号。
             * @return 対象ならtrue。
             */
            sym => {
                return isShapeEligible(sym, options);
            }
        );
        for (const [lengthA, lengthB] of pairs) {
            if (!matchesConclusionFilter([lengthA.id, lengthB.id], options)) {
                continue;
            }
            const key = unorderedPairKey(lengthA.id, lengthB.id);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            result.push({ kind: "equal_length", lengthA, lengthB });
        }
        return result;
    },

    factKey(fact: EqualLengthFact): string {
        return unorderedPairKey(fact.lengthA.id, fact.lengthB.id);
    },

    mapFact(factA: EqualLengthFact, mapper: TheoremEntityMapperLike): EqualLengthFact | undefined {
        const lengthA = mapper.mapLengthSymbol(factA.lengthA);
        const lengthB = mapper.mapLengthSymbol(factA.lengthB);
        if (lengthA === undefined || lengthB === undefined) {
            return undefined;
        }
        return { kind: "equal_length", lengthA, lengthB };
    },

    verifyLogical(env: Env, fact: EqualLengthFact): boolean {
        return isEqualLength(env, fact.lengthA, fact.lengthB);
    },

    applyToEnv(envB: Env, factB: EqualLengthFact): PredicateApplyResult {
        if (factB.lengthA === factB.lengthB) {
            return emptyApplyResult();
        }
        const constraint = new LengthEqualityConstraint(envB, {
            lengthSymbolA: factB.lengthA,
            lengthSymbolB: factB.lengthB,
        });
        factB.lengthA.color = provedColor;
        factB.lengthB.color = provedColor;
        constraint.setRelations();
        addEqualLengths(envB, factB.lengthA, factB.lengthB);
        return {
            applied: true,
            createdShapes: [constraint],
            affectedShapes: [factB.lengthA, factB.lengthB],
        };
    },

    toGoal(_index: EnvEntityIndex, fact: EqualLengthFact): Extract<TheoremGoal, { readonly kind: "equal_length" }> {
        return {
            kind: "equal_length",
            lengthA: makeLengthRef(fact.lengthA),
            lengthB: makeLengthRef(fact.lengthB),
        };
    },

    evaluateGoal(index: EnvEntityIndex, goal: Extract<TheoremGoal, { readonly kind: "equal_length" }>): boolean {
        const s1 = resolveLengthRef(index, goal.lengthA);
        const s2 = resolveLengthRef(index, goal.lengthB);
        if (s1 === undefined || s2 === undefined) {
            return false;
        }
        return isEqualLength(index.env, s1, s2);
    },
};

/**
 * @brief 4. 平行述語コーデック。
 */
export const parallelCodec: GeometricPredicateCodec<
    ParallelFact,
    Extract<TheoremGoal, { readonly kind: "parallel" }>
> = {
    kind: "parallel",
    capabilities: { hypothesis: true, apply: true, goal: true, discovery: true },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): ParallelFact[] {
        const result: ParallelFact[] = [];
        const seen = new Set<string>();
        const pairs = index.env.relations.parallelPerpStore.enumerateSameSidePairs(
            /**
             * @brief 直線が抽出対象かを判定する。
             * @param line 対象の直線。
             * @return 対象ならtrue。
             */
            line => {
                return isShapeEligible(line, options);
            }
        );
        for (const [lineA, lineB] of pairs) {
            if (!matchesConclusionFilter([lineA.id, lineB.id], options)) {
                continue;
            }
            const key = unorderedPairKey(lineA.id, lineB.id);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            result.push({ kind: "parallel", lineA, lineB });
        }
        return result;
    },

    factKey(fact: ParallelFact): string {
        return unorderedPairKey(fact.lineA.id, fact.lineB.id);
    },

    mapFact(factA: ParallelFact, mapper: TheoremEntityMapperLike): ParallelFact | undefined {
        const lineA = mapper.mapLine(factA.lineA);
        const lineB = mapper.mapLine(factA.lineB);
        if (lineA === undefined || lineB === undefined) {
            return undefined;
        }
        return { kind: "parallel", lineA, lineB };
    },

    verifyLogical(env: Env, fact: ParallelFact): boolean {
        return isParallel(env, fact.lineA, fact.lineB);
    },

    applyToEnv(envB: Env, factB: ParallelFact): PredicateApplyResult {
        if (factB.lineA === factB.lineB) {
            return emptyApplyResult();
        }
        const [first, second] = factB.lineA.order < factB.lineB.order
            ? [factB.lineA, factB.lineB]
            : [factB.lineB, factB.lineA];
        const createdShapes: Shape[] = [];
        if (second instanceof LineByPoints) {
            const constraint = new ParallelConstraint(envB, { lineA: first, lineB: second });
            constraint.setRelations();
            createdShapes.push(constraint);
        }
        else {
            addParallelLines(envB, first, second);
        }
        first.color = provedColor;
        second.color = provedColor;
        return {
            applied: true,
            createdShapes,
            affectedShapes: [first, second],
        };
    },

    toGoal(index: EnvEntityIndex, fact: ParallelFact): Extract<TheoremGoal, { readonly kind: "parallel" }> {
        return {
            kind: "parallel",
            lineA: makeLineRef(index.env, fact.lineA),
            lineB: makeLineRef(index.env, fact.lineB),
        };
    },

    evaluateGoal(index: EnvEntityIndex, goal: Extract<TheoremGoal, { readonly kind: "parallel" }>): boolean {
        const l1 = resolveLineRef(index, goal.lineA);
        const l2 = resolveLineRef(index, goal.lineB);
        if (l1 === undefined || l2 === undefined) {
            return false;
        }
        return isParallel(index.env, l1, l2);
    },
};

/**
 * @brief 5. 垂直述語コーデック。
 */
export const perpendicularCodec: GeometricPredicateCodec<
    PerpendicularFact,
    Extract<TheoremGoal, { readonly kind: "perpendicular" }>
> = {
    kind: "perpendicular",
    capabilities: { hypothesis: true, apply: true, goal: true, discovery: true },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): PerpendicularFact[] {
        const result: PerpendicularFact[] = [];
        const seen = new Set<string>();
        const pairs = index.env.relations.parallelPerpStore.enumerateOppositeSidePairs(
            /**
             * @brief 直線が抽出対象かを判定する。
             * @param line 対象の直線。
             * @return 対象ならtrue。
             */
            line => {
                return isShapeEligible(line, options);
            }
        );
        for (const [lineA, lineB] of pairs) {
            if (!matchesConclusionFilter([lineA.id, lineB.id], options)) {
                continue;
            }
            const key = unorderedPairKey(lineA.id, lineB.id);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            result.push({ kind: "perpendicular", lineA, lineB });
        }
        return result;
    },

    factKey(fact: PerpendicularFact): string {
        return unorderedPairKey(fact.lineA.id, fact.lineB.id);
    },

    mapFact(factA: PerpendicularFact, mapper: TheoremEntityMapperLike): PerpendicularFact | undefined {
        const lineA = mapper.mapLine(factA.lineA);
        const lineB = mapper.mapLine(factA.lineB);
        if (lineA === undefined || lineB === undefined) {
            return undefined;
        }
        return { kind: "perpendicular", lineA, lineB };
    },

    verifyLogical(env: Env, fact: PerpendicularFact): boolean {
        return isPerpendicular(env, fact.lineA, fact.lineB);
    },

    applyToEnv(envB: Env, factB: PerpendicularFact): PredicateApplyResult {
        if (factB.lineA === factB.lineB) {
            return emptyApplyResult();
        }
        const [first, second] = factB.lineA.order < factB.lineB.order
            ? [factB.lineA, factB.lineB]
            : [factB.lineB, factB.lineA];
        const createdShapes: Shape[] = [];
        if (second instanceof LineByPoints) {
            const constraint = new PerpendicularConstraint(envB, { lineA: first, lineB: second });
            constraint.setRelations();
            createdShapes.push(constraint);
        }
        else {
            addPerpendicularPairs(envB, first, second);
        }
        first.color = provedColor;
        second.color = provedColor;
        return {
            applied: true,
            createdShapes,
            affectedShapes: [first, second],
        };
    },

    toGoal(index: EnvEntityIndex, fact: PerpendicularFact): Extract<TheoremGoal, { readonly kind: "perpendicular" }> {
        return {
            kind: "perpendicular",
            lineA: makeLineRef(index.env, fact.lineA),
            lineB: makeLineRef(index.env, fact.lineB),
        };
    },

    evaluateGoal(index: EnvEntityIndex, goal: Extract<TheoremGoal, { readonly kind: "perpendicular" }>): boolean {
        const l1 = resolveLineRef(index, goal.lineA);
        const l2 = resolveLineRef(index, goal.lineB);
        if (l1 === undefined || l2 === undefined) {
            return false;
        }
        return isPerpendicular(index.env, l1, l2);
    },
};

/**
 * @brief 6. 等積述語コーデック。
 */
export const equalAreaCodec: GeometricPredicateCodec<
    EqualAreaFact,
    Extract<TheoremGoal, { readonly kind: "equal_area" }>
> = {
    kind: "equal_area",
    capabilities: { hypothesis: true, apply: true, goal: true, discovery: false },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): EqualAreaFact[] {
        const result: EqualAreaFact[] = [];
        const seen = new Set<string>();
        const pairs = index.env.relations.equalAreaStore.enumeratePairs(
            /**
             * @brief 多角形が抽出対象かを判定する。
             * @param poly 対象の多角形。
             * @return 対象ならtrue。
             */
            poly => {
                return isShapeEligible(poly, options);
            }
        );
        for (const [polyA, polyB] of pairs) {
            if (!matchesConclusionFilter([polyA.id, polyB.id], options)) {
                continue;
            }
            const key = unorderedPairKey(polyA.id, polyB.id);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            result.push({ kind: "equal_area", polyA, polyB });
        }
        return result;
    },

    factKey(fact: EqualAreaFact): string {
        return unorderedPairKey(fact.polyA.id, fact.polyB.id);
    },

    mapFact(factA: EqualAreaFact, mapper: TheoremEntityMapperLike): EqualAreaFact | undefined {
        const polyA = mapper.mapPolygon(factA.polyA);
        const polyB = mapper.mapPolygon(factA.polyB);
        if (polyA === undefined || polyB === undefined) {
            return undefined;
        }
        return { kind: "equal_area", polyA, polyB };
    },

    verifyLogical(env: Env, fact: EqualAreaFact): boolean {
        return isEqualArea(env, fact.polyA, fact.polyB);
    },

    applyToEnv(envB: Env, factB: EqualAreaFact): PredicateApplyResult {
        if (factB.polyA === factB.polyB) {
            return emptyApplyResult();
        }
        addEqualAreas(envB, factB.polyA, factB.polyB);
        Polygon__setEqualAreaMarks(envB, [factB.polyA, factB.polyB]);
        factB.polyA.color = provedColor;
        factB.polyB.color = provedColor;
        return {
            applied: true,
            createdShapes: [],
            affectedShapes: [factB.polyA, factB.polyB],
        };
    },

    toGoal(_index: EnvEntityIndex, fact: EqualAreaFact): Extract<TheoremGoal, { readonly kind: "equal_area" }> {
        return {
            kind: "equal_area",
            polyA: makePolygonRef(fact.polyA),
            polyB: makePolygonRef(fact.polyB),
        };
    },

    evaluateGoal(index: EnvEntityIndex, goal: Extract<TheoremGoal, { readonly kind: "equal_area" }>): boolean {
        const p1 = resolvePolygonRef(index, goal.polyA);
        const p2 = resolvePolygonRef(index, goal.polyB);
        if (p1 === undefined || p2 === undefined) {
            return false;
        }
        return isEqualArea(index.env, p1, p2);
    },
};

/**
 * @brief 7. 等半径円・円弧述語コーデック。
 */
export const equalCircleArcCodec: GeometricPredicateCodec<EqualCircleArcFact, never> = {
    kind: "equal_circle_arc",
    capabilities: { hypothesis: true, apply: false, goal: false, discovery: false },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): EqualCircleArcFact[] {
        const result: EqualCircleArcFact[] = [];
        const seen = new Set<string>();
        const pairs = index.env.relations.equalCircleArcStore.enumeratePairs(
            /**
             * @brief 円・円弧が抽出対象かを判定する。
             * @param c 対象の円・円弧。
             * @return 対象ならtrue。
             */
            c => {
                return isShapeEligible(c, options);
            }
        );
        for (const [circleA, circleB] of pairs) {
            if (!matchesConclusionFilter([circleA.id, circleB.id], options)) {
                continue;
            }
            const key = unorderedPairKey(circleA.id, circleB.id);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            result.push({ kind: "equal_circle_arc", circleA, circleB });
        }
        return result;
    },

    factKey(fact: EqualCircleArcFact): string {
        return unorderedPairKey(fact.circleA.id, fact.circleB.id);
    },

    mapFact(factA: EqualCircleArcFact, mapper: TheoremEntityMapperLike): EqualCircleArcFact | undefined {
        const circleA = mapper.mapCircleArc(factA.circleA);
        const circleB = mapper.mapCircleArc(factA.circleB);
        if (circleA === undefined || circleB === undefined) {
            return undefined;
        }
        return { kind: "equal_circle_arc", circleA, circleB };
    },

    verifyLogical(env: Env, fact: EqualCircleArcFact): boolean {
        return areEqualCircleArcs(env, fact.circleA, fact.circleB);
    },
};

/**
 * @brief 8. 共円（円周上点）述語コーデック。
 */
export const pointOnCircleCodec: GeometricPredicateCodec<PointOnCircleFact, never> = {
    kind: "point_on_circle",
    capabilities: { hypothesis: true, apply: false, goal: false, discovery: false },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): PointOnCircleFact[] {
        const result: PointOnCircleFact[] = [];
        for (const circle of index.circles) {
            if (!isShapeEligible(circle, options)) {
                continue;
            }
            for (const point of index.points) {
                if (point === circle.center || !isShapeEligible(point, options)) {
                    continue;
                }
                if (circle.includesPoint(point)) {
                    result.push({ kind: "point_on_circle", circle, point });
                }
            }
        }
        return result;
    },

    factKey(fact: PointOnCircleFact): string {
        return `${fact.circle.id}:${fact.point.id}`;
    },

    mapFact(factA: PointOnCircleFact, mapper: TheoremEntityMapperLike): PointOnCircleFact | undefined {
        const circle = mapper.mapCircleArc(factA.circle);
        const point = mapper.mapPoint(factA.point);
        if (circle === undefined || point === undefined) {
            return undefined;
        }
        return { kind: "point_on_circle", circle, point };
    },

    verifyLogical(_env: Env, fact: PointOnCircleFact): boolean {
        return fact.circle.includesPoint(fact.point);
    },
};

/**
 * @brief 9. 角の和述語コーデック。
 */
export const angleSumCodec: GeometricPredicateCodec<
    AngleSumFact,
    Extract<TheoremGoal, { readonly kind: "angle_sum" }>
> = {
    kind: "angle_sum",
    capabilities: { hypothesis: false, apply: true, goal: true, discovery: false },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): AngleSumFact[] {
        const conclusionSet = options?.conclusionShapeIds;
        const hasAllConclusionFilter = conclusionSet !== undefined
            && conclusionSet.size > 0
            && options?.conclusionMatchMode === "all";

        const mapAngleToConclusion = (ang: Angle): Angle | undefined => {
            if (!hasAllConclusionFilter || conclusionSet!.has(ang.id)) {
                return ang;
            }
            for (const cand of index.angles) {
                if (conclusionSet!.has(cand.id) && anglesEquivalentLogical(index.env, ang, cand)) {
                    return cand;
                }
            }
            return undefined;
        };

        const result: AngleSumFact[] = [];
        const seen = new Set<string>();
        for (const rel of index.env.relations.angleSums) {
            const mappedTerms: Angle[] = [];
            let allMapped = true;
            for (const a of rel.terms) {
                const ma = mapAngleToConclusion(a);
                if (ma === undefined) {
                    allMapped = false;
                    break;
                }
                mappedTerms.push(ma);
            }
            if (!allMapped || mappedTerms.length === 0) {
                continue;
            }
            let mappedTotal: Angle | undefined;
            if (rel.total !== undefined) {
                mappedTotal = mapAngleToConclusion(rel.total);
                if (mappedTotal === undefined) {
                    continue;
                }
            }
            const fact: AngleSumFact = mappedTotal !== undefined
                ? { kind: "angle_sum", sumKind: rel.kind, terms: mappedTerms, total: mappedTotal }
                : { kind: "angle_sum", sumKind: rel.kind, terms: mappedTerms };
            const key = angleSumCodec.factKey(fact);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            result.push(fact);
        }
        return result;
    },

    factKey(fact: AngleSumFact): string {
        const termKey = fact.terms.map(
            /**
             * @brief 角IDを抽出する。
             * @param a 対象の角。
             * @return 角ID。
             */
            a => {
                return a.id;
            }
        ).sort().join(",");
        return `${fact.sumKind}:${termKey}:${fact.total?.id ?? ""}`;
    },

    mapFact(
        factA: AngleSumFact,
        mapper: TheoremEntityMapperLike,
        conclusionSet?: ReadonlySet<string>
    ): AngleSumFact | undefined {
        const filterByConclusion = conclusionSet !== undefined && conclusionSet.size > 0;
        const mappedTerms: Angle[] = [];
        let allConclusion = true;
        for (const t of factA.terms) {
            const resolved = mapper.mapAngleViaEquality(t, conclusionSet);
            if (resolved === undefined) {
                return undefined;
            }
            if (!resolved.touchesConclusion) {
                allConclusion = false;
            }
            mappedTerms.push(resolved.mapped);
        }
        if (mappedTerms.length === 0) {
            return undefined;
        }
        let mappedTotal: Angle | undefined;
        if (factA.total !== undefined) {
            const resolvedTotal = mapper.mapAngleViaEquality(factA.total, conclusionSet);
            if (resolvedTotal === undefined) {
                return undefined;
            }
            if (!resolvedTotal.touchesConclusion) {
                allConclusion = false;
            }
            mappedTotal = resolvedTotal.mapped;
        }
        if (filterByConclusion && !allConclusion) {
            return undefined;
        }
        return mappedTotal !== undefined
            ? { kind: "angle_sum", sumKind: factA.sumKind, terms: mappedTerms, total: mappedTotal }
            : { kind: "angle_sum", sumKind: factA.sumKind, terms: mappedTerms };
    },

    verifyLogical(env: Env, fact: AngleSumFact): boolean {
        const eq = (x: Angle, y: Angle): boolean => {
            return anglesEquivalentLogical(env, x, y);
        };
        for (const rel of env.relations.angleSums) {
            if (rel.kind !== fact.sumKind) {
                continue;
            }
            if (!multisetEquals(fact.terms, rel.terms, eq)) {
                continue;
            }
            if (fact.sumKind === "equal") {
                if (fact.total !== undefined && rel.total !== undefined && eq(fact.total, rel.total)) {
                    return true;
                }
            }
            else {
                return true;
            }
        }
        return false;
    },

    applyToEnv(envB: Env, factB: AngleSumFact): PredicateApplyResult {
        const eqKind = factB.sumKind === "pi"
            ? PseudoEquationKind.angle_sum_pi
            : (factB.sumKind === "right"
                ? PseudoEquationKind.angle_sum_right
                : (factB.sumKind === "two_pi"
                    ? PseudoEquationKind.angle_sum_2pi
                    : PseudoEquationKind.angle_sum_equal));
        const eqShapes: MathEntity[] = factB.total !== undefined
            ? [...factB.terms, factB.total]
            : factB.terms.slice();
        const pseudoEq = new PseudoEquation(envB, {
            kind: eqKind,
            terms: factB.terms,
            total: factB.total,
            shapes: eqShapes,
        });
        if (hasEquivalentPseudoEquation(envB, pseudoEq)) {
            return emptyApplyResult();
        }
        pseudoEq.setRelations();
        const affectedShapes: MathEntity[] = [];
        for (const mt of factB.terms) {
            mt.color = provedColor;
            affectedShapes.push(mt);
        }
        if (factB.total !== undefined) {
            factB.total.color = provedColor;
            affectedShapes.push(factB.total);
        }
        return {
            applied: true,
            createdShapes: [pseudoEq],
            affectedShapes,
        };
    },

    toGoal(_index: EnvEntityIndex, fact: AngleSumFact): Extract<TheoremGoal, { readonly kind: "angle_sum" }> {
        const terms = fact.terms.map(makeAngleRef);
        if (fact.total !== undefined) {
            return {
                kind: "angle_sum",
                sumKind: fact.sumKind,
                terms,
                total: makeAngleRef(fact.total),
            };
        }
        return {
            kind: "angle_sum",
            sumKind: fact.sumKind,
            terms,
        };
    },

    evaluateGoal(index: EnvEntityIndex, goal: Extract<TheoremGoal, { readonly kind: "angle_sum" }>): boolean {
        const terms = goal.terms.map(
            /**
             * @brief 各角参照を解決する。
             * @param r 角の参照情報。
             * @return 解決された角。
             */
            r => {
                return resolveAngleRef(index, r);
            }
        );
        const hasTotal = goal.total !== undefined && goal.total !== null;
        const total = hasTotal ? resolveAngleRef(index, goal.total!) : undefined;
        if (!terms.every(x => x !== undefined) || (hasTotal && total === undefined)) {
            return false;
        }
        const fact: AngleSumFact = total !== undefined
            ? { kind: "angle_sum", sumKind: goal.sumKind, terms: terms as Angle[], total }
            : { kind: "angle_sum", sumKind: goal.sumKind, terms: terms as Angle[] };
        return angleSumCodec.verifyLogical(index.env, fact);
    },
};

/**
 * @brief 10. 長さの和述語コーデック。
 */
export const lengthSumCodec: GeometricPredicateCodec<
    LengthSumFact,
    Extract<TheoremGoal, { readonly kind: "length_sum" }>
> = {
    kind: "length_sum",
    capabilities: { hypothesis: false, apply: false, goal: true, discovery: false },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): LengthSumFact[] {
        const result: LengthSumFact[] = [];
        const seen = new Set<string>();
        for (const rel of index.env.relations.lengthSums) {
            const ids = [...rel.terms.map(s => s.id), rel.total.id];
            if (!matchesConclusionFilter(ids, options)) {
                continue;
            }
            const fact: LengthSumFact = {
                kind: "length_sum",
                terms: rel.terms.slice(),
                total: rel.total,
            };
            const key = lengthSumCodec.factKey(fact);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            result.push(fact);
        }
        return result;
    },

    factKey(fact: LengthSumFact): string {
        return `${fact.terms.map(s => s.id).sort().join(",")}=${fact.total.id}`;
    },

    verifyLogical(env: Env, fact: LengthSumFact): boolean {
        const eq = (x: LengthSymbol, y: LengthSymbol): boolean => {
            return lengthsEquivalentLogical(env, x, y);
        };
        for (const rel of env.relations.lengthSums) {
            if (eq(fact.total, rel.total) && multisetEquals(fact.terms, rel.terms, eq)) {
                return true;
            }
        }
        return false;
    },

    toGoal(_index: EnvEntityIndex, fact: LengthSumFact): Extract<TheoremGoal, { readonly kind: "length_sum" }> {
        return {
            kind: "length_sum",
            terms: fact.terms.map(makeLengthRef),
            total: makeLengthRef(fact.total),
        };
    },

    evaluateGoal(index: EnvEntityIndex, goal: Extract<TheoremGoal, { readonly kind: "length_sum" }>): boolean {
        const terms = goal.terms.map(
            /**
             * @brief 各寸法記号参照を解決する。
             * @param r 寸法記号参照。
             * @return 解決された寸法記号。
             */
            r => {
                return resolveLengthRef(index, r);
            }
        );
        const total = resolveLengthRef(index, goal.total);
        if (!terms.every(x => x !== undefined) || total === undefined) {
            return false;
        }
        return lengthSumCodec.verifyLogical(index.env, {
            kind: "length_sum",
            terms: terms as LengthSymbol[],
            total,
        });
    },
};

/**
 * @brief 11. 面積の和述語コーデック。
 */
export const areaSumCodec: GeometricPredicateCodec<
    AreaSumFact,
    Extract<TheoremGoal, { readonly kind: "area_sum" }>
> = {
    kind: "area_sum",
    capabilities: { hypothesis: false, apply: true, goal: true, discovery: false },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): AreaSumFact[] {
        const result: AreaSumFact[] = [];
        const seen = new Set<string>();
        for (const rel of index.env.relations.areaSums) {
            const ids = [...rel.terms.map(p => p.id), rel.total.id];
            if (!matchesConclusionFilter(ids, options)) {
                continue;
            }
            const fact: AreaSumFact = {
                kind: "area_sum",
                terms: rel.terms.slice(),
                total: rel.total,
            };
            const key = areaSumCodec.factKey(fact);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            result.push(fact);
        }
        return result;
    },

    factKey(fact: AreaSumFact): string {
        return `${fact.terms.map(p => p.id).sort().join(",")}=${fact.total.id}`;
    },

    mapFact(factA: AreaSumFact, mapper: TheoremEntityMapperLike): AreaSumFact | undefined {
        const mappedTerms: Polygon[] = [];
        for (const p of factA.terms) {
            const mp = mapper.mapPolygon(p);
            if (mp === undefined) {
                return undefined;
            }
            mappedTerms.push(mp);
        }
        const mappedTotal = mapper.mapPolygon(factA.total);
        if (mappedTerms.length === 0 || mappedTotal === undefined) {
            return undefined;
        }
        return {
            kind: "area_sum",
            terms: mappedTerms,
            total: mappedTotal,
        };
    },

    verifyLogical(env: Env, fact: AreaSumFact): boolean {
        const eq = (x: Polygon, y: Polygon): boolean => {
            return areasEquivalentLogical(env, x, y);
        };
        for (const rel of env.relations.areaSums) {
            if (eq(fact.total, rel.total) && multisetEquals(fact.terms, rel.terms, eq)) {
                return true;
            }
        }
        return false;
    },

    applyToEnv(envB: Env, factB: AreaSumFact): PredicateApplyResult {
        const allShapes: MathEntity[] = [...factB.terms, factB.total];
        const pseudoEq = new PseudoEquation(envB, {
            kind: PseudoEquationKind.area_sum_equal,
            areaTerms: factB.terms,
            areaTotal: factB.total,
            shapes: allShapes,
        });
        if (hasEquivalentPseudoEquation(envB, pseudoEq)) {
            return emptyApplyResult();
        }
        pseudoEq.setRelations();
        for (const p of factB.terms) {
            p.color = provedColor;
        }
        factB.total.color = provedColor;
        return {
            applied: true,
            createdShapes: [pseudoEq],
            affectedShapes: allShapes,
        };
    },

    toGoal(_index: EnvEntityIndex, fact: AreaSumFact): Extract<TheoremGoal, { readonly kind: "area_sum" }> {
        return {
            kind: "area_sum",
            terms: fact.terms.map(makePolygonRef),
            total: makePolygonRef(fact.total),
        };
    },

    evaluateGoal(index: EnvEntityIndex, goal: Extract<TheoremGoal, { readonly kind: "area_sum" }>): boolean {
        const terms = goal.terms.map(
            /**
             * @brief 各多角形参照を解決する。
             * @param r 多角形参照。
             * @return 解決された多角形。
             */
            r => {
                return resolvePolygonRef(index, r);
            }
        );
        const total = resolvePolygonRef(index, goal.total);
        if (!terms.every(x => x !== undefined) || total === undefined) {
            return false;
        }
        return areaSumCodec.verifyLogical(index.env, {
            kind: "area_sum",
            terms: terms as Polygon[],
            total,
        });
    },
};

/**
 * @brief 12. 比例式述語コーデック。
 */
export const lengthRatioCodec: GeometricPredicateCodec<
    LengthRatioFact,
    Extract<TheoremGoal, { readonly kind: "length_ratio" }>
> = {
    kind: "length_ratio",
    capabilities: { hypothesis: false, apply: true, goal: true, discovery: true },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): LengthRatioFact[] {
        const conclusionSet = options?.conclusionShapeIds;
        const hasAllConclusionFilter = conclusionSet !== undefined
            && conclusionSet.size > 0
            && options?.conclusionMatchMode === "all";

        const mapLengthToConclusion = (sym: LengthSymbol): LengthSymbol | undefined => {
            if (!hasAllConclusionFilter || conclusionSet!.has(sym.id)) {
                return sym;
            }
            for (const cand of index.lengthSymbols) {
                if (conclusionSet!.has(cand.id) && lengthsEquivalentLogical(index.env, sym, cand)) {
                    return cand;
                }
            }
            return undefined;
        };

        const mapList = (list: readonly LengthSymbol[]): LengthSymbol[] | undefined => {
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

        const result: LengthRatioFact[] = [];
        const seen = new Set<string>();
        for (const rel of index.env.relations.proportionalLengths) {
            const leftNum = mapList(rel.leftNum);
            const leftDen = mapList(rel.leftDen);
            const rightNum = mapList(rel.rightNum);
            const rightDen = mapList(rel.rightDen);
            if (leftNum === undefined || leftDen === undefined || rightNum === undefined || rightDen === undefined) {
                continue;
            }
            const fact: LengthRatioFact = {
                kind: "length_ratio",
                leftNum,
                leftDen,
                rightNum,
                rightDen,
            };
            const key = lengthRatioCodec.factKey(fact);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            result.push(fact);
        }
        return result;
    },

    factKey(fact: LengthRatioFact): string {
        const crossA = [...fact.leftNum, ...fact.rightDen].map(s => s.id).sort().join(",");
        const crossB = [...fact.rightNum, ...fact.leftDen].map(s => s.id).sort().join(",");
        return unorderedPairKey(crossA, crossB);
    },

    mapFact(
        factA: LengthRatioFact,
        mapper: TheoremEntityMapperLike,
        conclusionSet?: ReadonlySet<string>
    ): LengthRatioFact | undefined {
        const mapList = (list: readonly LengthSymbol[]): LengthSymbol[] | undefined => {
            const out: LengthSymbol[] = [];
            for (const s of list) {
                const ms = mapper.mapLengthSymbolViaEquality(s, conclusionSet);
                if (ms === undefined) {
                    return undefined;
                }
                out.push(ms);
            }
            return out;
        };
        const leftNum = mapList(factA.leftNum);
        const leftDen = mapList(factA.leftDen);
        const rightNum = mapList(factA.rightNum);
        const rightDen = mapList(factA.rightDen);
        if (leftNum === undefined || leftDen === undefined || rightNum === undefined || rightDen === undefined) {
            return undefined;
        }
        if (leftNum.length + leftDen.length + rightNum.length + rightDen.length === 0) {
            return undefined;
        }
        return {
            kind: "length_ratio",
            leftNum,
            leftDen,
            rightNum,
            rightDen,
        };
    },

    verifyLogical(env: Env, fact: LengthRatioFact): boolean {
        return env.relations.proportionalLengths.some(
            /**
             * @brief 比例式が同値一致するか判定する。
             * @param rel 登録済みの比例関係。
             * @return 一致すればtrue。
             */
            rel => {
                return matchesLengthRatioLogical(
                    env,
                    fact.leftNum,
                    fact.leftDen,
                    fact.rightNum,
                    fact.rightDen,
                    rel
                );
            }
        );
    },

    applyToEnv(envB: Env, factB: LengthRatioFact): PredicateApplyResult {
        const allMapped = [...factB.leftNum, ...factB.leftDen, ...factB.rightNum, ...factB.rightDen];
        const pseudoEq = new PseudoEquation(envB, {
            kind: PseudoEquationKind.length_ratio,
            ratioLeftNum: factB.leftNum,
            ratioLeftDen: factB.leftDen,
            ratioRightNum: factB.rightNum,
            ratioRightDen: factB.rightDen,
            shapes: allMapped,
        });
        if (hasEquivalentPseudoEquation(envB, pseudoEq)) {
            return emptyApplyResult();
        }
        pseudoEq.setRelations();
        for (const ms of allMapped) {
            ms.color = provedColor;
        }
        return {
            applied: true,
            createdShapes: [pseudoEq],
            affectedShapes: allMapped,
        };
    },

    toGoal(_index: EnvEntityIndex, fact: LengthRatioFact): Extract<TheoremGoal, { readonly kind: "length_ratio" }> {
        return {
            kind: "length_ratio",
            leftNum: fact.leftNum.map(makeLengthRef),
            leftDen: fact.leftDen.map(makeLengthRef),
            rightNum: fact.rightNum.map(makeLengthRef),
            rightDen: fact.rightDen.map(makeLengthRef),
        };
    },

    evaluateGoal(index: EnvEntityIndex, goal: Extract<TheoremGoal, { readonly kind: "length_ratio" }>): boolean {
        const ln = goal.leftNum.map(r => resolveLengthRef(index, r));
        const ld = goal.leftDen.map(r => resolveLengthRef(index, r));
        const rn = goal.rightNum.map(r => resolveLengthRef(index, r));
        const rd = goal.rightDen.map(r => resolveLengthRef(index, r));
        if (!ln.every(x => x !== undefined) || !ld.every(x => x !== undefined)
            || !rn.every(x => x !== undefined) || !rd.every(x => x !== undefined)) {
            return false;
        }
        return lengthRatioCodec.verifyLogical(index.env, {
            kind: "length_ratio",
            leftNum: ln as LengthSymbol[],
            leftDen: ld as LengthSymbol[],
            rightNum: rn as LengthSymbol[],
            rightDen: rd as LengthSymbol[],
        });
    },
};

/**
 * @brief 13. 三角形合同述語コーデック（Phase R2で直接主張型公理へ移行予定）。
 */
export const congruentTrianglesCodec: GeometricPredicateCodec<
    CongruentTrianglesFact,
    Extract<TheoremGoal, { readonly kind: "congruent_triangles" }>
> = {
    kind: "congruent_triangles",
    capabilities: { hypothesis: false, apply: true, goal: true, discovery: false },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): CongruentTrianglesFact[] {
        const result: CongruentTrianglesFact[] = [];
        for (const group of index.env.relations.congruentTriangles) {
            const tris = Array.from(group);
            for (let i = 0; i < tris.length; i++) {
                for (let j = i + 1; j < tris.length; j++) {
                    const triA = tris[i];
                    const triB = tris[j];
                    const ids = [...triA.points.map(p => p.id), ...triB.points.map(p => p.id)];
                    if (!matchesConclusionFilter(ids, options)) {
                        continue;
                    }
                    result.push({ kind: "congruent_triangles", triA, triB });
                }
            }
        }
        return result;
    },

    factKey(fact: CongruentTrianglesFact): string {
        const k1 = fact.triA.points.map(p => p.id).join("-");
        const k2 = fact.triB.points.map(p => p.id).join("-");
        return unorderedPairKey(k1, k2);
    },

    mapFact(factA: CongruentTrianglesFact, mapper: TheoremEntityMapperLike): CongruentTrianglesFact | undefined {
        const triA = mapper.mapTriangle(factA.triA);
        const triB = mapper.mapTriangle(factA.triB);
        if (triA === undefined || triB === undefined) {
            return undefined;
        }
        if (triA.points.every((p, idx) => p === triB.points[idx])) {
            return undefined;
        }
        return { kind: "congruent_triangles", triA, triB };
    },

    verifyLogical(env: Env, fact: CongruentTrianglesFact): boolean {
        return matchesTrianglePairLogical(fact.triA.points, fact.triB.points, env.relations.congruentTriangles);
    },

    applyToEnv(envB: Env, factB: CongruentTrianglesFact): PredicateApplyResult {
        addCongruentTriangles(envB, factB.triA, factB.triB);
        return {
            applied: true,
            createdShapes: [],
            affectedShapes: [...factB.triA.points, ...factB.triB.points],
        };
    },

    toGoal(
        _index: EnvEntityIndex,
        fact: CongruentTrianglesFact
    ): Extract<TheoremGoal, { readonly kind: "congruent_triangles" }> {
        return {
            kind: "congruent_triangles",
            triA: fact.triA.points.map(makePointRef),
            triB: fact.triB.points.map(makePointRef),
        };
    },

    evaluateGoal(
        index: EnvEntityIndex,
        goal: Extract<TheoremGoal, { readonly kind: "congruent_triangles" }>
    ): boolean {
        const triA = goal.triA.map(r => resolvePointRef(index, r));
        const triB = goal.triB.map(r => resolvePointRef(index, r));
        if (!triA.every(x => x !== undefined) || !triB.every(x => x !== undefined)) {
            return false;
        }
        return matchesTrianglePairLogical(triA as Point[], triB as Point[], index.env.relations.congruentTriangles);
    },
};

/**
 * @brief 14. 三角形相似述語コーデック（Phase R2で直接主張型公理へ移行予定）。
 */
export const similarTrianglesCodec: GeometricPredicateCodec<
    SimilarTrianglesFact,
    Extract<TheoremGoal, { readonly kind: "similar_triangles" }>
> = {
    kind: "similar_triangles",
    capabilities: { hypothesis: false, apply: true, goal: true, discovery: false },

    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): SimilarTrianglesFact[] {
        const result: SimilarTrianglesFact[] = [];
        for (const group of index.env.relations.similarTriangles) {
            const tris = Array.from(group);
            for (let i = 0; i < tris.length; i++) {
                for (let j = i + 1; j < tris.length; j++) {
                    const triA = tris[i];
                    const triB = tris[j];
                    const ids = [...triA.points.map(p => p.id), ...triB.points.map(p => p.id)];
                    if (!matchesConclusionFilter(ids, options)) {
                        continue;
                    }
                    result.push({ kind: "similar_triangles", triA, triB });
                }
            }
        }
        return result;
    },

    factKey(fact: SimilarTrianglesFact): string {
        const k1 = fact.triA.points.map(p => p.id).join("-");
        const k2 = fact.triB.points.map(p => p.id).join("-");
        return unorderedPairKey(k1, k2);
    },

    mapFact(factA: SimilarTrianglesFact, mapper: TheoremEntityMapperLike): SimilarTrianglesFact | undefined {
        const triA = mapper.mapTriangle(factA.triA);
        const triB = mapper.mapTriangle(factA.triB);
        if (triA === undefined || triB === undefined) {
            return undefined;
        }
        if (triA.points.every((p, idx) => p === triB.points[idx])) {
            return undefined;
        }
        return { kind: "similar_triangles", triA, triB };
    },

    verifyLogical(env: Env, fact: SimilarTrianglesFact): boolean {
        return matchesTrianglePairLogical(fact.triA.points, fact.triB.points, env.relations.similarTriangles);
    },

    applyToEnv(envB: Env, factB: SimilarTrianglesFact): PredicateApplyResult {
        addSimilarTriangles(envB, factB.triA, factB.triB);
        return {
            applied: true,
            createdShapes: [],
            affectedShapes: [...factB.triA.points, ...factB.triB.points],
        };
    },

    toGoal(
        _index: EnvEntityIndex,
        fact: SimilarTrianglesFact
    ): Extract<TheoremGoal, { readonly kind: "similar_triangles" }> {
        return {
            kind: "similar_triangles",
            triA: fact.triA.points.map(makePointRef),
            triB: fact.triB.points.map(makePointRef),
        };
    },

    evaluateGoal(
        index: EnvEntityIndex,
        goal: Extract<TheoremGoal, { readonly kind: "similar_triangles" }>
    ): boolean {
        const triA = goal.triA.map(r => resolvePointRef(index, r));
        const triB = goal.triB.map(r => resolvePointRef(index, r));
        if (!triA.every(x => x !== undefined) || !triB.every(x => x !== undefined)) {
            return false;
        }
        return matchesTrianglePairLogical(triA as Point[], triB as Point[], index.env.relations.similarTriangles);
    },
};

/**
 * @brief 15. 場合分け証明完了述語コーデック。
 */
export const caseSplitProvedCodec: GeometricPredicateCodec<
    CaseSplitProvedFact,
    Extract<TheoremGoal, { readonly kind: "case_split_proved" }>
> = {
    kind: "case_split_proved",
    capabilities: { hypothesis: false, apply: false, goal: true, discovery: false },

    extractFacts(index: EnvEntityIndex): CaseSplitProvedFact[] {
        const childCount = index.env.caseTree.root.children.length;
        if (childCount === 0) {
            return [];
        }
        return [{
            kind: "case_split_proved",
            minChildren: childCount,
            requireProved: index.env.caseTree.root.status === "proved",
        }];
    },

    factKey(fact: CaseSplitProvedFact): string {
        return `case_split:${fact.minChildren}:${fact.requireProved ? 1 : 0}`;
    },

    verifyLogical(env: Env, fact: CaseSplitProvedFact): boolean {
        const hasBranches = env.caseTree.root.children.length >= fact.minChildren;
        if (fact.requireProved) {
            return hasBranches && env.caseTree.root.status === "proved";
        }
        return hasBranches;
    },

    toGoal(
        _index: EnvEntityIndex,
        fact: CaseSplitProvedFact
    ): Extract<TheoremGoal, { readonly kind: "case_split_proved" }> {
        return {
            kind: "case_split_proved",
            minChildren: fact.minChildren,
            requireProved: fact.requireProved,
        };
    },

    evaluateGoal(
        index: EnvEntityIndex,
        goal: Extract<TheoremGoal, { readonly kind: "case_split_proved" }>
    ): boolean {
        return caseSplitProvedCodec.verifyLogical(index.env, {
            kind: "case_split_proved",
            minChildren: goal.minChildren,
            requireProved: goal.requireProved,
        });
    },
};

/**
 * @brief 全幾何述語コーデックの登録配列。
 */
export const PREDICATE_REGISTRY: readonly GeometricPredicateCodec<any, any>[] = [
    equalAngleCodec,
    rightAngleCodec,
    equalLengthCodec,
    parallelCodec,
    perpendicularCodec,
    equalAreaCodec,
    equalCircleArcCodec,
    pointOnCircleCodec,
    lengthRatioCodec,
    angleSumCodec,
    lengthSumCodec,
    areaSumCodec,
    congruentTrianglesCodec,
    similarTrianglesCodec,
    caseSplitProvedCodec,
];

/**
 * @brief 述語識別子から対応コーデックを引く辞書。
 */
const PREDICATE_CODEC_MAP: ReadonlyMap<PredicateKind, GeometricPredicateCodec<any, any>> = new Map(
    PREDICATE_REGISTRY.map(
        /**
         * @brief レジストリ項目をキーと値の組へ変換する。
         * @param codec 対象コーデック。
         * @return 識別子とコーデックの組。
         */
        codec => {
            return [codec.kind, codec] as const;
        }
    )
);

/**
 * @brief 述語識別子に対応するコーデックを取得する。
 * @param kind 述語識別子。
 * @return 対応するコーデック。未登録の場合はundefined。
 */
export function getPredicateCodec(kind: PredicateKind): GeometricPredicateCodec<any, any> | undefined {
    return PREDICATE_CODEC_MAP.get(kind);
}

/**
 * @brief 定理適用（applyTheorem）に参加するコーデック一覧（現行の適用順序を維持する）。
 */
export const APPLY_PREDICATE_CODECS: readonly GeometricPredicateCodec<any, any>[] = [
    equalAngleCodec,
    equalLengthCodec,
    parallelCodec,
    perpendicularCodec,
    equalAreaCodec,
    angleSumCodec,
    areaSumCodec,
    lengthRatioCodec,
    congruentTrianglesCodec,
    similarTrianglesCodec,
];

/**
 * @brief 証明目標の通常抽出に参加するコーデック一覧（case_split_provedを除く現行の抽出順序）。
 */
export const GOAL_PREDICATE_CODECS: readonly GeometricPredicateCodec<any, any>[] = [
    equalAngleCodec,
    rightAngleCodec,
    equalLengthCodec,
    parallelCodec,
    perpendicularCodec,
    equalAreaCodec,
    lengthRatioCodec,
    angleSumCodec,
    lengthSumCodec,
    areaSumCodec,
    congruentTrianglesCodec,
    similarTrianglesCodec,
];

/**
 * @brief 性質候補が仮定・自動推論時点で既に論理的に成立している自明な性質かを判定する。
 * @param env 対象の作図環境。
 * @param candidate 性質候補。
 * @return 既に成立済みまたは寸法記号未付与のため対象外であればtrue。
 */
export function isPropertyCandidateAlreadyEstablished(env: Env, candidate: PropertyCandidate): boolean {
    switch (candidate.kind) {
        case "equal_angle": {
            return equalAngleCodec.verifyLogical(env, {
                kind: "equal_angle",
                angleA: candidate.angleA,
                angleB: candidate.angleB,
            });
        }
        case "right_angle": {
            return rightAngleCodec.verifyLogical(env, {
                kind: "right_angle",
                angle: candidate.angle,
                lineA: candidate.angle.lineA,
                lineB: candidate.angle.lineB,
            });
        }
        case "equal_length": {
            if (!(candidate.itemA instanceof LengthSymbol) || !(candidate.itemB instanceof LengthSymbol)) {
                return true;
            }
            return equalLengthCodec.verifyLogical(env, {
                kind: "equal_length",
                lengthA: candidate.itemA,
                lengthB: candidate.itemB,
            });
        }
        case "parallel": {
            return parallelCodec.verifyLogical(env, {
                kind: "parallel",
                lineA: candidate.lineA,
                lineB: candidate.lineB,
            });
        }
        case "perpendicular": {
            return perpendicularCodec.verifyLogical(env, {
                kind: "perpendicular",
                lineA: candidate.lineA,
                lineB: candidate.lineB,
            });
        }
        case "length_ratio": {
            const { leftNum, leftDen, rightNum, rightDen } = candidate;
            if (!(leftNum instanceof LengthSymbol) || !(leftDen instanceof LengthSymbol)
                || !(rightNum instanceof LengthSymbol) || !(rightDen instanceof LengthSymbol)) {
                return true;
            }
            // 既知の等長関係から自明に導ける積は除外する。
            const eqLN_RN = lengthsEquivalentLogical(env, leftNum, rightNum);
            const eqRD_LD = lengthsEquivalentLogical(env, rightDen, leftDen);
            if (eqLN_RN && eqRD_LD) {
                return true;
            }
            const eqLN_LD = lengthsEquivalentLogical(env, leftNum, leftDen);
            const eqRD_RN = lengthsEquivalentLogical(env, rightDen, rightNum);
            if (eqLN_LD && eqRD_RN) {
                return true;
            }
            return lengthRatioCodec.verifyLogical(env, {
                kind: "length_ratio",
                leftNum: [leftNum],
                leftDen: [leftDen],
                rightNum: [rightNum],
                rightDen: [rightDen],
            });
        }
    }
}
