/** 定理JSONの形式、ファイル名の検証、既存のローカル保存APIへの接続。 */
import type { AngleEquality } from "../deduction/angle_equality";
import type { ExprTransform } from "../deduction/expr_transform";
import type { LengthEquality } from "../deduction/length_equality";
import type { ShapeEquation } from "../deduction/shape_equation";
import type { Env } from "../env";
import { TheoremStartData } from "./theorem_start";

/** 正式に導出し、作図と関係へ登録した結果。拘束・仮定は含めない。 */
export type TheoremProofResult = LengthEquality | AngleEquality | ShapeEquation | ExprTransform;
export type TheoremClaimStatus = "proved" | "unproved" | "unsupported";

/** 未証明の式と、判定に未対応の式を区別する。[id]表記を維持する。 */
export interface TheoremClaimCheckResult {
    readonly status: TheoremClaimStatus;
    readonly unprovedFormulas: readonly string[];
    readonly unsupportedFormulas: readonly string[];
}

/** all-kyozai.jsonの各教材のoperationsと同じ操作オブジェクト形式。 */
export type TheoremOperationJSON =
    | { readonly op: "click"; readonly x: number; readonly y: number; readonly shapeId?: string }
    | { readonly op: "term"; readonly textBlock_id: string; readonly indexes: readonly number[] }
    | { readonly op: "tool" | "finish"; readonly name: string }
    | { readonly op: "enum"; readonly value: number }
    | { readonly op: "text"; readonly text: string }
    | { readonly op: "property"; readonly id: string; readonly name: string; readonly value: string | number };

/** 主張が満たされた時点の全操作と、定理開始時の図形・主張。 */
export interface TheoremProofSnapshot {
    readonly version: 3;
    readonly operations: readonly TheoremOperationJSON[];
    readonly start: TheoremStartData;
}

/** 一つの定理の保存データ。ファイル名はnameに.jsonを付けたもの。 */
export interface TheoremDocumentJSON extends TheoremProofSnapshot {
    readonly name: string;
    readonly description: string;
}

export type TheoremNameValidation = { readonly valid: true } | { readonly valid: false; readonly message: string };
/** app/local-files.tsのwriteTextFileを渡す。親フォルダーは作成済みであること。 */
export type TheoremTextFileWriter = (filePath: string, text: string) => Promise<void>;

/** 入力途中の空欄は許すが、ファイル名に使えない文字は許さない。 */
export function isTheoremNameInputAllowed(name: string): boolean {
    return !/[<>:"/\\|?*\u0000-\u001f\u007f]/u.test(name);
}

/** 入力を勝手に補正せず、名前全体がファイル名として使えるかを確認する。 */
export function validateTheoremName(name: string): TheoremNameValidation {
    let message: string | undefined;
    if (!isTheoremNameInputAllowed(name)) message = '名前には / \\ : * ? " < > | や制御文字を使えません。';
    else if (!name.trim()) message = "定理の名前を入力してください。";
    else if (name === "." || name === ".." || /[ .]$/.test(name)) message = "名前の末尾に空白やピリオドは使えません。";
    else if (/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(name)) message = "この名前はWindowsの予約名のため使えません。";
    return message ? { valid: false, message } : { valid: true };
}

/** 検証した名前に.jsonを付ける。拡張子の自動除去や名前の置換はしない。 */
export function getTheoremFileName(name: string): string {
    const validation = validateTheoremName(name);
    if (!validation.valid) throw new Error(validation.message);
    return `${name}.json`;
}

/** 成立確認後の全操作をコピーする。開始図形だけの読込など、不完全な履歴は拒否する。 */
export function captureTheoremProof(env: Env, start: TheoremStartData): TheoremProofSnapshot {
    if (env.disposed || !env.view || env.playback.View__isPlayBack) throw new Error("現在の作図から定理を保存できません。");
    if (!env.operationHistoryComplete) throw new Error("全操作の履歴がないため、定理を保存できません。");
    return {
        version: 3,
        operations: structuredClone(env.view.operations.map(operation => operation.toJson())) as TheoremOperationJSON[],
        start: new TheoremStartData(start.drawing, start.claim),
    };
}

/** 証明完了時点のコピーに、検証済みの名前と説明を加える。 */
export function createTheoremDocument(snapshot: TheoremProofSnapshot, name: string, description: string): TheoremDocumentJSON {
    getTheoremFileName(name);
    return { ...structuredClone(snapshot), name, description };
}

/** UTF-8で「定理名.json」を保存し、成功したパスを返す。上書き・失敗の扱いは既存APIに従う。 */
export async function saveTheoremFile(folderPath: string, document: TheoremDocumentJSON, writeTextFile: TheoremTextFileWriter): Promise<string> {
    const name = getTheoremFileName(document.name);
    const folder = folderPath.replace(/[\\/]+$/, "");
    const filePath = folder ? `${folder}/${name}` : name;
    await writeTextFile(filePath, JSON.stringify(document, null, 4));
    return filePath;
}
