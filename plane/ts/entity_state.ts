/** 作図文書内の識別子と依存順序を管理する状態。 */
import type { MathEntity } from "./json";

export class EntityState {
    Widget__maxId = 0;
    Operation__maxId = 0;
    MathEntity__orderSet = new Set<MathEntity>();
    Polygon__colorIndex = 0;
}
