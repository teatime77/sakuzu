/**
 * @file plane/ts/plane_util.ts
 * @brief 作図のundoで退避する操作・図形・関係変更の組を定義する。
 */
import type { UI } from "@layout";
import type { MathEntity } from "./json";
import type { Operation } from "./operation";
import type { RelationLog } from "./relation_history";

/**
 * @brief 取り消した一まとまりの操作と、図形・関係変更の退避先。
 */
export class UndoData {
    /**
     * @brief 作図の入力を順に並べた操作記録。
     */
    operations : Operation[] = [];
    /**
     * @brief 処理・関係の対象となる図形の並び。
     */
    shapes     : MathEntity[] = [];
    /**
     * @brief undo・redoに使う幾何関係の変更履歴。
     */
    relationLogs : RelationLog[] = [];
    /**
     * @brief undo・redoに使う図形履歴の表示部品。
     */
    historyUIs   : UI[] = [];
}

console.log(`Loaded: plane-util`);
