/**
 * Motionの属性値を、値・座標・数式・図形参照に分けて図形JSONへ保存する。
 */
import { Vec2 } from "@i18n";
import { Term } from "@parser";
import { MathEntity } from "./json";
import type { MathGraphWriter } from "./math_storage";
import type { Env } from "./env";

/**
 * 実行環境に依存しない属性値。オブジェクトはタグとの衝突を避けるためentriesで表す。
 */
export type StoredValueJSON = string | number | boolean | null | StoredValueJSON[]
    | {kind: "undefined"}
    | {kind: "vec2"; x: number; y: number}
    | {kind: "entity"; id: string}
    | {kind: "term"; index: number}
    | {kind: "object"; entries: [string, StoredValueJSON][]};

/**
 * 共有する図形・数式は参照として保存し、座標と通常のデータは値として保存する。
 * 関数・DOM・Symbol・循環する通常オブジェクトなど、環境を越えて再現できない値は拒否する。
 */
export function writeStoredValue(value: unknown, math?: MathGraphWriter, env?: Env, visiting = new Set<object>()): StoredValueJSON {
    if (value === undefined) {
        return {kind: "undefined"};
    }
    if (value === null || typeof value === "string" || typeof value === "boolean") {
        return value;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }
    if (value instanceof MathEntity) {
        if (env && value.env !== env) {
            throw new Error("図形JSON: Motionの属性値は同じEnvの図形を参照してください。");
        }
        return {kind: "entity", id: value.id};
    }
    if (value instanceof Term && math) {
        return {kind: "term", index: math.reference(value)};
    }
    if (value instanceof Vec2 && Number.isFinite(value.x) && Number.isFinite(value.y)) {
        return {kind: "vec2", x: value.x, y: value.y};
    }
    if (typeof value !== "object" || value === null || visiting.has(value)
        || !Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
        throw new Error("図形JSON: Motionの属性値には有限の値・座標・図形参照・数式・通常の配列とオブジェクトを指定してください。");
    }
    visiting.add(value);
    const result: StoredValueJSON = Array.isArray(value) ? value.map(item => writeStoredValue(item, math, env, visiting))
        : {kind: "object", entries: Object.entries(value).map(([key, item]): [string, StoredValueJSON] => [key, writeStoredValue(item, math, env, visiting)])};
    visiting.delete(value);
    return result;
}

/**
 * 外部JSONの値の形式と参照範囲を検査し、図形参照を返す。図形を生成する前に呼ぶ。
 */
export function storedValueReferences(value: unknown, termCount: number): string[] {
    if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value)) {
        return [];
    }
    if (Array.isArray(value)) {
        return value.flatMap(item => storedValueReferences(item, termCount));
    }
    if (!value || typeof value !== "object") {
        throw new Error("図形JSON: Motionの属性値が不正です。");
    }
    const record = value as Record<string, unknown>;
    switch (record.kind) {
        case "undefined":
            return [];
        case "vec2":
            if (typeof record.x === "number" && Number.isFinite(record.x) && typeof record.y === "number" && Number.isFinite(record.y)) {
                return [];
            }
            break;
        case "entity":
            if (typeof record.id === "string" && /^(0|[1-9]\d*)$/.test(record.id) && Number.isSafeInteger(Number(record.id))) {
                return [record.id];
            }
            break;
        case "term":
            if (typeof record.index === "number" && Number.isSafeInteger(record.index) && record.index >= 0 && record.index < termCount) {
                return [];
            }
            break;
        case "object":
            if (Array.isArray(record.entries) && record.entries.every(entry => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string")) {
                return record.entries.flatMap(entry => storedValueReferences(entry[1], termCount));
            }
    }
    throw new Error("図形JSON: Motionの属性値または参照が不正です。");
}

/**
 * 検査済みの値を復元する。図形参照と数式参照は文書全体で同じインスタンスを再利用する。
 */
export function readStoredValue(value: StoredValueJSON, entity: (id: string) => MathEntity, terms: readonly Term[]): unknown {
    if (value === null || typeof value !== "object") {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map(item => readStoredValue(item, entity, terms));
    }
    switch (value.kind) {
        case "undefined":
            return undefined;
        case "vec2":
            return new Vec2(value.x, value.y);
        case "entity":
            return entity(value.id);
        case "term":
            return terms[value.index];
        case "object":
            return Object.fromEntries(value.entries.map(([key, item]) => [key, readStoredValue(item, entity, terms)]));
    }
}
