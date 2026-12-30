/**
 * @file plane/ts/theorem/proof_pruner.ts
 * @brief 証明完了後の依存グラフをゴール図形から逆向きBFSで辿り、不要な作図・空振り・無関係な定理適用を除去する。
 */
import type { Env } from "../core/env";
import { MathEntity } from "../core/entity_base";
import { isPseudoEquation } from "../deduction/pseudo_equation";
import { isStatement } from "../entities/statement";
import type { Operation } from "../interaction/operation";
import {
    isClickShape,
    isPropertySetting,
    isTheoremApply,
    isToolSelection,
} from "../interaction/operation";

/**
 * @brief 証明部における1まとまりの論理操作単位を表す。
 */
interface ProofOpUnit {
    /**
     * @brief この操作単位に含まれる操作インデックス一覧（view.operations上の添字）。
     */
    readonly opIndices: number[];
    /**
     * @brief この操作単位で新規作成された図形・記述のID集合。
     */
    readonly createdShapeIds: Set<string>;
    /**
     * @brief この操作単位が入力・対象として参照した図形ID集合。
     */
    readonly referencedShapeIds: Set<string>;
    /**
     * @brief 幾何関係ログを追加した、または記述・疑似数式を生成した推論系単位であればtrue。
     */
    readonly isDeductionUnit: boolean;
    /**
     * @brief 属性変更操作単位であればtrue。
     */
    readonly isPropertyUnit: boolean;
    /**
     * @brief 盤面へ何らかの効果（図形追加・関係更新・属性変更）を与えた単位であればtrue。
     */
    readonly hasEffect: boolean;
}

/**
 * @brief 依存グラフ逆探索による証明剪定の結果を表す。
 */
export interface ProofPruneResult {
    /**
     * @brief 保持された操作インデックス一覧（仮定部＋必要証明部、昇順）。
     */
    readonly keptOperationIndices: number[];
    /**
     * @brief 剪定された証明部の操作インデックス一覧（昇順）。
     */
    readonly droppedOperationIndices: number[];
    /**
     * @brief 保持された操作のJSON配列（そのまま再リプレイ可能）。
     */
    readonly keptOperationsJson: unknown[];
    /**
     * @brief 保持された証明部の操作単位数。
     */
    readonly keptUnitCount: number;
    /**
     * @brief 剪定された証明部の操作単位数。
     */
    readonly droppedUnitCount: number;
    /**
     * @brief ゴール達成に必要と判定された図形・記述ID一覧。
     */
    readonly neededShapeIds: string[];
}

/**
 * @brief 指定操作から直接参照されている図形ID群を収集する。
 * @param op 対象の操作記録。
 * @param out 出力先のID集合。
 */
function collectOpReferencedIds(op: Operation, out: Set<string>): void {
    if (isClickShape(op)) {
        if (typeof op.shapeId === "string" && op.shapeId.length > 0) {
            out.add(op.shapeId);
        }
        return;
    }
    if (isPropertySetting(op)) {
        if (typeof op.id === "string" && op.id.length > 0) {
            out.add(op.id);
        }
        return;
    }
    if (isTheoremApply(op)) {
        for (const id of Object.values(op.pointMap)) {
            out.add(id);
        }
        for (const id of Object.values(op.lineMap)) {
            out.add(id);
        }
        for (const id of Object.values(op.circleMap ?? {})) {
            out.add(id);
        }
        for (const [, idB] of op.anglePairs) {
            out.add(idB);
        }
        for (const [, idB] of op.lengthSymbolPairs) {
            out.add(idB);
        }
    }
}

/**
 * @brief 図形・記述が直接依存する図形ID群を収集する。
 * @param entity 対象の図形または記述。
 * @param out 出力先のID集合。
 */
