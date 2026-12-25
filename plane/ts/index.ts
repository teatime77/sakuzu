/**
 * @file plane/ts/index.ts
 * @brief 作図を組み込むアプリ向けの公開APIをまとめる。画面初期化は明示的に呼び出す。
 */
// アプリケーションから利用する作図API。初期化はinitializePlaneServicesで明示的に行う。
export { initPlane, initializePlaneServices } from "./bootstrap";
export { renderAiCanvasPngBase64, renderAiCanvasWithViewport } from "./ai_render";
export type { AiRenderOptions, AiRenderResult, SquareViewport } from "./ai_render";
export { CaseNode, CaseTree } from "./case_tree";
export { PseudoEquation } from "./deduction/pseudo_equation";
export { Angle, LengthSymbol } from "./dimension_symbol";
export { Env, Sys } from "./env";
export { ShapeMode } from "./enums";
export { MathEntity, Widget } from "./json";
export { ClickShape, EnumSelection, getOperationsText, loadOperationsJSON, PropertySetting, TheoremApply, ToolFinish, ToolSelection } from "./operation";
export { Plane } from "./plane_ui";
export { PlayBack, playBack } from "./playback";
export { getPointsFromLine, hasContradiction, initRelations } from "./relations";
export { discoverInvariantProperties, findPropertyCandidates, getMovablePoints, holdsPropertyCandidate, perturbMovablePoints, restorePointPositions, snapshotPointPositions, verifyPropertyInvariance } from "./property_discovery";
export type { EqualAngleCandidate, EqualLengthCandidate, GeometricPropertyKind, ParallelCandidate, PerpendicularCandidate, PerturbPointsOptions, PropertyCandidate, PropertyToleranceOptions, PropertyVerificationResult, RightAngleCandidate, VerifyInvarianceOptions } from "./property_discovery";
export { AbstractLine, Point, Shape } from "./shape";
export { Statement } from "./statement";
export { applyTheorem, snapshotTheoremHypotheses, verifyTheoremHypotheses } from "./theorem_apply";
export type { ApplyTheoremInput, ApplyTheoremResult, TheoremHypothesisSnapshot, VerifyTheoremHypothesesInput, VerifyTheoremHypothesesResult } from "./theorem_apply";
export { evaluateTheoremGoals, extractTheoremGoals } from "./theorem_goal";
export type { GoalAngleRef, GoalLengthSymbolRef, GoalLineRef, GoalPointRef, GoalPolygonRef, TheoremGoal, TheoremGoalEvaluation, TheoremGoalSet } from "./theorem_goal";
export { matchTheoremShapes } from "./theorem_matching";
export type { MatchAngle, MatchGraph, MatchLengthSymbol, MatchLine, MatchPoint, TheoremMatchInput, TheoremMatchResult, TheoremMatchSolution } from "./theorem_matching";
export { setPreviewSelectionTool, setTheoremConclusionSelectionTool } from "./tool";
export { availableTools } from "./tool_context";
export { AbstractCanvas } from "./view";
