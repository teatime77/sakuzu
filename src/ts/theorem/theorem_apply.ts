/**
 * @file src/ts/theorem/theorem_apply.ts
 * @brief 確定した1:1対応（仮定＋主張）に基づき、述語レジストリ経由で定理の仮定検証と主張適用を行う。
 */
import { t, translateTheoremName } from "@i18n";
import type { Reading } from "@i18n";
import { Angle, setEqualAngleMarks, LengthSymbol, setEqualLengthKinds } from "../entities/dimension_symbol";
import { provedColor } from "../core/display_settings";
import { buildEnvEntityIndex, TheoremEntityMapper } from "./entity_mapping";
import type { Env } from "../core/env";
import type { MathEntity } from "../core/entity_base";
import type { AxiomConclusionSpec, PredicateExtractOptions } from "./predicate_types";
import {
    APPLY_PREDICATE_CODECS,
    equalAngleCodec,
    equalAreaCodec,
    equalCircleArcCodec,
    equalLengthCodec,
    parallelCodec,
    perpendicularCodec,
    pointOnCircleCodec,
    rightAngleCodec,
} from "./predicates";
import {
    addAreaSum,
    addEqualAngles,
    addEqualAreas,
    addEqualLengths,
    addLengthRatio,
    addParallelLines,
    addPerpendicularPairs,
    addPointOnCircleArcs,
} from "../relations/relations";
import { CircleArc } from "../entities/circle";
import { AbstractLine } from "../entities/line";
import { Polygon, setEqualAreaMarks } from "../entities/polygon";
import { Point, Shape } from "../entities/shape";
import { Statement } from "../entities/statement";
import type { TheoremMatchSolution } from "./theorem_matching";

/**
 * @brief 操作履歴へ記録する定理適用の記述を表す。
 */
export class TheoremApplication extends Statement {
    /**
     * @brief 適用した定理ファイル名。
     */
    theoremFile: string;