function collectEntityDependencyIds(entity: MathEntity, out: Set<string>): void {
    for (const dep of entity.dependencies()) {
        out.add(dep.id);
    }
    if (isStatement(entity)) {
        for (const sh of entity.selectedShapes) {
            out.add(sh.id);
        }
        for (const aux of entity.auxiliaryShapes) {
            out.add(aux.id);
        }
    }
    if (isPseudoEquation(entity)) {
        for (const a of entity.terms) {
            out.add(a.id);
        }
        if (entity.total !== undefined) {
            out.add(entity.total.id);
        }
        for (const s of entity.lengthTerms) {
            out.add(s.id);
        }
        if (entity.lengthTotal !== undefined) {
            out.add(entity.lengthTotal.id);
        }
        for (const p of entity.areaTerms) {
            out.add(p.id);
        }
        if (entity.areaTotal !== undefined) {
            out.add(entity.areaTotal.id);
        }
        for (const s of entity.ratioLeftNum) {
            out.add(s.id);
        }
        for (const s of entity.ratioLeftDen) {
            out.add(s.id);
        }
        for (const s of entity.ratioRightNum) {
            out.add(s.id);
        }
        for (const s of entity.ratioRightDen) {
            out.add(s.id);
        }
    }
}

/**
 * @brief 環境内の全同値類ストアから、図形IDごとの同値仲間ID集合マップを構築する。
 * @param env 作図環境。
 * @return 図形IDから同じ同値類（または補角・垂直の二部対）に属する全ID集合への写像。
 */
function buildEquivalencePeerMap(env: Env): Map<string, Set<string>> {
    const peerMap = new Map<string, Set<string>>();

    /**
     * @brief 1グループ内の全IDを相互に同値仲間として登録する。
     * @param ids グループ内のID配列。
     */
    const registerGroup = (ids: string[]): void => {
        if (ids.length < 2) {
            return;
        }
        for (const id of ids) {
            let peers = peerMap.get(id);
            if (peers === undefined) {
                peers = new Set<string>();
                peerMap.set(id, peers);
            }
            for (const other of ids) {
                peers.add(other);
            }
        }
    };

    for (const grp of env.relations.equalLengthStore.groups) {
        registerGroup(Array.from(grp).map(s => s.id));
    }
    for (const grp of env.relations.equalAreaStore.groups) {
        registerGroup(Array.from(grp).map(p => p.id));
    }
    for (const grp of env.relations.equalCircleArcStore.groups) {
        registerGroup(Array.from(grp).map(c => c.id));
    }
    for (const pair of env.relations.angleEquivStore.pairs) {
        registerGroup([...Array.from(pair[0]).map(a => a.id), ...Array.from(pair[1]).map(a => a.id)]);
    }
    for (const pair of env.relations.parallelPerpStore.pairs) {
        registerGroup([...Array.from(pair[0]).map(l => l.id), ...Array.from(pair[1]).map(l => l.id)]);
    }
    return peerMap;
}

/**
 * @brief 証明部の操作列をツール選択・定理適用・属性変更単位のブロックへ分割する。
 * @param env 作図環境。
 * @param startIndex 証明部の開始操作インデックス。
 * @return 分割された操作単位配列。
 */
