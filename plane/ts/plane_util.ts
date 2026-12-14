import type { UI } from "@layout";
import type { MathEntity } from "./json";
import type { Operation } from "./operation";
import type { RelationLog } from "./relation_history";

export class UndoData {
    operations : Operation[] = [];
    shapes     : MathEntity[] = [];
    relationLogs : RelationLog[] = [];
    historyUIs   : UI[] = [];
}

console.log(`Loaded: plane-util`);
