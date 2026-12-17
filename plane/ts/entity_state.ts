/**
 * @file plane/ts/entity_state.ts
 * @brief 作図文書内の識別子と依存順序を管理する状態。
 */
import type { MathEntity } from "./json";

/**
 * @brief 作図内の要素ID・角記号・多角形色などの採番状態。
 */
export class EntityState {
    /**
     * @brief この環境で要素IDを採番するカウンター。
     */
    Widget__maxId = 0;
    /**
     * @brief この環境で操作IDを採番するカウンター。
     */
    Operation__maxId = 0;
    /**
     * @brief 順序計算中の循環や重複を管理する要素集合。
     */
    MathEntity__orderSet = new Set<MathEntity>();
    /**
     * @brief 多角形の描画色を順に選ぶための番号。
     */
    Polygon__colorIndex = 0;
}