function segmentProofOperations(env: Env, startIndex: number): ProofOpUnit[] {
    const view = env.view;
    if (view === undefined) {
        return [];
    }
    const ops = view.operations;
    const clampedStart = Math.max(0, Math.min(startIndex, ops.length));
    const rawRanges: number[][] = [];
    let current: number[] | null = null;

    for (let i = clampedStart; i < ops.length; i++) {
        const op = ops[i];
        if (isToolSelection(op)) {
            if (current !== null) {
                rawRanges.push(current);
            }
            current = [i];
        }
        else if (isTheoremApply(op) || isPropertySetting(op)) {
            if (current !== null) {
                rawRanges.push(current);
                current = null;
            }
            rawRanges.push([i]);
        }
        else if (current !== null) {
            current.push(i);
        }
        else {
            rawRanges.push([i]);
        }
    }
    if (current !== null) {
        rawRanges.push(current);
    }

    const units: ProofOpUnit[] = [];
    let prevShapesLen = clampedStart > 0 && Number.isFinite(ops[clampedStart - 1].shapesLength)
        ? ops[clampedStart - 1].shapesLength
        : 0;
    let prevRelLogsLen = clampedStart > 0 && Number.isFinite(ops[clampedStart - 1].relationLogsLength)
        ? ops[clampedStart - 1].relationLogsLength
        : 0;

    for (const opIndices of rawRanges) {
        let endShapesLen = prevShapesLen;
        let endRelLogsLen = prevRelLogsLen;
        const referencedShapeIds = new Set<string>();
        let isPropertyUnit = false;
        let hasTheoremOp = false;

        for (const idx of opIndices) {
            const op = ops[idx];
            collectOpReferencedIds(op, referencedShapeIds);
            if (Number.isFinite(op.shapesLength) && op.shapesLength > endShapesLen) {
                endShapesLen = op.shapesLength;
            }
            if (Number.isFinite(op.relationLogsLength) && op.relationLogsLength > endRelLogsLen) {
                endRelLogsLen = op.relationLogsLength;
            }
            if (isPropertySetting(op)) {
                isPropertyUnit = true;
            }
            if (isTheoremApply(op)) {
                hasTheoremOp = true;
            }
        }

        const createdShapeIds = new Set<string>();
        let createdStatementOrEq = false;
        const sliceStart = Math.max(0, Math.min(prevShapesLen, view.shapes.length));
        const sliceEnd = Math.max(sliceStart, Math.min(endShapesLen, view.shapes.length));
        for (let sIdx = sliceStart; sIdx < sliceEnd; sIdx++) {
            const ent = view.shapes[sIdx];
            createdShapeIds.add(ent.id);
            collectEntityDependencyIds(ent, referencedShapeIds);
            if (isStatement(ent) || isPseudoEquation(ent)) {
                createdStatementOrEq = true;
            }
            const subShapes: MathEntity[] = [];
            ent.getAllShapes(subShapes);
            for (const sub of subShapes) {
                if (sub.id !== ent.id) {
                    referencedShapeIds.add(sub.id);
                }
            }
        }

        const mutatedRelations = endRelLogsLen > prevRelLogsLen;
        const isDeductionUnit = hasTheoremOp || createdStatementOrEq || mutatedRelations;
        const hasEffect = createdShapeIds.size > 0 || mutatedRelations || isPropertyUnit;

        units.push({
            opIndices,
            createdShapeIds,
            referencedShapeIds,
            isDeductionUnit,
            isPropertyUnit,
            hasEffect,
        });

        prevShapesLen = endShapesLen;
        prevRelLogsLen = endRelLogsLen;
    }

    return units;
}

/**
 * @brief 証明完了状態の環境から、ゴール図形への依存グラフを逆向きBFSで辿って不要な操作を剪定する。
 * @param env 証明完了後の作図環境。
 * @param startIndex 仮定終了（証明開始）の操作インデックス。
 * @param conclusionShapeIds 結論対象の図形ID配列。
 * @return 保持・剪定された操作インデックスおよび再リプレイ可能なJSON配列。
 */
