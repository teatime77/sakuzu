/**
 * @file plane/ts/theorem_apply.ts
 * @brief 確定した1:1対応（仮定＋主張）に基づき、定理の拘束（等角・等長・平行・垂直）を作図側(GB)へ付与して位置を自動調整する。
 */
import type { Reading } from "@i18n";
import { AngleEqualityConstraint, LengthEqualityConstraint, ParallelConstraint, PerpendicularConstraint } from "./constraint";
import { Polygon__setEqualAreaMarks } from "./deduction/area_equality";
import { Angle, LengthSymbol } from "./dimension_symbol";
import { provedColor } from "./display_settings";
import type { Env } from "./env";
import type { MathEntity } from "./json";
import { addEqualAngles, addEqualAreas, addEqualLengths, addParallelLines, addPerpendicularPairs } from "./relations";
import { AbstractLine, LineByPoints, Polygon, Shape } from "./shape";
import { Statement } from "./statement";
import type { TheoremMatchSolution } from "./theorem_matching";

/**
 * @brief 操作履歴へ記録する定理適用の記述を表す。
 */
export class TheoremApplication extends Statement {
    /**
     * @brief 適用した定理ファイル名。
     */
    theoremFile : string;

    /**
     * @brief 定理適用の記述を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 定理ファイル名と適用対象図形。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 適用した定理ファイル名。
         */
        theoremFile : string,
        /**
         * @brief 定理の主張が適用された図形一覧。
         */
        shapes : MathEntity[],
        /**
         * @brief 生成された拘束要素一覧。
         */
        auxiliaryShapes? : MathEntity[] }){
        super(env, {
            shapes : obj.shapes,
            auxiliaryShapes : obj.auxiliaryShapes,
        });
        this.theoremFile = obj.theoremFile;
    }

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return プロパティ名の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "theoremFile"
        ]);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 読み上げ文。
     */
    reading() : Reading {
        return this.textReading(this.theoremFile.replace(/^.*[/\\]/, "").replace(/\.json$/i, "").replace(/^公理_/, ""));
    }
}

/**
 * @brief B方針の定理適用処理への入力を表す。
 */
export interface ApplyTheoremInput {
    /**
     * @brief 適用する定理ファイル名。
     */
    readonly theoremFile?: string;
    /**
     * @brief 定理側(GA)の作図環境。
     */
    readonly envA: Env;
    /**
     * @brief 適用先となる作図側(GB)の作図環境。
     */
    readonly envB: Env;
    /**
     * @brief 確定した点・直線の1:1対応解（仮定＋主張）。
     */
    readonly solution: TheoremMatchSolution;
    /**
     * @brief ユーザーが対応付けた角度のペア。
     */
    readonly anglePairs: [Angle, Angle][];
    /**
     * @brief ユーザーが対応付けた寸法記号のペア。
     */
    readonly lengthSymbolPairs: [LengthSymbol, LengthSymbol][];
    /**
     * @brief 「定理完了」後に選択された主張図形のGA側ID一覧。
     */
    readonly theoremConclusionShapeIds: string[];
}

/**
 * @brief 定理適用で付与された拘束の件数を表す。
 */
export interface ApplyTheoremResult {
    /**
     * @brief 追加された拘束・関係の総数。
     */
    readonly appliedCount: number;
}

/**
 * @brief GAの角度に対応するGB側の角度を、ユーザー対応表または頂点・2直線の対応から検索する。
 * @param angleA GA側の角度。
 * @param solution 点・直線の1:1対応解。
 * @param userAngleMap ユーザー指定の角度対応表。
 * @param anglesB GB側のすべての角度。
 * @return 対応するGB側の角度。見つからなければundefined。
 */
function findMappedAngle(
    angleA: Angle,
    solution: TheoremMatchSolution,
    userAngleMap: Map<Angle, Angle>,
    anglesB: Angle[]
): Angle | undefined {
    const direct = userAngleMap.get(angleA);
    if (direct !== undefined) {
        return direct;
    }
    const vertexBId = solution.pointMap.get(angleA.intersection.id);
    const lineAIdB = solution.lineMap.get(angleA.lineA.id);
    const lineBIdB = solution.lineMap.get(angleA.lineB.id);
    if (vertexBId === undefined || lineAIdB === undefined || lineBIdB === undefined) {
        return undefined;
    }

    const candidates = anglesB.filter(
        /**
         * @brief 頂点と2直線が一致する角度かを判定する。
         * @param b GB側の角度候補。
         * @return 一致すればtrue。
         */
        b => {
            if (b.intersection.id !== vertexBId) {
                return false;
            }
            const sameOrder = b.lineA.id === lineAIdB && b.lineB.id === lineBIdB;
            const swapOrder = b.lineA.id === lineBIdB && b.lineB.id === lineAIdB;
            return sameOrder || swapOrder;
        });

    if (candidates.length === 1) {
        return candidates[0];
    }
    return undefined;
}

