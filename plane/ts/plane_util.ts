/**
 * @file plane/ts/plane_util.ts
 * @brief 取り消し・やり直しで退避する操作・図形・履歴部品の型を定義する。
 */
import type { UI } from "@layout";
import type { MathEntity } from "./json";
import type { Operation } from "./operation";
import type { RelationLog } from "./relation_history";

/**
 * @brief 取り消し時に退避する操作と図形を表す。
 */
export class UndoData {
    /**
     * @brief 順番に記録した操作列。
     */
    operations : Operation[] = [];
    /**
     * @brief 操作・制約・履歴の対象とする作図要素。
     */
    shapes     : MathEntity[] = [];
    /**
     * @brief コレクションに加えた変更の記録。
     */
    relationLogs : RelationLog[] = [];
    /**
     * @brief 図形履歴の表示部品。
     */
    historyUIs   : UI[] = [];
}

console.log(`Loaded: plane-util`);
