/**
 * @file plane/ts/theorem/theorem_document.ts
 * @brief 定理JSONの形式、ファイル名の検証、既存のローカル保存APIへの接続。
 */
import type { AngleEquality } from "../deduction/angle_equality";
import type { ExprTransform } from "../deduction/expr_transform";
import type { LengthEquality } from "../deduction/length_equality";
import type { ShapeEquation } from "../deduction/shape_equation";
import type { Env } from "../env";
import { TheoremStartData } from "./theorem_start";

/**
 * @brief 正式に導出し、作図と関係へ登録した結果。拘束・仮定は含めない。
 */
export type TheoremProofResult = LengthEquality | AngleEquality | ShapeEquation | ExprTransform;
/**
 * @brief 主張の成立・未成立・未対応を区別する判定結果。
 */
export type TheoremClaimStatus = "proved" | "unproved" | "unsupported";

/**
 * @brief 未証明の式と、判定に未対応の式を区別する。[id]表記を維持する。
 */
export interface TheoremClaimCheckResult {
    /**
     * @brief 主張全体の成立・未成立・未対応の判定結果。
     */
    readonly status: TheoremClaimStatus;
    /**
     * @brief 対応する構文だが、既知の事実から成立を確認できなかった主張。
     */
    readonly unprovedFormulas: readonly string[];
    /**
     * @brief 現在の判定処理で対応していない構文の主張。
     */
    readonly unsupportedFormulas: readonly string[];
}

/**
 * @brief all-kyozai.jsonの各教材のoperationsと同じ操作オブジェクト形式。
 */
export type TheoremOperationJSON =
    | {
        /**
         * @brief 保存済み定理を適用する入力。
         */
        readonly op: "apply-theorem";
        /**
         * @brief 適用時点の開始図形・主張・証明操作。外部ファイルの更新後も同じ文書を使う。
         */
        readonly theorem: TheoremDocumentJSON;
        /**
         * @brief 定理側から作図側への図形ID対応。
         */
        readonly bindings: Readonly<Record<string, string>>;
    }
    | {
    /**
     * @brief 操作JSONの種類を識別する文字列。
     */
    readonly op: "click";
    /**
     * @brief 横方向の座標成分。
     */
    readonly x: number;
    /**
     * @brief 縦方向の座標成分。
     */
    readonly y: number;
    /**
     * @brief クリック・選択の対象となる図形ID。
     */
    readonly shapeId?: string }
    | {
    /**
     * @brief 操作JSONの種類を識別する文字列。
     */
    readonly op: "term";
    /**
     * @brief 数式の選択元となる文字ブロックのID。
     */
    readonly textBlock_id: string;
    /**
     * @brief ルートから選択項へ至る引数番号の列。
     */
    readonly indexes: readonly number[] }
    | {
    /**
     * @brief 操作JSONの種類を識別する文字列。
     */
    readonly op: "tool" | "finish";
    /**
     * @brief 対象を識別・表示する名前。
     */
    readonly name: string }
    | {
    /**
     * @brief 操作JSONの種類を識別する文字列。
     */
    readonly op: "enum";
    /**
     * @brief 対象が保持する値。
     */
    readonly value: number }
    | {
    /**
     * @brief 操作JSONの種類を識別する文字列。
     */
    readonly op: "text";
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    readonly text: string }
    | {
    /**
     * @brief 操作JSONの種類を識別する文字列。
     */
    readonly op: "property";
    /**
     * @brief 参照や識別に用いるID。
     */
    readonly id: string;
    /**
     * @brief 対象を識別・表示する名前。
     */
    readonly name: string;
    /**
     * @brief 対象が保持する値。
     */
    readonly value: string | number };

/**
 * @brief 主張が満たされた時点の全操作と、定理開始時の図形・主張。
 */
export interface TheoremProofSnapshot {
    /**
     * @brief 保存データの形式の版。
     */
    readonly version: 3;
    /**
     * @brief 作図の入力を順に並べた操作記録。
     */
    readonly operations: readonly TheoremOperationJSON[];
    /**
     * @brief 対象区間の開始位置。
     */
    readonly start: TheoremStartData;
}

/**
 * @brief 一つの定理の保存データ。ファイル名はnameに.jsonを付けたもの。
 */
export interface TheoremDocumentJSON extends TheoremProofSnapshot {
    /**
     * @brief 対象を識別・表示する名前。
     */
    readonly name: string;
    /**
     * @brief 旧ファイルの説明。新規保存では入力・出力しない。
     */
    readonly description?: string;
}

