/**
 * @file plane/ts/index.ts
 * @brief 作図をアプリへ組み込むための公開API。内部の機能間参照は各モジュールを使う。
 */
// アプリケーションから利用する作図API。初期化はinitializePlaneServicesで明示的に行う。
export { initPlane, initializePlaneServices } from "./bootstrap";
export { reasonToDoc } from "./deduction/reasons";
export { Env, Sys } from "./env";
export { ShapeMode } from "./enums";
export { MathEntity, Widget } from "./json";
export { getOperationsText, loadOperationsJSON } from "./operation";
export { getShapeDocument, getShapesText, loadShapesJSON, parseShapeDocument, unsupportedShapeJSONClasses } from "./shape_storage";
export type { MathEntityJSON, ShapeDocumentJSON } from "./shape_json";
export { Plane } from "./plane_ui";
export { playBack } from "./playback";
export { getPlayMode, setPlayMode } from "./play_mode";
export { initRelations } from "./relations";
export { Statement } from "./statement";
export { removeDiv } from "./text_block_context";
export { AbstractCanvas } from "./view";
export { TheoremStartData, TheoremStartDialog, TheoremStartBuilder, TheoremStartController, createTheoremStartButton, captureTheoremStart, parseTheoremClaimFormula } from "./theorem/theorem_start";
export type { TheoremClaim, TheoremClaimInputKind, TheoremSelectableClaimInputKind, TheoremLineClaimKind, TheoremAngleSumClaimKind, TheoremClaimControl } from "./theorem/theorem_start";
export { TheoremClaimChecker, TheoremSaveController, TheoremSaveDialog, captureTheoremProof, createTheoremDocument, getTheoremFileName, isTheoremNameInputAllowed, saveTheoremFile, validateTheoremName } from "./theorem/theorem_save";
export type { TheoremClaimCheckResult, TheoremClaimStatus, TheoremDocumentJSON, TheoremNameValidation, TheoremOperationJSON, TheoremProofResult, TheoremProofSnapshot, TheoremTextFileWriter } from "./theorem/theorem_save";
export { TheoremBrowserController, TheoremListDialog, TheoremPreviewPane, TheoremPreviewTransform, TheoremRepository, TheoremCorrespondenceBuilder, createTheoremListButton, isTheoremCorrespondenceTarget, parseTheoremDocument } from "./theorem/theorem_browser";
export type { TheoremLibraryFiles, TheoremListEntry, TheoremCorrespondence, TheoremCorrespondenceSide, TheoremCorrespondenceTarget } from "./theorem/theorem_browser";
export type { TheoremMatchingDisplaySnapshot } from "./theorem/theorem_browser";
export { TheoremMatchingGraph, TheoremMatchingOrder, TheoremMatchState, TheoremMatchPropagator, TheoremGraphMatcher, TheoremMatchingPresenter,
    createTheoremMatchingGraph, createTheoremMatchSeeds, validateTheoremMatchingInput, validateTheoremMatchSolution, createTheoremAdditionalPointRequest } from "./theorem/theorem_graph_matching";
export type { TheoremMatchingInput, TheoremMatchingResult, TheoremMatchSolution, TheoremPointPair, TheoremLinePair, TheoremRayPair,
    TheoremAdditionalPointRequest, PointPairs, LinePairs } from "./theorem/theorem_graph_matching";
