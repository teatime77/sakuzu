/** 保存済み定理の読込と検証。図形の生成や作図の置換は行わない。 */
import { parseShapeDocument } from "../shape_storage";
import type { TheoremDocumentJSON } from "./theorem_document";
import { validateTheoremName } from "./theorem_document";
import { parseTheoremFormulaReferences } from "./theorem_formula";

/** app/local-files.tsの読込関数を渡す。 */
export interface TheoremLibraryFiles {
    listFiles(folderPath: string): Promise<string[]>;
    readTextFile(filePath: string): Promise<string>;
}

export interface TheoremListEntry {
    readonly filePath: string;
    readonly name: string;
    readonly description?: string;
}

function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function finite(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }
function id(value: unknown): value is string { return typeof value === "string" && /^(0|[1-9]\d*)$/.test(value) && Number.isSafeInteger(Number(value)); }

/** 現行version 3の操作形式を検証する。内部のOperationインスタンスは生成しない。 */
function operation(value: unknown): boolean {
    if (!record(value)) return false;
    switch (value.op) {
    case "click": return finite(value.x) && finite(value.y) && (value.shapeId === undefined || id(value.shapeId));
    case "term": return id(value.textBlock_id) && Array.isArray(value.indexes) && value.indexes.every(index => Number.isInteger(index) && index >= -1);
    case "tool": case "finish": return typeof value.name === "string" && value.name.length > 0;
    case "enum": return finite(value.value);
    case "text": return typeof value.text === "string";
    case "property": return id(value.id) && typeof value.name === "string" && (typeof value.value === "string" || finite(value.value));
    default: return false;
    }
}

/** 保存形式・図形の参照・主張の[id]を検証し、独立したコピーを返す。 */
export function parseTheoremDocument(value: unknown): TheoremDocumentJSON {
    if (!record(value) || value.version !== 3 || typeof value.name !== "string" || (value.description !== undefined && typeof value.description !== "string")
        || !Array.isArray(value.operations) || !value.operations.every(operation)
        || !record(value.start) || !record(value.start.claim) || typeof value.start.claim.formula !== "string") {
        throw new Error("定理JSONの名前・操作履歴・開始データ、または旧形式の説明が不正です。");
    }
    const validation = validateTheoremName(value.name);
    if (!validation.valid) throw new Error(validation.message);
    const drawing = parseShapeDocument(value.start.drawing);
    const symbols = new Set(drawing.entities.filter(entity => entity.className === "Angle" || entity.className === "LengthSymbol").map(entity => entity.id));
    parseTheoremFormulaReferences(value.start.claim.formula, candidate => symbols.has(candidate));
    return structuredClone({ version: 3, name: value.name, description: value.description, operations: value.operations,
        start: { drawing, claim: { formula: value.start.claim.formula } } }) as TheoremDocumentJSON;
}

export class TheoremRepository {
    constructor(readonly folderPath: string, private readonly files: TheoremLibraryFiles) {}

    private filePath(name: string): string {
        if (!/\.json$/i.test(name) || /[\\/]/.test(name)) throw new Error("定理フォルダー直下のJSONファイルを指定してください。");
        const folder = this.folderPath.replace(/[\\/]+$/, "");
        return folder ? `${folder}/${name}` : name;
    }

    async list(): Promise<readonly TheoremListEntry[]> {
        const names = (await this.files.listFiles(this.folderPath)).filter(name => /\.json$/i.test(name)).sort();
        return Promise.all(names.map(async name => {
            const filePath = this.filePath(name);
            const theorem = await this.read(filePath);
            return { filePath, name: theorem.name, description: theorem.description };
        }));
    }

    async load(entry: TheoremListEntry): Promise<TheoremDocumentJSON> {
        const name = entry.filePath.split("/").at(-1)!;
        if (this.filePath(name) !== entry.filePath) throw new Error("別のフォルダーの定理は読み込めません。");
        return this.read(entry.filePath);
    }

    private async read(filePath: string): Promise<TheoremDocumentJSON> {
        try { return parseTheoremDocument(JSON.parse(await this.files.readTextFile(filePath))); }
        catch (error) { throw new Error(`${filePath}: ${error instanceof Error ? error.message : String(error)}`); }
    }
}
