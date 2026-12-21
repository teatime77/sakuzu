/**
 * @file plane/ts/entity_state.ts
 * @brief 画面ごとの識別子・依存順序・多角形の描画色の採番状態を保持する。
 */
import type { MathEntity } from "./json";

/**
 * @brief 画面内の採番と依存順序の状態を表す。
 */
export class EntityState {
    /**
     * @brief 所属画面での要素IDの採番値。
     */
    Widget__maxId = 0;
    /**
     * @brief 所属画面での操作IDの採番値。
     */
    Operation__maxId = 0;
    /**
     * @brief 使用済みの依存順序番号。
     */
    MathEntity__orderSet = new Set<MathEntity>();
    /**
     * @brief 多角形に順に割り当てる色の添字。
     */
    Polygon__colorIndex = 0;
}