export function pruneProofOperations(
    env: Env,
    startIndex: number,
    conclusionShapeIds: readonly string[]
): ProofPruneResult {
    const view = env.view;
    if (view === undefined) {
        return {
            keptOperationIndices: [],
            droppedOperationIndices: [],
            keptOperationsJson: [],
            keptUnitCount: 0,
            droppedUnitCount: 0,
            neededShapeIds: [],
        };
    }

    const ops = view.operations;
    const clampedStart = Math.max(0, Math.min(startIndex, ops.length));
    const units = segmentProofOperations(env, clampedStart);
    const peerMap = buildEquivalencePeerMap(env);

    const neededShapeIds = new Set<string>();
    const queue: string[] = [];

    /**
     * @brief 必要図形ID集合へIDを追加し、未探索であればBFSキューへ積む。
     * @param id 対象の図形・記述ID。
     */
    const enqueueShape = (id: string): void => {
        if (id.length === 0 || neededShapeIds.has(id)) {
            return;
        }
        neededShapeIds.add(id);
        queue.push(id);
    };

    for (const cid of conclusionShapeIds) {
        enqueueShape(cid);
    }

    // 結論IDが未指定の場合は、証明部で効果のあった全単位を保持する安全フォールバック。
    if (neededShapeIds.size === 0) {
        const keptIdx: number[] = [];
        const droppedIdx: number[] = [];
        for (let i = 0; i < clampedStart; i++) {
            keptIdx.push(i);
        }
        let keptUnits = 0;
        let droppedUnits = 0;
        for (const u of units) {
            if (u.hasEffect) {
                keptUnits++;
                for (const idx of u.opIndices) {
                    keptIdx.push(idx);
                }
            }
            else {
                droppedUnits++;
                for (const idx of u.opIndices) {
                    droppedIdx.push(idx);
                }
            }
        }
        return {
            keptOperationIndices: keptIdx,
            droppedOperationIndices: droppedIdx,
            keptOperationsJson: keptIdx.map(i => ops[i].toJson()),
            keptUnitCount: keptUnits,
            droppedUnitCount: droppedUnits,
            neededShapeIds: [],
        };
    }

    // 図形ID -> それを生成した証明部単位の逆引き索引
    const creatorUnitByShape = new Map<string, number>();
    for (let uIdx = 0; uIdx < units.length; uIdx++) {
        for (const sid of units[uIdx].createdShapeIds) {
            if (!creatorUnitByShape.has(sid)) {
                creatorUnitByShape.set(sid, uIdx);
            }
        }
    }

    const neededUnitSet = new Set<number>();

    /**
     * @brief 指定単位を必要集合へ追加し、その生成図形・参照図形すべてをBFSキューへ積む。
     * @param uIdx 操作単位インデックス。
     */
    const markUnitNeeded = (uIdx: number): void => {
        if (neededUnitSet.has(uIdx)) {
            return;
        }
        neededUnitSet.add(uIdx);
        const u = units[uIdx];
        for (const sid of u.createdShapeIds) {
            enqueueShape(sid);
        }
        for (const sid of u.referencedShapeIds) {
            enqueueShape(sid);
        }
    };

    // 固定点反復：構造依存（dependencies）＋同値類経由の推論単位（TheoremApply / Algebra / PseudoEquation）を逆探索。
    let changed = true;
    while (changed) {
        changed = false;

        while (queue.length > 0) {
            const sid = queue.shift()!;
            const entity = env.idMap.get(sid);
            if (entity instanceof MathEntity) {
                const deps = new Set<string>();
                collectEntityDependencyIds(entity, deps);
                for (const dId of deps) {
                    if (!neededShapeIds.has(dId)) {
                        enqueueShape(dId);
                        changed = true;
                    }
                }
            }

            const creatorIdx = creatorUnitByShape.get(sid);
            if (creatorIdx !== undefined && !neededUnitSet.has(creatorIdx)) {
                markUnitNeeded(creatorIdx);
                changed = true;
            }
        }

        // 必要図形（およびその同値類仲間）に作用する推論単位・属性変更単位を取り込む。
        const neededWithPeers = new Set<string>(neededShapeIds);
        for (const sid of neededShapeIds) {
            const peers = peerMap.get(sid);
            if (peers !== undefined) {
                for (const p of peers) {
                    neededWithPeers.add(p);
                }
            }
        }

        for (let uIdx = 0; uIdx < units.length; uIdx++) {
            if (neededUnitSet.has(uIdx)) {
                continue;
            }
            const u = units[uIdx];
            if (!u.hasEffect) {
                continue;
            }
            if (u.isPropertyUnit) {
                for (const sid of u.referencedShapeIds) {
                    if (neededShapeIds.has(sid)) {
                        markUnitNeeded(uIdx);
                        changed = true;
                        break;
                    }
                }
                continue;
            }
            if (u.isDeductionUnit) {
                let touchesNeeded = false;
                for (const sid of u.createdShapeIds) {
                    if (neededWithPeers.has(sid)) {
                        touchesNeeded = true;
                        break;
                    }
                }
                if (!touchesNeeded) {
                    for (const sid of u.referencedShapeIds) {
                        if (neededWithPeers.has(sid)) {
                            touchesNeeded = true;
                            break;
                        }
                    }
                }
                if (touchesNeeded) {
                    markUnitNeeded(uIdx);
                    changed = true;
                }
            }
        }
    }

    const keptOperationIndices: number[] = [];
    const droppedOperationIndices: number[] = [];
    for (let i = 0; i < clampedStart; i++) {
        keptOperationIndices.push(i);
    }
    let keptUnitCount = 0;
    let droppedUnitCount = 0;
    for (let uIdx = 0; uIdx < units.length; uIdx++) {
        const u = units[uIdx];
        if (neededUnitSet.has(uIdx)) {
            keptUnitCount++;
            for (const idx of u.opIndices) {
                keptOperationIndices.push(idx);
            }
        }
        else {
            droppedUnitCount++;
            for (const idx of u.opIndices) {
                droppedOperationIndices.push(idx);
            }
        }
    }

    return {
        keptOperationIndices,
        droppedOperationIndices,
        keptOperationsJson: keptOperationIndices.map(i => ops[i].toJson()),
        keptUnitCount,
        droppedUnitCount,
        neededShapeIds: Array.from(neededShapeIds),
    };
}
