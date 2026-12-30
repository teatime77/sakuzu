/**
 * @file plane/ts/theorem/theorem_goal.ts
 * @brief 述語レジストリを用いて定理の主張（証明目標）を仮定状態と完了状態の差分から抽出し、任意の作図環境で自動判定する。
 */
import { buildEnvEntityIndex, makeLengthRef, unorderedPairKey } from "./entity_mapping";
import type { Env } from "../core/env";
import type {
    GoalAngleRef,
    GoalLengthSymbolRef,
    GoalLineRef,
    GoalPointRef,
    GoalPolygonRef,
    PredicateExtractOptions,
    TheoremGoal,
    TheoremGoalEvaluation,
    TheoremGoalSet,
} from "./predicate_types";
import { caseSplitProvedCodec, getPredicateCodec, GOAL_PREDICATE_CODECS } from "./predicates";

export type {
    GoalAngleRef,
    GoalLengthSymbolRef,
    GoalLineRef,
    GoalPointRef,
    GoalPolygonRef,
    TheoremGoal,
    TheoremGoalEvaluation,
    TheoremGoalSet,
};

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
    const startIndex = buildEnvEntityIndex(startEnv);
    const endIndex = buildEnvEntityIndex(endEnv);
    const extractOptions: PredicateExtractOptions = {
        conclusionShapeIds: hasFilter ? conclusionSet : undefined,
        conclusionMatchMode: "all",
    };

    const goals: TheoremGoal[] = [];

    // 1. 述語レジストリの各目標コーデックについて、完了時に成立し仮定時に未成立の事実を目標として抽出する。
    for (const codec of GOAL_PREDICATE_CODECS) {
        const endFacts = codec.extractFacts(endIndex, extractOptions);
        for (const fact of endFacts) {
            const goal = codec.toGoal!(endIndex, fact);
            if (codec.evaluateGoal!(startIndex, goal)) {
                continue;
            }
            goals.push(goal);
        }
    }

    // 2. 場合分け証明目標（場合分け分岐が新しく生成または証明完了された場合）。
    if (endEnv.caseTree.root.children.length > startEnv.caseTree.root.children.length && goals.length === 0) {
        const caseFacts = caseSplitProvedCodec.extractFacts(endIndex);
        for (const fact of caseFacts) {
            goals.push(caseSplitProvedCodec.toGoal!(endIndex, fact));
        }
    }

    // 3. 厳密な全ID一致で1件も抽出できず主張IDが指定されている場合は、主張IDが2つ以上絡む比例式（例：重心2:1）をフォールバック抽出する。
    if (goals.length === 0 && hasFilter) {
        const seenFallbackRatios = new Set<string>();
        for (const rel of endEnv.relations.proportionalLengths) {
            const allSyms = [...rel.leftNum, ...rel.leftDen, ...rel.rightNum, ...rel.rightDen];
            const hitCount = allSyms.filter(
                /**
                 * @brief 主張集合に含まれる長さ記号か調べる。
                 * @param s 長さ記号。
                 * @return 含まれればtrue。
                 */
                s => {
                    return conclusionSet.has(s.id);
                }
            ).length;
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
    const index = buildEnvEntityIndex(env);
    const satisfiedFlags: boolean[] = [];
    let satisfiedCount = 0;

    for (const goal of goalSet.goals) {
        const codec = getPredicateCodec(goal.kind);
        const ok = codec?.evaluateGoal !== undefined ? codec.evaluateGoal(index, goal) : false;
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
