/**
 * @file plane/ts/index.ts
 * @brief 作図を組み込むアプリ向けの公開APIをまとめる。画面初期化は明示的に呼び出す。
 */
// アプリケーションから利用する作図API。初期化はinitializePlaneServicesで明示的に行う。
export { initPlane, initializePlaneServices } from "./core/bootstrap";
export { computeAiTargetHeatmap, computeTargetDistance, drawAiHints } from "./ai/ai_target_map";
export type { AiAngleArcTarget, AiButtonTarget, AiCircleTarget, AiClickTarget, AiHintOptions, AiLineTarget, AiPointTarget, AiRayTarget, AiSegmentTarget, AiTargetMapOptions, AiTargetMapResult } from "./ai/ai_target_map";
export { AI_CANCEL_BUTTON_RECT, AI_CANVAS_HEIGHT, AI_CANVAS_Y, AI_FRAME_SIZE, AI_MAIN_CANVAS_RECT, AI_STATUS_HEIGHT, AI_STATUS_Y, AI_THEOREM_LEFT_RECT, AI_THEOREM_RIGHT_RECT, AI_TOOLBAR_HEIGHT, AI_TOOLBAR_TOOL_NAMES, AI_TOOL_SPECS, PSEUDO_EQ_HIT_KIND, aiPixelToDrawing, buildAiEnumItemLayouts, buildAiToolButtonLayouts, buildClickTargetsForShape, computeSharedRectViewport, drawingToAiPixel, getEnumValuesForTool, inspectToolProgress, renderAiTheoremTemplate, renderAiWorkspace } from "./ai/ai_workspace";
export type { AiDetectedObb, AiEnumItemLayout, AiPseudoEqCardLayout, AiRect, AiRectViewport, AiSelectedShapeEntry, AiTheoremMatchingRenderState, AiTheoremMatchingStatus, AiTheoremTemplateResult, AiToolButtonLayout, AiToolHitMode, AiToolProgress, AiToolSpec, AiWorkspaceLayout, AiWorkspaceMode, AiWorkspaceRenderOptions, AiWorkspaceRenderResult } from "./ai/ai_workspace";
export { CaseNode, CaseTree } from "./entities/case_tree";
export { AlgebraDeduction, deduceFromPseudoEquations, deduceRectangleAreaFromRatio, isAlgebraDeduction } from "./deduction/algebra_deduction";
export type { AlgebraDeductionKind } from "./deduction/algebra_deduction";
export { PseudoEquation } from "./deduction/pseudo_equation";
export { Angle, LengthSymbol } from "./entities/dimension_symbol";
export { Env, EnvRegistry } from "./core/env";
export { PseudoEquationKind, ShapeMode } from "./core/enums";
export { MathEntity } from "./core/entity_base";
export { ClickShape, EnumSelection, getOperationsText, loadOperationsJSON, PropertySetting, TheoremApply, ToolFinish, ToolSelection } from "./interaction/operation";
export { WorkspaceDom } from "./ui/workspace_dom";
export { PlayBack, playBack } from "./interaction/playback";
export { getPointsFromLine, hasContradiction, initRelations, isParallel } from "./relations/relations";
export { BipartiteEquivalenceStore, EquivalenceStore } from "./relations/equivalence_store";
export type { BipartiteLocation } from "./relations/equivalence_store";
export { buildEnvEntityIndex, buildMatchGraphFromEnv, TheoremEntityMapper } from "./theorem/entity_mapping";
export type { BuildMatchGraphOptions } from "./theorem/entity_mapping";
export { APPLY_PREDICATE_CODECS, GOAL_PREDICATE_CODECS, PREDICATE_REGISTRY, getPredicateCodec, isPropertyCandidateAlreadyEstablished } from "./theorem/predicates";
export type { AxiomConclusionSpec, EnvEntityIndex, GeometricPredicateCodec, PredicateApplyResult, PredicateExtractOptions, PredicateFact, PredicateKind } from "./theorem/predicate_types";
export { discoverInvariantProperties, findPropertyCandidates, getMovablePoints, getRegisteredConstraints, holdsConstraint, holdsPropertyCandidate, perturbMovablePoints, restorePointPositions, snapshotPointPositions, verifyAllConstraintsHold, verifyPropertyInvariance } from "./theorem/property_discovery";
export type { EqualAngleCandidate, EqualLengthCandidate, GeometricPropertyKind, LengthRatioCandidate, ParallelCandidate, PerpendicularCandidate, PerturbPointsOptions, PropertyCandidate, PropertyToleranceOptions, PropertyVerificationResult, RightAngleCandidate, VerifyInvarianceOptions } from "./theorem/property_discovery";
export { CircleArc } from "./entities/circle";
export { AbstractLine } from "./entities/line";
export { Polygon } from "./entities/polygon";
export { pairKey, Point, Shape } from "./entities/shape";
export { Statement } from "./entities/statement";
export { applyAxiomConclusions, applyTheorem, snapshotTheoremHypotheses, verifyTheoremHypotheses } from "./theorem/theorem_apply";
export type { ApplyTheoremInput, ApplyTheoremResult, TheoremHypothesisSnapshot, VerifyTheoremHypothesesInput, VerifyTheoremHypothesesResult } from "./theorem/theorem_apply";
export { evaluateTheoremGoals, extractTheoremGoals } from "./theorem/theorem_goal";
export type { GoalAngleRef, GoalLengthSymbolRef, GoalLineRef, GoalPointRef, GoalPolygonRef, TheoremGoal, TheoremGoalEvaluation, TheoremGoalSet } from "./theorem/theorem_goal";
export { pruneProofOperations } from "./theorem/proof_pruner";
export type { ProofPruneResult } from "./theorem/proof_pruner";
export { matchTheoremShapes } from "./theorem/theorem_matching";
export type { MatchAngle, MatchCircle, MatchGraph, MatchLengthSymbol, MatchLine, MatchPoint, MatchPolygon, TheoremMatchInput, TheoremMatchResult, TheoremMatchSolution } from "./theorem/theorem_matching";
export { setPreviewSelectionTool, setTheoremConclusionSelectionTool } from "./interaction/tool";
export { availableTools } from "./interaction/tool_context";
export { View } from "./ui/view";