/**
 * @brief 定理名の可否と、使用できない場合の説明。
 */
export type TheoremNameValidation = {
    /**
     * @brief 指定した名前が保存に使えるかどうか。
     */
    readonly valid: true } | {
    /**
     * @brief 指定した名前が保存に使えるかどうか。
     */
    readonly valid: false;
    /**
     * @brief 入力や処理の結果を説明するメッセージ。
     */
    readonly message: string };
/**
 * @brief app/local-files.tsのwriteTextFileを渡す。親フォルダーは作成済みであること。
 * @param filePath 読書きするファイルのパス。
 * @param text 処理対象の文字列。
 */
export type TheoremTextFileWriter = (filePath: string, text: string) => Promise<void>;

/**
 * @brief 入力途中の空欄は許すが、ファイル名に使えない文字は許さない。
 * @param name 対象を識別する名前。
 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isTheoremNameInputAllowed(name: string): boolean {
    return !/[<>:"/\\|?*\u0000-\u001f\u007f]/u.test(name);
}

/**
 * @brief 入力を勝手に補正せず、名前全体がファイル名として使えるかを確認する。
 * @param name 対象を識別する名前。
 * @return 定理名の可否と、使用できない場合の理由。
 */
export function validateTheoremName(name: string): TheoremNameValidation {
    let message: string | undefined;
    if (!isTheoremNameInputAllowed(name)) message = '名前には / \\ : * ? " < > | や制御文字を使えません。';
    else if (!name.trim()) message = "定理の名前を入力してください。";
    else if (name === "." || name === ".." || /[ .]$/.test(name)) message = "名前の末尾に空白やピリオドは使えません。";
    else if (/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(name)) message = "この名前はWindowsの予約名のため使えません。";
    return message ? { valid: false, message } : { valid: true };
}

/**
 * @brief 検証した名前に.jsonを付ける。拡張子の自動除去や名前の置換はしない。
 * @param name 対象を識別する名前。
 * @return 生成または取得した文字列。
 */
export function getTheoremFileName(name: string): string {
    const validation = validateTheoremName(name);
    if (!validation.valid) throw new Error(validation.message);
    return `${name}.json`;
}

/**
 * @brief 成立確認後の全操作をコピーする。開始図形だけの読込など、不完全な履歴は拒否する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param start 定理開始時点の作図と主張のスナップショット。
 * @return 定理開始状態と証明完了までの操作のスナップショット。
 */
export function captureTheoremProof(env: Env, start: TheoremStartData): TheoremProofSnapshot {
    if (env.disposed || !env.view || env.playback.View__isPlayBack) throw new Error("現在の作図から定理を保存できません。");
    if (!env.operationHistoryComplete) throw new Error("全操作の履歴がないため、定理を保存できません。");
    return {
        version: 3,
        operations: structuredClone(env.view.operations.map(
            /**
             * @brief この要素の保存用属性を返す。
             * @param operation 実行または記録する操作。
             * @return この要素の保存用属性。
             */
            operation => operation.toJson())) as TheoremOperationJSON[],
        start: new TheoremStartData(start.drawing, start.claim),
    };
}

/**
 * @brief 証明完了時点のコピーに、検証済みの名前を加える。
 * @param snapshot 証明完了時の操作と定理開始状態。
 * @param name 対象を識別する名前。
 * @return 定理の開始状態・主張・証明操作を持つ文書。
 */
export function createTheoremDocument(snapshot: TheoremProofSnapshot, name: string): TheoremDocumentJSON {
    getTheoremFileName(name);
    return { ...structuredClone(snapshot), name };
}

/**
 * @brief UTF-8で「定理名.json」を保存し、成功したパスを返す。上書き・失敗の扱いは既存APIに従う。
 * @param folderPath 対象フォルダーのパス。
 * @param document 保存または適用する定理JSON文書。
 * @param writeTextFile 指定パスへUTF-8文字列を書き込む処理。
 * @return 非同期処理の完了時に得られる、成功したパス。
 */
export async function saveTheoremFile(folderPath: string, document: TheoremDocumentJSON, writeTextFile: TheoremTextFileWriter): Promise<string> {
    const name = getTheoremFileName(document.name);
    const folder = folderPath.replace(/[\\/]+$/, "");
    const filePath = folder ? `${folder}/${name}` : name;
    await writeTextFile(filePath, JSON.stringify(document, null, 4));
    return filePath;
}
