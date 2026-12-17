/**
 * @file plane/ts/theorem/theorem_library.ts
 * @brief 保存済み定理の読込と検証。図形の生成や作図の置換は行わない。
 */
import { parseShapeDocument } from "../shape_storage";
import type { TheoremDocumentJSON } from "./theorem_document";
import { validateTheoremName } from "./theorem_document";
import { getTheoremFormulaReferenceKind, parseTheoremFormulaReferences } from "./theorem_formula";

/**
 * @brief app/local-files.tsの読込関数を渡す。
 */
export interface TheoremLibraryFiles {
    /**
     * @brief 指定フォルダー直下のファイル名を非同期で取得する契約。
     * @param folderPath 対象フォルダーのパス。
     * @return 非同期処理の完了時に得られる、フォルダー直下にある通常ファイルの名前順の一覧。
     */
    listFiles(folderPath: string): Promise<string[]>;
    /**
     * @brief 指定パスのUTF-8テキストを非同期で取得する契約。
     * @param filePath 読書きするファイルのパス。
     * @return 非同期処理の完了時に得られる、UTF-8として読み込んだファイルの本文。
     */
    readTextFile(filePath: string): Promise<string>;
}

/**
 * @brief 定理一覧に表示する名前・説明と、読込先のファイルパス。
 */
export interface TheoremListEntry {
    /**
     * @brief 文書を読み込むプロジェクト内のファイルパス。
     */
    readonly filePath: string;
    /**
     * @brief 対象を識別・表示する名前。
     */
    readonly name: string;
    /**
     * @brief 一覧やプレビューへ表示する説明。
     */
    readonly description?: string;
}

/**
 * @brief 配列とnullを除くオブジェクトかを判定する。
 * @param value 判定・変換・設定の対象となる値。
 * @return 配列とnullを除くオブジェクトかを表す真偽値。
 */
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
/**
 * @brief 有限の数値かを判定する。
 * @param value 判定・変換・設定の対象となる値。
 * @return 有限の数値かを表す真偽値。
 */
function finite(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }
/**
 * @brief 文字列が非負の安全な整数を表す図形IDかを判定する。
 * @param value 判定・変換・設定の対象となる値。
 * @return 文字列が非負の安全な整数を表す図形IDかを表す真偽値。
 */
function id(value: unknown): value is string { return typeof value === "string" && /^(0|[1-9]\d*)$/.test(value) && Number.isSafeInteger(Number(value)); }

/**
 * @brief 現行version 3の操作形式を検証する。内部のOperationインスタンスは生成しない。
 * @param value 判定・変換・設定の対象となる値。
 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
 */
function operation(value: unknown): boolean {
    if (!record(value)) {
        return false;
    }
    switch (value.op) {
        case "apply-theorem":
            if (!record(value.bindings) || !Object.entries(value.bindings).every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param arg1 列挙したキーと値、または添字と要素の組。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                ([key, value]) => id(key) && id(value))) {
                return false;
            }
            // 他の定理を使った証明も、埋め込まれた文書の形式まで検証する。
            // ここでは証明の妥当性を再判定せず、適用時の前提確認はtheorem_application.tsが行う。
            parseTheoremDocument(value.theorem);
            return true;
        case "click":
            return finite(value.x) && finite(value.y) && (value.shapeId === undefined || id(value.shapeId));
        case "term":
            return id(value.textBlock_id) && Array.isArray(value.indexes) && value.indexes.every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param index 対象要素の添字。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                index => Number.isInteger(index) && index >= -1);
        case "tool":
        case "finish":
            return typeof value.name === "string" && value.name.length > 0;
        case "enum":
            return finite(value.value);
        case "text":
            return typeof value.text === "string";
        case "property":
            return id(value.id) && typeof value.name === "string" && (typeof value.value === "string" || finite(value.value));
        default:
            return false;
    }
}

/**
 * @brief 保存形式・図形の参照・主張の[id]を検証し、独立したコピーを返す。
 * 主張の参照先は直線・角・寸法記号。述語の引数の型はtheorem_formula.tsで検証する。
 * @param value 判定・変換・設定の対象となる値。
 * @return 独立したコピー。
 */