/**
 * @brief GAの寸法記号に対応するGB側の寸法記号を、ユーザー対応表または2端点の対応から検索する。
 * @param symA GA側の寸法記号。
 * @param solution 点・直線の1:1対応解。
 * @param userLengthMap ユーザー指定の寸法記号対応表。
 * @param symbolsB GB側のすべての寸法記号。
 * @return 対応するGB側の寸法記号。見つからなければundefined。
 */
function findMappedLengthSymbol(
    symA: LengthSymbol,
    solution: TheoremMatchSolution,
    userLengthMap: Map<LengthSymbol, LengthSymbol>,
    symbolsB: LengthSymbol[]
): LengthSymbol | undefined {
    const direct = userLengthMap.get(symA);
    if (direct !== undefined) {
        return direct;
    }
    const pAIdB = solution.pointMap.get(symA.pointA.id);
    const pBIdB = solution.pointMap.get(symA.pointB.id);
    if (pAIdB === undefined || pBIdB === undefined) {
        return undefined;
    }
    return symbolsB.find(
        /**
         * @brief 2端点が一致する寸法記号かを判定する。
         * @param b GB側の寸法記号候補。
         * @return 一致すればtrue。
         */
        b => (b.pointA.id === pAIdB && b.pointB.id === pBIdB)
            || (b.pointA.id === pBIdB && b.pointB.id === pAIdB));
}

/**
 * @brief GAの多角形に対応するGB側の多角形を頂点IDの対応から検索する。
 * @param polyA GA側の多角形。
 * @param solution 点・直線の1:1対応解。
 * @param polygonsB GB側のすべての多角形。
 * @return 対応するGB側の多角形。見つからなければundefined。
 */
function findMappedPolygon(
    polyA : Polygon,
    solution : TheoremMatchSolution,
    polygonsB : Polygon[]
) : Polygon | undefined {
    const mappedIds : string[] = [];
    for(const pt of polyA.points){
        const idB = solution.pointMap.get(pt.id);
        if(idB == undefined){
            return undefined;
        }
        mappedIds.push(idB);
    }
    const targetSet = new Set(mappedIds);
    return polygonsB.find(
        /**
         * @brief 頂点集合が一致する多角形かを判定する。
         * @param b GB側の多角形候補。
         * @return 一致すればtrue。
         */
        b => b.points.length == targetSet.size && b.points.every(
            /**
             * @brief 各頂点が対応集合に含まれるか調べる。
             * @param pt 頂点。
             * @return 含まれればtrue。
             */
            pt => targetSet.has(pt.id)));
}

/**
 * @brief 2要素の順不同キー文字列を生成する。
 * @param id1 一方のID。
 * @param id2 他方のID。
 * @return 正規化されたペアキー。
 */
function unorderedPairKey(id1: string, id2: string): string {
    return id1 < id2 ? `${id1}:${id2}` : `${id2}:${id1}`;
}

/**
 * @brief 定理の主張に関わる拘束（等角・等長・平行・垂直）をGB側の対応図形へ付与し、座標を自動調整する。
 * @param input 定理適用に必要な環境・対応解・主張ID一覧。
 * @return 付与された拘束の件数。
 */
