/**
 * @file plane/ts/value_storage.ts
 * @brief Motionの属性値を、値・座標・数式・図形参照に分けて図形JSONへ保存する。
 */
import { Vec2 } from "@i18n";
import { Term } from "@parser";
import { MathEntity } from "./json";
import type { MathGraphWriter } from "./math_storage";
import type { Env } from "./env";

/**
 * @brief 実行環境に依存しない属性値。オブジェクトはタグとの衝突を避けるためentriesで表す。
 */
export type StoredValueJSON = string | number | boolean | null | StoredValueJSON[]
    | {
        /**
         * @brief 保存値の種類を識別するタグ。
         */
        kind: "undefined"}
    | {
        /**
         * @brief 保存値の種類を識別するタグ。
         */
        kind: "vec2";
        /**
         * @brief 二次元座標の横成分。
         */
        x: number;
        /**
         * @brief 二次元座標の縦成分。
         */
        y: number}
    | {
        /**
         * @brief 保存値の種類を識別するタグ。
         */
        kind: "entity";
        /**
         * @brief 参照する図形のID。
         */
        id: string}
    | {
        /**
         * @brief 保存値の種類を識別するタグ。
         */
        kind: "term";
        /**
         * @brief 共有する数式ノードの添字。
         */
        index: number}
    | {
        /**
         * @brief 保存値の種類を識別するタグ。
         */
        kind: "object";
        /**
         * @brief 通常オブジェクトのキーと保存値の組。
         */
        entries: [string, StoredValueJSON][]};

/**
 * @brief 共有する図形・数式は参照として保存し、座標と通常のデータは値として保存する。
 * 関数・DOM・Symbol・循環する通常オブジェクトなど、環境を越えて再現できない値は拒否する。
 * @param value 判定・変換・設定の対象となる値。
 * @param math 数式と共有参照を保存する書込器。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param visiting 循環参照の検出に使う現在の再帰経路のオブジェクト集合。
 * @return 環境に依存しない形式へ変換した属性値。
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
    const result: StoredValueJSON = Array.isArray(value) ? value.map(
        /**
         * @brief 共有する図形・数式は参照として保存し、座標と通常のデータは値として保存する。
         * @param item 対象の集合要素。
         * @return 環境に依存しない形式へ変換した属性値。
         */
        item => writeStoredValue(item, math, env, visiting))
        : {kind: "object", entries: Object.entries(value).map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param arg1 列挙したキーと値、または添字と要素の組。
             * @return 処理結果を定義された順序で格納した組。
             */
            ([key, item]): [string, StoredValueJSON] => [key, writeStoredValue(item, math, env, visiting)])};
    visiting.delete(value);
    return result;
}

/**
 * @brief 外部JSONの値の形式と参照範囲を検査し、図形参照を返す。図形を生成する前に呼ぶ。
 * @param value 判定・変換・設定の対象となる値。
 * @param termCount 参照できる数式ノードの総数。
 * @return 生成または取得した文字列の配列。
 */
export function storedValueReferences(value: unknown, termCount: number): string[] {
    if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value)) {
        return [];
    }
    if (Array.isArray(value)) {
        return value.flatMap(
            /**
             * @brief 外部JSONの値の形式と参照範囲を検査し、図形参照を返す。
             * @param item 対象の集合要素。
             * @return 生成または取得した文字列の配列。
             */
            item => storedValueReferences(item, termCount));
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
            if (Array.isArray(record.entries) && record.entries.every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param entry 保存済み定理の一覧項目。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                entry => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string")) {
                return record.entries.flatMap(
                    /**
                     * @brief 外部JSONの値の形式と参照範囲を検査し、図形参照を返す。
                     * @param entry 保存済み定理の一覧項目。
                     * @return 生成または取得した文字列の配列。
                     */
                    entry => storedValueReferences(entry[1], termCount));
            }
    }
    throw new Error("図形JSON: Motionの属性値または参照が不正です。");
}

/**
 * @brief 検査済みの値を復元する。図形参照と数式参照は文書全体で同じインスタンスを再利用する。
 * @param value 判定・変換・設定の対象となる値。
 * @param entity IDから復元済みの図形を取得する処理。
 * @param terms 処理対象の数式の項の並び。
 * @return 復元した属性値。
 */
export function readStoredValue(value: StoredValueJSON, entity:
    /**
     * @brief 呼出元から値を受け取る関数の型を定義する。
     * @param id 対象を識別するID。
     * @return 処理対象の図形要素。
     */
    (id: string) => MathEntity, terms: readonly Term[]): unknown {
    if (value === null || typeof value !== "object") {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map(
            /**
             * @brief 検査済みの値を復元する。
             * @param item 対象の集合要素。
             * @return 復元した属性値。
             */
            item => readStoredValue(item, entity, terms));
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
            return Object.fromEntries(value.entries.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param arg1 列挙したキーと値、または添字と要素の組。
                 * @return 処理結果を定義された順序で格納した組。
                 */
                ([key, item]) => [key, readStoredValue(item, entity, terms)]));
    }
}