    /**
     * @brief 定理適用の記述を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 定理ファイル名と適用対象図形。
     */
    constructor(env: Env, obj: {
        /**
         * @brief 適用した定理ファイル名。
         */
        theoremFile: string;
        /**
         * @brief 定理の主張が適用された図形一覧。
         */
        shapes: MathEntity[];
        /**
         * @brief 生成された拘束要素一覧。
         */
        auxiliaryShapes?: MathEntity[];
    }) {
        super(env, {
            shapes: obj.shapes,
            auxiliaryShapes: obj.auxiliaryShapes,
        });
        this.theoremFile = obj.theoremFile;
    }

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return プロパティ名の配列。
     */
    getProperties() {
        return super.getProperties().concat([
            "theoremFile",
        ]);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 読み上げ文。
     */
    reading(): Reading {
        return this.textReading(translateTheoremName(this.theoremFile));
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
    const indexA = buildEnvEntityIndex(envA);
    const options: PredicateExtractOptions = {
        excludeShapeIds: new Set<string>(excludeShapeIds ?? []),
        visibleOnly,
    };

    return {
        equalAnglePairs: equalAngleCodec.extractFacts(indexA, options).map(
            /**
             * @brief 等角事実をIDペアへ変換する。
             * @param f 等角事実。
             * @return Angle IDペア。
             */
            f => {
                return [f.angleA.id, f.angleB.id] as [string, string];
            }
        ),
        rightAngleIds: rightAngleCodec.extractFacts(indexA, options).map(
            /**
             * @brief 直角事実をIDへ変換する。
             * @param f 直角事実。
             * @return Angle ID。
             */
            f => {
                return f.angle!.id;
            }
        ),
        equalLengthPairs: equalLengthCodec.extractFacts(indexA, options).map(
            /**
             * @brief 等長事実をIDペアへ変換する。
             * @param f 等長事実。
             * @return LengthSymbol IDペア。
             */
            f => {
                return [f.lengthA.id, f.lengthB.id] as [string, string];
            }
        ),
        parallelLinePairs: parallelCodec.extractFacts(indexA, options).map(
            /**
             * @brief 平行事実をIDペアへ変換する。
             * @param f 平行事実。
             * @return AbstractLine IDペア。
             */
            f => {
                return [f.lineA.id, f.lineB.id] as [string, string];
            }
        ),
        perpendicularLinePairs: perpendicularCodec.extractFacts(indexA, options).map(
            /**
             * @brief 垂直事実をIDペアへ変換する。
             * @param f 垂直事実。
             * @return AbstractLine IDペア。
             */
            f => {
                return [f.lineA.id, f.lineB.id] as [string, string];
            }
        ),
        equalAreaPairs: equalAreaCodec.extractFacts(indexA, options).map(
            /**
             * @brief 等積事実をIDペアへ変換する。
             * @param f 等積事実。
             * @return Polygon IDペア。
             */
            f => {
                return [f.polyA.id, f.polyB.id] as [string, string];
            }
        ),
        equalCircleArcPairs: equalCircleArcCodec.extractFacts(indexA, options).map(
            /**
             * @brief 等半径事実をIDペアへ変換する。
             * @param f 等半径事実。
             * @return CircleArc IDペア。
             */
            f => {
                return [f.circleA.id, f.circleB.id] as [string, string];
            }
        ),
        circlePointPairs: pointOnCircleCodec.extractFacts(indexA, options).map(
            /**
             * @brief 共円事実をIDペアへ変換する。
             * @param f 共円事実。
             * @return [circleId, pointId]ペア。
             */
            f => {
                return [f.circle.id, f.point.id] as [string, string];
            }
        ),
    };
}

/**
 * @brief 確定した1:1対応に対して、定理の仮定条件がGB側で成立しているか検証する。
 * @param input 検証に必要な環境・対応解・仮定スナップショット。
 * @return 仮定成立チェックの結果。
 */
export function verifyTheoremHypotheses(input: VerifyTheoremHypothesesInput): VerifyTheoremHypothesesResult {
    const { envA, envB, solution, anglePairs, lengthSymbolPairs, theoremConclusionShapeIds } = input;
    const snapshot = input.hypothesisSnapshot ?? snapshotTheoremHypotheses(envA, theoremConclusionShapeIds, true);
    const mapper = new TheoremEntityMapper(envA, envB, solution, anglePairs, lengthSymbolPairs);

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
        const mapped = equalAngleCodec.mapFact!({ kind: "equal_angle", angleA: a1, angleB: a2 }, mapper);
        if (mapped === undefined) {
            failedReasons.push(t("verify.equalAngleMissing", { id1: idA1, id2: idA2 }));
            continue;
        }
        if (!equalAngleCodec.verifyLogical(envB, mapped)) {
            failedReasons.push(t("verify.equalAngleFailed", { id1: idA1, id2: idA2, mapped1: mapped.angleA.id, mapped2: mapped.angleB.id }));
        }
    }

    // 2. 直角仮定の検証（角記号未作図時は2直線の垂直で代替判定）。
    for (const idA of snapshot.rightAngleIds) {
        const a = envA.idMap.get(idA);
        if (!(a instanceof Angle)) {
            continue;
        }
        checkedCount++;
        const mapped = rightAngleCodec.mapFact!(
            { kind: "right_angle", angle: a, lineA: a.lineA, lineB: a.lineB },
            mapper
        );
        if (mapped === undefined || !rightAngleCodec.verifyLogical(envB, mapped)) {
            failedReasons.push(t("verify.rightAngleFailed", { id: idA }));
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
        const mapped = equalLengthCodec.mapFact!({ kind: "equal_length", lengthA: s1, lengthB: s2 }, mapper);
        if (mapped === undefined) {
            failedReasons.push(t("verify.equalLengthMissing", { id1: idA1, id2: idA2 }));
            continue;
        }
        if (!equalLengthCodec.verifyLogical(envB, mapped)) {
            failedReasons.push(t("verify.equalLengthFailed", { id1: idA1, id2: idA2, mapped1: mapped.lengthA.id, mapped2: mapped.lengthB.id }));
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
        const mapped = parallelCodec.mapFact!({ kind: "parallel", lineA: lA1, lineB: lA2 }, mapper);
        if (mapped === undefined) {
            failedReasons.push(t("verify.parallelMissing", { id1: idA1, id2: idA2 }));
            continue;
        }
        if (!parallelCodec.verifyLogical(envB, mapped)) {
            failedReasons.push(t("verify.parallelFailed", { id1: idA1, id2: idA2, mapped1: mapped.lineA.id, mapped2: mapped.lineB.id }));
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
        const mapped = perpendicularCodec.mapFact!({ kind: "perpendicular", lineA: lA1, lineB: lA2 }, mapper);
        if (mapped === undefined) {
            failedReasons.push(t("verify.perpendicularMissing", { id1: idA1, id2: idA2 }));
            continue;
        }
        if (!perpendicularCodec.verifyLogical(envB, mapped)) {
            failedReasons.push(t("verify.perpendicularFailed", { id1: idA1, id2: idA2, mapped1: mapped.lineA.id, mapped2: mapped.lineB.id }));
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
        const mapped = equalAreaCodec.mapFact!({ kind: "equal_area", polyA: pA1, polyB: pA2 }, mapper);
        if (mapped === undefined) {
            failedReasons.push(t("verify.equalAreaMissing", { id1: idA1, id2: idA2 }));
            continue;
        }
        if (!equalAreaCodec.verifyLogical(envB, mapped)) {
            failedReasons.push(t("verify.equalAreaFailed", { id1: idA1, id2: idA2, mapped1: mapped.polyA.id, mapped2: mapped.polyB.id }));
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
        const mapped = equalCircleArcCodec.mapFact!({ kind: "equal_circle_arc", circleA: cA1, circleB: cA2 }, mapper);
        if (mapped === undefined) {
            failedReasons.push(t("verify.equalCircleMissing", { id1: idA1, id2: idA2 }));
            continue;
        }
        if (!equalCircleArcCodec.verifyLogical(envB, mapped)) {
            failedReasons.push(t("verify.equalCircleFailed", { id1: idA1, id2: idA2, mapped1: mapped.circleA.id, mapped2: mapped.circleB.id }));
        }
    }

    // 8. 円周上点（共円）仮定の検証。
    for (const [cAId, pAId] of snapshot.circlePointPairs ?? []) {
        const cA = envA.idMap.get(cAId);
        const pA = envA.idMap.get(pAId);
        if (!(cA instanceof CircleArc) || !(pA instanceof Point)) {
            continue;
        }
        if (!solution.pointMap.has(pA.id)) {
            continue;
        }
        checkedCount++;
        const mapped = pointOnCircleCodec.mapFact!({ kind: "point_on_circle", circle: cA, point: pA }, mapper);
        if (mapped === undefined) {
            failedReasons.push(t("verify.pointOnCircleMissing", { pointId: pAId, circleId: cAId }));
            continue;
        }
        if (!pointOnCircleCodec.verifyLogical(envB, mapped)) {
            failedReasons.push(t("verify.pointOnCircleFailed", { pointId: mapped.point.id, circleId: mapped.circle.id }));
        }
    }

    return {
        satisfied: failedReasons.length === 0,
        checkedCount,
        failedReasons,
    };
}

/**
 * @brief 定理の主張に関わる幾何関係を述語レジストリ経由でGB側の対応図形へ付与し、座標を自動調整する。
 * @param input 定理適用に必要な環境・対応解・主張ID一覧。
 * @return 付与された拘束・関係の総数。
 */
export function applyTheorem(input: ApplyTheoremInput): ApplyTheoremResult {
    const { theoremFile, envA, envB, solution, anglePairs, lengthSymbolPairs, theoremConclusionShapeIds } = input;
    const conclusionSet = new Set<string>(theoremConclusionShapeIds);
    const filterByConclusion = conclusionSet.size > 0;
    const mapper = new TheoremEntityMapper(envA, envB, solution, anglePairs, lengthSymbolPairs);
    const extractOptions: PredicateExtractOptions = {
        conclusionShapeIds: filterByConclusion ? conclusionSet : undefined,
        conclusionMatchMode: "any",
    };

    const createdConstraints: MathEntity[] = [];
    const affectedShapes: MathEntity[] = [];
    let appliedCount = 0;

    // 1. 述語レジストリに登録された各主張述語を順に写像・適用する。
    for (const codec of APPLY_PREDICATE_CODECS) {
        const appliedKeys = new Set<string>();
        const factsA = codec.extractFacts(mapper.indexA, extractOptions);
        for (const factA of factsA) {
            const factB = codec.mapFact!(factA, mapper, filterByConclusion ? conclusionSet : undefined);
            if (factB === undefined) {
                continue;
            }
            const key = codec.factKey(factB);
            if (appliedKeys.has(key)) {
                continue;
            }
            appliedKeys.add(key);

            const res = codec.applyToEnv!(envB, factB);
            if (!res.applied) {
                continue;
            }
            createdConstraints.push(...res.createdShapes);
            affectedShapes.push(...res.affectedShapes);
            appliedCount++;
        }
    }

    // 2. 背理法による共円結論（例：円周角の定理の逆・方べきの定理の逆）の転記。
    if (envA.caseTree.root !== undefined) {
        for (const circleA of mapper.indexA.circles) {
            if (filterByConclusion && !conclusionSet.has(circleA.id)) {
                continue;
            }
            const cB = mapper.mapCircleArc(circleA);
            if (cB === undefined) {
                continue;
            }
            const radius = cB.radius();
            const tol = Math.max(1e-2, radius * 1e-2);
            for (const ptB of mapper.indexB.points) {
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

/**
 * @brief 公理JSONのaxiomConclusions宣言を解析し、公理側環境(envA)の幾何関係へ直接登録する。
 * @param envA 公理側の作図環境。
 * @param rawConclusions JSONから読み込んだaxiomConclusions配列。
 * @return 登録された公理主張の件数。
 */
export function applyAxiomConclusions(envA: Env, rawConclusions: unknown): number {
    if (!Array.isArray(rawConclusions)) {
        return 0;
    }
    let count = 0;
    for (const raw of rawConclusions) {
        if (raw === null || typeof raw !== "object") {
            continue;
        }
        const spec = raw as AxiomConclusionSpec;
        switch (spec.kind) {
            case "equal_angle": {
                const a1 = envA.idMap.get(spec.ids[0]);
                const a2 = envA.idMap.get(spec.ids[1]);
                if (a1 instanceof Angle && a2 instanceof Angle) {
                    addEqualAngles(envA, a1, a2);
                    setEqualAngleMarks(envA, [a1, a2]);
                    a1.color = provedColor;
                    a2.color = provedColor;
                    count++;
                }
                break;
            }
            case "equal_length": {
                const s1 = envA.idMap.get(spec.ids[0]);
                const s2 = envA.idMap.get(spec.ids[1]);
                if (s1 instanceof LengthSymbol && s2 instanceof LengthSymbol) {
                    addEqualLengths(envA, s1, s2);
                    setEqualLengthKinds(envA, [s1, s2]);
                    s1.color = provedColor;
                    s2.color = provedColor;
                    count++;
                }
                break;
            }
            case "parallel": {
                const l1 = envA.idMap.get(spec.ids[0]);
                const l2 = envA.idMap.get(spec.ids[1]);
                if (l1 instanceof AbstractLine && l2 instanceof AbstractLine) {
                    addParallelLines(envA, l1, l2);
                    l1.color = provedColor;
                    l2.color = provedColor;
                    count++;
                }
                break;
            }
            case "perpendicular": {
                const l1 = envA.idMap.get(spec.ids[0]);
                const l2 = envA.idMap.get(spec.ids[1]);
                if (l1 instanceof AbstractLine && l2 instanceof AbstractLine) {
                    addPerpendicularPairs(envA, l1, l2);
                    l1.color = provedColor;
                    l2.color = provedColor;
                    count++;
                }
                break;
            }
            case "equal_area": {
                const p1 = envA.idMap.get(spec.ids[0]);
                const p2 = envA.idMap.get(spec.ids[1]);
                if (p1 instanceof Polygon && p2 instanceof Polygon) {
                    addEqualAreas(envA, p1, p2);
                    setEqualAreaMarks(envA, [p1, p2]);
                    p1.color = provedColor;
                    p2.color = provedColor;
                    count++;
                }
                break;
            }
            case "area_sum": {
                const terms: Polygon[] = [];
                for (const tid of spec.termIds) {
                    const p = envA.idMap.get(tid);
                    if (p instanceof Polygon) {
                        terms.push(p);
                    }
                }
                const total = envA.idMap.get(spec.totalId);
                if (terms.length === spec.termIds.length && terms.length > 0 && total instanceof Polygon) {
                    addAreaSum(envA, { terms, total });
                    for (const p of terms) {
                        p.color = provedColor;
                    }
                    total.color = provedColor;
                    count++;
                }
                break;
            }
            case "length_ratio": {
                const resolveSyms = (ids: readonly string[]): LengthSymbol[] | undefined => {
                    const out: LengthSymbol[] = [];
                    for (const id of ids) {
                        const s = envA.idMap.get(id);
                        if (!(s instanceof LengthSymbol)) {
                            return undefined;
                        }
                        out.push(s);
                    }
                    return out.length > 0 ? out : undefined;
                };
                const leftNum = resolveSyms(spec.leftNumIds);
                const leftDen = resolveSyms(spec.leftDenIds);
                const rightNum = resolveSyms(spec.rightNumIds);
                const rightDen = resolveSyms(spec.rightDenIds);
                if (leftNum !== undefined && leftDen !== undefined && rightNum !== undefined && rightDen !== undefined) {
                    addLengthRatio(envA, { leftNum, leftDen, rightNum, rightDen });
                    for (const s of [...leftNum, ...leftDen, ...rightNum, ...rightDen]) {
                        s.color = provedColor;
                    }
                    count++;
                }
                break;
            }
            default: {
                break;
            }
        }
    }
    return count;
}