export function applyTheorem(input: ApplyTheoremInput): ApplyTheoremResult {
    const { theoremFile, envA, envB, solution, anglePairs, lengthSymbolPairs, theoremConclusionShapeIds } = input;
    const conclusionSet = new Set(theoremConclusionShapeIds);
    const filterByConclusion = conclusionSet.size > 0;

    const userAngleMap = new Map<Angle, Angle>(anglePairs);
    const userLengthMap = new Map<LengthSymbol, LengthSymbol>(lengthSymbolPairs);

    const shapesB = envB.view.allRealShapes();
    const anglesB = shapesB.filter(
        /**
         * @brief Angleインスタンスのみを残す。
         * @param s 判定対象の図形。
         * @return Angleであればtrue。
         */
        (s): s is Angle => s instanceof Angle);
    const symbolsB = shapesB.filter(
        /**
         * @brief LengthSymbolインスタンスのみを残す。
         * @param s 判定対象の図形。
         * @return LengthSymbolであればtrue。
         */
        (s): s is LengthSymbol => s instanceof LengthSymbol);
    const polygonsB = shapesB.filter(
        /**
         * @brief Polygonインスタンスのみを残す。
         * @param s 判定対象の図形。
         * @return Polygonであればtrue。
         */
        (s): s is Polygon => s instanceof Polygon);

    const appliedAnglePairs = new Set<string>();
    const appliedLengthPairs = new Set<string>();
    const appliedAreaPairs = new Set<string>();
    const appliedParallelPairs = new Set<string>();
    const appliedPerpPairs = new Set<string>();
    const createdConstraints : Shape[] = [];
    const affectedShapes : MathEntity[] = [];
    let appliedCount = 0;

    // 1. 等角関係（envA.relations.supplementaryAnglesの各側集合）から主張の等角をGBへ拘束する。
    for (const [side0, side1] of envA.relations.supplementaryAngles) {
        for (const eqSet of [side0, side1]) {
            const group = Array.from(eqSet);
            for (let i = 0; i < group.length; i++) {
                for (let j = i + 1; j < group.length; j++) {
                    const a1 = group[i];
                    const a2 = group[j];
                    if (filterByConclusion && !conclusionSet.has(a1.id) && !conclusionSet.has(a2.id)) {
                        continue;
                    }
                    const b1 = findMappedAngle(a1, solution, userAngleMap, anglesB);
                    const b2 = findMappedAngle(a2, solution, userAngleMap, anglesB);
                    if (b1 === undefined || b2 === undefined || b1 === b2) {
                        continue;
                    }
                    const key = unorderedPairKey(b1.id, b2.id);
                    if (appliedAnglePairs.has(key)) {
                        continue;
                    }
                    appliedAnglePairs.add(key);

                    const constraint = new AngleEqualityConstraint(envB, { shapes: [b1, b2] });
                    b1.color = provedColor;
                    b2.color = provedColor;
                    constraint.setRelations();
                    addEqualAngles(envB, b1, b2);
                    createdConstraints.push(constraint);
                    affectedShapes.push(b1, b2);
                    appliedCount++;
                }
            }
        }
    }

    // 2. 等長関係（envA.relations.equalLengths）から主張の等長をGBへ拘束する。
    for (const eqSet of envA.relations.equalLengths) {
        const group = Array.from(eqSet);
        for (let i = 0; i < group.length; i++) {
            for (let j = i + 1; j < group.length; j++) {
                const s1 = group[i];
                const s2 = group[j];
                if (filterByConclusion && !conclusionSet.has(s1.id) && !conclusionSet.has(s2.id)) {
                    continue;
                }
                const t1 = findMappedLengthSymbol(s1, solution, userLengthMap, symbolsB);
                const t2 = findMappedLengthSymbol(s2, solution, userLengthMap, symbolsB);
                if (t1 === undefined || t2 === undefined || t1 === t2) {
                    continue;
                }
                const key = unorderedPairKey(t1.id, t2.id);
                if (appliedLengthPairs.has(key)) {
                    continue;
                }
                appliedLengthPairs.add(key);

                const constraint = new LengthEqualityConstraint(envB, { lengthSymbolA: t1, lengthSymbolB: t2 });
                t1.color = provedColor;
                t2.color = provedColor;
                constraint.setRelations();
                addEqualLengths(envB, t1, t2);
                createdConstraints.push(constraint);
                affectedShapes.push(t1, t2);
                appliedCount++;
            }
        }
    }

    // 3. 平行・垂直関係（envA.relations.perpendicularPairs）から主張の平行・垂直をGBへ拘束する。
    for (const [side0, side1] of envA.relations.perpendicularPairs) {
        // 同じ側の集合内は平行。
        for (const parSet of [side0, side1]) {
            const group = Array.from(parSet);
            for (let i = 0; i < group.length; i++) {
                for (let j = i + 1; j < group.length; j++) {
                    const lA1 = group[i];
                    const lA2 = group[j];
                    if (filterByConclusion && !conclusionSet.has(lA1.id) && !conclusionSet.has(lA2.id)) {
                        continue;
                    }
                    const idB1 = solution.lineMap.get(lA1.id);
                    const idB2 = solution.lineMap.get(lA2.id);
                    if (idB1 === undefined || idB2 === undefined || idB1 === idB2) {
                        continue;
                    }
                    const wB1 = envB.idMap.get(idB1);
                    const wB2 = envB.idMap.get(idB2);
                    if (!(wB1 instanceof AbstractLine) || !(wB2 instanceof AbstractLine)) {
                        continue;
                    }
                    const key = unorderedPairKey(wB1.id, wB2.id);
                    if (appliedParallelPairs.has(key)) {
                        continue;
                    }
                    appliedParallelPairs.add(key);

                    const [first, second] = wB1.order < wB2.order ? [wB1, wB2] : [wB2, wB1];
                    if (second instanceof LineByPoints) {
                        const constraint = new ParallelConstraint(envB, { lineA: first, lineB: second });
                        constraint.setRelations();
                        createdConstraints.push(constraint);
                    }
                    else {
                        addParallelLines(envB, first, second);
                    }
                    first.color = provedColor;
                    second.color = provedColor;
                    affectedShapes.push(first, second);
                    appliedCount++;
                }
            }
        }

        // 反対側の集合同士は垂直。
        for (const lA1 of side0) {
            for (const lA2 of side1) {
                if (filterByConclusion && !conclusionSet.has(lA1.id) && !conclusionSet.has(lA2.id)) {
                    continue;
                }
                const idB1 = solution.lineMap.get(lA1.id);
                const idB2 = solution.lineMap.get(lA2.id);
                if (idB1 === undefined || idB2 === undefined || idB1 === idB2) {
                    continue;
                }
                const wB1 = envB.idMap.get(idB1);
                const wB2 = envB.idMap.get(idB2);
                if (!(wB1 instanceof AbstractLine) || !(wB2 instanceof AbstractLine)) {
                    continue;
                }
                const key = unorderedPairKey(wB1.id, wB2.id);
                if (appliedPerpPairs.has(key)) {
                    continue;
                }
                appliedPerpPairs.add(key);

                const [first, second] = wB1.order < wB2.order ? [wB1, wB2] : [wB2, wB1];
                if (second instanceof LineByPoints) {
                    const constraint = new PerpendicularConstraint(envB, { lineA: first, lineB: second });
                    constraint.setRelations();
                    createdConstraints.push(constraint);
                }
                else {
                    addPerpendicularPairs(envB, first, second);
                }
                first.color = provedColor;
                second.color = provedColor;
                affectedShapes.push(first, second);
                appliedCount++;
            }
        }
    }

    // 4. 等積関係（envA.relations.equalAreas）から主張の等積をGBへ付与する。
    for (const areaSet of envA.relations.equalAreas) {
        const group = Array.from(areaSet);
        for (let i = 0; i < group.length; i++) {
            for (let j = i + 1; j < group.length; j++) {
                const pA1 = group[i];
                const pA2 = group[j];
                if (filterByConclusion && !conclusionSet.has(pA1.id) && !conclusionSet.has(pA2.id)) {
                    continue;
                }
                const pB1 = findMappedPolygon(pA1, solution, polygonsB);
                const pB2 = findMappedPolygon(pA2, solution, polygonsB);
                if (pB1 === undefined || pB2 === undefined || pB1 === pB2) {
                    continue;
                }
                const key = unorderedPairKey(pB1.id, pB2.id);
                if (appliedAreaPairs.has(key)) {
                    continue;
                }
                appliedAreaPairs.add(key);

                addEqualAreas(envB, pB1, pB2);
                Polygon__setEqualAreaMarks(envB, [pB1, pB2]);
                pB1.color = provedColor;
                pB2.color = provedColor;
                affectedShapes.push(pB1, pB2);
                appliedCount++;
            }
        }
    }

    // 履歴の並びを「定理適用 → 定理の主張による拘束」にする。
    if (appliedCount > 0) {
        const uniqueAffected = Array.from(new Set(affectedShapes));
        const theoremApp = new TheoremApplication(envB, {
            theoremFile: theoremFile ?? "",
            shapes: uniqueAffected,
            auxiliaryShapes: createdConstraints,
        });
        envB.view.addShape(theoremApp);
        for (const constraint of createdConstraints) {
            envB.view.addShape(constraint);
        }
    }

    envB.view.resetMode();
    envB.view.updateShapes();
    envB.view.dirty = true;

    return { appliedCount };
}
