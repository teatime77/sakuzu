/**
 * @file plane/ts/theorem/theorem_claim_extensions.d.ts
 * @brief 主張入力の宣言案から実装済みAPIを参照する窓口。
 * 各宣言と仕様コメントの正本は再公開元の実装ファイルに置く。
 */
export type {
    TheoremLineClaimKind,
    TheoremAngleSumClaimKind,
    TheoremSelectableClaimInputKind,
    TheoremClaimInputKind,
    TheoremClaimControl
} from "./theorem_start";
export {
    theoremClaimControls,
    TheoremStartDialog,
    TheoremStartBuilder,
    TheoremStartController,
    makeTheoremLineClaimFormula,
    makeTheoremAngleSumClaimFormula,
    captureTheoremStart
} from "./theorem_start";
export type { TheoremFormulaReferenceKind } from "./theorem_formula";
export {
    parseTheoremClaimFormula,
    parseTheoremFormulaReferences
} from "./theorem_formula";
export { parseTheoremDocument } from "./theorem_library";
