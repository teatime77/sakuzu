/** 定理JSONの形式、ファイル名の検証、既存のローカル保存APIへの接続。 */
import type { AngleEquality } from "../deduction/angle_equality";
import type { ExprTransform } from "../deduction/expr_transform";
import type { LengthEquality } from "../deduction/length_equality";
import type { ShapeEquation } from "../deduction/shape_equation";
import type { Env } from "../env";
import { TheoremStartData } from "./theorem_start";

/** 正式に導出し、作図と関係へ登録した結果。拘束・仮定は含めない。 */
export type TheoremProofResult = LengthEquality | AngleEquality | ShapeEquation | ExprTransform;
/**
 * 主張の成立・未成立・未対応を区別する判定結果。
 */
export type TheoremClaimStatus = "proved" | "unproved" | "unsupported";

/** 未証明の式と、判定に未対応の式を区別する。[id]表記を維持する。 */
export interface TheoremClaimCheckResult {
    /**
     * 主張全体の成立・未成立・未対応の判定結果。
     */
    readonly status: TheoremClaimStatus;
    /**
     * 対応する構文だが、既知の事実から成立を確認できなかった主張。
     */
    readonly unprovedFormulas: readonly string[];
    /**
     * 現在の判定処理で対応していない構文の主張。
     */
    readonly unsupportedFormulas: readonly string[];
}

/** all-kyozai.jsonの各教材のoperationsと同じ操作オブジェクト形式。 */
export type TheoremOperationJSON =
    | {
        /**
         * 保存済み定理を適用する入力。
         */
        readonly op: "apply-theorem";
        /**
         * 適用時点の開始図形・主張・証明操作。外部ファイルの更新後も同じ文書を使う。
         */
        readonly theorem: TheoremDocumentJSON;
        /**
         * 定理側から作図側への図形ID対応。
         */
        readonly bindings: Readonly<Record<string, string>>;
    }
    | {
    /**
     * 操作JSONの種類を識別する文字列。
     */
    readonly op: "click";
    /**
     * 横方向の座標成分。
     */
    readonly x: number;
    /**
     * 縦方向の座標成分。
     */
    readonly y: number;
    /**
     * クリック・選択の対象となる図形ID。
     */
    readonly shapeId?: string }
    | {
    /**
     * 操作JSONの種類を識別する文字列。
     */
    readonly op: "term";
    /**
     * 数式の選択元となる文字ブロックのID。
     */
    readonly textBlock_id: string;
    /**
     * ルートから選択項へ至る引数番号の列。
     */
    readonly indexes: readonly number[] }
    | {
    /**
     * 操作JSONの種類を識別する文字列。
     */
    readonly op: "tool" | "finish";
    /**
     * 対象を識別・表示する名前。
     */
    readonly name: string }
    | {
    /**
     * 操作JSONの種類を識別する文字列。
     */
    readonly op: "enum";
    /**
     * 対象が保持する値。
     */
    readonly value: number }
    | {
    /**
     * 操作JSONの種類を識別する文字列。
     */
    readonly op: "text";
    /**
     * 表示または処理の対象となる文字列。
     */
    readonly text: string }
    | {
    /**
     * 操作JSONの種類を識別する文字列。
     */
    readonly op: "property";
    /**
     * 参照や識別に用いるID。
     */
    readonly id: string;
    /**
     * 対象を識別・表示する名前。
     */
    readonly name: string;
    /**
     * 対象が保持する値。
     */
    readonly value: string | number };

/** 主張が満たされた時点の全操作と、定理開始時の図形・主張。 */
export interface TheoremProofSnapshot {
    /**
     * 保存データの形式の版。
     */
    readonly version: 3;
    /**
     * 作図の入力を順に並べた操作記録。
     */
    readonly operations: readonly TheoremOperationJSON[];
    /**
     * 対象区間の開始位置。
     */
    readonly start: TheoremStartData;
}

/** 一つの定理の保存データ。ファイル名はnameに.jsonを付けたもの。 */
export interface TheoremDocumentJSON extends TheoremProofSnapshot {
    /**
     * 対象を識別・表示する名前。
     */
    readonly name: string;
    /** 旧ファイルの説明。新規保存では入力・出力しない。 */
    readonly description?: string;
}

/**
 * 定理名の可否と、使用できない場合の説明。
 */
export type TheoremNameValidation = {
    /**
     * 指定した名前が保存に使えるかどうか。
     */
    readonly valid: true } | {
    /**
     * 指定した名前が保存に使えるかどうか。
     */
    readonly valid: false;
    /**
     * 入力や処理の結果を説明するメッセージ。
     */
    readonly message: string };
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

/** 証明完了時点のコピーに、検証済みの名前を加える。 */
export function createTheoremDocument(snapshot: TheoremProofSnapshot, name: string): TheoremDocumentJSON {
    getTheoremFileName(name);
    return { ...structuredClone(snapshot), name };
}

/** UTF-8で「定理名.json」を保存し、成功したパスを返す。上書き・失敗の扱いは既存APIに従う。 */
export async function saveTheoremFile(folderPath: string, document: TheoremDocumentJSON, writeTextFile: TheoremTextFileWriter): Promise<string> {
    const name = getTheoremFileName(document.name);
    const folder = folderPath.replace(/[\\/]+$/, "");
    const filePath = folder ? `${folder}/${name}` : name;
    await writeTextFile(filePath, JSON.stringify(document, null, 4));
    return filePath;
}