export function parseTheoremDocument(value: unknown): TheoremDocumentJSON {
    if (!record(value) || value.version !== 3 || typeof value.name !== "string" || (value.description !== undefined && typeof value.description !== "string")
        || !Array.isArray(value.operations) || !value.operations.every(operation)
        || !record(value.start) || !record(value.start.claim) || typeof value.start.claim.formula !== "string") {
        throw new Error("定理JSONの名前・操作履歴・開始データ、または旧形式の説明が不正です。");
    }
    const validation = validateTheoremName(value.name);
    if (!validation.valid) throw new Error(validation.message);
    const drawing = parseShapeDocument(value.start.drawing);
    const references = new Map(drawing.entities.map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param entity 処理対象の図形要素。
         * @return 処理結果を定義された順序で格納した組。
         */
        entity => [entity.id, getTheoremFormulaReferenceKind(entity.className)]));
    parseTheoremFormulaReferences(value.start.claim.formula,
        /**
         * @brief 呼出先から渡された値に応じて処理を実行する。
         * @param candidate 処理対象の文字列。
         * @return 参照先の図形に対応する数式上の種別。取得・生成できない場合はundefined。
         */
        candidate => references.get(candidate));
    return structuredClone({ version: 3, name: value.name, description: value.description, operations: value.operations,
        start: { drawing, claim: { formula: value.start.claim.formula } } }) as TheoremDocumentJSON;
}

/**
 * @brief 指定フォルダーの定理JSONを列挙・検証して読み込む。
 */
export class TheoremRepository {
    /**
     * @brief TheoremRepositoryの初期状態を、定義に必要な引数と参照から設定する。
     * @param folderPath 一覧取得・読込・保存の対象フォルダー。
     * @param files 指定フォルダーの一覧とテキスト読込を提供する処理。
     */
    constructor(
        /**
         * @brief 一覧取得・読込・保存の対象フォルダー。
         */
         readonly folderPath: string,
        /**
         * @brief 指定フォルダーの一覧とテキスト読込を提供する処理。
         */
         private readonly files: TheoremLibraryFiles) {}

    /**
     * @brief 区切り文字を含まないJSON名だけを受け付け、指定フォルダー内のパスを返す。
     * @param name 対象を識別する名前。
     * @return 区切り文字を含まないJSON名だけを受け付け、指定フォルダー内のパス。
     */
    private filePath(name: string): string {
        if (!/\.json$/i.test(name) || /[\\/]/.test(name)) throw new Error("定理フォルダー直下のJSONファイルを指定してください。");
        const folder = this.folderPath.replace(/[\\/]+$/, "");
        return folder ? `${folder}/${name}` : name;
    }

    /**
     * @brief 直下のJSONを名前順に読み、検証済みの定理の一覧を返す。
     * @return 非同期処理の完了時に得られる、処理対象の要素を並べた配列。
     */
    async list(): Promise<readonly TheoremListEntry[]> {
        const names = (await this.files.listFiles(this.folderPath)).filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param name 対象を識別する名前。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            name => /\.json$/i.test(name)).sort();
        return Promise.all(names.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param name 対象を識別する名前。
             * @return 非同期処理の完了時に得られる、各要素を対応する値へ変換した結果。
             */
            async name => {
            const filePath = this.filePath(name);
            const theorem = await this.read(filePath);
            return { filePath, name: theorem.name, description: theorem.description };
        }));
    }

    /**
     * @brief 一覧のパスが指定フォルダー内にあることを確認して定理を読む。
     * @param entry 保存済み定理の一覧項目。
     * @return 非同期処理の完了時に得られる、定理の開始状態・主張・証明操作を持つ文書。
     */
    async load(entry: TheoremListEntry): Promise<TheoremDocumentJSON> {
        const name = entry.filePath.split("/").at(-1)!;
        if (this.filePath(name) !== entry.filePath) throw new Error("別のフォルダーの定理は読み込めません。");
        return this.read(entry.filePath);
    }

    /**
     * @brief JSONを読み、形式を検証する。失敗にはファイルパスを付ける。
     * @param filePath 読書きするファイルのパス。
     * @return 非同期処理の完了時に得られる、定理の開始状態・主張・証明操作を持つ文書。
     */
    private async read(filePath: string): Promise<TheoremDocumentJSON> {
        try { return parseTheoremDocument(JSON.parse(await this.files.readTextFile(filePath))); }
        catch (error) { throw new Error(`${filePath}: ${error instanceof Error ? error.message : String(error)}`); }
    }
}
