/** 作図文書内の識別子と依存順序を管理する状態。 */
import type { MathEntity, Widget } from "./json";

export const EntityState = {
    Widget__maxId : 0,
    Operation__maxId : 0,
    MathEntity__orderSet : new Set<MathEntity>(),
    Polygon__colorIndex : 0,
};

export const idMap = new Map<string, Widget>();

// クラスごとの通し番号。
export const classCounters = new Map<string, number>();
